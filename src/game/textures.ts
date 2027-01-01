import * as THREE from 'three';
import type { LiveryStyle } from '../shared/types.ts';

function setupTexture(
  canvas: HTMLCanvasElement,
  maxAniso: number,
  repeatX = 1,
  repeatY = 1,
  isColor = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export interface AsphaltPbrSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export function createAsphaltPbr(maxAniso: number): AsphaltPbrSet {
  const size = 512;
  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const c = colCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const r = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const b = bumpCanvas.getContext('2d')!;

  // Base slate-charcoal asphalt
  c.fillStyle = '#2E3239';
  c.fillRect(0, 0, size, size);

  r.fillStyle = '#C8C8C8'; // matte asphalt (~0.78 roughness)
  r.fillRect(0, 0, size, size);

  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);

  // Micro aggregate mineral grain across albedo, roughness, and bump
  for (let i = 0; i < 24000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const s = Math.random() > 0.85 ? 2 : 1.3;
    const v = 34 + Math.floor(Math.random() * 38);
    c.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    c.fillRect(x, y, s, s);

    const rv = 165 + Math.floor(Math.random() * 70);
    r.fillStyle = `rgb(${rv},${rv},${rv})`;
    r.fillRect(x, y, s, s);

    const bv = 80 + Math.floor(Math.random() * 96);
    b.fillStyle = `rgb(${bv},${bv},${bv})`;
    b.fillRect(x, y, s, s);
  }

  // Subtle asphalt patching & longitudinal wear bands
  for (let i = 0; i < 20; i++) {
    const px = Math.random() * size;
    const pw = 18 + Math.random() * 44;
    c.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.03)';
    c.fillRect(px, 0, pw, size);
  }

  // Subtle darker tyre rubber wear along traffic lanes
  const drawSkidBand = (cx: number, width: number, alpha: number) => {
    const g = c.createLinearGradient(cx - width, 0, cx + width, 0);
    g.addColorStop(0, 'rgba(10,12,16,0)');
    g.addColorStop(0.5, `rgba(10,12,16,${alpha})`);
    g.addColorStop(1, 'rgba(10,12,16,0)');
    c.fillStyle = g;
    c.fillRect(cx - width, 0, width * 2, size);

    const rg = r.createLinearGradient(cx - width, 0, cx + width, 0);
    rg.addColorStop(0, 'rgba(110,110,110,0)');
    rg.addColorStop(0.5, 'rgba(95,95,95,0.75)');
    rg.addColorStop(1, 'rgba(110,110,110,0)');
    r.fillStyle = rg;
    r.fillRect(cx - width, 0, width * 2, size);
  };

  drawSkidBand(145, 22, 0.34);
  drawSkidBand(196, 18, 0.25);
  drawSkidBand(316, 18, 0.25);
  drawSkidBand(367, 22, 0.34);

  // Subtle wavy skid streaks laid down by braking/drifting cars
  c.strokeStyle = 'rgba(12, 13, 16, 0.38)';
  c.lineWidth = 4;
  for (let i = 0; i < 6; i++) {
    const sx = 120 + (i % 3) * 110 + (Math.random() - 0.5) * 40;
    c.beginPath();
    c.moveTo(sx, 0);
    c.bezierCurveTo(sx + 10, 170, sx - 12, 340, sx, 512);
    c.stroke();
  }

  // Hairline tar-sealed cracks
  c.strokeStyle = 'rgba(18, 19, 22, 0.45)';
  c.lineWidth = 1.4;
  b.strokeStyle = '#303030';
  b.lineWidth = 1.6;
  for (let i = 0; i < 8; i++) {
    let cx = Math.random() * size;
    let cy = Math.random() * size;
    c.beginPath();
    b.beginPath();
    c.moveTo(cx, cy);
    b.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += (Math.random() - 0.5) * 34;
      cy += 18 + Math.random() * 28;
      c.lineTo(cx, cy);
      b.lineTo(cx, cy);
    }
    c.stroke();
    b.stroke();
  }

  // Shoulder rumble markings / crisp painted white lines
  c.fillStyle = 'rgba(242, 245, 249, 0.88)';
  c.fillRect(16, 0, 10, size);
  c.fillRect(size - 26, 0, 10, size);

  // Painted lines slightly glossier in roughness
  r.fillStyle = '#9E9E9E';
  r.fillRect(16, 0, 10, size);
  r.fillRect(size - 26, 0, 10, size);

  // Amber subtle double center dashed line
  c.fillStyle = 'rgba(240, 200, 92, 0.62)';
  for (let y = 18; y < size; y += 96) {
    c.fillRect(247, y, 6, 48);
    c.fillRect(259, y, 6, 48);
  }

  // Edge dark shadow seam
  const edgeGrad = c.createLinearGradient(0, 0, size, 0);
  edgeGrad.addColorStop(0, 'rgba(0,0,0,0.28)');
  edgeGrad.addColorStop(0.08, 'rgba(0,0,0,0)');
  edgeGrad.addColorStop(0.92, 'rgba(0,0,0,0)');
  edgeGrad.addColorStop(1, 'rgba(0,0,0,0.28)');
  c.fillStyle = edgeGrad;
  c.fillRect(0, 0, size, size);

  return {
    map: setupTexture(colCanvas, maxAniso, 1, 1, true),
    roughnessMap: setupTexture(roughCanvas, maxAniso, 1, 1, false),
    bumpMap: setupTexture(bumpCanvas, maxAniso, 1, 1, false),
  };
}

