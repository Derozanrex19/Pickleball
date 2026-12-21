import * as THREE from 'three';
import { HALF_L, HALF_W, NVZ_DIST } from './textures';
import type { PaddleSpec, ShotType } from './types';

export const GRAVITY = 9.81;
export const BALL_RADIUS = 0.046;     // visual + forgiving contact radius (~74mm real + slight readability)
export const REAL_BALL_RADIUS = 0.037; // 74 mm diameter
export const BALL_MASS = 0.026;       // 26 g outdoor ball
export const AIR_RHO = 1.225;
// Perforated polymer ball experiences noticeable quadratic drag!
export const DRAG_COEFF = 0.48;
export const BALL_AREA = Math.PI * REAL_BALL_RADIUS * REAL_BALL_RADIUS;
export const DRAG_K = 0.5 * AIR_RHO * DRAG_COEFF * BALL_AREA / BALL_MASS; // ~0.105 1/m
export const MAGNUS_K = 0.0022;       // spin acceleration factor (rad/s * m/s -> m/s^2)
export const COURT_RESTITUTION = 0.68; // official outdoor bounce ratio
export const NET_POST_X = HALF_W + 0.305; // 1 ft outside sidelines

export interface BallState {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  spin: THREE.Vector3; // rad/s (x = topspin/backspin along Z axis motion, y = sidespin)
  inPlay: boolean;
  lastHitter: 'player' | 'ai' | null;
  bouncesOnPlayerSide: number;
  bouncesOnAiSide: number;
  touchedNetThisFlight: boolean;
  shotType: ShotType;
}

/** Authentic USA Pickleball catenary net height: 36" (0.914m) at posts, 34" (0.864m) at center */
export function netHeightAt(x: number): number {
  const t = Math.min(1, Math.abs(x) / NET_POST_X);
  return 0.8636 + (0.9144 - 0.8636) * (t * t);
}

/** Is (x, z) inside the outer regulation court lines (lines count as IN)? */
export function isInCourtBounds(x: number, z: number, margin = 0.045): boolean {
  return Math.abs(x) <= HALF_W + margin && Math.abs(z) <= HALF_L + margin;
}

/**
 * Check if a serve landing at (x, z) falls legally inside the diagonal service court.
 * Official USA Pickleball rule: NVZ line is OUT on the serve; sidelines/baseline/centerline are IN.
 */
export function isServeInBox(
  x: number,
  z: number,
  receiverIsAi: boolean,
  expectedSide: 'right' | 'left',
  margin = 0.05
): { inBox: boolean; reason?: 'short' | 'wide' | 'long' | 'wrong_box' } {
  const zTarget = receiverIsAi ? -z : z;
  if (zTarget > HALF_L + margin) return { inBox: false, reason: 'long' };
  if (zTarget <= NVZ_DIST + 0.015) return { inBox: false, reason: 'short' };
  if (Math.abs(x) > HALF_W + margin) return { inBox: false, reason: 'wide' };

  // From the server's perspective, right (deuce) serves diagonally to receiver's right:
  // If server is player (z > 0): player right = +x, receiver (AI) right = -x!
  // If server is AI (z < 0): AI right = -x, receiver (player) right = +x!
  const expectNegativeX = receiverIsAi ? expectedSide === 'right' : expectedSide === 'left';
  if (expectNegativeX ? x > 0.08 : x < -0.08) {
    return { inBox: false, reason: 'wrong_box' };
  }
  return { inBox: true };
}

/** Is a player's foot standing inside the Non-Volley Zone (Kitchen) or touching its line? */
export function isInKitchen(x: number, z: number, isPlayer: boolean): boolean {
  const footMargin = 0.14; // approximate shoe half-length
  if (Math.abs(x) > HALF_W + 0.25) return false;
  if (isPlayer) {
    return z >= 0 && z - footMargin <= NVZ_DIST + 0.025;
  }
  return z <= 0 && Math.abs(z) - footMargin <= NVZ_DIST + 0.025;
}

const _dragVec = new THREE.Vector3();
const _magnusVec = new THREE.Vector3();

export interface StepEvents {
  bounced: boolean;
  bounceSpeed: number;
  bounceSide: 'player' | 'ai' | null;
  bouncePosX: number;
  bouncePosZ: number;
  hitNet: boolean;
  netCordClip: boolean;
  floorDead: boolean;
}

