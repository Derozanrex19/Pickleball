import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { audio } from './audio';
import { commentator, CommentaryEvent } from './commentator';
import {
  buildCharacterRig,
  buildStadiumEnvironment,
  CharacterRig,
  equipCharacterPaddle,
} from './models';
import { getPaddleById } from './paddles';
import {
  BALL_RADIUS,
  BallState,
  computePaddleShot,
  isInCourtBounds,
  isInKitchen,
  isServeInBox,
  predictLandingPoint,
  stepBallPhysics,
} from './physics';
import { createBallTextures, HALF_L, HALF_W, NVZ_DIST } from './textures';
import type {
  CourtPhase,
  CourtMap,
  Difficulty,
  GameMode,
  MatchHudState,
  MultiplayerAction,
  MultiplayerSnapshot,
  OpponentProfile,
  PaddleSpec,
  RefereeReviewState,
  RefereeSignal,
  ServerSide,
  ShotType,
} from './types';

type HudListener = (hud: MatchHudState) => void;

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _mouseNdc = new THREE.Vector2();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

export class PickleballEngine {
  private container: HTMLElement;
  private listener: HudListener;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private isSoftwareGl = false;
  private anisotropy = 1;
  private frameId = 0;
  private lastTs = 0;
  private disposed = false;

  private disposables: Array<{ dispose: () => void }> = [];
  private serviceBoxHighlight!: THREE.Mesh;
  private applyCourtThemeFn: ((theme: CourtMap) => void) | null = null;
  private hemisphereLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private updateCrowdFn: ((timeSec: number, excitement: number) => void) | null = null;
  private updateRefereesFn: ((timeSec: number, dt: number, ballPos: THREE.Vector3) => void) | null = null;
  private triggerRefSignalFn: ((signal: RefereeSignal, duration?: number) => void) | null = null;
  private crowdExcitement = 0;

  private playerRig!: CharacterRig;
  private aiRig!: CharacterRig;
  private ballMesh!: THREE.Mesh;
  private ballShadow!: THREE.Mesh;
  private aimReticle!: THREE.Mesh;
  private landingRing!: THREE.Mesh;
  private playerGuideRing!: THREE.Mesh;
  private opponentGuideRing!: THREE.Mesh;
  private playerGuideEnabled = true;
  private opponentGuideEnabled = true;
  private trailLine!: THREE.Line;
  private trailPositions!: Float32Array;
  private trailHistory: THREE.Vector3[] = [];

  // Particle burst on sweet-spot hits / court bounces
  private impactRing!: THREE.Mesh;
  private impactRingAge = 99;

  // Match / rule state
  private screen: MatchHudState['screen'] = 'menu';
  private mode: GameMode = 'classic';
  private networkRole: 'offline' | 'host' | 'guest' = 'offline';
  private networkSend: ((message: Record<string, unknown>) => void) | null = null;
  private networkSnapshot: MultiplayerSnapshot | null = null;
  private remoteMoveX = 0;
  private remoteMoveZ = 0;
  private remoteAimX = 0;
  private remoteAimZ = HALF_L - 0.7;
  private remoteShot: MultiplayerAction | null = null;
  private practiceMode = false;
  private playerShotCounts: Record<ShotType, number> = { drive: 0, dink: 0, lob: 0, slice: 0, smash: 0, serve: 0 };
  private difficulty: Difficulty = 'club';
  private opponent: OpponentProfile;
  private playerPaddle: PaddleSpec;
  private targetScore = 11;
  private playerScore = 0;
  private aiScore = 0;
  private server: ServerSide = 'player';
  private phase: CourtPhase = 'pre_serve';
  private rallyCount = 0;
  private lastCallout = '';
  private lastCalloutType: MatchHudState['lastCalloutType'] = 'info';
  private commentary: CommentaryEvent | null = null;
  private refereeCall: MatchHudState['refereeCall'] = null;
  private refCallId = 1;
  private refCallTimer = 0;
  private challengesLeft = 2;
  private activeReview: RefereeReviewState | null = null;
  private reviewTimer = 0;
  private lastLineSnapshot: {
    prevPlayerScore: number;
    prevAiScore: number;
    prevServer: ServerSide;
    lineKind: 'baseline' | 'sideline' | 'kitchen' | 'service';
    distanceCm: number;
    actualIn: boolean;
    ballX: number;
    ballZ: number;
    isNearSide: boolean;
  } | null = null;
  private lastShotSpeedMph = 0;
  private lastShotType = '';
  private lastShotQuality: MatchHudState['lastShotQuality'] = '';
  private skillChallenge: MatchHudState['skillChallenge'] = {
    id: 'dinks', title: 'Win the soft game', metric: 'dinks', target: 3, progress: 0, completed: false, reward: 60,
  };
  private phaseTimer = 0;
  private matchWinner: ServerSide | null = null;
  private matchStartTime = 0;
  private paused = false;
  private cash = 120;
  private matchReward: MatchHudState['matchReward'] = null;
  private matchStats = {
    winners: 0,
    aces: 0,
    dinks: 0,
    kitchenFaults: 0,
    unforcedErrors: 0,
    longestRally: 0,
    durationSec: 0,
  };

  // On-court player / AI kinematics
  private playerPos = new THREE.Vector3(1.4, 0, HALF_L + 0.35);
  private playerVel = new THREE.Vector3();
  private playerWalkPhase = 0;
  private playerSwingTimer = 0;
  private playerSwingType: ShotType = 'drive';
  private playerBackhand = false;
  private playerVolleyedFromKitchen = false;
  private playerRecentVolleyTime = 99; // track momentum carry into kitchen right after volley!

  private aiPos = new THREE.Vector3(-1.4, 0, -HALF_L - 0.35);
  private aiVel = new THREE.Vector3();
  private aiWalkPhase = 0;
  private aiSwingTimer = 0;
  private aiSwingType: ShotType = 'drive';
  private aiBackhand = false;
  private aiTargetPos = new THREE.Vector3(0, 0, -HALF_L);
  private aiReactDelay = 0;
  private aiLastTargetX = 0;
  private aiServePattern = 0;
  private aiHitCooldown = 0;

  private ball: BallState = {
    pos: new THREE.Vector3(1.4, 0.85, HALF_L + 0.1),
    vel: new THREE.Vector3(),
    spin: new THREE.Vector3(),
    inPlay: false,
    lastHitter: null,
    bouncesOnPlayerSide: 0,
    bouncesOnAiSide: 0,
    touchedNetThisFlight: false,
    shotType: 'serve',
  };

  // Input state
  private keys = new Set<string>();
  private aimWorld = new THREE.Vector3(-1.5, 0, -4.5);
  private usingMouseAim = false;
  private chargingShot = false;
  private chargeRatio = 0;
  private pendingShotType: ShotType = 'drive';
  private swingBufferTimer = 0;
  private hudEmitAccum = 0;
  private menuOrbitAngle = 0;
  private hitstopTimer = 0;
  private shakeAmp = 0;

  private onMatchComplete?: (info: {
    winner: ServerSide;
    mode: GameMode;
    practiceMode: boolean;
    difficulty: Difficulty;
    opponent: OpponentProfile;
    playerScore: number;
    aiScore: number;
    stats: MatchHudState['matchStats'];
    challengeComplete: boolean;
  }) => {
    total: number;
    base: number;
    rallyBonus: number;
    streakBonus: number;
    tournamentBonus: number;
    challengeBonus: number;
  };

  constructor(
    container: HTMLElement,
    initialOpponent: OpponentProfile,
    initialPaddleId: string,
    initialCash: number,
    listener: HudListener,
    onMatchComplete?: PickleballEngine['onMatchComplete']
  ) {
    this.container = container;
    this.opponent = initialOpponent;
    this.playerPaddle = getPaddleById(initialPaddleId);
    this.cash = initialCash;
    this.listener = listener;
    this.onMatchComplete = onMatchComplete;

    this.initRendererAndScene();
    this.bindEvents();
    commentator.setDuckListener((ducked) => audio.setDucking(ducked));
    commentator.setListener((ev) => {
      this.commentary = ev;
      if (!this.disposed) this.emitHud();
    });
    this.resetPointPositions('player', true);
    this.emitHud();
    this.lastTs = performance.now();
    this.scheduleNext();
  }

  private initRendererAndScene() {
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    this.container.appendChild(this.renderer.domElement);

    // Handle WebGL context loss gracefully
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    this.scene = new THREE.Scene();
    // Bright sunlit coastal sky background with matching horizon fog
    this.scene.background = new THREE.Color('#8ec5eb');
    this.scene.fog = new THREE.Fog('#b9d9ee', 26, 78);

    // Studio RoomEnvironment reflection map for metallic posts & paddle trim
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.disposables.push(envTex);
    pmrem.dispose();

    // Camera (third-person behind near baseline)
    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.2, 160);
    this.camera.position.set(1.5, 3.6, 11.4);
    this.camera.lookAt(0, 0.8, -1.5);

    // Balanced warm/cool outdoor daylight rig
    this.hemisphereLight = new THREE.HemisphereLight('#bfe2ff', '#4c6d45', 0.92);
    this.scene.add(this.hemisphereLight);

    this.sunLight = new THREE.DirectionalLight('#fff2d6', 2.05);
    this.sunLight.position.set(14, 22, 12);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 55;
    this.sunLight.shadow.camera.left = -12;
    this.sunLight.shadow.camera.right = 12;
    this.sunLight.shadow.camera.top = 14;
    this.sunLight.shadow.camera.bottom = -14;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight('#a7d5f8', 0.55);
    this.rimLight.position.set(-10, 9, -14);
    this.scene.add(this.rimLight);

    // Stadium + court environment
    const stadium = buildStadiumEnvironment(this.scene, this.anisotropy);
    this.disposables.push(...stadium.disposables);
    this.serviceBoxHighlight = stadium.serviceBoxHighlight;
    this.updateCrowdFn = stadium.updateCrowd;
    this.updateRefereesFn = stadium.updateReferees;
    this.triggerRefSignalFn = stadium.triggerRefereeSignal;
    this.applyCourtThemeFn = stadium.applyTheme;
    this.setCourtMap('courtside');

    // Player character rig (near side, z > 0, facing -Z)
    this.playerRig = buildCharacterRig({
      shirtColor: '#f8fafc',
      shortsColor: '#0f172a',
      accentColor: '#0284c7',
      skinTone: '#d9b08e',
      hairColor: '#1f1916',
      paddle: this.playerPaddle,
      anisotropy: this.anisotropy,
      shadowTex: stadium.shadowTex,
      facingNegZ: true,
    });
    this.scene.add(this.playerRig.root);

    // Opponent AI rig (far side, z < 0, facing +Z)
    this.aiRig = buildCharacterRig({
      shirtColor: this.opponent.shirtColor,
      shortsColor: this.opponent.shortsColor,
      accentColor: this.opponent.accentColor,
      skinTone: this.opponent.skinTone,
      hairColor: this.opponent.hairColor,
      paddle: getPaddleById(this.opponent.paddleId),
      anisotropy: this.anisotropy,
      shadowTex: stadium.shadowTex,
      facingNegZ: false,
    });
    this.scene.add(this.aiRig.root);

    const makeCircleGuide = (color: string) => {
      const geometry = new THREE.RingGeometry(0.46, 0.52, 40);
      const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(geometry, material);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.026;
      ring.visible = false;
      this.scene.add(ring);
      this.disposables.push(geometry, material);
      return ring;
    };
    this.playerGuideRing = makeCircleGuide('#d9f22b');
    this.opponentGuideRing = makeCircleGuide('#fb7185');