// Equirectangular procedural HDR-style sky for realistic PMREM car reflections and backdrop
export function createHdriSkyTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Warm Indian sky zenith -> sunlit cerulean -> dusty golden-apricot horizon -> ochre earth bounce
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#1B4374');
  grad.addColorStop(0.22, '#3B78AC');
  grad.addColorStop(0.41, '#B3B9B2');
  grad.addColorStop(0.485, '#F5CE98');
  grad.addColorStop(0.515, '#E4AD78');
  grad.addColorStop(0.55, '#82644A');
  grad.addColorStop(0.75, '#4F3F32');
  grad.addColorStop(1.0, '#2B231E');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle warm dusty horizon atmospheric haze band
  const haze = ctx.createLinearGradient(0, h * 0.36, 0, h * 0.56);
  haze.addColorStop(0, 'rgba(255,212,160,0)');
  haze.addColorStop(0.5, 'rgba(255,216,158,0.52)');
  haze.addColorStop(1, 'rgba(235,178,124,0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, h * 0.36, w, h * 0.2);

  // Warm sunlit cirrus & monsoon cumulus streaks
  for (let i = 0; i < 52; i++) {
    const cx = Math.random() * w;
    const cy = h * (0.12 + Math.random() * 0.3);
    const rx = 40 + Math.random() * 102;
    const ry = 6 + Math.random() * 19;
    const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
    cg.addColorStop(0, `rgba(255, 236, 206, ${0.16 + Math.random() * 0.18})`);
    cg.addColorStop(1, 'rgba(255, 224, 185, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Warm amber Indian sun disc + Mie scattering halo
  const sunX = w * 0.62;
  const sunY = h * 0.36;
  const halo = ctx.createRadialGradient(sunX, sunY, 5, sunX, sunY, 190);
  halo.addColorStop(0, 'rgba(255, 248, 220, 1)');
  halo.addColorStop(0.08, 'rgba(255, 212, 140, 0.94)');
  halo.addColorStop(0.28, 'rgba(255, 178, 102, 0.38)');
  halo.addColorStop(1, 'rgba(255, 165, 92, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createBuildingWindowTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#253142';
  ctx.fillRect(0, 0, 256, 512);

  // Subtle horizontal concrete spandrels
  const cols = 8;
  const rows = 20;
  const cw = 256 / cols;
  const rh = 512 / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const lit = Math.random();
      if (lit > 0.72) {
        ctx.fillStyle = lit > 0.9 ? '#FBE3B5' : '#9DC2E2';
      } else if (lit > 0.4) {
        ctx.fillStyle = '#384D67';
      } else {
        ctx.fillStyle = '#1D2938';
      }
      ctx.fillRect(col * cw + 4, r * rh + 4, cw - 8, rh - 9);
      // Slight sky reflection highlight across top half of window
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(col * cw + 4, r * rh + 4, cw - 8, 5);
    }
    ctx.fillStyle = '#19222E';
    ctx.fillRect(0, r * rh, 256, 3);
  }

  return setupTexture(c, maxAniso, 1, 2, true);
}

export interface RealPbrMapSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
  dispose: () => void;
}

