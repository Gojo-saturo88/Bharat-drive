import * as THREE from 'three';
import type { GraphicsQuality } from '../shared/types.ts';
import { getQualityProfile } from './graphicsConfig.ts';
import { addBoxCollider, addCylinderCollider, type WorldCollider } from './worldColliders.ts';
import type { TrafficSignalState } from './indianCity.ts';
import {
  createHindiSignTexture,
  HINDI_SHOP_SIGNS,
} from './indianTextures.ts';
import {
  createChamferedTowerGeo,
  createDroopingFrondGeo,
  createGlassCurtainPbr,
  createLeafCanopyCardGeo,
  createLeafClusterTexture,
  createModernFacadePbr,
  createPalmFrondTexture,
  createStoneAshlarPbr,
} from './realisticCityPbr.ts';

// =========================================================================
// SINGLE-SOURCE-OF-TRUTH CONNECTED CITY ROAD NETWORK
// Connects directly onto GRAND_TRACK's straight City Boulevard (x = 0, y = 0)
// via wide, barrier-free intersections at z = -52 (both sides) and z = +262 (east).
// Zero overlap with existing Downtown skyscrapers, Coastal Villas, or Oasis Plazas.
// =========================================================================

export const EXP_ROAD_WIDTH = 14.0;
export const EXP_HALF_ROAD = EXP_ROAD_WIDTH * 0.5; // 7.0 m
export const EXP_SIDEWALK_W = 3.4;
export const EXP_ROAD_Y = 0.035;
export const EXP_SIDEWALK_Y = 0.19;

export interface CityRoadSegment {
  id: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  halfWidth: number;
  axis: 'x' | 'z';
}

export interface CityIntersection {
  id: string;
  x: number;
  z: number;
  halfW: number;
  hasSignal: boolean;
  /** Which approaches receive zebra crosswalks */
  approaches: { dx: number; dz: number; offset: number }[];
}

export type CityDistrictKind =
  | 'commercial'
  | 'market'
  | 'residential'
  | 'parking'
  | 'plaza'
  | 'east_promenade';

export interface CityBlockSpec {
  id: string;
  kind: CityDistrictKind;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
  seed: number;
}

export const CITY_ROAD_SEGMENTS: CityRoadSegment[] = [
  // Grand Cross-Boulevard branching WEST & EAST straight off x = 0 at z = -52
  { id: 'grand_cross_west', x0: -460, z0: -52, x1: -11.5, z1: -52, halfWidth: EXP_HALF_ROAD, axis: 'x' },
  { id: 'grand_cross_east', x0: 11.5, z0: -52, x1: 244, z1: -52, halfWidth: EXP_HALF_ROAD, axis: 'x' },
  // East Promenade Loop connecting back into City Boulevard at z = +262
  { id: 'east_ring_ns', x0: 244, z0: -52, x1: 244, z1: 262, halfWidth: EXP_HALF_ROAD, axis: 'z' },
  { id: 'south_promenade_east', x0: 11.5, z0: 262, x1: 244, z1: 262, halfWidth: EXP_HALF_ROAD, axis: 'x' },
  // West Metropolitan Grid (3 N-S Avenues x 4 E-W Streets = 6 huge connected urban blocks!)
  { id: 'west_ring_ns', x0: -236, z0: -52, x1: -236, z1: 316, halfWidth: EXP_HALF_ROAD, axis: 'z' },
  { id: 'west_central_ns', x0: -348, z0: -52, x1: -348, z1: 316, halfWidth: EXP_HALF_ROAD, axis: 'z' },
  { id: 'west_outer_ns', x0: -460, z0: -52, x1: -460, z1: 316, halfWidth: EXP_HALF_ROAD, axis: 'z' },
  { id: 'west_cross_1', x0: -460, z0: 68, x1: -236, z1: 68, halfWidth: EXP_HALF_ROAD, axis: 'x' },
  { id: 'west_cross_2', x0: -460, z0: 192, x1: -236, z1: 192, halfWidth: EXP_HALF_ROAD, axis: 'x' },
  { id: 'west_cross_3', x0: -460, z0: 316, x1: -236, z1: 316, halfWidth: EXP_HALF_ROAD, axis: 'x' },
];

export const CITY_INTERSECTIONS: CityIntersection[] = [
  // Main City Boulevard connectors (no extra apron covering main road deck, crosswalks on mouths)
  {
    id: 'junc_main_north', x: 0, z: -52, halfW: 0, hasSignal: true,
    approaches: [
      { dx: -1, dz: 0, offset: 15.2 },
      { dx: 1, dz: 0, offset: 15.2 },
    ],
  },
  {
    id: 'junc_main_south_e', x: 0, z: 262, halfW: 0, hasSignal: true,
    approaches: [{ dx: 1, dz: 0, offset: 15.2 }],
  },
  // East Promenade corners
  {
    id: 'junc_east_ne', x: 244, z: -52, halfW: EXP_HALF_ROAD + 0.6, hasSignal: true,
    approaches: [
      { dx: -1, dz: 0, offset: 9.6 },
      { dx: 0, dz: 1, offset: 9.6 },
    ],
  },
  {
    id: 'junc_east_se', x: 244, z: 262, halfW: EXP_HALF_ROAD + 0.6, hasSignal: true,
    approaches: [
      { dx: -1, dz: 0, offset: 9.6 },
      { dx: 0, dz: -1, offset: 9.6 },
    ],
  },
  // West Grid 4-way & T-junctions
  {
    id: 'junc_w_ring_n', x: -236, z: -52, halfW: EXP_HALF_ROAD + 0.6, hasSignal: true,
    approaches: [{ dx: 1, dz: 0, offset: 9.6 }, { dx: -1, dz: 0, offset: 9.6 }, { dx: 0, dz: 1, offset: 9.6 }],
  },
  {
    id: 'junc_w_mid_n', x: -348, z: -52, halfW: EXP_HALF_ROAD + 0.6, hasSignal: true,
    approaches: [{ dx: 1, dz: 0, offset: 9.6 }, { dx: -1, dz: 0, offset: 9.6 }, { dx: 0, dz: 1, offset: 9.6 }],
  },
  {
    id: 'junc_w_out_n', x: -460, z: -52, halfW: EXP_HALF_ROAD + 0.6, hasSignal: false,
    approaches: [{ dx: 1, dz: 0, offset: 9.6 }, { dx: 0, dz: 1, offset: 9.6 }],
  },
  {
    id: 'junc_w_ring_1', x: -236, z: 68, halfW: EXP_HALF_ROAD + 0.6, hasSignal: true,
    approaches: [{ dx: -1, dz: 0, offset: 9.6 }, { dx: 0, dz: -1, offset: 9.6 }, { dx: 0, dz: 1, offset: 9.6 }],
  },
  {
    id: 'junc_w_mid_1', x: -348, z: 68, halfW: EXP_HALF_ROAD + 0.6, hasSignal: true,
    approaches: [
      { dx: -1, dz: 0, offset: 9.6 }, { dx: 1, dz: 0, offset: 9.6 },
      { dx: 0, dz: -1, offset: 9.6 }, { dx: 0, dz: 1, offset: 9.6 },
    ],
  },
  {
    id: 'junc_w_out_1', x: -460, z: 68, halfW: EXP_HALF_ROAD + 0.6, hasSignal: false,
    approaches: [{ dx: 1, dz: 0, offset: 9.6 }, { dx: 0, dz: -1, offset: 9.6 }, { dx: 0, dz: 1, offset: 9.6 }],
  },
  {
    id: 'junc_w_ring_2', x: -236, z: 192, halfW: EXP_HALF_ROAD + 0.6, hasSignal: true,
    approaches: [{ dx: -1, dz: 0, offset: 9.6 }, { dx: 0, dz: -1, offset: 9.6 }, { dx: 0, dz: 1, offset: 9.6 }],
  },
  {
    id: 'junc_w_mid_2', x: -348, z: 192, halfW: EXP_HALF_ROAD + 0.6, hasSignal: true,
    approaches: [
      { dx: -1, dz: 0, offset: 9.6 }, { dx: 1, dz: 0, offset: 9.6 },
      { dx: 0, dz: -1, offset: 9.6 }, { dx: 0, dz: 1, offset: 9.6 },
    ],
  },
  {
    id: 'junc_w_out_2', x: -460, z: 192, halfW: EXP_HALF_ROAD + 0.6, hasSignal: false,
    approaches: [{ dx: 1, dz: 0, offset: 9.6 }, { dx: 0, dz: -1, offset: 9.6 }, { dx: 0, dz: 1, offset: 9.6 }],
  },
  {
    id: 'junc_w_ring_3', x: -236, z: 316, halfW: EXP_HALF_ROAD + 0.6, hasSignal: false,
    approaches: [{ dx: -1, dz: 0, offset: 9.6 }, { dx: 0, dz: -1, offset: 9.6 }],
  },
  {
    id: 'junc_w_mid_3', x: -348, z: 316, halfW: EXP_HALF_ROAD + 0.6, hasSignal: true,
    approaches: [{ dx: -1, dz: 0, offset: 9.6 }, { dx: 1, dz: 0, offset: 9.6 }, { dx: 0, dz: -1, offset: 9.6 }],
  },
  {
    id: 'junc_w_out_3', x: -460, z: 316, halfW: EXP_HALF_ROAD + 0.6, hasSignal: false,
    approaches: [{ dx: 1, dz: 0, offset: 9.6 }, { dx: 0, dz: -1, offset: 9.6 }],
  },
];

