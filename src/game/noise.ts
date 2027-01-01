// Seeded 2D/3D Perlin gradient noise, FBM, ridged mountains, and Bridson Poisson-disc sampling

export interface PerlinNoise {
  noise2D: (x: number, y: number) => number;
  noise3D: (x: number, y: number, z: number) => number;
  fbm2D: (x: number, y: number, octaves?: number, lacunarity?: number, gain?: number) => number;
  ridgedFbm2D: (x: number, y: number, octaves?: number) => number;
  domainWarp2D: (x: number, y: number, strength?: number, freq?: number) => number;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + t * (b - a);
}

function grad2(hash: number, x: number, y: number): number {
  switch (hash & 7) {
    case 0: return x + y;
    case 1: return -x + y;
    case 2: return x - y;
    case 3: return -x - y;
    case 4: return x;
    case 5: return -x;
    case 6: return y;
    default: return -y;
  }
}

function grad3(hash: number, x: number, y: number, z: number): number {
  const h = hash & 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}

export function createPerlinNoise(seed = 1337): PerlinNoise {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;

  let s = seed >>> 0;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }

  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const noise2D = (x: number, y: number): number => {
    const xi = Math.floor(x) & 255;
    const yi = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = fade(xf);
    const v = fade(yf);

    const aa = perm[perm[xi] + yi];
    const ab = perm[perm[xi] + yi + 1];
    const ba = perm[perm[xi + 1] + yi];
    const bb = perm[perm[xi + 1] + yi + 1];

    const x1 = lerp(grad2(aa, xf, yf), grad2(ba, xf - 1, yf), u);
    const x2 = lerp(grad2(ab, xf, yf - 1), grad2(bb, xf - 1, yf - 1), u);
    return lerp(x1, x2, v);
  };

  const noise3D = (x: number, y: number, z: number): number => {
    const xi = Math.floor(x) & 255;
    const yi = Math.floor(y) & 255;
    const zi = Math.floor(z) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const zf = z - Math.floor(z);
    const u = fade(xf);
    const v = fade(yf);
    const w = fade(zf);

    const aaa = perm[perm[perm[xi] + yi] + zi];
    const aba = perm[perm[perm[xi] + yi + 1] + zi];
    const aab = perm[perm[perm[xi] + yi] + zi + 1];
    const abb = perm[perm[perm[xi] + yi + 1] + zi + 1];
    const baa = perm[perm[perm[xi + 1] + yi] + zi];
    const bba = perm[perm[perm[xi + 1] + yi + 1] + zi];
    const bab = perm[perm[perm[xi + 1] + yi] + zi + 1];
    const bbb = perm[perm[perm[xi + 1] + yi + 1] + zi + 1];

    const x1 = lerp(grad3(aaa, xf, yf, zf), grad3(baa, xf - 1, yf, zf), u);
    const x2 = lerp(grad3(aba, xf, yf - 1, zf), grad3(bba, xf - 1, yf - 1, zf), u);
    const y1 = lerp(x1, x2, v);

    const x3 = lerp(grad3(aab, xf, yf, zf - 1), grad3(bab, xf - 1, yf, zf - 1), u);
    const x4 = lerp(grad3(abb, xf, yf - 1, zf - 1), grad3(bbb, xf - 1, yf - 1, zf - 1), u);
    const y2 = lerp(x3, x4, v);

    return lerp(y1, y2, w);
  };

  const fbm2D = (x: number, y: number, octaves = 5, lacunarity = 2.02, gain = 0.5): number => {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise2D(x * freq, y * freq);
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return norm > 0 ? sum / norm : 0;
  };

  const ridgedFbm2D = (x: number, y: number, octaves = 4): number => {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(noise2D(x * freq, y * freq));
      sum += amp * n * n;
      norm += amp;
      freq *= 2.1;
      amp *= 0.48;
    }
    return norm > 0 ? sum / norm : 0;
  };

  const domainWarp2D = (x: number, y: number, strength = 18, freq = 0.004): number => {
    const qx = fbm2D(x * freq, y * freq, 3);
    const qy = fbm2D(x * freq + 5.2, y * freq + 1.3, 3);
    return fbm2D((x + qx * strength) * freq, (y + qy * strength) * freq, 4);
  };

  return { noise2D, noise3D, fbm2D, ridgedFbm2D, domainWarp2D };
}

export interface Point2D {
  x: number;
  z: number;
}

/**
 * Bridson's O(N) Poisson-disc sampling for organic, evenly spaced non-clumping
 * placement of trees, boulders, shrubs, and trackside prop clusters.
 */