export function loadPbrTextureSet(
  folder: 'asphalt' | 'grass' | 'concrete' | 'rock',
  maxAniso: number,
  repeatX = 1,
  repeatY = 1,
): RealPbrMapSet {
  const loader = new THREE.TextureLoader();
  const base = `/assets/textures/${folder}`;

  const configTex = (tex: THREE.Texture, isColor: boolean): THREE.Texture => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = maxAniso;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.channel = 0; // ensures aoMap samples primary uv cleanly in Three.js r152+
    return tex;
  };

  const map = configTex(loader.load(`${base}/diff.jpg`), true);
  const normalMap = configTex(loader.load(`${base}/nor.jpg`), false);
  const roughnessMap = configTex(loader.load(`${base}/rough.jpg`), false);
  const aoMap = configTex(loader.load(`${base}/ao.jpg`), false);

  return {
    map,
    normalMap,
    roughnessMap,
    aoMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      aoMap.dispose();
    },
  };
}

// Transparent road lane markings, tar cracks, asphalt patches & tyre rubber overlay laid over asphalt PBR
export function createRoadMarkingsTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Subtle darker & lighter rectangular asphalt repair patches
  const patches = [
    { x: 64, y: 48, w: 92, h: 66, a: 0.26, dark: true },
    { x: 312, y: 210, w: 118, h: 78, a: 0.22, dark: true },
    { x: 185, y: 382, w: 84, h: 58, a: 0.16, dark: false },
    { x: 56, y: 318, w: 72, h: 48, a: 0.24, dark: true },
  ];
  for (const p of patches) {
    ctx.fillStyle = p.dark ? `rgba(14,16,20,${p.a})` : `rgba(145,148,152,${p.a})`;
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.strokeStyle = 'rgba(10,11,14,0.34)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(p.x, p.y, p.w, p.h);
  }

  // Subtle rubberized wheel tracks
  const drawSkidBand = (cx: number, width: number, alpha: number) => {
    const g = ctx.createLinearGradient(cx - width, 0, cx + width, 0);
    g.addColorStop(0, 'rgba(8,10,12,0)');
    g.addColorStop(0.5, `rgba(8,10,12,${alpha})`);
    g.addColorStop(1, 'rgba(8,10,12,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - width, 0, width * 2, size);
  };
  drawSkidBand(144, 28, 0.44);
  drawSkidBand(196, 20, 0.30);
  drawSkidBand(316, 20, 0.30);
  drawSkidBand(368, 28, 0.44);

  // Tar-sealed hairline cracks and branched fractures
  ctx.strokeStyle = 'rgba(10, 11, 14, 0.62)';
  ctx.lineWidth = 1.6;
  const seedCracks = [
    [92, 18], [218, 95], [398, 12], [140, 260], [344, 310], [422, 410], [66, 445],
  ];
  for (const [sx, sy] of seedCracks) {
    let cx = sx;
    let cy = sy;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += Math.sin(sy * 0.1 + s * 1.9) * 22;
      cy += 16 + ((sx + s * 13) % 18);
      ctx.lineTo(cx, cy);
      if (s === 2) {
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + (sx % 2 === 0 ? 18 : -16), cy + 16);
        ctx.moveTo(cx, cy);
      }
    }
    ctx.stroke();
  }

  // Crisp braking-zone dark rubber streaks along the centerline approaches
  ctx.strokeStyle = 'rgba(10, 11, 14, 0.36)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const sx = 128 + i * 86;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.bezierCurveTo(sx + 8, 175, sx - 9, 340, sx, 512);
    ctx.stroke();
  }

  // Subtle gritty dust along outer gutter edges (authentic Indian street edge)
  const dustL = ctx.createLinearGradient(0, 0, 56, 0);
  dustL.addColorStop(0, 'rgba(168, 140, 108, 0.34)');
  dustL.addColorStop(1, 'rgba(168, 140, 108, 0)');
  ctx.fillStyle = dustL;
  ctx.fillRect(0, 0, 56, size);
  const dustR = ctx.createLinearGradient(size, 0, size - 56, 0);
  dustR.addColorStop(0, 'rgba(168, 140, 108, 0.34)');
  dustR.addColorStop(1, 'rgba(168, 140, 108, 0)');
  ctx.fillStyle = dustR;
  ctx.fillRect(size - 56, 0, 56, size);

  // Slightly weathered crisp white shoulder lines
  ctx.fillStyle = 'rgba(244, 245, 242, 0.88)';
  ctx.fillRect(16, 0, 10, size);
  ctx.fillRect(size - 26, 0, 10, size);
  ctx.fillStyle = 'rgba(22, 24, 28, 0.25)';
  for (let y = 24; y < size; y += 74) {
    ctx.fillRect(16, y, 10, 6);
    ctx.fillRect(size - 26, y + 32, 10, 5);
  }

  // Double amber center dashed lines
  ctx.fillStyle = 'rgba(245, 200, 82, 0.84)';
  for (let y = 18; y < size; y += 96) {
    ctx.fillRect(247, y, 6, 48);
    ctx.fillRect(259, y, 6, 48);
  }

  return setupTexture(c, maxAniso, 1, 1, true);
}