/** Step ball physics with fixed small dt (call with dt <= 1/180s substeps for rock-solid accuracy) */
export function stepBallPhysics(ball: BallState, dt: number): StepEvents {
  const ev: StepEvents = {
    bounced: false,
    bounceSpeed: 0,
    bounceSide: null,
    bouncePosX: 0,
    bouncePosZ: 0,
    hitNet: false,
    netCordClip: false,
    floorDead: false,
  };

  if (!ball.inPlay) return ev;

  const prevZ = ball.pos.z;
  const speed = ball.vel.length();

  // Quadratic aerodynamic drag
  _dragVec.copy(ball.vel).multiplyScalar(-DRAG_K * speed);

  // Magnus spin acceleration: ω × v
  _magnusVec.crossVectors(ball.spin, ball.vel).multiplyScalar(MAGNUS_K);

  // Integrate velocity
  ball.vel.x += (_dragVec.x + _magnusVec.x) * dt;
  ball.vel.y += (_dragVec.y + _magnusVec.y - GRAVITY) * dt;
  ball.vel.z += (_dragVec.z + _magnusVec.z) * dt;

  // Gentle spin decay in air
  const spinDamp = Math.exp(-0.35 * dt);
  ball.spin.multiplyScalar(spinDamp);

  // Integrate position
  ball.pos.addScaledVector(ball.vel, dt);

  // Net crossing collision check (z = 0)
  if ((prevZ > 0 && ball.pos.z <= 0) || (prevZ < 0 && ball.pos.z >= 0)) {
    const tCross = Math.abs(prevZ) / Math.max(1e-5, Math.abs(prevZ - ball.pos.z));
    const crossX = THREE.MathUtils.lerp(ball.pos.x - ball.vel.x * dt, ball.pos.x, tCross);
    const crossY = THREE.MathUtils.lerp(ball.pos.y - ball.vel.y * dt, ball.pos.y, tCross);

    if (Math.abs(crossX) <= NET_POST_X + 0.08) {
      const hNet = netHeightAt(crossX);
      if (crossY - BALL_RADIUS * 0.55 < hNet) {
        if (crossY >= hNet - 0.075 && ball.vel.length() > 2.2) {
          // Net cord clip! Trickles over unpredictably or drops short
          ev.netCordClip = true;
          ev.hitNet = true;
          ball.touchedNetThisFlight = true;
          ball.vel.multiplyScalar(0.55);
          ball.vel.y = Math.max(ball.vel.y, 1.9);
          ball.spin.x *= 0.4;
          ball.pos.y = hNet + BALL_RADIUS * 0.7;
        } else {
          // Solid net fault: rebound back toward hitter
          ev.hitNet = true;
          ball.touchedNetThisFlight = true;
          ball.vel.z = -ball.vel.z * 0.22;
          ball.vel.x *= 0.4;
          ball.vel.y = Math.max(-0.5, ball.vel.y * 0.25);
          ball.pos.z = prevZ > 0 ? 0.06 : -0.06;
        }
      }
    }
  }

  // Acrylic court surface bounce
  if (ball.pos.y <= BALL_RADIUS && ball.vel.y < 0) {
    ball.pos.y = BALL_RADIUS;
    const impactVy = Math.abs(ball.vel.y);
    ev.bounced = true;
    ev.bounceSpeed = Math.hypot(ball.vel.x, impactVy, ball.vel.z);
    ev.bouncePosX = ball.pos.x;
    ev.bouncePosZ = ball.pos.z;
    ev.bounceSide = ball.pos.z >= 0 ? 'player' : 'ai';

    if (impactVy > 0.48) {
      // Spin-court interaction: topspin kicks forward along Z, backspin checks/slows!
      const isHeadingNegZ = ball.vel.z < 0;
      const topspinMag = isHeadingNegZ ? -ball.spin.x : ball.spin.x;
      const frictionKick = THREE.MathUtils.clamp(topspinMag * 0.022, -1.6, 1.8);

      ball.vel.y = impactVy * COURT_RESTITUTION;
      ball.vel.z *= 0.84;
      ball.vel.z += isHeadingNegZ ? -frictionKick : frictionKick;
      ball.vel.x *= 0.86;
      ball.spin.multiplyScalar(0.55);

      if (ev.bounceSide === 'player') {
        ball.bouncesOnPlayerSide++;
      } else {
        ball.bouncesOnAiSide++;
      }
    } else {
      ball.vel.y = 0;
      ball.vel.x *= 0.9;
      ball.vel.z *= 0.9;
      ev.floorDead = true;
    }
  }

  return ev;
}

const _simP = new THREE.Vector3();
const _simV = new THREE.Vector3();
const _simW = new THREE.Vector3();

