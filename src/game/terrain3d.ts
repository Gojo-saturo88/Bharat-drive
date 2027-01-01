import * as THREE from 'three';
import type { TrackDef } from '../shared/tracks.ts';
import type { GraphicsQuality } from '../shared/types.ts';
import { createPerlinNoise, evaluateTerrainHeight } from './noise.ts';
import type { PbrInputSet, WindUniforms } from './worldShaders.ts';
import { createLeafCanopyCardGeo, createLeafClusterTexture } from './realisticCityPbr.ts';

/**
 * Shared heightmap representation consumed by both the Three.js multi-LOD
 * chunked terrain mesh and JoltPhysics's HeightFieldShape collider so visual
 * ground and physics collision match identically down to the triangle.
 */
export interface WorldHeightField {
  /** Height samples in row-major order: samples[iz * sampleCount + ix] */
  samples: Float32Array;
  /** Number of samples along each axis (must be 1 + multiple of blockSize, e.g. 129) */
  sampleCount: number;
  /** World X coordinate of sample (0, 0) */
  offsetX: number;
  /** World Z coordinate of sample (0, 0) */
  offsetZ: number;
  /** Meters between adjacent samples along X */
  scaleX: number;
  /** Meters between adjacent samples along Z */
  scaleZ: number;
  /** Total span in meters (scaleX * (sampleCount - 1)) */
  worldSize: number;
  minHeight: number;
  maxHeight: number;
  /** Bilinear height query in world space */
  sampleHeight: (x: number, z: number) => number;
  /** Approximate road distance (cached grid) in meters */
  sampleRoadDist: (x: number, z: number) => number;
  /** Approximate surface normal in world space */
  sampleNormal: (x: number, z: number, out?: THREE.Vector3) => THREE.Vector3;
}

export interface BuiltTerrain3D {
  group: THREE.Group;
  heightField: WorldHeightField;
  update: (camPos: THREE.Vector3, quality: GraphicsQuality) => void;
  dispose: () => void;
}

interface TerrainChunk {
  cx: number;
  cz: number;
  mesh: THREE.Mesh;
  lods: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  currentLod: number;
}