// Organic wet puddle decal mask (low-roughness specular sheen overlay on roads)
export function createPuddleDecalTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const lobes = [
    { x: 64, y: 64, r: 42 },
    { x: 48, y: 54, r: 28 },
    { x: 82, y: 70, r: 26 },
    { x: 58, y: 80, r: 22 },
  ];
  for (const l of lobes) {
    const g = ctx.createRadialGradient(l.x, l.y, l.r * 0.25, l.x, l.y, l.r);
    g.addColorStop(0, 'rgba(18, 26, 36, 0.72)');
    g.addColorStop(0.68, 'rgba(22, 32, 44, 0.42)');
    g.addColorStop(1, 'rgba(22, 32, 44, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Building curtain wall PBR set with recessed window normal map, glass metalness, and spandrel roughness
export interface BuildingPbrSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createBuildingPbrSet(maxAniso: number): BuildingPbrSet {
  const w = 256;
  const h = 512;
  const colC = document.createElement('canvas');
  colC.width = w;
  colC.height = h;
  const c = colC.getContext('2d')!;

  const roughC = document.createElement('canvas');
  roughC.width = w;
  roughC.height = h;
  const r = roughC.getContext('2d')!;

  const metalC = document.createElement('canvas');
  metalC.width = w;
  metalC.height = h;
  const m = metalC.getContext('2d')!;

  const normC = document.createElement('canvas');
  normC.width = w;
  normC.height = h;
  const n = normC.getContext('2d')!;

  // Matte concrete/anodized frame
  c.fillStyle = '#253142';
  c.fillRect(0, 0, w, h);
  r.fillStyle = '#D8D8D8';
  r.fillRect(0, 0, w, h);
  m.fillStyle = '#222222';
  m.fillRect(0, 0, w, h);
  n.fillStyle = 'rgb(128,128,255)';
  n.fillRect(0, 0, w, h);

  const cols = 8;
  const rows = 20;
  const cw = w / cols;
  const rh = h / rows;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cw + 4;
      const y = row * rh + 4;
      const pw = cw - 8;
      const ph = rh - 9;

      const lit = Math.random();
      if (lit > 0.72) {
        c.fillStyle = lit > 0.9 ? '#FBE3B5' : '#9DC2E2';
      } else if (lit > 0.4) {
        c.fillStyle = '#384D67';
      } else {
        c.fillStyle = '#1D2938';
      }
      c.fillRect(x, y, pw, ph);
      c.fillStyle = 'rgba(255,255,255,0.09)';
      c.fillRect(x, y, pw, 5);

      // Glossy metallic glass panes
      r.fillStyle = '#262626';
      r.fillRect(x, y, pw, ph);
      m.fillStyle = '#B8B8B8';
      m.fillRect(x, y, pw, ph);

      // Beveled recessed window frame normals
      n.fillStyle = 'rgb(128,90,255)'; // top bevel
      n.fillRect(x, y, pw, 2);
      n.fillStyle = 'rgb(128,166,255)'; // bottom bevel
      n.fillRect(x, y + ph - 2, pw, 2);
      n.fillStyle = 'rgb(90,128,255)'; // left bevel
      n.fillRect(x, y, 2, ph);
      n.fillStyle = 'rgb(166,128,255)'; // right bevel
      n.fillRect(x + pw - 2, y, 2, ph);
    }
    c.fillStyle = '#19222E';
    c.fillRect(0, row * rh, w, 3);
    n.fillStyle = 'rgb(128,110,255)';
    n.fillRect(0, row * rh, w, 3);
  }

  const map = setupTexture(colC, maxAniso, 1, 2, true);
  const normalMap = setupTexture(normC, maxAniso, 1, 2, false);
  const roughnessMap = setupTexture(roughC, maxAniso, 1, 2, false);
  const metalnessMap = setupTexture(metalC, maxAniso, 1, 2, false);

  return {
    map,
    normalMap,
    roughnessMap,
    metalnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
    },
  };
}

