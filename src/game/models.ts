import * as THREE from 'three';
import type { CourtMap, PaddleSpec, RefereeSignal } from './types';
import {
  APRON_LENGTH,
  APRON_WIDTH,
  COURT_LENGTH,
  COURT_WIDTH,
  createContactShadowTexture,
  createCourtTexture,
  createGrassTexture,
  createNetTexture,
  createPaddleFaceTexture,
  createSponsorBoardTexture,
  createWindscreenTexture,
  HALF_L,
  HALF_W,
} from './textures';
import { NET_POST_X, netHeightAt } from './physics';

export interface CharacterRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  paddleMount: THREE.Group;
  shadow: THREE.Mesh;
  shirtMat: THREE.MeshStandardMaterial;
  shortsMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  hairMat: THREE.MeshStandardMaterial;
  currentPaddle: THREE.Group | null;
  paddleTex: THREE.CanvasTexture | null;
}

/** Build a composite multi-part realistic 3D pickleball paddle matching real brand silhouette & face */
export function buildPaddleMesh(spec: PaddleSpec, anisotropy: number): {
  group: THREE.Group;
  texture: THREE.CanvasTexture;
} {
  const group = new THREE.Group();

  // Real dimensions scaled gently for crisp third-person readability (~1.12x)
  let bladeW = 0.205;
  let bladeH = 0.275;
  let handleL = 0.138;
  let cornerR = 0.04;

  if (spec.shape === 'elongated' || spec.shape === 'open-throat') {
    bladeW = 0.188;
    bladeH = 0.296;
    handleL = 0.148;
    cornerR = 0.036;
  } else if (spec.shape === 'widebody') {
    bladeW = 0.222;
    bladeH = 0.258;
    handleL = 0.13;
    cornerR = 0.045;
  }

  const hw = bladeW / 2;
  const thick = (spec.thicknessMm / 1000) * 1.15;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + cornerR, 0);
  shape.lineTo(hw - cornerR, 0);
  shape.quadraticCurveTo(hw, 0, hw, cornerR);
  shape.lineTo(hw, bladeH - cornerR);
  shape.quadraticCurveTo(hw, bladeH, hw - cornerR, bladeH);
  shape.lineTo(-hw + cornerR, bladeH);
  shape.quadraticCurveTo(-hw, bladeH, -hw, bladeH - cornerR);
  shape.lineTo(-hw, cornerR);
  shape.quadraticCurveTo(-hw, 0, -hw + cornerR, 0);

  // Signature open-throat cutout for Selkirk LUXX Control Air & VANGUARD Power Air
  if (spec.shape === 'open-throat') {
    const hole = new THREE.Path();
    hole.moveTo(-0.022, 0.018);
    hole.lineTo(0.022, 0.018);
    hole.quadraticCurveTo(0.032, 0.056, 0.0, 0.072);
    hole.quadraticCurveTo(-0.032, 0.056, -0.022, 0.018);
    shape.holes.push(hole);
  }

  const edgeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: thick,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 10,
  });
  edgeGeo.translate(0, 0, -thick / 2);

  // Normalize UVs on face so CanvasTexture fits edge-to-edge cleanly
  const uv = edgeGeo.attributes.uv;
  const pos = edgeGeo.attributes.position;
  for (let i = 0; i < uv.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    uv.setXY(i, (px + hw) / bladeW, py / bladeH);
  }
  uv.needsUpdate = true;

  const faceTex = createPaddleFaceTexture(spec, anisotropy);
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    roughness: spec.visuals.weaveStyle === 'gloss' ? 0.36 : 0.72,
    metalness: spec.visuals.weaveStyle === 'carbon' ? 0.16 : 0.08,
  });
  const edgeMat = new THREE.MeshStandardMaterial({
    color: spec.visuals.edgeColor,
    roughness: 0.42,
    metalness: 0.25,
  });

  const blade = new THREE.Mesh(edgeGeo, [faceMat, edgeMat]);
  blade.castShadow = true;
  blade.position.y = handleL;
  group.add(blade);

  // Wrapped octagonal handle
  const gripGeo = new THREE.CylinderGeometry(0.0185, 0.021, handleL, 8);
  const gripMat = new THREE.MeshStandardMaterial({
    color: spec.visuals.gripColor,
    roughness: 0.88,
    metalness: 0.02,
  });
  const grip = new THREE.Mesh(gripGeo, gripMat);
  grip.position.y = handleL / 2;
  grip.scale.set(0.88, 1, 1.15);
  grip.castShadow = true;
  group.add(grip);

  // Accent collar ring where grip meets throat
  const collarGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.016, 12);
  const collarMat = new THREE.MeshStandardMaterial({
    color: spec.visuals.accentColor,
    roughness: 0.35,
    metalness: 0.4,
  });
  const collar = new THREE.Mesh(collarGeo, collarMat);
  collar.position.y = handleL - 0.008;
  collar.scale.set(0.95, 1, 1.18);
  group.add(collar);

  // Butt cap
  const capGeo = new THREE.CylinderGeometry(0.024, 0.022, 0.016, 8);
  const cap = new THREE.Mesh(capGeo, edgeMat);
  cap.position.y = 0.008;
  cap.scale.set(0.9, 1, 1.16);
  group.add(cap);

  return { group, texture: faceTex };
}

