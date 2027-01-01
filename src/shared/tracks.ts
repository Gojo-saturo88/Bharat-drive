import type { TrackId, TrackZoneId } from './types.ts';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackSample {
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent x (horizontal normalized)
  tz: number; // unit tangent z (horizontal normalized)
  nx: number; // unit right normal x
  nz: number; // unit right normal z
  s: number; // cumulative arc length
  t: number; // normalized 0..1
  slope: number; // dy / ds
  curvature: number; // signed turn curvature (+ turns toward +normal)
  bankAngle: number; // superelevation roll radians (+ raises right edge)
  racingLineOffset: number; // optimal lateral offset in world units (outside -> apex -> outside)
  zone: TrackZoneId;
}

export interface BoostPadDef {
  t: number; // 0..1 normalized position along track
  lateral: number; // offset from centerline (-0.5..0.5 of halfWidth)
}

export interface TrackZoneMeta {
  id: TrackZoneId;
  label: string;
  startT: number;
  endT: number;
  color: string;
}

export interface TrackDef {
  id: TrackId;
  name: string;
  region: string;
  difficulty: 'Open World';
  roadWidth: number;
  barrierOffset: number;
  lapsDefault: number;
  skyTop: string;
  skyHorizon: string;
  fogColor: string;
  fogDensity: number;
  groundColor: string;
  curbPrimary: string;
  curbSecondary: string;
  sunColor: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  nightMode: boolean;
  controlPoints: Vec3[];
  boostPads: BoostPadDef[];
  zones: TrackZoneMeta[];
  samples: TrackSample[];
  length: number;
  checkpoints: number[];
}

export const GRAND_ZONES: TrackZoneMeta[] = [
  { id: 'city', label: 'Bazaar & Old City', startT: 0.0, endT: 0.21, color: '#F59E0B' },
  { id: 'bridge', label: 'River Ghats & Bridge', startT: 0.21, endT: 0.37, color: '#38BDF8' },
  { id: 'highway', label: 'NH Highway & Fields', startT: 0.37, endT: 0.56, color: '#EAB308' },
  { id: 'mountain', label: 'Hill Pass', startT: 0.56, endT: 0.81, color: '#FB7185' },
  { id: 'tunnel', label: 'Ridge Tunnel', startT: 0.81, endT: 0.92, color: '#A78BFA' },
];

export function zoneForT(t: number): TrackZoneId {
  const norm = ((t % 1) + 1) % 1;
  if (norm >= 0.21 && norm < 0.37) return 'bridge';
  if (norm >= 0.37 && norm < 0.56) return 'highway';
  if (norm >= 0.56 && norm < 0.81) return 'mountain';
  if (norm >= 0.81 && norm < 0.92) return 'tunnel';
  return 'city';
}

export function getZoneMeta(id: TrackZoneId): TrackZoneMeta {
  return GRAND_ZONES.find((z) => z.id === id) ?? GRAND_ZONES[0];
}

function evalCentripetalCatmullRom3D(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number, alpha = 0.5): Vec3 {
  const tj = (ti: number, a: Vec3, b: Vec3) => {
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    return Math.pow(Math.max(0.001, d), alpha) + ti;
  };
  const t0 = 0;
  const t1 = tj(t0, p0, p1);
  const t2 = tj(t1, p1, p2);
  const t3 = tj(t2, p2, p3);
  const u = t1 + (t2 - t1) * t;

  const mixV = (a: Vec3, b: Vec3, w0: number, w1: number): Vec3 => ({
    x: ((w1 - u) * a.x + (u - w0) * b.x) / Math.max(1e-5, w1 - w0),
    y: ((w1 - u) * a.y + (u - w0) * b.y) / Math.max(1e-5, w1 - w0),
    z: ((w1 - u) * a.z + (u - w0) * b.z) / Math.max(1e-5, w1 - w0),
  });

  const a1 = mixV(p0, p1, t0, t1);
  const a2 = mixV(p1, p2, t1, t2);
  const a3 = mixV(p2, p3, t2, t3);
  const b1 = mixV(a1, a2, t0, t2);
  const b2 = mixV(a2, a3, t1, t3);
  return mixV(b1, b2, t1, t2);
}

/** Returns road height at a signed lateral offset taking spline banking into account. */
export function sampleBankedRoadY(sample: TrackSample, lateral: number): number {
  return sample.y + Math.sin(sample.bankAngle) * lateral;
}