export function createTunnelConcreteTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#4A4E54';
  ctx.fillRect(0, 0, 256, 256);

  // Ribbed concrete panel seams
  ctx.strokeStyle = 'rgba(22, 24, 28, 0.55)';
  ctx.lineWidth = 4;
  for (let y = 0; y < 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  for (let x = 0; x < 256; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }

  // Subtle grime & concrete mottling
  for (let i = 0; i < 4000; i++) {
    const v = 54 + Math.random() * 34;
    ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2.5, 2.5);
  }

  // High-visibility safety stripe along bottom walls
  ctx.fillStyle = '#D99B26';
  ctx.fillRect(0, 224, 256, 10);
  ctx.fillStyle = '#1F2329';
  ctx.fillRect(0, 234, 256, 22);

  return setupTexture(c, maxAniso, 1, 1, true);
}

export function createMountainGroundTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#4B6339';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 9000; i++) {
    const rock = Math.random() > 0.72;
    if (rock) {
      const v = 86 + Math.random() * 36;
      ctx.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
    } else {
      const r = 56 + Math.random() * 34;
      const g = 82 + Math.random() * 42;
      const b = 42 + Math.random() * 24;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
    }
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 4, 4);
  }

  return setupTexture(c, maxAniso, 38, 38, true);
}

export function createCurbTexture(primary: string, secondary: string, maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = secondary;
  ctx.fillRect(0, 64, 128, 64);
  return setupTexture(c, maxAniso, 1, 1, true);
}

