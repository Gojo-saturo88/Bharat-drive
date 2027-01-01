import type { IndianNpcRole, NpcAiState } from './npcAi.ts';
import type { ColliderResolution, SpatialColliderGrid } from './worldColliders.ts';

/** Lightweight pedestrian obstacle exported each tick so traffic vehicles can yield safely. */
export interface PedestrianHazard {
  x: number;
  z: number;
  vx: number;
  vz: number;
  crossing: boolean;
}

/** Footprint of a parked or stationary vehicle used to keep NPC spawns clear of cars. */
export interface VehicleFootprint {
  x: number;
  z: number;
  radius: number;
}

export type DayPeriodId = 'morning' | 'midday' | 'dusk' | 'night';

export interface LivingCityRoutine {
  state: NpcAiState;
  durationSec: number;
  speedScale: number;
  crossRoadBias: number;
}

export interface SafeSpawnResult {
  x: number;
  z: number;
  lat: number;
  adjusted: boolean;
}

/**
 * Resolves a continuous day period from the engine's nightFactor (0 = noon, 1 = midnight)
 * and dayClockSec (120 s cycle matching RacingEngine's cosine sun curve).
 */
export function resolveDayPeriod(nightFactor: number, dayClockSec = 30): DayPeriodId {
  if (nightFactor >= 0.72) return 'night';
  if (nightFactor <= 0.25) return 'midday';
  const phase = ((dayClockSec % 120) + 120) % 120 / 120;
  // Cosine curve descends toward midnight on [0, 0.5) and brightens toward noon on [0.5, 1).
  return phase < 0.5 ? 'dusk' : 'morning';
}