/** Simulate a trial trajectory using the exact same drag, Magnus, and gravity equations as stepBallPhysics */
function simulateTrial(
  start: THREE.Vector3,
  initVel: THREE.Vector3,
  initSpin: THREE.Vector3
): { landX: number; landZ: number; landTime: number; netY: number } {
  _simP.copy(start);
  _simV.copy(initVel);
  _simW.copy(initSpin);

  const dt = 1 / 60;
  let prevZ = _simP.z;
  let netY = 99;
  let t = 0;

  for (let i = 0; i < 240; i++) {
    prevZ = _simP.z;
    const sp = _simV.length();
    _dragVec.copy(_simV).multiplyScalar(-DRAG_K * sp);
    _magnusVec.crossVectors(_simW, _simV).multiplyScalar(MAGNUS_K);

    _simV.x += (_dragVec.x + _magnusVec.x) * dt;
    _simV.y += (_dragVec.y + _magnusVec.y - GRAVITY) * dt;
    _simV.z += (_dragVec.z + _magnusVec.z) * dt;

    _simW.multiplyScalar(Math.exp(-0.35 * dt));
    _simP.addScaledVector(_simV, dt);
    t += dt;

    if ((prevZ > 0 && _simP.z <= 0) || (prevZ < 0 && _simP.z >= 0)) {
      const frac = Math.abs(prevZ) / Math.max(1e-5, Math.abs(prevZ - _simP.z));
      netY = _simP.y - _simV.y * dt * (1 - frac);
    }

    if (_simP.y <= BALL_RADIUS && _simV.y < 0) {
      return { landX: _simP.x, landZ: _simP.z, landTime: t, netY };
    }
  }
  return { landX: _simP.x, landZ: _simP.z, landTime: t, netY };
}

/**
 * Exact iterative ballistic solver that compensates for REAL aerodynamic drag,
 * Magnus topspin/backspin lift/drop, and gravity so shots land precisely on `target`!
 */
export function solveBallisticShot(
  start: THREE.Vector3,
  target: THREE.Vector3,
  flightTime: number,
  topspinRadS: number,
  sidespinRadS: number,
  isHeadingNegZ: boolean,
  minNetClearance = 0.22
): { vel: THREE.Vector3; spin: THREE.Vector3 } {
  const spinX = isHeadingNegZ ? -topspinRadS : topspinRadS;
  const spin = new THREE.Vector3(spinX, sidespinRadS, 0);

  let T = Math.max(0.28, flightTime);
  const dx = target.x - start.x;
  const dy = BALL_RADIUS - start.y;
  const dz = target.z - start.z;
  const dist = Math.hypot(dx, dz);

  // If the first flightTime can't clear the net cleanly, gently raise flightTime until arc clears net
  const vel = new THREE.Vector3();
  for (let arcAttempt = 0; arcAttempt < 5; arcAttempt++) {
    const magnusAccY = -MAGNUS_K * spinX * (dz / T);
    const dragFactor = 1 + DRAG_K * dist * 0.28;
    vel.set(
      (dx / T) * dragFactor,
      (dy + 0.5 * (GRAVITY - magnusAccY) * T * T) / T,
      (dz / T) * dragFactor
    );

    // 5 fast simulation-guided corrections so landing matches target (within ~3-5cm!)
    for (let iter = 0; iter < 5; iter++) {
      const sim = simulateTrial(start, vel, spin);
      const errX = target.x - sim.landX;
      const errZ = target.z - sim.landZ;
      const timeScale = Math.max(0.35, sim.landTime);

      vel.x += (errX / timeScale) * 0.85;
      vel.z += (errZ / timeScale) * 0.85;

      // Also adjust vertical velocity slightly if total flight time drifted far off
      const errT = T - sim.landTime;
      if (Math.abs(errT) > 0.04) {
        vel.y += errT * 2.2;
      }

      if (Math.hypot(errX, errZ) < 0.06) break;
    }

    const finalSim = simulateTrial(start, vel, spin);
    const netX = THREE.MathUtils.lerp(
      start.x,
      target.x,
      Math.abs(start.z) / Math.max(0.05, Math.abs(start.z - target.z))
    );
    const requiredNetY = netHeightAt(netX) + minNetClearance;
    if (finalSim.netY >= requiredNetY || arcAttempt === 4) {
      break;
    }
    // Increase flight time slightly to create higher, safer net clearance while still landing ON target!
    T += 0.11;
  }

  return { vel, spin };
}