    // Perforated optic-yellow pickleball
    const ballTex = createBallTextures(this.anisotropy);
    const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 20, 16);
    const ballMat = new THREE.MeshStandardMaterial({
      map: ballTex.map,
      bumpMap: ballTex.bumpMap,
      bumpScale: 0.008,
      roughness: 0.42,
      metalness: 0.02,
      emissive: '#9db814',
      emissiveIntensity: 0.14,
    });
    this.ballMesh = new THREE.Mesh(ballGeo, ballMat);
    this.ballMesh.castShadow = true;
    this.scene.add(this.ballMesh);
    this.disposables.push(ballTex.map, ballTex.bumpMap, ballGeo, ballMat);

    // Crisp ball ground shadow decal (critical for 3D depth perception!)
    const bsGeo = new THREE.PlaneGeometry(0.28, 0.28);
    const bsMat = new THREE.MeshBasicMaterial({
      map: stadium.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    });
    this.ballShadow = new THREE.Mesh(bsGeo, bsMat);
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.position.y = 0.015;
    this.scene.add(this.ballShadow);
    this.disposables.push(bsGeo, bsMat);

    // Player ground aim reticle on opponent's court
    const retGeo = new THREE.RingGeometry(0.2, 0.27, 28);
    const retMat = new THREE.MeshBasicMaterial({
      color: '#f8fafc',
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimReticle = new THREE.Mesh(retGeo, retMat);
    this.aimReticle.rotation.x = -Math.PI / 2;
    this.aimReticle.position.y = 0.02;
    this.aimReticle.visible = false;
    this.scene.add(this.aimReticle);
    this.disposables.push(retGeo, retMat);

    // Incoming ball predicted landing marker (on player's side)
    const lrGeo = new THREE.RingGeometry(0.18, 0.25, 28);
    const lrMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.landingRing = new THREE.Mesh(lrGeo, lrMat);
    this.landingRing.rotation.x = -Math.PI / 2;
    this.landingRing.position.y = 0.018;
    this.landingRing.visible = false;
    this.scene.add(this.landingRing);
    this.disposables.push(lrGeo, lrMat);

    // Bounce / Hit shockwave ring
    const irGeo = new THREE.RingGeometry(0.1, 0.16, 24);
    const irMat = new THREE.MeshBasicMaterial({
      color: '#d9f22b',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.impactRing = new THREE.Mesh(irGeo, irMat);
    this.impactRing.rotation.x = -Math.PI / 2;
    this.impactRing.position.y = 0.022;
    this.scene.add(this.impactRing);
    this.disposables.push(irGeo, irMat);

    // Subtle flight trail ribbon line
    const trailPts = 14;
    this.trailPositions = new Float32Array(trailPts * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    const trailMat = new THREE.LineBasicMaterial({
      color: '#fef08a',
      transparent: true,
      opacity: 0.42,
    });
    this.trailLine = new THREE.Line(trailGeo, trailMat);
    this.trailLine.frustumCulled = false;
    this.scene.add(this.trailLine);
    this.disposables.push(trailGeo, trailMat);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private bindEvents() {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.addEventListener('contextmenu', this.handleContextMenu);
  }

  private handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    audio.unlock();
    this.keys.add(e.code);
    if (this.networkRole === 'guest') this.sendGuestControls();

    if (e.code === 'Escape' && this.screen === 'playing') {
      this.togglePause();
      return;
    }
    if (this.screen !== 'playing' || this.paused) return;

    if (e.repeat) return;

    if (e.code === 'Space') {
      this.beginChargeShot('drive');
    } else if (e.code === 'KeyE' || e.code === 'KeyK') {
      this.triggerInstantShot('dink');
    } else if (e.code === 'KeyQ' || e.code === 'KeyL') {
      this.triggerInstantShot('lob');
    } else if (e.code === 'KeyF') {
      this.triggerInstantShot('slice');
    } else if (e.code === 'KeyC') {
      this.requestChallenge();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (this.networkRole === 'guest') this.sendGuestControls();
    if (this.screen !== 'playing' || this.paused) return;
    if (e.code === 'Space' && this.chargingShot) {
      this.releaseShot();
    }
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (this.screen !== 'playing') return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    _mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    _raycaster.setFromCamera(_mouseNdc, this.camera);
    if (_raycaster.ray.intersectPlane(_groundPlane, _vecA)) {
      const targetSide = this.networkRole === 'guest'
        ? _vecA.z > 0.3 && _vecA.z < HALF_L + 1.5
        : _vecA.z < -0.3 && _vecA.z > -HALF_L - 1.5;
      if (targetSide && Math.abs(_vecA.x) < HALF_W + 1.5) {
        this.aimWorld.x = THREE.MathUtils.clamp(_vecA.x, -HALF_W + 0.15, HALF_W - 0.15);
        this.aimWorld.z = this.networkRole === 'guest'
          ? THREE.MathUtils.clamp(_vecA.z, 0.4, HALF_L - 0.15)
          : THREE.MathUtils.clamp(_vecA.z, -HALF_L + 0.15, -0.5);
        this.usingMouseAim = true;
        if (this.networkRole === 'guest') {
          this.networkSend?.({ type: 'action', action: { kind: 'aim', aimX: this.aimWorld.x, aimZ: this.aimWorld.z } });
        }
      }
    }
  };

  private handlePointerDown = (e: PointerEvent) => {
    audio.unlock();
    if (this.screen !== 'playing' || this.paused) return;
    if (e.button === 0) {
      this.beginChargeShot('drive');
    } else if (e.button === 2) {
      this.triggerInstantShot('dink');
    } else if (e.button === 1) {
      e.preventDefault();
      this.triggerInstantShot('slice');
    }
  };

  private handlePointerUp = () => {
    if (this.screen !== 'playing' || this.paused) return;
    if (this.chargingShot) {
      this.releaseShot();
    }
  };

  private beginChargeShot(type: ShotType) {
    this.pendingShotType = type;
    this.chargingShot = true;
    this.chargeRatio = 0;
  }

  private releaseShot() {
    this.chargingShot = false;
    if (this.networkRole === 'guest') this.sendGuestShot(this.pendingShotType, this.chargeRatio);
    else this.attemptPlayerShot(this.pendingShotType, this.chargeRatio);
    this.chargeRatio = 0;
  }

  private triggerInstantShot(type: ShotType) {
    this.chargingShot = false;
    if (this.networkRole === 'guest') this.sendGuestShot(type, 0.35);
    else this.attemptPlayerShot(type, 0);
  }

  private sendGuestControls() {
    const pressed = (...codes: string[]) => codes.some((code) => this.keys.has(code));
    // The guest plays from the opposite end of the court, so their horizontal
    // input must be mirrored when it is applied to the host's world coordinates.
    const moveX = (pressed('KeyA', 'ArrowLeft') ? 1 : 0) - (pressed('KeyD', 'ArrowRight') ? 1 : 0);
    const moveZ = (pressed('KeyW', 'ArrowUp') ? 1 : 0) - (pressed('KeyS', 'ArrowDown') ? 1 : 0);
    this.networkSend?.({ type: 'action', action: { kind: 'control', moveX, moveZ } });
  }

  private sendGuestShot(shotType: ShotType, charge: number) {
    let requestType = shotType;
    if (this.phase === 'pre_serve') {
      if (this.server !== 'ai') return;
      requestType = 'serve';
    } else if (!this.ball.inPlay || this.ball.lastHitter !== 'player') {
      return;
    }
    this.networkSend?.({
      type: 'action',
      action: {
        kind: 'shot',
        shotType: requestType,
        charge,
        aimX: this.aimWorld.x,
        aimZ: this.aimWorld.z,
      },
    });
  }

  // ---- Public API for React Shell ----

  public setScreen(screen: MatchHudState['screen']) {
    this.screen = screen;
    this.paused = false;
    this.aimReticle.visible = screen === 'playing';
    this.playerGuideRing.visible = screen === 'playing' && this.playerGuideEnabled;
    this.opponentGuideRing.visible = screen === 'playing' && this.opponentGuideEnabled;
    audio.setMusicIntensity(screen === 'playing' ? 'match' : 'menu');
    if (screen !== 'playing' && screen !== 'result') {
      commentator.stopAll();
    }
    this.emitHud();
  }

  public setCash(cash: number) {
    this.cash = cash;
    this.emitHud();
  }

  public configureMultiplayer(role: 'offline' | 'host' | 'guest', send: ((message: Record<string, unknown>) => void) | null = null) {
    this.networkRole = role;
    this.networkSend = send;
    this.remoteShot = null;
    // Guest shots travel from the far baseline toward the host's (+Z) court.
    // The offline default aim is on the opposite half and would send a guest's
    // first shot into the net if they shoot before moving the mouse.
    if (role === 'guest') {
      this.aimWorld.set(0, 0, HALF_L - 0.7);
      this.usingMouseAim = false;
    } else if (role === 'host' || role === 'offline') {
      this.aimWorld.set(0, 0, -HALF_L + 0.7);
      this.usingMouseAim = false;
    }
  }

  public applyRemoteAction(action: MultiplayerAction) {
    if (this.networkRole !== 'host') return;
    if (action.kind === 'control') {
      this.remoteMoveX = THREE.MathUtils.clamp(Number(action.moveX) || 0, -1, 1);
      this.remoteMoveZ = THREE.MathUtils.clamp(Number(action.moveZ) || 0, -1, 1);
    } else if (action.kind === 'aim') {
      this.remoteAimX = THREE.MathUtils.clamp(Number(action.aimX) || 0, -HALF_W + 0.15, HALF_W - 0.15);
      this.remoteAimZ = THREE.MathUtils.clamp(Number(action.aimZ) || HALF_L - 0.4, 0.4, HALF_L - 0.15);
      this.aimWorld.set(this.remoteAimX, 0, this.remoteAimZ);
    } else if (action.kind === 'shot' && action.shotType) {
      this.remoteShot = {
        ...action,
        charge: THREE.MathUtils.clamp(Number(action.charge) || 0, 0, 1),
        aimX: THREE.MathUtils.clamp(Number(action.aimX) || this.remoteAimX, -HALF_W + 0.15, HALF_W - 0.15),
        aimZ: THREE.MathUtils.clamp(Number(action.aimZ) || this.remoteAimZ, 0.4, HALF_L - 0.15),
      };
      if (this.phase === 'pre_serve' && this.server === 'ai' && action.shotType === 'serve') {
        this.performAiShot(this.remoteShot);
        this.remoteShot = null;
      }
    }
  }

  public applyNetworkSnapshot(snapshot: MultiplayerSnapshot) {
    if (this.networkRole !== 'guest') return;
    this.networkSnapshot = snapshot;
    this.playerPos.set(snapshot.player.x, 0, snapshot.player.z);
    this.playerVel.set(snapshot.player.vx, 0, snapshot.player.vz);
    this.aiPos.set(snapshot.opponent.x, 0, snapshot.opponent.z);
    this.aiVel.set(snapshot.opponent.vx, 0, snapshot.opponent.vz);
    this.ball.pos.set(snapshot.ball.x, snapshot.ball.y, snapshot.ball.z);
    this.ball.vel.set(snapshot.ball.vx, snapshot.ball.vy, snapshot.ball.vz);
    this.ball.inPlay = snapshot.ball.inPlay;
    this.ball.lastHitter = snapshot.ball.lastHitter;
    this.ball.bouncesOnPlayerSide = snapshot.ball.bouncesPlayer;
    this.ball.bouncesOnAiSide = snapshot.ball.bouncesOpponent;
    this.ball.shotType = snapshot.ball.shotType;
    this.ball.touchedNetThisFlight = snapshot.ball.touchedNet;
    this.playerScore = snapshot.playerScore;
    this.aiScore = snapshot.opponentScore;
    this.server = snapshot.server;
    this.phase = snapshot.phase;
    this.phaseTimer = snapshot.phaseTimer;
    this.matchWinner = snapshot.matchWinner;
    this.lastCallout = snapshot.lastCallout;
    this.lastCalloutType = snapshot.lastCalloutType;
    this.lastShotSpeedMph = snapshot.lastShotSpeedMph;
    this.lastShotType = snapshot.lastShotType;
    this.lastShotQuality = snapshot.lastShotQuality;
    this.screen = snapshot.screen;
    this.emitHud();
  }

  public setEquippedPaddle(paddleId: string) {
    this.playerPaddle = getPaddleById(paddleId);
    equipCharacterPaddle(this.playerRig, this.playerPaddle, this.anisotropy);
    this.emitHud();
  }

  public setMuted(muted: boolean) {
    audio.setMuted(muted);
    commentator.setMasterMuted(muted);
  }

  public setCourtMap(map: CourtMap) {
    const palettes: Record<CourtMap, { sky: string; fog: string; hemi: string; ground: string; hemiPower: number; sun: string; sunPower: number; rim: string; rimPower: number; envPower: number }> = {
      courtside: { sky: '#8ec5eb', fog: '#b9d9ee', hemi: '#bfe2ff', ground: '#4c6d45', hemiPower: 0.92, sun: '#fff2d6', sunPower: 2.05, rim: '#a7d5f8', rimPower: 0.55, envPower: 1 },
      vice_city: { sky: '#09051d', fog: '#170b38', hemi: '#7462aa', ground: '#17102f', hemiPower: 0.62, sun: '#9775d5', sunPower: 0.28, rim: '#38eaff', rimPower: 1.2, envPower: 0.38 },
      block_party: { sky: '#94c8f2', fog: '#c4deed', hemi: '#d9eeff', ground: '#547742', hemiPower: 1.08, sun: '#fff0c0', sunPower: 2.15, rim: '#a6d8ff', rimPower: 0.45, envPower: 0.9 },
    };
    const palette = palettes[map];
    this.scene.background = new THREE.Color(palette.sky);
    this.scene.fog = new THREE.Fog(palette.fog, map === 'vice_city' ? 20 : 26, map === 'vice_city' ? 68 : 78);
    this.hemisphereLight.color.set(palette.hemi);
    this.hemisphereLight.groundColor.set(palette.ground);
    this.hemisphereLight.intensity = palette.hemiPower;
    this.sunLight.color.set(palette.sun);
    this.sunLight.intensity = palette.sunPower;
    this.rimLight.color.set(palette.rim);
    this.rimLight.intensity = palette.rimPower;
    this.scene.environmentIntensity = palette.envPower;
    this.applyCourtThemeFn?.(map);
  }

  public setCircleGuides(playerEnabled: boolean, opponentEnabled: boolean) {
    this.playerGuideEnabled = playerEnabled;
    this.opponentGuideEnabled = opponentEnabled;
    const inMatch = this.screen === 'playing';
    this.playerGuideRing.visible = inMatch && playerEnabled;
    this.opponentGuideRing.visible = inMatch && opponentEnabled;
  }

  public togglePause() {
    if (this.screen !== 'playing') return;
    this.paused = !this.paused;
    if (this.paused) commentator.cancelSpeech();
    this.emitHud();
  }

  public startMatch(opts: {
    mode: GameMode;
    difficulty: Difficulty;
    opponent: OpponentProfile;
    targetScore?: number;
    practiceMode?: boolean;
  }) {
    audio.unlock();
    this.mode = opts.mode;
    this.practiceMode = Boolean(opts.practiceMode);
    this.playerShotCounts = { drive: 0, dink: 0, lob: 0, slice: 0, smash: 0, serve: 0 };
    this.difficulty = opts.difficulty;
    this.opponent = opts.opponent;
    this.targetScore = opts.targetScore ?? 11;
    this.playerScore = 0;
    this.aiScore = 0;
    this.server = 'player';
    this.matchWinner = null;
    this.matchReward = null;
    this.paused = false;
    this.matchStartTime = performance.now();
    this.matchStats = {
      winners: 0,
      aces: 0,
      dinks: 0,
      kitchenFaults: 0,
      unforcedErrors: 0,
      longestRally: 0,
      durationSec: 0,
    };
    const challenges: Array<Pick<MatchHudState['skillChallenge'], 'id' | 'title' | 'metric' | 'target'>> = [
      { id: 'dinks', title: 'Win the soft game', metric: 'dinks', target: 3 },
      { id: 'winners', title: 'Put it away', metric: 'winners', target: 2 },
      { id: 'ace', title: 'Find the line', metric: 'aces', target: 1 },
      { id: 'rally', title: 'Build the point', metric: 'longestRally', target: 6 },
    ];
    const challenge = challenges[Math.floor(Math.random() * challenges.length)];
    this.skillChallenge = { ...challenge, progress: 0, completed: false, reward: 60 };
    this.lastShotQuality = '';

    // Apply opponent appearance & real paddle
    this.aiRig.shirtMat.color.set(this.opponent.shirtColor);
    this.aiRig.shortsMat.color.set(this.opponent.shortsColor);
    this.aiRig.accentMat.color.set(this.opponent.accentColor);
    this.aiRig.skinMat.color.set(this.opponent.skinTone);
    this.aiRig.hairMat.color.set(this.opponent.hairColor);
    equipCharacterPaddle(this.aiRig, getPaddleById(this.opponent.paddleId), this.anisotropy);

    this.screen = 'playing';
    this.aimReticle.visible = true;
    this.playerGuideRing.visible = this.playerGuideEnabled;
    this.opponentGuideRing.visible = this.opponentGuideEnabled;
    this.crowdExcitement = 0.55;
    this.challengesLeft = 2;
    this.activeReview = null;
    this.refereeCall = null;
    this.lastLineSnapshot = null;
    audio.setMusicIntensity(this.mode === 'tournament' ? 'matchpoint' : 'match');
    audio.playWhistle('short');
    this.resetPointPositions('player', true);
    this.showCallout(this.server === 'player' ? 'YOU SERVE · 0-0' : `${this.opponent.name.toUpperCase()} SERVES · 0-0`, 'info');
    this.setRefereeCall('PLAY', 'Officials ready · 2 challenges each', 'in', false, 2.2);
    commentator.onMatchStart(this.mode, this.opponent.name);
    this.emitHud();
  }

  private setRefereeCall(
    label: string,
    detail: string,
    signal: RefereeSignal,
    challengeable = false,
    duration = 2.4
  ) {
    this.refereeCall = { label, detail, signal, challengeable, id: this.refCallId++ };
    this.refCallTimer = duration;
    this.triggerRefSignalFn?.(signal, Math.max(1.8, duration));
  }

  public requestChallenge() {
    if (
      this.screen !== 'playing' ||
      this.paused ||
      this.activeReview?.active ||
      this.challengesLeft <= 0 ||
      this.phase !== 'point_over' ||
      !this.refereeCall?.challengeable ||
      !this.lastLineSnapshot
    ) {
      return;
    }

    const snap = this.lastLineSnapshot;
    audio.playWhistle('double');
    this.activeReview = {
      active: true,
      status: 'reviewing',
      calledLabel: 'OUT',
      verdictLabel: 'Reviewing official line camera...',
      lineKind: snap.lineKind,
      distanceCm: snap.distanceCm,
      ballX: snap.ballX,
      ballZ: snap.ballZ,
      isNearSide: snap.isNearSide,
    };
    this.reviewTimer = 2.2;
    this.refereeCall = {
      label: 'VIDEO REVIEW',
      detail: 'Checking exact landing spot',
      signal: 'net',
      challengeable: false,
      id: this.refCallId++,
    };
    commentator.onChallengeStart();
    this.emitHud();
  }

  private getServeCourtSide(): 'right' | 'left' {
    const score = this.server === 'player' ? this.playerScore : this.aiScore;
    return score % 2 === 0 ? 'right' : 'left';
  }

  private resetPointPositions(server: ServerSide, initial = false) {
    this.server = server;
    this.phase = 'pre_serve';
    this.phaseTimer = server === 'ai' ? 1.15 : 0;
    this.rallyCount = 0;
    this.playerVolleyedFromKitchen = false;
    this.playerRecentVolleyTime = 99;
    this.trailHistory.length = 0;

    const side = this.getServeCourtSide();
    // Player serves from right (+X) when score is even, left (-X) when odd
    // AI serves from its own right (-X) when even, left (+X) when odd
    const playerX = side === 'right' ? 1.45 : -1.45;
    const aiX = side === 'right' ? -1.45 : 1.45;

    this.playerPos.set(playerX, 0, HALF_L + 0.35);
    this.aiPos.set(aiX, 0, -HALF_L - 0.35);
    this.playerVel.set(0, 0, 0);
    this.aiVel.set(0, 0, 0);
    this.aiHitCooldown = 0;
    this.aiLastTargetX = 0;

    // Default aim reticle to opponent's diagonal service box when player serves
    if (server === 'player') {
      this.aimWorld.set(side === 'right' ? -1.55 : 1.55, 0, -4.75);
      this.updateServiceHighlight(true, side, true);
    } else {
      this.aimWorld.set(0, 0, -4.5);
      this.updateServiceHighlight(true, side, false);
    }

    this.ball.inPlay = false;
    this.ball.lastHitter = null;
    this.ball.bouncesOnPlayerSide = 0;
    this.ball.bouncesOnAiSide = 0;
    this.ball.touchedNetThisFlight = false;
    this.ball.vel.set(0, 0, 0);
    this.ball.spin.set(0, 0, 0);
    this.syncHeldBall();

    if (!initial) {
      this.emitHud();
    }
  }

  private updateServiceHighlight(visible: boolean, side: 'right' | 'left', targetIsAi: boolean) {
    this.serviceBoxHighlight.visible = visible;
    if (!visible) return;
    const boxCenterZ = targetIsAi ? -(NVZ_DIST + (HALF_L - NVZ_DIST) / 2) : NVZ_DIST + (HALF_L - NVZ_DIST) / 2;
    const expectNegX = targetIsAi ? side === 'right' : side === 'left';
    this.serviceBoxHighlight.position.set(expectNegX ? -HALF_W / 2 : HALF_W / 2, 0.008, boxCenterZ);
  }

  private syncHeldBall() {
    if (this.server === 'player') {
      this.ball.pos.set(this.playerPos.x - 0.24, 0.92, this.playerPos.z - 0.26);
    } else {
      this.ball.pos.set(this.aiPos.x + 0.24, 0.92, this.aiPos.z + 0.26);
    }
  }

  private showCallout(text: string, type: MatchHudState['lastCalloutType']) {
    this.lastCallout = text;
    this.lastCalloutType = type;
  }

  private triggerImpactRing(x: number, z: number, colorHex: string) {
    this.impactRing.position.set(x, 0.025, z);
    (this.impactRing.material as THREE.MeshBasicMaterial).color.set(colorHex);
    this.impactRingAge = 0;
  }

  /** Attempt player shot (serve if pre_serve, or groundstroke/dink/lob/slice/smash during play) */
  private attemptPlayerShot(requestedType: ShotType, charge: number) {
    if (this.phase === 'point_over' || this.phase === 'match_over') return;

    // 1. Official Underhand Serve
    if (this.phase === 'pre_serve' && this.server === 'player') {
      // Must stay behind baseline when serving
      const side = this.getServeCourtSide();
      const expectedTargetX = side === 'right' ? -1.55 : 1.55;
      const target = new THREE.Vector3(
        this.usingMouseAim
          ? THREE.MathUtils.clamp(this.aimWorld.x, side === 'right' ? -HALF_W + 0.25 : 0.25, side === 'right' ? -0.25 : HALF_W - 0.25)
          : expectedTargetX + (Math.random() - 0.5) * 0.4,
        0,
        this.usingMouseAim
          ? THREE.MathUtils.clamp(this.aimWorld.z, -HALF_L + 0.35, -NVZ_DIST - 0.45)
          : -5.1 + (Math.random() - 0.5) * 0.4
      );

      this.ball.pos.set(this.playerPos.x + 0.16, 0.82, this.playerPos.z - 0.28);
      const shot = computePaddleShot(this.ball.pos, target, 'serve', this.playerPaddle, true, charge, 0.96);
      this.ball.vel.copy(shot.vel);
      this.ball.spin.copy(shot.spin);
      this.ball.inPlay = true;
      this.ball.lastHitter = 'player';
      this.ball.bouncesOnPlayerSide = 0;
      this.ball.bouncesOnAiSide = 0;
      this.ball.touchedNetThisFlight = false;
      this.ball.shotType = 'serve';

      this.phase = 'serve_flight';
      this.updateServiceHighlight(false, side, true);
      this.playerSwingTimer = 0.28;
      this.playerSwingType = 'serve';
      this.lastShotSpeedMph = shot.speedMph;
      this.lastShotType = 'Serve';
      this.lastShotQuality = charge >= 0.72 ? 'Pure' : 'Clean';
      this.trailHistory.length = 0;
      this.aiReactDelay = this.opponent.difficulty === 'pro' ? 0.10 : this.opponent.difficulty === 'competitive' ? 0.17 : 0.25;
      audio.playTennisBallHit(0.75 + charge * 0.2, false);
      this.emitHud();
      return;
    }

    // 2. Active rally contact check (generous reach scaled by paddle's reach stat!)
    if (!this.ball.inPlay || this.ball.lastHitter === 'player') {
      this.swingBufferTimer = 0.18;
      this.pendingShotType = requestedType;
      return;
    }

    const reachBonus = ((this.playerPaddle.stats.reach - 60) / 40) * 0.34;
    const hitRadiusX = 1.62 + reachBonus;
    const hitRadiusZ = 1.85 + reachBonus;
    const dx = Math.abs(this.ball.pos.x - this.playerPos.x);
    const dz = Math.abs(this.ball.pos.z - this.playerPos.z);

    if (dx > hitRadiusX || dz > hitRadiusZ || this.ball.pos.y > 2.85 || this.ball.pos.z < 0.05) {
      // Buffer swing slightly if ball is close and approaching
      if (this.ball.pos.z > -1.2 && this.ball.vel.z > 0) {
        this.swingBufferTimer = 0.22;
        this.pendingShotType = requestedType;
      } else {
        this.playerSwingTimer = 0.24;
        this.playerSwingType = requestedType;
      }
      return;
    }

    // Determine effective shot type (auto-upgrade high ball at net to Smash!)
    let shotType: ShotType = requestedType;
    if (requestedType === 'drive' && this.ball.pos.y > 1.48 && this.playerPos.z < 4.4) {
      shotType = 'smash';
    }

    const isVolley = this.ball.bouncesOnPlayerSide === 0;

    // USA Pickleball Rule Check #1: Two-Bounce Rule (cannot volley the return of serve!)
    if (this.phase === 'third_shot_bounce_wait' && isVolley) {
      this.playerSwingTimer = 0.26;
      this.awardPoint('ai', 'Two-Bounce Fault! Third shot must bounce', 'fault');
      return;
    }
    if (this.phase === 'serve_flight' && isVolley) {
      this.playerSwingTimer = 0.26;
      this.awardPoint('ai', 'Serve must bounce first', 'fault');
      return;
    }

    // USA Pickleball Rule Check #2: Non-Volley Zone (Kitchen) Fault!
    const inKitchenNow = isInKitchen(this.playerPos.x, this.playerPos.z, true);
    if (isVolley && inKitchenNow) {
      this.matchStats.kitchenFaults++;
      this.playerSwingTimer = 0.26;
      this.awardPoint('ai', 'Kitchen Fault! No volleying in NVZ', 'fault');
      return;
    }

    if (isVolley) {
      this.playerVolleyedFromKitchen = false;
      this.playerRecentVolleyTime = 0; // Watch momentum carry into kitchen for next 0.55s!
    }

    // Determine target point on AI's court
    const target = new THREE.Vector3();
    if (this.usingMouseAim) {
      target.copy(this.aimWorld);
      if (shotType === 'dink') {
        // Clamp dink gently into opponent's NVZ kitchen!
        target.z = THREE.MathUtils.clamp(target.z, -NVZ_DIST + 0.12, -0.65);
        target.x = THREE.MathUtils.clamp(target.x, -HALF_W + 0.22, HALF_W - 0.22);
      } else if (shotType === 'lob') {
        target.z = THREE.MathUtils.clamp(target.z, -HALF_L + 0.35, -4.6);
      }
    } else {
      // Smart directional aim with A/D steering
      let dirX = 0;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) dirX = -1.75;
      else if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) dirX = 1.75;
      else dirX = this.aiPos.x > 0 ? -1.45 : 1.45;

      if (shotType === 'dink') {
        target.set(dirX * 0.9, 0, -1.35);
      } else if (shotType === 'lob') {
        target.set(dirX * 0.75, 0, -5.85);
      } else if (shotType === 'smash') {
        target.set(dirX * 1.1, 0, -3.6);
      } else {
        target.set(dirX, 0, -5.45);
      }
    }

    // Sweet-spot timing quality from distance to player body
    const distScore = 1 - THREE.MathUtils.clamp(Math.hypot(dx, dz) / 2.2, 0, 1);
    const timing = THREE.MathUtils.clamp(0.48 + distScore * 0.52, 0.4, 1);

    const shot = computePaddleShot(
      this.ball.pos,
      target,
      shotType,
      this.playerPaddle,
      true,
      charge,
      timing
    );

    this.ball.vel.copy(shot.vel);
    this.ball.spin.copy(shot.spin);
    this.ball.lastHitter = 'player';
    this.ball.bouncesOnPlayerSide = 0;
    this.ball.bouncesOnAiSide = 0;
    this.ball.touchedNetThisFlight = false;
    this.ball.shotType = shotType;

    // Advance two-bounce state machine cleanly
    const wasThirdShot = this.phase === 'third_shot_bounce_wait';
    if (this.phase === 'return_bounce_wait') {
      this.phase = 'third_shot_bounce_wait';
    } else if (this.phase === 'third_shot_bounce_wait') {
      this.phase = 'rally';
    }

    this.rallyCount++;
    this.playerShotCounts[shotType]++;
    this.matchStats.longestRally = Math.max(this.matchStats.longestRally, this.rallyCount);
    if (shotType === 'dink') this.matchStats.dinks++;

    this.playerBackhand = this.ball.pos.x < this.playerPos.x - 0.12;
    this.playerSwingTimer = 0.34;
    this.playerSwingType = shotType;
    this.lastShotSpeedMph = shot.speedMph;
    this.lastShotQuality = timing >= 0.88 ? 'Pure' : timing >= 0.7 ? 'Clean' : 'Stretched';
    this.lastShotType =
      shotType === 'smash' ? 'Smash' :
      shotType === 'dink' ? 'Dink' :
      shotType === 'lob' ? 'Lob' :
      shotType === 'slice' ? 'Slice' : 'Drive';
    this.swingBufferTimer = 0;
    this.aiReactDelay = this.opponent.difficulty === 'pro' ? 0.10 : this.opponent.difficulty === 'competitive' ? 0.17 : 0.26;

    const isSoft = shotType === 'dink' || shotType === 'lob';
    audio.playTennisBallHit(shotType === 'smash' ? 1.0 : isSoft ? 0.42 : 0.78 + charge * 0.18, isSoft);
    this.triggerImpactRing(this.ball.pos.x, this.ball.pos.z, shotType === 'smash' ? '#fb923c' : this.lastShotQuality === 'Pure' ? '#d9f22b' : '#38bdf8');
    commentator.onShot(shotType, true, this.opponent.name, this.rallyCount, wasThirdShot, shot.speedMph);

    if (shotType === 'smash') {
      this.hitstopTimer = 0.025;
      this.shakeAmp = 0.09;
    } else if (timing > 0.85 && !isSoft) {
      this.shakeAmp = 0.035;
    }
    this.emitHud();
  }

  /** Tactical AI brain for serve variety, third-shot drops/drives, dink battles, smashes, lobs, and passing shots */
  private performAiShot(remoteAction: MultiplayerAction | null = null) {
    if (this.phase === 'pre_serve' && this.server === 'ai') {
      const side = this.getServeCourtSide();
      // Rotate serve placement: deep wide corner, sharp T-serve, or deep body jam!
      const sign = side === 'right' ? 1 : -1;
      const pattern = this.aiServePattern % 3;
      this.aiServePattern++;
      const targetX = remoteAction?.aimX != null ? THREE.MathUtils.clamp(remoteAction.aimX, -HALF_W + 0.4, HALF_W - 0.4) : (
        pattern === 0
          ? sign * (HALF_W - 0.58) // wide angle pulling player off court
          : pattern === 1
          ? sign * 0.42            // sharp T-serve down the centerline
          : sign * 1.65);           // deep body serve
      const targetZ = remoteAction?.aimZ != null
        ? THREE.MathUtils.clamp(remoteAction.aimZ, NVZ_DIST + 0.45, HALF_L - 0.35)
        : (pattern === 2 ? HALF_L - 0.55 : HALF_L - 0.72 + (Math.random() - 0.5) * 0.45);
      this.ball.pos.set(this.aiPos.x - 0.16, 0.84, this.aiPos.z + 0.28);

      const aiPaddle = getPaddleById(this.opponent.paddleId);
      const servePower = this.opponent.difficulty === 'pro' ? 0.65 : this.opponent.difficulty === 'competitive' ? 0.5 : 0.35;
      const shot = computePaddleShot(
        this.ball.pos,
        new THREE.Vector3(targetX, 0, targetZ),
        'serve',
        aiPaddle,
        false,
        remoteAction?.charge ?? servePower,
        0.97
      );
      this.ball.vel.copy(shot.vel);
      this.ball.spin.copy(shot.spin);
      this.ball.inPlay = true;
      this.ball.lastHitter = 'ai';
      this.ball.bouncesOnPlayerSide = 0;
      this.ball.bouncesOnAiSide = 0;
      this.ball.touchedNetThisFlight = false;
      this.ball.shotType = 'serve';
      this.phase = 'serve_flight';
      this.aiLastTargetX = targetX;
      this.aiHitCooldown = 0.32;
      this.updateServiceHighlight(false, side, false);
      this.aiSwingTimer = 0.28;
      this.aiSwingType = 'serve';
      this.lastShotSpeedMph = shot.speedMph;
      this.lastShotType = 'Serve';
      this.lastShotQuality = 'Clean';
      audio.playTennisBallHit(0.76, false);
      this.emitHud();
      return;
    }

    // Active rally tactical shot selection
    const aiPaddle = getPaddleById(this.opponent.paddleId);
    const mustBounceWait = this.phase === 'third_shot_bounce_wait' || this.phase === 'serve_flight';
    const isVolley = this.ball.bouncesOnAiSide === 0;
    if (mustBounceWait && isVolley) return;

    // Evaluate court geometry & player positioning
    const playerDepth = this.playerPos.z; // 0 = net, 2.13 = NVZ line, 6.7 = baseline
    const playerAtNet = playerDepth < 3.45;
    const playerDeep = playerDepth > 4.65;
    const playerWideLeft = this.playerPos.x < -1.1;
    const playerWideRight = this.playerPos.x > 1.1;
    const incomingSpeed = this.ball.vel.length();
    const isStretched = Math.hypot(this.ball.pos.x - this.aiPos.x, this.ball.pos.z - this.aiPos.z) > 1.12;
    const aiAtNet = Math.abs(this.aiPos.z) < 3.45;
    const isPopUp = this.ball.pos.y > 1.38 && Math.abs(this.aiPos.z) < 4.55;
    const isMidHigh = this.ball.pos.y > 1.08 && aiAtNet;
    const skillFactor = this.opponent.difficulty === 'pro' ? 1.0 : this.opponent.difficulty === 'competitive' ? 0.85 : 0.68;
    const trackedShots = this.playerShotCounts.drive + this.playerShotCounts.dink + this.playerShotCounts.lob + this.playerShotCounts.slice + this.playerShotCounts.smash;
    const leansOnDinks = trackedShots >= 6 && this.playerShotCounts.dink / trackedShots > 0.48;
    const leansOnPower = trackedShots >= 6 && (this.playerShotCounts.drive + this.playerShotCounts.smash) / trackedShots > 0.72;

    let shotType: ShotType = 'drive';
    let tx = 0;
    let tz = 5.2;
    let chargeBoost = this.opponent.powerScale * 0.42;

    // Pick open-court X away from player (smartly alternating corners!)
    const farSideSign = this.playerPos.x >= 0 ? -1 : 1;
    const chooseOpenCornerX = (tightness = 0.72) => {
      if (playerWideRight) return -(HALF_W - 0.55 - (1 - tightness) * 0.65);
      if (playerWideLeft) return HALF_W - 0.55 - (1 - tightness) * 0.65;
      // Avoid repeating exact same corner when player recovered centrally
      if (Math.abs(this.playerPos.x) < 0.75) {
        const altSign = this.aiLastTargetX >= 0 ? -1 : 1;
        return altSign * (HALF_W - 0.75 - Math.random() * 0.55);
      }
      return farSideSign * (HALF_W - 0.68 - Math.random() * 0.52);
    };

    if (isPopUp && !isStretched) {
      // Aggressive put-away overhead smash into the open angle!
      shotType = 'smash';
      tx = chooseOpenCornerX(0.88);
      tz = playerAtNet ? 4.3 + Math.random() * 1.1 : 2.9 + Math.random() * 0.9;
      chargeBoost = 0.62 + skillFactor * 0.35;
    } else if (this.phase === 'return_bounce_wait') {
      // Official pickleball tactic: deep high-margin return toward back corner so AI can sprint to NVZ!
      shotType = Math.random() < 0.25 ? 'slice' : 'drive';
      tx = chooseOpenCornerX(0.65);
      tz = HALF_L - 0.65 - Math.random() * 0.55;
      chargeBoost = 0.38;
    } else if (this.phase === 'third_shot_bounce_wait') {
      // Classic 3rd-shot decision: drop softly into Kitchen if player rushed net, else drive deep!
      if (playerAtNet && Math.random() < 0.55 + this.opponent.dinkBias * 0.4) {
        shotType = 'dink';
        tx = chooseOpenCornerX(0.7);
        tz = 1.18 + Math.random() * 0.68;
      } else {
        shotType = 'drive';
        tx = chooseOpenCornerX(0.75);
        tz = HALF_L - 0.85 - Math.random() * 0.6;
        chargeBoost = 0.55;
      }
    } else if (leansOnDinks && aiAtNet && Math.random() < 0.34) {
      // After a steady diet of dinks, look for a speed-up to break the pattern.
      shotType = isMidHigh ? 'drive' : 'dink';
      tx = chooseOpenCornerX(0.82);
      tz = isMidHigh ? 3.55 + Math.random() * 0.8 : 1.25 + Math.random() * 0.45;
      chargeBoost = 0.5 + skillFactor * 0.18;
    } else if (leansOnPower && playerAtNet && Math.random() < 0.28 + this.opponent.lobBias) {
      // Frequent power shots invite a change of height and pace.
      shotType = 'lob';
      tx = chooseOpenCornerX(0.68);
      tz = HALF_L - 0.8 - Math.random() * 0.5;
      chargeBoost = 0.24;
    } else if (isStretched || incomingSpeed > 15.5) {
      // Under heavy pressure: soft reset dink or low-skidding defensive slice to buy recovery time!
      if (Math.random() < 0.52) {
        shotType = 'dink';
        tx = THREE.MathUtils.clamp(-this.playerPos.x * 0.5, -1.6, 1.6);
        tz = 1.45 + Math.random() * 0.45;
      } else {
        shotType = 'slice';
        tx = chooseOpenCornerX(0.6);
        tz = 5.1 + Math.random() * 0.8;
      }
    } else if (playerDeep && Math.random() < 0.56 + this.opponent.dinkBias * 0.25) {
      // Player stuck back at baseline: hit a devilish angled short drop into the Kitchen!
      shotType = 'dink';
      tx = chooseOpenCornerX(0.84);
      tz = 1.05 + Math.random() * 0.62;
    } else if (playerDepth < 2.95 && Math.random() < this.opponent.lobBias + 0.08) {
      // Player crowding right on the Kitchen line: smart topspin lob over their head!
      shotType = 'lob';
      tx = chooseOpenCornerX(0.7);
      tz = HALF_L - 0.72 - Math.random() * 0.45;
    } else if (aiAtNet && playerAtNet) {
      // Classic NVZ Kitchen battle: attack speed-ups on higher balls, otherwise patient cross-court dinking!
      if (isMidHigh && Math.random() < 0.65) {
        shotType = 'drive';
        tx = chooseOpenCornerX(0.86);
        tz = 3.85 + Math.random() * 1.1;
        chargeBoost = 0.58 + skillFactor * 0.28;
      } else if (Math.random() < 0.3 + this.opponent.dinkBias * 0.65) {
        shotType = 'dink';
        // Cross-court dink angle pulling player laterally
        tx = chooseOpenCornerX(0.82);
        tz = 1.1 + Math.random() * 0.65;
      } else {
        shotType = 'drive';
        tx = chooseOpenCornerX(0.8);
        tz = 4.65 + Math.random() * 0.9;
        chargeBoost = 0.52;
      }
    } else if (playerWideLeft || playerWideRight) {
      // Punish poor court positioning with a firm passing shot down the open sideline!
      shotType = Math.random() < 0.2 ? 'slice' : 'drive';
      tx = chooseOpenCornerX(0.88);
      tz = 4.5 + Math.random() * 1.4;
      chargeBoost = 0.58 + skillFactor * 0.25;
    } else {
      // Smart neutral rally shot mixing topspin drive and slice
      shotType = Math.random() < 0.22 ? 'slice' : 'drive';
      tx = chooseOpenCornerX(0.72);
      tz = 4.8 + Math.random() * 1.2;
      chargeBoost = 0.46 + skillFactor * 0.2;
    }

    // Clamp cleanly inside legal bounds with realistic safety margins
    tx = THREE.MathUtils.clamp(tx, -HALF_W + 0.56, HALF_W - 0.56);
    tz = THREE.MathUtils.clamp(tz, 1.0, HALF_L - 0.8);

    // Occasional slightly floaty defensive ball when stretched on the run (gives player smash opportunities!)
    if ((isStretched || incomingSpeed > 15) && Math.random() < (this.opponent.difficulty === 'club' ? 0.34 : this.opponent.difficulty === 'competitive' ? 0.22 : 0.12)) {
      shotType = 'dink';
      tz = 1.9 + Math.random() * 0.9;
      tx = THREE.MathUtils.clamp(tx * 0.55, -1.6, 1.6);
      chargeBoost = 0.18;
    }

    if (remoteAction?.shotType) {
      shotType = remoteAction.shotType === 'serve' ? 'drive' : remoteAction.shotType;
      if (shotType === 'drive' && isPopUp) shotType = 'smash';
      tx = THREE.MathUtils.clamp(remoteAction.aimX ?? this.remoteAimX, -HALF_W + 0.12, HALF_W - 0.12);
      tz = THREE.MathUtils.clamp(remoteAction.aimZ ?? this.remoteAimZ, 0.28, HALF_L - 0.12);
      chargeBoost = 0.22 + THREE.MathUtils.clamp(remoteAction.charge ?? 0.4, 0, 1) * 0.58;
    }

    // Realistic pressure-based timing quality (rare natural miss when stretched or pressured, keeps ~90% in!)
    const pressurePenalty = (isStretched ? 0.18 : 0) + (incomingSpeed > 15 ? 0.08 : 0);
    const randomSlip = Math.random() < this.opponent.errorRate * 0.45 ? 0.32 : 0;
    const timing = THREE.MathUtils.clamp(
      0.84 + skillFactor * 0.12 - pressurePenalty - randomSlip,
      0.48,
      0.98
    );

    const shot = computePaddleShot(
      this.ball.pos,
      new THREE.Vector3(tx, 0, tz),
      shotType,
      aiPaddle,
      false,
      chargeBoost,
      timing
    );

    this.ball.vel.copy(shot.vel);
    this.ball.spin.copy(shot.spin);
    this.ball.lastHitter = 'ai';
    this.ball.bouncesOnAiSide = 0;
    this.ball.bouncesOnPlayerSide = 0;
    this.ball.touchedNetThisFlight = false;
    this.ball.shotType = shotType;
    this.aiLastTargetX = tx;
    this.aiHitCooldown = 0.28;

    const wasThirdShot = this.phase === 'third_shot_bounce_wait';
    if (this.phase === 'return_bounce_wait') {
      this.phase = 'third_shot_bounce_wait';
    } else if (this.phase === 'third_shot_bounce_wait') {
      this.phase = 'rally';
    }

    this.rallyCount++;
    this.matchStats.longestRally = Math.max(this.matchStats.longestRally, this.rallyCount);
    this.aiBackhand = this.ball.pos.x < this.aiPos.x - 0.12;
    this.aiSwingTimer = 0.34;
    this.aiSwingType = shotType;
    this.lastShotSpeedMph = shot.speedMph;
    this.lastShotQuality = 'Clean';
    this.lastShotType =
      shotType === 'smash' ? 'Smash' :
      shotType === 'dink' ? 'Dink' :
      shotType === 'lob' ? 'Lob' :
      shotType === 'slice' ? 'Slice' : 'Drive';

    const isSoft = shotType === 'dink' || shotType === 'lob';
    audio.playTennisBallHit(shotType === 'smash' ? 0.96 : isSoft ? 0.42 : 0.74, isSoft);
    this.triggerImpactRing(this.ball.pos.x, this.ball.pos.z, shotType === 'smash' ? '#fb923c' : '#e2e8f0');
    commentator.onShot(shotType, false, this.opponent.name, this.rallyCount, wasThirdShot, shot.speedMph);
    this.emitHud();
  }

  /** Apply official USA Pickleball side-out scoring! Only the server can score a point. */
  private awardPoint(rallyWinner: ServerSide, reason: string, calloutKind: MatchHudState['lastCalloutType'] = 'point') {
    if (this.phase === 'point_over' || this.phase === 'match_over') return;

    this.ball.inPlay = false;
    this.serviceBoxHighlight.visible = false;
    this.phase = 'point_over';
    this.phaseTimer = 1.65;

    let isAce = false;
    let isWinner = false;
    if (rallyWinner === 'player') {
      if (this.rallyCount <= 1 && this.server === 'player' && this.ball.bouncesOnAiSide === 1) {
        this.matchStats.aces++;
        isAce = true;
      } else if (calloutKind === 'winner') {
        this.matchStats.winners++;
        isWinner = true;
      }
    } else if (calloutKind === 'fault') {
      this.matchStats.unforcedErrors++;
    } else if (calloutKind === 'winner') {
      isWinner = true;
    }

    const scoredPoint = rallyWinner === this.server;
    if (scoredPoint) {
      // Server won the rally -> POINT!
      if (this.server === 'player') {
        this.playerScore++;
        this.crowdExcitement = 1.0;
        audio.playPointChime();
        audio.playApplause();
        audio.playCrowdCheer(0.82);
        this.showCallout(`POINT · YOU ${this.playerScore}-${this.aiScore}`, 'point');
      } else {
        this.aiScore++;
        this.crowdExcitement = 0.45;
        audio.playFault();
        audio.playCrowdCheer(0.5);
        this.showCallout(`POINT · ${this.opponent.name.toUpperCase()} ${this.aiScore}-${this.playerScore}`, 'fault');
      }
    } else {
      // Receiver won the rally -> SIDE OUT! (Service transfers; no point scored)
      const nextServer: ServerSide = this.server === 'player' ? 'ai' : 'player';
      this.server = nextServer;
      if (rallyWinner === 'player') {
        this.crowdExcitement = 0.85;
        audio.playPointChime();
        audio.playApplause();
        audio.playCrowdCheer(0.68);
      } else {
        this.crowdExcitement = 0.3;
        audio.playFault();
      }
      this.showCallout(nextServer === 'player' ? 'SIDE OUT · YOU SERVE' : `SIDE OUT · ${this.opponent.name.toUpperCase()} SERVES`, 'sideout');
    }

    // Ramp music to thrilling Match Point mode when either player nears 11!
    const nearMatchPoint = Math.max(this.playerScore, this.aiScore) >= this.targetScore - 2;
    audio.setMusicIntensity(nearMatchPoint || this.mode === 'tournament' ? 'matchpoint' : 'match');

    // Check Official Win Condition: First to targetScore (11), WIN BY 2!
    const pWon = this.playerScore >= this.targetScore && this.playerScore - this.aiScore >= 2;
    const aWon = this.aiScore >= this.targetScore && this.aiScore - this.playerScore >= 2;

    if (pWon || aWon) {
      this.phase = 'match_over';
      this.phaseTimer = 1.4;
      this.matchWinner = pWon ? 'player' : 'ai';
      this.crowdExcitement = 1.0;
      audio.setMusicIntensity('menu');
      this.matchStats.durationSec = Math.max(1, Math.round((performance.now() - this.matchStartTime) / 1000));
      if (pWon) {
        audio.playApplause();
      }
      if (this.onMatchComplete) {
        this.matchReward = this.onMatchComplete({
          winner: this.matchWinner,
          mode: this.mode,
          practiceMode: this.practiceMode,
          difficulty: this.difficulty,
          opponent: this.opponent,
          playerScore: this.playerScore,
          aiScore: this.aiScore,
          stats: { ...this.matchStats },
          challengeComplete: this.getSkillChallengeState().completed,
        });
      }
    }

    // Trigger visual referee decision signal when not already signaling a line call!
    const rLow = reason.toLowerCase();
    if (rLow.includes('kitchen')) {
      audio.playWhistle('fault');
      this.setRefereeCall('KITCHEN FAULT', 'Non-volley zone violation', 'kitchen', false, 2.2);
    } else if (rLow.includes('two-bounce') || rLow.includes('must bounce')) {
      audio.playWhistle('fault');
      this.setRefereeCall('FAULT', 'Two-bounce rule violation', 'kitchen', false, 2.2);
    } else if (!this.refereeCall || this.refereeCall.signal !== 'out') {
      if (!scoredPoint) {
        this.setRefereeCall(
          'SIDE OUT',
          this.server === 'player' ? 'Your serve' : `${this.opponent.name} serves`,
          'sideout',
          false,
          1.9
        );
      } else {
        this.setRefereeCall(
          rallyWinner === 'player' ? 'POINT YOU' : `POINT ${this.opponent.name.toUpperCase()}`,
          `${this.playerScore} – ${this.aiScore}`,
          rallyWinner === 'player' ? 'point_player' : 'point_ai',
          false,
          1.8
        );
      }
    }

    if (pWon || aWon) {
      audio.playWhistle('double');
    }

    commentator.onPointEnd({
      rallyWinner,
      scoredPoint,
      serverNow: this.server,
      playerScore: this.playerScore,
      aiScore: this.aiScore,
      targetScore: this.targetScore,
      oppName: this.opponent.name,
      reason,
      isAce,
      isWinner,
      matchWinner: this.matchWinner,
      mode: this.mode,
      rallyCount: this.rallyCount,
      lastShotType: this.lastShotType,
    });
    this.emitHud();
  }

  private scheduleNext() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick() {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
    } else if (this.screen === 'playing' && !this.paused) {
      if (this.networkRole === 'guest') this.updateRemoteFrame(rawDt);
      else this.updateGameplay(rawDt);
    } else {
      // Live sunlit showcase camera gently orbiting the empty/animated championship court!
      this.menuOrbitAngle += rawDt * 0.14;
      const cx = Math.sin(this.menuOrbitAngle) * 10.5;
      const cz = 11.4 + Math.cos(this.menuOrbitAngle) * 2.1;
      this.camera.position.set(cx, 4.15, cz);
      this.camera.lookAt(0, 0.9, -1.6);
      this.animateIdleCharacter(this.playerRig, now * 0.001, 0);
      this.animateIdleCharacter(this.aiRig, now * 0.001 + 1.7, 0);
      this.playerRig.root.position.copy(this.playerPos);
      this.aiRig.root.position.copy(this.aiPos);
      this.playerGuideRing.position.set(this.playerPos.x, 0.026, this.playerPos.z);
      this.opponentGuideRing.position.set(this.aiPos.x, 0.026, this.aiPos.z);
      this.ballMesh.position.copy(this.ball.pos);
      this.ballShadow.position.set(this.ball.pos.x, 0.015, this.ball.pos.z);
    }

    // Impact ring fade
    if (this.impactRingAge < 0.45) {
      this.impactRingAge += rawDt;
      const t = this.impactRingAge / 0.45;
      this.impactRing.scale.setScalar(1 + t * 3.8);
      (this.impactRing.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.7;
    } else {
      (this.impactRing.material as THREE.MeshBasicMaterial).opacity = 0;
    }

    // Animate cheering sideline crowd + watching referees!
    this.crowdExcitement = Math.max(0, this.crowdExcitement - rawDt * 0.42);
    if (this.updateCrowdFn) {
      const rallyEnergy = this.phase === 'rally' && this.rallyCount >= 4 ? 0.16 : 0;
      this.updateCrowdFn(now * 0.001, Math.max(rallyEnergy, this.crowdExcitement));
    }
    if (this.updateRefereesFn) {
      this.updateRefereesFn(now * 0.001, rawDt, this.ball.pos);
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNext();
  }

  private updateRemoteFrame(dt: number) {
    this.playerRig.root.position.copy(this.playerPos);
    this.aiRig.root.position.copy(this.aiPos);
    this.playerGuideRing.position.set(this.playerPos.x, 0.026, this.playerPos.z);
    this.opponentGuideRing.position.set(this.aiPos.x, 0.026, this.aiPos.z);
    this.animateCharacter(this.playerRig, this.playerVel, this.playerSwingTimer, this.playerSwingType, dt, true);
    this.animateCharacter(this.aiRig, this.aiVel, this.aiSwingTimer, this.aiSwingType, dt, false);
    this.playerSwingTimer = Math.max(0, this.playerSwingTimer - dt);
    this.aiSwingTimer = Math.max(0, this.aiSwingTimer - dt);
    this.ballMesh.position.copy(this.ball.pos);
    this.ballShadow.position.set(this.ball.pos.x, 0.015, this.ball.pos.z);
    this.ballShadow.scale.setScalar(THREE.MathUtils.clamp(1 - this.ball.pos.y * 0.14, 0.35, 1));

    const targetX = this.aiPos.x * 0.62;
    const targetZ = this.aiPos.z - 4.95;
    const targetY = THREE.MathUtils.lerp(3.25, 3.85, THREE.MathUtils.clamp((-this.aiPos.z - 2) / 5, 0, 1));
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, targetX, 5.5, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetY, 5, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, targetZ, 5.5, dt);
    _vecB.set(this.ball.pos.x * 0.25, 0.85, 1.8 + (-this.aiPos.z - 4.5) * 0.25);
    this.camera.lookAt(_vecB);

    this.aimReticle.position.set(this.aimWorld.x, 0.02, this.aimWorld.z);
    this.aimReticle.visible = this.screen === 'playing';
    if (this.ball.inPlay && this.ball.lastHitter === 'player' && this.ball.bouncesOnAiSide === 0) {
      const landing = predictLandingPoint(this.ball);
      if (landing && landing.z < 0) {
        this.landingRing.visible = true;
        this.landingRing.position.set(landing.x, 0.02, landing.z);
      } else this.landingRing.visible = false;
    } else this.landingRing.visible = false;
  }

  private updateGameplay(dt: number) {
    // Update Referee official signal badge timeout
    if (this.refCallTimer > 0 && !this.activeReview?.active) {
      this.refCallTimer -= dt;
      if (this.refCallTimer <= 0 && this.phase !== 'point_over') {
        this.refereeCall = null;
      }
    }

    // Check Video Replay Challenge review timer
    if (this.activeReview?.active && this.lastLineSnapshot) {
      this.reviewTimer -= dt;
      if (this.activeReview.status === 'reviewing' && this.reviewTimer <= 0) {
        const snap = this.lastLineSnapshot;
        if (snap.actualIn) {
          // Call overturned! Player keeps challenge and point is replayed!
          this.activeReview = {
            ...this.activeReview,
            status: 'overturned',
            verdictLabel: 'IN — Ruling overturned! Replay point.',
          };
          this.playerScore = snap.prevPlayerScore;
          this.aiScore = snap.prevAiScore;
          this.server = snap.prevServer;
          this.crowdExcitement = 0.95;
          audio.playPointChime();
          audio.playApplause();
          audio.playCrowdCheer(0.72);
          this.triggerRefSignalFn?.('in', 2.4);
          commentator.onChallengeVerdict(true, snap.distanceCm);
        } else {
          // Call stands! Costs 1 challenge.
          this.challengesLeft = Math.max(0, this.challengesLeft - 1);
          this.activeReview = {
            ...this.activeReview,
            status: 'stands',
            verdictLabel: 'OUT — Call stands.',
          };
          audio.playFault();
          this.triggerRefSignalFn?.('out', 2.2);
          commentator.onChallengeVerdict(false, snap.distanceCm);
        }
        this.reviewTimer = 2.4;
        this.emitHud();
      } else if (this.activeReview.status !== 'reviewing' && this.reviewTimer <= 0) {
        const wasOverturned = this.activeReview.status === 'overturned';
        this.activeReview = null;
        this.lastLineSnapshot = null;
        this.refereeCall = null;
        if (wasOverturned) {
          this.resetPointPositions(this.server);
        } else {
          this.phaseTimer = 0.2;
        }
        this.emitHud();
      }
      // Freeze gameplay motion while officials review the line call
      this.updateRefereesFn?.(performance.now() * 0.001, dt, this.ball.pos);
      return;
    }

    // 1. Charge meter while holding Space / Left Mouse
    if (this.chargingShot) {
      this.chargeRatio = Math.min(1, this.chargeRatio + dt * 1.45);
    }

    // 2. Buffered swing input (fires cleanly the instant ball enters paddle reach!)
    if (this.swingBufferTimer > 0) {
      this.swingBufferTimer = Math.max(0, this.swingBufferTimer - dt);
      if (this.ball.inPlay && this.ball.lastHitter === 'ai') {
        const reachBonus = ((this.playerPaddle.stats.reach - 60) / 40) * 0.34;
        if (
          Math.abs(this.ball.pos.x - this.playerPos.x) <= 1.62 + reachBonus &&
          Math.abs(this.ball.pos.z - this.playerPos.z) <= 1.85 + reachBonus &&
          this.ball.pos.y <= 2.85 &&
          this.ball.pos.z >= 0.05
        ) {
          this.attemptPlayerShot(this.pendingShotType, this.chargeRatio);
        }
      }
    }

    // 3. Player athletic movement (WASD / Arrow Keys + Shift sprint)
    let moveX = 0;
    let moveZ = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ += 1;

    const handSpeedBonus = ((this.playerPaddle.stats.handSpeed - 70) / 30) * 0.55;
    const isSprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const maxSpeed = (isSprinting ? 6.6 : 5.1) + handSpeedBonus;

    const len = Math.hypot(moveX, moveZ);
    if (len > 0) {
      moveX /= len;
      moveZ /= len;
      this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, moveX * maxSpeed, 14, dt);
      this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, moveZ * maxSpeed, 14, dt);
    } else {
      this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, 0, 12, dt);
      this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, 0, 12, dt);
    }

    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.z += this.playerVel.z * dt;

    // Court boundary clamp (plus keep server behind baseline during pre_serve!)
    this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x, -HALF_W - 1.35, HALF_W + 1.35);
    if (this.phase === 'pre_serve' && this.server === 'player') {
      const side = this.getServeCourtSide();
      this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z, HALF_L + 0.14, HALF_L + 1.45);
      this.playerPos.x = THREE.MathUtils.clamp(
        this.playerPos.x,
        side === 'right' ? 0.25 : -HALF_W,
        side === 'right' ? HALF_W : -0.25
      );
    } else {
      this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z, 0.35, HALF_L + 2.4);
    }

    // Track momentum-into-Kitchen NVZ rule (0.45s after hitting a volley)
    if (this.playerRecentVolleyTime < 0.45) {
      this.playerRecentVolleyTime += dt;
      if (isInKitchen(this.playerPos.x, this.playerPos.z, true) && !this.playerVolleyedFromKitchen && this.ball.inPlay) {
        this.playerVolleyedFromKitchen = true;
        this.matchStats.kitchenFaults++;
        this.awardPoint('ai', 'Kitchen Fault! Momentum carried into NVZ', 'fault');
      }
    }

    // 4. Phase timer handling (AI serve delay, point reset, match end modal)
    if (this.phase === 'pre_serve') {
      this.syncHeldBall();
      if (this.server === 'ai' && this.networkRole !== 'host') {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this.performAiShot();
        }
      }
    } else if (this.phase === 'point_over') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.resetPointPositions(this.server);
      }
    } else if (this.phase === 'match_over') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.screen = 'result';
        this.aimReticle.visible = false;
        this.emitHud();
        return;
      }
    }

    // 5. High-precision physics substeps (240 Hz!) so fast smashes never tunnel through net or court
    if (this.ball.inPlay) {
      const substeps = 4;
      const subDt = dt / substeps;
      for (let s = 0; s < substeps; s++) {
        const ev = stepBallPhysics(this.ball, subDt);

        if (ev.hitNet) {
          audio.playNetHit();
          if (ev.netCordClip) {
            this.showCallout('Net Cord!', 'info');
            commentator.onNetCord();
          }
        }

        if (ev.bounced) {
          audio.playCourtBounce(ev.bounceSpeed);
          this.triggerImpactRing(ev.bouncePosX, ev.bouncePosZ, '#fef08a');

          const hitSide = this.ball.lastHitter;
          if (!hitSide) continue;

          // Case A: Ball bounced on hitter's own side (net rebound or shank!)
          if (ev.bounceSide === hitSide) {
            this.awardPoint(hitSide === 'player' ? 'ai' : 'player', this.ball.touchedNetThisFlight ? 'Net Fault' : 'Short', 'fault');
            break;
          }

          // Case B: Serve bounce check (Diagonal box, past NVZ!)
          if (this.phase === 'serve_flight') {
            const side = this.getServeCourtSide();
            const res = isServeInBox(ev.bouncePosX, ev.bouncePosZ, this.server === 'player', side);
            if (!res.inBox) {
              const reason =
                res.reason === 'short' ? 'Short Serve (NVZ)' :
                res.reason === 'long' ? 'Serve Out (Long)' :
                res.reason === 'wide' ? 'Serve Out (Wide)' : 'Wrong Service Box';
              this.awardPoint(this.server === 'player' ? 'ai' : 'player', reason, 'fault');
              break;
            }
            this.phase = 'return_bounce_wait';
            continue;
          }

          // Case C: Normal rally first bounce — Official line judge & chair ref decision!
          const isFirstBounceOnTarget =
            (ev.bounceSide === 'ai' && this.ball.bouncesOnAiSide === 1) ||
            (ev.bounceSide === 'player' && this.ball.bouncesOnPlayerSide === 1);

          if (isFirstBounceOnTarget) {
            const actualIn = isInCourtBounds(ev.bouncePosX, ev.bouncePosZ);
            const marginZ = HALF_L + 0.045 - Math.abs(ev.bouncePosZ);
            const marginX = HALF_W + 0.045 - Math.abs(ev.bouncePosX);
            const minMargin = Math.min(marginZ, marginX);
            const lineKind: 'baseline' | 'sideline' = marginZ <= marginX ? 'baseline' : 'sideline';
            const distanceCm = Math.round(minMargin * 1000) / 10;

            // Realistic human referee: tiny chance of a blown close line call on player's shot!
            const closeCall = Math.abs(minMargin) <= 0.14;
            const refBlewPlayerCall =
              hitSide === 'player' && actualIn && minMargin < 0.065 && Math.random() < 0.28;

            if (!actualIn || refBlewPlayerCall) {
              const reason = lineKind === 'baseline' ? 'Out (Long)' : 'Out (Wide)';
              // Snapshot pre-point state so player can request official Video Review (C)!
              this.lastLineSnapshot = {
                prevPlayerScore: this.playerScore,
                prevAiScore: this.aiScore,
                prevServer: this.server,
                lineKind,
                distanceCm: refBlewPlayerCall ? Math.max(0.8, Math.abs(distanceCm)) : distanceCm,
                actualIn: refBlewPlayerCall ? true : false,
                ballX: ev.bouncePosX,
                ballZ: ev.bouncePosZ,
                isNearSide: ev.bounceSide === 'player',
              };
              const canChallenge = hitSide === 'player' && this.challengesLeft > 0 && closeCall;
              audio.playWhistle('fault');
              this.setRefereeCall(
                'OUT',
                `${lineKind === 'baseline' ? 'Past baseline' : 'Wide of sideline'}${canChallenge ? ' · Close call!' : ''}`,
                'out',
                canChallenge,
                canChallenge ? 3.5 : 2.1
              );
              this.awardPoint(hitSide === 'player' ? 'ai' : 'player', reason, 'fault');
              if (canChallenge) {
                this.phaseTimer = 3.5; // extra moment to hit Challenge (C)!
              }
              break;
            } else if (closeCall) {
              // Line judge sweeps arms open calling close ball IN!
              this.setRefereeCall('IN · GOOD', `Caught the ${lineKind}`, 'in', false, 1.8);
              if (Math.random() < 0.45) {
                commentator.onRefereeCall('In! Caught the line — play on.', false, 2);
              }
            }
          }

          // Case D: Double bounce on receiver's side -> Winner for hitter!
          if (ev.bounceSide === 'ai' && this.ball.bouncesOnAiSide >= 2) {
            this.awardPoint('player', 'Winner! Double Bounce', 'winner');
            break;
          }
          if (ev.bounceSide === 'player' && this.ball.bouncesOnPlayerSide >= 2) {
            this.awardPoint('ai', 'Double Bounce', 'point');
            break;
          }
        }
      }

      // Safety out-of-bounds catch if ball drifts far past the fence
      if (this.ball.inPlay && (Math.abs(this.ball.pos.z) > HALF_L + 5.2 || Math.abs(this.ball.pos.x) > HALF_W + 4.8)) {
        const hitter = this.ball.lastHitter;
        const bouncedOnce = hitter === 'player' ? this.ball.bouncesOnAiSide >= 1 : this.ball.bouncesOnPlayerSide >= 1;
        if (bouncedOnce && hitter) {
          this.awardPoint(hitter, 'Winner!', 'winner');
        } else if (hitter) {
          this.awardPoint(hitter === 'player' ? 'ai' : 'player', 'Out!', 'fault');
        }
      }
    }

    // 6. AI positioning & shot reaction
    this.updateAi(dt);

    // 7. Update composite meshes, animations, shadow & flight trail
    this.playerRig.root.position.copy(this.playerPos);
    this.aiRig.root.position.copy(this.aiPos);
    this.playerGuideRing.position.set(this.playerPos.x, 0.026, this.playerPos.z);
    this.opponentGuideRing.position.set(this.aiPos.x, 0.026, this.aiPos.z);

    this.animateCharacter(this.playerRig, this.playerVel, this.playerSwingTimer, this.playerSwingType, dt, true);
    this.animateCharacter(this.aiRig, this.aiVel, this.aiSwingTimer, this.aiSwingType, dt, false);
    this.playerSwingTimer = Math.max(0, this.playerSwingTimer - dt);
    this.aiSwingTimer = Math.max(0, this.aiSwingTimer - dt);

    // Ball + shadow + subtle spin rotation
    this.ballMesh.position.copy(this.ball.pos);
    this.ballMesh.rotation.x += this.ball.spin.x * dt * 0.45;
    this.ballMesh.rotation.y += this.ball.spin.y * dt * 0.45;
    const hScale = THREE.MathUtils.clamp(1 - this.ball.pos.y * 0.14, 0.35, 1.0);
    this.ballShadow.position.set(this.ball.pos.x, 0.015, this.ball.pos.z);
    this.ballShadow.scale.setScalar(hScale);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = hScale * 0.65;

    // Flight trail update
    if (this.ball.inPlay) {
      this.trailHistory.unshift(this.ball.pos.clone());
      if (this.trailHistory.length > 14) this.trailHistory.pop();
    } else {
      this.trailHistory.length = 0;
    }
    const pts = this.trailPositions;
    for (let i = 0; i < 14; i++) {
      const p = this.trailHistory[i] ?? this.ball.pos;
      pts[i * 3] = p.x;
      pts[i * 3 + 1] = p.y;
      pts[i * 3 + 2] = p.z;
    }
    this.trailLine.geometry.attributes.position.needsUpdate = true;

    // Aim reticle & predicted landing ring
    this.aimReticle.position.set(this.aimWorld.x, 0.02, this.aimWorld.z);
    this.aimReticle.scale.setScalar(1 + this.chargeRatio * 0.45);
    (this.aimReticle.material as THREE.MeshBasicMaterial).color.set(
      this.chargeRatio > 0.55 ? '#fb923c' : '#f8fafc'
    );

    if (this.ball.inPlay && this.ball.lastHitter === 'ai' && this.ball.bouncesOnPlayerSide === 0) {
      const land = predictLandingPoint(this.ball);
      if (land && land.z > 0) {
        this.landingRing.visible = true;
        this.landingRing.position.set(land.x, 0.02, land.z);
        const inside = isInCourtBounds(land.x, land.z);
        (this.landingRing.material as THREE.MeshBasicMaterial).color.set(inside ? '#d9f22b' : '#f87171');
      } else {
        this.landingRing.visible = false;
      }
    } else {
      this.landingRing.visible = false;
    }

    // 8. Smooth Third-Person Camera Tracking behind player
    const camTargetX = this.playerPos.x * 0.62;
    const camTargetZ = THREE.MathUtils.clamp(this.playerPos.z + 4.95, 7.6, 12.1);
    const camTargetY = THREE.MathUtils.lerp(3.25, 3.85, THREE.MathUtils.clamp((this.playerPos.z - 2) / 5, 0, 1));

    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 0.65);
    const shakeX = (Math.random() - 0.5) * this.shakeAmp;
    const shakeY = (Math.random() - 0.5) * this.shakeAmp;

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, camTargetX, 5.5, dt) + shakeX;
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, camTargetY, 5.0, dt) + shakeY;
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, camTargetZ, 5.5, dt);

    _vecB.set(
      this.ball.inPlay ? this.ball.pos.x * 0.25 : this.playerPos.x * 0.2,
      0.85,
      THREE.MathUtils.clamp(-1.8 + (this.playerPos.z - 4.5) * 0.25, -3.2, 0.2)
    );
    this.camera.lookAt(_vecB);

    // Emit HUD at ~15 Hz during active rally for smooth zero-jank UI
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.065) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private updateRemoteOpponent(dt: number) {
    if (this.aiHitCooldown > 0) this.aiHitCooldown -= dt;
    if (this.phase === 'pre_serve') {
      this.aiVel.set(0, 0, 0);
      return;
    }
    if (this.phase === 'point_over' || this.phase === 'match_over') {
      this.aiVel.x = THREE.MathUtils.damp(this.aiVel.x, 0, 10, dt);
      this.aiVel.z = THREE.MathUtils.damp(this.aiVel.z, 0, 10, dt);
      return;
    }

    const speed = 5.1;
    this.aiVel.x = THREE.MathUtils.damp(this.aiVel.x, this.remoteMoveX * speed, 12, dt);
    this.aiVel.z = THREE.MathUtils.damp(this.aiVel.z, this.remoteMoveZ * speed, 12, dt);
    this.aiPos.x = THREE.MathUtils.clamp(this.aiPos.x + this.aiVel.x * dt, -HALF_W - 1.35, HALF_W + 1.35);
    const canEnterKitchen = this.ball.bouncesOnAiSide >= 1 && this.ball.lastHitter === 'player';
    this.aiPos.z = THREE.MathUtils.clamp(this.aiPos.z + this.aiVel.z * dt, -HALF_L - 1.95, canEnterKitchen ? -0.52 : -NVZ_DIST - 0.16);

    const request = this.remoteShot;
    if (!request || this.aiHitCooldown > 0 || this.ball.lastHitter !== 'player' || !this.ball.inPlay) return;
    const waitingForBounce = (this.phase === 'serve_flight' || this.phase === 'third_shot_bounce_wait') && this.ball.bouncesOnAiSide === 0;
    const inKitchenNow = isInKitchen(this.aiPos.x, this.aiPos.z, false);
    const volleySafe = this.ball.bouncesOnAiSide > 0 || !inKitchenNow;
    const inReach = Math.abs(this.ball.pos.x - this.aiPos.x) < 1.15 && Math.abs(this.ball.pos.z - this.aiPos.z) < 1.3;
    if (!waitingForBounce && volleySafe && inReach && this.ball.pos.y < 2.65) {
      this.performAiShot(request);
      this.remoteShot = null;
    }
  }

  private updateAi(dt: number) {
    if (this.networkRole === 'host') {
      this.updateRemoteOpponent(dt);
      return;
    }
    if (this.phase === 'pre_serve' || this.phase === 'point_over' || this.phase === 'match_over') {
      return;
    }

    if (this.aiReactDelay > 0) this.aiReactDelay -= dt;
    if (this.aiHitCooldown > 0) this.aiHitCooldown -= dt;

    const aiPaddle = getPaddleById(this.opponent.paddleId);
    const reachBonus = ((aiPaddle.stats.reach - 60) / 40) * 0.22;
    const aiMoveSpeed = 4.55 * this.opponent.speedScale;
    const mustWaitForBounce =
      (this.phase === 'serve_flight' || this.phase === 'third_shot_bounce_wait') &&
      this.ball.bouncesOnAiSide === 0;

    // Can legally enter the Kitchen only after the ball bounces on AI's side!
    let allowKitchenEntry = this.ball.bouncesOnAiSide >= 1 && this.ball.lastHitter === 'player';

    if (this.ball.inPlay && this.ball.lastHitter === 'player') {
      const bouncedAlready = this.ball.bouncesOnAiSide >= 1;
      const land = !bouncedAlready ? predictLandingPoint(this.ball) : null;

      // Smart out-ball recognition before first bounce!
      let letItGoOut = false;
      if (!bouncedAlready && land) {
        if (this.phase === 'serve_flight') {
          const side = this.getServeCourtSide();
          const check = isServeInBox(land.x, land.z, true, side, 0.14);
          if (!check.inBox) letItGoOut = true;
        } else {
          if (land.z < -HALF_L - 0.18 || Math.abs(land.x) > HALF_W + 0.18) {
            letItGoOut = true;
          }
        }
      }

      if (letItGoOut) {
        // Watch it sail out cleanly instead of touching an out-ball!
        this.aiTargetPos.set(
          THREE.MathUtils.clamp(land ? land.x * 0.5 : 0, -1.8, 1.8),
          0,
          Math.min(this.aiPos.z, -NVZ_DIST - 0.65)
        );
      } else if (this.aiReactDelay <= 0) {
        if (bouncedAlready) {
          // POST-BOUNCE TRACKING: chase live ball trajectory even INTO the Kitchen for dinks!
          const leadT = 0.14;
          const chaseX = this.ball.pos.x + this.ball.vel.x * leadT;
          const chaseZ = this.ball.pos.z + this.ball.vel.z * leadT;
          if (chaseZ > -NVZ_DIST - 0.15) allowKitchenEntry = true;
          this.aiTargetPos.set(
            THREE.MathUtils.clamp(chaseX, -HALF_W - 0.9, HALF_W + 0.9),
            0,
            THREE.MathUtils.clamp(chaseZ - 0.18, -HALF_L - 1.5, -0.58)
          );
        } else if (land && land.z < 0) {
          // PRE-BOUNCE INTERCEPT: decide between rushing in to volley vs setting up behind bounce!
          const landsInKitchen = land.z > -NVZ_DIST - 0.1;
          if (landsInKitchen && !mustWaitForBounce) {
            // Prepare right at the NVZ line to take it out of air OR step in right after bounce
            this.aiTargetPos.set(
              THREE.MathUtils.clamp(land.x, -HALF_W - 0.3, HALF_W + 0.3),
              0,
              -NVZ_DIST - 0.28
            );
          } else if (!mustWaitForBounce && land.z > -4.6 && this.ball.pos.y > 0.95 && Math.abs(this.aiPos.z) < 4.5) {
            // Aggressive volley interception at the NVZ line!
            this.aiTargetPos.set(
              THREE.MathUtils.clamp(this.ball.pos.x, -HALF_W - 0.3, HALF_W + 0.3),
              0,
              -NVZ_DIST - 0.3
            );
          } else {
            // Deep shot or must-bounce: set feet cleanly behind predicted landing spot!
            this.aiTargetPos.set(
              THREE.MathUtils.clamp(land.x, -HALF_W - 0.85, HALF_W + 0.85),
              0,
              THREE.MathUtils.clamp(land.z - 0.42, -HALF_L - 1.45, -NVZ_DIST - 0.32)
            );
          }
        }
      }

      // Check contact strike zone
      const dx = this.ball.pos.x - this.aiPos.x;
      const dz = this.ball.pos.z - this.aiPos.z;
      const inKitchenNow = isInKitchen(this.aiPos.x, this.aiPos.z, false);
      const isVolleyNow = this.ball.bouncesOnAiSide === 0;
      const kitchenSafe = !isVolleyNow || !inKitchenNow;

      const hitRadX = 1.08 + reachBonus * 0.65;
      const hitRadZ = 1.2 + reachBonus * 0.65;
      const canHitNow =
        !letItGoOut &&
        this.aiHitCooldown <= 0 &&
        this.aiReactDelay <= 0 &&
        this.ball.pos.z < -0.1 &&
        this.ball.pos.y < 2.65 &&
        Math.abs(dx) < hitRadX &&
        Math.abs(dz) < hitRadZ &&
        kitchenSafe &&
        !mustWaitForBounce;

      if (canHitNow) {
        // Wait briefly for a low rising bounce if ball is still climbing awkwardly far behind us, otherwise strike crisply!
        const goodHeight = this.ball.pos.y > 0.32 || bouncedAlready;
        if (goodHeight) {
          this.performAiShot();
        }
      }
    } else {
      // SMART GEOMETRIC RECOVERY:
      // - During open rallies or right after return of serve -> crash to NVZ Kitchen line!
      // - Waiting for player's return of serve -> stay deep behind baseline!
      const shouldBeAtNet = this.phase === 'rally' || (this.phase === 'return_bounce_wait' && this.ball.lastHitter === 'ai');
      const recoverZ =
        this.phase === 'serve_flight' || this.phase === 'third_shot_bounce_wait'
          ? -HALF_L + 0.35
          : shouldBeAtNet
          ? -NVZ_DIST - 0.34
          : -4.85;

      // Stand on angle bisector protecting both cross-court and down-the-line!
      const bisectorX = THREE.MathUtils.clamp(
        this.ball.inPlay ? this.ball.pos.x * 0.42 : this.aiLastTargetX * 0.38,
        -1.65,
        1.65
      );
      this.aiTargetPos.set(bisectorX, 0, recoverZ);
    }

    const tx = this.aiTargetPos.x - this.aiPos.x;
    const tz = this.aiTargetPos.z - this.aiPos.z;
    const d = Math.hypot(tx, tz);
    if (d > 0.1) {
      const desiredVx = (tx / d) * Math.min(aiMoveSpeed, d * 5.0);
      const desiredVz = (tz / d) * Math.min(aiMoveSpeed, d * 5.0);
      this.aiVel.x = THREE.MathUtils.damp(this.aiVel.x, desiredVx, 9.2, dt);
      this.aiVel.z = THREE.MathUtils.damp(this.aiVel.z, desiredVz, 9.2, dt);
    } else {
      this.aiVel.x = THREE.MathUtils.damp(this.aiVel.x, 0, 10.5, dt);
      this.aiVel.z = THREE.MathUtils.damp(this.aiVel.z, 0, 10.5, dt);
    }

    const maxForwardZ = allowKitchenEntry ? -0.52 : -NVZ_DIST - 0.16;
    this.aiPos.x = THREE.MathUtils.clamp(this.aiPos.x + this.aiVel.x * dt, -HALF_W - 1.35, HALF_W + 1.35);
    this.aiPos.z = THREE.MathUtils.clamp(this.aiPos.z + this.aiVel.z * dt, -HALF_L - 1.95, maxForwardZ);
  }

  private animateIdleCharacter(rig: CharacterRig, t: number, speed: number) {
    rig.body.position.y = Math.sin(t * 2.1) * 0.015 + speed * 0.002;
    rig.leftLeg.rotation.x = 0.05;
    rig.rightLeg.rotation.x = -0.05;
    rig.rightArm.rotation.set(-0.22, 0.15, -0.25);
    rig.leftArm.rotation.set(-0.25, -0.1, 0.25);
  }

  private animateCharacter(
    rig: CharacterRig,
    vel: THREE.Vector3,
    swingTimer: number,
    swingType: ShotType,
    dt: number,
    isPlayer: boolean
  ) {
    const speed = Math.hypot(vel.x, vel.z);
    if (isPlayer) this.playerWalkPhase += speed * dt * 2.4;
    else this.aiWalkPhase += speed * dt * 2.4;
    const phase = isPlayer ? this.playerWalkPhase : this.aiWalkPhase;

    const stride = THREE.MathUtils.clamp(speed / 5.2, 0, 1) * 0.58;
    rig.leftLeg.rotation.x = Math.sin(phase) * stride;
    rig.rightLeg.rotation.x = -Math.sin(phase) * stride;
    rig.body.position.y = Math.abs(Math.sin(phase)) * stride * 0.075;
    rig.body.rotation.x = THREE.MathUtils.clamp(-vel.z * (isPlayer ? 0.025 : -0.025), -0.12, 0.12);
    rig.body.rotation.z = THREE.MathUtils.clamp(vel.x * (isPlayer ? 0.028 : -0.028), -0.12, 0.12);

    // Dynamic paddle swing kinematics!
    if (swingTimer > 0) {
      const backhand = isPlayer ? this.playerBackhand : this.aiBackhand;
      const p = 1 - swingTimer / 0.34; // 0 -> 1
      const arc = Math.sin(p * Math.PI);
      if (swingType === 'smash') {
        rig.rightArm.rotation.set(-2.75 + p * 3.05, backhand ? 0.42 : 0.15, backhand ? 0.42 : -0.15);
        rig.body.rotation.y = (backhand ? -1 : 1) * (0.28 + arc * 0.3);
      } else if (swingType === 'dink') {
        rig.rightArm.rotation.set(-0.2 - arc * 0.48, (backhand ? 0.35 : -0.1) + arc * 0.18, backhand ? 0.3 : -0.18);
        rig.body.rotation.y = (backhand ? -1 : 1) * (0.1 + arc * 0.14);
      } else if (swingType === 'lob') {
        rig.rightArm.rotation.set(-0.25 - p * 1.9, backhand ? 0.38 : 0.0, backhand ? 0.32 : -0.2);
        rig.body.rotation.y = (backhand ? -1 : 1) * (0.22 + arc * 0.24);
      } else {
        rig.rightArm.rotation.set(-0.3 - arc * (swingType === 'serve' ? 1.25 : 1.05), (backhand ? 0.48 : -0.55) + p * (backhand ? -1.25 : 1.55), backhand ? 0.42 : -0.35);
        rig.body.rotation.y = (backhand ? -1 : 1) * (0.24 + arc * 0.24);
      }
      rig.leftArm.rotation.set(-0.3 - arc * 0.25, -0.2, 0.35);
    } else {
      rig.rightArm.rotation.x = THREE.MathUtils.damp(rig.rightArm.rotation.x, -0.28, 10, dt);
      rig.rightArm.rotation.y = THREE.MathUtils.damp(rig.rightArm.rotation.y, 0.15, 10, dt);
      rig.rightArm.rotation.z = THREE.MathUtils.damp(rig.rightArm.rotation.z, -0.24, 10, dt);
      rig.leftArm.rotation.x = THREE.MathUtils.damp(rig.leftArm.rotation.x, -0.28, 10, dt);
      rig.body.rotation.y = THREE.MathUtils.damp(rig.body.rotation.y, 0, 10, dt);
    }
  }

  private getBounceRuleHint(): string {
    if (this.phase === 'pre_serve') {
      return this.server === 'player'
        ? `SERVE · ${this.getServeCourtSide() === 'right' ? 'RIGHT' : 'LEFT'}`
        : `${this.opponent.name.toUpperCase()} SERVES`;
    }
    if (this.phase === 'serve_flight') return 'RETURN · LET IT BOUNCE';
    if (this.phase === 'return_bounce_wait') return '2ND SHOT · LET IT BOUNCE';
    if (this.phase === 'third_shot_bounce_wait') return '3RD SHOT · LET IT BOUNCE';
    if (this.phase === 'rally') return 'RALLY · WATCH NVZ';
    return '';
  }

  private emitHud() {
    const guest = this.networkRole === 'guest';
    const localSide: ServerSide = guest ? 'ai' : 'player';
    this.listener({
      screen: this.screen,
      mode: this.mode,
      localSide,
      practiceMode: this.practiceMode,
      difficulty: this.difficulty,
      opponent: this.opponent,
      playerScore: guest ? this.aiScore : this.playerScore,
      aiScore: guest ? this.playerScore : this.aiScore,
      server: guest ? (this.server === 'player' ? 'ai' : 'player') : this.server,
      serveCourt: this.getServeCourtSide(),
      phase: this.phase,
      targetScore: this.targetScore,
      bounceRuleHint: this.getBounceRuleHint(),
      rallyCount: this.rallyCount,
      lastCallout: this.lastCallout,
      lastCalloutType: this.lastCalloutType,
      commentary: this.commentary,
      refereeCall: this.refereeCall,
      challengesLeft: this.challengesLeft,
      activeReview: this.activeReview,
      lastShotSpeedMph: this.lastShotSpeedMph,
      lastShotType: this.lastShotType,
      lastShotQuality: this.lastShotQuality,
      skillChallenge: this.getSkillChallengeState(),
      isServingNow: this.phase === 'pre_serve' && (guest ? this.server === 'ai' : this.server === 'player'),
      playerInKitchen: guest ? isInKitchen(this.aiPos.x, this.aiPos.z, false) : isInKitchen(this.playerPos.x, this.playerPos.z, true),
      chargeRatio: this.chargeRatio,
      swingWindowActive:
        this.ball.inPlay &&
        this.ball.lastHitter === 'ai' &&
        this.ball.pos.z > 0 &&
        Math.abs(this.ball.pos.x - this.playerPos.x) < 2.2 &&
        Math.abs(this.ball.pos.z - this.playerPos.z) < 2.6,
      matchWinner: guest && this.matchWinner ? (this.matchWinner === 'player' ? 'ai' : 'player') : this.matchWinner,
      matchReward: guest ? null : this.matchReward,
      matchStats: { ...this.matchStats },
      cash: this.cash,
      equippedPaddleId: this.playerPaddle.id,
      paused: this.paused,
    });
    if (this.networkRole === 'host') {
      this.networkSend?.({ type: 'snapshot', state: this.createNetworkSnapshot() });
    }
  }

  private createNetworkSnapshot(): MultiplayerSnapshot {
    return {
      player: { x: this.playerPos.x, z: this.playerPos.z, vx: this.playerVel.x, vz: this.playerVel.z },
      opponent: { x: this.aiPos.x, z: this.aiPos.z, vx: this.aiVel.x, vz: this.aiVel.z },
      ball: {
        x: this.ball.pos.x, y: this.ball.pos.y, z: this.ball.pos.z,
        vx: this.ball.vel.x, vy: this.ball.vel.y, vz: this.ball.vel.z,
        inPlay: this.ball.inPlay, lastHitter: this.ball.lastHitter,
        bouncesPlayer: this.ball.bouncesOnPlayerSide, bouncesOpponent: this.ball.bouncesOnAiSide,
        shotType: this.ball.shotType, touchedNet: this.ball.touchedNetThisFlight,
      },
      playerScore: this.playerScore,
      opponentScore: this.aiScore,
      server: this.server,
      phase: this.phase,
      phaseTimer: this.phaseTimer,
      matchWinner: this.matchWinner,
      lastCallout: this.lastCallout,
      lastCalloutType: this.lastCalloutType,
      lastShotSpeedMph: this.lastShotSpeedMph,
      lastShotType: this.lastShotType,
      lastShotQuality: this.lastShotQuality,
      opponentName: this.opponent.name,
      screen: this.screen,
    };
  }

  private getSkillChallengeState(): MatchHudState['skillChallenge'] {
    const progress = Math.min(this.skillChallenge.target, this.matchStats[this.skillChallenge.metric]);
    return { ...this.skillChallenge, progress, completed: progress >= this.skillChallenge.target };
  }

  public dispose() {
    this.disposed = true;
    commentator.stopAll();
    commentator.setListener(null);
    commentator.setDuckListener(null);
    audio.stopMusicLoop();
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    this.disposables.forEach((d) => d.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