function deterministic01(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

interface WeightedActivity {
  state: NpcAiState;
  weight: number;
  minDur: number;
  maxDur: number;
  speedScale: number;
}

const ROLE_PERIOD_ACTIVITIES: Record<IndianNpcRole, Record<DayPeriodId, WeightedActivity[]>> = {
  office_worker: {
    morning: [
      { state: 'WALKING', weight: 0.45, minDur: 10, maxDur: 18, speedScale: 1.15 },
      { state: 'RUNNING', weight: 0.22, minDur: 6, maxDur: 11, speedScale: 1.25 },
      { state: 'PHONE', weight: 0.16, minDur: 5, maxDur: 9, speedScale: 0.8 },
      { state: 'WAITING', weight: 0.17, minDur: 4, maxDur: 8, speedScale: 0.9 },
    ],
    midday: [
      { state: 'SHOP', weight: 0.28, minDur: 7, maxDur: 12, speedScale: 0.92 },
      { state: 'TALKING', weight: 0.24, minDur: 6, maxDur: 10, speedScale: 0.85 },
      { state: 'WALKING', weight: 0.28, minDur: 9, maxDur: 16, speedScale: 1.0 },
      { state: 'SITTING', weight: 0.2, minDur: 8, maxDur: 15, speedScale: 0.85 },
    ],
    dusk: [
      { state: 'GO_HOME', weight: 0.4, minDur: 12, maxDur: 20, speedScale: 1.12 },
      { state: 'SHOP', weight: 0.22, minDur: 7, maxDur: 12, speedScale: 0.95 },
      { state: 'WALKING', weight: 0.22, minDur: 9, maxDur: 15, speedScale: 1.05 },
      { state: 'PHONE', weight: 0.16, minDur: 5, maxDur: 9, speedScale: 0.85 },
    ],
    night: [
      { state: 'GO_HOME', weight: 0.55, minDur: 12, maxDur: 20, speedScale: 1.05 },
      { state: 'PHONE', weight: 0.2, minDur: 5, maxDur: 9, speedScale: 0.8 },
      { state: 'WAITING', weight: 0.25, minDur: 5, maxDur: 10, speedScale: 0.85 },
    ],
  },
  shopkeeper: {
    morning: [
      { state: 'SHOP', weight: 0.48, minDur: 10, maxDur: 16, speedScale: 0.88 },
      { state: 'WAITING', weight: 0.24, minDur: 6, maxDur: 11, speedScale: 0.85 },
      { state: 'WALKING', weight: 0.16, minDur: 7, maxDur: 12, speedScale: 0.92 },
      { state: 'TALKING', weight: 0.12, minDur: 6, maxDur: 11, speedScale: 0.85 },
    ],
    midday: [
      { state: 'SHOP', weight: 0.5, minDur: 10, maxDur: 18, speedScale: 0.86 },
      { state: 'TALKING', weight: 0.26, minDur: 7, maxDur: 12, speedScale: 0.85 },
      { state: 'WAITING', weight: 0.14, minDur: 6, maxDur: 10, speedScale: 0.85 },
      { state: 'PHONE', weight: 0.1, minDur: 5, maxDur: 9, speedScale: 0.82 },
    ],
    dusk: [
      { state: 'SHOP', weight: 0.42, minDur: 9, maxDur: 16, speedScale: 0.9 },
      { state: 'TALKING', weight: 0.3, minDur: 7, maxDur: 13, speedScale: 0.88 },
      { state: 'WALKING', weight: 0.16, minDur: 8, maxDur: 14, speedScale: 0.95 },
      { state: 'SITTING', weight: 0.12, minDur: 8, maxDur: 14, speedScale: 0.82 },
    ],
    night: [
      { state: 'GO_HOME', weight: 0.4, minDur: 10, maxDur: 18, speedScale: 0.92 },
      { state: 'SHOP', weight: 0.3, minDur: 7, maxDur: 13, speedScale: 0.85 },
      { state: 'SITTING', weight: 0.3, minDur: 8, maxDur: 14, speedScale: 0.8 },
    ],
  },
  student: {
    morning: [
      { state: 'WALKING', weight: 0.38, minDur: 9, maxDur: 15, speedScale: 1.18 },
      { state: 'RUNNING', weight: 0.24, minDur: 5, maxDur: 9, speedScale: 1.24 },
      { state: 'PHONE', weight: 0.2, minDur: 5, maxDur: 9, speedScale: 0.9 },
      { state: 'TALKING', weight: 0.18, minDur: 6, maxDur: 10, speedScale: 0.9 },
    ],
    midday: [
      { state: 'TALKING', weight: 0.34, minDur: 7, maxDur: 12, speedScale: 0.95 },
      { state: 'SHOP', weight: 0.24, minDur: 7, maxDur: 12, speedScale: 0.95 },
      { state: 'PHONE', weight: 0.22, minDur: 6, maxDur: 10, speedScale: 0.88 },
      { state: 'SITTING', weight: 0.2, minDur: 8, maxDur: 14, speedScale: 0.9 },
    ],
    dusk: [
      { state: 'TALKING', weight: 0.32, minDur: 7, maxDur: 12, speedScale: 0.95 },
      { state: 'WALKING', weight: 0.3, minDur: 10, maxDur: 16, speedScale: 1.06 },
      { state: 'SITTING', weight: 0.2, minDur: 8, maxDur: 14, speedScale: 0.85 },
      { state: 'PHONE', weight: 0.18, minDur: 5, maxDur: 9, speedScale: 0.85 },
    ],
    night: [
      { state: 'GO_HOME', weight: 0.45, minDur: 10, maxDur: 16, speedScale: 1.05 },
      { state: 'PHONE', weight: 0.3, minDur: 6, maxDur: 10, speedScale: 0.82 },
      { state: 'WAITING', weight: 0.25, minDur: 6, maxDur: 10, speedScale: 0.85 },
    ],
  },
  family: {
    morning: [
      { state: 'WALKING', weight: 0.42, minDur: 10, maxDur: 16, speedScale: 0.88 },
      { state: 'SHOP', weight: 0.26, minDur: 8, maxDur: 14, speedScale: 0.86 },
      { state: 'WAITING', weight: 0.16, minDur: 6, maxDur: 10, speedScale: 0.84 },
      { state: 'TALKING', weight: 0.16, minDur: 7, maxDur: 12, speedScale: 0.85 },
    ],
    midday: [
      { state: 'SHOP', weight: 0.38, minDur: 9, maxDur: 16, speedScale: 0.86 },
      { state: 'SITTING', weight: 0.28, minDur: 10, maxDur: 18, speedScale: 0.82 },
      { state: 'TALKING', weight: 0.2, minDur: 7, maxDur: 12, speedScale: 0.85 },
      { state: 'WALKING', weight: 0.14, minDur: 8, maxDur: 14, speedScale: 0.88 },
    ],
    dusk: [
      { state: 'SITTING', weight: 0.32, minDur: 10, maxDur: 18, speedScale: 0.8 },
      { state: 'WALKING', weight: 0.3, minDur: 10, maxDur: 16, speedScale: 0.86 },
      { state: 'TALKING', weight: 0.22, minDur: 7, maxDur: 12, speedScale: 0.84 },
      { state: 'SHOP', weight: 0.16, minDur: 8, maxDur: 13, speedScale: 0.86 },
    ],
    night: [
      { state: 'GO_HOME', weight: 0.6, minDur: 12, maxDur: 20, speedScale: 0.88 },
      { state: 'WAITING', weight: 0.2, minDur: 6, maxDur: 10, speedScale: 0.82 },
      { state: 'SITTING', weight: 0.2, minDur: 8, maxDur: 14, speedScale: 0.8 },
    ],
  },
  elderly: {
    morning: [
      { state: 'WALKING', weight: 0.38, minDur: 10, maxDur: 16, speedScale: 0.78 },
      { state: 'SITTING', weight: 0.34, minDur: 12, maxDur: 20, speedScale: 0.74 },
      { state: 'TALKING', weight: 0.18, minDur: 8, maxDur: 14, speedScale: 0.76 },
      { state: 'WAITING', weight: 0.1, minDur: 7, maxDur: 12, speedScale: 0.76 },
    ],
    midday: [
      { state: 'SITTING', weight: 0.5, minDur: 12, maxDur: 22, speedScale: 0.72 },
      { state: 'TALKING', weight: 0.24, minDur: 8, maxDur: 14, speedScale: 0.75 },
      { state: 'SHOP', weight: 0.16, minDur: 8, maxDur: 14, speedScale: 0.76 },
      { state: 'WALKING', weight: 0.1, minDur: 8, maxDur: 12, speedScale: 0.76 },
    ],
    dusk: [
      { state: 'SITTING', weight: 0.42, minDur: 12, maxDur: 20, speedScale: 0.74 },
      { state: 'TALKING', weight: 0.3, minDur: 8, maxDur: 14, speedScale: 0.75 },
      { state: 'WALKING', weight: 0.28, minDur: 9, maxDur: 15, speedScale: 0.78 },
    ],
    night: [
      { state: 'GO_HOME', weight: 0.6, minDur: 12, maxDur: 20, speedScale: 0.78 },
      { state: 'SITTING', weight: 0.4, minDur: 10, maxDur: 18, speedScale: 0.72 },
    ],
  },
  delivery: {
    morning: [
      { state: 'RUNNING', weight: 0.38, minDur: 6, maxDur: 11, speedScale: 1.24 },
      { state: 'WALKING', weight: 0.34, minDur: 8, maxDur: 14, speedScale: 1.15 },
      { state: 'PHONE', weight: 0.16, minDur: 4, maxDur: 8, speedScale: 0.95 },
      { state: 'SHOP', weight: 0.12, minDur: 5, maxDur: 9, speedScale: 1.0 },
    ],
    midday: [
      { state: 'RUNNING', weight: 0.34, minDur: 6, maxDur: 10, speedScale: 1.2 },
      { state: 'SHOP', weight: 0.28, minDur: 5, maxDur: 10, speedScale: 1.05 },
      { state: 'WALKING', weight: 0.24, minDur: 8, maxDur: 13, speedScale: 1.1 },
      { state: 'PHONE', weight: 0.14, minDur: 4, maxDur: 8, speedScale: 0.95 },
    ],
    dusk: [
      { state: 'RUNNING', weight: 0.4, minDur: 6, maxDur: 11, speedScale: 1.24 },
      { state: 'SHOP', weight: 0.24, minDur: 5, maxDur: 10, speedScale: 1.02 },
      { state: 'WALKING', weight: 0.22, minDur: 8, maxDur: 13, speedScale: 1.12 },
      { state: 'PHONE', weight: 0.14, minDur: 4, maxDur: 7, speedScale: 0.95 },
    ],
    night: [
      { state: 'WALKING', weight: 0.42, minDur: 8, maxDur: 14, speedScale: 1.06 },
      { state: 'SHOP', weight: 0.24, minDur: 5, maxDur: 10, speedScale: 1.0 },
      { state: 'GO_HOME', weight: 0.2, minDur: 10, maxDur: 16, speedScale: 1.05 },
      { state: 'PHONE', weight: 0.14, minDur: 4, maxDur: 8, speedScale: 0.92 },
    ],
  },
  pedestrian: {
    morning: [
      { state: 'WALKING', weight: 0.48, minDur: 9, maxDur: 16, speedScale: 1.05 },
      { state: 'SHOP', weight: 0.2, minDur: 6, maxDur: 11, speedScale: 0.92 },
      { state: 'WAITING', weight: 0.16, minDur: 5, maxDur: 9, speedScale: 0.9 },
      { state: 'PHONE', weight: 0.16, minDur: 5, maxDur: 9, speedScale: 0.88 },
    ],
    midday: [
      { state: 'SHOP', weight: 0.3, minDur: 7, maxDur: 13, speedScale: 0.92 },
      { state: 'TALKING', weight: 0.24, minDur: 6, maxDur: 11, speedScale: 0.88 },
      { state: 'SITTING', weight: 0.2, minDur: 8, maxDur: 15, speedScale: 0.84 },
      { state: 'WALKING', weight: 0.26, minDur: 9, maxDur: 15, speedScale: 0.98 },
    ],
    dusk: [
      { state: 'WALKING', weight: 0.36, minDur: 9, maxDur: 16, speedScale: 0.98 },
      { state: 'TALKING', weight: 0.26, minDur: 7, maxDur: 12, speedScale: 0.88 },
      { state: 'SHOP', weight: 0.22, minDur: 7, maxDur: 12, speedScale: 0.92 },
      { state: 'SITTING', weight: 0.16, minDur: 8, maxDur: 14, speedScale: 0.84 },
    ],
    night: [
      { state: 'GO_HOME', weight: 0.48, minDur: 11, maxDur: 18, speedScale: 0.96 },
      { state: 'WALKING', weight: 0.22, minDur: 8, maxDur: 14, speedScale: 0.92 },
      { state: 'PHONE', weight: 0.16, minDur: 5, maxDur: 9, speedScale: 0.84 },
      { state: 'WAITING', weight: 0.14, minDur: 5, maxDur: 9, speedScale: 0.86 },
    ],
  },
};

const PERIOD_CROSSING_BIAS: Record<DayPeriodId, number> = {
  morning: 1.2,
  midday: 1.0,
  dusk: 1.15,
  night: 0.42,
};

/**
 * Picks a distinct, time-of-day-aware routine so NPCs across roles do not perform identical actions.
 */
export function pickLivingCityRoutine(
  role: IndianNpcRole,
  period: DayPeriodId,
  seed: number,
): LivingCityRoutine {
  const options = ROLE_PERIOD_ACTIVITIES[role][period];
  const r = deterministic01(seed * 3.17 + 0.71);
  let accum = 0;
  let chosen = options[0];
  for (let i = 0; i < options.length; i++) {
    accum += options[i].weight;
    if (r <= accum) {
      chosen = options[i];
      break;
    }
  }
  const durLerp = deterministic01(seed * 7.41 + 1.93);
  const speedJitter = 0.92 + deterministic01(seed * 5.29 + 2.37) * 0.16;
  return {
    state: chosen.state,
    durationSec: chosen.minDur + (chosen.maxDur - chosen.minDur) * durLerp,
    speedScale: chosen.speedScale * speedJitter,
    crossRoadBias: PERIOD_CROSSING_BIAS[period],
  };
}

function isBlockedByVehicle(
  x: number,
  z: number,
  npcRadius: number,
  vehicles: VehicleFootprint[] | undefined,
): boolean {
  if (!vehicles || vehicles.length === 0) return false;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    const minDist = v.radius + npcRadius;
    const dx = x - v.x;
    const dz = z - v.z;
    if (dx * dx + dz * dz < minDist * minDist) return true;
  }
  return false;
}

