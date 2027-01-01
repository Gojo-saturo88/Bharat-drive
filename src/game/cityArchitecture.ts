import * as THREE from 'three';
import type { TrackDef } from '../shared/tracks.ts';
import type { GraphicsQuality } from '../shared/types.ts';
import {
  createChamferedTowerGeo,
  createDroopingFrondGeo,
  createEllipticalTowerGeo,
  createGlassCurtainPbr,
  createLeafCanopyCardGeo,
  createLeafClusterTexture,
  createModernFacadePbr,
  createPalmFrondTexture,
  createSlantedCrownGeo,
  createStoneAshlarPbr,
  createTwistedTowerGeo,
} from './realisticCityPbr.ts';

export interface BuildingBoxCollider {
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  cosY: number;
  sinY: number;
  minY: number;
  maxY: number;
}

export interface BuiltCityArchitecture {
  group: THREE.Group;
  colliders: BuildingBoxCollider[];
  update: (timeSec: number, dt: number, camPos: THREE.Vector3, nightFactor: number) => void;
  dispose: () => void;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createSlateRoofTexture(aniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const rand = seeded(811);
  ctx.fillStyle = '#2d3744';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    const off = (y / 16) % 2 === 0 ? 0 : 12;
    for (let x = -24; x < 280; x += 24) {
      const v = 42 + Math.floor(rand() * 26);
      ctx.fillStyle = `rgb(${v}, ${v + 8}, ${v + 18})`;
      ctx.fillRect(x + off + 1, y + 1, 22, 14);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(x + off + 1, y + 13, 22, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = aniso;
  return tex;
}

function createStainedGlassTexture(aniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const cx = 128;
  const cy = 128;
  const grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, 128);
  grad.addColorStop(0, '#fef08a');
  grad.addColorStop(0.28, '#f59e0b');
  grad.addColorStop(0.58, '#a855f7');
  grad.addColorStop(0.84, '#2563eb');
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 7;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * 130, cy + Math.sin(a) * 130);
    ctx.stroke();
  }
  for (const r of [34, 70, 104]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}

/** Curved stone-arch viaduct span spanning X in [-span/2, span/2], Y in [0, h] */
function createViaductArchSpanGeometry(span: number, h: number, depth: number): THREE.ExtrudeGeometry {
  const hs = span * 0.5;
  const r = span * 0.37;
  const springY = h - r - 2.3;
  const s = new THREE.Shape();
  s.moveTo(-hs, 0);
  s.lineTo(-r, 0);
  s.lineTo(-r, springY);
  s.absarc(0, springY, r, Math.PI, 0, true);
  s.lineTo(r, 0);
  s.lineTo(hs, 0);
  s.lineTo(hs, h);
  s.lineTo(-hs, h);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.28,
    bevelSize: 0.2,
    bevelSegments: 2,
    curveSegments: 18,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/** Pointed Gothic arch frame with bevel for realistic carved depth */
function createPointedArchGeometry(width: number, height: number, depth: number, thickness: number): THREE.ExtrudeGeometry {
  const hw = width * 0.5;
  const springY = height * 0.56;
  const shape = new THREE.Shape();
  shape.moveTo(-hw - thickness, 0);
  shape.lineTo(-hw - thickness, springY + thickness * 0.4);
  shape.quadraticCurveTo(-hw * 0.7, height + thickness, 0, height + thickness * 1.1);
  shape.quadraticCurveTo(hw * 0.7, height + thickness, hw + thickness, springY + thickness * 0.4);
  shape.lineTo(hw + thickness, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, springY);
  shape.quadraticCurveTo(hw * 0.55, height * 0.9, 0, height);
  shape.quadraticCurveTo(-hw * 0.55, height * 0.9, -hw, springY);
  shape.lineTo(-hw, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.12,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createLancetWindowGeometry(width: number, height: number): THREE.ShapeGeometry {
  const hw = width * 0.5;
  const springY = height * 0.58;
  const s = new THREE.Shape();
  s.moveTo(-hw, 0);
  s.lineTo(hw, 0);
  s.lineTo(hw, springY);
  s.quadraticCurveTo(hw * 0.55, height * 0.9, 0, height);
  s.quadraticCurveTo(-hw * 0.55, height * 0.9, -hw, springY);
  s.closePath();
  const geo = new THREE.ShapeGeometry(s, 10);
  geo.computeVertexNormals();
  return geo;
}

/** Streamlined aerodynamic nose cone for express train */
function createTrainNoseGeo(len: number, w: number, h: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
  geo.rotateZ(-Math.PI / 2); // dome points along +X
  geo.scale(len, h * 0.52, w * 0.52);
  geo.translate(0, h * 0.42, 0);
  // Flatten lower underside for sleek rail profile
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < 0.2) pos.setY(i, 0.2);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Curved vaulted glass skybridge roof extrusion */
function createVaultedTubeGeo(span: number): THREE.BufferGeometry {
  const r = 3.1;
  const geo = new THREE.CylinderGeometry(r, r, span, 16, 1, false, 0, Math.PI);
  geo.rotateZ(Math.PI / 2);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function addCollider(
  colliders: BuildingBoxCollider[],
  cx: number,
  cz: number,
  halfW: number,
  halfD: number,
  yaw: number,
  minY: number,
  maxY: number,
) {
  colliders.push({
    cx,
    cz,
    halfW,
    halfD,
    cosY: Math.cos(-yaw),
    sinY: Math.sin(-yaw),
    minY,
    maxY,
  });
}

const _tmpVec = new THREE.Vector3();

export function buildCityArchitecture(
  track: TrackDef,
  quality: GraphicsQuality,
  maxAniso: number,
): BuiltCityArchitecture {
  const group = new THREE.Group();
  const colliders: BuildingBoxCollider[] = [];
  const disposables: { dispose: () => void }[] = [];
  const rand = seeded(4049);

  const isClearOfTrack = (x: number, z: number, minClearance: number): boolean => {
    for (let i = 0; i < track.samples.length; i += 2) {
      const s = track.samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      if (dx * dx + dz * dz < minClearance * minClearance) return false;
    }
    return true;
  };

  // =====================================================================
  // High-Resolution Procedural PBR Textures & Materials
  // =====================================================================
  const curtainPbr = createGlassCurtainPbr(maxAniso, 107);
  const coastalPbr = createModernFacadePbr(maxAniso, '#e5ddd0', '#f4efe6', 211, true);
  const concretePbr = createModernFacadePbr(maxAniso, '#c8d0d8', '#e2e7ec', 313, false);
  const ashlarPbr = createStoneAshlarPbr(maxAniso, '#b7aa96', 409);
  const viaductStonePbr = createStoneAshlarPbr(maxAniso, '#9e9588', 419);
  const slateTex = createSlateRoofTexture(maxAniso);
  const stainedGlassTex = createStainedGlassTexture(maxAniso);
  const leafTex = createLeafClusterTexture(maxAniso, 521);
  const palmFrondTex = createPalmFrondTexture(maxAniso);
  disposables.push(
    curtainPbr,
    coastalPbr,
    concretePbr,
    ashlarPbr,
    viaductStonePbr,
    slateTex,
    stainedGlassTex,
    leafTex,
    palmFrondTex,
  );

  // Reflective GTA-6 style glass curtain wall with strong sky Fresnel reflection
  const glassTowerMat = new THREE.MeshPhysicalMaterial({
    map: curtainPbr.map,
    normalMap: curtainPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: curtainPbr.roughnessMap,
    metalnessMap: curtainPbr.metalnessMap,
    emissive: 0xffffff,
    emissiveMap: curtainPbr.emissiveMap,
    emissiveIntensity: 0.42,
    roughness: 1.0,
    metalness: 0.88,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.55,
  });

  const coastalFacadeMat = new THREE.MeshStandardMaterial({
    map: coastalPbr.map,
    normalMap: coastalPbr.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: coastalPbr.roughnessMap,
    emissive: 0xffffff,
    emissiveMap: coastalPbr.emissiveMap,
    emissiveIntensity: 0.35,
    roughness: 1.0,
    metalness: 0.08,
    envMapIntensity: 0.9,
  });

  const modernConcreteMat = new THREE.MeshStandardMaterial({
    map: concretePbr.map,
    normalMap: concretePbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: concretePbr.roughnessMap,
    emissive: 0xffffff,
    emissiveMap: concretePbr.emissiveMap,
    emissiveIntensity: 0.38,
    roughness: 1.0,
    metalness: 0.14,
    envMapIntensity: 0.95,
  });

  const brushedSteelMat = new THREE.MeshStandardMaterial({
    color: 0xd0d8e2,
    roughness: 0.24,
    metalness: 0.9,
    envMapIntensity: 1.35,
  });
  const darkAnodizedMat = new THREE.MeshStandardMaterial({
    color: 0x1b232f,
    roughness: 0.32,
    metalness: 0.82,
    envMapIntensity: 1.2,
  });
  const warmStoneTrimMat = new THREE.MeshStandardMaterial({
    color: 0xdcd3c4,
    roughness: 0.72,
    metalness: 0.05,
  });
  const skybridgeGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x9cd0fa,
    emissive: 0xffe4b5,
    emissiveIntensity: 0.28,
    roughness: 0.08,
    metalness: 0.45,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.66,
    envMapIntensity: 1.6,
  });
  const beaconRedMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b });
  const ledStripMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d6,
    emissive: 0x67e8f9,
    emissiveIntensity: 0.85,
    roughness: 0.15,
    metalness: 0.2,
  });
  const terracottaTileMat = new THREE.MeshStandardMaterial({
    color: 0xa64e36,
    roughness: 0.74,
    metalness: 0.04,
  });
  const slateRoofMat = new THREE.MeshStandardMaterial({
    map: slateTex,
    roughness: 0.56,
    metalness: 0.18,
  });
  const gothicStoneMat = new THREE.MeshStandardMaterial({
    map: ashlarPbr.map,
    normalMap: ashlarPbr.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: ashlarPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.05,
  });
  const viaductStoneMat = new THREE.MeshStandardMaterial({
    map: viaductStonePbr.map,
    normalMap: viaductStonePbr.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: viaductStonePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.06,
  });
  const stainedGlassMat = new THREE.MeshStandardMaterial({
    map: stainedGlassTex,
    emissive: 0xffffff,
    emissiveMap: stainedGlassTex,
    emissiveIntensity: 0.62,
    roughness: 0.14,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const copperPatinaMat = new THREE.MeshStandardMaterial({
    color: 0x4f7c73,
    roughness: 0.36,
    metalness: 0.68,
  });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x4a3522, roughness: 0.96 });
  const lawnMat = new THREE.MeshStandardMaterial({ color: 0x457531, roughness: 0.88 });
  const poolWaterMat = new THREE.MeshPhysicalMaterial({
    color: 0x22a6d8,
    roughness: 0.06,
    metalness: 0.18,
    clearcoat: 1.0,
    envMapIntensity: 1.5,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x563d2d, roughness: 0.94 });
  const leafCardMat = new THREE.MeshStandardMaterial({
    map: leafTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.02,
  });
  const palmFrondMat = new THREE.MeshStandardMaterial({
    map: palmFrondTex,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.04,
  });
  const steelRailMat = new THREE.MeshStandardMaterial({ color: 0x525d6c, roughness: 0.32, metalness: 0.88 });

  const emissiveMaterials: { mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial; day: number; night: number }[] = [
    { mat: glassTowerMat, day: 0.1, night: 1.45 },
    { mat: coastalFacadeMat, day: 0.08, night: 1.2 },
    { mat: modernConcreteMat, day: 0.08, night: 1.25 },
    { mat: skybridgeGlassMat, day: 0.12, night: 1.2 },
    { mat: stainedGlassMat, day: 0.34, night: 2.2 },
    { mat: ledStripMat, day: 0.25, night: 2.1 },
  ];

  disposables.push(
    glassTowerMat,
    coastalFacadeMat,
    modernConcreteMat,
    brushedSteelMat,
    darkAnodizedMat,
    warmStoneTrimMat,
    skybridgeGlassMat,
    beaconRedMat,
    ledStripMat,
    terracottaTileMat,
    slateRoofMat,
    gothicStoneMat,
    viaductStoneMat,
    stainedGlassMat,
    copperPatinaMat,
    soilMat,
    lawnMat,
    poolWaterMat,
    trunkMat,
    leafCardMat,
    palmFrondMat,
    steelRailMat,
  );

  // =====================================================================
  // Shared Curved / Chamfered / Organic Geometries (NO raw Minecraft cubes!)
  // =====================================================================
  const chamferedTowerGeo = createChamferedTowerGeo(0.16, 4);
  const roundedMidGeo = createChamferedTowerGeo(0.14, 4);
  const ellipticalTowerGeo = createEllipticalTowerGeo(26, 0.9, 0.9);
  const taperedEllipticalGeo = createEllipticalTowerGeo(26, 0.76, 0.84);
  const slantedCrownGeo = createSlantedCrownGeo(22);
  const twistedLandmarkGeo = createTwistedTowerGeo(Math.PI * 0.45, 16, 30);
  const ringDiscGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
  ringDiscGeo.translate(0, 0.5, 0);
  const slimConeGeo = new THREE.ConeGeometry(1, 1, 16);
  const cylSmoothGeo = new THREE.CylinderGeometry(1, 1, 1, 16);
  const sphereSmoothGeo = new THREE.SphereGeometry(1, 14, 10);
  const domeRoofGeo = new THREE.SphereGeometry(0.5, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const vaultedBridgeGeo = createVaultedTubeGeo(1);
  const archFrameGeo = createPointedArchGeometry(4.4, 9.2, 2.2, 0.85);
  const lancetWinGeo = createLancetWindowGeometry(2.6, 14);
  const roseWinGeo = new THREE.CircleGeometry(4.4, 24);
  const viaductSpanGeo = createViaductArchSpanGeometry(28, 17.5, 11.6);
  const trainNoseGeo = createTrainNoseGeo(3.6, 3.85, 4.1);
  const trainCoachGeo = createChamferedTowerGeo(0.28, 4);
  const palmTrunkGeo = new THREE.CylinderGeometry(0.2, 0.34, 1, 8);
  palmTrunkGeo.translate(0, 0.5, 0);
  const leafCardGeo = createLeafCanopyCardGeo();
  const palmFrondGeo = createDroopingFrondGeo();

  // Soft beveled hipped/pyramid roof for residential buildings
  const hippedRoofGeo = new THREE.CylinderGeometry(0.32, 0.72, 1, 4, 1);
  hippedRoofGeo.rotateY(Math.PI / 4);
  hippedRoofGeo.translate(0, 0.5, 0);

  disposables.push(
    chamferedTowerGeo,
    roundedMidGeo,
    ellipticalTowerGeo,
    taperedEllipticalGeo,
    slantedCrownGeo,
    twistedLandmarkGeo,
    ringDiscGeo,
    slimConeGeo,
    cylSmoothGeo,
    sphereSmoothGeo,
    domeRoofGeo,
    vaultedBridgeGeo,
    archFrameGeo,
    lancetWinGeo,
    roseWinGeo,
    viaductSpanGeo,
    trainNoseGeo,
    trainCoachGeo,
    palmTrunkGeo,
    leafCardGeo,
    palmFrondGeo,
    hippedRoofGeo,
  );

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  // Collector lists for lush Instanced foliage (broadleaf trees + coastal palms)
  const treePositions: { x: number; y: number; z: number; sc: number; hue: number }[] = [];
  const palmPositions: { x: number; y: number; z: number; sc: number; tiltX: number; tiltZ: number }[] = [];

  // =====================================================================
  // DISTRICT 1: MODERN COASTAL GLASS SKYLINE (Elliptical, Chamfered Setbacks,
  // Curved Crowns, Sky Gardens, Vaulted Glass Skybridges)
  // =====================================================================
  const downtownGroup = new THREE.Group();
  const downtownFineGroup = new THREE.Group();
  downtownGroup.add(downtownFineGroup);
  group.add(downtownGroup);

  const glassTowers: { x: number; y: number; z: number; w: number; h: number; d: number; yaw: number; hex: number; kind: 'oval' | 'chamfer' | 'taper' }[] = [];
  const concreteCores: { x: number; y: number; z: number; w: number; h: number; d: number; yaw: number; hex: number }[] = [];
  const towerRings: { x: number; y: number; z: number; w: number; d: number; h: number; yaw: number }[] = [];
  const towerCrowns: { x: number; y: number; z: number; w: number; d: number; h: number; yaw: number }[] = [];
  const rooftopGardens: { x: number; y: number; z: number; r: number }[] = [];
  const spireBeacons: { x: number; y: number; z: number; h: number }[] = [];
  const skybridgeRibGroups: THREE.Group[] = [];

  const addGlassSupertall = (
    x: number,
    z: number,
    baseW: number,
    baseD: number,
    totalH: number,
    kind: 'oval' | 'chamfer' | 'taper',
    yaw = 0,
    withGarden = true,
  ) => {
    const tintPalette = [0xcbe6ff, 0xa8d2f0, 0xbfd4e8, 0xd8ecf8, 0x9ec4e0];
    const hex = tintPalette[Math.floor(rand() * tintPalette.length)];

    // Podium base (curved wider lobby plinth)
    const podH = 9 + rand() * 3;
    concreteCores.push({ x, y: 0, z, w: baseW * 1.12, h: podH, d: baseD * 1.12, yaw, hex: 0xdce3ec });
    towerRings.push({ x, y: podH, z, w: baseW * 1.16, d: baseD * 1.16, h: 0.75, yaw });

    // Multi-tier setback silhouette
    const t1H = totalH * 0.62;
    glassTowers.push({ x, y: podH, z, w: baseW, h: t1H, d: baseD, yaw, hex, kind });
    towerRings.push({ x, y: podH + t1H, z, w: baseW * 1.03, d: baseD * 1.03, h: 0.9, yaw });

    // Horizontal architectural glass slab bands
    const bands = quality === 'low' ? 2 : 5;
    for (let b = 1; b < bands; b++) {
      const by = podH + (t1H / bands) * b;
      towerRings.push({ x, y: by, z, w: baseW * 1.02, d: baseD * 1.02, h: 0.42, yaw });
    }

    // Upper slender setback tier
    const t2H = totalH * 0.34;
    const t2W = baseW * 0.78;
    const t2D = baseD * 0.78;
    glassTowers.push({ x, y: podH + t1H, z, w: t2W, h: t2H, d: t2D, yaw: yaw + (kind === 'oval' ? 0.15 : 0), hex, kind });

    const topY = podH + t1H + t2H;
    // Angled sculptural glass crown + spire beacon
    const crownH = 9 + rand() * 7;
    towerCrowns.push({ x, y: topY, z, w: t2W * 0.98, d: t2D * 0.98, h: crownH, yaw });
    if (totalH > 88) {
      spireBeacons.push({ x, y: topY + crownH * 0.85, z, h: 16 + rand() * 14 });
    }

    if (withGarden) {
      rooftopGardens.push({ x: x + Math.cos(yaw) * baseW * 0.18, y: podH + 0.75, z: z + Math.sin(yaw) * baseD * 0.18, r: baseW * 0.38 });
      rooftopGardens.push({ x, y: podH + t1H + 0.85, z, r: baseW * 0.36 });
    }

    addCollider(colliders, x, z, baseW * 0.52, baseD * 0.52, yaw, 0, topY + crownH);
  };

  // --- Curved Glass Twin Skybridge Towers straddling the Boulevard ---
  const skybridgeTs = [0.048, 0.082, 0.118];
  skybridgeTs.forEach((t, idx) => {
    const sampleIdx = Math.floor(t * track.samples.length) % track.samples.length;
    const s = track.samples[sampleIdx];
    const towerLat = 48;
    const lx = s.x - s.nx * towerLat;
    const lz = s.z - s.nz * towerLat;
    const rx = s.x + s.nx * towerLat;
    const rz = s.z + s.nz * towerLat;
    const hBridge = 28 + idx * 3;
    const towerH = 74 + idx * 14;
    const yaw = Math.atan2(s.tx, s.tz);

    addGlassSupertall(lx, lz, 21, 21, towerH, idx === 1 ? 'oval' : 'chamfer', yaw, true);
    addGlassSupertall(rx, rz, 20, 22, towerH + 10, idx % 2 === 0 ? 'taper' : 'oval', yaw, true);

    // Sleek vaulted glass-and-steel skybridge spanning cleanly overhead
    const span = towerLat * 2 - 14;
    const bridgeYaw = Math.atan2(s.nx, s.nz);
    const sb = new THREE.Group();
    sb.position.set(s.x, hBridge, s.z);
    sb.rotation.y = bridgeYaw;

    const glassArc = new THREE.Mesh(vaultedBridgeGeo, skybridgeGlassMat);
    glassArc.scale.set(1, 1, span);
    const deck = new THREE.Mesh(chamferedTowerGeo, darkAnodizedMat);
    deck.scale.set(6.8, 0.9, span + 2);
    deck.position.y = -0.7;
    const stripL = new THREE.Mesh(chamferedTowerGeo, ledStripMat);
    stripL.scale.set(0.22, 0.22, span + 1);
    stripL.position.set(-3.2, -0.3, 0);
    const stripR = new THREE.Mesh(chamferedTowerGeo, ledStripMat);
    stripR.scale.set(0.22, 0.22, span + 1);
    stripR.position.set(3.2, -0.3, 0);
    sb.add(glassArc, deck, stripL, stripR);

    const ribsGroup = new THREE.Group();
    const ribs = 7;
    for (let r = 0; r < ribs; r++) {
      const zOff = ((r / (ribs - 1)) - 0.5) * (span - 4);
      const rib = new THREE.Mesh(ringDiscGeo, brushedSteelMat);
      rib.rotation.x = Math.PI / 2;
      rib.scale.set(6.5, 0.35, 6.5);
      rib.position.set(0, 0.1, zOff);
      ribsGroup.add(rib);
    }
    sb.add(ribsGroup);
    skybridgeRibGroups.push(ribsGroup);
    downtownGroup.add(sb);
    addCollider(colliders, s.x, s.z, 3.3, span * 0.5, bridgeYaw, hBridge - 1.5, hBridge + 3.8);
  });

  // --- Sculpted Coastal Downtown Skyline (varied curved footprints & heights) ---
  const dtPlacements: { x: number; z: number; kind: 'oval' | 'chamfer' | 'taper'; w: number; d: number; h: number; yaw: number }[] = [
    { x: 88, z: -12, kind: 'oval', w: 28, d: 22, h: 108, yaw: 0.3 },
    { x: 132, z: 18, kind: 'chamfer', w: 25, d: 27, h: 124, yaw: 0.1 },
    { x: 96, z: 66, kind: 'taper', w: 26, d: 22, h: 94, yaw: -0.25 },
    { x: 146, z: 86, kind: 'oval', w: 30, d: 24, h: 132, yaw: 0.45 },
    { x: 102, z: 142, kind: 'chamfer', w: 26, d: 22, h: 52, yaw: 0.2 },
    { x: 158, z: 154, kind: 'taper', w: 25, d: 25, h: 104, yaw: -0.15 },
    { x: 94, z: 204, kind: 'oval', w: 26, d: 20, h: 46, yaw: 0.5 },
    { x: 162, z: 220, kind: 'chamfer', w: 26, d: 26, h: 96, yaw: 0.08 },
    { x: 196, z: 48, kind: 'taper', w: 28, d: 24, h: 106, yaw: -0.3 },
    { x: 198, z: 122, kind: 'oval', w: 24, d: 28, h: 118, yaw: 0.22 },
    { x: 196, z: 186, kind: 'chamfer', w: 26, d: 26, h: 56, yaw: 0.4 },
    { x: -92, z: -10, kind: 'oval', w: 25, d: 21, h: 92, yaw: -0.2 },
    { x: -136, z: 28, kind: 'taper', w: 28, d: 24, h: 112, yaw: 0.18 },
    { x: -98, z: 72, kind: 'chamfer', w: 24, d: 24, h: 48, yaw: 0.35 },
  ];

  dtPlacements.forEach((p) => {
    const clear = Math.hypot(p.w, p.d) * 0.5 + track.barrierOffset + 12;
    if (!isClearOfTrack(p.x, p.z, clear)) return;
    addGlassSupertall(p.x, p.z, p.w, p.d, p.h, p.kind, p.yaw, true);
  });

  // Flush Downtown curved InstancedMeshes
  const flushGlassKind = (kind: 'oval' | 'chamfer' | 'taper', geo: THREE.BufferGeometry) => {
    const items = glassTowers.filter((b) => b.kind === kind);
    if (items.length === 0) return;
    const im = new THREE.InstancedMesh(geo, glassTowerMat, items.length);
    im.castShadow = quality !== 'low';
    im.receiveShadow = true;
    items.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(b.hex);
      im.setColorAt(i, tmpColor);
    });
    im.computeBoundingSphere();
    downtownGroup.add(im);
  };
  flushGlassKind('oval', ellipticalTowerGeo);
  flushGlassKind('chamfer', chamferedTowerGeo);
  flushGlassKind('taper', taperedEllipticalGeo);

  if (concreteCores.length > 0) {
    const im = new THREE.InstancedMesh(chamferedTowerGeo, modernConcreteMat, concreteCores.length);
    im.castShadow = quality !== 'low';
    im.receiveShadow = true;
    concreteCores.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(b.hex);
      im.setColorAt(i, tmpColor);
    });
    im.computeBoundingSphere();
    downtownGroup.add(im);
  }
  if (towerRings.length > 0) {
    const im = new THREE.InstancedMesh(ringDiscGeo, brushedSteelMat, towerRings.length);
    towerRings.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.computeBoundingSphere();
    downtownFineGroup.add(im);
  }
  if (towerCrowns.length > 0) {
    const im = new THREE.InstancedMesh(slantedCrownGeo, glassTowerMat, towerCrowns.length);
    towerCrowns.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(0xd4ebff);
      im.setColorAt(i, tmpColor);
    });
    im.computeBoundingSphere();
    downtownGroup.add(im);
  }
  if (spireBeacons.length > 0) {
    const spireIm = new THREE.InstancedMesh(slimConeGeo, brushedSteelMat, spireBeacons.length);
    const beaconIm = new THREE.InstancedMesh(sphereSmoothGeo, beaconRedMat, spireBeacons.length);
    spireBeacons.forEach((s, i) => {
      dummy.position.set(s.x, s.y + s.h * 0.5, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.45, s.h, 0.45);
      dummy.updateMatrix();
      spireIm.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x, s.y + s.h + 0.5, s.z);
      dummy.scale.setScalar(0.75);
      dummy.updateMatrix();
      beaconIm.setMatrixAt(i, dummy.matrix);
    });
    spireIm.computeBoundingSphere();
    beaconIm.computeBoundingSphere();
    downtownGroup.add(spireIm, beaconIm);
  }
  if (rooftopGardens.length > 0) {
    const soilIm = new THREE.InstancedMesh(ringDiscGeo, soilMat, rooftopGardens.length);
    const grassIm = new THREE.InstancedMesh(ringDiscGeo, lawnMat, rooftopGardens.length);
    rooftopGardens.forEach((g, i) => {
      dummy.position.set(g.x, g.y, g.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(g.r * 1.4, 0.45, g.r * 1.4);
      dummy.updateMatrix();
      soilIm.setMatrixAt(i, dummy.matrix);
      dummy.position.set(g.x, g.y + 0.42, g.z);
      dummy.scale.set(g.r * 1.28, 0.22, g.r * 1.28);
      dummy.updateMatrix();
      grassIm.setMatrixAt(i, dummy.matrix);
      for (let t = 0; t < 2; t++) {
        treePositions.push({
          x: g.x + (rand() - 0.5) * g.r * 0.9,
          y: g.y + 0.55,
          z: g.z + (rand() - 0.5) * g.r * 0.9,
          sc: 0.9 + rand() * 0.45,
          hue: 0.27 + (rand() - 0.5) * 0.05,
        });
      }
    });
    soilIm.computeBoundingSphere();
    grassIm.computeBoundingSphere();
    downtownGroup.add(soilIm, grassIm);
  }

  // =====================================================================
  // DISTRICT 2: MODERN COASTAL VILLAS, ART-DECO MID-RISES & COURTYARDS
  // (Replaces boxy square Old Quarter stacks with chamfered curved blocks & hipped roofs)
  // =====================================================================
  const resGroup = new THREE.Group();
  group.add(resGroup);

  const villaList: { x: number; z: number; w: number; h: number; d: number; yaw: number; hex: number; roofKind: 'hip' | 'dome' | 'slate' }[] = [];
  const villaPalette = [0xf6ece0, 0xead8c4, 0xe0e8f0, 0xedd5c5, 0xd8e2dc];
  const villaSlots: [number, number, number][] = [
    [-72, 130, 0.1], [-72, 152, -0.08], [-72, 174, 0.12], [-72, 196, 0],
    [-98, 128, Math.PI * 0.48], [-98, 154, Math.PI * 0.52], [-98, 180, Math.PI * 0.46],
    [-124, 128, 0.06], [-124, 152, -0.05], [-124, 176, 0.04],
    [-156, 148, 0], [-156, 174, 0.1], [-156, 200, -0.08],
    [-86, 294, Math.PI * 0.5], [-114, 304, 0.05], [-142, 306, -0.06],
    [-64, 314, Math.PI * 0.48], [-170, 298, 0.12],
    [-64, 218, 0], [-64, 246, 0.06], [-64, 274, -0.04],
    [-108, 212, 0.08], [-146, 224, Math.PI * 0.5],
    [-178, 178, 0], [-182, 212, -0.06], [-180, 248, 0.04],
    [-154, 274, Math.PI * 0.47], [-194, 146, 0.1],
  ];
  villaSlots.forEach(([x, z, yaw], idx) => {
    const w = 13 + rand() * 4;
    const d = 14 + rand() * 4.5;
    const h = idx < 18 ? 10.5 + rand() * 6.5 : 15.5 + rand() * 7;
    const clear = Math.hypot(w, d) * 0.5 + track.barrierOffset + 10;
    if (!isClearOfTrack(x, z, clear)) return;
    villaList.push({
      x, z, w, h, d, yaw,
      hex: villaPalette[Math.floor(rand() * villaPalette.length)],
      roofKind: idx % 5 === 0 ? 'dome' : idx < 18 ? 'hip' : 'slate',
    });
    // Coastal palm beside modern residences
    if (rand() < 0.72) {
      palmPositions.push({
        x: x + Math.cos(yaw) * (w * 0.65 + 2.2),
        y: 0,
        z: z + Math.sin(yaw) * (d * 0.65 + 2.2),
        sc: 0.95 + rand() * 0.4,
        tiltX: (rand() - 0.5) * 0.16,
        tiltZ: (rand() - 0.5) * 0.16,
      });
    }
    addCollider(colliders, x, z, w * 0.5, d * 0.5, yaw, 0, h + 4);
  });

  if (villaList.length > 0) {
    const bodyIm = new THREE.InstancedMesh(roundedMidGeo, coastalFacadeMat, villaList.length);
    const corniceIm = new THREE.InstancedMesh(ringDiscGeo, warmStoneTrimMat, villaList.length);
    const hipIm = new THREE.InstancedMesh(hippedRoofGeo, terracottaTileMat, villaList.length);
    const slateIm = new THREE.InstancedMesh(hippedRoofGeo, slateRoofMat, villaList.length);
    const domeIm = new THREE.InstancedMesh(domeRoofGeo, copperPatinaMat, villaList.length);
    bodyIm.castShadow = quality !== 'low';
    bodyIm.receiveShadow = true;

    let hCount = 0;
    let sCount = 0;
    let dCount = 0;
    villaList.forEach((v, i) => {
      dummy.position.set(v.x, 0, v.z);
      dummy.rotation.set(0, v.yaw, 0);
      dummy.scale.set(v.w, v.h, v.d);
      dummy.updateMatrix();
      bodyIm.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(v.hex);
      bodyIm.setColorAt(i, tmpColor);

      dummy.position.set(v.x, v.h, v.z);
      dummy.scale.set(v.w * 1.15, 0.72, v.d * 1.15);
      dummy.updateMatrix();
      corniceIm.setMatrixAt(i, dummy.matrix);

      if (v.roofKind === 'hip') {
        dummy.position.set(v.x, v.h + 0.5, v.z);
        dummy.scale.set(v.w * 1.06, 4.4, v.d * 1.06);
        dummy.updateMatrix();
        hipIm.setMatrixAt(hCount++, dummy.matrix);
      } else if (v.roofKind === 'slate') {
        dummy.position.set(v.x, v.h + 0.5, v.z);
        dummy.scale.set(v.w * 1.02, 5.2, v.d * 1.02);
        dummy.updateMatrix();
        slateIm.setMatrixAt(sCount++, dummy.matrix);
      } else {
        dummy.position.set(v.x, v.h + 0.4, v.z);
        dummy.scale.set(v.w * 0.85, 6.2, v.d * 0.85);
        dummy.updateMatrix();
        domeIm.setMatrixAt(dCount++, dummy.matrix);
      }
    });
    hipIm.count = hCount;
    slateIm.count = sCount;
    domeIm.count = dCount;
    bodyIm.computeBoundingSphere();
    corniceIm.computeBoundingSphere();
    hipIm.computeBoundingSphere();
    slateIm.computeBoundingSphere();
    domeIm.computeBoundingSphere();
    resGroup.add(bodyIm, corniceIm, hipIm, slateIm, domeIm);
  }

  // Landscaped Circular Oasis Courtyard Plazas (replaces square courtyard blocks)
  const plazaCenters: [number, number, number][] = [
    [-112, 166, 17],
    [-158, 114, 15],
    [-142, 344, 16],
  ];
  plazaCenters.forEach(([cx, cz, radius]) => {
    if (!isClearOfTrack(cx, cz, radius + track.barrierOffset + 10)) return;
    const lawn = new THREE.Mesh(ringDiscGeo, lawnMat);
    lawn.scale.set(radius * 2, 0.25, radius * 2);
    lawn.position.set(cx, 0, cz);
    const rim = new THREE.Mesh(ringDiscGeo, warmStoneTrimMat);
    rim.scale.set(8.4, 0.85, 8.4);
    rim.position.set(cx, 0.22, cz);
    const water = new THREE.Mesh(ringDiscGeo, poolWaterMat);
    water.scale.set(7.2, 0.42, 7.2);
    water.position.set(cx, 0.52, cz);
    const spoutBase = new THREE.Mesh(cylSmoothGeo, warmStoneTrimMat);
    spoutBase.scale.set(0.9, 2.2, 0.9);
    spoutBase.position.set(cx, 1.4, cz);
    const spoutTop = new THREE.Mesh(domeRoofGeo, copperPatinaMat);
    spoutTop.scale.set(2.4, 1.1, 2.4);
    spoutTop.position.set(cx, 2.35, cz);
    resGroup.add(lawn, rim, water, spoutBase, spoutTop);

    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      palmPositions.push({
        x: cx + Math.cos(a) * (radius * 0.68),
        y: 0.2,
        z: cz + Math.sin(a) * (radius * 0.68),
        sc: 1.0 + rand() * 0.35,
        tiltX: (rand() - 0.5) * 0.14,
        tiltZ: (rand() - 0.5) * 0.14,
      });
    }
  });

  // =====================================================================
  // DISTRICT 3: RIVERFRONT STONE ARCH VIADUCT + STREAMLINED EXPRESS TRAIN
  // =====================================================================
  const viaductZ = 482;
  const viaductStartX = 112;
  const spanLen = 28;
  const numSpans = 13;
  const deckY = 17.5;
  const viaductGroup = new THREE.Group();
  group.add(viaductGroup);

  const archesIm = new THREE.InstancedMesh(viaductSpanGeo, viaductStoneMat, numSpans);
  const piersIm = new THREE.InstancedMesh(chamferedTowerGeo, viaductStoneMat, numSpans + 1);
  const sleepersIm = new THREE.InstancedMesh(chamferedTowerGeo, trunkMat, numSpans * 6);
  const catenaryMastIm = new THREE.InstancedMesh(cylSmoothGeo, steelRailMat, numSpans + 1);

  for (let i = 0; i < numSpans; i++) {
    const cx = viaductStartX + (i + 0.5) * spanLen;
    dummy.position.set(cx, 0, viaductZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    archesIm.setMatrixAt(i, dummy.matrix);

    for (let s = 0; s < 6; s++) {
      dummy.position.set(viaductStartX + i * spanLen + (s + 0.5) * (spanLen / 6), deckY + 0.05, viaductZ);
      dummy.scale.set(0.75, 0.26, 7.6);
      dummy.updateMatrix();
      sleepersIm.setMatrixAt(i * 6 + s, dummy.matrix);
    }
  }
  for (let i = 0; i <= numSpans; i++) {
    const px = viaductStartX + i * spanLen;
    dummy.position.set(px, -3, viaductZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(5.4, 21, 14.2);
    dummy.updateMatrix();
    piersIm.setMatrixAt(i, dummy.matrix);

    dummy.position.set(px, deckY + 4.0, viaductZ - 4.8);
    dummy.scale.set(0.24, 8.0, 0.24);
    dummy.updateMatrix();
    catenaryMastIm.setMatrixAt(i, dummy.matrix);
  }
  const totalViaductLen = numSpans * spanLen;
  const viaductMidX = viaductStartX + totalViaductLen * 0.5;
  archesIm.computeBoundingSphere();
  piersIm.computeBoundingSphere();
  sleepersIm.computeBoundingSphere();
  catenaryMastIm.computeBoundingSphere();
  viaductGroup.add(archesIm, piersIm, sleepersIm, catenaryMastIm);

  const railGeo = new THREE.CylinderGeometry(0.14, 0.14, totalViaductLen + 4, 6);
  railGeo.rotateZ(Math.PI / 2);
  const parapetGeo = new THREE.CylinderGeometry(0.55, 0.55, totalViaductLen + 6, 8);
  parapetGeo.rotateZ(Math.PI / 2);
  disposables.push(railGeo, parapetGeo);
  for (const rz of [-2.1, 2.1]) {
    const rail = new THREE.Mesh(railGeo, steelRailMat);
    rail.position.set(viaductMidX, deckY + 0.36, viaductZ + rz);
    viaductGroup.add(rail);
  }
  for (const pz of [-5.5, 5.5]) {
    const p = new THREE.Mesh(parapetGeo, warmStoneTrimMat);
    p.position.set(viaductMidX, deckY + 0.85, viaductZ + pz);
    viaductGroup.add(p);
  }

  // Streamlined Vande-Bharat style Express Train (rounded coaches + aerodynamic nose!)
  const trainGroup = new THREE.Group();
  const trainBodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xeef2f7,
    roughness: 0.22,
    metalness: 0.38,
    clearcoat: 0.88,
    clearcoatRoughness: 0.1,
  });
  const trainAccentMat = new THREE.MeshPhysicalMaterial({
    color: 0x0369a1,
    roughness: 0.24,
    metalness: 0.45,
    clearcoat: 0.85,
  });
  const trainGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    emissive: 0xffdf9e,
    emissiveIntensity: 0.65,
    roughness: 0.08,
    metalness: 0.72,
    clearcoat: 1.0,
  });
  const trainHeadlightMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
  emissiveMaterials.push({ mat: trainGlassMat, day: 0.2, night: 2.2 });
  disposables.push(trainBodyMat, trainAccentMat, trainGlassMat, trainHeadlightMat);

  const carLen = 17.5;
  const gap = 1.4;
  for (let c = 0; c < 5; c++) {
    const isLoco = c === 0;
    const car = new THREE.Group();
    const ox = -c * (carLen + gap);

    const body = new THREE.Mesh(trainCoachGeo, trainBodyMat);
    body.scale.set(carLen, 4.1, 3.85);
    body.position.y = 0.65;

    const stripe = new THREE.Mesh(trainCoachGeo, trainAccentMat);
    stripe.scale.set(carLen + 0.08, 0.72, 3.98);
    stripe.position.y = 1.35;

    const winBand = new THREE.Mesh(trainCoachGeo, trainGlassMat);
    winBand.scale.set(carLen * 0.9, 1.15, 3.96);
    winBand.position.y = 2.45;

    // Cylindrical bogie wheelsets
    for (const bx of [-5.8, -3.6, 3.6, 5.8]) {
      const wheel = new THREE.Mesh(cylSmoothGeo, darkAnodizedMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.scale.set(0.55, 3.1, 0.55);
      wheel.position.set(bx, 0.45, 0);
      car.add(wheel);
    }

    car.add(body, stripe, winBand);
    if (isLoco) {
      const nose = new THREE.Mesh(trainNoseGeo, trainBodyMat);
      nose.position.set(carLen * 0.48, 0.45, 0);
      const visor = new THREE.Mesh(sphereSmoothGeo, trainGlassMat);
      visor.scale.set(1.8, 0.95, 1.45);
      visor.position.set(carLen * 0.5 + 0.7, 3.05, 0);
      const hlL = new THREE.Mesh(sphereSmoothGeo, trainHeadlightMat);
      hlL.scale.set(0.35, 0.35, 0.45);
      hlL.position.set(carLen * 0.5 + 2.8, 1.55, -0.95);
      const hlR = new THREE.Mesh(sphereSmoothGeo, trainHeadlightMat);
      hlR.scale.set(0.35, 0.35, 0.45);
      hlR.position.set(carLen * 0.5 + 2.8, 1.55, 0.95);
      car.add(nose, visor, hlL, hlR);
    }
    car.position.x = ox;
    trainGroup.add(car);
  }
  trainGroup.position.set(viaductStartX + 40, deckY + 0.4, viaductZ);
  viaductGroup.add(trainGroup);

  // =====================================================================
  // LANDMARK 1: HERITAGE GOTHIC CATHEDRAL (Beveled Ashlar Stone + Rose Window)
  // =====================================================================
  const gothicX = -124;
  const gothicZ = 258;
  const gothicLod = new THREE.LOD();
  const gothicNear = new THREE.Group();
  const gothicFar = new THREE.Group();

  const nave = new THREE.Mesh(chamferedTowerGeo, gothicStoneMat);
  nave.scale.set(20, 28, 48);
  nave.castShadow = quality !== 'low';
  nave.receiveShadow = true;
  const transept = new THREE.Mesh(chamferedTowerGeo, gothicStoneMat);
  transept.scale.set(40, 26, 16);
  transept.position.set(0, 0, 2);
  const naveRoof = new THREE.Mesh(hippedRoofGeo, slateRoofMat);
  naveRoof.scale.set(22, 13, 50);
  naveRoof.position.set(0, 28, 0);
  gothicNear.add(nave, transept, naveRoof);

  ([-8.5, 8.5] as const).forEach((tx) => {
    const tower = new THREE.Mesh(chamferedTowerGeo, gothicStoneMat);
    tower.scale.set(9.4, 46, 9.4);
    tower.position.set(tx, 0, 21.5);
    tower.castShadow = quality !== 'low';
    const belfry = new THREE.Mesh(ringDiscGeo, gothicStoneMat);
    belfry.scale.set(8.6, 10, 8.6);
    belfry.position.set(tx, 46, 21.5);
    const spire = new THREE.Mesh(slimConeGeo, copperPatinaMat);
    spire.scale.set(4.5, 29, 4.5);
    spire.position.set(tx, 70, 21.5);
    const finial = new THREE.Mesh(cylSmoothGeo, brushedSteelMat);
    finial.scale.set(0.28, 5, 0.28);
    finial.position.set(tx, 86, 21.5);
    gothicNear.add(tower, belfry, spire, finial);
  });

  const crossingSpire = new THREE.Mesh(slimConeGeo, copperPatinaMat);
  crossingSpire.scale.set(3.2, 26, 3.2);
  crossingSpire.position.set(0, 52, 2);
  gothicNear.add(crossingSpire);

  const mainPortal = new THREE.Mesh(archFrameGeo, gothicStoneMat);
  mainPortal.position.set(0, 0, 24.4);
  mainPortal.scale.set(1.25, 1.35, 1.1);
  gothicNear.add(mainPortal);

  const roseWin = new THREE.Mesh(roseWinGeo, stainedGlassMat);
  roseWin.position.set(0, 21.5, 24.4);
  gothicNear.add(roseWin);
  for (let wz = -18; wz <= 14; wz += 8) {
    if (Math.abs(wz - 2) < 6) continue;
    ([-1, 1] as const).forEach((side) => {
      const lw = new THREE.Mesh(lancetWinGeo, stainedGlassMat);
      lw.position.set(side * 10.25, 9.5, wz);
      lw.rotation.y = side * Math.PI * 0.5;
      gothicNear.add(lw);
    });
  }

  const gFarBody = new THREE.Mesh(chamferedTowerGeo, gothicStoneMat);
  gFarBody.scale.set(22, 30, 48);
  const gFarSpire = new THREE.Mesh(slimConeGeo, copperPatinaMat);
  gFarSpire.scale.set(9, 44, 9);
  gFarSpire.position.set(0, 50, 18);
  gothicFar.add(gFarBody, gFarSpire);

  gothicLod.addLevel(gothicNear, 0);
  gothicLod.addLevel(gothicFar, 360);
  gothicLod.position.set(gothicX, 0, gothicZ);
  gothicLod.rotation.y = Math.PI * 0.42;
  group.add(gothicLod);
  addCollider(colliders, gothicX, gothicZ, 19, 25, Math.PI * 0.42, 0, 86);

  // =====================================================================
  // LANDMARK 2: SCULPTED TWISTING GLASS SUPERTALL (Replaces rotated Minecraft boxes!)
  // =====================================================================
  const heroX = 128;
  const heroZ = 212;
  const heroGroup = new THREE.Group();
  heroGroup.position.set(heroX, 0, heroZ);

  const heroPlaza = new THREE.Mesh(ringDiscGeo, warmStoneTrimMat);
  heroPlaza.scale.set(46, 1.8, 46);
  const heroPool = new THREE.Mesh(ringDiscGeo, poolWaterMat);
  heroPool.scale.set(36, 0.5, 36);
  heroPool.position.y = 1.65;
  const heroTwisted = new THREE.Mesh(twistedLandmarkGeo, glassTowerMat);
  heroTwisted.scale.set(26, 118, 26);
  heroTwisted.position.y = 1.6;
  heroTwisted.castShadow = quality !== 'low';
  heroTwisted.receiveShadow = true;

  // Sculpted cantilevered observation rings hugging the twisting tower
  for (const ry of [28, 56, 84, 108]) {
    const rDisc = new THREE.Mesh(ringDiscGeo, brushedSteelMat);
    const sc = ry > 90 ? 19 : 25 - (ry / 118) * 6;
    rDisc.scale.set(sc * 1.15, 0.9, sc * 0.85);
    rDisc.position.y = ry;
    rDisc.rotation.y = (ry / 118) * Math.PI * 0.45;
    heroGroup.add(rDisc);
  }
  const heroCrown = new THREE.Mesh(slantedCrownGeo, brushedSteelMat);
  heroCrown.scale.set(16, 14, 12);
  heroCrown.position.y = 118;
  heroCrown.rotation.y = Math.PI * 0.45;
  const heroSpire = new THREE.Mesh(slimConeGeo, brushedSteelMat);
  heroSpire.scale.set(0.65, 28, 0.65);
  heroSpire.position.y = 139;
  const heroBeacon = new THREE.Mesh(sphereSmoothGeo, beaconRedMat);
  heroBeacon.scale.setScalar(1.0);
  heroBeacon.position.y = 154;

  heroGroup.add(heroPlaza, heroPool, heroTwisted, heroCrown, heroSpire, heroBeacon);
  group.add(heroGroup);
  addCollider(colliders, heroX, heroZ, 18, 18, 0, 0, 140);

  // =====================================================================
  // FLUSH LUSH BOTANICAL TREES & COASTAL PALMS (Zero Minecraft icosahedrons!)
  // =====================================================================
  if (treePositions.length > 0) {
    const trunksIm = new THREE.InstancedMesh(palmTrunkGeo, trunkMat, treePositions.length);
    const canopiesIm = new THREE.InstancedMesh(leafCardGeo, leafCardMat, treePositions.length);
    treePositions.forEach((tp, i) => {
      const th = 2.6 * tp.sc;
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(tp.sc, th, tp.sc);
      dummy.updateMatrix();
      trunksIm.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tp.x, tp.y + th + 0.9 * tp.sc, tp.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(tp.sc * (1.05 + rand() * 0.35));
      dummy.updateMatrix();
      canopiesIm.setMatrixAt(i, dummy.matrix);
      tmpColor.setHSL(tp.hue, 0.42, 0.56 + rand() * 0.14);
      canopiesIm.setColorAt(i, tmpColor);
    });
    trunksIm.computeBoundingSphere();
    canopiesIm.computeBoundingSphere();
    group.add(trunksIm, canopiesIm);
  }

  if (palmPositions.length > 0) {
    const frondsPerPalm = 7;
    const pTrunksIm = new THREE.InstancedMesh(palmTrunkGeo, trunkMat, palmPositions.length);
    const pFrondsIm = new THREE.InstancedMesh(palmFrondGeo, palmFrondMat, palmPositions.length * frondsPerPalm);
    let fIdx = 0;
    palmPositions.forEach((pp, i) => {
      const th = 10.5 * pp.sc;
      dummy.position.set(pp.x, pp.y, pp.z);
      dummy.rotation.set(pp.tiltX, rand() * Math.PI * 2, pp.tiltZ);
      dummy.scale.set(pp.sc * 1.15, th, pp.sc * 1.15);
      dummy.updateMatrix();
      pTrunksIm.setMatrixAt(i, dummy.matrix);

      const topX = pp.x + Math.sin(pp.tiltZ) * -th * 0.85;
      const topZ = pp.z + Math.sin(pp.tiltX) * th * 0.85;
      const topY = pp.y + th * 0.96;
      for (let f = 0; f < frondsPerPalm; f++) {
        const yaw = (f / frondsPerPalm) * Math.PI * 2 + rand() * 0.35;
        dummy.position.set(topX, topY, topZ);
        dummy.rotation.set(0.18 + (f % 2) * 0.18, yaw, 0);
        dummy.scale.setScalar(pp.sc * (0.9 + rand() * 0.28));
        dummy.updateMatrix();
        pFrondsIm.setMatrixAt(fIdx++, dummy.matrix);
      }
    });
    pTrunksIm.computeBoundingSphere();
    pFrondsIm.computeBoundingSphere();
    group.add(pTrunksIm, pFrondsIm);
  }

  let trainX = viaductStartX + 45;
  const trainMinX = viaductStartX - 24;
  const trainMaxX = viaductStartX + totalViaductLen + 115;
  const trainSpeed = 26;
  let lastNight = -1;

  return {
    group,
    colliders,
    update: (_timeSec, dt, camPos, nightFactor) => {
      trainX += trainSpeed * dt;
      if (trainX > trainMaxX) trainX = trainMinX;
      trainGroup.position.x = trainX;

      const dtDx = camPos.x - 108;
      const dtDz = camPos.z - 110;
      const showDowntownFine = dtDx * dtDx + dtDz * dtDz < 410 * 410;
      downtownFineGroup.visible = showDowntownFine;
      for (let i = 0; i < skybridgeRibGroups.length; i++) {
        skybridgeRibGroups[i].visible = showDowntownFine;
      }

      if (Math.abs(nightFactor - lastNight) > 0.015) {
        lastNight = nightFactor;
        const nf = THREE.MathUtils.clamp(nightFactor, 0, 1);
        for (let i = 0; i < emissiveMaterials.length; i++) {
          const e = emissiveMaterials[i];
          e.mat.emissiveIntensity = e.day + (e.night - e.day) * nf;
        }
      }
      _tmpVec.set(trainX, deckY, viaductZ);
    },
    dispose: () => {
      const seen = new Set<{ dispose: () => void }>();
      for (let i = 0; i < disposables.length; i++) {
        const d = disposables[i];
        if (!seen.has(d)) {
          seen.add(d);
          d.dispose();
        }
      }
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && !seen.has(mesh.geometry)) {
          seen.add(mesh.geometry);
          mesh.geometry.dispose();
        }
      });
    },
  };
}
