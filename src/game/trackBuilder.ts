import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { sampleBankedRoadY, type TrackDef as FullTrackDef } from '../shared/tracks.ts';
import type { GraphicsQuality } from '../shared/types.ts';
import { poissonDisc2D } from './noise.ts';
import { buildTerrain3D, type WorldHeightField } from './terrain3d.ts';
import {
  applyWindShadeToMaterial,
  createAtmosphericSkyMaterial,
  createWaterShaderMaterial,
  type WindUniforms,
} from './worldShaders.ts';
import {
  createBoostPadTexture,
  createBuildingPbrSet,
  createCurbTexture,
  createDustSpriteTexture,
  createPuddleDecalTexture,
  createRoadMarkingsTexture,
  createSponsorBoardTexture,
  loadPbrTextureSet,
} from './textures.ts';

import {
  buildIndianCityProps,
  type SpeedBreakerDef,
  type TrafficSignalState,
} from './indianCity.ts';
import { buildCityArchitecture } from './cityArchitecture.ts';
import {
  createChamferedTowerGeo,
  createEllipticalTowerGeo,
  createGlassCurtainPbr,
  createLeafCanopyCardGeo,
  createLeafClusterTexture,
  createModernFacadePbr,
  createOrganicBoulderGeo,
} from './realisticCityPbr.ts';
import { buildGateCorridor } from './gateCorridor.ts';
import {
  addBoxCollider,
  addCylinderCollider,
  addLocalBoxCollider,
  SpatialColliderGrid,
  type WorldCollider,
} from './worldColliders.ts';
import {
  buildOpenWorldCity,
  isInExpandedCityFootprint,
  isPointInJunctionOpening,
} from './openWorldCity.ts';

export interface BuiltTrack {
  group: THREE.Group;
  startLights: THREE.MeshStandardMaterial[];
  speedBreakers: SpeedBreakerDef[];
  trafficSignals: TrafficSignalState[];
  buildingColliders: WorldCollider[];
  colliderGrid: SpatialColliderGrid;
  heightField: WorldHeightField;
  roadDeckGeo: THREE.BufferGeometry;
  update: (
    timeSec: number,
    camPos: THREE.Vector3,
    quality: GraphicsQuality,
    nightFactor?: number,
    frustum?: THREE.Frustum,
  ) => void;
  setDayNight: (nightFactor: number, sunDir?: THREE.Vector3) => void;
  setRainIntensity: (intensity: number) => void;
  setReflectionsEnabled: (enabled: boolean) => void;
  setVolumetricEnabled: (enabled: boolean) => void;
  setGodRaysEnabled: (enabled: boolean) => void;
  getOpenWorldStats?: () => { loadedChunks: number; visibleChunks: number; culledChunks: number; totalChunks: number };
  dispose: () => void;
}

export interface BoostPadWorld {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  slope: number;
  bankAngle: number;
}

export function getBoostPadsWorld(track: FullTrackDef): BoostPadWorld[] {
  const n = track.samples.length;
  return track.boostPads.map((p) => {
    const idx = Math.floor(p.t * n) % n;
    const s = track.samples[idx];
    const lat = p.lateral * track.roadWidth * 0.5;
    return {
      x: s.x + s.nx * lat,
      y: sampleBankedRoadY(s, lat),
      z: s.z + s.nz * lat,
      tx: s.tx,
      tz: s.tz,
      slope: s.slope,
      bankAngle: s.bankAngle,
    };
  });
}