// Streamed City Block Chunks (strictly inset inside road + sidewalk edges — ZERO overlap!)
const INSET = EXP_HALF_ROAD + EXP_SIDEWALK_W + 0.4; // 10.8 m from road centerline
function makeBlock(id: string, kind: CityDistrictKind, rx0: number, rx1: number, rz0: number, rz1: number, seed: number): CityBlockSpec {
  const minX = rx0 + INSET;
  const maxX = rx1 - INSET;
  const minZ = rz0 + INSET;
  const maxZ = rz1 - INSET;
  return { id, kind, minX, maxX, minZ, maxZ, cx: (minX + maxX) * 0.5, cz: (minZ + maxZ) * 0.5, seed };
}

export const CITY_BLOCK_CHUNKS: CityBlockSpec[] = [
  // 6 Core West Metropolitan District Blocks (3 rows x 2 columns)
  makeBlock('west_commercial_ne', 'commercial', -348, -236, -52, 68, 1001),
  makeBlock('west_market_nw', 'market', -460, -348, -52, 68, 1002),
  makeBlock('west_plaza_ce', 'plaza', -348, -236, 68, 192, 1003),
  makeBlock('west_parking_cw', 'parking', -460, -348, 68, 192, 1004),
  makeBlock('west_residential_se', 'residential', -348, -236, 192, 316, 1005),
  makeBlock('west_residential_sw', 'residential', -460, -348, 192, 316, 1006),
  // West Outer North Strip facing Grand Cross-Boulevard (north side of z = -52)
  makeBlock('west_north_shops', 'market', -460, -348, -118, -52, 1007),
  makeBlock('west_north_parking', 'parking', -348, -236, -118, -52, 1008),
  makeBlock('west_north_connector', 'commercial', -218, -68, -118, -52, 1009),
  // East Promenade & Waterfront Strip chunks (outside East Ring Ave x = +244, north of z = -52)
  makeBlock('east_north_comm', 'commercial', 68, 224, -120, -52, 1010),
  makeBlock('east_strip_n', 'east_promenade', 244, 304, -52, 104, 1011),
  makeBlock('east_strip_s', 'east_promenade', 244, 304, 104, 248, 1012),
];

// =========================================================================
// SPATIAL QUERIES SHARED BY trackBuilder.ts, indianCity.ts & RacingEngine.ts
// =========================================================================

/** True right at Main City Boulevard intersection openings so curbs/walls/shops leave a drive-through gap */
export function isCityJunctionGap(x: number, z: number, side: -1 | 1): boolean {
  // North 4-way intersection at z = -52 (both west & east openings!)
  if (Math.abs(x) < 26 && Math.abs(z - (-52)) < 9.8) return true;
  // South east T-junction at z = 262 (east side only, i.e. world +X => note TrackSample.nx = -tz = -1 => side = -1!)
  if (Math.abs(x) < 28 && Math.abs(z - 262) < 9.8) {
    // Check actual world X sign from caller (side -1 is +X on +Z heading; guard safely by checking > 0)
    if (side === -1 || x > 0) return true;
  }
  return false;
}

/** World-space version for barrier/shop/bollard placement where exact (wx, wz) is known */
export function isPointInJunctionOpening(wx: number, wz: number, pad = 0): boolean {
  // West & East mouth of Grand Cross-Boulevard (z = -52)
  if (Math.abs(wx) < 34 + pad && Math.abs(wz - (-52)) < 9.4 + pad) return true;
  // East mouth of South Promenade (z = 262, wx > 0 side only)
  if (wx > -10 && wx < 36 + pad && Math.abs(wz - 262) < 9.4 + pad) return true;
  return false;
}

/** Returns true if (x, z) lies on one of the expanded drivable city roads or junctions */
export function isOnExpandedCityRoad(x: number, z: number, extraMargin = 0): boolean {
  for (let i = 0; i < CITY_ROAD_SEGMENTS.length; i++) {
    const seg = CITY_ROAD_SEGMENTS[i];
    const hw = seg.halfWidth + extraMargin;
    if (seg.axis === 'x') {
      if (x >= seg.x0 - hw && x <= seg.x1 + hw && Math.abs(z - seg.z0) <= hw) return true;
    } else {
      if (z >= seg.z0 - hw && z <= seg.z1 + hw && Math.abs(x - seg.x0) <= hw) return true;
    }
  }
  return false;
}

/** Returns true if (x, z) sits anywhere inside the expanded open-world city drive zone */
export function isInsideCityExpansionBounds(x: number, z: number): boolean {
  // West expansion grid + outer north strip
  if (x >= -476 && x <= -10 && z >= -124 && z <= 332) return true;
  // Grand Cross-Boulevard & East Promenade loop
  if (x >= -10 && x <= 308 && z >= -124 && z <= 278) return true;
  return false;
}

/** Used by legacy trackBuilder skyscraper spawners so zero old towers overlap new roads/blocks */
export function isInExpandedCityFootprint(x: number, z: number, pad = 0): boolean {
  if (isOnExpandedCityRoad(x, z, pad + EXP_SIDEWALK_W + 2)) return true;
  for (let i = 0; i < CITY_BLOCK_CHUNKS.length; i++) {
    const b = CITY_BLOCK_CHUNKS[i];
    if (x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad) return true;
  }
  return false;
}