/** Build a physically-grounded shot tuned by shot type and equipped paddle stats */
export function computePaddleShot(
  ballPos: THREE.Vector3,
  targetPos: THREE.Vector3,
  shotType: ShotType,
  paddle: PaddleSpec,
  isHeadingNegZ: boolean,
  chargeRatio: number,
  timingQuality: number, // 0..1 (1 = dead-center sweet spot)
  playerSideBias = 0
): { vel: THREE.Vector3; spin: THREE.Vector3; speedMph: number } {
  const powerNorm = paddle.stats.power / 100;
  const spinNorm = paddle.stats.spin / 100;
  const controlNorm = paddle.stats.control / 100;
  const sweetNorm = paddle.stats.sweetSpot / 100;

  // Realistic sweet-spot dispersion (kept tight on clean hits so balls reliably stay in play!)
  const errorAmp = (1 - timingQuality) * (0.82 - sweetNorm * 0.38) * (0.95 - controlNorm * 0.38);
  const adjustedTarget = targetPos.clone();
  adjustedTarget.x += (Math.random() - 0.5) * errorAmp * 0.72 + playerSideBias * 0.08;
  adjustedTarget.z += (Math.random() - 0.5) * errorAmp * 0.78;

  const dist = Math.hypot(adjustedTarget.x - ballPos.x, adjustedTarget.z - ballPos.z);

  let flightTime = 0.72;
  let topspin = 18;
  let sidespin = 0;
  let minNetClear = 0.24;

  switch (shotType) {
    case 'serve': {
      // Legal underhand arc clearing the 34" net comfortably and dropping cleanly in service box
      const speedScale = 0.92 + powerNorm * 0.18 + chargeRatio * 0.12;
      flightTime = THREE.MathUtils.clamp(dist / (13.4 * speedScale), 0.74, 1.18);
      topspin = 18 + spinNorm * 18;
      minNetClear = 0.32;
      break;
    }
    case 'drive': {
      const speedScale = 0.9 + powerNorm * 0.24 + chargeRatio * 0.18;
      flightTime = THREE.MathUtils.clamp(dist / (16.4 * speedScale), 0.46, 0.9);
      topspin = 28 + spinNorm * 32;
      minNetClear = 0.22;
      break;
    }
    case 'smash': {
      const speedScale = 0.96 + powerNorm * 0.32;
      flightTime = THREE.MathUtils.clamp(dist / (20.8 * speedScale), 0.28, 0.56);
      topspin = 18 + spinNorm * 16;
      minNetClear = 0.16;
      break;
    }
    case 'dink': {
      // Soft high-margin arc landing quietly in the opponent's NVZ kitchen
      flightTime = THREE.MathUtils.clamp(0.62 + dist * 0.085 - controlNorm * 0.03, 0.62, 1.14);
      topspin = 8 + spinNorm * 10;
      minNetClear = 0.24;
      break;
    }
    case 'slice': {
      // Low skidding backspin cut shot
      const speedScale = 0.92 + powerNorm * 0.16;
      flightTime = THREE.MathUtils.clamp(dist / (13.8 * speedScale), 0.58, 1.0);
      topspin = -(18 + spinNorm * 22); // crisp backspin compensated accurately by solver!
      sidespin = (Math.random() > 0.5 ? 1 : -1) * (6 + spinNorm * 9);
      minNetClear = 0.24;
      break;
    }
    case 'lob': {
      // High defensive lob arc over an opponent crowding the kitchen line
      flightTime = THREE.MathUtils.clamp(1.42 + dist * 0.042, 1.42, 1.98);
      topspin = 14 + spinNorm * 14;
      minNetClear = 1.65;
      break;
    }
  }

  const { vel, spin } = solveBallisticShot(
    ballPos,
    adjustedTarget,
    flightTime,
    topspin,
    sidespin,
    isHeadingNegZ,
    minNetClear
  );

  const speedMph = Math.round(vel.length() * 2.23694);
  return { vel, spin, speedMph };
}

/** Predict where the ball will next hit the ground (y = BALL_RADIUS) for ground shadow & aim preview */
export function predictLandingPoint(ball: BallState): THREE.Vector3 | null {
  if (!ball.inPlay) return null;
  const p = ball.pos.clone();
  const v = ball.vel.clone();
  const w = ball.spin.clone();
  const dt = 1 / 60;
  for (let i = 0; i < 180; i++) {
    const sp = v.length();
    _dragVec.copy(v).multiplyScalar(-DRAG_K * sp);
    _magnusVec.crossVectors(w, v).multiplyScalar(MAGNUS_K);
    v.x += (_dragVec.x + _magnusVec.x) * dt;
    v.y += (_dragVec.y + _magnusVec.y - GRAVITY) * dt;
    v.z += (_dragVec.z + _magnusVec.z) * dt;
    w.multiplyScalar(Math.exp(-0.35 * dt));
    p.addScaledVector(v, dt);
    if (p.y <= BALL_RADIUS && v.y < 0) {
      p.y = 0.015;
      return p;
    }
    if (Math.abs(p.z) > 15 || Math.abs(p.x) > 10) return null;
  }
  return null;
}