export function createBoostPadTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(0, 0, 256, 512);

  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(8, 0, 12, 512);
  ctx.fillRect(236, 0, 12, 512);

  for (let i = 0; i < 3; i++) {
    const baseY = 95 + i * 155;
    ctx.strokeStyle = i === 1 ? '#FDE68A' : '#F59E0B';
    ctx.lineWidth = 28;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(46, baseY + 60);
    ctx.lineTo(128, baseY - 22);
    ctx.lineTo(210, baseY + 60);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 128, 12, 64, 128, 96);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createShowroomFloorTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#151A22';
  ctx.fillRect(0, 0, 1024, 1024);

  const rad = ctx.createRadialGradient(512, 512, 80, 512, 512, 500);
  rad.addColorStop(0, '#28313F');
  rad.addColorStop(0.45, '#1B222C');
  rad.addColorStop(1, '#0F1319');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 1024, 1024);

  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 1024; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 1024);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(1024, i);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(239,68,68,0.42)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(512, 512, 240, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(244,246,249,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(512, 512, 268, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createLiveryTexture(
  baseColor: string,
  accentColor: string,
  livery: LiveryStyle,
  carNumber: number,
  maxAniso: number,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 512, 512);

  if (livery === 'center') {
    ctx.fillStyle = accentColor;
    ctx.fillRect(216, 0, 80, 512);
    ctx.fillRect(202, 0, 6, 512);
    ctx.fillRect(304, 0, 6, 512);
  } else if (livery === 'dual') {
    ctx.fillStyle = accentColor;
    ctx.fillRect(192, 0, 48, 512);
    ctx.fillRect(272, 0, 48, 512);
  } else if (livery === 'side') {
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(0, 320);
    ctx.lineTo(180, 120);
    ctx.lineTo(180, 200);
    ctx.lineTo(0, 410);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(512, 320);
    ctx.lineTo(332, 120);
    ctx.lineTo(332, 200);
    ctx.lineTo(512, 410);
    ctx.closePath();
    ctx.fill();
  } else if (livery === 'chevron') {
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(256, 36);
    ctx.lineTo(440, 220);
    ctx.lineTo(440, 290);
    ctx.lineTo(256, 108);
    ctx.lineTo(72, 290);
    ctx.lineTo(72, 220);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(236, 200, 40, 312);
  } else if (livery === 'number') {
    ctx.fillStyle = accentColor;
    ctx.fillRect(0, 0, 512, 60);
    ctx.fillRect(0, 452, 512, 60);
    ctx.fillStyle = '#F4F6F9';
    ctx.beginPath();
    ctx.arc(256, 240, 108, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#111419';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.fillStyle = '#111419';
    ctx.font = 'bold 124px Oxanium, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(carNumber), 256, 248);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createNumberRoundelTexture(carNumber: number, accentColor: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#F4F6F9';
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 14;
  ctx.stroke();
  ctx.fillStyle = '#111419';
  ctx.font = 'bold 122px Oxanium, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(carNumber), 128, 136);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Soft circular radial sprite texture for tiny sunlit dust motes (avoids square point quads)
export function createDustSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const r = size * 0.5;
  const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0.0, 'rgba(255, 240, 210, 0.85)');
  grad.addColorStop(0.28, 'rgba(248, 224, 182, 0.45)');
  grad.addColorStop(0.62, 'rgba(235, 202, 152, 0.12)');
  grad.addColorStop(1.0, 'rgba(235, 202, 152, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Fine metallic micro-flake canvas texture for realistic clearcoat automotive paint
export function createCarPaintFlakeTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgb(128,128,255)';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const nx = 114 + Math.floor(Math.random() * 28);
    const ny = 114 + Math.floor(Math.random() * 28);
    const nz = 232 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${nx},${ny},${nz})`;
    ctx.fillRect(x, y, 2, 2);
  }
  return setupTexture(c, maxAniso, 6, 6, false);
}

// Soft radial billowing sprite texture for cornering tyre smoke
export function createSmokeSpriteTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 4, size * 0.5, size * 0.5, size * 0.48);
  grad.addColorStop(0, 'rgba(248, 242, 236, 0.92)');
  grad.addColorStop(0.42, 'rgba(232, 224, 218, 0.55)');
  grad.addColorStop(0.75, 'rgba(210, 204, 200, 0.16)');
  grad.addColorStop(1, 'rgba(210, 204, 200, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const SPONSOR_DEFS: { name: string; sub: string; bg: string; stripe: string; text: string }[] = [
  { name: 'VELOZA', sub: 'MOTORSPORT LAB', bg: '#121826', stripe: '#EF4444', text: '#F8FAFC' },
  { name: 'KRONOS', sub: 'HIGH-OCTANE FUEL', bg: '#0F2E22', stripe: '#F59E0B', text: '#F8FAFC' },
  { name: 'NORDIC', sub: 'PERFORMANCE TIRES', bg: '#1B2D4B', stripe: '#38BDF8', text: '#FFFFFF' },
  { name: 'SOLARIS', sub: 'AERO DYNAMICS', bg: '#2B1612', stripe: '#FB923C', text: '#FFF7ED' },
  { name: 'TURBINEX', sub: 'SYNTHETIC OIL', bg: '#1D1E26', stripe: '#A3E635', text: '#F8FAFC' },
  { name: 'MERIDIAN', sub: 'TIMING SYSTEMS', bg: '#F1F5F9', stripe: '#DC2626', text: '#0F172A' },
];

export function createSponsorBoardTexture(variantIndex: number, maxAniso: number): THREE.CanvasTexture {
  const def = SPONSOR_DEFS[Math.abs(variantIndex) % SPONSOR_DEFS.length];
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = def.bg;
  ctx.fillRect(0, 0, w, h);

  // Diagonal sporty accent bars
  ctx.fillStyle = def.stripe;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(86, 0);
  ctx.lineTo(44, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w - 42, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, h);
  ctx.lineTo(w - 82, h);
  ctx.closePath();
  ctx.fill();

  // Top & bottom subtle frame edge
  ctx.fillStyle = def.stripe;
  ctx.fillRect(0, 0, w, 6);
  ctx.fillRect(0, h - 6, w, 6);

  // Brand wordmark & subline
  ctx.fillStyle = def.text;
  ctx.font = 'bold 58px Oxanium, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(def.name, w * 0.5, h * 0.44);

  ctx.fillStyle = def.stripe;
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(def.sub, w * 0.5, h * 0.78);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}