/**
 * Nudges an initial or relocated NPC spawn off buildings, poles, awnings, and parked vehicles
 * while keeping them cleanly on the sidewalk corridor.
 */
export function resolveSafeNpcSpawn(
  centerX: number,
  centerZ: number,
  wy: number,
  baseLat: number,
  side: 1 | -1,
  nx: number,
  nz: number,
  tx: number,
  tz: number,
  halfRoadWidth: number,
  npcRadius: number,
  colliderGrid: SpatialColliderGrid | null,
  vehicles: VehicleFootprint[] | undefined,
  colRes: ColliderResolution,
): SafeSpawnResult {
  const minAbsLat = halfRoadWidth + 1.65;
  const maxAbsLat = halfRoadWidth + 3.55;
  const clampLat = (lat: number) =>
    side > 0
      ? Math.max(minAbsLat, Math.min(maxAbsLat, lat))
      : Math.max(-maxAbsLat, Math.min(-minAbsLat, lat));

  const latOffsets = [0, -0.55, 0.55, -1.1, 1.1];
  const tangOffsets = [0, 1.8, -1.8, 3.6, -3.6];

  for (let ti = 0; ti < tangOffsets.length; ti++) {
    const tOff = tangOffsets[ti];
    for (let li = 0; li < latOffsets.length; li++) {
      const candLat = clampLat(baseLat + latOffsets[li] * side);
      const cx = centerX + nx * candLat + tx * tOff;
      const cz = centerZ + nz * candLat + tz * tOff;

      let blocked = isBlockedByVehicle(cx, cz, npcRadius + 0.35, vehicles);
      if (!blocked && colliderGrid) {
        colliderGrid.resolveCircle(cx, cz, wy, 1.72, npcRadius + 0.12, colRes);
        blocked = colRes.hit;
      }

      if (!blocked) {
        return {
          x: cx,
          z: cz,
          lat: candLat,
          adjusted: ti !== 0 || li !== 0,
        };
      }
    }
  }

  // Fallback: push directly via collider resolution away from curb wall
  const fallbackLat = clampLat(baseLat);
  let fx = centerX + nx * fallbackLat;
  let fz = centerZ + nz * fallbackLat;
  if (colliderGrid) {
    colliderGrid.resolveCircle(fx, fz, wy, 1.72, npcRadius + 0.12, colRes);
    if (colRes.hit) {
      fx = colRes.x;
      fz = colRes.z;
    }
  }
  return { x: fx, z: fz, lat: fallbackLat, adjusted: true };
}