/** Build articulated composite athletic character rig (pivoted at ground y=0) */
export function buildCharacterRig(opts: {
  shirtColor: string;
  shortsColor: string;
  accentColor: string;
  skinTone: string;
  hairColor: string;
  paddle: PaddleSpec;
  anisotropy: number;
  shadowTex: THREE.CanvasTexture;
  facingNegZ: boolean;
}): CharacterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const shirtMat = new THREE.MeshStandardMaterial({ color: opts.shirtColor, roughness: 0.78, metalness: 0.02 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: opts.shortsColor, roughness: 0.84, metalness: 0.02 });
  const accentMat = new THREE.MeshStandardMaterial({ color: opts.accentColor, roughness: 0.4, metalness: 0.05 });
  const skinMat = new THREE.MeshStandardMaterial({ color: opts.skinTone, roughness: 0.62, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: opts.hairColor, roughness: 0.88, metalness: 0.02 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.55, metalness: 0.05 });
  const soleMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.9 });

  // Soft ground contact shadow decal
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 0.95),
    new THREE.MeshBasicMaterial({
      map: opts.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  root.add(shadow);

  // Build articulated left/right legs pivoted at hip (y = 0.88)
  const makeLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.115, 0.88, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.28, 6, 12), shortsMat);
    thigh.position.y = -0.18;
    thigh.castShadow = true;
    leg.add(thigh);

    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.26, 6, 12), skinMat);
    calf.position.y = -0.52;
    calf.castShadow = true;
    leg.add(calf);

    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.044, 0.11, 10), shoeMat);
    sock.position.y = -0.71;
    leg.add(sock);

    // Athletic court sneaker (base flush with y = -0.88 -> world y = 0)
    const shoeUpper = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.08, 0.26), shoeMat);
    shoeUpper.position.set(0, -0.825, 0.045);
    shoeUpper.castShadow = true;
    leg.add(shoeUpper);

    const shoeSole = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.026, 0.275), soleMat);
    shoeSole.position.set(0, -0.867, 0.045);
    leg.add(shoeSole);

    const shoeStripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.022, 0.13), accentMat);
    shoeStripe.position.set(0, -0.82, 0.02);
    leg.add(shoeStripe);

    return leg;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  body.add(leftLeg, rightLeg);

  // Pelvis / Shorts band
  const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.19, 0.2, 12), shortsMat);
  hips.position.y = 0.94;
  hips.scale.set(1.1, 1, 0.78);
  hips.castShadow = true;
  body.add(hips);

  // Athletic tapered torso
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.172, 0.48, 12), shirtMat);
  torso.position.y = 1.24;
  torso.scale.set(1.06, 1, 0.72);
  torso.castShadow = true;
  body.add(torso);

  // Shirt chest accent band
  const chestBand = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.048, 0.295), accentMat);
  chestBand.position.set(0, 1.33, 0);
  body.add(chestBand);

  // Collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.022, 6, 14), accentMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.48;
  body.add(collar);

  // Neck + Head group
  const head = new THREE.Group();
  head.position.set(0, 1.5, 0);
  body.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.064, 0.1, 10), skinMat);
  neck.position.y = 0.03;
  head.add(neck);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 14), skinMat);
  skull.position.y = 0.17;
  skull.scale.set(0.92, 1.05, 0.98);
  skull.castShadow = true;
  head.add(skull);

  // Hair cap
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.128, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  hair.position.set(0, 0.185, -0.015);
  hair.scale.set(0.95, 1.02, 1.0);
  head.add(hair);

  // Sporty visor/cap brim facing forward (+Z local space)
  const capCrown = new THREE.Mesh(
    new THREE.CylinderGeometry(0.118, 0.124, 0.052, 16, 1, true),
    accentMat
  );
  capCrown.position.set(0, 0.228, 0);
  head.add(capCrown);

  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.016, 0.11), accentMat);
  brim.position.set(0, 0.215, 0.14);
  brim.rotation.x = 0.12;
  head.add(brim);

  // Left arm (balance arm — local +X corresponds to anatomical left when facing +Z forward)
  const leftArm = new THREE.Group();
  leftArm.position.set(0.245, 1.41, 0);
  body.add(leftArm);

  const lSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.13, 6, 10), shirtMat);
  lSleeve.position.y = -0.08;
  lSleeve.castShadow = true;
  leftArm.add(lSleeve);

  const lFore = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.28, 6, 10), skinMat);
  lFore.position.set(0, -0.28, 0.08);
  lFore.rotation.x = -0.55;
  lFore.castShadow = true;
  leftArm.add(lFore);

  const lWristband = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.05, 10), accentMat);
  lWristband.position.set(0, -0.37, 0.16);
  lWristband.rotation.x = Math.PI / 2 - 0.55;
  leftArm.add(lWristband);

  // Right arm (paddle arm — local -X corresponds to anatomical right when facing +Z forward)
  const rightArm = new THREE.Group();
  rightArm.position.set(-0.245, 1.41, 0);
  body.add(rightArm);

  const rSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.13, 6, 10), shirtMat);
  rSleeve.position.y = -0.08;
  rSleeve.castShadow = true;
  rightArm.add(rSleeve);

  const rFore = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.29, 6, 10), skinMat);
  rFore.position.set(0, -0.26, 0.11);
  rFore.rotation.x = -0.78;
  rFore.castShadow = true;
  rightArm.add(rFore);

  const rWristband = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.05, 10), accentMat);
  rWristband.position.set(0, -0.35, 0.21);
  rWristband.rotation.x = Math.PI / 2 - 0.78;
  rightArm.add(rWristband);

  const paddleMount = new THREE.Group();
  paddleMount.position.set(0, -0.36, 0.25);
  paddleMount.rotation.set(Math.PI * 0.44, 0, -0.18);
  rightArm.add(paddleMount);

  // Initial orientation (+Z forward in local space; player faces -Z toward opponent net)
  root.rotation.y = opts.facingNegZ ? Math.PI : 0;

  const builtPaddle = buildPaddleMesh(opts.paddle, opts.anisotropy);
  paddleMount.add(builtPaddle.group);

  return {
    root,
    body,
    head,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    paddleMount,
    shadow,
    shirtMat,
    shortsMat,
    accentMat,
    skinMat,
    hairMat,
    currentPaddle: builtPaddle.group,
    paddleTex: builtPaddle.texture,
  };
}

/** Swap a character's 3D paddle cleanly with full disposal */
export function equipCharacterPaddle(rig: CharacterRig, spec: PaddleSpec, anisotropy: number) {
  if (rig.currentPaddle) {
    rig.paddleMount.remove(rig.currentPaddle);
    rig.currentPaddle.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        m.geometry.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material.dispose();
      }
    });
  }
  if (rig.paddleTex) {
    rig.paddleTex.dispose();
  }
  const built = buildPaddleMesh(spec, anisotropy);
  rig.paddleMount.add(built.group);
  rig.currentPaddle = built.group;
  rig.paddleTex = built.texture;
}