// =========================================================================
// Procedural tileable Soil & Sand CanvasTextures (zero external 404s)
// =========================================================================
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createProceduralSoilTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rand = seeded(4117);

  ctx.fillStyle = '#5c4632';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 4 + rand() * 14;
    const tone = rand();
    ctx.fillStyle =
      tone < 0.35
        ? 'rgba(72, 52, 36, 0.38)'
        : tone < 0.7
          ? 'rgba(112, 86, 62, 0.32)'
          : 'rgba(84, 62, 42, 0.34)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Fine pebbles and loam speckles
  for (let i = 0; i < 1100; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(140,115,88,0.4)' : 'rgba(42,30,20,0.42)';
    ctx.fillRect(x, y, 2 + rand() * 2.5, 2 + rand() * 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createProceduralSandTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rand = seeded(8831);

  ctx.fillStyle = '#c8b288';
  ctx.fillRect(0, 0, size, size);

  // Wind-rippled sand bands
  for (let y = 0; y < size; y += 8) {
    const wave = Math.sin((y / size) * Math.PI * 8) * 10;
    ctx.fillStyle = y % 16 === 0 ? 'rgba(222, 202, 164, 0.25)' : 'rgba(166, 142, 102, 0.22)';
    ctx.fillRect(0, y + wave * 0.25, size, 4);
  }
  // Subtle mineral grains
  for (let i = 0; i < 1400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() < 0.55 ? 'rgba(242, 228, 198, 0.35)' : 'rgba(138, 114, 78, 0.3)';
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

// =========================================================================
// 4-Layer Terrain3D-style Material (grass, soil, rock, sand) with:
//   - Slope & height auto-blending
//   - Anti-tiling dual-scale rotated UV noise mixing
//   - Subtle sweeping wind-gust shade bands across grassy hills
// =========================================================================
function createTerrain3DMaterial(
  grassPbr: PbrInputSet,
  soilTex: THREE.CanvasTexture,
  rockPbr: PbrInputSet,
  sandTex: THREE.CanvasTexture,
  wind: WindUniforms,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: grassPbr.map,
    normalMap: grassPbr.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: grassPbr.roughnessMap,
    aoMap: grassPbr.aoMap,
    aoMapIntensity: 0.65,
    roughness: 0.96,
    metalness: 0.0,
  });

  mat.customProgramCacheKey = () => 'bharat-terrain3d-antitile-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tSoil = { value: soilTex };
    shader.uniforms.tRock = { value: rockPbr.map };
    shader.uniforms.tSand = { value: sandTex };
    shader.uniforms.uWindTime = wind.uTime;
    shader.uniforms.uWindDir = wind.uWindDir;
    shader.uniforms.uWindStrength = wind.uWindStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aRoadDist;
        varying vec3 vT3dWorldPos;
        varying vec3 vT3dWorldNorm;
        varying float vT3dRoadDist;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 _t3wp = modelMatrix * vec4(transformed, 1.0);
        vT3dWorldPos = _t3wp.xyz;
        vT3dWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
        vT3dRoadDist = aRoadDist;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D tSoil;
        uniform sampler2D tRock;
        uniform sampler2D tSand;
        uniform float uWindTime;
        uniform vec2 uWindDir;
        uniform float uWindStrength;
        varying vec3 vT3dWorldPos;
        varying vec3 vT3dWorldNorm;
        varying float vT3dRoadDist;

        float t3dHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float t3dNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(t3dHash(i), t3dHash(i + vec2(1.0, 0.0)), u.x),
            mix(t3dHash(i + vec2(0.0, 1.0)), t3dHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        // Dual-scale rotated stochastic anti-tiling sample
        vec3 sampleAntiTile(sampler2D tex, vec2 worldXZ, float scale) {
          vec2 uvA = worldXZ * scale;
          const mat2 rot = mat2(0.7986, -0.6018, 0.6018, 0.7986); // ~37 deg
          vec2 uvB = (rot * worldXZ) * (scale * 0.43) + vec2(0.37, 0.71);
          float m = smoothstep(0.28, 0.72, t3dNoise(worldXZ * (scale * 0.35)));
          return mix(texture2D(tex, uvA).rgb, texture2D(tex, uvB).rgb, m);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 _wxz = vT3dWorldPos.xz;
        float _wy = vT3dWorldPos.y;
        float _slope = clamp(1.0 - max(0.0, vT3dWorldNorm.y), 0.0, 1.0);
        float _macroNoise = t3dNoise(_wxz * 0.018);

        // 4 anti-tiled procedural/PBR terrain layers
        vec3 _grassCol = sampleAntiTile(map, _wxz, 0.055) * mix(vec3(0.84, 0.96, 0.78), vec3(1.02, 1.08, 0.88), _macroNoise);
        vec3 _soilCol  = sampleAntiTile(tSoil, _wxz, 0.048) * vec3(1.04, 0.98, 0.92);
        vec3 _rockCol  = sampleAntiTile(tRock, _wxz, 0.036) * vec3(0.98, 0.95, 0.90);
        vec3 _sandCol  = sampleAntiTile(tSand, _wxz, 0.052) * vec3(1.02, 0.98, 0.92);

        // Height & slope weights (inspired by Terrain3D macro auto-splatting)
        float _wSand = smoothstep(2.4, -1.6, _wy + (_macroNoise - 0.5) * 1.4);
        float _wRockSlope = smoothstep(0.11, 0.36, _slope);
        float _wRockHigh = smoothstep(22.0, 44.0, _wy + (_macroNoise - 0.5) * 8.0);
        float _wRock = clamp(max(_wRockSlope, _wRockHigh), 0.0, 1.0);
        float _wRoadShoulder = 1.0 - smoothstep(14.0, 32.0, vT3dRoadDist);
        float _wSoilSlope = smoothstep(0.04, 0.16, _slope) * (1.0 - _wRockSlope * 0.8);
        float _wSoil = clamp(max(_wRoadShoulder * 0.78, _wSoilSlope * 0.85), 0.0, 1.0) * (1.0 - _wRock * 0.75);
        float _wGrass = max(0.04, 1.0 - clamp(_wSand + _wRock + _wSoil, 0.0, 1.0));

        float _wSum = _wGrass + _wSoil + _wRock + _wSand;
        vec3 _terrainRgb = (_grassCol * _wGrass + _soilCol * _wSoil + _rockCol * _wRock + _sandCol * _wSand) / _wSum;

        // Subtle wind-gust shading bands sweeping across meadows
        float _windProj = dot(_wxz, normalize(uWindDir));
        float _gust = sin(_windProj * 0.020 - uWindTime * 0.78) * 0.5 + 0.5;
        float _windShade = mix(1.0, 0.90 + 0.16 * _gust, (_wGrass / _wSum) * uWindStrength);

        // Subtle macro luminance variation to guarantee zero far-distance tiling
        float _macroTint = 0.91 + 0.15 * t3dNoise(_wxz * 0.0052 + vec2(3.1, 7.4));
        diffuseColor.rgb = _terrainRgb * _windShade * _macroTint;`,
      );
  };

  return mat;
}

/**
 * Generates the unified heightfield array shared identically between
 * Three.js multi-LOD chunks and JoltPhysics HeightFieldShape.
 */
export function buildWorldHeightField(track: TrackDef): WorldHeightField {
  const sampleCount = 129; // 1 + 128 quads (power-of-two friendly for Jolt HeightFieldShape)
  const worldSize = 1792; // 128 * 14m
  const cellSize = worldSize / (sampleCount - 1); // 14.0 m
  const offsetX = 180 - worldSize * 0.5; // -716
  const offsetZ = -60 - worldSize * 0.5; // -956

  const samples = new Float32Array(sampleCount * sampleCount);
  const roadDists = new Float32Array(sampleCount * sampleCount);
  const perlin = createPerlinNoise(90421);

  let minHeight = Infinity;
  let maxHeight = -Infinity;

  for (let iz = 0; iz < sampleCount; iz++) {
    const wz = offsetZ + iz * cellSize;
    for (let ix = 0; ix < sampleCount; ix++) {
      const wx = offsetX + ix * cellSize;
      const res = evaluateTerrainHeight(wx, wz, perlin, track.samples, track.barrierOffset);
      const idx = iz * sampleCount + ix;
      samples[idx] = res.height;
      roadDists[idx] = res.roadDist;
      if (res.height < minHeight) minHeight = res.height;
      if (res.height > maxHeight) maxHeight = res.height;
    }
  }

  const sampleBilinear = (arr: Float32Array, x: number, z: number): number => {
    const fx = Math.max(0, Math.min(sampleCount - 1.0001, (x - offsetX) / cellSize));
    const fz = Math.max(0, Math.min(sampleCount - 1.0001, (z - offsetZ) / cellSize));
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const tx = fx - x0;
    const tz = fz - z0;
    const h00 = arr[z0 * sampleCount + x0];
    const h10 = arr[z0 * sampleCount + x0 + 1];
    const h01 = arr[(z0 + 1) * sampleCount + x0];
    const h11 = arr[(z0 + 1) * sampleCount + x0 + 1];
    const hx0 = h00 + (h10 - h00) * tx;
    const hx1 = h01 + (h11 - h01) * tx;
    return hx0 + (hx1 - hx0) * tz;
  };

  const sampleHeight = (x: number, z: number): number => sampleBilinear(samples, x, z);
  const sampleRoadDist = (x: number, z: number): number => sampleBilinear(roadDists, x, z);

  const sampleNormal = (x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 => {
    const e = 2.0;
    const hL = sampleHeight(x - e, z);
    const hR = sampleHeight(x + e, z);
    const hD = sampleHeight(x, z - e);
    const hU = sampleHeight(x, z + e);
    return out.set(hL - hR, 2 * e, hD - hU).normalize();
  };

  return {
    samples,
    sampleCount,
    offsetX,
    offsetZ,
    scaleX: cellSize,
    scaleZ: cellSize,
    worldSize,
    minHeight,
    maxHeight,
    sampleHeight,
    sampleRoadDist,
    sampleNormal,
  };
}

/**
 * Builds a single chunk BufferGeometry at a given subdivision stride (1, 2, or 4)
 * with smooth skirt edges descending slightly so adjacent LOD chunks never reveal cracks.
 */
function buildChunkGeometry(
  hf: WorldHeightField,
  startIX: number,
  startIZ: number,
  chunkQuads: number,
  stride: number,
): THREE.BufferGeometry {
  const segs = Math.max(1, Math.floor(chunkQuads / stride));
  const vertsPerSide = segs + 1;
  const skirtVerts = segs * 4 * 2; // simple drop skirt along 4 borders
  const baseCount = vertsPerSide * vertsPerSide;
  const totalVerts = baseCount + skirtVerts;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const roadAttr = new Float32Array(totalVerts);

  const indices: number[] = [];
  const tmpN = new THREE.Vector3();

  for (let lz = 0; lz < vertsPerSide; lz++) {
    const iz = startIZ + lz * stride;
    const wz = hf.offsetZ + iz * hf.scaleZ;
    for (let lx = 0; lx < vertsPerSide; lx++) {
      const ix = startIX + lx * stride;
      const wx = hf.offsetX + ix * hf.scaleX;
      const wy = hf.samples[iz * hf.sampleCount + ix];
      const vi = lz * vertsPerSide + lx;

      positions[vi * 3] = wx;
      positions[vi * 3 + 1] = wy;
      positions[vi * 3 + 2] = wz;

      hf.sampleNormal(wx, wz, tmpN);
      normals[vi * 3] = tmpN.x;
      normals[vi * 3 + 1] = tmpN.y;
      normals[vi * 3 + 2] = tmpN.z;

      uvs[vi * 2] = lx / segs;
      uvs[vi * 2 + 1] = lz / segs;
      roadAttr[vi] = hf.sampleRoadDist(wx, wz);
    }
  }

  for (let lz = 0; lz < segs; lz++) {
    for (let lx = 0; lx < segs; lx++) {
      const a = lz * vertsPerSide + lx;
      const b = a + 1;
      const c = a + vertsPerSide;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // Drop skirts (3.5m downward) along outer chunk seams to hide T-junction LOD gaps
  let sVi = baseCount;
  const skirtDrop = 3.5;
  const pushSkirtEdge = (v0Idx: number, v1Idx: number) => {
    const s0 = sVi++;
    const s1 = sVi++;
    positions[s0 * 3] = positions[v0Idx * 3];
    positions[s0 * 3 + 1] = positions[v0Idx * 3 + 1] - skirtDrop;
    positions[s0 * 3 + 2] = positions[v0Idx * 3 + 2];
    normals[s0 * 3] = normals[v0Idx * 3];
    normals[s0 * 3 + 1] = normals[v0Idx * 3 + 1];
    normals[s0 * 3 + 2] = normals[v0Idx * 3 + 2];
    uvs[s0 * 2] = uvs[v0Idx * 2];
    uvs[s0 * 2 + 1] = uvs[v0Idx * 2 + 1];
    roadAttr[s0] = roadAttr[v0Idx];

    positions[s1 * 3] = positions[v1Idx * 3];
    positions[s1 * 3 + 1] = positions[v1Idx * 3 + 1] - skirtDrop;
    positions[s1 * 3 + 2] = positions[v1Idx * 3 + 2];
    normals[s1 * 3] = normals[v1Idx * 3];
    normals[s1 * 3 + 1] = normals[v1Idx * 3 + 1];
    normals[s1 * 3 + 2] = normals[v1Idx * 3 + 2];
    uvs[s1 * 2] = uvs[v1Idx * 2];
    uvs[s1 * 2 + 1] = uvs[v1Idx * 2 + 1];
    roadAttr[s1] = roadAttr[v1Idx];

    indices.push(v0Idx, s0, v1Idx);
    indices.push(v1Idx, s0, s1);
  };

  for (let lx = 0; lx < segs; lx++) {
    pushSkirtEdge(lx, lx + 1);
    pushSkirtEdge(segs * vertsPerSide + lx + 1, segs * vertsPerSide + lx);
  }
  for (let lz = 0; lz < segs; lz++) {
    pushSkirtEdge((lz + 1) * vertsPerSide, lz * vertsPerSide);
    pushSkirtEdge(lz * vertsPerSide + segs, (lz + 1) * vertsPerSide + segs);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aRoadDist', new THREE.BufferAttribute(roadAttr, 1));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds the complete Terrain3D-inspired terrain system:
 * - 8×8 chunked heightfield with 3 LOD levels per chunk
 * - 4 blended textures (grass, soil, rock, sand) by slope & height with anti-tiling
 * - Instanced grass blades & trees dynamically recycled near the player
 * - Exports the exact WorldHeightField consumed by Jolt HeightFieldShape
 */
export function buildTerrain3D(
  track: TrackDef,
  grassPbr: PbrInputSet,
  rockPbr: PbrInputSet,
  wind: WindUniforms,
  quality: GraphicsQuality,
  maxAniso: number,
): BuiltTerrain3D {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const heightField = buildWorldHeightField(track);
  const soilTex = createProceduralSoilTexture(maxAniso);
  const sandTex = createProceduralSandTexture(maxAniso);
  const mat = createTerrain3DMaterial(grassPbr, soilTex, rockPbr, sandTex, wind);
  disposables.push(soilTex, sandTex, mat);

  // Build 8×8 chunk grid (each chunk spans 16×16 heightmap quads = 192m×192m)
  const chunksPerAxis = 8;
  const chunkQuads = (heightField.sampleCount - 1) / chunksPerAxis; // 16
  const chunks: TerrainChunk[] = [];

  for (let cz = 0; cz < chunksPerAxis; cz++) {
    for (let cx = 0; cx < chunksPerAxis; cx++) {
      const startIX = cx * chunkQuads;
      const startIZ = cz * chunkQuads;
      const lod0 = buildChunkGeometry(heightField, startIX, startIZ, chunkQuads, 1);
      const lod1 = buildChunkGeometry(heightField, startIX, startIZ, chunkQuads, 2);
      const lod2 = buildChunkGeometry(heightField, startIX, startIZ, chunkQuads, 4);
      disposables.push(lod0, lod1, lod2);

      const mesh = new THREE.Mesh(lod2, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      group.add(mesh);

      const worldCx = heightField.offsetX + (startIX + chunkQuads * 0.5) * heightField.scaleX;
      const worldCz = heightField.offsetZ + (startIZ + chunkQuads * 0.5) * heightField.scaleZ;
      chunks.push({ cx: worldCx, cz: worldCz, mesh, lods: [lod0, lod1, lod2], currentLod: 2 });
    }
  }

  // Far horizon skirt beneath/around chunks so distant views never show void
  const skirtGeo = new THREE.PlaneGeometry(3600, 3600);
  skirtGeo.rotateX(-Math.PI / 2);
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x3b4d32,
    roughness: 0.96,
    metalness: 0.0,
  });
  const skirt = new THREE.Mesh(skirtGeo, skirtMat);
  skirt.position.set(280, -5.2, -60);
  group.add(skirt);
  disposables.push(skirtGeo, skirtMat);

  // =========================================================================
  // Proximity-instanced grass tufts around the player (snapped to heightmap)
  const grassCount = quality === 'low' ? 180 : quality === 'medium' ? 420 : quality === 'high' ? 720 : 1080;
  const tuftGeo = new THREE.ConeGeometry(0.16, 0.82, 3, 1);
  tuftGeo.translate(0, 0.41, 0);
  const tuftMat = new THREE.MeshStandardMaterial({
    color: 0x6ea043,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const grassInst = new THREE.InstancedMesh(tuftGeo, tuftMat, grassCount);
  grassInst.frustumCulled = false;
  grassInst.receiveShadow = false;
  grassInst.castShadow = false;
  group.add(grassInst);
  disposables.push(tuftGeo, tuftMat);

  // Proximity-instanced botanical broadleaf trees placed outside roads/water/city core
  const treeCount = quality === 'low' ? 42 : quality === 'medium' ? 84 : quality === 'high' ? 130 : 185;
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.36, 4.0, 8);
  trunkGeo.translate(0, 2.0, 0);
  const crownGeo = createLeafCanopyCardGeo();
  crownGeo.scale(2.3, 2.0, 2.3);
  crownGeo.translate(0, 5.2, 0);
  const crownTex = createLeafClusterTexture(maxAniso, 947);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4230, roughness: 0.92 });
  const crownMat = new THREE.MeshStandardMaterial({
    map: crownTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.78,
  });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
  trunkInst.castShadow = quality !== 'low';
  crownInst.castShadow = quality !== 'low';
  trunkInst.frustumCulled = false;
  crownInst.frustumCulled = false;
  group.add(trunkInst, crownInst);
  disposables.push(trunkGeo, crownGeo, crownTex, trunkMat, crownMat);

  // Deterministic cell-based scattering so moving the camera keeps flora anchored to terrain
  const dummy = new THREE.Object3D();
  const tmpN = new THREE.Vector3();
  const tmpCol = new THREE.Color();
  const cellHash = (gx: number, gz: number, salt: number) => {
    const h = Math.sin(gx * 127.1 + gz * 311.7 + salt * 74.7) * 43758.5453;
    return h - Math.floor(h);
  };

  let lastGrassCellX = -999999;
  let lastGrassCellZ = -999999;
  const grassRadius = quality === 'low' ? 56 : quality === 'medium' ? 84 : quality === 'high' ? 112 : 144;
  const grassCellSize = 4;

  let lastTreeCellX = -999999;
  let lastTreeCellZ = -999999;
  const treeRadius = quality === 'low' ? 140 : quality === 'medium' ? 210 : quality === 'high' ? 280 : 360;
  const treeCellSize = 26;

  const refreshProximityFlora = (px: number, pz: number) => {
    // Grass ring refresh when player shifts by >= 16m
    const gcx = Math.round(px / 16);
    const gcz = Math.round(pz / 16);
    if (gcx !== lastGrassCellX || gcz !== lastGrassCellZ) {
      lastGrassCellX = gcx;
      lastGrassCellZ = gcz;
      const side = Math.ceil(Math.sqrt(grassCount));
      let idx = 0;
      const baseGX = Math.floor(px / grassCellSize) - Math.floor(side / 2);
      const baseGZ = Math.floor(pz / grassCellSize) - Math.floor(side / 2);
      for (let rz = 0; rz < side && idx < grassCount; rz++) {
        for (let rx = 0; rx < side && idx < grassCount; rx++) {
          const cx = baseGX + rx;
          const cz = baseGZ + rz;
          const wx = (cx + cellHash(cx, cz, 1)) * grassCellSize;
          const wz = (cz + cellHash(cx, cz, 2)) * grassCellSize;
          const dx = wx - px;
          const dz = wz - pz;
          const rDist = heightField.sampleRoadDist(wx, wz);
          const wy = heightField.sampleHeight(wx, wz);
          heightField.sampleNormal(wx, wz, tmpN);
          const slope = 1 - tmpN.y;
          const valid =
            dx * dx + dz * dz <= grassRadius * grassRadius &&
            rDist > track.barrierOffset + 4 &&
            wy > 0.4 &&
            wy < 26 &&
            slope < 0.22;
          if (valid) {
            const sc = 0.7 + cellHash(cx, cz, 3) * 0.9;
            dummy.position.set(wx, wy - 0.08, wz);
            dummy.rotation.set(0, cellHash(cx, cz, 4) * Math.PI * 2, 0);
            dummy.scale.set(sc * 1.15, sc, sc * 1.15);
            dummy.updateMatrix();
            grassInst.setMatrixAt(idx, dummy.matrix);
            tmpCol.setHSL(0.24 + (cellHash(cx, cz, 5) - 0.5) * 0.05, 0.42, 0.34 + cellHash(cx, cz, 6) * 0.14);
            grassInst.setColorAt(idx, tmpCol);
          } else {
            dummy.scale.set(0, 0, 0);
            dummy.updateMatrix();
            grassInst.setMatrixAt(idx, dummy.matrix);
          }
          idx++;
        }
      }
      grassInst.instanceMatrix.needsUpdate = true;
      if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    }

    // Tree ring refresh when player shifts by >= 40m
    const tcx = Math.round(px / 40);
    const tcz = Math.round(pz / 40);
    if (tcx !== lastTreeCellX || tcz !== lastTreeCellZ) {
      lastTreeCellX = tcx;
      lastTreeCellZ = tcz;
      const side = Math.ceil(Math.sqrt(treeCount));
      let idx = 0;
      const baseTX = Math.floor(px / treeCellSize) - Math.floor(side / 2);
      const baseTZ = Math.floor(pz / treeCellSize) - Math.floor(side / 2);
      for (let rz = 0; rz < side && idx < treeCount; rz++) {
        for (let rx = 0; rx < side && idx < treeCount; rx++) {
          const cx = baseTX + rx;
          const cz = baseTZ + rz;
          const wx = (cx + 0.15 + cellHash(cx, cz, 11) * 0.7) * treeCellSize;
          const wz = (cz + 0.15 + cellHash(cx, cz, 12) * 0.7) * treeCellSize;
          const dx = wx - px;
          const dz = wz - pz;
          const rDist = heightField.sampleRoadDist(wx, wz);
          const wy = heightField.sampleHeight(wx, wz);
          heightField.sampleNormal(wx, wz, tmpN);
          const slope = 1 - tmpN.y;
          const cityCore = Math.abs(wx - 20) < 210 && Math.abs(wz - 120) < 200;
          const valid =
            cellHash(cx, cz, 13) > 0.32 &&
            !cityCore &&
            dx * dx + dz * dz <= treeRadius * treeRadius &&
            rDist > track.barrierOffset + 14 &&
            wy > 0.8 &&
            wy < 28 &&
            slope < 0.24;
          if (valid) {
            const sc = 0.78 + cellHash(cx, cz, 14) * 0.85;
            dummy.position.set(wx, wy - 0.18, wz);
            dummy.rotation.set(0, cellHash(cx, cz, 15) * Math.PI * 2, 0);
            dummy.scale.set(sc, sc * (0.9 + cellHash(cx, cz, 16) * 0.3), sc);
            dummy.updateMatrix();
            trunkInst.setMatrixAt(idx, dummy.matrix);
            crownInst.setMatrixAt(idx, dummy.matrix);
            tmpCol.setHSL(0.26 + (cellHash(cx, cz, 17) - 0.5) * 0.05, 0.34, 0.54 + cellHash(cx, cz, 18) * 0.16);
            crownInst.setColorAt(idx, tmpCol);
          } else {
            dummy.scale.set(0, 0, 0);
            dummy.updateMatrix();
            trunkInst.setMatrixAt(idx, dummy.matrix);
            crownInst.setMatrixAt(idx, dummy.matrix);
          }
          idx++;
        }
      }
      trunkInst.instanceMatrix.needsUpdate = true;
      crownInst.instanceMatrix.needsUpdate = true;
      if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    }
  };

  const update = (camPos: THREE.Vector3, activeQuality: GraphicsQuality) => {
    const lod0Dist = activeQuality === 'low' ? 190 : activeQuality === 'medium' ? 280 : activeQuality === 'high' ? 380 : 520;
    const lod1Dist = activeQuality === 'low' ? 420 : activeQuality === 'medium' ? 580 : activeQuality === 'high' ? 760 : 980;
    const lod0Sq = lod0Dist * lod0Dist;
    const lod1Sq = lod1Dist * lod1Dist;

    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const dx = ch.cx - camPos.x;
      const dz = ch.cz - camPos.z;
      const dSq = dx * dx + dz * dz;
      const targetLod = dSq <= lod0Sq ? 0 : dSq <= lod1Sq ? 1 : 2;
      if (targetLod !== ch.currentLod) {
        ch.currentLod = targetLod;
        ch.mesh.geometry = ch.lods[targetLod];
      }
    }

    refreshProximityFlora(camPos.x, camPos.z);
  };

  return {
    group,
    heightField,
    update,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