// =========================================================================
// DETERMINISTIC RNG & PROCEDURAL TEXTURES
// =========================================================================
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createCityAsphaltTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const rand = seeded(9091);
  ctx.fillStyle = '#2d3138';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4800; i++) {
    const v = 34 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  // Subtle wheel-track wear darkening
  const g1 = ctx.createLinearGradient(0, 0, 256, 0);
  g1.addColorStop(0.0, 'rgba(0,0,0,0.22)');
  g1.addColorStop(0.28, 'rgba(0,0,0,0.12)');
  g1.addColorStop(0.5, 'rgba(255,255,255,0.03)');
  g1.addColorStop(0.72, 'rgba(0,0,0,0.12)');
  g1.addColorStop(1.0, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createSidewalkPaverTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const rand = seeded(5151);
  ctx.fillStyle = '#b4aca0';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    const shift = (y / 32) % 2 === 0 ? 0 : 16;
    for (let x = -32; x < 288; x += 32) {
      const v = 166 + Math.floor(rand() * 28);
      ctx.fillStyle = `rgb(${v},${v - 5},${v - 14})`;
      ctx.fillRect(x + shift + 1, y + 1, 30, 30);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

// =========================================================================
// PUBLIC INTERFACE
// =========================================================================
export interface OpenWorldCityStats {
  loadedChunks: number;
  visibleChunks: number;
  culledChunks: number;
  totalChunks: number;
  roadSegments: number;
  intersections: number;
}

export interface BuiltOpenWorldCity {
  group: THREE.Group;
  colliders: WorldCollider[];
  trafficSignals: TrafficSignalState[];
  update: (
    timeSec: number,
    camPos: THREE.Vector3,
    quality: GraphicsQuality,
    nightFactor: number,
    frustum?: THREE.Frustum,
  ) => void;
  setRainIntensity: (intensity: number) => void;
  getStats: () => OpenWorldCityStats;
  dispose: () => void;
}

interface StreamedChunkRecord {
  spec: CityBlockSpec;
  group: THREE.Group | null;
  fountainWater: THREE.Mesh | null;
  shadowMeshes: THREE.Mesh[];
  sphere: THREE.Sphere;
  localDisposables: { dispose: () => void }[];
}

// Shared dummy objects (zero GC inside builders/updates)
const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();

/** Helper: add a composite parked vehicle (body + cabin + 4 wheels, bottom pivot at groundY) */
function appendParkedCar(
  bodyMats: THREE.Matrix4[],
  bodyCols: number[],
  glassMats: THREE.Matrix4[],
  wheelMats: THREE.Matrix4[],
  x: number,
  y: number,
  z: number,
  yaw: number,
  colorHex: number,
  scale = 1,
) {
  const s = scale;
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  // Lower body
  _dummy.position.set(x, y + 0.56 * s, z);
  _dummy.rotation.set(0, yaw, 0);
  _dummy.scale.set(1.86 * s, 0.72 * s, 4.25 * s);
  _dummy.updateMatrix();
  bodyMats.push(_dummy.matrix.clone());
  bodyCols.push(colorHex);
  // Cabin greenhouse
  _dummy.position.set(x - sn * 0.2 * s, y + 1.18 * s, z - c * 0.2 * s);
  _dummy.rotation.set(0, yaw, 0);
  _dummy.scale.set(1.56 * s, 0.62 * s, 2.25 * s);
  _dummy.updateMatrix();
  glassMats.push(_dummy.matrix.clone());
  // 4 wheels
  for (const wx of [-0.9 * s, 0.9 * s]) {
    for (const wz of [-1.25 * s, 1.25 * s]) {
      const px = x + wx * c + wz * sn;
      const pz = z - wx * sn + wz * c;
      _dummy.position.set(px, y + 0.34 * s, pz);
      _dummy.rotation.set(0, yaw, Math.PI * 0.5);
      _dummy.scale.set(0.34 * s, 0.24 * s, 0.34 * s);
      _dummy.updateMatrix();
      wheelMats.push(_dummy.matrix.clone());
    }
  }
}

export function buildOpenWorldCity(
  quality: GraphicsQuality,
  maxAniso: number,
): BuiltOpenWorldCity {
  const group = new THREE.Group();
  group.name = 'bharat_open_world_city';
  const sharedDisposables: { dispose: () => void }[] = [];
  const colliders: WorldCollider[] = [];
  const trafficSignals: TrafficSignalState[] = [];
  const nightEmissiveMats: { mat: THREE.MeshStandardMaterial; base: number; night: number }[] = [];

  // Shared PBR Textures & Materials (cached across streamed chunks for near-zero GC on load/unload!)
  const asphaltTex = createCityAsphaltTexture(maxAniso);
  const paverTex = createSidewalkPaverTexture(maxAniso);
  const facadeWarmPbr = createModernFacadePbr(maxAniso, '#efe3cf', '#f7f1e6', 613, true);
  const facadeCoolPbr = createModernFacadePbr(maxAniso, '#d4dde6', '#e8eef4', 641, false);
  const glassPbr = createGlassCurtainPbr(maxAniso);
  const stonePbr = createStoneAshlarPbr(maxAniso, '#d6c8b2', 661);
  const leafTex = createLeafClusterTexture(maxAniso, 829);
  const palmTex = createPalmFrondTexture(maxAniso);
  const signTexList = HINDI_SHOP_SIGNS.slice(0, 8).map((d) => createHindiSignTexture(d, maxAniso));
  sharedDisposables.push(
    asphaltTex,
    paverTex,
    facadeWarmPbr,
    facadeCoolPbr,
    glassPbr,
    stonePbr,
    leafTex,
    palmTex,
    ...signTexList,
  );

  const roadMat = new THREE.MeshPhysicalMaterial({
    map: asphaltTex,
    roughness: 0.86,
    metalness: 0.04,
    clearcoat: 0.14,
    clearcoatRoughness: 0.52,
    envMapIntensity: 0.95,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: paverTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const curbPaintMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72 });
  const yellowPaintMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.68,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const whitePaintMat = new THREE.MeshStandardMaterial({
    color: 0xeef2f6,
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const facadeWarmMat = new THREE.MeshStandardMaterial({
    map: facadeWarmPbr.map,
    normalMap: facadeWarmPbr.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: facadeWarmPbr.roughnessMap,
    emissive: 0xffffff,
    emissiveMap: facadeWarmPbr.emissiveMap,
    emissiveIntensity: 0.25,
    roughness: 1.0,
    metalness: 0.06,
  });
  const facadeCoolMat = new THREE.MeshStandardMaterial({
    map: facadeCoolPbr.map,
    normalMap: facadeCoolPbr.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: facadeCoolPbr.roughnessMap,
    emissive: 0xffe4b8,
    emissiveMap: facadeCoolPbr.emissiveMap,
    emissiveIntensity: 0.22,
    roughness: 1.0,
    metalness: 0.12,
  });
  const glassTowerMat = new THREE.MeshPhysicalMaterial({
    map: glassPbr.map,
    normalMap: glassPbr.normalMap,
    roughnessMap: glassPbr.roughnessMap,
    emissive: 0xffe2a8,
    emissiveMap: glassPbr.emissiveMap,
    emissiveIntensity: 0.18,
    roughness: 0.18,
    metalness: 0.62,
    clearcoat: 0.92,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.45,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: stonePbr.map,
    normalMap: stonePbr.normalMap,
    roughnessMap: stonePbr.roughnessMap,
    roughness: 0.92,
    metalness: 0.04,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.36, metalness: 0.78 });
  const awningMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.04 });
  const tankMat = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.22 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x764c29, roughness: 0.85, metalness: 0.04 });
  const lawnMat = new THREE.MeshStandardMaterial({ color: 0x4b773d, roughness: 0.94, metalness: 0.0 });
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x2aa8b8,
    roughness: 0.1,
    metalness: 0.12,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.86,
  });
  const carBodyMat = new THREE.MeshPhysicalMaterial({ roughness: 0.26, metalness: 0.58, clearcoat: 0.85 });
  const carGlassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.14, metalness: 0.78 });
  const carWheelMat = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.88, metalness: 0.08 });
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3cc,
    emissive: 0xffc668,
    emissiveIntensity: 0.55,
    roughness: 0.2,
  });
  const evGlowMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x10b981,
    emissiveIntensity: 1.1,
    roughness: 0.25,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x523b2c, roughness: 0.94 });
  const canopyMat = new THREE.MeshStandardMaterial({
    map: leafTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.78,
  });
  const palmMat = new THREE.MeshStandardMaterial({
    map: palmTex,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.72,
  });
  const signMats = signTexList.map(
    (tex) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.42,
        emissive: 0x3b2a14,
        emissiveIntensity: 0.22,
      }),
  );

  nightEmissiveMats.push(
    { mat: facadeWarmMat, base: 0.16, night: 1.35 },
    { mat: facadeCoolMat, base: 0.14, night: 1.25 },
    { mat: glassTowerMat, base: 0.12, night: 1.4 },
    { mat: lampBulbMat, base: 0.28, night: 3.6 },
    { mat: evGlowMat, base: 0.8, night: 2.6 },
    ...signMats.map((m) => ({ mat: m, base: 0.18, night: 1.45 })),
  );

  sharedDisposables.push(
    roadMat,
    sidewalkMat,
    curbPaintMat,
    yellowPaintMat,
    whitePaintMat,
    facadeWarmMat,
    facadeCoolMat,
    glassTowerMat,
    stoneMat,
    darkMetalMat,
    awningMat,
    tankMat,
    woodMat,
    lawnMat,
    waterMat,
    carBodyMat,
    carGlassMat,
    carWheelMat,
    lampBulbMat,
    evGlowMat,
    trunkMat,
    canopyMat,
    palmMat,
    ...signMats,
  );

  // Shared Geometries (bottom-center pivoted where applicable!)
  const towerGeo = createChamferedTowerGeo(0.14, 4);
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  unitBoxGeo.translate(0, 0.5, 0);
  const unitCylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  unitCylGeo.translate(0, 0.5, 0);
  const tankGeo = new THREE.CylinderGeometry(0.82, 0.82, 1.5, 12);
  tankGeo.translate(0, 0.75, 0);
  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.42, 1, 8);
  trunkGeo.translate(0, 0.5, 0);
  const canopyGeo = createLeafCanopyCardGeo();
  canopyGeo.scale(2.5, 2.2, 2.5);
  const frondGeo = createDroopingFrondGeo();
  const signGeo = new THREE.PlaneGeometry(6.2, 1.9);
  const bulbGeo = new THREE.SphereGeometry(0.26, 8, 8);
  const carBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const wheelGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
  const discGeo = new THREE.CylinderGeometry(1, 1, 1, 24);
  discGeo.translate(0, 0.5, 0);

  sharedDisposables.push(
    towerGeo,
    unitBoxGeo,
    unitCylGeo,
    tankGeo,
    trunkGeo,
    canopyGeo,
    frondGeo,
    signGeo,
    bulbGeo,
    carBoxGeo,
    wheelGeo,
    discGeo,
  );

  // =========================================================================
  // 1. PERSISTENT CONNECTED ROAD SPINE, INTERSECTIONS, CROSSWALKS, SIGNALS & STREET LAMPS
  // =========================================================================
  const roadGroup = new THREE.Group();
  roadGroup.name = 'city_road_network';
  group.add(roadGroup);

  const dashMatrices: THREE.Matrix4[] = [];
  const edgeMatrices: THREE.Matrix4[] = [];
  const crosswalkMatrices: THREE.Matrix4[] = [];
  const lampPts: { x: number; z: number; yaw: number }[] = [];

  for (const seg of CITY_ROAD_SEGMENTS) {
    const len = Math.hypot(seg.x1 - seg.x0, seg.z1 - seg.z0);
    const cx = (seg.x0 + seg.x1) * 0.5;
    const cz = (seg.z0 + seg.z1) * 0.5;
    const w = seg.halfWidth * 2;
    const isX = seg.axis === 'x';

    // Crisp asphalt road slab (top at EXP_ROAD_Y = 0.035, bottom embedded at -0.15 so zero gap/float)
    const rGeo = new THREE.BoxGeometry(isX ? len : w, 0.185, isX ? w : len);
    const rMesh = new THREE.Mesh(rGeo, roadMat);
    rMesh.position.set(cx, EXP_ROAD_Y - 0.0925, cz);
    rMesh.receiveShadow = true;
    roadGroup.add(rMesh);
    sharedDisposables.push(rGeo);

    // Center dashed amber lane divider (stop well before intersection aprons)
    const usableStart = 12;
    const usableEnd = len - 12;
    for (let d = usableStart; d < usableEnd; d += 8.5) {
      const mx = isX ? seg.x0 + d : cx;
      const mz = isX ? cz : seg.z0 + d;
      // Skip dashes inside any intersection
      let inJunc = false;
      for (const j of CITY_INTERSECTIONS) {
        if (Math.abs(mx - j.x) < 10.5 && Math.abs(mz - j.z) < 10.5) {
          inJunc = true;
          break;
        }
      }
      if (inJunc) continue;
      _dummy.position.set(mx, EXP_ROAD_Y + 0.012, mz);
      _dummy.rotation.set(0, isX ? Math.PI * 0.5 : 0, 0);
      _dummy.scale.set(0.26, 0.015, 3.8);
      _dummy.updateMatrix();
      dashMatrices.push(_dummy.matrix.clone());
    }

    // Side edge white lines + street lamps along outer sidewalks (skipping intersections!)
    for (const side of [-1, 1] as const) {
      const edgeOff = side * (seg.halfWidth - 0.55);
      const lampOff = side * (seg.halfWidth + 1.5);
      for (let d = 14; d < len - 10; d += 28) {
        const px = isX ? seg.x0 + d : cx + lampOff;
        const pz = isX ? cz + lampOff : seg.z0 + d;
        let skip = false;
        for (const j of CITY_INTERSECTIONS) {
          if (Math.abs(px - j.x) < 13 && Math.abs(pz - j.z) < 13) {
            skip = true;
            break;
          }
        }
        // Keep street lamps off main City Boulevard deck
        if (Math.abs(px) < 19.5) skip = true;
        if (skip) continue;
        if (side === (d % 56 < 28 ? 1 : -1)) {
          lampPts.push({
            x: px,
            z: pz,
            yaw: isX ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5),
          });
        }
      }

      // Continuous edge line chunks split smoothly around intersections
      const step = 12;
      for (let d = 6; d < len - 4; d += step) {
        const ex = isX ? seg.x0 + d : cx + edgeOff;
        const ez = isX ? cz + edgeOff : seg.z0 + d;
        let inJunc = false;
        for (const j of CITY_INTERSECTIONS) {
          if (Math.abs(ex - j.x) < 10.2 && Math.abs(ez - j.z) < 10.2) {
            inJunc = true;
            break;
          }
        }
        if (inJunc) continue;
        _dummy.position.set(ex, EXP_ROAD_Y + 0.011, ez);
        _dummy.rotation.set(0, isX ? Math.PI * 0.5 : 0, 0);
        _dummy.scale.set(0.18, 0.012, Math.min(step, len - d));
        _dummy.updateMatrix();
        edgeMatrices.push(_dummy.matrix.clone());
      }
    }
  }

  // Seamless Intersection Aprons, Zebra Crosswalks & Working 3-Phase Traffic Signals
  const sigPoleGeo = new THREE.CylinderGeometry(0.12, 0.16, 6.8, 8);
  sigPoleGeo.translate(0, 3.4, 0);
  const sigArmGeo = new THREE.BoxGeometry(4.4, 0.22, 0.22);
  const sigBoxGeo = new THREE.BoxGeometry(0.72, 1.85, 0.55);
  const sigLampGeo = new THREE.SphereGeometry(0.2, 8, 8);
  sharedDisposables.push(sigPoleGeo, sigArmGeo, sigBoxGeo, sigLampGeo);

  CITY_INTERSECTIONS.forEach((j, jIdx) => {
    if (j.halfW > 0) {
      const aGeo = new THREE.BoxGeometry(j.halfW * 2, 0.19, j.halfW * 2);
      const apron = new THREE.Mesh(aGeo, roadMat);
      apron.position.set(j.x, EXP_ROAD_Y - 0.095, j.z);
      apron.receiveShadow = true;
      roadGroup.add(apron);
      sharedDisposables.push(aGeo);
    }

    // Zebra crosswalk stripes on every connected approach
    for (const ap of j.approaches) {
      const yaw = Math.atan2(ap.dx, ap.dz);
      const nx = -ap.dz;
      const nz = ap.dx;
      const cx = j.x + ap.dx * ap.offset;
      const cz = j.z + ap.dz * ap.offset;
      for (let k = 0; k < 7; k++) {
        const lat = (k / 6 - 0.5) * (EXP_ROAD_WIDTH - 2.4);
        _dummy.position.set(cx + nx * lat, EXP_ROAD_Y + 0.015, cz + nz * lat);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.set(0.65, 0.014, 3.1);
        _dummy.updateMatrix();
        crosswalkMatrices.push(_dummy.matrix.clone());
      }
      // Stop bar just behind crosswalk
      _dummy.position.set(cx + ap.dx * 2.1, EXP_ROAD_Y + 0.014, cz + ap.dz * 2.1);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.scale.set(EXP_ROAD_WIDTH - 1.4, 0.014, 0.42);
      _dummy.updateMatrix();
      crosswalkMatrices.push(_dummy.matrix.clone());
    }

    // Working 3-phase traffic signal pole at corner of major intersections
    if (j.hasSignal && j.halfW > 0) {
      const sg = new THREE.Group();
      const px = j.x + j.halfW + 1.0;
      const pz = j.z + j.halfW + 1.0;
      sg.position.set(px, 0, pz);
      sg.rotation.y = Math.PI * 0.25;

      const pole = new THREE.Mesh(sigPoleGeo, darkMetalMat);
      const arm = new THREE.Mesh(sigArmGeo, darkMetalMat);
      arm.position.set(-2.0, 6.45, 0);
      const box = new THREE.Mesh(sigBoxGeo, darkMetalMat);
      box.position.set(-3.8, 5.95, 0);

      const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.15 });
      const amberMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.15 });
      const greenMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 2.2 });
      sharedDisposables.push(redMat, amberMat, greenMat);

      const lR = new THREE.Mesh(sigLampGeo, redMat);
      lR.position.set(-3.8, 6.55, 0.29);
      const lA = new THREE.Mesh(sigLampGeo, amberMat);
      lA.position.set(-3.8, 5.95, 0.29);
      const lG = new THREE.Mesh(sigLampGeo, greenMat);
      lG.position.set(-3.8, 5.35, 0.29);
      sg.add(pole, arm, box, lR, lA, lG);
      roadGroup.add(sg);
      addCylinderCollider(colliders, px, pz, 0.22, -0.2, 6.8, 'pole');

      trafficSignals.push({
        sampleIndex: -100 - jIdx,
        x: j.x,
        y: EXP_ROAD_Y,
        z: j.z,
        phaseOffset: jIdx * 4.3,
        state: 'green',
        redMat,
        amberMat,
        greenMat,
      });
    }
  });

  if (dashMatrices.length > 0) {
    const dashIm = new THREE.InstancedMesh(unitBoxGeo, yellowPaintMat, dashMatrices.length);
    dashMatrices.forEach((m, i) => dashIm.setMatrixAt(i, m));
    dashIm.computeBoundingSphere();
    roadGroup.add(dashIm);
  }
  if (edgeMatrices.length > 0) {
    const edgeIm = new THREE.InstancedMesh(unitBoxGeo, whitePaintMat, edgeMatrices.length);
    edgeMatrices.forEach((m, i) => edgeIm.setMatrixAt(i, m));
    edgeIm.computeBoundingSphere();
    roadGroup.add(edgeIm);
  }
  if (crosswalkMatrices.length > 0) {
    const cwIm = new THREE.InstancedMesh(unitBoxGeo, whitePaintMat, crosswalkMatrices.length);
    crosswalkMatrices.forEach((m, i) => cwIm.setMatrixAt(i, m));
    cwIm.computeBoundingSphere();
    roadGroup.add(cwIm);
  }

  // Batched curved-arm street lamps along the entire connected road network
  if (lampPts.length > 0) {
    const polesIm = new THREE.InstancedMesh(unitCylGeo, darkMetalMat, lampPts.length);
    const armsIm = new THREE.InstancedMesh(unitBoxGeo, darkMetalMat, lampPts.length);
    const bulbsIm = new THREE.InstancedMesh(bulbGeo, lampBulbMat, lampPts.length);
    lampPts.forEach((lp, i) => {
      _dummy.position.set(lp.x, 0, lp.z);
      _dummy.rotation.set(0, lp.yaw, 0);
      _dummy.scale.set(0.24, 7.6, 0.24);
      _dummy.updateMatrix();
      polesIm.setMatrixAt(i, _dummy.matrix);

      const ax = lp.x + Math.sin(lp.yaw) * 1.15;
      const az = lp.z + Math.cos(lp.yaw) * 1.15;
      _dummy.position.set(ax, 7.45, az);
      _dummy.rotation.set(0, lp.yaw, 0);
      _dummy.scale.set(0.18, 0.16, 2.35);
      _dummy.updateMatrix();
      armsIm.setMatrixAt(i, _dummy.matrix);

      const bx = lp.x + Math.sin(lp.yaw) * 2.1;
      const bz = lp.z + Math.cos(lp.yaw) * 2.1;
      _dummy.position.set(bx, 7.28, bz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1.2, 0.65, 1.8);
      _dummy.updateMatrix();
      bulbsIm.setMatrixAt(i, _dummy.matrix);

      addCylinderCollider(colliders, lp.x, lp.z, 0.18, -0.2, 7.6, 'pole');
    });
    polesIm.computeBoundingSphere();
    armsIm.computeBoundingSphere();
    bulbsIm.computeBoundingSphere();
    roadGroup.add(polesIm, armsIm, bulbsIm);
  }

  // =========================================================================
  // 2. PRECOMPUTE DETERMINISTIC COLLIDERS FOR EVERY STREAMED CHUNK
  // (Ensures JoltPhysics & SpatialColliderGrid stay 100% solid at all times!)
  // =========================================================================
  interface ChunkLayout {
    buildings: { x: number; z: number; w: number; d: number; h: number; yaw: number; style: 'warm' | 'cool' | 'glass' | 'stone'; hex: number; awning?: number; tank?: boolean; signIdx?: number; signSide?: 1 | -1 }[];
    trees: { x: number; z: number; sc: number; palm: boolean }[];
    benches: { x: number; z: number; yaw: number }[];
    cars: { x: number; z: number; yaw: number; hex: number; scale?: number }[];
    bollardPts: { x: number; z: number }[];
    evChargers: { x: number; z: number; yaw: number }[];
    fountain?: { x: number; z: number; r: number };
    booth?: { x: number; z: number; yaw: number };
  }

  const chunkLayouts = new Map<string, ChunkLayout>();
  const paletteWarm = [0xefe0c8, 0xe8d0b3, 0xe2b89b, 0xd8c9b8, 0xf2e8d8];
  const paletteCool = [0xdbe4ec, 0xcad6e2, 0xd0dce2, 0xe2e8f0];
  const paletteMarket = [0xe89b6b, 0x4ea8a6, 0xe8b94d, 0xd86c70, 0x82b39b, 0x6f96c4, 0xd98aa0];
  const paletteAwning = [0xdc2626, 0x0284c7, 0xd97706, 0x059669, 0xbe185d];
  const paletteCar = [0xe5e7eb, 0x1e293b, 0xb91c1c, 0x1d4ed8, 0xd97706, 0x0f766e, 0x475569, 0xf8fafc];

  for (const b of CITY_BLOCK_CHUNKS) {
    const rand = seeded(b.seed);
    const layout: ChunkLayout = { buildings: [], trees: [], benches: [], cars: [], bollardPts: [], evChargers: [] };
    const bw = b.maxX - b.minX;
    const bd = b.maxZ - b.minZ;

    // Perimeter curb bollards
    const bStep = 14;
    for (let x = b.minX + 6; x < b.maxX - 4; x += bStep) {
      layout.bollardPts.push({ x, z: b.minZ - 2.6 }, { x, z: b.maxZ + 2.6 });
    }
    for (let z = b.minZ + 6; z < b.maxZ - 4; z += bStep) {
      layout.bollardPts.push({ x: b.minX - 2.6, z }, { x: b.maxX + 2.6, z });
    }

    if (b.kind === 'commercial') {
      const cols = Math.max(2, Math.floor(bw / 34));
      const rows = Math.max(1, Math.floor(bd / 36));
      const stepX = (bw - 12) / cols;
      const stepZ = (bd - 12) / rows;
      for (let ix = 0; ix < cols; ix++) {
        for (let iz = 0; iz < rows; iz++) {
          const x = b.minX + 6 + (ix + 0.5) * stepX;
          const z = b.minZ + 6 + (iz + 0.5) * stepZ;
          const w = Math.min(22, stepX - 7);
          const d = Math.min(20, stepZ - 7);
          const isGlass = rand() < 0.48;
          const h = 18 + rand() * 34;
          layout.buildings.push({
            x, z, w, d, h, yaw: 0,
            style: isGlass ? 'glass' : 'cool',
            hex: isGlass ? 0xcfe2f5 : paletteCool[Math.floor(rand() * paletteCool.length)],
            awning: paletteAwning[Math.floor(rand() * paletteAwning.length)],
            tank: !isGlass,
            signIdx: Math.floor(rand() * signMats.length),
            signSide: iz === 0 ? -1 : 1,
          });
          addBoxCollider(colliders, x, z, w * 0.5, d * 0.5, 0, -0.2, h, 'building');
        }
      }
      // Curbside palms & benches along block corners
      for (const sx of [b.minX + 2.5, b.maxX - 2.5]) {
        for (const sz of [b.minZ + 2.5, b.maxZ - 2.5]) {
          layout.trees.push({ x: sx, z: sz, sc: 0.92 + rand() * 0.3, palm: true });
          addCylinderCollider(colliders, sx, sz, 0.35, -0.2, 6, 'tree');
        }
      }
      layout.benches.push({ x: b.cx - 8, z: b.maxZ + 1.2, yaw: 0 }, { x: b.cx + 8, z: b.minZ - 1.2, yaw: Math.PI });
    } else if (b.kind === 'market') {
      const cols = Math.max(2, Math.floor(bw / 22));
      const rows = Math.max(1, Math.floor(bd / 28));
      const stepX = (bw - 8) / cols;
      const stepZ = (bd - 10) / rows;
      for (let ix = 0; ix < cols; ix++) {
        for (let iz = 0; iz < rows; iz++) {
          const x = b.minX + 4 + (ix + 0.5) * stepX;
          const z = b.minZ + 5 + (iz + 0.5) * stepZ;
          const w = Math.min(14.5, stepX - 4.2);
          const d = Math.min(14.5, stepZ - 6.5);
          const h = 7.5 + rand() * 9.5;
          layout.buildings.push({
            x, z, w, d, h, yaw: 0,
            style: 'warm',
            hex: paletteMarket[Math.floor(rand() * paletteMarket.length)],
            awning: paletteAwning[Math.floor(rand() * paletteAwning.length)],
            tank: true,
            signIdx: Math.floor(rand() * signMats.length),
            signSide: iz === 0 ? -1 : 1,
          });
          addBoxCollider(colliders, x, z, w * 0.5, d * 0.5, 0, -0.2, h, 'shop');
        }
      }
      // Parked autos/cars along the market perimeter
      for (let k = 0; k < 4; k++) {
        const cx = b.minX + 12 + k * 20;
        if (cx < b.maxX - 10) {
          layout.cars.push({ x: cx, z: b.maxZ + 1.1, yaw: Math.PI * 0.5, hex: paletteCar[Math.floor(rand() * paletteCar.length)], scale: 0.96 });
        }
      }
      layout.benches.push({ x: b.cx, z: b.minZ + 1.2, yaw: Math.PI });
    } else if (b.kind === 'residential') {
      const cols = 3;
      const rows = 2;
      const stepX = (bw - 12) / cols;
      const stepZ = (bd - 14) / rows;
      for (let ix = 0; ix < cols; ix++) {
        for (let iz = 0; iz < rows; iz++) {
          const x = b.minX + 6 + (ix + 0.5) * stepX;
          const z = b.minZ + 7 + (iz + 0.5) * stepZ;
          const w = Math.min(18, stepX - 7.5);
          const d = Math.min(24, stepZ - 10);
          const h = 11.5 + rand() * 14;
          layout.buildings.push({
            x, z, w, d, h, yaw: 0,
            style: rand() < 0.35 ? 'stone' : 'warm',
            hex: paletteWarm[Math.floor(rand() * paletteWarm.length)],
            tank: true,
          });
          addBoxCollider(colliders, x, z, w * 0.5, d * 0.5, 0, -0.2, h, 'building');
          const tx = x + w * 0.5 + 2.4;
          if (tx < b.maxX - 2) {
            layout.trees.push({ x: tx, z: z + (rand() - 0.5) * 6, sc: 0.85 + rand() * 0.35, palm: rand() < 0.45 });
            addCylinderCollider(colliders, tx, z, 0.35, -0.2, 6, 'tree');
          }
        }
      }
      // Small residential driveway parking
      for (let k = 0; k < 3; k++) {
        layout.cars.push({ x: b.minX + 16 + k * 24, z: b.cz, yaw: 0, hex: paletteCar[Math.floor(rand() * paletteCar.length)], scale: 0.96 });
      }
      layout.benches.push({ x: b.cx - 10, z: b.cz, yaw: 0 }, { x: b.cx + 10, z: b.cz, yaw: Math.PI });
    } else if (b.kind === 'parking') {
      // Surface parking lot with striped bays, EV chargers, ticketing booth & parked vehicles
      layout.booth = { x: b.minX + 7, z: b.maxZ - 8, yaw: 0 };
      addBoxCollider(colliders, layout.booth.x, layout.booth.z, 1.5, 1.5, 0, -0.2, 3.0, 'stall');
      const bayRows = bd > 60 ? 3 : 2;
      const baysPerRow = Math.max(4, Math.floor((bw - 18) / 5.4));
      for (let r = 0; r < bayRows; r++) {
        const rz = b.minZ + 12 + r * (bayRows === 3 ? 28 : 24);
        for (let k = 0; k < baysPerRow; k++) {
          const bx = b.minX + 12 + k * 5.4;
          if (bx > b.maxX - 8) continue;
          if (r === 0 && k < 4) {
            layout.evChargers.push({ x: bx, z: rz - 3.6, yaw: 0 });
          }
          if (rand() < 0.58) {
            layout.cars.push({
              x: bx, z: rz, yaw: rand() < 0.5 ? 0 : Math.PI,
              hex: paletteCar[Math.floor(rand() * paletteCar.length)],
              scale: 0.94 + rand() * 0.1,
            });
          }
        }
      }
      for (const sx of [b.minX + 3, b.maxX - 3]) {
        for (const sz of [b.minZ + 3, b.maxZ - 3]) {
          layout.trees.push({ x: sx, z: sz, sc: 0.9, palm: false });
          addCylinderCollider(colliders, sx, sz, 0.38, -0.2, 5.5, 'tree');
        }
      }
    } else if (b.kind === 'plaza') {
      // Public civic square with central tiered stone fountain, radial paths, shade trees & benches
      layout.fountain = { x: b.cx, z: b.cz, r: 9.2 };
      addCylinderCollider(colliders, b.cx, b.cz, 5.2, -0.2, 3.5, 'pillar');
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.25;
        const tx = b.cx + Math.cos(a) * 28;
        const tz = b.cz + Math.sin(a) * 32;
        if (tx > b.minX + 4 && tx < b.maxX - 4 && tz > b.minZ + 4 && tz < b.maxZ - 4) {
          layout.trees.push({ x: tx, z: tz, sc: 1.05 + rand() * 0.35, palm: k % 2 === 0 });
          addCylinderCollider(colliders, tx, tz, 0.4, -0.2, 6, 'tree');
        }
      }
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        layout.benches.push({ x: b.cx + Math.cos(a) * 14, z: b.cz + Math.sin(a) * 14, yaw: a + Math.PI * 0.5 });
      }
    } else {
      // East Promenade Strip overlooking Downtown skyline & river corridor
      const rows = Math.max(2, Math.floor(bd / 36));
      const stepZ = (bd - 12) / rows;
      for (let iz = 0; iz < rows; iz++) {
        const x = b.cx + 4;
        const z = b.minZ + 6 + (iz + 0.5) * stepZ;
        const w = Math.min(20, bw - 14);
        const d = Math.min(22, stepZ - 9);
        const h = 11 + rand() * 18;
        layout.buildings.push({
          x, z, w, d, h, yaw: 0,
          style: iz % 2 === 0 ? 'warm' : 'cool',
          hex: iz % 2 === 0 ? paletteWarm[Math.floor(rand() * paletteWarm.length)] : paletteCool[Math.floor(rand() * paletteCool.length)],
          awning: paletteAwning[Math.floor(rand() * paletteAwning.length)],
          tank: true,
          signIdx: Math.floor(rand() * signMats.length),
          signSide: -1,
        });
        addBoxCollider(colliders, x, z, w * 0.5, d * 0.5, 0, -0.2, h, 'building');
        layout.trees.push({ x: b.minX + 2.5, z, sc: 1.0, palm: true });
        addCylinderCollider(colliders, b.minX + 2.5, z, 0.35, -0.2, 6, 'tree');
      }
      layout.benches.push({ x: b.minX + 2.2, z: b.cz, yaw: Math.PI * 0.5 });
    }

    chunkLayouts.set(b.id, layout);
  }

  // =========================================================================
  // 3. CHUNK STREAMER — LAZY BUILD ON ENTER, DISPOSE ON EXIT (max 1 build/frame!)
  // =========================================================================
  const chunkRecords: StreamedChunkRecord[] = CITY_BLOCK_CHUNKS.map((spec) => {
    const hw = (spec.maxX - spec.minX) * 0.5;
    const hd = (spec.maxZ - spec.minZ) * 0.5;
    const radius = Math.hypot(hw, hd, 28) + 8;
    return {
      spec,
      group: null,
      fountainWater: null,
      shadowMeshes: [],
      sphere: new THREE.Sphere(new THREE.Vector3(spec.cx, 16, spec.cz), radius),
      localDisposables: [],
    };
  });

  const buildChunkMesh = (rec: StreamedChunkRecord) => {
    const b = rec.spec;
    const layout = chunkLayouts.get(b.id)!;
    const cg = new THREE.Group();
    cg.name = `chunk_${b.id}`;
    const localDisp: { dispose: () => void }[] = [];

    const bw = b.maxX - b.minX;
    const bd = b.maxZ - b.minZ;

    // Raised concrete sidewalk apron covering the block base flush at y = EXP_SIDEWALK_Y (0.19)
    const padW = bw + EXP_SIDEWALK_W * 2;
    const padD = bd + EXP_SIDEWALK_W * 2;
    const baseGeo = new THREE.BoxGeometry(padW, EXP_SIDEWALK_Y + 0.16, padD);
    const baseMesh = new THREE.Mesh(baseGeo, b.kind === 'parking' ? roadMat : sidewalkMat);
    baseMesh.position.set(b.cx, (EXP_SIDEWALK_Y - 0.16) * 0.5, b.cz);
    baseMesh.receiveShadow = true;
    cg.add(baseMesh);
    localDisp.push(baseGeo);

    // Parking lot inner asphalt surface & painted bay stripes
    if (b.kind === 'parking') {
      const lotGeo = new THREE.BoxGeometry(bw, 0.04, bd);
      const lot = new THREE.Mesh(lotGeo, roadMat);
      lot.position.set(b.cx, EXP_SIDEWALK_Y + 0.02, b.cz);
      lot.receiveShadow = true;
      cg.add(lot);
      localDisp.push(lotGeo);

      const stripeMats: THREE.Matrix4[] = [];
      const bayRows = bd > 60 ? 3 : 2;
      const baysPerRow = Math.max(4, Math.floor((bw - 18) / 5.4));
      for (let r = 0; r < bayRows; r++) {
        const rz = b.minZ + 12 + r * (bayRows === 3 ? 28 : 24);
        for (let k = 0; k <= baysPerRow; k++) {
          const bx = b.minX + 9.3 + k * 5.4;
          if (bx > b.maxX - 5) continue;
          _dummy.position.set(bx, EXP_SIDEWALK_Y + 0.046, rz);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(0.14, 0.014, 5.2);
          _dummy.updateMatrix();
          stripeMats.push(_dummy.matrix.clone());
        }
      }
      if (stripeMats.length > 0) {
        const stIm = new THREE.InstancedMesh(unitBoxGeo, whitePaintMat, stripeMats.length);
        stripeMats.forEach((m, i) => stIm.setMatrixAt(i, m));
        stIm.computeBoundingSphere();
        cg.add(stIm);
      }

      if (layout.booth) {
        const booth = new THREE.Mesh(unitBoxGeo, stoneMat);
        booth.position.set(layout.booth.x, EXP_SIDEWALK_Y, layout.booth.z);
        booth.scale.set(2.8, 2.7, 2.8);
        const cap = new THREE.Mesh(unitBoxGeo, awningMat);
        cap.position.set(layout.booth.x, EXP_SIDEWALK_Y + 2.7, layout.booth.z);
        cap.scale.set(3.4, 0.25, 3.4);
        const arm = new THREE.Mesh(unitBoxGeo, yellowPaintMat);
        arm.position.set(layout.booth.x + 3.2, EXP_SIDEWALK_Y + 1.05, layout.booth.z + 1.5);
        arm.scale.set(4.5, 0.14, 0.14);
        cg.add(booth, cap, arm);
      }

      if (layout.evChargers.length > 0) {
        const postIm = new THREE.InstancedMesh(unitBoxGeo, darkMetalMat, layout.evChargers.length);
        const ledIm = new THREE.InstancedMesh(unitBoxGeo, evGlowMat, layout.evChargers.length);
        layout.evChargers.forEach((ev, i) => {
          _dummy.position.set(ev.x, EXP_SIDEWALK_Y, ev.z);
          _dummy.rotation.set(0, ev.yaw, 0);
          _dummy.scale.set(0.45, 1.65, 0.35);
          _dummy.updateMatrix();
          postIm.setMatrixAt(i, _dummy.matrix);
          _dummy.position.set(ev.x, EXP_SIDEWALK_Y + 1.35, ev.z + 0.19);
          _dummy.scale.set(0.28, 0.14, 0.04);
          _dummy.updateMatrix();
          ledIm.setMatrixAt(i, _dummy.matrix);
        });
        postIm.computeBoundingSphere();
        ledIm.computeBoundingSphere();
        cg.add(postIm, ledIm);
      }
    }

    // Public Space Plaza: circular lawn, radial stone rim & tiered animated fountain
    if (b.kind === 'plaza' && layout.fountain) {
      const f = layout.fountain;
      const lawn = new THREE.Mesh(discGeo, lawnMat);
      lawn.position.set(f.x, EXP_SIDEWALK_Y, f.z);
      lawn.scale.set(Math.min(bw, bd) * 0.44, 0.08, Math.min(bw, bd) * 0.44);
      lawn.receiveShadow = true;

      const rim = new THREE.Mesh(discGeo, stoneMat);
      rim.position.set(f.x, EXP_SIDEWALK_Y + 0.08, f.z);
      rim.scale.set(5.4, 0.72, 5.4);
      rim.castShadow = quality !== 'low';

      const water = new THREE.Mesh(discGeo, waterMat);
      water.position.set(f.x, EXP_SIDEWALK_Y + 0.56, f.z);
      water.scale.set(4.6, 0.3, 4.6);

      const pedestal = new THREE.Mesh(unitCylGeo, stoneMat);
      pedestal.position.set(f.x, EXP_SIDEWALK_Y + 0.6, f.z);
      pedestal.scale.set(1.3, 2.2, 1.3);

      const basin = new THREE.Mesh(discGeo, stoneMat);
      basin.position.set(f.x, EXP_SIDEWALK_Y + 2.55, f.z);
      basin.scale.set(2.4, 0.35, 2.4);

      const spout = new THREE.Mesh(bulbGeo, waterMat);
      spout.position.set(f.x, EXP_SIDEWALK_Y + 3.25, f.z);
      spout.scale.set(1.2, 2.2, 1.2);

      cg.add(lawn, rim, water, pedestal, basin, spout);
      rec.fountainWater = spout;
    }

    // Buildings batched by style (warm / cool / glass / stone)
    const byStyle: Record<'warm' | 'cool' | 'glass' | 'stone', typeof layout.buildings> = {
      warm: [], cool: [], glass: [], stone: [],
    };
    const awningList: { x: number; y: number; z: number; w: number; d: number; side: number; hex: number }[] = [];
    const tankList: { x: number; y: number; z: number }[] = [];
    for (const bdItem of layout.buildings) {
      byStyle[bdItem.style].push(bdItem);
      if (bdItem.awning) {
        awningList.push({
          x: bdItem.x,
          y: EXP_SIDEWALK_Y + 3.8,
          z: bdItem.z + (bdItem.signSide ?? 1) * (bdItem.d * 0.5 + 1.05),
          w: bdItem.w * 0.85,
          d: 2.3,
          side: bdItem.signSide ?? 1,
          hex: bdItem.awning,
        });
      }
      if (bdItem.tank) {
        tankList.push({ x: bdItem.x - bdItem.w * 0.22, y: EXP_SIDEWALK_Y + bdItem.h, z: bdItem.z + bdItem.d * 0.18 });
      }
      if (bdItem.signIdx !== undefined && quality !== 'low') {
        const sm = new THREE.Mesh(signGeo, signMats[bdItem.signIdx]);
        const sSide = bdItem.signSide ?? 1;
        sm.position.set(bdItem.x, EXP_SIDEWALK_Y + 5.1, bdItem.z + sSide * (bdItem.d * 0.5 + 0.14));
        sm.rotation.y = sSide > 0 ? 0 : Math.PI;
        cg.add(sm);
      }
    }

    const matForStyle = {
      warm: facadeWarmMat,
      cool: facadeCoolMat,
      glass: glassTowerMat,
      stone: stoneMat,
    };

    (['warm', 'cool', 'glass', 'stone'] as const).forEach((st) => {
      const list = byStyle[st];
      if (list.length === 0) return;
      const im = new THREE.InstancedMesh(towerGeo, matForStyle[st], list.length);
      im.castShadow = quality !== 'low';
      im.receiveShadow = true;
      list.forEach((bdItem, idx) => {
        _dummy.position.set(bdItem.x, EXP_SIDEWALK_Y, bdItem.z);
        _dummy.rotation.set(0, bdItem.yaw, 0);
        _dummy.scale.set(bdItem.w, bdItem.h, bdItem.d);
        _dummy.updateMatrix();
        im.setMatrixAt(idx, _dummy.matrix);
        _tmpCol.setHex(bdItem.hex);
        im.setColorAt(idx, _tmpCol);
      });
      im.computeBoundingSphere();
      cg.add(im);
      rec.shadowMeshes.push(im);
    });

    if (awningList.length > 0) {
      const awIm = new THREE.InstancedMesh(unitBoxGeo, awningMat, awningList.length);
      awningList.forEach((a, i) => {
        _dummy.position.set(a.x, a.y, a.z);
        _dummy.rotation.set(a.side * 0.18, 0, 0);
        _dummy.scale.set(a.w, 0.22, a.d);
        _dummy.updateMatrix();
        awIm.setMatrixAt(i, _dummy.matrix);
        _tmpCol.setHex(a.hex);
        awIm.setColorAt(i, _tmpCol);
      });
      awIm.computeBoundingSphere();
      cg.add(awIm);
    }

    if (tankList.length > 0) {
      const tkIm = new THREE.InstancedMesh(tankGeo, tankMat, tankList.length);
      tankList.forEach((t, i) => {
        _dummy.position.set(t.x, t.y, t.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        tkIm.setMatrixAt(i, _dummy.matrix);
        _tmpCol.setHex(i % 2 === 0 ? 0x1e293b : 0x1d4ed8);
        tkIm.setColorAt(i, _tmpCol);
      });
      tkIm.computeBoundingSphere();
      cg.add(tkIm);
    }

    // Botanical Shade Trees & Royal Palms
    const broad = layout.trees.filter((t) => !t.palm);
    const palms = layout.trees.filter((t) => t.palm);
    if (broad.length > 0) {
      const bt = new THREE.InstancedMesh(trunkGeo, trunkMat, broad.length);
      const bc = new THREE.InstancedMesh(canopyGeo, canopyMat, broad.length);
      broad.forEach((t, i) => {
        const th = 4.6 * t.sc;
        _dummy.position.set(t.x, EXP_SIDEWALK_Y, t.z);
        _dummy.rotation.set(0, i * 1.3, 0);
        _dummy.scale.set(t.sc, th, t.sc);
        _dummy.updateMatrix();
        bt.setMatrixAt(i, _dummy.matrix);
        _dummy.position.set(t.x, EXP_SIDEWALK_Y + th + 0.55 * t.sc, t.z);
        _dummy.scale.set(t.sc * 1.15, t.sc * 0.95, t.sc * 1.15);
        _dummy.updateMatrix();
        bc.setMatrixAt(i, _dummy.matrix);
        _tmpCol.setHSL(0.27 + ((i % 5) - 2) * 0.015, 0.36, 0.58 + (i % 3) * 0.05);
        bc.setColorAt(i, _tmpCol);
      });
      bt.computeBoundingSphere();
      bc.computeBoundingSphere();
      cg.add(bt, bc);
    }
    if (palms.length > 0) {
      const frondsPer = 6;
      const pt = new THREE.InstancedMesh(trunkGeo, trunkMat, palms.length);
      const pf = new THREE.InstancedMesh(frondGeo, palmMat, palms.length * frondsPer);
      let fi = 0;
      palms.forEach((p, i) => {
        const th = 8.6 * p.sc;
        _dummy.position.set(p.x, EXP_SIDEWALK_Y, p.z);
        _dummy.rotation.set(0, i * 0.9, 0);
        _dummy.scale.set(p.sc * 0.65, th, p.sc * 0.65);
        _dummy.updateMatrix();
        pt.setMatrixAt(i, _dummy.matrix);
        for (let f = 0; f < frondsPer; f++) {
          _dummy.position.set(p.x, EXP_SIDEWALK_Y + th * 0.96, p.z);
          _dummy.rotation.set(0.18 + (f % 2) * 0.16, (f / frondsPer) * Math.PI * 2 + i * 0.4, 0);
          _dummy.scale.setScalar(p.sc * 0.85);
          _dummy.updateMatrix();
          pf.setMatrixAt(fi++, _dummy.matrix);
        }
      });
      pt.computeBoundingSphere();
      pf.computeBoundingSphere();
      cg.add(pt, pf);
    }

    // Wooden benches & reflective curb bollards
    if (layout.benches.length > 0) {
      const seatIm = new THREE.InstancedMesh(unitBoxGeo, woodMat, layout.benches.length);
      const backIm = new THREE.InstancedMesh(unitBoxGeo, woodMat, layout.benches.length);
      layout.benches.forEach((bn, i) => {
        _dummy.position.set(bn.x, EXP_SIDEWALK_Y + 0.42, bn.z);
        _dummy.rotation.set(0, bn.yaw, 0);
        _dummy.scale.set(2.1, 0.12, 0.56);
        _dummy.updateMatrix();
        seatIm.setMatrixAt(i, _dummy.matrix);
        _dummy.position.set(bn.x - Math.sin(bn.yaw) * 0.22, EXP_SIDEWALK_Y + 0.54, bn.z - Math.cos(bn.yaw) * 0.22);
        _dummy.scale.set(2.1, 0.4, 0.1);
        _dummy.updateMatrix();
        backIm.setMatrixAt(i, _dummy.matrix);
      });
      seatIm.computeBoundingSphere();
      backIm.computeBoundingSphere();
      cg.add(seatIm, backIm);
    }
    if (layout.bollardPts.length > 0) {
      const bolIm = new THREE.InstancedMesh(unitCylGeo, darkMetalMat, layout.bollardPts.length);
      layout.bollardPts.forEach((bp, i) => {
        _dummy.position.set(bp.x, EXP_SIDEWALK_Y, bp.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(0.22, 0.84, 0.22);
        _dummy.updateMatrix();
        bolIm.setMatrixAt(i, _dummy.matrix);
      });
      bolIm.computeBoundingSphere();
      cg.add(bolIm);
    }

    // Composite parked cars (sedans/hatchbacks)
    if (layout.cars.length > 0) {
      const bodyMats: THREE.Matrix4[] = [];
      const bodyCols: number[] = [];
      const glassMats: THREE.Matrix4[] = [];
      const wheelMats: THREE.Matrix4[] = [];
      const carY = b.kind === 'parking' ? EXP_SIDEWALK_Y + 0.04 : EXP_SIDEWALK_Y;
      for (const c of layout.cars) {
        appendParkedCar(bodyMats, bodyCols, glassMats, wheelMats, c.x, carY, c.z, c.yaw, c.hex, c.scale ?? 1);
      }
      const cbIm = new THREE.InstancedMesh(carBoxGeo, carBodyMat, bodyMats.length);
      const cgIm = new THREE.InstancedMesh(carBoxGeo, carGlassMat, glassMats.length);
      const cwIm = new THREE.InstancedMesh(wheelGeo, carWheelMat, wheelMats.length);
      bodyMats.forEach((m, i) => {
        cbIm.setMatrixAt(i, m);
        _tmpCol.setHex(bodyCols[i]);
        cbIm.setColorAt(i, _tmpCol);
      });
      glassMats.forEach((m, i) => cgIm.setMatrixAt(i, m));
      wheelMats.forEach((m, i) => cwIm.setMatrixAt(i, m));
      cbIm.computeBoundingSphere();
      cgIm.computeBoundingSphere();
      cwIm.computeBoundingSphere();
      cg.add(cbIm, cgIm, cwIm);
    }

    rec.group = cg;
    rec.localDisposables = localDisp;
    group.add(cg);
  };

  const unloadChunkMesh = (rec: StreamedChunkRecord) => {
    if (!rec.group) return;
    group.remove(rec.group);
    const seen = new Set<{ dispose: () => void }>();
    for (const d of rec.localDisposables) {
      if (!seen.has(d)) {
        seen.add(d);
        d.dispose();
      }
    }
    rec.group = null;
    rec.fountainWater = null;
    rec.shadowMeshes = [];
    rec.localDisposables = [];
  };

  let loadedCount = 0;
  let visibleCount = 0;
  let culledCount = 0;
  let lastRain = 0;
  let lastNight = 0.28;
  const _roadDry = new THREE.Color(0xffffff);
  const _roadWet = new THREE.Color(0x8892a2);

  const syncRoadWetness = (rain: number, night: number) => {
    const damp = Math.min(1, rain * 0.92 + Math.max(0, night - 0.25) * 0.25);
    roadMat.color.copy(_roadDry).lerp(_roadWet, damp * 0.6);
    roadMat.roughness = THREE.MathUtils.lerp(0.86, 0.26, damp);
    roadMat.clearcoat = THREE.MathUtils.lerp(0.14, 0.85, damp);
    roadMat.clearcoatRoughness = THREE.MathUtils.lerp(0.52, 0.14, damp);
    roadMat.envMapIntensity = THREE.MathUtils.lerp(0.95, 1.75, damp);
  };

  // Pre-warm nearest chunk so west expansion never pops empty on first look
  buildChunkMesh(chunkRecords[0]);
  buildChunkMesh(chunkRecords[8]);
  loadedCount = 2;
  visibleCount = 2;

  return {
    group,
    colliders,
    trafficSignals,
    update: (timeSec, camPos, activeQuality, nightFactor, frustum) => {
      const profile = getQualityProfile(activeQuality);
      // Distance-based World Chunk Streaming (max 1 build per frame for zero hitching!)
      const loadR = profile.chunkLoadRadius;
      const unloadR = loadR + profile.chunkUnloadMargin;
      const loadRSq = loadR * loadR;
      const unloadRSq = unloadR * unloadR;
      const shadowMaxRSq = (profile.shadowFrustumHalf + 68) * (profile.shadowFrustumHalf + 68);

      let builtThisFrame = false;
      let count = 0;
      let vis = 0;
      let culled = 0;
      for (let i = 0; i < chunkRecords.length; i++) {
        const rec = chunkRecords[i];
        const dx = rec.spec.cx - camPos.x;
        const dz = rec.spec.cz - camPos.z;
        const dSq = dx * dx + dz * dz;
        if (!rec.group && dSq <= loadRSq && !builtThisFrame) {
          buildChunkMesh(rec);
          builtThisFrame = true;
        } else if (rec.group && dSq > unloadRSq) {
          unloadChunkMesh(rec);
        }
        if (rec.group) {
          count++;
          // Camera frustum culling skips ALL instanced draw calls for off-screen chunks
          const inFrustum = !frustum || frustum.intersectsSphere(rec.sphere);
          rec.group.visible = inFrustum;
          if (inFrustum) {
            vis++;
            // Only cast shadows for building InstancedMeshes overlapping the active shadow frustum
            const wantShadow = profile.shadowsEnabled && dSq <= shadowMaxRSq;
            for (let s = 0; s < rec.shadowMeshes.length; s++) {
              rec.shadowMeshes[s].castShadow = wantShadow;
            }
            if (rec.fountainWater) {
              rec.fountainWater.scale.y = 1.9 + Math.sin(timeSec * 5.2) * 0.35;
            }
          } else {
            culled++;
          }
        }
      }
      loadedCount = count;
      visibleCount = vis;
      culledCount = culled;

      // Cycle intersection traffic signals: 9s green -> 2s amber -> 6s red (17s period)
      for (let i = 0; i < trafficSignals.length; i++) {
        const sig = trafficSignals[i];
        const phase = (timeSec + sig.phaseOffset) % 17;
        const nextState: 'green' | 'amber' | 'red' = phase < 9 ? 'green' : phase < 11 ? 'amber' : 'red';
        if (nextState !== sig.state) {
          sig.state = nextState;
          sig.redMat.emissiveIntensity = nextState === 'red' ? 3.5 : 0.12;
          sig.amberMat.emissiveIntensity = nextState === 'amber' ? 3.5 : 0.12;
          sig.greenMat.emissiveIntensity = nextState === 'green' ? 3.2 : 0.12;
        }
      }

      // Sync night emissives smoothly
      if (Math.abs(nightFactor - lastNight) > 0.015) {
        lastNight = nightFactor;
        for (let i = 0; i < nightEmissiveMats.length; i++) {
          const item = nightEmissiveMats[i];
          item.mat.emissiveIntensity = THREE.MathUtils.lerp(item.base, item.night, nightFactor);
        }
        syncRoadWetness(lastRain, lastNight);
      }
    },
    setRainIntensity: (intensity) => {
      lastRain = Math.max(0, Math.min(1, intensity));
      syncRoadWetness(lastRain, lastNight);
    },
    getStats: () => ({
      loadedChunks: loadedCount,
      visibleChunks: visibleCount,
      culledChunks: culledCount,
      totalChunks: chunkRecords.length,
      roadSegments: CITY_ROAD_SEGMENTS.length,
      intersections: CITY_INTERSECTIONS.length,
    }),
    dispose: () => {
      for (const rec of chunkRecords) unloadChunkMesh(rec);
      const seen = new Set<{ dispose: () => void }>();
      for (const d of sharedDisposables) {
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