/** Build the complete sunlit championship outdoor pickleball complex */
export function buildStadiumEnvironment(scene: THREE.Scene, anisotropy: number): {
  disposables: Array<{ dispose: () => void }>;
  shadowTex: THREE.CanvasTexture;
  serviceBoxHighlight: THREE.Mesh;
  updateCrowd: (timeSec: number, excitement: number) => void;
  updateReferees: (timeSec: number, dt: number, ballPos: THREE.Vector3) => void;
  triggerRefereeSignal: (signal: RefereeSignal, duration?: number) => void;
  applyTheme: (theme: CourtMap) => void;
} {
  const firstEnvironmentChild = scene.children.length;
  const disposables: Array<{ dispose: () => void }> = [];
  const shadowTex = createContactShadowTexture();
  disposables.push(shadowTex);

  // 1. Continuous sunlit grass park lawn fading into golden horizon fog (zero floating void!)
  const grassTex = createGrassTexture(anisotropy);
  const grassGeo = new THREE.PlaneGeometry(180, 180);
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.96, metalness: 0.0 });
  const grass = new THREE.Mesh(grassGeo, grassMat);
  grass.rotation.x = -Math.PI / 2;
  grass.position.y = -0.04;
  grass.name = 'court-lawn';
  grass.receiveShadow = true;
  scene.add(grass);
  disposables.push(grassTex, grassGeo, grassMat);

  // 2. Raised concrete apron curb + regulation tournament acrylic court
  const slabGeo = new THREE.BoxGeometry(APRON_WIDTH + 0.5, 0.05, APRON_LENGTH + 0.5);
  const slabMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.85 });
  const slab = new THREE.Mesh(slabGeo, slabMat);
  slab.position.y = -0.028;
  slab.name = 'court-slab';
  slab.receiveShadow = true;
  scene.add(slab);
  disposables.push(slabGeo, slabMat);

  const { map: courtMap, roughnessMap: courtRough } = createCourtTexture(anisotropy);
  const courtGeo = new THREE.PlaneGeometry(APRON_WIDTH, APRON_LENGTH);
  const courtMat = new THREE.MeshStandardMaterial({
    map: courtMap,
    roughnessMap: courtRough,
    roughness: 0.82,
    metalness: 0.02,
  });
  const court = new THREE.Mesh(courtGeo, courtMat);
  court.rotation.x = -Math.PI / 2;
  court.position.y = 0;
  court.name = 'court-surface';
  court.receiveShadow = true;
  scene.add(court);
  disposables.push(courtMap, courtRough, courtGeo, courtMat);

  // Subtle legal diagonal service-box highlight decal (shown only during pre-serve!)
  const sbGeo = new THREE.PlaneGeometry(HALF_W - 0.06, HALF_L - 2.1336 - 0.06);
  const sbMat = new THREE.MeshBasicMaterial({
    color: '#fef08a',
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const serviceBoxHighlight = new THREE.Mesh(sbGeo, sbMat);
  serviceBoxHighlight.rotation.x = -Math.PI / 2;
  serviceBoxHighlight.position.y = 0.008;
  serviceBoxHighlight.visible = false;
  scene.add(serviceBoxHighlight);
  disposables.push(sbGeo, sbMat);

  // 3. Official Catenary Pickleball Net Assembly
  const netGroup = new THREE.Group();
  scene.add(netGroup);

  const postMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.35, metalness: 0.82 });
  const postGeo = new THREE.CylinderGeometry(0.042, 0.045, 0.98, 12);
  const capMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.25, metalness: 0.88 });
  const basePlateGeo = new THREE.CylinderGeometry(0.11, 0.12, 0.04, 12);

  for (const sx of [-1, 1]) {
    const px = sx * NET_POST_X;
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(px, 0.49, 0);
    post.castShadow = true;
    netGroup.add(post);

    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), capMat);
    cap.position.set(px, 0.98, 0);
    netGroup.add(cap);

    const plate = new THREE.Mesh(basePlateGeo, postMat);
    plate.position.set(px, 0.02, 0);
    netGroup.add(plate);
  }
  disposables.push(postMat, postGeo, capMat, basePlateGeo);

  // Curved net mesh plane matching catenary height curve
  const netTex = createNetTexture(anisotropy);
  const netSegs = 24;
  const netMeshGeo = new THREE.PlaneGeometry(NET_POST_X * 2, 0.88, netSegs, 1);
  const netPos = netMeshGeo.attributes.position;
  for (let i = 0; i < netPos.count; i++) {
    const vx = netPos.getX(i);
    const vy = netPos.getY(i);
    const topH = netHeightAt(vx);
    if (vy > 0) {
      netPos.setY(i, topH);
    } else {
      netPos.setY(i, 0.04);
    }
  }
  netMeshGeo.computeVertexNormals();
  const netMat = new THREE.MeshStandardMaterial({
    map: netTex,
    transparent: true,
    side: THREE.DoubleSide,
    roughness: 0.85,
    alphaTest: 0.12,
  });
  const netMesh = new THREE.Mesh(netMeshGeo, netMat);
  netMesh.castShadow = true;
  netGroup.add(netMesh);
  disposables.push(netTex, netMeshGeo, netMat);

  // White vinyl top headband tape following catenary curve
  const tapePoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const x = THREE.MathUtils.lerp(-NET_POST_X, NET_POST_X, i / 24);
    tapePoints.push(new THREE.Vector3(x, netHeightAt(x), 0));
  }
  const tapeCurve = new THREE.CatmullRomCurve3(tapePoints);
  const tapeGeo = new THREE.TubeGeometry(tapeCurve, 32, 0.024, 8, false);
  const tapeMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.42, metalness: 0.04 });
  const tape = new THREE.Mesh(tapeGeo, tapeMat);
  tape.castShadow = true;
  netGroup.add(tape);

  // Center tension strap
  const strapGeo = new THREE.BoxGeometry(0.055, netHeightAt(0), 0.028);
  const strap = new THREE.Mesh(strapGeo, tapeMat);
  strap.position.set(0, netHeightAt(0) / 2, 0);
  netGroup.add(strap);
  disposables.push(tapeGeo, tapeMat, strapGeo);

  // 4. Perimeter Windscreen Fencing & Sponsor Boards
  const fenceX = APRON_WIDTH / 2 + 0.15;
  const fenceZ = APRON_LENGTH / 2 + 0.15;
  const fenceH = 2.65;
  const windTex = createWindscreenTexture(anisotropy);
  const windMat = new THREE.MeshStandardMaterial({
    map: windTex,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.32, metalness: 0.85 });

  // Back windscreen wall (far side z = -fenceZ) and side fences
  const backFenceGeo = new THREE.PlaneGeometry(fenceX * 2, fenceH);
  const backFence = new THREE.Mesh(backFenceGeo, windMat);
  backFence.position.set(0, fenceH / 2, -fenceZ);
  backFence.receiveShadow = true;
  scene.add(backFence);

  // Low sideline courtside boards (open sightlines so the stadium crowd shines on both sides!)
  const sideBoardGeo = new THREE.BoxGeometry(0.14, 0.72, fenceZ * 2);
  const sideBoardMat = new THREE.MeshStandardMaterial({ color: '#102437', roughness: 0.52, metalness: 0.15 });
  const sideTrimGeo = new THREE.BoxGeometry(0.16, 0.08, fenceZ * 2);
  const sideTrimMat = new THREE.MeshStandardMaterial({ color: '#d9f22b', roughness: 0.35, metalness: 0.1 });
  for (const sx of [-1, 1]) {
    const board = new THREE.Mesh(sideBoardGeo, sideBoardMat);
    board.position.set(sx * (fenceX - 0.15), 0.36, 0);
    board.castShadow = true;
    board.receiveShadow = true;
    scene.add(board);

    const trim = new THREE.Mesh(sideTrimGeo, sideTrimMat);
    trim.position.set(sx * (fenceX - 0.15), 0.74, 0);
    scene.add(trim);
  }
  disposables.push(windTex, windMat, frameMat, backFenceGeo, sideBoardGeo, sideBoardMat, sideTrimGeo, sideTrimMat);

  // Galvanized steel top rails & fence posts along back wall
  const railGeo = new THREE.CylinderGeometry(0.032, 0.032, fenceX * 2, 8);
  const backRail = new THREE.Mesh(railGeo, frameMat);
  backRail.rotation.z = Math.PI / 2;
  backRail.position.set(0, fenceH, -fenceZ);
  scene.add(backRail);

  const postPoleGeo = new THREE.CylinderGeometry(0.036, 0.036, fenceH, 8);
  for (let i = -3; i <= 3; i++) {
    const p = new THREE.Mesh(postPoleGeo, frameMat);
    p.position.set(i * 2.32, fenceH / 2, -fenceZ);
    p.castShadow = true;
    scene.add(p);
  }
  disposables.push(railGeo, postPoleGeo);

  // Championship Sponsor Boards along the back fence
  const sponsors = [
    { label: 'SELKIRK SPORT', bg: '#0f172a', accent: '#e11d48' },
    { label: 'LUZZ PICKLEBALL', bg: '#112236', accent: '#f97316' },
    { label: 'COURTLINE OPEN', bg: '#0d261f', accent: '#d9f22b' },
    { label: 'JOOLA TOUR', bg: '#111827', accent: '#22c55e' },
  ];
  const boardGeo = new THREE.PlaneGeometry(3.3, 0.85);
  sponsors.forEach((s, i) => {
    const tex = createSponsorBoardTexture(s.label, s.bg, s.accent, anisotropy);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65 });
    const mesh = new THREE.Mesh(boardGeo, mat);
    mesh.position.set(-5.05 + i * 3.36, 0.52, -fenceZ + 0.08);
    scene.add(mesh);
    disposables.push(tex, mat);
  });
  disposables.push(boardGeo);

  // 5. Packed 5-Tier Championship Bleachers with Lively Animated Crowds on Both Sidelines!
  const bleacherMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.62, metalness: 0.42 });
  const benchMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.44, metalness: 0.58 });
  const rowStepGeo = new THREE.BoxGeometry(0.68, 0.44, 19.6);
  const benchTopGeo = new THREE.BoxGeometry(0.56, 0.07, 19.6);

  const specColors = [
    '#e11d48', '#2563eb', '#f59e0b', '#0d9488', '#f8fafc',
    '#475569', '#7c3aed', '#16a34a', '#ea580c', '#0284c7', '#be185d', '#d9f22b',
  ];
  const skinTones = ['#f2cbb0', '#e1b591', '#c9936c', '#9c6844', '#6d442b'];
  const torsoGeo = new THREE.BoxGeometry(0.36, 0.52, 0.30);
  const headGeo = new THREE.SphereGeometry(0.128, 9, 9);
  const armGeo = new THREE.BoxGeometry(0.10, 0.36, 0.10);
  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.82 });
  const skinCrowdMat = new THREE.MeshStandardMaterial({ roughness: 0.72 });

  const crowdPositions: Array<{
    x: number;
    y: number;
    z: number;
    color: string;
    skin: string;
    phase: number;
    scaleY: number;
    facingSign: number;
  }> = [];

  for (const sx of [-1, 1]) {
    for (let tier = 0; tier < 5; tier++) {
      const bx = sx * (fenceX + 0.42 + tier * 0.66);
      const by = 0.22 + tier * 0.46;
      const step = new THREE.Mesh(rowStepGeo, bleacherMat);
      step.position.set(bx, by, 0);
      step.castShadow = true;
      step.receiveShadow = true;
      scene.add(step);

      const bench = new THREE.Mesh(benchTopGeo, benchMat);
      bench.position.set(bx - sx * 0.08, by + 0.24, 0);
      scene.add(bench);

      // Packed 92% capacity championship crowd!
      for (let z = -9.1; z <= 9.1; z += 0.66) {
        if (Math.random() < 0.92) {
          crowdPositions.push({
            x: bx - sx * 0.05,
            y: by + 0.53,
            z: z + (Math.random() - 0.5) * 0.14,
            color: specColors[Math.floor(Math.random() * specColors.length)],
            skin: skinTones[Math.floor(Math.random() * skinTones.length)],
            phase: Math.random() * Math.PI * 2,
            scaleY: 0.88 + Math.random() * 0.24,
            facingSign: sx > 0 ? -1 : 1,
          });
        }
      }
    }
  }

  // Also add festive championship sideline canopies behind top row of bleachers
  const canopyPostGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.8, 6);
  const backWallMat = new THREE.MeshStandardMaterial({ color: '#142537', roughness: 0.72 });
  const backBannerGeo = new THREE.BoxGeometry(0.18, 1.35, 19.6);
  for (const sx of [-1, 1]) {
    const wallX = sx * (fenceX + 3.65);
    const backBanner = new THREE.Mesh(backBannerGeo, backWallMat);
    backBanner.position.set(wallX, 2.95, 0);
    scene.add(backBanner);
    for (const pz of [-9.2, -3, 3, 9.2]) {
      const p = new THREE.Mesh(canopyPostGeo, frameMat);
      p.position.set(wallX, 1.4, pz);
      scene.add(p);
    }
  }
  disposables.push(canopyPostGeo, backWallMat, backBannerGeo);

  const torsoInst = new THREE.InstancedMesh(torsoGeo, crowdMat, crowdPositions.length);
  const headInst = new THREE.InstancedMesh(headGeo, skinCrowdMat, crowdPositions.length);
  const armLInst = new THREE.InstancedMesh(armGeo, crowdMat, crowdPositions.length);
  const armRInst = new THREE.InstancedMesh(armGeo, crowdMat, crowdPositions.length);
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  crowdPositions.forEach((p, idx) => {
    cTmp.set(p.color);
    torsoInst.setColorAt(idx, cTmp);
    armLInst.setColorAt(idx, cTmp);
    armRInst.setColorAt(idx, cTmp);
    cTmp.set(p.skin);
    headInst.setColorAt(idx, cTmp);
  });
  if (torsoInst.instanceColor) torsoInst.instanceColor.needsUpdate = true;
  if (headInst.instanceColor) headInst.instanceColor.needsUpdate = true;
  if (armLInst.instanceColor) armLInst.instanceColor.needsUpdate = true;
  if (armRInst.instanceColor) armRInst.instanceColor.needsUpdate = true;
  torsoInst.frustumCulled = false;
  headInst.frustumCulled = false;
  armLInst.frustumCulled = false;
  armRInst.frustumCulled = false;

  const updateCrowd = (timeSec: number, excitement: number) => {
    const cheer = Math.max(0, Math.min(1, excitement));
    for (let idx = 0; idx < crowdPositions.length; idx++) {
      const p = crowdPositions[idx];
      const idleBob = Math.sin(timeSec * 2.4 + p.phase) * 0.025;
      const jump = cheer * Math.abs(Math.sin(timeSec * 9.5 + p.phase * 1.9)) * 0.24;
      const yBase = p.y + idleBob + jump;
      const rotY = p.facingSign > 0 ? Math.PI / 2 : -Math.PI / 2;

      dummy.position.set(p.x, yBase, p.z);
      dummy.scale.set(1, p.scaleY, 1);
      dummy.rotation.set(0, rotY, 0);
      dummy.updateMatrix();
      torsoInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, yBase + 0.36 * p.scaleY, p.z);
      dummy.scale.setScalar(0.98);
      dummy.rotation.set(0, rotY, 0);
      dummy.updateMatrix();
      headInst.setMatrixAt(idx, dummy.matrix);

      // Arms rise up excitedly when cheering!
      const armLift = cheer * (0.25 + 0.09 * Math.sin(timeSec * 14 + p.phase));
      const armTilt = cheer > 0.15 ? 2.65 : 0.12;
      dummy.position.set(p.x, yBase + 0.08 + armLift, p.z - 0.22);
      dummy.scale.set(1, 1, 1);
      dummy.rotation.set(armTilt * 0.12, rotY, armTilt);
      dummy.updateMatrix();
      armLInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, yBase + 0.08 + armLift, p.z + 0.22);
      dummy.rotation.set(-armTilt * 0.12, rotY, -armTilt);
      dummy.updateMatrix();
      armRInst.setMatrixAt(idx, dummy.matrix);
    }
    torsoInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    armLInst.instanceMatrix.needsUpdate = true;
    armRInst.instanceMatrix.needsUpdate = true;
  };
  updateCrowd(0, 0);

  scene.add(torsoInst, headInst, armLInst, armRInst);
  disposables.push(bleacherMat, benchMat, rowStepGeo, benchTopGeo, torsoGeo, headGeo, armGeo, crowdMat, skinCrowdMat);

  // 6. Four Towering Stadium LED Floodlight Poles
  const poleMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.36, metalness: 0.8 });
  const housingMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4, metalness: 0.7 });
  const ledFaceMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: '#fef3c7',
    emissiveIntensity: 0.65,
    roughness: 0.2,
  });
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 9.2, 10);
  const headBarGeo = new THREE.BoxGeometry(1.4, 0.14, 0.14);
  const fixtureGeo = new THREE.BoxGeometry(0.32, 0.22, 0.12);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = sx * (fenceX + 3.8);
      const lz = sz * (fenceZ - 1.5);
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(lx, 4.6, lz);
      pole.castShadow = true;
      scene.add(pole);

      const bar = new THREE.Mesh(headBarGeo, housingMat);
      bar.position.set(lx, 9.25, lz);
      bar.lookAt(0, 2, 0);
      scene.add(bar);

      for (const ox of [-0.45, 0, 0.45]) {
        const fix = new THREE.Mesh(fixtureGeo, ledFaceMat);
        fix.position.set(ox, 0.14, 0.08);
        bar.add(fix);
      }
    }
  }
  disposables.push(poleMat, housingMat, ledFaceMat, poleGeo, headBarGeo, fixtureGeo);

  // 7. Natural Tree Perimeter (Instanced Coastal Cypress & Canopy Trees around complex)
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 3.2, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4033', roughness: 0.94 });
  const canopyGeo = new THREE.DodecahedronGeometry(1.9, 1);
  const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.88 });

  const treeCoords: Array<[number, number, number]> = [];
  for (let i = 0; i < 38; i++) {
    const angle = (i / 38) * Math.PI * 2;
    const rad = 20 + Math.random() * 14;
    const tx = Math.cos(angle) * rad;
    const tz = Math.sin(angle) * rad - 4;
    // Keep camera corridor behind player wide open
    if (tz > 9 && Math.abs(tx) < 10) continue;
    treeCoords.push([tx, tz, 0.82 + Math.random() * 0.45]);
  }
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCoords.length);
  const foliagePalette = ['#2f5a2b', '#386a33', '#274c25', '#42713a'];
  treeCoords.forEach(([tx, tz, sc], idx) => {
    dummy.position.set(tx, 1.5 * sc, tz);
    dummy.scale.set(sc, sc * (1.0 + Math.random() * 0.35), sc);
    dummy.rotation.y = Math.random() * Math.PI * 2;
    dummy.updateMatrix();
    trunks.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(tx, 3.8 * sc, tz);
    dummy.scale.set(sc * (0.9 + Math.random() * 0.3), sc * (1.1 + Math.random() * 0.35), sc * (0.9 + Math.random() * 0.3));
    dummy.updateMatrix();
    canopies.setMatrixAt(idx, dummy.matrix);
    cTmp.set(foliagePalette[idx % foliagePalette.length]);
    canopies.setColorAt(idx, cTmp);
  });
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  canopies.computeBoundingSphere();
  scene.add(trunks, canopies);
  disposables.push(trunkGeo, trunkMat, canopyGeo, canopyMat);

  // 8. Official On-Court Referees: Elevated Chair Umpire + 2 Baseline Line Judges!
  interface RefRig {
    root: THREE.Group;
    head: THREE.Group;
    armL: THREE.Group;
    armR: THREE.Group;
  }

  const stripeCanvas = document.createElement('canvas');
  stripeCanvas.width = 128;
  stripeCanvas.height = 128;
  const sctx = stripeCanvas.getContext('2d')!;
  sctx.fillStyle = '#f8fafc';
  sctx.fillRect(0, 0, 128, 128);
  sctx.fillStyle = '#0f172a';
  for (let x = 0; x < 128; x += 24) {
    sctx.fillRect(x, 0, 12, 128);
  }
  const refShirtTex = new THREE.CanvasTexture(stripeCanvas);
  refShirtTex.colorSpace = THREE.SRGBColorSpace;
  refShirtTex.wrapS = THREE.RepeatWrapping;
  refShirtTex.wrapT = THREE.RepeatWrapping;

  const refStripedMat = new THREE.MeshStandardMaterial({ map: refShirtTex, roughness: 0.78 });
  const refNavyMat = new THREE.MeshStandardMaterial({ color: '#1e3a5f', roughness: 0.76 });
  const refPantsMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.88 });
  const refCapMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.55 });
  const refAccentMat = new THREE.MeshStandardMaterial({ color: '#d9f22b', roughness: 0.42 });
  const refSkinMat = new THREE.MeshStandardMaterial({ color: '#d7aa84', roughness: 0.65 });
  const refStandMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.45, metalness: 0.55 });
  const refSeatMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.75 });
  const clipboardMat = new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.68 });
  const paperMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.9 });

  const makeOfficial = (isChairRef: boolean, skinColor: string): RefRig => {
    const root = new THREE.Group();
    const skin = isChairRef ? refSkinMat : new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.65 });
    if (!isChairRef) disposables.push(skin);

    const torsoMat = isChairRef ? refStripedMat : refNavyMat;

    // Legs (seated bent on chair ref, athletic stance on line judges)
    const legGeo = new THREE.CapsuleGeometry(0.068, 0.36, 5, 10);
    const lLeg = new THREE.Mesh(legGeo, refPantsMat);
    const rLeg = new THREE.Mesh(legGeo, refPantsMat);
    if (isChairRef) {
      lLeg.position.set(-0.11, 0.56, 0.12);
      rLeg.position.set(0.11, 0.56, 0.12);
      lLeg.rotation.x = Math.PI * 0.42;
      rLeg.rotation.x = Math.PI * 0.42;
    } else {
      lLeg.position.set(-0.11, 0.46, 0);
      rLeg.position.set(0.11, 0.46, 0);
    }
    lLeg.castShadow = true;
    rLeg.castShadow = true;
    root.add(lLeg, rLeg);

    // Lower shins for chair ref
    if (isChairRef) {
      const shinGeo = new THREE.CapsuleGeometry(0.056, 0.34, 5, 10);
      const lShin = new THREE.Mesh(shinGeo, refPantsMat);
      const rShin = new THREE.Mesh(shinGeo, refPantsMat);
      lShin.position.set(-0.11, 0.30, 0.31);
      rShin.position.set(0.11, 0.30, 0.31);
      root.add(lShin, rShin);
      disposables.push(shinGeo);
    }

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.17, 0.50, 12), torsoMat);
    torso.position.y = isChairRef ? 0.90 : 1.15;
    torso.scale.set(1.06, 1, 0.74);
    torso.castShadow = true;
    root.add(torso);

    // Whistle lanyard stripe on chest
    const lanyard = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, 0.29), refAccentMat);
    lanyard.position.set(0, isChairRef ? 0.96 : 1.21, 0.02);
    root.add(lanyard);

    const head = new THREE.Group();
    head.position.set(0, isChairRef ? 1.21 : 1.46, 0);
    root.add(head);

    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 12), skin);
    skull.position.y = 0.14;
    skull.castShadow = true;
    head.add(skull);

    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.124, 0.075, 14),
      isChairRef ? refCapMat : refNavyMat
    );
    cap.position.y = 0.21;
    head.add(cap);

    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.016, 0.12), refAccentMat);
    brim.position.set(0, 0.19, 0.13);
    head.add(brim);

    // Articulated arms for official hand signals!
    const armGeo = new THREE.CapsuleGeometry(0.052, 0.38, 5, 10);
    const armL = new THREE.Group();
    armL.position.set(0.24, isChairRef ? 1.10 : 1.35, 0);
    const armLMesh = new THREE.Mesh(armGeo, skin);
    armLMesh.position.y = -0.22;
    armLMesh.castShadow = true;
    armL.add(armLMesh);
    root.add(armL);

    const armR = new THREE.Group();
    armR.position.set(-0.24, isChairRef ? 1.10 : 1.35, 0);
    const armRMesh = new THREE.Mesh(armGeo, skin);
    armRMesh.position.y = -0.22;
    armRMesh.castShadow = true;
    armR.add(armRMesh);
    if (isChairRef) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.24, 0.018), clipboardMat);
      board.position.set(0, -0.34, 0.10);
      board.rotation.x = -0.5;
      armL.add(board);
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.19), paperMat);
      sheet.position.set(0, -0.34, 0.112);
      sheet.rotation.x = -0.5;
      armL.add(sheet);
    }
    root.add(armR);
    disposables.push(legGeo, armGeo);

    return { root, head, armL, armR };
  };

  // Elevated Umpire Chair right beside the net post on the right sideline (+X)
  const chairGroup = new THREE.Group();
  const chairX = HALF_W + 1.05;
  chairGroup.position.set(chairX, 0, 0);
  chairGroup.rotation.y = -Math.PI / 2; // faces court center (-X)
  scene.add(chairGroup);

  const legPoleGeo = new THREE.CylinderGeometry(0.032, 0.036, 1.38, 8);
  for (const lx of [-0.34, 0.34]) {
    for (const lz of [-0.34, 0.34]) {
      const lp = new THREE.Mesh(legPoleGeo, refStandMat);
      lp.position.set(lx, 0.69, lz);
      lp.castShadow = true;
      chairGroup.add(lp);
    }
  }
  const platform = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.06, 0.90), refStandMat);
  platform.position.set(0, 1.36, 0.04);
  platform.castShadow = true;
  chairGroup.add(platform);

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.09, 0.56), refSeatMat);
  seat.position.set(0, 1.66, -0.05);
  chairGroup.add(seat);

  const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.44, 0.07), refSeatMat);
  backrest.position.set(0, 1.88, -0.32);
  chairGroup.add(backrest);

  // Small Courtline Referee badge plate on front of chair stand
  const refBadge = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.16, 0.04), refAccentMat);
  refBadge.position.set(0, 1.24, 0.47);
  chairGroup.add(refBadge);

  const chairRef = makeOfficial(true, '#d7aa84');
  chairRef.root.position.set(0, 1.12, -0.02);
  chairGroup.add(chairRef.root);

  // Two Line Judges stationed on opposite diagonal baseline corners
  const farLineJudge = makeOfficial(false, '#c48d68');
  farLineJudge.root.position.set(-HALF_W - 0.85, 0, -HALF_L - 0.18);
  farLineJudge.root.rotation.y = Math.PI * 0.25;
  scene.add(farLineJudge.root);

  const nearLineJudge = makeOfficial(false, '#e5bd9b');
  nearLineJudge.root.position.set(HALF_W + 0.85, 0, HALF_L + 0.18);
  nearLineJudge.root.rotation.y = -Math.PI * 0.78;
  scene.add(nearLineJudge.root);

  disposables.push(
    refShirtTex,
    refStripedMat,
    refNavyMat,
    refPantsMat,
    refCapMat,
    refAccentMat,
    refSkinMat,
    refStandMat,
    refSeatMat,
    clipboardMat,
    paperMat,
    legPoleGeo
  );

  let activeSignal: RefereeSignal = 'idle';
  let signalTimer = 0;

  const triggerRefereeSignal = (signal: RefereeSignal, duration = 2.0) => {
    activeSignal = signal;
    signalTimer = duration;
  };

  const applySignalPose = (rig: RefRig, signal: RefereeSignal, isChair: boolean, t: number, dt: number) => {
    let lx = isChair ? -0.45 : -0.18;
    let lz = 0.12;
    let rx = isChair ? -0.35 : -0.18;
    let rz = -0.12;

    if (signal === 'out') {
      // Iconic straight-up OUT signal!
      rx = -2.95 + Math.sin(t * 10) * 0.08;
      rz = -0.15;
      lx = -0.35;
    } else if (signal === 'in') {
      // Safe / IN palms sweeping outward low!
      rx = -0.9;
      rz = -0.85 - Math.sin(t * 6) * 0.12;
      lx = -0.9;
      lz = 0.85 + Math.sin(t * 6) * 0.12;
    } else if (signal === 'kitchen') {
      // Foot/Kitchen fault — crisp wave across chest + point down toward NVZ!
      rx = -1.25;
      rz = 0.35 + Math.sin(t * 11) * 0.25;
      lx = -0.4;
      lz = 0.15;
    } else if (signal === 'point_player') {
      // Point toward near player side
      lx = -1.55;
      lz = 0.45;
      rx = -0.35;
    } else if (signal === 'point_ai') {
      // Point toward far AI side
      rx = -1.55;
      rz = -0.45;
      lx = -0.35;
    } else if (signal === 'sideout') {
      // Sweep arms horizontally signaling service transfer!
      rx = -1.45;
      rz = -0.7;
      lx = -1.45;
      lz = 0.7;
    } else if (signal === 'net') {
      rx = -2.1;
      rz = -0.1;
    }

    rig.armL.rotation.x = THREE.MathUtils.damp(rig.armL.rotation.x, lx, 8, dt);
    rig.armL.rotation.z = THREE.MathUtils.damp(rig.armL.rotation.z, lz, 8, dt);
    rig.armR.rotation.x = THREE.MathUtils.damp(rig.armR.rotation.x, rx, 8, dt);
    rig.armR.rotation.z = THREE.MathUtils.damp(rig.armR.rotation.z, rz, 8, dt);
  };

  const updateReferees = (timeSec: number, dt: number, ballPos: THREE.Vector3) => {
    if (signalTimer > 0) {
      signalTimer -= dt;
      if (signalTimer <= 0) activeSignal = 'idle';
    }

    // Subtle realistic head-tracking watching the live pickleball across court!
    const chairYaw = THREE.MathUtils.clamp(-ballPos.z * 0.085, -0.58, 0.58);
    chairRef.head.rotation.y = THREE.MathUtils.damp(chairRef.head.rotation.y, chairYaw, 6, dt);
    farLineJudge.head.rotation.y = THREE.MathUtils.damp(
      farLineJudge.head.rotation.y,
      THREE.MathUtils.clamp(ballPos.x * 0.09, -0.45, 0.45),
      5,
      dt
    );
    nearLineJudge.head.rotation.y = THREE.MathUtils.damp(
      nearLineJudge.head.rotation.y,
      THREE.MathUtils.clamp(-ballPos.x * 0.09, -0.45, 0.45),
      5,
      dt
    );

    applySignalPose(chairRef, activeSignal, true, timeSec, dt);
    // Line judges mirror line calls (IN / OUT) right along with the chair referee!
    const lineSig: RefereeSignal =
      activeSignal === 'out' || activeSignal === 'in' || activeSignal === 'kitchen'
        ? activeSignal
        : 'idle';
    applySignalPose(farLineJudge, lineSig, false, timeSec + 0.3, dt);
    applySignalPose(nearLineJudge, lineSig, false, timeSec + 0.6, dt);
  };

  const environmentRoots = scene.children.slice(firstEnvironmentChild);
  const baseMaterials = new Map<THREE.MeshStandardMaterial, { color: THREE.Color; emissive: THREE.Color; emissiveIntensity: number }>();
  for (const root of environmentRoots) {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of list) {
        if (material instanceof THREE.MeshStandardMaterial && !baseMaterials.has(material)) {
          baseMaterials.set(material, { color: material.color.clone(), emissive: material.emissive.clone(), emissiveIntensity: material.emissiveIntensity });
        }
      }
    });
  }

  const themeRoot = new THREE.Group();
  themeRoot.name = 'court-map-theme';
  scene.add(themeRoot);
  const clearTheme = () => {
    for (const child of [...themeRoot.children]) {
      child.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          materials.forEach((material) => {
            const textured = material as THREE.Material & { map?: THREE.Texture | null; emissiveMap?: THREE.Texture | null };
            textured.map?.dispose();
            textured.emissiveMap?.dispose();
            material.dispose();
          });
        }
      });
    }
    themeRoot.clear();
  };

  const applyTheme = (theme: CourtMap) => {
    clearTheme();
    for (const [material, base] of baseMaterials) {
      material.color.copy(base.color);
      material.emissive.copy(base.emissive);
      material.emissiveIntensity = base.emissiveIntensity;
    }

    if (theme === 'vice_city') {
      const nightTint = new THREE.Color('#625080');
      for (const material of baseMaterials.keys()) {
        material.color.multiply(nightTint);
        material.emissive.lerp(new THREE.Color('#17052d'), 0.12);
        material.emissiveIntensity = Math.max(material.emissiveIntensity, 0.14);
      }
      courtMat.color.set('#8950c0');
      courtMat.emissive.set('#2b0e55');
      courtMat.emissiveIntensity = 0.55;
      grassMat.color.set('#46345f');
      grassMat.emissive.set('#12091f');
      grassMat.emissiveIntensity = 0.32;
      slabMat.color.set('#211a35');
      sbMat.color.set('#ff3fb4');

      const neon = (width: number, height: number, depth: number, color: string, x: number, y: number, z: number) => {
        const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.8, roughness: 0.26, metalness: 0.12 });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
        mesh.position.set(x, y, z);
        themeRoot.add(mesh);
      };
      neon(APRON_WIDTH, 0.035, 0.07, '#27f4ff', 0, 0.055, APRON_LENGTH / 2);
      neon(APRON_WIDTH, 0.035, 0.07, '#ff3fb4', 0, 0.055, -APRON_LENGTH / 2);
      neon(0.07, 0.035, APRON_LENGTH, '#27f4ff', APRON_WIDTH / 2, 0.055, 0);
      neon(0.07, 0.035, APRON_LENGTH, '#ff3fb4', -APRON_WIDTH / 2, 0.055, 0);

      const skylineMat = new THREE.MeshStandardMaterial({ color: '#100a28', emissive: '#130923', emissiveIntensity: 0.7, roughness: 0.8 });
      const windowMats = ['#27f4ff', '#ff3fb4', '#ffe65b'].map((color) => new THREE.MeshBasicMaterial({ color }));
      for (let i = -5; i <= 5; i++) {
        const height = 5 + ((i * i + 3) % 5) * 1.5;
        const x = i * 3.25;
        const tower = new THREE.Mesh(new THREE.BoxGeometry(2.5, height, 2.4), skylineMat);
        tower.position.set(x, height / 2, -27);
        themeRoot.add(tower);
        for (let row = 0; row < Math.floor(height / 1.35); row++) {
          const pane = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 0.025), windowMats[(i + row + 33) % windowMats.length]);
          pane.position.set(x - 0.62 + ((row % 3) * 0.62), 0.75 + row * 1.05, -25.77);
          themeRoot.add(pane);
        }
      }
      const signCanvas = document.createElement('canvas');
      signCanvas.width = 1024;
      signCanvas.height = 220;
      const signContext = signCanvas.getContext('2d')!;
      signContext.fillStyle = 'rgba(10, 5, 30, 0.86)';
      signContext.fillRect(0, 0, signCanvas.width, signCanvas.height);
      signContext.textAlign = 'center';
      signContext.textBaseline = 'middle';
      signContext.font = '900 120px Arial';
      signContext.shadowBlur = 30;
      signContext.shadowColor = '#ff3fb4';
      signContext.fillStyle = '#fff2fb';
      signContext.fillText('VICE CITY', 512, 112);
      const signTexture = new THREE.CanvasTexture(signCanvas);
      signTexture.colorSpace = THREE.SRGBColorSpace;
      const signMat = new THREE.MeshBasicMaterial({ map: signTexture, transparent: true, side: THREE.DoubleSide });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.94), signMat);
      sign.position.set(0, 8.5, -20);
      themeRoot.add(sign);
      for (const [x, color] of [[-8, '#27f4ff'], [8, '#ff3fb4']] as const) {
        const glow = new THREE.PointLight(color, 5, 23, 1.7);
        glow.position.set(x, 5, 0);
        themeRoot.add(glow);
      }
    } else if (theme === 'block_party') {
      courtMat.color.set('#a3c979');
      grassMat.color.set('#5a843f');
      slabMat.color.set('#74674b');
      sbMat.color.set('#facc15');
      // Painted concrete around the playable surface gives this court its
      // neighborhood rec-center feel while leaving regulation lines untouched.
      const concrete = document.createElement('canvas');
      concrete.width = 512;
      concrete.height = 512;
      const concreteCtx = concrete.getContext('2d')!;
      concreteCtx.fillStyle = '#77766f';
      concreteCtx.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 5200; i++) {
        const shade = Math.random() > 0.5 ? 255 : 20;
        const alpha = 0.025 + Math.random() * 0.075;
        concreteCtx.fillStyle = `rgba(${shade},${shade},${shade},${alpha})`;
        const size = 1 + Math.random() * 2.5;
        concreteCtx.fillRect(Math.random() * 512, Math.random() * 512, size, size);
      }
      concreteCtx.globalAlpha = 0.72;
      concreteCtx.fillStyle = '#e6bd45';
      concreteCtx.fillRect(0, 12, 512, 9);
      concreteCtx.fillStyle = '#2f9b91';
      concreteCtx.fillRect(0, 28, 512, 5);
      concreteCtx.globalAlpha = 1;
      const concreteTex = new THREE.CanvasTexture(concrete);
      concreteTex.colorSpace = THREE.SRGBColorSpace;
      concreteTex.anisotropy = anisotropy;
      const concreteMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.96, metalness: 0 });
      const paintBorder = 0.08;
      const sideApron = (APRON_WIDTH - COURT_WIDTH) / 2 - paintBorder;
      const endApron = (APRON_LENGTH - COURT_LENGTH) / 2 - paintBorder;
      const apronStrip = (width: number, depth: number, x: number, z: number) => {
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), concreteMat);
        strip.rotation.x = -Math.PI / 2;
        strip.position.set(x, 0.009, z);
        strip.receiveShadow = true;
        themeRoot.add(strip);
      };
      apronStrip(sideApron, APRON_LENGTH, -(COURT_WIDTH / 2 + paintBorder + sideApron / 2), 0);
      apronStrip(sideApron, APRON_LENGTH, COURT_WIDTH / 2 + paintBorder + sideApron / 2, 0);
      apronStrip(COURT_WIDTH, endApron, 0, -(COURT_LENGTH / 2 + paintBorder + endApron / 2));
      apronStrip(COURT_WIDTH, endApron, 0, COURT_LENGTH / 2 + paintBorder + endApron / 2);
      const cube = (x: number, y: number, z: number, size: number, color: string) => {
        const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.92 });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        themeRoot.add(mesh);
      };
      const tree = (x: number, z: number, scale = 1) => {
        for (let y = 0; y < 3; y++) cube(x, 0.5 * scale + y * scale, z, scale, '#80552d');
        for (let y = 2; y < 5; y++) {
          for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
              if (Math.abs(dx) + Math.abs(dz) < 3) cube(x + dx * scale, y * scale + 1.2 * scale, z + dz * scale, scale, (dx + dz + y) % 2 ? '#3fa34d' : '#55b957');
            }
          }
        }
      };
      tree(-11, -14, 1.25);
      tree(11, -14, 1.25);
      tree(-12, 0, 1.1);
      tree(12, 0, 1.1);
      tree(-10, 15, 1.35);
      tree(10, 15, 1.35);
      for (let i = 0; i < 8; i++) {
        const color = ['#4ade80', '#facc15', '#38bdf8', '#fb7185'][i % 4];
        cube(-8 + i * 2.3, 0.3, -15.5, 0.65, color);
      }
    } else {
      courtMat.color.set('#ffffff');
      grassMat.color.set('#ffffff');
      slabMat.color.set('#cbd5e1');
      sbMat.color.set('#fef08a');
    }
  };
  disposables.push({ dispose: clearTheme });

  return {
    disposables,
    shadowTex,
    serviceBoxHighlight,
    updateCrowd,
    updateReferees,
    triggerRefereeSignal,
    applyTheme,
  };
}
