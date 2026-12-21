import * as THREE from 'three';
import type { PaddleSpec } from './types';

function configureColorTex(tex: THREE.CanvasTexture, anisotropy: number) {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-resolution procedural acrylic court surface matching official USA Pickleball dimensions:
 * Plane covers total apron area (14m x 22m) so playing lines (6.10m x 13.41m) sit crisp inside.
 */
export const APRON_WIDTH = 14.0;
export const APRON_LENGTH = 23.0;
export const COURT_WIDTH = 6.096;   // 20 ft
export const COURT_LENGTH = 13.411; // 44 ft
export const HALF_W = COURT_WIDTH / 2;   // 3.048
export const HALF_L = COURT_LENGTH / 2;  // 6.7055
export const NVZ_DIST = 2.1336;     // 7 ft from net
export const LINE_W = 0.0508;       // 2 inches

export function createCourtTexture(anisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const W = 1024;
  const H = 1680;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = 512;
  rCanvas.height = 840;
  const rCtx = rCanvas.getContext('2d')!;

  // Outer apron (tournament emerald-slate green)
  ctx.fillStyle = '#255c4a';
  ctx.fillRect(0, 0, W, H);

  rCtx.fillStyle = '#c8c8c8'; // matte silica acrylic apron
  rCtx.fillRect(0, 0, rCanvas.width, rCanvas.height);

  // Helper converting world (x, z) meters to canvas (px, py)
  const wx = (x: number) => ((x + APRON_WIDTH / 2) / APRON_WIDTH) * W;
  const wz = (z: number) => ((z + APRON_LENGTH / 2) / APRON_LENGTH) * H;
  const mw = (m: number) => (m / APRON_WIDTH) * W;
  const ml = (m: number) => (m / APRON_LENGTH) * H;

  // Inner playing court (tournament Pro Blue)
  ctx.fillStyle = '#1b558a';
  ctx.fillRect(wx(-HALF_W), wz(-HALF_L), mw(COURT_WIDTH), ml(COURT_LENGTH));

  // Kitchen (Non-Volley Zone) — deeper slate-cyan/teal contrast like PPA Championship Court
  ctx.fillStyle = '#12406b';
  ctx.fillRect(wx(-HALF_W), wz(-NVZ_DIST), mw(COURT_WIDTH), ml(NVZ_DIST * 2));

  // Fine subtle acrylic silica grain across entire surface
  for (let i = 0; i < 42000; i++) {
    const gx = Math.random() * W;
    const gy = Math.random() * H;
    const bright = Math.random() > 0.5;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(gx, gy, 1.5, 1.5);
  }
  // Fine roller marks and translucent resin variation make the acrylic read
  // as a finished sports surface without muddying the painted lines.
  ctx.save();
  ctx.beginPath();
  ctx.rect(wx(-HALF_W), wz(-HALF_L), mw(COURT_WIDTH), ml(COURT_LENGTH));
  ctx.clip();
  for (let i = 0; i < 1700; i++) {
    const y = wz(-HALF_L) + Math.random() * ml(COURT_LENGTH);
    const x = wx(-HALF_W) + Math.random() * mw(COURT_WIDTH);
    const length = 18 + Math.random() * 125;
    ctx.strokeStyle = Math.random() > 0.5 ? 'rgba(205,235,255,0.045)' : 'rgba(5,28,55,0.035)';
    ctx.lineWidth = 0.55 + Math.random() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(Math.min(wx(HALF_W), x + length), y + (Math.random() - 0.5) * 1.2);
    ctx.stroke();
  }
  for (let i = 0; i < 380; i++) {
    const x = wx(-HALF_W) + Math.random() * mw(COURT_WIDTH);
    const y = wz(-HALF_L) + Math.random() * ml(COURT_LENGTH);
    const radius = 5 + Math.random() * 22;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, Math.random() > 0.5 ? 'rgba(218,240,255,0.035)' : 'rgba(4,32,62,0.028)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  ctx.restore();
  for (let i = 0; i < 16000; i++) {
    const gx = Math.random() * rCanvas.width;
    const gy = Math.random() * rCanvas.height;
    const v = 165 + Math.floor(Math.random() * 55);
    rCtx.fillStyle = `rgb(${v},${v},${v})`;
    rCtx.fillRect(gx, gy, 2, 2);
  }

  // Slight worn footwork patina near baselines & kitchen line for lived-in realism
  const drawPatina = (zCenter: number, wSpread: number, lSpread: number, alpha: number) => {
    const grad = ctx.createRadialGradient(
      wx(0), wz(zCenter), mw(0.2),
      wx(0), wz(zCenter), mw(wSpread)
    );
    grad.addColorStop(0, `rgba(210, 228, 244, ${alpha})`);
    grad.addColorStop(1, 'rgba(210, 228, 244, 0)');
    ctx.save();
    ctx.scale(1, lSpread / wSpread);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H * (wSpread / lSpread));
    ctx.restore();
  };
  drawPatina(HALF_L - 0.3, 2.2, 2.2, 0.04);
  drawPatina(-HALF_L + 0.3, 2.2, 2.2, 0.04);

  // Crisp regulation 2-inch off-white acrylic lines
  ctx.fillStyle = '#f4f6f8';
  const lineH = Math.max(3, ml(LINE_W));
  const lineV = Math.max(3, mw(LINE_W));

  // Baselines (top and bottom)
  ctx.fillRect(wx(-HALF_W), wz(-HALF_L) - lineH * 0.5, mw(COURT_WIDTH), lineH);
  ctx.fillRect(wx(-HALF_W), wz(HALF_L) - lineH * 0.5, mw(COURT_WIDTH), lineH);

  // Sidelines
  ctx.fillRect(wx(-HALF_W) - lineV * 0.5, wz(-HALF_L), lineV, ml(COURT_LENGTH));
  ctx.fillRect(wx(HALF_W) - lineV * 0.5, wz(-HALF_L), lineV, ml(COURT_LENGTH));

  // NVZ (Kitchen) lines — 7 ft each side of net
  ctx.fillRect(wx(-HALF_W), wz(-NVZ_DIST) - lineH * 0.5, mw(COURT_WIDTH), lineH);
  ctx.fillRect(wx(-HALF_W), wz(NVZ_DIST) - lineH * 0.5, mw(COURT_WIDTH), lineH);

  // Centerlines (divide each service court left/right, from baseline to NVZ line)
  ctx.fillRect(wx(0) - lineV * 0.5, wz(-HALF_L), lineV, ml(HALF_L - NVZ_DIST));
  ctx.fillRect(wx(0) - lineV * 0.5, wz(NVZ_DIST), lineV, ml(HALF_L - NVZ_DIST));

  // Faint net shadow projection line directly under net (x across court, z=0)
  ctx.fillStyle = 'rgba(0, 12, 26, 0.16)';
  ctx.fillRect(wx(-HALF_W - 0.35), wz(0) - 2, mw(COURT_WIDTH + 0.7), 4);

  // Subtle painted baseline court branding ("COURTLINE OPEN") on apron ends
  ctx.save();
  ctx.fillStyle = 'rgba(244, 246, 248, 0.55)';
  ctx.font = '700 42px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('COURTLINE CHAMPIONSHIP COURT', wx(0), wz(HALF_L + 1.55));
  ctx.translate(wx(0), wz(-HALF_L - 1.55));
  ctx.rotate(Math.PI);
  ctx.fillText('COURTLINE CHAMPIONSHIP COURT', 0, 0);
  ctx.restore();

  const map = configureColorTex(new THREE.CanvasTexture(canvas), anisotropy);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = anisotropy;
  roughnessMap.needsUpdate = true;
  return { map, roughnessMap };
}

/** Realistic perforated optic-yellow outdoor pickleball texture + bump map */
export function createBallTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = W;
  b.height = H;
  const bCtx = b.getContext('2d')!;

  ctx.fillStyle = '#d9f22b';
  ctx.fillRect(0, 0, W, H);
  bCtx.fillStyle = '#d8d8d8';
  bCtx.fillRect(0, 0, W, H);

  // Subtle seam around equator
  ctx.fillStyle = 'rgba(180, 200, 12, 0.35)';
  ctx.fillRect(0, H / 2 - 2, W, 4);

  // 40-hole outdoor pickleball perforation pattern mapped across latitude bands
  const bands = [
    { v: 0.14, n: 4, r: 9 },
    { v: 0.28, n: 8, r: 9.5 },
    { v: 0.43, n: 10, r: 9.5 },
    { v: 0.57, n: 10, r: 9.5 },
    { v: 0.72, n: 8, r: 9.5 },
    { v: 0.86, n: 4, r: 9 },
  ];
  for (const band of bands) {
    const py = band.v * H;
    const offset = band.v > 0.5 ? 0.5 : 0;
    for (let i = 0; i < band.n; i++) {
      const px = ((i + offset) / band.n) * W;
      const latScale = Math.max(0.55, Math.sin(band.v * Math.PI));
      const rx = band.r / latScale;
      const ry = band.r;

      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#4c590c';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#9db519';
      ctx.stroke();

      bCtx.beginPath();
      bCtx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      bCtx.fillStyle = '#181818';
      bCtx.fill();
    }
  }

  const map = configureColorTex(new THREE.CanvasTexture(c), anisotropy);
  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.needsUpdate = true;
  return { map, bumpMap };
}