export interface SocialAgentView {
  wx: number;
  wz: number;
  side: 1 | -1;
  state: NpcAiState;
  currentSpeed: number;
  panicTimer: number;
  reactTimer: number;
  talkingToPlayer: boolean;
  targetCrossSide: 1 | -1 | null;
  partnerIndex: number;
  conversationYaw: number;
}

interface ActivePair {
  a: number;
  b: number;
  remainingSec: number;
}

/**
 * Coordinates paired face-to-face sidewalk conversations without per-frame heap churn.
 */
export class SocialPairCoordinator {
  private pairs: ActivePair[] = [];
  private pairScanTimer = 0;

  public release(agents: SocialAgentView[], idx: number): void {
    for (let i = this.pairs.length - 1; i >= 0; i--) {
      const p = this.pairs[i];
      if (p.a === idx || p.b === idx) {
        if (agents[p.a]) agents[p.a].partnerIndex = -1;
        if (agents[p.b]) agents[p.b].partnerIndex = -1;
        this.pairs.splice(i, 1);
      }
    }
  }

  public clear(agents: SocialAgentView[]): void {
    for (let i = 0; i < agents.length; i++) agents[i].partnerIndex = -1;
    this.pairs.length = 0;
  }

  public update(dt: number, agents: SocialAgentView[], maxPairs = 6): void {
    // 1. Maintain existing active conversations and update mutual facing yaw
    for (let i = this.pairs.length - 1; i >= 0; i--) {
      const pair = this.pairs[i];
      const a = agents[pair.a];
      const b = agents[pair.b];
      pair.remainingSec -= dt;

      const invalid =
        !a ||
        !b ||
        pair.remainingSec <= 0 ||
        a.panicTimer > 0 ||
        b.panicTimer > 0 ||
        a.reactTimer > 0 ||
        b.reactTimer > 0 ||
        a.talkingToPlayer ||
        b.talkingToPlayer ||
        a.targetCrossSide !== null ||
        b.targetCrossSide !== null ||
        a.side !== b.side;

      if (!invalid) {
        const dx = b.wx - a.wx;
        const dz = b.wz - a.wz;
        const dSq = dx * dx + dz * dz;
        if (dSq > 4.2 * 4.2 || dSq < 0.35 * 0.35) {
          a.partnerIndex = -1;
          b.partnerIndex = -1;
          this.pairs.splice(i, 1);
          continue;
        }
        const yawA = Math.atan2(dx, dz);
        const yawB = Math.atan2(-dx, -dz);
        a.state = 'TALKING';
        b.state = 'TALKING';
        a.currentSpeed = 0;
        b.currentSpeed = 0;
        a.conversationYaw = yawA;
        b.conversationYaw = yawB;
      } else {
        if (a) a.partnerIndex = -1;
        if (b) b.partnerIndex = -1;
        this.pairs.splice(i, 1);
      }
    }

    // 2. Periodically pair nearby eligible stationary/social sidewalk NPCs
    this.pairScanTimer -= dt;
    if (this.pairScanTimer > 0 || this.pairs.length >= maxPairs) return;
    this.pairScanTimer = 1.25;

    for (let i = 0; i < agents.length && this.pairs.length < maxPairs; i++) {
      const a = agents[i];
      if (!this.isEligibleForPairing(a)) continue;

      let bestJ = -1;
      let bestDistSq = 3.2 * 3.2;
      for (let j = i + 1; j < agents.length; j++) {
        const b = agents[j];
        if (!this.isEligibleForPairing(b) || b.side !== a.side) continue;
        const dx = b.wx - a.wx;
        const dz = b.wz - a.wz;
        const dSq = dx * dx + dz * dz;
        if (dSq >= 1.1 * 1.1 && dSq <= bestDistSq) {
          bestDistSq = dSq;
          bestJ = j;
        }
      }

      if (bestJ >= 0) {
        const b = agents[bestJ];
        const dx = b.wx - a.wx;
        const dz = b.wz - a.wz;
        a.partnerIndex = bestJ;
        b.partnerIndex = i;
        a.state = 'TALKING';
        b.state = 'TALKING';
        a.currentSpeed = 0;
        b.currentSpeed = 0;
        a.conversationYaw = Math.atan2(dx, dz);
        b.conversationYaw = Math.atan2(-dx, -dz);
        const dur = 6.5 + ((i * 1.7 + bestJ * 2.3) % 5.0);
        this.pairs.push({ a: i, b: bestJ, remainingSec: dur });
      }
    }
  }

  public getActivePairCount(): number {
    return this.pairs.length;
  }

  private isEligibleForPairing(a: SocialAgentView): boolean {
    if (a.partnerIndex >= 0 || a.panicTimer > 0 || a.reactTimer > 0 || a.talkingToPlayer || a.targetCrossSide !== null) {
      return false;
    }
    return a.state === 'IDLE' || a.state === 'WAITING' || a.state === 'TALKING' || a.state === 'SHOP';
  }
}