function buildSamples(controlPoints: Vec3[], totalSamples = 560): { samples: TrackSample[]; length: number } {
  const n = controlPoints.length;
  const denseCount = n * 48;
  const raw: Vec3[] = [];

  for (let i = 0; i < denseCount; i++) {
    const u = (i / denseCount) * n;
    const seg = Math.floor(u) % n;
    const t = u - Math.floor(u);
    const p0 = controlPoints[(seg - 1 + n) % n];
    const p1 = controlPoints[seg];
    const p2 = controlPoints[(seg + 1) % n];
    const p3 = controlPoints[(seg + 2) % n];
    const pt = evalCentripetalCatmullRom3D(p0, p1, p2, p3, t, 0.5);
    raw.push({ x: pt.x, y: Math.max(0, pt.y), z: pt.z });
  }

  const cumLen: number[] = [0];
  let totalLen = 0;
  for (let i = 1; i <= denseCount; i++) {
    const a = raw[i - 1];
    const b = raw[i % denseCount];
    totalLen += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    cumLen.push(totalLen);
  }

  const pts: Vec3[] = [];
  let cursor = 0;
  for (let i = 0; i < totalSamples; i++) {
    const target = (i / totalSamples) * totalLen;
    while (cursor < denseCount - 1 && cumLen[cursor + 1] < target) cursor++;
    const segLen = Math.max(1e-5, cumLen[cursor + 1] - cumLen[cursor]);
    const frac = (target - cumLen[cursor]) / segLen;
    const a = raw[cursor];
    const b = raw[(cursor + 1) % denseCount];
    pts.push({
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
      z: a.z + (b.z - a.z) * frac,
    });
  }

  // Smooth elevation slightly to guarantee velvety crests & dips
  const smoothY = new Array<number>(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    let sum = 0;
    for (let k = -3; k <= 3; k++) {
      sum += pts[(i + k + totalSamples) % totalSamples].y;
    }
    smoothY[i] = sum / 7;
  }

  // Compute raw curvature first so superelevation banking can be smoothed smoothly across corners
  const rawCurvature = new Array<number>(totalSamples);
  const rawBank = new Array<number>(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    const prev = pts[(i - 2 + totalSamples) % totalSamples];
    const curr = pts[i];
    const next = pts[(i + 2) % totalSamples];
    const dx1 = curr.x - prev.x;
    const dz1 = curr.z - prev.z;
    const dx2 = next.x - curr.x;
    const dz2 = next.z - curr.z;
    const cross = dx1 * dz2 - dz1 * dx2;
    const l1 = Math.hypot(dx1, dz1) || 1;
    const l2 = Math.hypot(dx2, dz2) || 1;
    const curv = cross / (l1 * l2 + 1e-5);
    rawCurvature[i] = curv;
    const zone = zoneForT(i / totalSamples);
    // Gentle thrilling banking on sweeping Highway & Mountain curves; level inside City, Bridge, Tunnel
    const bankGain = zone === 'mountain' ? 0.85 : zone === 'highway' ? 0.72 : 0;
    rawBank[i] = Math.max(-0.145, Math.min(0.145, -curv * bankGain));
  }

  // Compute optimal racing line lateral offsets (outside entry -> inside apex -> outside exit)
  const rawApex = new Array<number>(totalSamples);
  const halfTrackUse = 7.4; // keep well inside white lines & apex kerbs (roadWidth 23 -> half 11.5)
  for (let i = 0; i < totalSamples; i++) {
    const cHere = rawCurvature[i];
    const cEntry = rawCurvature[(i + 12) % totalSamples];
    const cExit = rawCurvature[(i - 12 + totalSamples) % totalSamples];
    // Push outside for upcoming/exiting bend, hug inside for peak curvature right here
    const insidePull = Math.max(-1, Math.min(1, cHere * 12.5)) * halfTrackUse;
    const entrySwing = -Math.max(-1, Math.min(1, cEntry * 10.5)) * (halfTrackUse * 0.65);
    const exitSwing = -Math.max(-1, Math.min(1, cExit * 10.5)) * (halfTrackUse * 0.55);
    rawApex[i] = Math.max(-halfTrackUse, Math.min(halfTrackUse, insidePull * 1.1 + (entrySwing + exitSwing) * 0.52));
  }

  const samples: TrackSample[] = [];
  for (let i = 0; i < totalSamples; i++) {
    const prev = pts[(i - 1 + totalSamples) % totalSamples];
    const curr = pts[i];
    const next = pts[(i + 1) % totalSamples];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const hLen = Math.hypot(dx, dz) || 1;
    const tx = dx / hLen;
    const tz = dz / hLen;
    const nx = -tz;
    const nz = tx;

    const dy = smoothY[(i + 1) % totalSamples] - smoothY[(i - 1 + totalSamples) % totalSamples];
    const slope = Math.max(-0.35, Math.min(0.35, dy / hLen));
    const t = i / totalSamples;

    let bankSum = 0;
    let lineSum = 0;
    for (let k = -5; k <= 5; k++) {
      const idx = (i + k + totalSamples) % totalSamples;
      bankSum += rawBank[idx];
      lineSum += rawApex[idx];
    }

    samples.push({
      x: curr.x,
      y: smoothY[i],
      z: curr.z,
      tx,
      tz,
      nx,
      nz,
      s: t * totalLen,
      t,
      slope,
      curvature: rawCurvature[i] * 0.5,
      bankAngle: bankSum / 11,
      racingLineOffset: lineSum / 11,
      zone: zoneForT(t),
    });
  }

  return { samples, length: totalLen };
}