/** Realistic dark braided pickleball net mesh texture with alpha cutouts */
export function createNetTexture(anisotropy: number): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);

  ctx.strokeStyle = 'rgba(14, 19, 24, 0.96)';
  ctx.lineWidth = 4.2;
  const step = 32;
  for (let i = 0; i <= S; i += step) {
    ctx.strokeStyle = 'rgba(86, 99, 108, 0.38)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(i + 2, 0);
    ctx.lineTo(i + 2, S);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i + 2);
    ctx.lineTo(S, i + 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(14, 19, 24, 0.96)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, S);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(S, i);
    ctx.stroke();
    ctx.fillStyle = 'rgba(105, 118, 126, 0.36)';
    ctx.fillRect(i - 2, i - 2, 4, 4);
  }
  const tex = configureColorTex(new THREE.CanvasTexture(c), anisotropy);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(11, 1.6);
  return tex;
}

/** Authentic textured carbon/Kevlar/fiberglass paddle face with real brand markings */
export function createPaddleFaceTexture(spec: PaddleSpec, anisotropy: number): THREE.CanvasTexture {
  const W = 256;
  const H = 384;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, spec.visuals.faceColor);
  grad.addColorStop(1, spec.visuals.faceSecondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Surface weave texture
  if (spec.visuals.weaveStyle === 'carbon' || spec.visuals.weaveStyle === 'kevlar') {
    const step = 8;
    for (let y = 0; y < H; y += step) {
      for (let x = 0; x < W; x += step) {
        const odd = ((x + y) / step) % 2 === 0;
        ctx.fillStyle = odd
          ? spec.visuals.weaveStyle === 'kevlar'
            ? 'rgba(255, 160, 140, 0.09)'
            : 'rgba(255, 255, 255, 0.045)'
          : 'rgba(0, 0, 0, 0.14)';
        ctx.fillRect(x, y, step, step);
      }
    }
  } else if (spec.visuals.weaveStyle === 'fiberglass') {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.06)';
    ctx.lineWidth = 2;
    for (let i = -H; i < W + H; i += 14) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + H * 0.5, H);
      ctx.stroke();
    }
  }

  // Diagonal dynamic accent stripe
  ctx.save();
  ctx.fillStyle = spec.visuals.accentColor;
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  ctx.moveTo(W * 0.12, H * 0.72);
  ctx.lineTo(W * 0.88, H * 0.54);
  ctx.lineTo(W * 0.88, H * 0.61);
  ctx.lineTo(W * 0.12, H * 0.79);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Subtle top border accent
  ctx.fillStyle = spec.visuals.accentColor;
  ctx.fillRect(28, 28, W - 56, 6);

  // Brand name & model typography
  const isLightFace = spec.visuals.faceColor.toLowerCase().startsWith('#f');
  ctx.fillStyle = isLightFace ? '#0f172a' : '#f8fafc';
  ctx.textAlign = 'center';
  ctx.font = '800 38px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillText(spec.brand.toUpperCase(), W / 2, H * 0.36);

  ctx.fillStyle = isLightFace ? '#334155' : 'rgba(248,250,252,0.78)';
  ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
  const shortModel = spec.model.length > 18 ? spec.model.slice(0, 18) : spec.model;
  ctx.fillText(shortModel, W / 2, H * 0.45);

  ctx.fillStyle = spec.visuals.accentColor;
  ctx.font = '700 16px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillText(`${spec.thicknessMm}MM PRO SERIES`, W / 2, H * 0.86);

  return configureColorTex(new THREE.CanvasTexture(c), anisotropy);
}

