import * as THREE from 'three';
import { sampleBankedRoadY, type TrackDef } from '../shared/tracks.ts';
import type { GraphicsQuality } from '../shared/types.ts';
import { addLocalBoxCollider, type WorldCollider } from './worldColliders.ts';

export interface GatePbrSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface GateCorridor {
  group: THREE.Group;
  colliders: WorldCollider[];
  update: (timeSec: number, nightFactor: number, rainIntensity: number) => void;
  setVolumetricEnabled: (enabled: boolean) => void;
  dispose: () => void;
}

function hash2D(x: number, y: number, seed = 13): number {
  const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return h - Math.floor(h);
}

function valueNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbmTileable(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(u * freq, v * freq, freq, seed + i * 19);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / Math.max(0.0001, norm);
}

function buildNormalMapFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
  maxAniso: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

function finalizeLinearTex(canvas: HTMLCanvasElement, maxAniso: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

function finalizeSrgbTex(canvas: HTMLCanvasElement, maxAniso: number): THREE.CanvasTexture {
  const tex = finalizeLinearTex(canvas, maxAniso);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** PBR texture set: dark weathered cedar/teak wood grain with planks & knots */
export function createWoodGrainPbr(maxAniso: number, size = 256): GatePbrSet {
  const albedo = document.createElement('canvas');
  const rough = document.createElement('canvas');
  const ao = document.createElement('canvas');
  albedo.width = rough.width = ao.width = size;
  albedo.height = rough.height = ao.height = size;
  const aCtx = albedo.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;
  const oCtx = ao.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);
  const height = new Float32Array(size * size);

  const plankCount = 4;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const plankIdx = Math.floor(u * plankCount);
      const plankEdge = Math.min((u * plankCount) % 1, 1 - ((u * plankCount) % 1));
      const seam = plankEdge < 0.035 ? plankEdge / 0.035 : 1;

      const warp = fbmTileable(u, v, 4, 3, 21 + plankIdx * 7) * 0.55;
      const ring = Math.sin((u * 38 + warp * 8.5 + plankIdx * 2.1) * Math.PI * 2) * 0.5 + 0.5;
      const fineFiber = fbmTileable(u * 2, v * 0.5, 16, 2, 77);
      const grain = ring * 0.65 + fineFiber * 0.35;

      // Subtle knot
      const kx = (u * plankCount - plankIdx - 0.5) * 2;
      const ky = ((v + plankIdx * 0.27) % 1 - 0.5) * 4;
      const kDist = Math.hypot(kx, ky);
      const knot = kDist < 0.42 ? Math.pow(1 - kDist / 0.42, 2) * 0.55 : 0;

      const hVal = (0.35 + grain * 0.5 - knot * 0.35) * (0.45 + 0.55 * seam);
      height[y * size + x] = hVal;

      const idx = (y * size + x) * 4;
      const tone = 0.52 + grain * 0.48 - knot * 0.42;
      const seamDark = 0.42 + 0.58 * seam;
      aImg.data[idx] = Math.round(Math.max(0, Math.min(255, 92 * tone * seamDark)));
      aImg.data[idx + 1] = Math.round(Math.max(0, Math.min(255, 58 * tone * seamDark)));
      aImg.data[idx + 2] = Math.round(Math.max(0, Math.min(255, 36 * tone * seamDark)));
      aImg.data[idx + 3] = 255;

      const rv = Math.round(Math.max(90, Math.min(245, 168 + (1 - grain) * 58 + knot * 22)));
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const av = Math.round(Math.max(90, Math.min(255, (205 + grain * 42) * seamDark)));
      oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = av;
      oImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  const map = finalizeSrgbTex(albedo, maxAniso);
  const normalMap = buildNormalMapFromHeight(height, size, 3.8, maxAniso);
  const roughnessMap = finalizeLinearTex(rough, maxAniso);
  const aoMap = finalizeLinearTex(ao, maxAniso);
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

/** PBR texture set: chiseled temple stone blocks with crevices and creeping emerald moss */
export function createMossyStonePbr(maxAniso: number, size = 256): GatePbrSet {
  const albedo = document.createElement('canvas');
  const rough = document.createElement('canvas');
  const ao = document.createElement('canvas');
  albedo.width = rough.width = ao.width = size;
  albedo.height = rough.height = ao.height = size;
  const aCtx = albedo.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;
  const oCtx = ao.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);
  const height = new Float32Array(size * size);

  const rows = 4;
  const cols = 3;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = Math.floor(v * rows);
    const rowFrac = (v * rows) % 1;
    const rowOffset = (row % 2) * 0.5;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const colPos = (u * cols + rowOffset) % cols;
      const colFrac = colPos % 1;

      const edgeY = Math.min(rowFrac, 1 - rowFrac);
      const edgeX = Math.min(colFrac, 1 - colFrac);
      const mortar = Math.min(edgeY < 0.07 ? edgeY / 0.07 : 1, edgeX < 0.06 ? edgeX / 0.06 : 1);

      const nStone = fbmTileable(u, v, 8, 4, 41);
      const nBlock = hash2D(Math.floor(colPos), row, 9);
      const nMoss = fbmTileable(u, v, 6, 4, 107);
      // Moss prefers mortar crevices, bottom edge, and damp patches
      const mossMask = THREE.MathUtils.clamp(
        (1 - mortar) * 0.9 + (1 - v) * 0.48 + (nMoss - 0.52) * 1.65,
        0,
        1,
      );
      const moss = THREE.MathUtils.smoothstep(mossMask, 0.32, 0.72);

      const hVal = mortar * (0.55 + nStone * 0.45) + moss * 0.14;
      height[y * size + x] = hVal;

      const stoneBase = (102 + nBlock * 26) * (0.72 + nStone * 0.45) * (0.48 + 0.52 * mortar);
      const sr = stoneBase * 0.97;
      const sg = stoneBase * 1.0;
      const sb = stoneBase * 1.02;

      const mr = 46 + nMoss * 28;
      const mg = 86 + nMoss * 58;
      const mb = 36 + nMoss * 20;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(sr * (1 - moss) + mr * moss);
      aImg.data[idx + 1] = Math.round(sg * (1 - moss) + mg * moss);
      aImg.data[idx + 2] = Math.round(sb * (1 - moss) + mb * moss);
      aImg.data[idx + 3] = 255;

      const rv = Math.round(188 + (1 - nStone) * 42 + moss * 24);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = Math.min(252, rv);
      rImg.data[idx + 3] = 255;

      const av = Math.round((135 + mortar * 110) * (1 - moss * 0.18));
      oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = Math.max(70, Math.min(255, av));
      oImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  const map = finalizeSrgbTex(albedo, maxAniso);
  const normalMap = buildNormalMapFromHeight(height, size, 5.2, maxAniso);
  const roughnessMap = finalizeLinearTex(rough, maxAniso);
  const aoMap = finalizeLinearTex(ao, maxAniso);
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

/** PBR texture set: glossy vermilion lacquer with realistic chipped/peeling red paint over raw wood */
export function createChippedRedPaintPbr(maxAniso: number, size = 256): GatePbrSet {
  const albedo = document.createElement('canvas');
  const rough = document.createElement('canvas');
  const ao = document.createElement('canvas');
  albedo.width = rough.width = ao.width = size;
  albedo.height = rough.height = ao.height = size;
  const aCtx = albedo.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;
  const oCtx = ao.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const chipNoise = fbmTileable(u, v, 8, 4, 151);
      const streak = fbmTileable(u * 2, v * 0.5, 10, 3, 211);
      const woodGrain = Math.sin((u * 42 + streak * 5) * Math.PI * 2) * 0.5 + 0.5;

      // Paint chips expose bare aged wood along flaking edges and bottom wear
      const wearBias = (1 - Math.abs(v - 0.5) * 2 < 0.25 ? 0.14 : 0) + (v > 0.78 ? (v - 0.78) * 1.15 : 0);
      const chipScore = chipNoise + (streak - 0.5) * 0.32 + wearBias;
      const isChipped = chipScore > 0.74;
      const isPrimerEdge = !isChipped && chipScore > 0.705;

      const hVal = isChipped ? 0.25 + woodGrain * 0.2 : isPrimerEdge ? 0.62 : 0.85 + streak * 0.12;
      height[y * size + x] = hVal;

      const idx = (y * size + x) * 4;
      if (isChipped) {
        // Exposed pale weathered wood beneath chipped red lacquer
        const wt = 0.68 + woodGrain * 0.42;
        aImg.data[idx] = Math.round(138 * wt);
        aImg.data[idx + 1] = Math.round(98 * wt);
        aImg.data[idx + 2] = Math.round(68 * wt);
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = Math.round(212 + (1 - woodGrain) * 32);
        oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = 175;
      } else if (isPrimerEdge) {
        // Dusty pale terracotta peeling rim
        aImg.data[idx] = 186;
        aImg.data[idx + 1] = 112;
        aImg.data[idx + 2] = 88;
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = 192;
        oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = 205;
      } else {
        // Rich vermilion-crimson heritage lacquer with subtle soot gradient
        const soot = 0.84 + 0.22 * (1 - v * 0.5) * (0.85 + streak * 0.3);
        aImg.data[idx] = Math.round(Math.min(255, 198 * soot));
        aImg.data[idx + 1] = Math.round(Math.min(255, 36 * soot));
        aImg.data[idx + 2] = Math.round(Math.min(255, 28 * soot));
        // Glossy painted areas catch reflections and wet highlights
        const rv = Math.round(72 + (1 - streak) * 38);
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
        oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = 246;
      }
      aImg.data[idx + 3] = 255;
      rImg.data[idx + 3] = 255;
      oImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  const map = finalizeSrgbTex(albedo, maxAniso);
  const normalMap = buildNormalMapFromHeight(height, size, 4.6, maxAniso);
  const roughnessMap = finalizeLinearTex(rough, maxAniso);
  const aoMap = finalizeLinearTex(ao, maxAniso);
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

function addUv2(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv');
  if (uv && !geo.getAttribute('uv2')) {
    geo.setAttribute('uv2', uv.clone());
  }
  return geo;
}

/**
 * Procedural instancing: builds ONE ornate heritage gate (mossy stone plinths,
 * chipped red painted columns & lower beam, weathered wood-grain overhanging top lintel,
 * glowing paper/brass lanterns, and volumetric mist shafts) and repeats it endlessly
 * down the road loop via THREE.InstancedMesh.
 */
export function buildGateCorridor(
  track: TrackDef,
  quality: GraphicsQuality,
  maxAniso: number,
): GateCorridor {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const woodPbr = createWoodGrainPbr(maxAniso);
  const stonePbr = createMossyStonePbr(maxAniso);
  const redPaintPbr = createChippedRedPaintPbr(maxAniso);
  disposables.push(woodPbr, stonePbr, redPaintPbr);

  const stoneMat = new THREE.MeshStandardMaterial({
    map: stonePbr.map,
    normalMap: stonePbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: stonePbr.roughnessMap,
    aoMap: stonePbr.aoMap,
    aoMapIntensity: 0.78,
    roughness: 0.94,
    metalness: 0.04,
  });

  const redPaintMat = new THREE.MeshStandardMaterial({
    map: redPaintPbr.map,
    normalMap: redPaintPbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: redPaintPbr.roughnessMap,
    aoMap: redPaintPbr.aoMap,
    aoMapIntensity: 0.68,
    roughness: 0.78,
    metalness: 0.08,
  });

  const woodMat = new THREE.MeshStandardMaterial({
    map: woodPbr.map,
    normalMap: woodPbr.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: woodPbr.roughnessMap,
    aoMap: woodPbr.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.88,
    metalness: 0.05,
  });

  // HDR emissive lanterns (> 1.0 triggers true UnrealBloomPass glow!)
  const lanternGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffd79a,
    emissive: 0xff8b24,
    emissiveIntensity: 2.35,
    roughness: 0.45,
    metalness: 0.0,
    toneMapped: false,
  });

  // Warm glowing street windows on roadside shrine kiosks for rich bloom reflections
  const windowGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b5,
    emissive: 0xff9f38,
    emissiveIntensity: 1.9,
    roughness: 0.28,
    metalness: 0.08,
    toneMapped: false,
  });

  disposables.push(stoneMat, redPaintMat, woodMat, lanternGlowMat, windowGlowMat);

  // Collect repeating gate transforms along the road, skipping the enclosed tunnel & steep ramps
  const samples = track.samples;
  const n = samples.length;
  const pillarHalfSpan = track.roadWidth * 0.5 + 1.95; // sits strictly outside drivable lanes
  const gateSpacingM = quality === 'low' ? 68 : quality === 'medium' ? 46 : 34;

  const placements: { x: number; y: number; z: number; heading: number; slope: number; zone: string }[] = [];
  let accumDist = 18;
  for (let i = 0; i < n; i++) {
    const curr = samples[i];
    const prev = samples[(i - 1 + n) % n];
    const step = Math.hypot(curr.x - prev.x, curr.y - prev.y, curr.z - prev.z);
    accumDist += step;
    if (accumDist < gateSpacingM) continue;
    if (curr.zone === 'tunnel') continue;
    accumDist = 0;
    placements.push({
      x: curr.x,
      y: sampleBankedRoadY(curr, 0),
      z: curr.z,
      heading: Math.atan2(curr.tx, curr.tz),
      slope: curr.slope,
      zone: curr.zone,
    });
  }

  const count = placements.length;
  const colliders: WorldCollider[] = [];
  if (count === 0) {
    return {
      group,
      colliders,
      update: () => {},
      setVolumetricEnabled: () => {},
      dispose: () => disposables.forEach((d) => d.dispose()),
    };
  }

  // Gate part prototypes (built once, repeated forever via InstancedMesh!)
  const plinthGeo = addUv2(new THREE.BoxGeometry(1.48, 1.55, 1.48));
  const pillarGeo = addUv2(new THREE.CylinderGeometry(0.42, 0.54, 8.8, 10));
  const lowerBeamGeo = addUv2(new THREE.BoxGeometry(pillarHalfSpan * 2 + 2.6, 0.62, 0.68));
  const upperLintelGeo = addUv2(new THREE.BoxGeometry(pillarHalfSpan * 2 + 5.2, 0.88, 1.24));
  const roofCapGeo = addUv2(new THREE.BoxGeometry(pillarHalfSpan * 2 + 5.8, 0.34, 1.62));
  const tabletGeo = addUv2(new THREE.BoxGeometry(1.35, 1.62, 0.38));
  const lanternGeo = new THREE.CylinderGeometry(0.32, 0.24, 0.92, 10);
  const windowStripGeo = new THREE.BoxGeometry(0.28, 1.3, 0.82);
  disposables.push(
    plinthGeo,
    pillarGeo,
    lowerBeamGeo,
    upperLintelGeo,
    roofCapGeo,
    tabletGeo,
    lanternGeo,
    windowStripGeo,
  );

  // Pair counts (2 plinths, 2 pillars, 2 hanging lanterns, 2 glowing facade windows per gate)
  const plinthInst = new THREE.InstancedMesh(plinthGeo, stoneMat, count * 2);
  const pillarInst = new THREE.InstancedMesh(pillarGeo, redPaintMat, count * 2);
  const lowerBeamInst = new THREE.InstancedMesh(lowerBeamGeo, redPaintMat, count);
  const upperLintelInst = new THREE.InstancedMesh(upperLintelGeo, woodMat, count);
  const roofCapInst = new THREE.InstancedMesh(roofCapGeo, stoneMat, count);
  const tabletInst = new THREE.InstancedMesh(tabletGeo, woodMat, count);
  const lanternInst = new THREE.InstancedMesh(lanternGeo, lanternGlowMat, count * 2);
  const windowInst = new THREE.InstancedMesh(windowStripGeo, windowGlowMat, count * 2);

  // Cast soft shadows only on major silhouettes for phone smoothness
  pillarInst.castShadow = quality !== 'low';
  upperLintelInst.castShadow = quality !== 'low';
  plinthInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const baseObj = new THREE.Object3D();
  const localMat = new THREE.Matrix4();
  const outMat = new THREE.Matrix4();

  for (let i = 0; i < count; i++) {
    const p = placements[i];
    baseObj.position.set(p.x, p.y - 0.12, p.z);
    baseObj.rotation.order = 'YXZ';
    baseObj.rotation.set(0, p.heading, 0);
    baseObj.updateMatrix();

    // Lower chipped-red tie beam (nuki)
    dummy.position.set(0, 7.65, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lowerBeamInst.setMatrixAt(i, outMat.multiplyMatrices(baseObj.matrix, dummy.matrix));

    // Upper weathered wood-grain lintel (kasagi)
    dummy.position.set(0, 9.65, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    upperLintelInst.setMatrixAt(i, outMat.multiplyMatrices(baseObj.matrix, dummy.matrix));

    // Mossy stone roof ridge cap
    dummy.position.set(0, 10.22, 0);
    dummy.updateMatrix();
    roofCapInst.setMatrixAt(i, outMat.multiplyMatrices(baseObj.matrix, dummy.matrix));

    // Center wood plaque connecting lower beam and upper lintel
    dummy.position.set(0, 8.65, 0);
    dummy.updateMatrix();
    tabletInst.setMatrixAt(i, outMat.multiplyMatrices(baseObj.matrix, dummy.matrix));

    // Left & Right side elements
    for (let side = 0; side < 2; side++) {
      const s = side === 0 ? -1 : 1;
      const idx2 = i * 2 + side;

      // Mossy stone plinth
      dummy.position.set(s * pillarHalfSpan, 0.72, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      plinthInst.setMatrixAt(idx2, localMat.multiplyMatrices(baseObj.matrix, dummy.matrix));

      // Chipped red painted tapered pillar
      dummy.position.set(s * pillarHalfSpan, 5.2, 0);
      dummy.rotation.set(0, 0, -s * 0.032);
      dummy.updateMatrix();
      pillarInst.setMatrixAt(idx2, localMat.multiplyMatrices(baseObj.matrix, dummy.matrix));

      // Hanging emissive glowing lantern beneath tie beam
      dummy.position.set(s * (pillarHalfSpan - 1.55), 6.52, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      lanternInst.setMatrixAt(idx2, localMat.multiplyMatrices(baseObj.matrix, dummy.matrix));

      // Glowing warm lantern-window panel mounted on inner base of plinth
      dummy.position.set(s * (pillarHalfSpan - 0.68), 2.15, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      windowInst.setMatrixAt(idx2, localMat.multiplyMatrices(baseObj.matrix, dummy.matrix));

      // Two separate side-pillar colliders (keeps the road center wide open!)
      addLocalBoxCollider(
        colliders,
        p.x,
        p.z,
        p.heading,
        s * pillarHalfSpan,
        0,
        0.78,
        0.78,
        0,
        p.y - 0.2,
        p.y + 9.4,
        'gate',
      );
    }

    // Elevated overhead tie-beam / lintel collider (drive freely underneath!)
    addLocalBoxCollider(
      colliders,
      p.x,
      p.z,
      p.heading,
      0,
      0,
      pillarHalfSpan + 2.4,
      0.65,
      0,
      p.y + 7.25,
      p.y + 10.35,
      'arch',
    );
  }

  const allInst = [
    plinthInst,
    pillarInst,
    lowerBeamInst,
    upperLintelInst,
    roofCapInst,
    tabletInst,
    lanternInst,
    windowInst,
  ];
  allInst.forEach((im) => {
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
  });

  // Volumetric mist curtains catching warm lantern light inside the gate corridor
  const mistGroup = new THREE.Group();
  const mistUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(0xffb870) },
    uOpacity: { value: 0.09 },
  };
  const mistShaderMat = new THREE.ShaderMaterial({
    uniforms: mistUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vViewPos;
      void main() {
        // Soft arched volumetric veil illuminated brightest near upper lantern line
        vec2 p = vUv * 2.0 - 1.0;
        float horiz = 1.0 - smoothstep(0.18, 0.98, abs(p.x));
        float vert = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
        float drift = 0.65 + 0.35 * sin(vUv.x * 5.2 + uTime * 0.45) * cos(vUv.y * 4.4 - uTime * 0.3);
        float distFade = smoothstep(9.0, 26.0, length(vViewPos));
        float alpha = horiz * vert * drift * distFade * uOpacity;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mistPlaneGeo = new THREE.PlaneGeometry(pillarHalfSpan * 2.2, 8.6);
  const mistCount = Math.min(count, quality === 'ultra' ? 36 : quality === 'high' ? 28 : 16);
  const mistStride = Math.max(1, Math.floor(count / Math.max(1, mistCount)));
  for (let i = 0; i < count; i += mistStride) {
    const p = placements[i];
    const m = new THREE.Mesh(mistPlaneGeo, mistShaderMat);
    m.position.set(p.x, p.y + 4.4, p.z);
    m.rotation.y = p.heading;
    mistGroup.add(m);
  }
  mistGroup.visible = quality !== 'low';
  group.add(mistGroup);
  disposables.push(mistPlaneGeo, mistShaderMat);

  return {
    group,
    colliders,
    update: (timeSec, nightFactor, rainIntensity) => {
      mistUniforms.uTime.value = timeSec;
      // Lanterns & glowing windows intensify gracefully from golden dusk into night/rain
      const glowMul = 0.9 + nightFactor * 1.45 + rainIntensity * 0.35;
      lanternGlowMat.emissiveIntensity = 1.65 * glowMul;
      windowGlowMat.emissiveIntensity = 1.25 * glowMul;
      // Mist catches brighter lantern scatter in dusk, night, and rain
      mistUniforms.uOpacity.value = Math.min(0.18, 0.045 + nightFactor * 0.075 + rainIntensity * 0.065);
    },
    setVolumetricEnabled: (enabled) => {
      mistGroup.visible = enabled;
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