function createGrandTrack(): TrackDef {
  // Large scenic closed route (~2.7 km) traversing:
  // City Boulevard -> Elevated Suspension Bridge over Bay -> Fast Highway ->
  // Elevated Mountain Switchbacks (peak ~26m) -> Enclosed Mountain Tunnel -> Back to City!
  const controlPoints: Vec3[] = [
    // CITY (flat y=0..1)
    { x: 0, y: 0, z: -20 },
    { x: 0, y: 0, z: 130 },
    { x: 0, y: 0, z: 270 },
    { x: 52, y: 1, z: 375 },
    // BRIDGE over bay water (climbs to y=15, spanning open water x=140..420)
    { x: 165, y: 12, z: 405 },
    { x: 295, y: 16, z: 405 },
    { x: 425, y: 12, z: 405 },
    // HIGHWAY (wide sweeping expressway descending gently to y=3)
    { x: 550, y: 4, z: 350 },
    { x: 600, y: 2, z: 215 },
    { x: 590, y: 3, z: 45 },
    { x: 560, y: 5, z: -135 },
    // MOUNTAIN ROADS with dramatic elevation & sweeping switchbacks (up to y=26!)
    { x: 510, y: 13, z: -285 },
    { x: 405, y: 23, z: -365 },
    { x: 280, y: 27, z: -305 },
    { x: 230, y: 25, z: -415 },
    { x: 95, y: 22, z: -435 },
    // TUNNEL descending straight through ridge rock back toward city
    { x: -12, y: 14, z: -355 },
    { x: -12, y: 5, z: -225 },
    { x: 0, y: 0, z: -115 },
  ];

  const { samples, length } = buildSamples(controlPoints, 560);
  const checkpointCount = 10;
  const checkpoints: number[] = [];
  for (let i = 0; i < checkpointCount; i++) {
    checkpoints.push(Math.floor((i / checkpointCount) * samples.length));
  }

  return {
    id: 'grand_loop',
    name: 'Bharat Open World',
    region: 'City · Bazaar · Riverside · Highway · Village · Mountains',
    difficulty: 'Open World',
    roadWidth: 23,
    barrierOffset: 15.8,
    lapsDefault: 3,
    skyTop: '#242347',
    skyHorizon: '#F29F67',
    fogColor: '#C88D68',
    fogDensity: 0.00088,
    groundColor: '#4E6E3B',
    curbPrimary: '#D62828',
    curbSecondary: '#F2F4F7',
    sunColor: '#FFBA7A',
    sunIntensity: 2.85,
    sunPos: [340, 128, 220],
    hemiSky: '#F0A474',
    hemiGround: '#3E363A',
    hemiIntensity: 0.85,
    nightMode: false,
    controlPoints,
    boostPads: [
      { t: 0.06, lateral: 0.0 },
      { t: 0.28, lateral: 0.0 },
      { t: 0.45, lateral: -0.25 },
      { t: 0.67, lateral: 0.2 },
      { t: 0.88, lateral: 0.0 },
    ],
    zones: GRAND_ZONES,
    samples,
    length,
    checkpoints,
  };
}

export const GRAND_TRACK: TrackDef = createGrandTrack();

export const TRACKS: Record<TrackId, TrackDef> = {
  grand_loop: GRAND_TRACK,
};

export const TRACK_LIST: TrackDef[] = [GRAND_TRACK];

export function getTrack(_id?: string): TrackDef {
  return GRAND_TRACK;
}

export function getGridTransform(track: TrackDef, slotIndex: number): { x: number; y: number; z: number; heading: number } {
  const n = track.samples.length;
  const row = Math.floor(slotIndex / 2);
  const side = slotIndex % 2 === 0 ? -1 : 1;
  const sampleIdx = (n - 8 - row * 6 + n) % n;
  const sample = track.samples[sampleIdx];
  const lateralOffset = side * 4.2;
  return {
    x: sample.x + sample.nx * lateralOffset,
    y: sample.y,
    z: sample.z + sample.nz * lateralOffset,
    heading: Math.atan2(sample.tx, sample.tz),
  };
}

export function findClosestTrackPoint(
  track: TrackDef,
  x: number,
  z: number,
  hintIndex?: number,
): { index: number; distance: number; lateral: number; sample: TrackSample } {
  const samples = track.samples;
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < n) {
    const window = 34;
    for (let offset = -window; offset <= window; offset++) {
      const i = (hintIndex + offset + n) % n;
      const s = samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
  }

  if (bestDistSq > 55 * 55 || hintIndex === undefined) {
    bestDistSq = Infinity;
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
  }

  const sample = samples[bestIdx];
  const dx = x - sample.x;
  const dz = z - sample.z;
  const lateral = dx * sample.nx + dz * sample.nz;
  return { index: bestIdx, distance: Math.sqrt(bestDistSq), lateral, sample };
}