/** Court perimeter sponsorship / tournament boards */
export function createSponsorBoardTexture(
  label: string,
  bgColor: string,
  accent: string,
  anisotropy: number
): THREE.CanvasTexture {
  const W = 512;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = accent;
  ctx.fillRect(0, H - 10, W, 10);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 46px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, W / 2, H / 2 - 4);
  return configureColorTex(new THREE.CanvasTexture(c), anisotropy);
}

/** Soft radial contact shadow decal texture */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(6, 14, 24, 0.58)');
  grad.addColorStop(0.55, 'rgba(6, 14, 24, 0.24)');
  grad.addColorStop(1, 'rgba(6, 14, 24, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Soft stadium grass texture outside the acrylic court apron */
export function createGrassTexture(anisotropy: number): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#3d6338';
  ctx.fillRect(0, 0, S, S);

  // Subtle mowed turf stripes
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.fillRect(0, 0, S / 2, S);

  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(92, 134, 70, 0.25)' : 'rgba(30, 52, 26, 0.25)';
    ctx.fillRect(Math.random() * S, Math.random() * S, 2, 4);
  }
  const tex = configureColorTex(new THREE.CanvasTexture(c), anisotropy);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  return tex;
}

/** Windscreen fence mesh texture */
export function createWindscreenTexture(anisotropy: number): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#183a32';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 0; y < S; y += 6) ctx.fillRect(0, y, S, 2);
  for (let x = 0; x < S; x += 6) ctx.fillRect(x, 0, 2, S);
  const tex = configureColorTex(new THREE.CanvasTexture(c), anisotropy);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 2);
  return tex;
}