export function poissonDisc2D(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  minDist: number,
  rand: () => number,
  maxAttempts = 22,
  maxPoints = 900,
): Point2D[] {
  const width = maxX - minX;
  const height = maxZ - minZ;
  if (width <= 0 || height <= 0 || minDist <= 0) return [];

  const cellSize = minDist / Math.SQRT2;
  const gridW = Math.ceil(width / cellSize);
  const gridH = Math.ceil(height / cellSize);
  const grid = new Int32Array(gridW * gridH).fill(-1);

  const points: Point2D[] = [];
  const active: number[] = [];

  const insert = (x: number, z: number) => {
    const idx = points.length;
    points.push({ x, z });
    active.push(idx);
    const gx = Math.floor((x - minX) / cellSize);
    const gz = Math.floor((z - minZ) / cellSize);
    if (gx >= 0 && gx < gridW && gz >= 0 && gz < gridH) {
      grid[gz * gridW + gx] = idx;
    }
  };

  const isValid = (x: number, z: number): boolean => {
    if (x < minX || x > maxX || z < minZ || z > maxZ) return false;
    const gx = Math.floor((x - minX) / cellSize);
    const gz = Math.floor((z - minZ) / cellSize);
    const minSq = minDist * minDist;
    const x0 = Math.max(0, gx - 2);
    const x1 = Math.min(gridW - 1, gx + 2);
    const z0 = Math.max(0, gz - 2);
    const z1 = Math.min(gridH - 1, gz + 2);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const idx = grid[cz * gridW + cx];
        if (idx >= 0) {
          const pt = points[idx];
          const dx = x - pt.x;
          const dz = z - pt.z;
          if (dx * dx + dz * dz < minSq) return false;
        }
      }
    }
    return true;
  };

  insert(minX + rand() * width, minZ + rand() * height);

  while (active.length > 0 && points.length < maxPoints) {
    const aIdx = Math.floor(rand() * active.length);
    const p = points[active[aIdx]];
    let found = false;

    for (let k = 0; k < maxAttempts; k++) {
      const angle = rand() * Math.PI * 2;
      const dist = minDist * (1 + rand());
      const nx = p.x + Math.cos(angle) * dist;
      const nz = p.z + Math.sin(angle) * dist;
      if (isValid(nx, nz)) {
        insert(nx, nz);
        found = true;
        break;
      }
    }

    if (!found) {
      active[aIdx] = active[active.length - 1];
      active.pop();
    }
  }

  return points;
}

export interface TrackTerrainSample {
  x: number;
  y: number;
  z: number;
  zone: string;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Evaluates the continuous world heightfield combining Perlin FBM rolling hills,
 * ridged mountain peaks in the northern range, a recessed bay basin, and smooth
 * roadbed carving beneath the spline circuit so nothing ever clips through asphalt.
 */
export function evaluateTerrainHeight(
  x: number,
  z: number,
  noise: PerlinNoise,
  samples: TrackTerrainSample[],
  barrierOffset: number,
): { height: number; roadDist: number; waterMask: number } {
  // Smooth nearest-track sample distance (stride 2 for fast terrain building)
  let minSq = Infinity;
  let nearestY = 0;
  let nearestZone = 'city';
  for (let i = 0; i < samples.length; i += 2) {
    const s = samples[i];
    const dx = x - s.x;
    const dz = z - s.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < minSq) {
      minSq = dSq;
      nearestY = s.y;
      nearestZone = s.zone;
    }
  }
  const roadDist = Math.sqrt(minSq);

  // Rolling Perlin base hills + northern mountain ridge range relocated far north away from the main city
  const baseRoll = (noise.fbm2D(x * 0.0022, z * 0.0022, 4) * 0.5 + 0.5) * 11 - 1.8;
  const ridgeMask = smoothstep(-340, -720, z);
  const ridged = noise.ridgedFbm2D(x * 0.0028 + 11.4, z * 0.0028 - 7.1, 4);
  const mountainLift = ridgeMask * (16 + ridged * 72);

  // Distant horizon framing hills well outside the main city & coastal basin
  const outerRing = smoothstep(820, 1280, Math.hypot(x - 240, z - 80));
  const frameHills = outerRing * (14 + noise.ridgedFbm2D(x * 0.0018, z * 0.0018, 3) * 32);

  // Wide flat coastal metropolitan plain covering main city + west expansion grid
  const cityMask =
    (1 - smoothstep(460, 560, Math.abs(x + 90))) *
    (1 - smoothstep(265, 390, Math.abs(z - 115)));

  // Lock the new connected road expansion basin flat at y = 0.0 (zero floating/sunken asphalt!)
  const expansionFlat =
    (1 - smoothstep(-20, 40, x)) * smoothstep(-560, -490, x) *
    smoothstep(-160, -118, z) * (1 - smoothstep(336, 395, z));

  let h = (baseRoll * (1 - cityMask * 0.96) + mountainLift * (1 - cityMask) + frameHills) * (1 - expansionFlat);

  // Recessed bay basin beneath the suspension bridge & southern coastline
  const baySouth = smoothstep(265, 365, z);
  const bayEast = smoothstep(65, 175, x);
  const bayWest = 1 - smoothstep(660, 820, x);
  const bayMask = Math.max(baySouth * bayEast * bayWest, smoothstep(520, 680, z));
  h = h * (1 - bayMask) + -4.6 * bayMask;

  // Subtle carved corridor right under the spline road (never touches bridge water or flat city expansion junctions)
  if (nearestZone !== 'bridge') {
    const corridor = 1 - smoothstep(barrierOffset + 2, barrierOffset + 34, roadDist);
    const roadTargetY = nearestY - 1.35;
    h = h * (1 - corridor) + roadTargetY * corridor;
  }

  // Keep the new connected East/West avenues flush at y = 0.0 outside the main road slab so physics & visuals match
  const onWestEastAve = Math.abs(x) > 12 && x > -480 && x < 268 && Math.abs(z - (-52)) < 14;
  const onSouthEastAve = x > 12 && x < 268 && Math.abs(z - 262) < 14;
  if (onWestEastAve || onSouthEastAve || (x < -16 && x > -490 && z > -130 && z < 340)) {
    h = 0;
  }

  return { height: h, roadDist, waterMask: bayMask };
}