// Builds a smooth 3D elevated ribbon following every sample's y coordinate
function buildRibbonGeometry(
  samples: FullTrackDef['samples'],
  innerOffset: number,
  outerOffset: number,
  yOffset: number,
  uvRepeatLen: number,
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let dist = 0;

  for (let i = 0; i <= n; i++) {
    const curr = samples[i % n];
    if (i > 0) {
      const prev = samples[(i - 1) % n];
      dist += Math.hypot(curr.x - prev.x, curr.y - prev.y, curr.z - prev.z);
    }
    const v = dist / uvRepeatLen;

    const innerBankY = Math.sin(curr.bankAngle) * innerOffset;
    const outerBankY = Math.sin(curr.bankAngle) * outerOffset;
    positions.push(curr.x + curr.nx * innerOffset, curr.y + innerBankY + yOffset, curr.z + curr.nz * innerOffset);
    uvs.push(0, v);

    positions.push(curr.x + curr.nx * outerOffset, curr.y + outerBankY + yOffset, curr.z + curr.nz * outerOffset);
    uvs.push(1, v);

    if (i < n) {
      const base = i * 2;
      indices.push(base, base + 2, base + 1);
      indices.push(base + 1, base + 2, base + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Elevated barrier wall following banked 3D spline road elevation
function buildWallGeometry(
  samples: FullTrackDef['samples'],
  offset: number,
  bottomOffset: number,
  topHeight: number,
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let dist = 0;

  for (let i = 0; i <= n; i++) {
    const curr = samples[i % n];
    if (i > 0) {
      const prev = samples[(i - 1) % n];
      dist += Math.hypot(curr.x - prev.x, curr.y - prev.y, curr.z - prev.z);
    }
    const x = curr.x + curr.nx * offset;
    const z = curr.z + curr.nz * offset;
    const bankY = Math.sin(curr.bankAngle) * offset;
    const u = dist / 18;

    positions.push(x, curr.y + bankY + bottomOffset, z);
    uvs.push(u, 0);
    positions.push(x, curr.y + bankY + topHeight, z);
    uvs.push(u, 1);

    if (i < n) {
      const next = samples[(i + 1) % n];
      const midX = (curr.x + curr.nx * offset + next.x + next.nx * offset) * 0.5;
      const midZ = (curr.z + curr.nz * offset + next.z + next.nz * offset) * 0.5;
      // Leave crisp, drive-through intersection openings where expanded city avenues join City Boulevard
      if (!isPointInJunctionOpening(midX, midZ, 0.2)) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Sloped embankment skirts anchoring elevated mountain/highway sections seamlessly into terrain
function buildEmbankmentGeometry(
  samples: FullTrackDef['samples'],
  topOffset: number,
  sideSign: 1 | -1,
  filter: (s: FullTrackDef['samples'][number]) => boolean,
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vtxBase = 0;

  for (let i = 0; i < n; i++) {
    const curr = samples[i];
    const next = samples[(i + 1) % n];
    if (!filter(curr) || !filter(next)) continue;

    const topY0 = curr.y - 0.1;
    const topY1 = next.y - 0.1;
    if (topY0 < 0.8 && topY1 < 0.8) continue;

    const spread0 = Math.max(4, topY0 * 1.45);
    const spread1 = Math.max(4, topY1 * 1.45);

    const tx0 = curr.x + curr.nx * topOffset;
    const tz0 = curr.z + curr.nz * topOffset;
    const bx0 = curr.x + curr.nx * (topOffset + sideSign * spread0);
    const bz0 = curr.z + curr.nz * (topOffset + sideSign * spread0);

    const tx1 = next.x + next.nx * topOffset;
    const tz1 = next.z + next.nz * topOffset;
    const bx1 = next.x + next.nx * (topOffset + sideSign * spread1);
    const bz1 = next.z + next.nz * (topOffset + sideSign * spread1);

    positions.push(tx0, topY0, tz0, bx0, -0.6, bz0, tx1, topY1, tz1, bx1, -0.6, bz1);
    uvs.push(0, 0, 1, 0, 0, 1, 1, 1);

    if (sideSign === 1) {
      indices.push(vtxBase, vtxBase + 1, vtxBase + 2);
      indices.push(vtxBase + 1, vtxBase + 3, vtxBase + 2);
    } else {
      indices.push(vtxBase, vtxBase + 2, vtxBase + 1);
      indices.push(vtxBase + 1, vtxBase + 2, vtxBase + 3);
    }
    vtxBase += 4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Curved arched vault for the enclosed Ridge Tunnel (inner ceiling + outer rocky ridge shell)
function buildTunnelVault(
  samples: FullTrackDef['samples'],
  startIdx: number,
  endIdx: number,
  radius: number,
  heightScale: number,
  arcSegs: number,
  flipWinding: boolean,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const rowLen = arcSegs + 1;
  let dist = 0;

  for (let i = startIdx; i <= endIdx; i++) {
    const curr = samples[i % samples.length];
    if (i > startIdx) {
      const prev = samples[(i - 1) % samples.length];
      dist += Math.hypot(curr.x - prev.x, curr.y - prev.y, curr.z - prev.z);
    }
    const v = dist / 24;

    for (let j = 0; j <= arcSegs; j++) {
      const theta = (j / arcSegs) * Math.PI; // 0 (right) -> PI (left)
      const lat = Math.cos(theta) * radius;
      const archY = Math.sin(theta) * radius * heightScale - 0.6;
      positions.push(curr.x + curr.nx * lat, curr.y + archY, curr.z + curr.nz * lat);
      uvs.push(j / arcSegs, v);
    }

    if (i < endIdx) {
      const row = (i - startIdx) * rowLen;
      for (let j = 0; j < arcSegs; j++) {
        const a = row + j;
        const b = row + j + 1;
        const c = row + rowLen + j;
        const d = row + rowLen + j + 1;
        if (flipWinding) {
          indices.push(a, c, b);
          indices.push(b, c, d);
        } else {
          indices.push(a, b, c);
          indices.push(b, d, c);
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Deterministic pseudo-random generator so the world layout is always consistent
function createSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Tapered 3-blade curved grass tuft geometry (low poly, readable from all angles)
function buildGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const blades = 3;
  const segs = 3;
  const height = 0.85;
  const halfW = 0.095;

  let vBase = 0;
  for (let b = 0; b < blades; b++) {
    const yaw = (b / blades) * Math.PI * 2 + 0.35;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const lean = 0.24 + (b % 2) * 0.09;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const y = t * height;
      const w = halfW * (1 - t * 0.92);
      const bend = t * t * lean;

      const cx = sin * bend;
      const cz = cos * bend;

      // Left / right edge of blade segment
      const lx = cx - cos * w;
      const lz = cz + sin * w;
      const rx = cx + cos * w;
      const rz = cz - sin * w;

      if (s < segs) {
        positions.push(lx, y, lz, rx, y, rz);
        normals.push(sin * 0.35, 0.92, cos * 0.35, sin * 0.35, 0.92, cos * 0.35);
        uvs.push(0, t, 1, t);
      } else {
        // Pointed blade tip
        positions.push(cx, y, cz);
        normals.push(sin * 0.25, 0.96, cos * 0.25);
        uvs.push(0.5, 1);
      }
    }

    for (let s = 0; s < segs - 1; s++) {
      const r0 = vBase + s * 2;
      const r1 = r0 + 2;
      indices.push(r0, r0 + 1, r1);
      indices.push(r0 + 1, r1 + 1, r1);
    }
    const lastRow = vBase + (segs - 1) * 2;
    const tip = lastRow + 2;
    indices.push(lastRow, lastRow + 1, tip);
    vBase = tip + 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export function buildTrackScene(
  track: FullTrackDef,
  maxAniso = 4,
  quality: GraphicsQuality = 'medium',
  enableReflections = false,
): BuiltTrack {
  const disposables: { dispose: () => void }[] = [];
  const reflectors: Reflector[] = [];
  const group = new THREE.Group();
  const startLights: THREE.MeshStandardMaterial[] = [];
  const worldColliders: WorldCollider[] = [];
  const rand = createSeededRand(20261230);
  const hw = track.roadWidth / 2;

  const densityScale = quality === 'low' ? 0.55 : quality === 'medium' ? 0.85 : quality === 'high' ? 1.0 : 1.18;

  // Synchronized global Wind Shade uniforms
  const sunDirNorm = new THREE.Vector3(340, 128, 220).normalize();
  const windUniforms: WindUniforms = {
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(0.82, 0.57) },
    uWindStrength: { value: quality === 'low' ? 0.55 : 1.0 },
    uCamPos: { value: new THREE.Vector3() },
    uCullDist: { value: quality === 'low' ? 120 : quality === 'medium' ? 195 : quality === 'high' ? 270 : 350 },
  };

  // Spatial Chunk Streaming registry (terrain tiles + Poisson-scattered nature props)
  interface StreamChunk {
    cx: number;
    cz: number;
    group: THREE.Group;
  }
  const streamChunks: StreamChunk[] = [];
  const chunkMap = new Map<string, StreamChunk>();
  const CHUNK_SIZE = 220;
  const getOrCreateChunk = (x: number, z: number): THREE.Group => {
    const gx = Math.floor(x / CHUNK_SIZE);
    const gz = Math.floor(z / CHUNK_SIZE);
    const key = `${gx}_${gz}`;
    let entry = chunkMap.get(key);
    if (!entry) {
      const g = new THREE.Group();
      entry = {
        cx: gx * CHUNK_SIZE + CHUNK_SIZE * 0.5,
        cz: gz * CHUNK_SIZE + CHUNK_SIZE * 0.5,
        group: g,
      };
      chunkMap.set(key, entry);
      streamChunks.push(entry);
      group.add(g);
    }
    return entry.group;
  };

  // Physical Rayleigh + Mie Atmospheric Scattering Sky Dome + Raymarched Volumetric Clouds
  const skyGeo = new THREE.SphereGeometry(1680, 32, 20);
  const skyMat = createAtmosphericSkyMaterial(sunDirNorm, quality === 'low' ? 0 : quality === 'medium' ? 6 : 10);
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -10;
  group.add(skyDome);
  disposables.push(skyGeo, skyMat);

  // Load real Poly Haven CC0 PBR sets for terrain splat mapping & structures
  const grassPbr = loadPbrTextureSet('grass', maxAniso, 140, 140);
  const rockPbr = loadPbrTextureSet('rock', maxAniso, 6, 6);
  const concretePbr = loadPbrTextureSet('concrete', maxAniso, 2, 2);
  disposables.push(grassPbr, rockPbr, concretePbr);

  // Terrain3D-inspired multi-LOD chunked heightmap terrain (grass, soil, rock, sand) with anti-tiling & proximity flora
  const terrain3d = buildTerrain3D(track, grassPbr, rockPbr, windUniforms, quality, maxAniso);
  group.add(terrain3d.group);
  const evaluateTerrainHeightAt = (wx: number, wz: number) => {
    const height = terrain3d.heightField.sampleHeight(wx, wz);
    const waterMask = Math.max(0, Math.min(1, (0.35 - height) / 1.1));
    return { height, waterMask, roadDist: terrain3d.heightField.sampleRoadDist(wx, wz) };
  };

  // Bay Water & Horizon Ocean beneath the suspension bridge with custom GLSL Water Shader
  const reflRes = quality === 'ultra' ? 768 : quality === 'high' ? 512 : 384;
  const bayReflGeo = new THREE.PlaneGeometry(920, 480);
  const bayReflector = new Reflector(bayReflGeo, {
    clipBias: 0.003,
    textureWidth: reflRes,
    textureHeight: reflRes,
    color: 0x8fb8d6,
  });
  bayReflector.rotation.x = -Math.PI / 2;
  bayReflector.position.set(295, -0.22, 505);
  bayReflector.visible = enableReflections;
  group.add(bayReflector);
  reflectors.push(bayReflector);

  const bayWaterGeo = new THREE.PlaneGeometry(920, 480, 42, 24);
  bayWaterGeo.rotateX(-Math.PI / 2);
  const bayWaterMat = createWaterShaderMaterial(sunDirNorm, enableReflections);
  bayWaterMat.uniforms.uFogColor.value.set(track.fogColor);
  bayWaterMat.uniforms.uFogDensity.value =
    quality === 'low' ? 0.0022 : quality === 'medium' ? 0.00115 : quality === 'high' ? 0.00082 : 0.00064;
  const bayWater = new THREE.Mesh(bayWaterGeo, bayWaterMat);
  bayWater.position.set(295, -0.05, 505);
  group.add(bayWater);

  // Far ocean strip framing the outer horizon
  const farOceanGeo = new THREE.PlaneGeometry(3400, 1200, 24, 12);
  farOceanGeo.rotateX(-Math.PI / 2);
  const farOcean = new THREE.Mesh(farOceanGeo, bayWaterMat);
  farOcean.position.set(280, -0.18, 1140);
  group.add(farOcean);
  disposables.push(bayReflGeo, bayWaterGeo, farOceanGeo, bayWaterMat);

  // Rock PBR materials for mountains, embankments, boulders, and tunnel ridge shell
  const mountainMat = new THREE.MeshStandardMaterial({
    map: rockPbr.map,
    normalMap: rockPbr.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: rockPbr.roughnessMap,
    aoMap: rockPbr.aoMap,
    aoMapIntensity: 0.85,
    color: 0xd0d4c8,
    roughness: 1.0,
    metalness: 0.02,
  });
  const rockRidgeMat = new THREE.MeshStandardMaterial({
    map: rockPbr.map,
    normalMap: rockPbr.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: rockPbr.roughnessMap,
    aoMap: rockPbr.aoMap,
    aoMapIntensity: 0.9,
    color: 0xbcbab4,
    roughness: 1.0,
    metalness: 0.03,
  });

  // Real Poly Haven CC0 Asphalt PBR (albedo, normal, roughness, AO)
  const asphaltPbr = loadPbrTextureSet('asphalt', maxAniso, 3.5, 3.5);
  const roadGeo = buildRibbonGeometry(track.samples, -hw, hw, 0.03, 24);
  const roadMat = new THREE.MeshPhysicalMaterial({
    map: asphaltPbr.map,
    normalMap: asphaltPbr.normalMap,
    normalScale: new THREE.Vector2(1.38, 1.38),
    roughnessMap: asphaltPbr.roughnessMap,
    aoMap: asphaltPbr.aoMap,
    aoMapIntensity: 0.9,
    roughness: 0.88,
    metalness: 0.08,
    clearcoat: 0.14,
    clearcoatRoughness: 0.55,
    envMapIntensity: 0.95,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.receiveShadow = true;
  group.add(road);

  // Full drivable/walkable deck geometry (asphalt + raised shoulders + footpaths) for Jolt MeshShape
  const roadDeckGeo = buildRibbonGeometry(track.samples, -track.barrierOffset - 0.6, track.barrierOffset + 0.6, 0.03, 24);
  disposables.push(roadDeckGeo);

  // Crisp road shoulder lines, double amber centerline & tyre wear overlay
  const markingsTex = createRoadMarkingsTexture(maxAniso);
  const markingsGeo = buildRibbonGeometry(track.samples, -hw, hw, 0.046, 24);
  const markingsMat = new THREE.MeshStandardMaterial({
    map: markingsTex,
    transparent: true,
    roughness: 0.72,
    metalness: 0.02,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const markings = new THREE.Mesh(markingsGeo, markingsMat);
  markings.receiveShadow = true;
  group.add(markings);
  disposables.push(asphaltPbr, roadGeo, roadMat, markingsTex, markingsGeo, markingsMat);

  // Concrete PBR for slab, runoff, barriers, tunnel (loaded above for terrain splat map)
  const slabGeo = buildRibbonGeometry(track.samples, -track.barrierOffset - 0.5, track.barrierOffset + 0.5, -1.1, 28);
  const slabMat = new THREE.MeshStandardMaterial({
    map: concretePbr.map,
    normalMap: concretePbr.normalMap,
    roughnessMap: concretePbr.roughnessMap,
    aoMap: concretePbr.aoMap,
    color: 0xaab0b8,
    roughness: 1.0,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const slab = new THREE.Mesh(slabGeo, slabMat);
  group.add(slab);
  disposables.push(slabGeo, slabMat);

  // Raised 3D painted kerbs along both shoulders (vertical riser + top cap)
  const curbTex = createCurbTexture(track.curbPrimary, track.curbSecondary, maxAniso);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    normalMap: concretePbr.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.64,
    metalness: 0.04,
  });
  const curbLGeo = buildRibbonGeometry(track.samples, -hw - 1.5, -hw + 0.02, 0.145, 7);
  const curbRGeo = buildRibbonGeometry(track.samples, hw - 0.02, hw + 1.5, 0.145, 7);
  const curbFaceLGeo = buildWallGeometry(track.samples, -hw + 0.02, 0.02, 0.145);
  const curbFaceRGeo = buildWallGeometry(track.samples, hw - 0.02, 0.02, 0.145);
  const curbL = new THREE.Mesh(curbLGeo, curbMat);
  const curbR = new THREE.Mesh(curbRGeo, curbMat);
  const curbFaceL = new THREE.Mesh(curbFaceLGeo, curbMat);
  const curbFaceR = new THREE.Mesh(curbFaceRGeo, curbMat);
  curbL.receiveShadow = true;
  curbR.receiveShadow = true;
  curbFaceL.receiveShadow = true;
  curbFaceR.receiveShadow = true;
  group.add(curbL, curbR, curbFaceL, curbFaceR);
  disposables.push(curbTex, curbMat, curbLGeo, curbRGeo, curbFaceLGeo, curbFaceRGeo);

  // Raised concrete stone-paver footpaths extending out to the barriers (reuses concrete PBR)
  const runoffMat = new THREE.MeshStandardMaterial({
    map: concretePbr.map,
    normalMap: concretePbr.normalMap,
    normalScale: new THREE.Vector2(0.88, 0.88),
    roughnessMap: concretePbr.roughnessMap,
    aoMap: concretePbr.aoMap,
    color: 0xa29d93,
    roughness: 0.94,
  });
  const runLGeo = buildRibbonGeometry(track.samples, -track.barrierOffset, -hw - 1.48, 0.135, 14);
  const runRGeo = buildRibbonGeometry(track.samples, hw + 1.48, track.barrierOffset, 0.135, 14);

  // Instanced glossy puddle decals scattered along flat street stretches (low cost on all presets)
  const puddleDecalTex = createPuddleDecalTexture();
  const puddleDecalGeo = new THREE.PlaneGeometry(1, 1);
  puddleDecalGeo.rotateX(-Math.PI / 2);
  const puddleDecalMat = new THREE.MeshPhysicalMaterial({
    map: puddleDecalTex,
    transparent: true,
    opacity: 0.72,
    roughness: 0.03,
    metalness: 0.72,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 2.1,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const puddleMatrices: THREE.Matrix4[] = [];
  const pDummy = new THREE.Object3D();
  const pStep = Math.max(10, Math.floor(track.samples.length / 42));
  for (let i = 0; i < track.samples.length; i += pStep) {
    const s = track.samples[i];
    if (s.zone === 'tunnel' || Math.abs(s.slope) > 0.038) continue;
    const pseudo = Math.sin(i * 12.9898) * 43758.5453;
    const r0 = pseudo - Math.floor(pseudo);
    const lat = (r0 - 0.5) * (track.roadWidth - 3.6);
    pDummy.position.set(s.x + s.nx * lat, sampleBankedRoadY(s, lat) + 0.052, s.z + s.nz * lat);
    pDummy.rotation.set(0, Math.atan2(s.tx, s.tz) + r0 * 0.8, 0);
    pDummy.scale.set(2.4 + r0 * 3.1, 1, 3.6 + (1 - r0) * 4.4);
    pDummy.updateMatrix();
    puddleMatrices.push(pDummy.matrix.clone());
  }
  if (puddleMatrices.length > 0) {
    const puddleInst = new THREE.InstancedMesh(puddleDecalGeo, puddleDecalMat, puddleMatrices.length);
    puddleMatrices.forEach((m, idx) => puddleInst.setMatrixAt(idx, m));
    puddleInst.instanceMatrix.needsUpdate = true;
    puddleInst.receiveShadow = true;
    puddleInst.computeBoundingSphere();
    group.add(puddleInst);
  }
  disposables.push(puddleDecalTex, puddleDecalGeo, puddleDecalMat);
  const runL = new THREE.Mesh(runLGeo, runoffMat);
  const runR = new THREE.Mesh(runRGeo, runoffMat);
  runL.receiveShadow = true;
  runR.receiveShadow = true;
  group.add(runL, runR);
  disposables.push(runoffMat, runLGeo, runRGeo);

  // Outer low sandstone kerb-wall along footpaths (bright warm tone, never dark flat walls)
  const wallMat = new THREE.MeshStandardMaterial({
    map: concretePbr.map,
    normalMap: concretePbr.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: concretePbr.roughnessMap,
    color: 0xe6dccb,
    roughness: 0.9,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const wallLGeo = buildWallGeometry(track.samples, -track.barrierOffset, -1.1, 0.78);
  const wallRGeo = buildWallGeometry(track.samples, track.barrierOffset, -1.1, 0.78);
  const wallL = new THREE.Mesh(wallLGeo, wallMat);
  const wallR = new THREE.Mesh(wallRGeo, wallMat);
  wallL.castShadow = true;
  wallR.castShadow = true;
  wallL.receiveShadow = true;
  wallR.receiveShadow = true;
  group.add(wallL, wallR);
  disposables.push(wallMat, wallLGeo, wallRGeo);

  // Sloped rocky embankments for elevated Highway & Mountain sections (never on Bridge)
  const embFilter = (s: FullTrackDef['samples'][number]) => s.zone === 'mountain' || s.zone === 'highway' || s.zone === 'tunnel';
  const embLGeo = buildEmbankmentGeometry(track.samples, -track.barrierOffset - 0.3, -1, embFilter);
  const embRGeo = buildEmbankmentGeometry(track.samples, track.barrierOffset + 0.3, 1, embFilter);
  const embL = new THREE.Mesh(embLGeo, rockRidgeMat);
  const embR = new THREE.Mesh(embRGeo, rockRidgeMat);
  embL.receiveShadow = true;
  embR.receiveShadow = true;
  group.add(embL, embR);
  disposables.push(embLGeo, embRGeo, mountainMat, rockRidgeMat);

  // Open-world street: racing start checkerboard, grid slots, gantry & checkpoint arches removed
  // so spawn area reads as a normal city road with lane markings, raised kerbs, and footpaths.

  // Boost pads aligned with 3D road slope
  const boostTex = createBoostPadTexture(maxAniso);
  const padGeo = new THREE.PlaneGeometry(4.6, 9.2);
  padGeo.rotateX(-Math.PI / 2);
  const padMat = new THREE.MeshBasicMaterial({
    map: boostTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  for (const pad of getBoostPadsWorld(track)) {
    const m = new THREE.Mesh(padGeo, padMat);
    m.position.set(pad.x, pad.y + 0.08, pad.z);
    m.rotation.order = 'YXZ';
    m.rotation.y = Math.atan2(pad.tx, pad.tz);
    m.rotation.x = -Math.atan(pad.slope);
    m.rotation.z = pad.bankAngle;
    group.add(m);
  }
  disposables.push(boostTex, padGeo, padMat);

  // Helper to ensure buildings/trees never overlap the road surface
  const isClearOfTrack = (x: number, z: number, minClearance: number): boolean => {
    for (let i = 0; i < track.samples.length; i += 3) {
      const s = track.samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      if (dx * dx + dz * dz < minClearance * minClearance) return false;
    }
    return true;
  };

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // =========================================================
  // 1. CITY CENTER: Curved chamfered & elliptical glass skyscrapers + LOD hero towers
  // =========================================================
  const bldgPbr = createBuildingPbrSet(maxAniso);
  const bgCurtainPbr = createGlassCurtainPbr(maxAniso, 919);
  const bldgGeo = createChamferedTowerGeo(0.2, 4);
  const bldgOvalGeo = createEllipticalTowerGeo(22, 0.86, 0.86);
  const bldgMat = new THREE.MeshPhysicalMaterial({
    map: bgCurtainPbr.map,
    normalMap: bgCurtainPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: bgCurtainPbr.roughnessMap,
    metalnessMap: bgCurtainPbr.metalnessMap,
    emissive: 0xffffff,
    emissiveMap: bgCurtainPbr.emissiveMap,
    emissiveIntensity: 0.35,
    roughness: 1.0,
    metalness: 0.88,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.5,
  });
  const bldgEntries: { x: number; z: number; sx: number; sy: number; sz: number; hex: number; oval: boolean }[] = [];
  const cityTints = [0xcbe2f8, 0xa8cae6, 0xd8e8f2, 0x98bdd8, 0xbad6ea];

  const targetBuildings = Math.floor(20 * densityScale);
  for (let i = 0; i < targetBuildings * 4 && bldgEntries.length < targetBuildings; i++) {
    const x = -280 + rand() * 560;
    const z = -125 + rand() * 520;
    if (x > 105 && z > 270) continue; // keep bay/river ghats water open
    if (x > 46 && x < 218 && z > -42 && z < 262) continue;
    if (x > -230 && x < -46 && z > 88 && z < 372) continue;
    if (x > -158 && x < -46 && z > -45 && z < 96) continue;
    if (isInExpandedCityFootprint(x, z, 28)) continue;
    if (!isClearOfTrack(x, z, track.barrierOffset + 46)) continue;
    const w = 16 + rand() * 22;
    const d = 16 + rand() * 22;
    const h = 32 + rand() * 92;
    bldgEntries.push({
      x,
      z,
      sx: w,
      sy: h,
      sz: d,
      hex: cityTints[Math.floor(rand() * cityTints.length)],
      oval: rand() < 0.5,
    });
  }

  const ovalList = bldgEntries.filter((b) => b.oval);
  const chamfList = bldgEntries.filter((b) => !b.oval);
  const mountBgTowers = (list: typeof bldgEntries, geo: THREE.BufferGeometry) => {
    if (list.length === 0) return;
    const im = new THREE.InstancedMesh(geo, bldgMat, list.length);
    im.castShadow = quality !== 'low';
    im.receiveShadow = true;
    list.forEach((b, idx) => {
      dummy.position.set(b.x, -0.3, b.z);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.updateMatrix();
      im.setMatrixAt(idx, dummy.matrix);
      color.setHex(b.hex);
      im.setColorAt(idx, color);
    });
    im.computeBoundingSphere();
    group.add(im);
  };
  mountBgTowers(ovalList, bldgOvalGeo);
  mountBgTowers(chamfList, bldgGeo);

  // Hero multi-tier curved Landmark Towers using THREE.LOD
  const spireMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.22, metalness: 0.82, envMapIntensity: 1.3 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
  const heroCoords: [number, number, number][] = [
    [-250, 42, 142],
    [258, 95, 136],
    [-255, 228, 126],
    [248, 220, 122],
  ];
  const lodBaseGeo = createEllipticalTowerGeo(22, 0.92, 0.92);
  const lodMidGeo = createEllipticalTowerGeo(20, 0.72, 0.72);
  const lodSpireGeo = new THREE.CylinderGeometry(0.32, 1.8, 30, 12);
  const lodBeaconGeo = new THREE.SphereGeometry(1.0, 10, 10);
  const lodSimpleGeo = createEllipticalTowerGeo(14, 0.85, 0.85);

  heroCoords.forEach(([hx, hz, hh]) => {
    const lod = new THREE.LOD();
    const high = new THREE.Group();
    const b1 = new THREE.Mesh(lodBaseGeo, bldgMat);
    b1.scale.set(26, hh * 0.65, 22);
    const b2 = new THREE.Mesh(lodMidGeo, bldgMat);
    b2.scale.set(19, hh * 0.35, 17);
    b2.position.y = hh * 0.65;
    const sp = new THREE.Mesh(lodSpireGeo, spireMat);
    sp.position.y = hh + 14;
    const bc = new THREE.Mesh(lodBeaconGeo, beaconMat);
    bc.position.y = hh + 29;
    high.add(b1, b2, sp, bc);

    const low = new THREE.Mesh(lodSimpleGeo, bldgMat);
    low.scale.set(24, hh, 20);

    lod.addLevel(high, 0);
    lod.addLevel(low, 380);
    lod.position.set(hx, 0, hz);
    group.add(lod);
  });
  disposables.push(bldgPbr, bgCurtainPbr, bldgGeo, bldgOvalGeo, bldgMat, spireMat, beaconMat, lodBaseGeo, lodMidGeo, lodSpireGeo, lodBeaconGeo, lodSimpleGeo);

  // Trackside Street Lights (Sleek tapered cylindrical poles + slim aero arms + LED heads)
  const poleGeo = new THREE.CylinderGeometry(0.14, 0.23, 10.5, 10);
  const armGeo = new THREE.CylinderGeometry(0.08, 0.11, 2.7, 8);
  armGeo.rotateZ(Math.PI / 2);
  const lampHeadGeo = new THREE.CylinderGeometry(0.45, 0.6, 0.24, 12);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x303846, roughness: 0.34, metalness: 0.78 });
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe6ba });

  const lampSamples: FullTrackDef['samples'] = [];
  for (let i = 0; i < track.samples.length; i += quality === 'low' ? 14 : 9) {
    const s = track.samples[i];
    if (s.zone === 'city' || s.zone === 'bridge' || s.zone === 'highway') {
      lampSamples.push(s);
    }
  }
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampSamples.length * 2);
  const arms = new THREE.InstancedMesh(armGeo, poleMat, lampSamples.length * 2);
  const heads = new THREE.InstancedMesh(lampHeadGeo, lampGlowMat, lampSamples.length * 2);

  let lIdx = 0;
  lampSamples.forEach((s) => {
    const yaw = Math.atan2(s.tx, s.tz);
    ([-1, 1] as const).forEach((side) => {
      const lx = s.x + s.nx * side * (track.barrierOffset + 1.1);
      const lz = s.z + s.nz * side * (track.barrierOffset + 1.1);
      dummy.position.set(lx, s.y + 5.25, lz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      poles.setMatrixAt(lIdx, dummy.matrix);

      dummy.position.set(lx - s.nx * side * 1.3, s.y + 10.35, lz - s.nz * side * 1.3);
      dummy.updateMatrix();
      arms.setMatrixAt(lIdx, dummy.matrix);

      dummy.position.set(lx - s.nx * side * 2.4, s.y + 10.18, lz - s.nz * side * 2.4);
      dummy.updateMatrix();
      heads.setMatrixAt(lIdx, dummy.matrix);
      addCylinderCollider(worldColliders, lx, lz, 0.24, s.y - 0.2, s.y + 10.4, 'pole');
      lIdx++;
    });
  });
  poles.computeBoundingSphere();
  arms.computeBoundingSphere();
  heads.computeBoundingSphere();
  group.add(poles, arms, heads);
  disposables.push(poleGeo, armGeo, lampHeadGeo, poleMat, lampGlowMat);

  // =========================================================
  // 1B. GPU-INSTANCED CATCH-FENCE POSTS & TOP RAIL AROUND CIRCUIT
  // =========================================================
  const fenceSamples: FullTrackDef['samples'] = [];
  for (let i = 0; i < track.samples.length; i += quality === 'low' ? 3 : 2) {
    const s = track.samples[i];
    if (s.zone === 'tunnel') continue;
    fenceSamples.push(s);
  }
  const fPostGeo = new THREE.BoxGeometry(0.18, 2.35, 0.18);
  const fPostMat = new THREE.MeshStandardMaterial({ color: 0x3f4754, roughness: 0.48, metalness: 0.72 });
  const fencePosts = new THREE.InstancedMesh(fPostGeo, fPostMat, fenceSamples.length * 2);
  const fRailGeo = new THREE.BoxGeometry(0.12, 0.12, 1);
  const fenceRails = new THREE.InstancedMesh(fRailGeo, fPostMat, fenceSamples.length * 2);
  let fpIdx = 0;
  fenceSamples.forEach((s) => {
    const yaw = Math.atan2(s.tx, s.tz);
    ([-1, 1] as const).forEach((side) => {
      const fx = s.x + s.nx * side * (track.barrierOffset + 0.08);
      const fz = s.z + s.nz * side * (track.barrierOffset + 0.08);
      if (isPointInJunctionOpening(fx, fz, 1.5)) return;
      const by = sampleBankedRoadY(s, side * track.barrierOffset);
      dummy.position.set(fx, by + 2.55, fz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      fencePosts.setMatrixAt(fpIdx, dummy.matrix);

      dummy.position.set(fx, by + 3.65, fz);
      dummy.scale.set(1, 1, quality === 'low' ? 14.5 : 9.8);
      dummy.updateMatrix();
      fenceRails.setMatrixAt(fpIdx, dummy.matrix);
      const railHalfLen = quality === 'low' ? 7.2 : 4.9;
      addBoxCollider(
        worldColliders,
        fx,
        fz,
        0.34,
        railHalfLen,
        yaw,
        by - 1.0,
        by + 2.8,
        s.zone === 'bridge' ? 'water_edge' : 'barrier',
      );
      fpIdx++;
    });
  });
  fencePosts.count = fpIdx;
  fenceRails.count = fpIdx;
  fencePosts.computeBoundingSphere();
  fenceRails.computeBoundingSphere();
  group.add(fencePosts, fenceRails);
  disposables.push(fPostGeo, fRailGeo, fPostMat);

  // =========================================================
  // 1C. MODERN COASTAL MID-RISE BOULEVARD BLOCKS (Chamfered PBR, zero square voxels)
  // =========================================================
  const cityFacadePbr = createModernFacadePbr(maxAniso, '#e7ded2', '#f3ede2', 777, true);
  const cityBodyGeo = createChamferedTowerGeo(0.14, 4);
  const cityParapetGeo = createChamferedTowerGeo(0.16, 3);
  const cityBalconyGeo = createChamferedTowerGeo(0.24, 3);
  const cityAwningGeo = createChamferedTowerGeo(0.2, 2);
  const cityPentGeo = createChamferedTowerGeo(0.18, 3);
  const cityTankGeo = new THREE.CylinderGeometry(0.76, 0.76, 1.45, 14);
  const cityGlowWinGeo = new THREE.PlaneGeometry(1.85, 1.45);

  const cityBodyMat = new THREE.MeshStandardMaterial({
    map: cityFacadePbr.map,
    normalMap: cityFacadePbr.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: cityFacadePbr.roughnessMap,
    emissive: 0xffffff,
    emissiveMap: cityFacadePbr.emissiveMap,
    emissiveIntensity: 0.34,
    roughness: 1.0,
    metalness: 0.08,
    envMapIntensity: 0.9,
  });
  const cityParapetMat = new THREE.MeshStandardMaterial({
    color: 0xd8d0c4,
    roughness: 0.78,
    metalness: 0.06,
  });
  const cityBalconyMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    roughness: 0.14,
    metalness: 0.35,
    clearcoat: 0.9,
    envMapIntensity: 1.25,
  });
  const cityAwningMat = new THREE.MeshStandardMaterial({
    roughness: 0.84,
    metalness: 0.03,
  });
  const cityPentMat = new THREE.MeshStandardMaterial({
    color: 0xc5ccd6,
    roughness: 0.64,
    metalness: 0.22,
  });
  const cityTankMat = new THREE.MeshStandardMaterial({
    roughness: 0.42,
    metalness: 0.28,
  });
  const cityGlowWinMat = new THREE.MeshStandardMaterial({
    color: 0x2a3b4f,
    emissive: 0xffd082,
    emissiveIntensity: 0.38,
    roughness: 0.12,
    metalness: 0.68,
  });

  // Precompute downtown skybridge tower positions so mid-rise blocks never clip into them
  const skybridgeTowerCenters: { x: number; z: number; r: number }[] = [];
  [0.048, 0.082, 0.118].forEach((bt) => {
    const bs = track.samples[Math.floor(bt * track.samples.length) % track.samples.length];
    skybridgeTowerCenters.push(
      { x: bs.x - bs.nx * 48, z: bs.z - bs.nz * 48, r: 16 },
      { x: bs.x + bs.nx * 48, z: bs.z + bs.nz * 48, r: 16 },
    );
  });

  const cityWallPalette = [
    0xf1dfd0, 0xe8b58a, 0xd9c2a3, 0xc7d3dc, 0xd4a58a,
    0x8eb8b0, 0xe5cf96, 0xc98d88, 0xb8c8b4, 0xd8c8b2,
    0xa9bfd4, 0xddb48a,
  ];
  const cityAwningPalette = [0xdc2626, 0x0284c7, 0xd97706, 0x059669, 0xbe185d, 0x4338ca];
  const cityTankPalette = [0x1e293b, 0x1d4ed8, 0x0f172a, 0xd97706, 0x334155];

  interface CityBlockEntry {
    x: number;
    y: number;
    z: number;
    rotY: number;
    w: number;
    d: number;
    h: number;
    hex: number;
    awningHex: number;
    side: 1 | -1;
    nx: number;
    nz: number;
    tx: number;
    tz: number;
  }

  const cityBlocks: CityBlockEntry[] = [];
  const blockClearCheck = (bx: number, bz: number, pad: number): boolean => {
    // Keep road, footpaths & front-row bazaar shops completely clear
    if (!isClearOfTrack(bx, bz, track.barrierOffset + 19.2 + pad * 0.45)) return false;
    // Keep expanded cross-avenues & intersection mouths clear
    if (isPointInJunctionOpening(bx, bz, pad * 0.65 + 4)) return false;
    if (isInExpandedCityFootprint(bx, bz, pad * 0.4)) return false;
    // Keep skybridge tower footprints clear
    for (let k = 0; k < skybridgeTowerCenters.length; k++) {
      const tc = skybridgeTowerCenters[k];
      const dx = bx - tc.x;
      const dz = bz - tc.z;
      const minD = tc.r + pad * 0.55;
      if (dx * dx + dz * dz < minD * minD) return false;
    }
    // Keep city blocks from overlapping each other
    for (let k = 0; k < cityBlocks.length; k++) {
      const o = cityBlocks[k];
      const dx = bx - o.x;
      const dz = bz - o.z;
      const minD = Math.max(o.w, o.d) * 0.46 + pad * 0.46 + 1.4;
      if (dx * dx + dz * dz < minD * minD) return false;
    }
    return true;
  };

  // Fill the 6 former grandstand corridors + continuous city boulevard skyline behind the front shops
  const cityCorridors: { startFrac: number; endFrac: number; sides: (1 | -1)[] }[] = [
    { startFrac: 0.925, endFrac: 0.999, sides: [-1, 1] },
    { startFrac: 0.0, endFrac: 0.08, sides: [-1, 1] },
    { startFrac: 0.114, endFrac: 0.195, sides: [-1, 1] },
  ];

  const rowStep = quality === 'low' ? 7 : quality === 'medium' ? 5 : 4;
  cityCorridors.forEach((cor) => {
    const startI = Math.floor(cor.startFrac * track.samples.length);
    const endI = Math.floor(cor.endFrac * track.samples.length);
    for (let i = startI; i < endI; i += rowStep) {
      const s = track.samples[i % track.samples.length];
      if (s.zone !== 'city') continue;
      const yaw = Math.atan2(s.tx, s.tz);
      const baseY = Math.min(sampleBankedRoadY(s, -track.barrierOffset), sampleBankedRoadY(s, track.barrierOffset));

      cor.sides.forEach((side) => {
        // Row 2: mid-rise apartments & commercial blocks directly behind front bazaar shops
        const rows = quality === 'low' ? [0] : [0, 1];
        rows.forEach((rowIdx) => {
          if (rowIdx === 1 && rand() < 0.35) return;
          const w = 13.5 + rand() * 7.5;
          const d = 11.5 + rand() * 5.5;
          const storeys = rowIdx === 0 ? 3 + Math.floor(rand() * 3) : 5 + Math.floor(rand() * 4);
          const h = storeys * (3.7 + rand() * 0.45);
          const lat = side * (track.barrierOffset + 20.5 + d * 0.5 + rowIdx * 17.5 + rand() * 2.5);
          const bx = s.x + s.nx * lat;
          const bz = s.z + s.nz * lat;
          const pad = Math.hypot(w, d) * 0.5;
          if (!blockClearCheck(bx, bz, pad)) return;

          cityBlocks.push({
            x: bx,
            y: baseY,
            z: bz,
            rotY: yaw + (rand() - 0.5) * 0.04,
            w,
            d,
            h,
            hex: cityWallPalette[Math.floor(rand() * cityWallPalette.length)],
            awningHex: cityAwningPalette[Math.floor(rand() * cityAwningPalette.length)],
            side,
            nx: s.nx,
            nz: s.nz,
            tx: s.tx,
            tz: s.tz,
          });
        });
      });
    }
  });

  if (cityBlocks.length > 0) {
    const cityBodyMesh = new THREE.InstancedMesh(cityBodyGeo, cityBodyMat, cityBlocks.length);
    cityBodyMesh.castShadow = quality !== 'low';
    cityBodyMesh.receiveShadow = true;

    const cityParapetMesh = new THREE.InstancedMesh(cityParapetGeo, cityParapetMat, cityBlocks.length);
    cityParapetMesh.receiveShadow = true;

    const cityPentMesh = new THREE.InstancedMesh(cityPentGeo, cityPentMat, cityBlocks.length);
    const cityTankMesh = new THREE.InstancedMesh(cityTankGeo, cityTankMat, cityBlocks.length);
    const cityAwningMesh = new THREE.InstancedMesh(cityAwningGeo, cityAwningMat, cityBlocks.length);

    const balMatrices: THREE.Matrix4[] = [];
    const winMatrices: THREE.Matrix4[] = [];
    const winColors: number[] = [];

    cityBlocks.forEach((b, i) => {
      // Main chamfered building mass (pivot at ground Y=0!)
      dummy.position.set(b.x, b.y - 0.3, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(b.d, b.h, b.w);
      dummy.updateMatrix();
      cityBodyMesh.setMatrixAt(i, dummy.matrix);
      color.setHex(b.hex);
      cityBodyMesh.setColorAt(i, color);

      // Solid JoltPhysics collider matching world box dimensions
      addBoxCollider(worldColliders, b.x, b.z, b.d * 0.5, b.w * 0.5, b.rotY, b.y - 0.4, b.y + b.h, 'building');

      // Sculpted overhanging cornice crown rim
      dummy.position.set(b.x, b.y + b.h - 0.3, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(b.d + 0.85, 0.72, b.w + 0.85);
      dummy.updateMatrix();
      cityParapetMesh.setMatrixAt(i, dummy.matrix);

      // Rooftop glass penthouse / stairwell pavilion
      const pw = b.w * (0.34 + rand() * 0.14);
      const pd = b.d * (0.34 + rand() * 0.14);
      const ph = 2.6 + rand() * 1.4;
      dummy.position.set(
        b.x + (rand() - 0.5) * b.d * 0.22,
        b.y + b.h + 0.35,
        b.z + (rand() - 0.5) * b.w * 0.22,
      );
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(pd, ph, pw);
      dummy.updateMatrix();
      cityPentMesh.setMatrixAt(i, dummy.matrix);

      // Smooth cylindrical rooftop water tank
      dummy.position.set(
        b.x - b.nx * b.side * b.d * 0.18 + (rand() - 0.5) * 3.0,
        b.y + b.h + 1.0,
        b.z - b.nz * b.side * b.d * 0.18 + (rand() - 0.5) * 3.0,
      );
      dummy.rotation.set(0, 0, 0);
      const tScale = 0.8 + rand() * 0.4;
      dummy.scale.set(tScale, tScale, tScale);
      dummy.updateMatrix();
      cityTankMesh.setMatrixAt(i, dummy.matrix);
      color.setHex(cityTankPalette[Math.floor(rand() * cityTankPalette.length)]);
      cityTankMesh.setColorAt(i, color);

      // Road-facing sleek chamfered canopy above ground floor
      const faceYaw = Math.atan2(-b.side * b.nx, -b.side * b.nz);
      const faceDist = b.d * 0.5 + 0.62;
      dummy.position.set(b.x - b.nx * b.side * faceDist, b.y + 3.85, b.z - b.nz * b.side * faceDist);
      dummy.rotation.set(0, b.rotY, b.side > 0 ? -0.18 : 0.18);
      dummy.scale.set(1.4, 0.18, Math.max(4.0, b.w * 0.82));
      dummy.updateMatrix();
      cityAwningMesh.setMatrixAt(i, dummy.matrix);
      color.setHex(b.awningHex);
      cityAwningMesh.setColorAt(i, color);

      // Projecting glass-railing balconies & warm night-lit window panels
      const floorCount = Math.min(5, Math.floor((b.h - 4.2) / 3.8));
      const colsPerFloor = quality === 'low' ? 1 : 2;
      for (let f = 0; f < floorCount; f++) {
        const fy = b.y + 5.6 + f * 3.8;
        if (f < 4 && (f + i) % 2 === 0) {
          const bDist = b.d * 0.5 + 0.42;
          dummy.position.set(
            b.x - b.nx * b.side * bDist + b.tx * ((f % 2 === 0 ? -1 : 1) * b.w * 0.16),
            fy - 1.0,
            b.z - b.nz * b.side * bDist + b.tz * ((f % 2 === 0 ? -1 : 1) * b.w * 0.16),
          );
          dummy.rotation.set(0, b.rotY, 0);
          dummy.scale.set(1.25, 0.92, 3.8);
          dummy.updateMatrix();
          balMatrices.push(dummy.matrix.clone());
        }
        for (let c = 0; c < colsPerFloor; c++) {
          if (rand() < 0.36) continue;
          const lateralAlongFace = colsPerFloor === 1 ? 0 : (c === 0 ? -1 : 1) * b.w * 0.22;
          const wDist = b.d * 0.5 + 0.08;
          dummy.position.set(
            b.x - b.nx * b.side * wDist + b.tx * lateralAlongFace,
            fy,
            b.z - b.nz * b.side * wDist + b.tz * lateralAlongFace,
          );
          dummy.rotation.set(0, faceYaw, 0);
          dummy.scale.set(0.85 + rand() * 0.35, 0.85 + rand() * 0.22, 1);
          dummy.updateMatrix();
          winMatrices.push(dummy.matrix.clone());
          winColors.push(rand() < 0.72 ? 0xffd28a : 0xfff0c2);
        }
      }
    });

    cityBodyMesh.computeBoundingSphere();
    cityParapetMesh.computeBoundingSphere();
    cityPentMesh.computeBoundingSphere();
    cityTankMesh.computeBoundingSphere();
    cityAwningMesh.computeBoundingSphere();
    group.add(cityBodyMesh, cityParapetMesh, cityPentMesh, cityTankMesh, cityAwningMesh);

    if (balMatrices.length > 0) {
      const cityBalconyMesh = new THREE.InstancedMesh(cityBalconyGeo, cityBalconyMat, balMatrices.length);
      balMatrices.forEach((m, idx) => cityBalconyMesh.setMatrixAt(idx, m));
      cityBalconyMesh.computeBoundingSphere();
      group.add(cityBalconyMesh);
    }

    if (winMatrices.length > 0) {
      const cityGlowWinMesh = new THREE.InstancedMesh(cityGlowWinGeo, cityGlowWinMat, winMatrices.length);
      winMatrices.forEach((m, idx) => {
        cityGlowWinMesh.setMatrixAt(idx, m);
        color.setHex(winColors[idx]);
        cityGlowWinMesh.setColorAt(idx, color);
      });
      cityGlowWinMesh.computeBoundingSphere();
      group.add(cityGlowWinMesh);
    }
  }

  disposables.push(
    cityFacadePbr,
    cityBodyGeo,
    cityParapetGeo,
    cityBalconyGeo,
    cityAwningGeo,
    cityPentGeo,
    cityTankGeo,
    cityGlowWinGeo,
    cityBodyMat,
    cityParapetMat,
    cityBalconyMat,
    cityAwningMat,
    cityPentMat,
    cityTankMat,
    cityGlowWinMat,
  );

  // =========================================================
  // 1D. MADE-UP MOTORSPORT SPONSOR BILLBOARDS (Canvas Textures)
  // =========================================================
  const sponsorBoardGeo = new THREE.BoxGeometry(10.5, 2.6, 0.32);
  const sponsorPostGeo = new THREE.BoxGeometry(0.28, 3.0, 0.28);
  const sponsorMats = Array.from({ length: 6 }, (_, i) => {
    const tex = createSponsorBoardTexture(i, maxAniso);
    disposables.push(tex);
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.14 });
    disposables.push(m);
    return m;
  });
  const sPostMat = new THREE.MeshStandardMaterial({ color: 0x262e3a, roughness: 0.5, metalness: 0.65 });
  disposables.push(sponsorBoardGeo, sponsorPostGeo, sPostMat);

  let boardCount = 0;
  for (let i = 0; i < track.samples.length; i += 14) {
    const s = track.samples[i];
    if (s.zone === 'tunnel' || s.zone === 'bridge') continue;
    const side: 1 | -1 = boardCount % 2 === 0 ? -1 : 1;
    const bMat = sponsorMats[boardCount % sponsorMats.length];
    const yaw = Math.atan2(s.tx, s.tz) + Math.PI * 0.5;
    const bx = s.x + s.nx * side * (track.barrierOffset + 1.35);
    const bz = s.z + s.nz * side * (track.barrierOffset + 1.35);
    const by = sampleBankedRoadY(s, side * track.barrierOffset);

    const board = new THREE.Mesh(sponsorBoardGeo, bMat);
    board.position.set(bx, by + 2.95, bz);
    board.rotation.y = yaw;
    board.castShadow = quality !== 'low';
    group.add(board);

    const p1x = bx - s.tx * 3.6;
    const p1z = bz - s.tz * 3.6;
    const p2x = bx + s.tx * 3.6;
    const p2z = bz + s.tz * 3.6;
    const p1 = new THREE.Mesh(sponsorPostGeo, sPostMat);
    p1.position.set(p1x, by + 1.5, p1z);
    const p2 = new THREE.Mesh(sponsorPostGeo, sPostMat);
    p2.position.set(p2x, by + 1.5, p2z);
    group.add(p1, p2);
    addCylinderCollider(worldColliders, p1x, p1z, 0.26, by - 0.2, by + 4.3, 'pillar');
    addCylinderCollider(worldColliders, p2x, p2z, 0.26, by - 0.2, by + 4.3, 'pillar');
    boardCount++;
  }

  // =========================================================
  // 2. BAY BRIDGE: Suspension towers, sweeping main cables, vertical hangers & piers
  // =========================================================
  const bridgeMat = new THREE.MeshStandardMaterial({ color: 0xdfe4ea, roughness: 0.52, metalness: 0.25 });
  const cableMat = new THREE.MeshStandardMaterial({ color: 0xb92b27, roughness: 0.42, metalness: 0.55 });
  const steelCableMat = new THREE.MeshStandardMaterial({ color: 0x454d59, roughness: 0.35, metalness: 0.8 });

  const bridgeIndices = track.samples
    .map((s, idx) => (s.zone === 'bridge' ? idx : -1))
    .filter((idx) => idx >= 0);

  if (bridgeIndices.length > 10) {
    // Concrete piers dropping from roadbed slab down beneath water
    const pierGeo = new THREE.BoxGeometry(3.8, 1, 3.8);
    const pierList: FullTrackDef['samples'] = [];
    for (let k = 0; k < bridgeIndices.length; k += 12) {
      pierList.push(track.samples[bridgeIndices[k]]);
    }
    const piers = new THREE.InstancedMesh(pierGeo, bridgeMat, pierList.length * 2);
    let pIdx = 0;
    pierList.forEach((s) => {
      const h = Math.max(2, s.y + 1.5);
      ([-1, 1] as const).forEach((side) => {
        dummy.position.set(
          s.x + s.nx * side * (hw + 0.5),
          s.y - 1.1 - h * 0.5,
          s.z + s.nz * side * (hw + 0.5),
        );
        dummy.rotation.set(0, Math.atan2(s.tx, s.tz), 0);
        dummy.scale.set(1, h, 1);
        dummy.updateMatrix();
        piers.setMatrixAt(pIdx++, dummy.matrix);
        const pierX = s.x + s.nx * side * (hw + 0.5);
        const pierZ = s.z + s.nz * side * (hw + 0.5);
        addBoxCollider(worldColliders, pierX, pierZ, 1.95, 1.95, Math.atan2(s.tx, s.tz), s.y - 1.1 - h, s.y - 0.9, 'bridge_pier');
      });
    });
    piers.computeBoundingSphere();
    group.add(piers);
    disposables.push(pierGeo);

    // Twin suspension H-frame towers
    const towerIdxs = [
      bridgeIndices[Math.floor(bridgeIndices.length * 0.25)],
      bridgeIndices[Math.floor(bridgeIndices.length * 0.75)],
    ];
    const towerLegGeo = new THREE.BoxGeometry(3.6, 56, 3.8);
    const towerCrossGeo = new THREE.BoxGeometry(track.barrierOffset * 2 + 5, 3.2, 2.8);
    const towerTopsL: THREE.Vector3[] = [];
    const towerTopsR: THREE.Vector3[] = [];

    towerIdxs.forEach((tIdx) => {
      const s = track.samples[tIdx];
      const tower = new THREE.Group();
      tower.position.set(s.x, 0, s.z);
      tower.rotation.y = Math.atan2(s.tx, s.tz);
      const legL = new THREE.Mesh(towerLegGeo, cableMat);
      legL.position.set(-track.barrierOffset - 1.8, 28, 0);
      const legR = new THREE.Mesh(towerLegGeo, cableMat);
      legR.position.set(track.barrierOffset + 1.8, 28, 0);
      const c1 = new THREE.Mesh(towerCrossGeo, cableMat);
      c1.position.set(0, 36, 0);
      const c2 = new THREE.Mesh(towerCrossGeo, cableMat);
      c2.position.set(0, 52, 0);
      legL.castShadow = true;
      legR.castShadow = true;
      tower.add(legL, legR, c1, c2);
      group.add(tower);

      const off = track.barrierOffset + 1.8;
      towerTopsL.push(new THREE.Vector3(s.x - s.nx * off, 54, s.z - s.nz * off));
      towerTopsR.push(new THREE.Vector3(s.x + s.nx * off, 54, s.z + s.nz * off));
      // Twin suspension tower leg colliders (road middle wide open!)
      const tyaw = Math.atan2(s.tx, s.tz);
      addLocalBoxCollider(worldColliders, s.x, s.z, tyaw, -off, 0, 1.9, 2.0, 0, 0, 56, 'pillar');
      addLocalBoxCollider(worldColliders, s.x, s.z, tyaw, off, 0, 1.9, 2.0, 0, 0, 56, 'pillar');
    });
    disposables.push(towerLegGeo, towerCrossGeo);

    // Sweeping catenary main cables along both sides of the bridge
    const bStart = track.samples[bridgeIndices[0]];
    const bEnd = track.samples[bridgeIndices[bridgeIndices.length - 1]];
    const bMid = track.samples[bridgeIndices[Math.floor(bridgeIndices.length * 0.5)]];
    const off = track.barrierOffset + 1.8;

    const buildMainCable = (sideSign: 1 | -1, tops: THREE.Vector3[]) => {
      const pts = [
        new THREE.Vector3(bStart.x + bStart.nx * sideSign * off, bStart.y + 2, bStart.z + bStart.nz * sideSign * off),
        tops[0],
        new THREE.Vector3(bMid.x + bMid.nx * sideSign * off, bMid.y + 7, bMid.z + bMid.nz * sideSign * off),
        tops[1],
        new THREE.Vector3(bEnd.x + bEnd.nx * sideSign * off, bEnd.y + 2, bEnd.z + bEnd.nz * sideSign * off),
      ];
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 52, 0.55, 6, false);
      const cableMesh = new THREE.Mesh(tubeGeo, steelCableMat);
      group.add(cableMesh);
      disposables.push(tubeGeo);
      return curve;
    };

    const curveL = buildMainCable(-1, towerTopsL);
    const curveR = buildMainCable(1, towerTopsR);

    // Vertical suspender hanger cables (InstancedMesh)
    const hangerGeo = new THREE.CylinderGeometry(0.11, 0.11, 1, 4);
    const hangerCount = 34;
    const hangers = new THREE.InstancedMesh(hangerGeo, steelCableMat, hangerCount * 2);
    let hIdx = 0;
    for (let i = 1; i < hangerCount; i++) {
      const u = i / hangerCount;
      const sample = track.samples[bridgeIndices[Math.floor(u * (bridgeIndices.length - 1))]];
      const pL = curveL.getPoint(u);
      const pR = curveR.getPoint(u);

      const lenL = Math.max(1, pL.y - sample.y);
      dummy.position.set(pL.x, sample.y + lenL * 0.5, pL.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, lenL, 1);
      dummy.updateMatrix();
      hangers.setMatrixAt(hIdx++, dummy.matrix);

      const lenR = Math.max(1, pR.y - sample.y);
      dummy.position.set(pR.x, sample.y + lenR * 0.5, pR.z);
      dummy.scale.set(1, lenR, 1);
      dummy.updateMatrix();
      hangers.setMatrixAt(hIdx++, dummy.matrix);
    }
    hangers.count = hIdx;
    hangers.computeBoundingSphere();
    group.add(hangers);
    disposables.push(hangerGeo);
  }
  disposables.push(bridgeMat, cableMat, steelCableMat);

  // =========================================================
  // 3. HIGHWAY: Chevron curve warning boards & overhead sign gantries
  // =========================================================
  const chevronGeo = new THREE.BoxGeometry(1.8, 2.2, 0.25);
  const chevronMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45 });
  const chevronPts = track.samples.filter((s, i) => (s.zone === 'highway' || s.zone === 'mountain') && Math.abs(s.curvature) > 0.045 && i % 4 === 0);
  if (chevronPts.length > 0) {
    const chevrons = new THREE.InstancedMesh(chevronGeo, chevronMat, chevronPts.length);
    chevronPts.forEach((s, idx) => {
      const outside = s.curvature > 0 ? -1 : 1;
      dummy.position.set(
        s.x + s.nx * outside * (track.barrierOffset + 1.0),
        s.y + 1.65,
        s.z + s.nz * outside * (track.barrierOffset + 1.0),
      );
      dummy.rotation.set(0, Math.atan2(s.tx, s.tz), 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      chevrons.setMatrixAt(idx, dummy.matrix);
      addCylinderCollider(
        worldColliders,
        s.x + s.nx * outside * (track.barrierOffset + 1.0),
        s.z + s.nz * outside * (track.barrierOffset + 1.0),
        0.35,
        s.y - 0.2,
        s.y + 3.0,
        'pole',
      );
    });
    chevrons.computeBoundingSphere();
    group.add(chevrons);
  }
  disposables.push(chevronGeo, chevronMat);

  // =========================================================
  // 4. DISTANT MOUNTAIN RANGE (relocated far north/east away from main city basin)
  // =========================================================
  const peakGeo = new THREE.ConeGeometry(1, 1, 16);
  const peakCount = 28;
  const peaks = new THREE.InstancedMesh(peakGeo, mountainMat, peakCount);
  for (let i = 0; i < peakCount; i++) {
    const px = 180 + rand() * 740;
    const pz = -780 + rand() * 200;
    const rad = 64 + rand() * 88;
    const ph = 70 + rand() * 130;
    if (!isClearOfTrack(px, pz, rad * 0.72)) {
      dummy.position.set(px, -200, pz);
      dummy.scale.setScalar(0.01);
    } else {
      dummy.position.set(px, ph * 0.42 - 2, pz);
      dummy.scale.set(rad, ph, rad * (0.82 + rand() * 0.36));
    }
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.updateMatrix();
    peaks.setMatrixAt(i, dummy.matrix);
    color.setHSL(0.28 + (rand() - 0.5) * 0.08, 0.14, 0.28 + rand() * 0.12);
    peaks.setColorAt(i, color);
  }
  peaks.computeBoundingSphere();
  group.add(peaks);
  disposables.push(peakGeo);

  // Boulders lining distant mountain pass — smooth organic subdivided rock geometry (outside main city)
  const rockGeo = createOrganicBoulderGeo(77);
  rockGeo.scale(2.5, 2.5, 2.5);
  const boulderTarget = Math.floor(95 * densityScale);
  const boulderPts = poissonDisc2D(180, 740, -640, -340, 26, rand, 18, boulderTarget * 2);
  const rockList: [number, number, number, number][] = [];
  for (const pt of boulderPts) {
    if (rockList.length >= boulderTarget) break;
    if (!isClearOfTrack(pt.x, pt.z, track.barrierOffset + 12)) continue;
    const hInfo = evaluateTerrainHeightAt(pt.x, pt.z);
    if (hInfo.waterMask > 0.35) continue;
    rockList.push([pt.x, hInfo.height, pt.z, 0.8 + rand() * 1.9]);
  }
  const rocks = new THREE.InstancedMesh(rockGeo, rockRidgeMat, rockList.length);
  rockList.forEach(([x, gy, z, sc], idx) => {
    dummy.position.set(x, gy + sc * 0.55, z);
    dummy.scale.set(sc * 1.3, sc * 0.8, sc);
    dummy.rotation.set(rand() * 0.5, rand() * Math.PI, rand() * 0.5);
    dummy.updateMatrix();
    rocks.setMatrixAt(idx, dummy.matrix);
  });
  rocks.computeBoundingSphere();
  group.add(rocks);
  disposables.push(rockGeo);

  // Multi-tiered pine & alpha-tested botanical broadleaf neem/banyan trees (no icosahedron balls!)
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.48, 4.0, 8);
  const foliageGeo = new THREE.ConeGeometry(2.8, 6.2, 10);
  const foliageTopGeo = new THREE.ConeGeometry(1.9, 5.2, 10);
  const neemCrownGeo = createLeafCanopyCardGeo();
  neemCrownGeo.scale(2.8, 2.3, 2.8);
  const neemLeafTex = createLeafClusterTexture(maxAniso, 613);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3525, roughness: 0.94 });
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  const neemLeafMat = new THREE.MeshStandardMaterial({
    map: neemLeafTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.78,
  });
  applyWindShadeToMaterial(foliageMat, windUniforms, {
    cacheKey: 'alpine-foliage-wind-v2',
    heightMax: 5.2,
    swayAmp: 0.44,
    withDistanceCull: false,
  });
  applyWindShadeToMaterial(neemLeafMat, windUniforms, {
    cacheKey: 'neem-leaf-wind-v1',
    heightMax: 6.2,
    swayAmp: 0.36,
    withDistanceCull: false,
  });
  disposables.push(neemLeafTex, neemLeafMat);

  const treeTarget = quality === 'low' ? 460 : quality === 'medium' ? 840 : quality === 'high' ? 1150 : 1480;
  const treeCandidates = poissonDisc2D(-260, 820, -600, 380, 14, rand, 20, treeTarget * 3);
  const treeCoords: [number, number, number, number, boolean][] = [];
  for (const pt of treeCandidates) {
    if (treeCoords.length >= treeTarget) break;
    if (pt.z > 270 && pt.x > 60) continue; // keep bay water clear
    if (pt.x > -155 && pt.x < 145 && pt.z > -70 && pt.z < 330) continue; // keep city downtown clear
    if (!isClearOfTrack(pt.x, pt.z, track.barrierOffset + 12)) continue;
    const hInfo = evaluateTerrainHeightAt(pt.x, pt.z);
    if (hInfo.height < -0.4 || hInfo.waterMask > 0.28) continue;
    const isNeem = hInfo.height < 14 && rand() < 0.58;
    treeCoords.push([pt.x, hInfo.height, pt.z, 0.85 + rand() * 0.95, isNeem]);
  }
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  const pineList = treeCoords.filter((t) => !t[4]);
  const neemList = treeCoords.filter((t) => t[4]);
  const foliage = new THREE.InstancedMesh(foliageGeo, foliageMat, Math.max(1, pineList.length));
  const foliageTop = new THREE.InstancedMesh(foliageTopGeo, foliageMat, Math.max(1, pineList.length));
  const neemCrowns = new THREE.InstancedMesh(neemCrownGeo, neemLeafMat, Math.max(1, neemList.length));
  let pIdx = 0;
  let nIdx = 0;
  treeCoords.forEach(([x, gy, z, sc, isNeem], idx) => {
    const yaw = rand() * Math.PI * 2;
    dummy.position.set(x, gy + 2.0 * sc, z);
    dummy.scale.setScalar(sc);
    dummy.rotation.set(0, yaw, 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(idx, dummy.matrix);
    addCylinderCollider(worldColliders, x, z, 0.48 * sc, gy - 0.2, gy + 4.4 * sc, 'tree');

    if (isNeem) {
      dummy.position.set(x, gy + 5.2 * sc, z);
      dummy.scale.set(sc * (0.95 + rand() * 0.35), sc * (0.85 + rand() * 0.25), sc * (0.95 + rand() * 0.35));
      dummy.updateMatrix();
      neemCrowns.setMatrixAt(nIdx, dummy.matrix);
      color.setHSL(0.26 + (rand() - 0.5) * 0.05, 0.32 + rand() * 0.14, 0.54 + rand() * 0.16);
      neemCrowns.setColorAt(nIdx, color);
      nIdx++;
    } else {
      dummy.position.set(x, gy + 5.4 * sc, z);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      foliage.setMatrixAt(pIdx, dummy.matrix);
      color.setHSL(0.30 + (rand() - 0.5) * 0.05, 0.35, 0.18 + rand() * 0.1);
      foliage.setColorAt(pIdx, color);

      dummy.position.set(x, gy + 8.6 * sc, z);
      dummy.scale.setScalar(sc * 0.96);
      dummy.updateMatrix();
      foliageTop.setMatrixAt(pIdx, dummy.matrix);
      color.setHSL(0.31 + (rand() - 0.5) * 0.05, 0.34, 0.22 + rand() * 0.1);
      foliageTop.setColorAt(pIdx, color);
      pIdx++;
    }
  });
  foliage.count = pIdx;
  foliageTop.count = pIdx;
  neemCrowns.count = nIdx;
  trunks.computeBoundingSphere();
  foliage.computeBoundingSphere();
  foliageTop.computeBoundingSphere();
  neemCrowns.computeBoundingSphere();
  group.add(trunks, foliage, foliageTop, neemCrowns);
  disposables.push(trunkGeo, foliageGeo, foliageTopGeo, neemCrownGeo, trunkMat, foliageMat);

  // =========================================================
  // 5. RIDGE TUNNEL: Enclosed concrete vault, rocky exterior overburden & warm ceiling lights
  // =========================================================
  const tunnelStart = Math.floor(0.81 * track.samples.length);
  const tunnelEnd = Math.floor(0.92 * track.samples.length);
  const innerVaultGeo = buildTunnelVault(track.samples, tunnelStart, tunnelEnd, track.barrierOffset + 0.6, 0.78, 12, true);
  const innerVaultMat = new THREE.MeshStandardMaterial({
    map: concretePbr.map,
    normalMap: concretePbr.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: concretePbr.roughnessMap,
    aoMap: concretePbr.aoMap,
    aoMapIntensity: 0.9,
    color: 0x6f757e,
    roughness: 1.0,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const innerVault = new THREE.Mesh(innerVaultGeo, innerVaultMat);
  group.add(innerVault);

  // Outer rocky ridge cap shell encapsulating the tunnel from the outside
  const outerRidgeGeo = buildTunnelVault(track.samples, tunnelStart + 1, tunnelEnd - 1, track.barrierOffset + 14.5, 1.35, 10, false);
  const outerRidge = new THREE.Mesh(outerRidgeGeo, rockRidgeMat);
  outerRidge.receiveShadow = true;
  outerRidge.castShadow = quality !== 'low';
  group.add(outerRidge);

  // Portal arch frames at tunnel entry and exit
  const portalGeo = new THREE.TorusGeometry(track.barrierOffset + 0.8, 2.2, 8, 20, Math.PI);
  const portalMat = new THREE.MeshStandardMaterial({
    map: concretePbr.map,
    normalMap: concretePbr.normalMap,
    roughnessMap: concretePbr.roughnessMap,
    color: 0x7a808a,
    roughness: 1.0,
  });
  [tunnelStart, tunnelEnd].forEach((idx) => {
    const s = track.samples[idx % track.samples.length];
    const p = new THREE.Mesh(portalGeo, portalMat);
    p.position.set(s.x, s.y - 0.5, s.z);
    p.rotation.y = Math.atan2(s.tx, s.tz);
    group.add(p);
  });

  // Warm overhead linear LED light strips inside the tunnel
  const stripGeo = new THREE.BoxGeometry(0.9, 0.25, 5.2);
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xffdf9e });
  const tLightCount = Math.floor((tunnelEnd - tunnelStart) / 3);
  const strips = new THREE.InstancedMesh(stripGeo, stripMat, tLightCount);
  let sIdx = 0;
  for (let i = tunnelStart + 1; i < tunnelEnd - 1 && sIdx < tLightCount; i += 3) {
    const s = track.samples[i % track.samples.length];
    dummy.position.set(s.x, s.y + (track.barrierOffset + 0.6) * 0.72, s.z);
    dummy.rotation.order = 'YXZ';
    dummy.rotation.y = Math.atan2(s.tx, s.tz);
    dummy.rotation.x = -Math.atan(s.slope);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    strips.setMatrixAt(sIdx++, dummy.matrix);
  }
  strips.count = sIdx;
  strips.computeBoundingSphere();
  group.add(strips);

  disposables.push(innerVaultGeo, innerVaultMat, outerRidgeGeo, portalGeo, portalMat, stripGeo, stripMat);

  // =========================================================
  // 6. INSTANCED GRASS: Curved blade tufts with synchronized Wind Shade & distance culling
  // =========================================================
  const bladeGeo = buildGrassTuftGeometry();
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  applyWindShadeToMaterial(bladeMat, windUniforms, {
    cacheKey: 'instanced-grass-wind-shade-v2',
    heightMax: 0.85,
    swayAmp: 0.28,
    withDistanceCull: true,
  });

  const grassTarget = quality === 'low' ? 1800 : quality === 'medium' ? 3600 : quality === 'high' ? 5200 : 6800;
  const grassEntries: { x: number; y: number; z: number; sx: number; sy: number; yaw: number; h: number; s: number; l: number }[] = [];
  const sampleCount = track.samples.length;

  for (let i = 0; i < grassTarget * 3 && grassEntries.length < grassTarget; i++) {
    const s = track.samples[Math.floor(rand() * sampleCount)];
    if (s.zone === 'bridge' || s.zone === 'tunnel') continue;
    const side = rand() < 0.5 ? -1 : 1;
    // Concentrate grass lushly near road verges & footpaths
    const distOut = track.barrierOffset + 1.15 + Math.pow(rand(), 2.15) * 44;
    const x = s.x + s.nx * side * distOut;
    const z = s.z + s.nz * side * distOut;
    if (x > 105 && z > 270) continue; // keep bay water clear
    if (x > -170 && x < 160 && z > -80 && z < 350 && rand() < 0.58) continue;
    if (!isClearOfTrack(x, z, track.barrierOffset + 1.0)) continue;

    const hInfo = evaluateTerrainHeightAt(x, z);
    if (hInfo.height < -0.35 || hInfo.waterMask > 0.3) continue;
    const sc = 0.78 + rand() * 0.95;
    grassEntries.push({
      x,
      y: hInfo.height,
      z,
      sx: sc * (0.9 + rand() * 0.48),
      sy: sc * (0.85 + rand() * 1.05),
      yaw: rand() * Math.PI * 2,
      h: 0.21 + rand() * 0.1, // warm sun-kissed olive-gold & lush green blades
      s: 0.36 + rand() * 0.22,
      l: 0.24 + rand() * 0.15,
    });
  }

  const grassMesh = new THREE.InstancedMesh(bladeGeo, bladeMat, grassEntries.length);
  grassMesh.frustumCulled = false; // vertex shader performs smooth radial distance culling
  grassMesh.receiveShadow = quality !== 'low';
  grassEntries.forEach((g, idx) => {
    dummy.position.set(g.x, g.y, g.z);
    dummy.rotation.set(0, g.yaw, 0);
    dummy.scale.set(g.sx, g.sy, g.sx);
    dummy.updateMatrix();
    grassMesh.setMatrixAt(idx, dummy.matrix);
    color.setHSL(g.h, g.s, g.l);
    grassMesh.setColorAt(idx, color);
  });
  grassMesh.instanceMatrix.needsUpdate = true;
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
  group.add(grassMesh);
  disposables.push(bladeGeo, bladeMat);

  // Very small, soft, round sunlit dust motes (no alphaTest edge so sprites stay silky smooth)
  const dustTex = createDustSpriteTexture();
  const dustCount = quality === 'low' ? 60 : quality === 'medium' ? 120 : quality === 'high' ? 190 : 280;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (rand() - 0.5) * 110;
    dustPos[i * 3 + 1] = 1.0 + rand() * 10;
    dustPos[i * 3 + 2] = (rand() - 0.5) * 110;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    map: dustTex,
    color: 0xfbe2bc,
    size: 0.13,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  group.add(dustPoints);
  disposables.push(dustTex, dustGeo, dustMat);

  // =========================================================
  // 7. PLANAR WET ROAD REFLECTIONS: Full wet-street mirror Reflectors with animated ripples & Fresnel
  // =========================================================
  const wetMirrorUniforms = {
    uTime: { value: 0 },
    uWetness: { value: 0.62 },
  };
  const wetPuddleShader = {
    name: 'WetRoadReflectorShader',
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      uTime: { value: 0 },
      uWetness: { value: 0.62 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUv;
      varying vec2 vLocalUv;
      varying vec3 vWorldPos;
      void main() {
        vLocalUv = uv;
        vUv = textureMatrix * vec4(position, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uWetness;
      varying vec4 vUv;
      varying vec2 vLocalUv;
      varying vec3 vWorldPos;
      void main() {
        // Gentle wet road edge feathering along lane width & strip ends
        float edgeX = 1.0 - smoothstep(0.68, 1.0, abs(vLocalUv.x * 2.0 - 1.0));
        float edgeY = 1.0 - smoothstep(0.76, 1.0, abs(vLocalUv.y * 2.0 - 1.0));
        float puddleVar = 0.72 + 0.28 * sin(vWorldPos.x * 0.14 + vWorldPos.z * 0.09);

        // Subtle animated rain-ripple distortion on planar street reflection
        float r1 = sin(vWorldPos.x * 2.4 + uTime * 2.2) * cos(vWorldPos.z * 2.1 - uTime * 1.8);
        float r2 = sin(vWorldPos.x * 4.8 - vWorldPos.z * 3.7 + uTime * 3.1);
        vec4 projUv = vUv;
        float rippleAmt = (0.012 + 0.022 * uWetness) * projUv.w;
        projUv.x += r1 * rippleAmt;
        projUv.y += r2 * rippleAmt * 0.65;

        // Grazing-angle Fresnel boost so the wet street mirrors the red gates & glowing lanterns
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, viewDir.y), 2.6);
        float alpha = edgeX * edgeY * puddleVar * (0.26 + 0.54 * fresnel) * (0.58 + 0.52 * uWetness);
        if (alpha < 0.02) discard;

        vec4 base = texture2DProj(tDiffuse, projUv);
        vec3 reflCol = mix(vec3(0.03, 0.035, 0.06), base.rgb * color * 1.12, 0.92);
        gl_FragColor = vec4(reflCol, min(0.84, alpha));
      }
    `,
  };

  // Two key wet mirror strips along the main city & bazaar corridor (keeps GPU cost low on mobile)
  const puddleConfigs: { t: number; lat: number; w: number; l: number }[] = [
    { t: 0.036, lat: 0, w: track.roadWidth - 0.8, l: 44 },
    { t: 0.135, lat: 0, w: track.roadWidth - 0.8, l: 44 },
  ];
  const wetGeo = new THREE.PlaneGeometry(1, 1);
  const wetMaterials: THREE.ShaderMaterial[] = [];
  puddleConfigs.forEach((pc) => {
    const s = track.samples[Math.floor(pc.t * sampleCount) % sampleCount];
    if (Math.abs(s.slope) > 0.032) return;
    const puddle = new Reflector(wetGeo, {
      clipBias: 0.004,
      textureWidth: 320,
      textureHeight: 320,
      color: 0xc9d7e8,
      shader: wetPuddleShader,
    });
    const pMat = puddle.material as THREE.ShaderMaterial;
    pMat.transparent = true;
    pMat.depthWrite = false;
    pMat.polygonOffset = true;
    pMat.polygonOffsetFactor = -3;
    pMat.polygonOffsetUnits = -3;
    wetMaterials.push(pMat);
    puddle.position.set(
      s.x + s.nx * (pc.lat * hw),
      s.y + 0.056,
      s.z + s.nz * (pc.lat * hw),
    );
    puddle.scale.set(pc.w, pc.l, 1);
    puddle.rotation.order = 'YXZ';
    puddle.rotation.x = -Math.PI / 2;
    puddle.rotation.z = -Math.atan2(s.tx, s.tz);
    puddle.visible = enableReflections;
    group.add(puddle);
    reflectors.push(puddle);
  });
  disposables.push(wetGeo);

  // =========================================================
  // 8. VOLUMETRIC FOG & LIGHT SHAFTS: Animated additive sun god-rays + valley mist
  // =========================================================
  const godRaysGroup = new THREE.Group();
  const volumetricGroup = new THREE.Group();
  volumetricGroup.visible = quality !== 'low';
  godRaysGroup.visible = quality !== 'low';

  const shaftUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(0xffb463) },
    uOpacity: { value: quality === 'ultra' ? 0.22 : quality === 'high' ? 0.19 : 0.13 },
  };
  const shaftMat = new THREE.ShaderMaterial({
    uniforms: shaftUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vec3 viewDir = normalize(-vViewPos);
        float edge = pow(abs(dot(normalize(vNormalView), viewDir)), 1.6);
        float vert = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
        float dust = 0.72 + 0.28 * sin(vUv.y * 16.0 - uTime * 0.55 + vUv.x * 6.2831);
        float distFade = smoothstep(8.0, 28.0, length(vViewPos));
        float alpha = edge * vert * dust * distFade * uOpacity;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const upAxis = new THREE.Vector3(0, 1, 0);
  const shaftQuat = new THREE.Quaternion().setFromUnitVectors(upAxis, sunDirNorm);
  const shaftGeo = new THREE.CylinderGeometry(8.5, 22, 135, 16, 1, true);

  const shaftTargets: { idx: number; lat: number; scale: number; yBoost: number }[] = [
    // Behind start/finish city blocks
    { idx: 4, lat: -22, scale: 1.25, yBoost: 42 },
    { idx: Math.floor(0.055 * sampleCount), lat: -20, scale: 1.2, yBoost: 44 },
    { idx: Math.floor(0.115 * sampleCount), lat: 22, scale: 1.15, yBoost: 46 },
    { idx: Math.floor(0.165 * sampleCount), lat: -14, scale: 1.05, yBoost: 40 },
    // Over bay suspension bridge
    { idx: Math.floor(0.275 * sampleCount), lat: 14, scale: 1.4, yBoost: 52 },
    { idx: Math.floor(0.325 * sampleCount), lat: -16, scale: 1.25, yBoost: 46 },
    // Behind alpine trees along Mountain Pass & tunnel portals
    { idx: Math.floor(0.62 * sampleCount), lat: 18, scale: 1.35, yBoost: 48 },
    { idx: Math.floor(0.71 * sampleCount), lat: -18, scale: 1.35, yBoost: 48 },
    { idx: tunnelEnd + 2, lat: 4, scale: 0.9, yBoost: 34 },
    { idx: Math.max(0, tunnelStart - 2), lat: -4, scale: 0.88, yBoost: 32 },
  ];

  shaftTargets.forEach((st) => {
    const s = track.samples[st.idx % sampleCount];
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.quaternion.copy(shaftQuat);
    shaft.position.set(
      s.x + s.nx * st.lat + sunDirNorm.x * st.yBoost,
      s.y + sunDirNorm.y * st.yBoost,
      s.z + s.nz * st.lat + sunDirNorm.z * st.yBoost,
    );
    shaft.scale.set(st.scale, 1.0, st.scale);
    godRaysGroup.add(shaft);
  });
  group.add(godRaysGroup);

  // Soft low volumetric mist veil over Bay Water & mountain basin
  const mistMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: shaftUniforms.uTime,
      uColor: { value: new THREE.Color(0xcde2f5) },
      uOpacity: { value: quality === 'ultra' ? 0.19 : quality === 'high' ? 0.16 : 0.1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float radial = 1.0 - smoothstep(0.25, 0.98, length(p));
        float wave = 0.65 + 0.35 * sin(vUv.x * 11.0 + uTime * 0.25) * cos(vUv.y * 9.0 - uTime * 0.18);
        float a = radial * wave * uOpacity;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mistGeo = new THREE.PlaneGeometry(680, 420);
  mistGeo.rotateX(-Math.PI / 2);
  const bayMist = new THREE.Mesh(mistGeo, mistMat);
  bayMist.position.set(295, 2.8, 495);
  const valleyMist = new THREE.Mesh(mistGeo, mistMat);
  valleyMist.position.set(360, 7.5, -340);
  volumetricGroup.add(bayMist, valleyMist);
  group.add(volumetricGroup);
  disposables.push(shaftGeo, shaftMat, mistGeo, mistMat);

  // Mount Indian City Theme: bazaar lanes, Hindi signboards, chai stalls, temples,
  // river ghats, flyover, toll plaza, overhead wires, dhabas, mustard fields, speed breakers & signals
  const indianCity = buildIndianCityProps(track, quality, maxAniso);
  group.add(indianCity.group);

  // Mount Procedural Architecture Districts (Downtown, Old Quarter, Riverfront Arcade + Moving Train, Landmarks)
  const cityArch = buildCityArchitecture(track, quality, maxAniso);
  group.add(cityArch.group);

  // Mount Procedural Instanced Heritage Gate Corridor (wood grain, mossy stone, chipped red paint,
  // HDR glowing lanterns & windows, volumetric mist curtains)
  const gateCorridor = buildGateCorridor(track, quality, maxAniso);
  group.add(gateCorridor.group);

  // Mount Chunk-Streamed Open-World City Expansion (connected road network, intersections, crosswalks,
  // working 3-phase traffic signals, commercial, market, residential, parking & public plaza districts)
  const openWorldCity = buildOpenWorldCity(quality, maxAniso);
  group.add(openWorldCity.group);

  // Merge all solid colliders & traffic signals into a single fast spatial hash grid
  for (let i = 0; i < indianCity.colliders.length; i++) worldColliders.push(indianCity.colliders[i]);
  for (let i = 0; i < cityArch.colliders.length; i++) worldColliders.push(cityArch.colliders[i]);
  for (let i = 0; i < gateCorridor.colliders.length; i++) worldColliders.push(gateCorridor.colliders[i]);
  for (let i = 0; i < openWorldCity.colliders.length; i++) worldColliders.push(openWorldCity.colliders[i]);
  const allTrafficSignals: TrafficSignalState[] = [
    ...indianCity.trafficSignals,
    ...openWorldCity.trafficSignals,
  ];
  const colliderGrid = new SpatialColliderGrid(worldColliders, 24);

  let currentNightFactor = 0.28;
  let currentRainIntensity = 0;
  let lastUpdateTime = -1;
  let godRaysAllowed = quality === 'high' || quality === 'ultra';
  godRaysGroup.visible = godRaysAllowed && currentNightFactor < 0.74;

  // Reusable colors for smooth zero-GC water, mist, road wetness & god-ray transitions
  const _wDayDeep = new THREE.Color(0x06304c);
  const _wDuskDeep = new THREE.Color(0x162244);
  const _wNightDeep = new THREE.Color(0x050916);
  const _wDayShallow = new THREE.Color(0x1fa3a8);
  const _wDuskShallow = new THREE.Color(0x3a647a);
  const _wNightShallow = new THREE.Color(0x0e2236);
  const _wDaySky = new THREE.Color(0x7cc8f5);
  const _wDuskSky = new THREE.Color(0xf78c62);
  const _wNightSky = new THREE.Color(0x28365c);
  const _wDayFog = new THREE.Color(0x9bc8e4);
  const _wDuskFog = new THREE.Color(0xe0845e);
  const _wNightFog = new THREE.Color(0x14192e);
  const _rayDay = new THREE.Color(0xfff0cc);
  const _rayDusk = new THREE.Color(0xff9452);
  const _mistDay = new THREE.Color(0xcce4f5);
  const _mistDusk = new THREE.Color(0xf2b599);
  const _mistNight = new THREE.Color(0x2a3554);
  const _roadDryCol = new THREE.Color(0xffffff);
  const _roadWetCol = new THREE.Color(0x8892a2);

  const syncAtmosphereColors = (nf: number, rain: number) => {
    const dayToDusk = Math.min(1, nf * 2);
    const duskToNight = Math.max(0, (nf - 0.5) * 2);
    if (nf < 0.5) {
      bayWaterMat.uniforms.uDeepColor.value.copy(_wDayDeep).lerp(_wDuskDeep, dayToDusk);
      bayWaterMat.uniforms.uShallowColor.value.copy(_wDayShallow).lerp(_wDuskShallow, dayToDusk);
      bayWaterMat.uniforms.uSkyColor.value.copy(_wDaySky).lerp(_wDuskSky, dayToDusk);
      bayWaterMat.uniforms.uFogColor.value.copy(_wDayFog).lerp(_wDuskFog, dayToDusk);
      shaftUniforms.uColor.value.copy(_rayDay).lerp(_rayDusk, dayToDusk);
      mistMat.uniforms.uColor.value.copy(_mistDay).lerp(_mistDusk, dayToDusk);
    } else {
      bayWaterMat.uniforms.uDeepColor.value.copy(_wDuskDeep).lerp(_wNightDeep, duskToNight);
      bayWaterMat.uniforms.uShallowColor.value.copy(_wDuskShallow).lerp(_wNightShallow, duskToNight);
      bayWaterMat.uniforms.uSkyColor.value.copy(_wDuskSky).lerp(_wNightSky, duskToNight);
      bayWaterMat.uniforms.uFogColor.value.copy(_wDuskFog).lerp(_wNightFog, duskToNight);
      shaftUniforms.uColor.value.copy(_rayDusk);
      mistMat.uniforms.uColor.value.copy(_mistDusk).lerp(_mistNight, duskToNight);
    }
    // Dynamic road wetness & sunset/night sheen (zero extra draw calls!)
    const dampness = Math.min(1, rain * 0.95 + Math.max(0, nf - 0.25) * 0.28);
    roadMat.color.copy(_roadDryCol).lerp(_roadWetCol, dampness * 0.65);
    roadMat.roughness = THREE.MathUtils.lerp(0.88, 0.28, dampness);
    roadMat.clearcoat = THREE.MathUtils.lerp(0.14, 0.88, dampness);
    roadMat.clearcoatRoughness = THREE.MathUtils.lerp(0.55, 0.14, dampness);
    roadMat.envMapIntensity = THREE.MathUtils.lerp(0.95, 1.85, dampness);
    puddleDecalMat.opacity = THREE.MathUtils.lerp(0.68, 0.92, rain);
  };
  syncAtmosphereColors(currentNightFactor, currentRainIntensity);

  return {
    group,
    startLights,
    speedBreakers: indianCity.speedBreakers,
    trafficSignals: allTrafficSignals,
    buildingColliders: worldColliders,
    colliderGrid,
    heightField: terrain3d.heightField,
    roadDeckGeo,
    getOpenWorldStats: () => {
      const s = openWorldCity.getStats();
      return {
        loadedChunks: s.loadedChunks,
        visibleChunks: s.visibleChunks,
        culledChunks: s.culledChunks,
        totalChunks: s.totalChunks,
      };
    },
    update: (timeSec, camPos, activeQuality, nightFactor, frustum) => {
      if (nightFactor !== undefined) currentNightFactor = nightFactor;
      terrain3d.update(camPos, activeQuality);
      const dt = lastUpdateTime < 0 ? 0.016 : Math.min(0.1, Math.max(0, timeSec - lastUpdateTime));
      lastUpdateTime = timeSec;
      indianCity.update(timeSec, camPos, currentNightFactor);
      cityArch.update(timeSec, dt, camPos, currentNightFactor);
      gateCorridor.update(timeSec, currentNightFactor, currentRainIntensity);
      openWorldCity.update(timeSec, camPos, activeQuality, currentNightFactor, frustum);

      wetMirrorUniforms.uTime.value = timeSec;
      const targetWet = Math.min(1, 0.58 + currentRainIntensity * 0.42);
      wetMirrorUniforms.uWetness.value = targetWet;
      for (let i = 0; i < wetMaterials.length; i++) {
        wetMaterials[i].uniforms.uTime.value = timeSec;
        wetMaterials[i].uniforms.uWetness.value = targetWet;
      }

      skyMat.uniforms.uNightFactor.value = currentNightFactor;
      // Shared Wind Shade uniforms across terrain, grass tufts & pine tree canopies
      windUniforms.uTime.value = timeSec;
      windUniforms.uCamPos.value.copy(camPos);
      windUniforms.uCullDist.value = activeQuality === 'low' ? 120 : activeQuality === 'medium' ? 195 : 270;
      windUniforms.uWindStrength.value = activeQuality === 'low' ? 0.55 : 1.0;

      // Animated Water Shader & Fog sync
      bayWaterMat.uniforms.uTime.value = timeSec;
      bayWaterMat.uniforms.uFogDensity.value =
        activeQuality === 'low' ? 0.0021 : activeQuality === 'medium' ? 0.00108 : 0.00078;

      // Golden Evening Atmospheric Scattering Sky Dome & Raymarched Volumetric Clouds following camera
      skyDome.position.copy(camPos);
      skyMat.uniforms.uTime.value = timeSec;
      skyMat.uniforms.uCloudSteps.value = activeQuality === 'low' ? 0 : activeQuality === 'medium' ? 6 : 10;

      // Volumetric golden light shafts
      shaftUniforms.uTime.value = timeSec;
      shaftUniforms.uOpacity.value = activeQuality === 'high' ? 0.19 : 0.13;
      mistMat.uniforms.uOpacity.value = activeQuality === 'high' ? 0.15 : 0.095;

      // Floating warm Indian sunlit dust motes anchored loosely around the camera
      dustPoints.position.set(
        camPos.x + Math.sin(timeSec * 0.18) * 6,
        Math.max(0, camPos.y - 4.5),
        camPos.z + Math.cos(timeSec * 0.14) * 6,
      );
      dustMat.opacity = (0.14 - currentNightFactor * 0.09) * (1 - currentRainIntensity * 0.85);

      // Dynamic Spatial Chunk Streaming (distance-based activation/culling with zero hitching)
      const streamRadius = activeQuality === 'low' ? 620 : activeQuality === 'medium' ? 880 : 1280;
      const rSq = streamRadius * streamRadius;
      for (let i = 0; i < streamChunks.length; i++) {
        const ch = streamChunks[i];
        const dx = ch.cx - camPos.x;
        const dz = ch.cz - camPos.z;
        ch.group.visible = dx * dx + dz * dz <= rSq;
      }
    },
    setDayNight: (nightFactor, sunDir) => {
      currentNightFactor = nightFactor;
      skyMat.uniforms.uNightFactor.value = nightFactor;
      if (sunDir) {
        skyMat.uniforms.uSunDir.value.copy(sunDir).normalize();
        bayWaterMat.uniforms.uSunDir.value.copy(skyMat.uniforms.uSunDir.value);
      }
      syncAtmosphereColors(nightFactor, currentRainIntensity);
      godRaysGroup.visible = godRaysAllowed && nightFactor < 0.74;
      cityGlowWinMat.emissiveIntensity = 0.08 + nightFactor * 1.45;
      bldgMat.emissiveIntensity = 0.1 + nightFactor * 1.42;
      bldgMat.envMapIntensity = 1.6 - nightFactor * 0.45;
      cityBodyMat.emissiveIntensity = 0.08 + nightFactor * 1.18;
    },
    setRainIntensity: (intensity) => {
      currentRainIntensity = Math.max(0, Math.min(1, intensity));
      openWorldCity.setRainIntensity(currentRainIntensity);
      syncAtmosphereColors(currentNightFactor, currentRainIntensity);
    },
    setReflectionsEnabled: (enabled) => {
      reflectors.forEach((r) => {
        r.visible = enabled;
      });
      bayWaterMat.uniforms.uOpacity.value = enabled ? 0.64 : 0.96;
    },
    setVolumetricEnabled: (enabled) => {
      volumetricGroup.visible = enabled;
      gateCorridor.setVolumetricEnabled(enabled);
    },
    setGodRaysEnabled: (enabled) => {
      godRaysAllowed = enabled;
      godRaysGroup.visible = godRaysAllowed && currentNightFactor < 0.74;
    },
    dispose: () => {
      terrain3d.dispose();
      openWorldCity.dispose();
      gateCorridor.dispose();
      cityArch.dispose();
      indianCity.dispose();
      reflectors.forEach((r) => r.dispose());
      disposables.forEach((d) => d.dispose());
    },
  };
}
