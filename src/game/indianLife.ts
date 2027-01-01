import * as THREE from 'three';
import { sampleBankedRoadY, type TrackDef } from '../shared/tracks.ts';
import type { GraphicsQuality } from '../shared/types.ts';
import {
  BEHAVIOR_PROFILES,
  BUNDLED_HUMAN_MODELS,
  buildCityWaypointGraph,
  generateNpcIdentity,
  pickScheduleDestination,
  type NavWaypoint,
  type NpcAiState,
  type NpcBehaviorProfile,
  type NpcBehaviorProfileId,
  type NpcDialogueInfo,
  type NpcIdentity,
} from './npcAi.ts';
import {
  getAvailableHumanCatalog,
  loadAndInstantiateHuman,
  trimHumanPrototypeCache,
  type RiggedHumanInstance,
} from './npcCharacterSystem.ts';
import { getQualityProfile } from './graphicsConfig.ts';
import {
  pickLivingCityRoutine,
  resolveDayPeriod,
  resolveSafeNpcSpawn,
  SocialPairCoordinator,
  type DayPeriodId,
  type PedestrianHazard,
  type VehicleFootprint,
} from './livingCitySimulation.ts';
import { CityNavMesh } from './npcNavMesh.ts';
import { createContactShadowTexture } from './textures.ts';
import type { ColliderResolution, SpatialColliderGrid } from './worldColliders.ts';

export const MAX_VISIBLE_NPCS = 28;
const NPC_FULL_ANIM_DIST = 28;
const NPC_THROTTLE_ANIM_DIST = 68;
const INTERACT_RANGE = 5.4;
const NPC_COLLISION_RADIUS = 0.42;
const SPATIAL_CELL_SIZE = 4.0;

export interface CowEntity {
  group: THREE.Group;
  sampleIndex: number;
  lat: number;
  targetLat: number;
  x: number;
  z: number;
  walkDir: number;
  timer: number;
}

export interface VehicleHazard {
  x: number;
  z: number;
  speed: number;
}

export interface NearbyNpcPrompt {
  npcId: string;
  name: string;
  roleLabel: string;
  distM: number;
}

interface PedestrianEntity {
  group: THREE.Group;
  shadow: THREE.Mesh;
  identity: NpcIdentity;
  profile: NpcBehaviorProfile;
  rig: RiggedHumanInstance | null;
  loadingRig: boolean;
  sampleDist: number;
  side: 1 | -1;
  baseLat: number;
  lat: number;
  dir: 1 | -1;
  walkSpeed: number;
  currentSpeed: number;
  state: NpcAiState;
  stateTimer: number;
  panicTimer: number;
  reactTimer: number;
  crossWaitTimer: number;
  targetCrossSide: 1 | -1 | null;
  crossingX: number;
  crossingZ: number;
  targetWaypoint: NavWaypoint | null;
  navPath: THREE.Vector3[];
  navPathIdx: number;
  headingYaw: number;
  turnRateRad: number;
  wx: number;
  wy: number;
  wz: number;
  distSq: number;
  stuckCheckX: number;
  stuckCheckZ: number;
  stuckTimer: number;
  dialogueLineIdx: number;
  talkingToPlayer: boolean;
  partnerIndex: number;
  conversationYaw: number;
  routineSpeedScale: number;
  frameOffset: number;
}

const PROFILE_LIST: NpcBehaviorProfileId[] = [
  'commuter',
  'shopper',
  'cautious',
  'hurried',
  'relaxed',
  'courier',
  'social',
];

function roleToProfile(role: NpcIdentity['role'], index: number): NpcBehaviorProfile {
  switch (role) {
    case 'office_worker':
      return BEHAVIOR_PROFILES.commuter;
    case 'shopkeeper':
      return BEHAVIOR_PROFILES.shopper;
    case 'elderly':
      return BEHAVIOR_PROFILES.cautious;
    case 'delivery':
      return BEHAVIOR_PROFILES.courier;
    case 'student':
      return BEHAVIOR_PROFILES[index % 2 === 0 ? 'hurried' : 'social'];
    case 'family':
      return BEHAVIOR_PROFILES.relaxed;
    default:
      return BEHAVIOR_PROFILES[PROFILE_LIST[index % PROFILE_LIST.length]];
  }
}

function angleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  return current + angleDiff(target, current) * (1 - Math.exp(-lambda * dt));
}

export class IndianLifeSystem {
  public readonly group = new THREE.Group();
  public readonly cows: CowEntity[] = [];
  private pedestrians: PedestrianEntity[] = [];
  private waypoints: NavWaypoint[] = [];
  private readonly _cullSphere = new THREE.Sphere(new THREE.Vector3(), 1.45);
  private lastVisibleNpcs = 0;
  private lastCulledNpcs = 0;
  private lastLoadedRigs = 0;
  private navMesh: CityNavMesh;
  private colliderGrid: SpatialColliderGrid | null;
  private disposables: { dispose: () => void }[] = [];
  private track: TrackDef;
  private disposed = false;
  private candidateIndices: number[] = [];
  private spatialBuckets = new Map<number, number[]>();
  private frameCounter = 0;
  private activeDialogueNpcId: string | null = null;
  private parkedVehicles: VehicleFootprint[] = [];
  private readonly socialPairs = new SocialPairCoordinator();
  private readonly crossingHazards: PedestrianHazard[] = [];
  private activeDayPeriod: DayPeriodId = 'dusk';
  private _lookTmp = new THREE.Vector3();
  private _colRes: ColliderResolution = { hit: false, x: 0, z: 0, nx: 0, nz: 0, maxPen: 0 };

  constructor(track: TrackDef, quality: GraphicsQuality, colliderGrid: SpatialColliderGrid | null = null) {
    this.track = track;
    this.colliderGrid = colliderGrid;
    const n = track.samples.length;
    const hw = track.roadWidth * 0.5;

    // Build real triangulated sidewalk + crosswalk NavMesh via three-pathfinding
    this.navMesh = new CityNavMesh(track);
    this.waypoints = buildCityWaypointGraph(track);

    const pedCount = quality === 'low' ? 16 : quality === 'medium' ? 24 : quality === 'high' ? 32 : 44;
    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(0.95, 0.95);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.disposables.push(shadowTex, shadowGeo, shadowMat);

    const cityStartS = 0.012 * track.length;
    const citySpanS = 0.215 * track.length;

    for (let i = 0; i < pedCount; i++) {
      const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const baseLat = side * (hw + 2.25 + (i % 3) * 0.35);
      const startDist = cityStartS + ((i + 0.37) / pedCount) * citySpanS;
      const identity = generateNpcIdentity(i, startDist, side, BUNDLED_HUMAN_MODELS);
      const profile = roleToProfile(identity.role, i);

      const pGroup = new THREE.Group();
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.position.y = 0.025;
      pGroup.add(shadow);
      pGroup.visible = false;
      this.group.add(pGroup);

      const u0 = ((startDist / track.length) % 1 + 1) % 1;
      const s0 = track.samples[Math.floor(u0 * n) % n];
      const wy0 = sampleBankedRoadY(s0, side * hw) + 0.16;
      const safe0 = resolveSafeNpcSpawn(
        s0.x,
        s0.z,
        wy0,
        baseLat,
        side,
        s0.nx,
        s0.nz,
        s0.tx,
        s0.tz,
        hw,
        NPC_COLLISION_RADIUS,
        this.colliderGrid,
        this.parkedVehicles,
        this._colRes,
      );
      const wx0 = safe0.x;
      const wz0 = safe0.z;
      const startLat = safe0.lat;

      const initialPick = pickScheduleDestination(
        identity.role,
        this.waypoints,
        side,
        startDist,
        0.25,
        i * 1.7 + 3,
      );
      const initialRoutine = pickLivingCityRoutine(identity.role, this.activeDayPeriod, i * 2.13 + 5);

      this.pedestrians.push({
        group: pGroup,
        shadow,
        identity,
        profile,
        rig: null,
        loadingRig: false,
        sampleDist: startDist,
        side,
        baseLat: startLat,
        lat: startLat,
        dir: i % 3 === 0 ? -1 : 1,
        walkSpeed: 1.18 * profile.walkSpeedMul + (i % 3) * 0.07,
        currentSpeed: 0,
        state: this.normalizeState(initialRoutine.state),
        stateTimer: initialRoutine.durationSec * (0.4 + (i % 5) * 0.15),
        panicTimer: 0,
        reactTimer: 0,
        crossWaitTimer: 0,
        targetCrossSide: null,
        crossingX: wx0,
        crossingZ: wz0,
        targetWaypoint: initialPick.waypoint,
        navPath: [],
        navPathIdx: 0,
        headingYaw: Math.atan2(s0.tx, s0.tz),
        turnRateRad: 0,
        wx: wx0,
        wy: wy0,
        wz: wz0,
        distSq: Infinity,
        stuckCheckX: wx0,
        stuckCheckZ: wz0,
        stuckTimer: 0,
        dialogueLineIdx: 0,
        talkingToPlayer: false,
        partnerIndex: -1,
        conversationYaw: Math.atan2(s0.tx, s0.tz),
        routineSpeedScale: initialRoutine.speedScale,
        frameOffset: i % 3,
      });
      this.candidateIndices.push(i);
    }

    // Optional uploaded custom GLB/GLTF/VRM humans
    void getAvailableHumanCatalog().then((catalog) => {
      if (this.disposed || catalog.length <= BUNDLED_HUMAN_MODELS.length) return;
      const customOnly = catalog.slice(BUNDLED_HUMAN_MODELS.length);
      for (let i = 0; i < this.pedestrians.length; i++) {
        const p = this.pedestrians[i];
        if (!p.rig && !p.loadingRig && i % 5 === 0) {
          const pick = customOnly[i % customOnly.length];
          p.identity = { ...p.identity, modelId: pick.id, modelSpec: pick, gender: pick.gender };
        }
      }
    });

    // Organic rounded Indian street cattle
    const cowCount = quality === 'low' ? 3 : 6;
    const cowBodyGeo = new THREE.CapsuleGeometry(0.4, 1.05, 6, 12);
    cowBodyGeo.rotateX(Math.PI / 2);
    const cowHumpGeo = new THREE.SphereGeometry(0.28, 10, 8);
    const cowHeadGeo = new THREE.CapsuleGeometry(0.18, 0.34, 5, 10);
    cowHeadGeo.rotateX(Math.PI / 2.4);
    const cowHornGeo = new THREE.CylinderGeometry(0.015, 0.035, 0.24, 6);
    const cowLegGeo = new THREE.CylinderGeometry(0.065, 0.052, 0.72, 7);
    const cowShadowGeo = new THREE.PlaneGeometry(2.1, 1.35);
    cowShadowGeo.rotateX(-Math.PI / 2);
    const hornMat = new THREE.MeshStandardMaterial({ color: 0xe7e5e4, roughness: 0.55 });
    const whiteCowMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f4, roughness: 0.85 });
    const brownCowMat = new THREE.MeshStandardMaterial({ color: 0x92623a, roughness: 0.88 });
    const patchCowMat = new THREE.MeshStandardMaterial({ color: 0xd6cfc2, roughness: 0.86 });
    const hoofMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.75 });
    this.disposables.push(
      cowBodyGeo,
      cowHumpGeo,
      cowHeadGeo,
      cowHornGeo,
      cowLegGeo,
      cowShadowGeo,
      hornMat,
      whiteCowMat,
      brownCowMat,
      patchCowMat,
      hoofMat,
    );

    const cowFracs = [0.045, 0.088, 0.134, 0.178, 0.26, 0.34];
    for (let i = 0; i < cowCount; i++) {
      const sampleIndex = Math.floor(cowFracs[i % cowFracs.length] * n) % n;
      const lat = (i % 2 === 0 ? 1 : -1) * (hw - 0.8 + (i % 3) * 0.9);
      const cowMat = i % 3 === 0 ? whiteCowMat : i % 3 === 1 ? brownCowMat : patchCowMat;

      const cGroup = new THREE.Group();
      const body = new THREE.Mesh(cowBodyGeo, cowMat);
      body.position.set(0, 0.92, 0);
      body.castShadow = true;

      const hump = new THREE.Mesh(cowHumpGeo, cowMat);
      hump.position.set(0, 1.24, 0.36);

      const head = new THREE.Mesh(cowHeadGeo, cowMat);
      head.position.set(0, 1.12, 0.92);

      const hornL = new THREE.Mesh(cowHornGeo, hornMat);
      hornL.position.set(-0.14, 1.32, 0.9);
      hornL.rotation.set(-0.2, 0, 0.55);
      const hornR = new THREE.Mesh(cowHornGeo, hornMat);
      hornR.position.set(0.14, 1.32, 0.9);
      hornR.rotation.set(-0.2, 0, -0.55);

      const legPositions: [number, number][] = [
        [-0.24, 0.52],
        [0.24, 0.52],
        [-0.24, -0.5],
        [0.24, -0.5],
      ];
      for (const [lx, lz] of legPositions) {
        const leg = new THREE.Mesh(cowLegGeo, hoofMat);
        leg.position.set(lx, 0.36, lz);
        leg.castShadow = true;
        cGroup.add(leg);
      }

      const cShadow = new THREE.Mesh(cowShadowGeo, shadowMat);
      cShadow.position.y = 0.03;

      cGroup.add(body, hump, head, hornL, hornR, cShadow);
      this.group.add(cGroup);

      const s = track.samples[sampleIndex];
      this.cows.push({
        group: cGroup,
        sampleIndex,
        lat,
        targetLat: lat,
        x: s.x + s.nx * lat,
        z: s.z + s.nz * lat,
        walkDir: i % 2 === 0 ? 1 : -1,
        timer: 4 + i * 1.3,
      });
    }
  }

  private normalizeState(s: NpcAiState): NpcAiState {
    switch (s) {
      case 'WALK':
        return 'WALKING';
      case 'RUN':
        return 'RUNNING';
      case 'WAIT':
        return 'WAITING';
      case 'TALK':
        return 'TALKING';
      case 'SIT':
        return 'SITTING';
      case 'AVOID_OBSTACLE':
        return 'AVOIDING';
      default:
        return s;
    }
  }

  private cellKey(x: number, z: number): number {
    const cx = Math.floor(x / SPATIAL_CELL_SIZE);
    const cz = Math.floor(z / SPATIAL_CELL_SIZE);
    return ((cx + 512) << 11) ^ (cz + 512);
  }

  private rebuildSpatialBuckets(): void {
    for (const bucket of this.spatialBuckets.values()) bucket.length = 0;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      const k = this.cellKey(p.wx, p.wz);
      let b = this.spatialBuckets.get(k);
      if (!b) {
        b = [];
        this.spatialBuckets.set(k, b);
      }
      b.push(i);
    }
  }

  private isTrafficClearForCrossing(x: number, z: number, gapM: number, playerX: number, playerZ: number, playerSpeedMs: number, hazards?: VehicleHazard[]): boolean {
    const gapSq = gapM * gapM;
    if (playerSpeedMs > 1.8) {
      const pdx = playerX - x;
      const pdz = playerZ - z;
      if (pdx * pdx + pdz * pdz < gapSq) return false;
    }
    if (hazards) {
      for (let h = 0; h < hazards.length; h++) {
        const vh = hazards[h];
        if (vh.speed < 1.5) continue;
        const dx = vh.x - x;
        const dz = vh.z - z;
        if (dx * dx + dz * dz < gapSq) return false;
      }
    }
    return true;
  }

  private findClosestThreatVehicle(
    x: number,
    z: number,
    maxRange: number,
    playerX: number,
    playerZ: number,
    playerSpeedMs: number,
    hazards?: VehicleHazard[],
  ): { x: number; z: number; speed: number; distSq: number } | null {
    let best: { x: number; z: number; speed: number; distSq: number } | null = null;
    let bestSq = maxRange * maxRange;
    if (playerSpeedMs > 2.0) {
      const pdx = playerX - x;
      const pdz = playerZ - z;
      const dSq = pdx * pdx + pdz * pdz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = { x: playerX, z: playerZ, speed: playerSpeedMs, distSq: dSq };
      }
    }
    if (hazards) {
      for (let h = 0; h < hazards.length; h++) {
        const vh = hazards[h];
        if (vh.speed < 1.8) continue;
        const dx = vh.x - x;
        const dz = vh.z - z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestSq) {
          bestSq = dSq;
          best = { x: vh.x, z: vh.z, speed: vh.speed, distSq: dSq };
        }
      }
    }
    return best;
  }

  private spawnNpcRig(p: PedestrianEntity): void {
    if (p.rig || p.loadingRig || this.disposed) return;
    // Guarantee spawn position is clear of buildings and currently parked vehicles before showing mesh
    const len = this.track.length;
    const n = this.track.samples.length;
    const hw = this.track.roadWidth * 0.5;
    const u = ((p.sampleDist / len) % 1 + 1) % 1;
    const s = this.track.samples[Math.floor(u * n) % n];
    const safe = resolveSafeNpcSpawn(
      s.x,
      s.z,
      p.wy,
      p.lat,
      p.side,
      s.nx,
      s.nz,
      s.tx,
      s.tz,
      hw,
      NPC_COLLISION_RADIUS,
      this.colliderGrid,
      this.parkedVehicles,
      this._colRes,
    );
    if (safe.adjusted) {
      p.wx = safe.x;
      p.wz = safe.z;
      p.lat = safe.lat;
      p.baseLat = safe.lat;
    }

    p.loadingRig = true;
    void loadAndInstantiateHuman(p.identity).then((rig) => {
      p.loadingRig = false;
      if (this.disposed || !rig) return;
      if (p.distSq > 175 * 175) {
        rig.dispose();
        return;
      }
      p.rig = rig;
      p.group.add(rig.group);
    });
  }

  private despawnNpcRig(p: PedestrianEntity): void {
    if (!p.rig) return;
    p.group.remove(p.rig.group);
    p.rig.dispose();
    p.rig = null;
    p.group.visible = false;
    if (this.activeDialogueNpcId === p.identity.id) {
      this.activeDialogueNpcId = null;
      p.talkingToPlayer = false;
    }
  }

  private assignNewGoal(p: PedestrianEntity, nightFactor: number, seed: number, dayClockSec = 30): void {
    const period = resolveDayPeriod(nightFactor, dayClockSec);
    const routine = pickLivingCityRoutine(p.identity.role, period, seed);
    const pick = pickScheduleDestination(
      p.identity.role,
      this.waypoints,
      p.side,
      p.sampleDist,
      nightFactor,
      seed,
    );
    p.state = this.normalizeState(routine.state);
    p.targetWaypoint = pick.waypoint;
    p.stateTimer = routine.durationSec;
    p.routineSpeedScale = routine.speedScale;

    // Occasionally choose to run for hurried/courier profiles
    if (p.state === 'WALKING' && Math.abs(Math.sin(seed * 19.7)) < p.profile.runChance) {
      p.state = 'RUNNING';
    }

    // Query real three-pathfinding NavMesh path toward destination waypoint
    if (p.targetWaypoint && this.navMesh.isReady()) {
      const path = this.navMesh.findPath(p.wx, p.wy, p.wz, p.targetWaypoint.x, p.targetWaypoint.y, p.targetWaypoint.z);
      p.navPath = path;
      p.navPathIdx = 0;
    } else {
      p.navPath = [];
      p.navPathIdx = 0;
    }
  }

  public triggerHorn(hx: number, hz: number): void {
    const hw = this.track.roadWidth * 0.5;
    for (const c of this.cows) {
      const dx = c.x - hx;
      const dz = c.z - hz;
      if (dx * dx + dz * dz < 42 * 42) {
        c.targetLat = (c.lat >= 0 ? 1 : -1) * (hw + 2.4);
        c.timer = 7.5;
      }
    }
    for (const p of this.pedestrians) {
      const dx = p.wx - hx;
      const dz = p.wz - hz;
      const dSq = dx * dx + dz * dz;
      if (dSq < 22 * 22) {
        p.panicTimer = Math.max(p.panicTimer, 2.2);
        p.reactTimer = 0.8;
        p.talkingToPlayer = false;
        if (this.activeDialogueNpcId === p.identity.id) this.activeDialogueNpcId = null;
      }
    }
  }

  public getNearbyInteractableNpc(px: number, pz: number): NearbyNpcPrompt | null {
    let best: NearbyNpcPrompt | null = null;
    let bestSq = INTERACT_RANGE * INTERACT_RANGE;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (!p.rig || !p.group.visible || p.panicTimer > 0 || p.state === 'CROSSING') continue;
      const dx = p.wx - px;
      const dz = p.wz - pz;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = {
          npcId: p.identity.id,
          name: p.identity.name,
          roleLabel: p.identity.roleLabel,
          distM: Math.sqrt(dSq),
        };
      }
    }
    return best;
  }

  public interactWithNpc(npcId: string, advance = false): NpcDialogueInfo | null {
    const p = this.pedestrians.find((x) => x.identity.id === npcId);
    if (!p || !p.rig) return null;
    if (this.activeDialogueNpcId && this.activeDialogueNpcId !== npcId) {
      const prev = this.pedestrians.find((x) => x.identity.id === this.activeDialogueNpcId);
      if (prev) prev.talkingToPlayer = false;
    }
    this.activeDialogueNpcId = npcId;
    p.talkingToPlayer = true;
    p.state = 'TALKING';
    p.currentSpeed = 0;
    p.stateTimer = 14;
    if (advance) {
      p.dialogueLineIdx = (p.dialogueLineIdx + 1) % p.identity.dialogues.length;
    }
    const lineIdx = p.dialogueLineIdx % p.identity.dialogues.length;
    return {
      npcId: p.identity.id,
      name: p.identity.name,
      roleLabel: p.identity.roleLabel,
      text: p.identity.dialogues[lineIdx],
      lineIndex: lineIdx,
      totalLines: p.identity.dialogues.length,
    };
  }

  public closeDialogue(): void {
    if (!this.activeDialogueNpcId) return;
    const prev = this.pedestrians.find((x) => x.identity.id === this.activeDialogueNpcId);
    if (prev) {
      prev.talkingToPlayer = false;
      prev.stateTimer = 1.5;
    }
    this.activeDialogueNpcId = null;
  }

  public resolveNpcCollision(
    px: number,
    pz: number,
    radius: number,
    isVehicle: boolean,
  ): { hit: boolean; pushX: number; pushZ: number; nx: number; nz: number } {
    let hit = false;
    let pushX = 0;
    let pushZ = 0;
    let nx = 0;
    let nz = 0;
    const hw = this.track.roadWidth * 0.5;

    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (!p.rig || !p.group.visible) continue;
      const dx = px - p.wx;
      const dz = pz - p.wz;
      const minDist = radius + NPC_COLLISION_RADIUS;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist) {
        const dist = Math.sqrt(dSq);
        const dirX = dist > 0.001 ? dx / dist : 1;
        const dirZ = dist > 0.001 ? dz / dist : 0;
        const pen = minDist - dist;
        if (isVehicle) {
          pushX += dirX * pen * 0.25;
          pushZ += dirZ * pen * 0.25;
          p.panicTimer = 2.4;
          p.reactTimer = 1.0;
          p.talkingToPlayer = false;
          p.targetCrossSide = null;
          p.lat = THREE.MathUtils.clamp(
            p.lat + p.side * 0.9,
            p.side > 0 ? hw + 1.55 : -(hw + 3.8),
            p.side > 0 ? hw + 3.8 : -(hw + 1.55),
          );
        } else {
          pushX += dirX * pen * 0.72;
          pushZ += dirZ * pen * 0.72;
          p.reactTimer = Math.max(p.reactTimer, 0.5);
        }
        nx = dirX;
        nz = dirZ;
        hit = true;
      }
    }
    return { hit, pushX, pushZ, nx, nz };
  }

  public resolveCowCollision(
    px: number,
    pz: number,
    radius: number,
  ): { hit: boolean; pushX: number; pushZ: number; nx: number; nz: number } {
    let hit = false;
    let pushX = 0;
    let pushZ = 0;
    let nx = 0;
    let nz = 0;
    for (let i = 0; i < this.cows.length; i++) {
      const c = this.cows[i];
      const dx = px - c.x;
      const dz = pz - c.z;
      const minDist = radius + 0.92;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist) {
        const dist = Math.sqrt(dSq);
        const dirX = dist > 0.001 ? dx / dist : 1;
        const dirZ = dist > 0.001 ? dz / dist : 0;
        const pen = minDist - dist;
        pushX += dirX * pen;
        pushZ += dirZ * pen;
        nx = dirX;
        nz = dirZ;
        hit = true;
        const hw = this.track.roadWidth * 0.5;
        c.targetLat = (c.lat >= 0 ? 1 : -1) * (hw + 1.8);
        c.timer = 6.0;
      }
    }
    return { hit, pushX, pushZ, nx, nz };
  }

  public setParkedVehicleObstacles(vehicles: VehicleFootprint[]): void {
    this.parkedVehicles = vehicles;
    const len = this.track.length;
    const n = this.track.samples.length;
    const hw = this.track.roadWidth * 0.5;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (p.state === 'CROSSING') continue;
      let overlap = false;
      for (let v = 0; v < vehicles.length; v++) {
        const veh = vehicles[v];
        const minDist = veh.radius + NPC_COLLISION_RADIUS + 0.35;
        const dx = p.wx - veh.x;
        const dz = p.wz - veh.z;
        if (dx * dx + dz * dz < minDist * minDist) {
          overlap = true;
          break;
        }
      }
      if (!overlap) continue;
      const u = ((p.sampleDist / len) % 1 + 1) % 1;
      const s = this.track.samples[Math.floor(u * n) % n];
      const safe = resolveSafeNpcSpawn(
        s.x,
        s.z,
        p.wy,
        p.lat,
        p.side,
        s.nx,
        s.nz,
        s.tx,
        s.tz,
        hw,
        NPC_COLLISION_RADIUS,
        this.colliderGrid,
        this.parkedVehicles,
        this._colRes,
      );
      p.wx = safe.x;
      p.wz = safe.z;
      p.lat = safe.lat;
      p.baseLat = safe.lat;
    }
  }

  public getCrossingPedestrians(): PedestrianHazard[] {
    return this.crossingHazards;
  }

  public getStats(): {
    visible: number;
    culled: number;
    loadedRigs: number;
    total: number;
    activePairs: number;
    dayPeriod: DayPeriodId;
  } {
    return {
      visible: this.lastVisibleNpcs,
      culled: this.lastCulledNpcs,
      loadedRigs: this.lastLoadedRigs,
      total: this.pedestrians.length,
      activePairs: this.socialPairs.getActivePairCount(),
      dayPeriod: this.activeDayPeriod,
    };
  }

  public update(
    dt: number,
    timeSec: number,
    playerX: number,
    playerZ: number,
    quality: GraphicsQuality,
    playerSpeedMs = 0,
    trafficHazards?: VehicleHazard[],
    nightFactor = 0.25,
    frustum?: THREE.Frustum,
    dayClockSec = 30,
  ): void {
    this.frameCounter++;
    const profile = getQualityProfile(quality);
    const n = this.track.samples.length;
    const len = this.track.length;
    const hw = this.track.roadWidth * 0.5;

    const spawnDist = profile.npcSpawnDist;
    const despawnDist = spawnDist + 26;
    const spawnSq = spawnDist * spawnDist;
    const despawnSq = despawnDist * despawnDist;
    const maxVisible = profile.npcMaxVisible;
    const fullAnimDist = profile.npcFullAnimDist;
    const throttleAnimDist = profile.npcThrottleAnimDist;
    const cityMin = 0.012 * len;
    const cityMax = 0.228 * len;

    this.activeDayPeriod = resolveDayPeriod(nightFactor, dayClockSec);

    // Rebuild O(1) spatial hash grid for personal-space separation
    this.rebuildSpatialBuckets();

    // Coordinate paired face-to-face sidewalk conversations
    this.socialPairs.update(dt, this.pedestrians, quality === 'low' ? 3 : 6);
    this.crossingHazards.length = 0;

    // 1. Update 9-state AI FSM, NavMesh pathing, crosswalk safety, building collisions & stuck recovery
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      const pdx = playerX - p.wx;
      const pdz = playerZ - p.wz;
      const pDistSq = pdx * pdx + pdz * pdz;

      const uPrev = ((p.sampleDist / len) % 1 + 1) % 1;
      const sPrev = this.track.samples[Math.floor(uPrev * n) % n];

      // Vehicle danger / proximity detection (looks toward vehicle, reacts, or avoids)
      const threat = this.findClosestThreatVehicle(
        p.wx,
        p.wz,
        p.profile.lookAtVehicleRange,
        playerX,
        playerZ,
        playerSpeedMs,
        trafficHazards,
      );

      const panicDistSq = p.state === 'CROSSING' ? 11.5 * 11.5 : 7.2 * 7.2;
      if (threat && threat.speed > 3.2 && threat.distSq < panicDistSq) {
        p.panicTimer = 1.65;
        p.dir = (threat.x - p.wx) * sPrev.tx + (threat.z - p.wz) * sPrev.tz > 0 ? -1 : 1;
        p.talkingToPlayer = false;
        p.targetCrossSide = null;
        if (this.activeDialogueNpcId === p.identity.id) this.activeDialogueNpcId = null;
      } else if (threat && threat.distSq < 12.0 * 12.0 && p.state !== 'CROSSING' && p.panicTimer <= 0) {
        p.reactTimer = Math.max(p.reactTimer, 0.45);
      }

      if (p.panicTimer > 0) p.panicTimer = Math.max(0, p.panicTimer - dt);
      if (p.reactTimer > 0) p.reactTimer = Math.max(0, p.reactTimer - dt);

      let targetYaw = Math.atan2(sPrev.tx * p.dir, sPrev.tz * p.dir);
      let isCrossingNow = false;

      if (p.targetCrossSide !== null && p.panicTimer <= 0) {
        // Active road-crossing maneuver: check curb safety first, then walk smoothly across
        const targetLat = p.targetCrossSide * (hw + 2.2);
        const onCurb = Math.abs(p.lat) >= hw + 1.1;
        const safe = this.isTrafficClearForCrossing(
          p.crossingX,
          p.crossingZ,
          p.profile.safeTrafficGapM,
          playerX,
          playerZ,
          playerSpeedMs,
          trafficHazards,
        );

        if (onCurb && !safe && Math.sign(p.lat) === p.side) {
          // Stop safely before stepping onto road while traffic approaches!
          p.state = 'WAITING';
          p.currentSpeed = 0;
          p.crossWaitTimer += dt;
          if (threat) targetYaw = Math.atan2(threat.x - p.wx, threat.z - p.wz);
          else targetYaw = Math.atan2(-sPrev.nx * p.side, -sPrev.nz * p.side);

          if (p.crossWaitTimer > p.profile.waitPatienceSec) {
            p.targetCrossSide = null;
            p.crossWaitTimer = 0;
            this.assignNewGoal(p, nightFactor, i + timeSec * 0.21, dayClockSec);
          }
        } else {
          // Safe gap! Walk smoothly across the crosswalk to opposite sidewalk
          isCrossingNow = true;
          p.state = 'CROSSING';
          p.currentSpeed = p.walkSpeed * p.routineSpeedScale * 1.15;
          const dLat = targetLat - p.lat;
          const stepLat = Math.sign(dLat) * Math.min(Math.abs(dLat), p.currentSpeed * dt);
          p.lat += stepLat;
          targetYaw = Math.atan2(sPrev.nx * Math.sign(dLat), sPrev.nz * Math.sign(dLat));

          if (Math.abs(targetLat - p.lat) < 0.25) {
            p.side = p.targetCrossSide;
            p.baseLat = p.side * (hw + 2.25 + (i % 3) * 0.35);
            p.targetCrossSide = null;
            p.crossWaitTimer = 0;
            p.state = 'WALKING';
            p.stateTimer = 8 + (i % 4) * 2;
          }
        }
      } else if (p.panicTimer > 0) {
        this.socialPairs.release(this.pedestrians, i);
        p.state = 'AVOIDING';
        p.currentSpeed = 3.45;
      } else if (p.talkingToPlayer) {
        this.socialPairs.release(this.pedestrians, i);
        p.state = 'TALKING';
        p.currentSpeed = 0;
        targetYaw = Math.atan2(playerX - p.wx, playerZ - p.wz);
        if (pDistSq > 10.5 * 10.5) {
          p.talkingToPlayer = false;
          if (this.activeDialogueNpcId === p.identity.id) this.activeDialogueNpcId = null;
        }
      } else if (p.partnerIndex >= 0) {
        p.state = 'TALKING';
        p.currentSpeed = 0;
        targetYaw = p.conversationYaw;
      } else if (p.reactTimer > 0 && threat) {
        this.socialPairs.release(this.pedestrians, i);
        p.state = 'REACTING';
        p.currentSpeed = 0;
        targetYaw = Math.atan2(threat.x - p.wx, threat.z - p.wz);
      } else {
        p.stateTimer -= dt;
        if (p.stateTimer <= 0) {
          // Check if standing near a crosswalk and profile/period wants to cross the road
          const cw = this.navMesh.findNearestCrosswalk(p.wx, p.wz, 6.5);
          const periodCrossMul = this.activeDayPeriod === 'night' ? 0.42 : this.activeDayPeriod === 'morning' ? 1.2 : 1.05;
          if (cw && Math.abs(Math.sin(i * 7.3 + timeSec * 0.17)) < p.profile.crossRoadChance * periodCrossMul) {
            p.targetCrossSide = p.side === 1 ? -1 : 1;
            p.crossingX = cw.x;
            p.crossingZ = cw.z;
            p.crossWaitTimer = 0;
            p.state = 'WAITING';
            p.currentSpeed = 0;
          } else {
            this.assignNewGoal(p, nightFactor, i + timeSec * 0.13, dayClockSec);
          }
        }

        // Follow active three-pathfinding NavMesh path waypoints when available
        if (
          p.navPath.length > 0 &&
          p.navPathIdx < p.navPath.length &&
          (p.state === 'WALKING' || p.state === 'RUNNING' || p.state === 'GO_HOME' || p.state === 'SHOP' || p.state === 'SITTING' || p.state === 'WAITING')
        ) {
          const wp = p.navPath[p.navPathIdx];
          const dxW = wp.x - p.wx;
          const dzW = wp.z - p.wz;
          const distSqW = dxW * dxW + dzW * dzW;
          if (distSqW < 1.6 * 1.6) {
            p.navPathIdx++;
          }
          if (p.navPathIdx < p.navPath.length) {
            const nextWp = p.navPath[p.navPathIdx];
            const nDx = nextWp.x - p.wx;
            const nDz = nextWp.z - p.wz;
            const alongDot = nDx * sPrev.tx + nDz * sPrev.tz;
            p.dir = alongDot >= 0 ? 1 : -1;
            targetYaw = Math.atan2(nDx, nDz);
            p.currentSpeed = (p.state === 'RUNNING' ? p.walkSpeed * 2.2 : p.state === 'GO_HOME' ? p.walkSpeed * 1.15 : p.walkSpeed) * p.routineSpeedScale;

            // If next NavMesh corner crosses onto the opposite sidewalk, engage safe curb waiting/crossing!
            const nextLat = (nextWp.x - sPrev.x) * sPrev.nx + (nextWp.z - sPrev.z) * sPrev.nz;
            if (Math.sign(nextLat) !== 0 && Math.abs(nextLat) > hw + 1.1 && Math.sign(nextLat) !== p.side) {
              const cw = this.navMesh.findNearestCrosswalk(p.wx, p.wz, 9.0);
              if (cw) {
                p.targetCrossSide = Math.sign(nextLat) >= 0 ? 1 : -1;
                p.crossingX = cw.x;
                p.crossingZ = cw.z;
                p.crossWaitTimer = 0;
              }
            }
          } else {
            p.currentSpeed = 0;
          }
        } else if (p.targetWaypoint && (p.state === 'WALKING' || p.state === 'RUNNING' || p.state === 'GO_HOME' || p.state === 'SHOP' || p.state === 'SITTING' || p.state === 'WAITING')) {
          const dAlong = p.targetWaypoint.sampleDist - p.sampleDist;
          if (Math.abs(dAlong) > 1.8) {
            p.dir = dAlong >= 0 ? 1 : -1;
            p.currentSpeed = (p.state === 'RUNNING' ? p.walkSpeed * 2.2 : p.state === 'GO_HOME' ? p.walkSpeed * 1.15 : p.walkSpeed) * p.routineSpeedScale;
          } else {
            p.currentSpeed = 0;
          }
        } else if (p.state === 'WALKING') {
          p.currentSpeed = p.walkSpeed * p.routineSpeedScale;
        } else if (p.state === 'RUNNING') {
          p.currentSpeed = p.walkSpeed * 2.2 * p.routineSpeedScale;
        } else if (p.state === 'GO_HOME') {
          p.currentSpeed = p.walkSpeed * 1.12 * p.routineSpeedScale;
        } else {
          p.currentSpeed = 0;
        }
      }

      if (!isCrossingNow) {
        // Maintain personal space via O(1) spatial hash neighbor query
        let desiredLat =
          p.panicTimer > 0
            ? p.side * (hw + 3.25)
            : p.targetWaypoint && Math.abs(p.targetWaypoint.sampleDist - p.sampleDist) <= 2.4
              ? p.targetWaypoint.lat
              : p.baseLat;

        const cx = Math.floor(p.wx / SPATIAL_CELL_SIZE);
        const cz = Math.floor(p.wz / SPATIAL_CELL_SIZE);
        for (let ox = -1; ox <= 1; ox++) {
          for (let oz = -1; oz <= 1; oz++) {
            const bucket = this.spatialBuckets.get(((cx + ox + 512) << 11) ^ (cz + oz + 512));
            if (!bucket) continue;
            for (let b = 0; b < bucket.length; b++) {
              const j = bucket[b];
              if (j === i) continue;
              const other = this.pedestrians[j];
              const ds = other.sampleDist - p.sampleDist;
              const dl = other.lat - p.lat;
              const minSep = Math.max(p.profile.personalSpaceM, other.profile.personalSpaceM);
              if (Math.abs(ds) < minSep * 1.35 && Math.abs(dl) < minSep) {
                desiredLat += (dl >= 0 ? -0.45 : 0.45);
              }
            }
          }
        }

        desiredLat = THREE.MathUtils.clamp(
          desiredLat,
          p.side > 0 ? hw + 1.55 : -(hw + 3.55),
          p.side > 0 ? hw + 3.55 : -(hw + 1.55),
        );
        p.lat += (desiredLat - p.lat) * Math.min(1, dt * (p.panicTimer > 0 ? 5.5 : 2.8));

        p.sampleDist += p.dir * p.currentSpeed * dt;
        if (p.sampleDist > cityMax) p.dir = -1;
        if (p.sampleDist < cityMin) p.dir = 1;
      }

      const u = ((p.sampleDist / len) % 1 + 1) % 1;
      const s = this.track.samples[Math.floor(u * n) % n];
      p.wx = s.x + s.nx * p.lat;
      p.wz = s.z + s.nz * p.lat;
      p.wy = isCrossingNow
        ? sampleBankedRoadY(s, p.lat) + 0.08
        : sampleBankedRoadY(s, Math.sign(p.lat) * hw) + 0.16;

      // Real building / shop / wall / pole / tree collision resolution via SpatialColliderGrid
      if (this.colliderGrid) {
        this.colliderGrid.resolveCircle(p.wx, p.wz, p.wy, 1.72, NPC_COLLISION_RADIUS, this._colRes);
        if (this._colRes.hit) {
          p.wx = this._colRes.x;
          p.wz = this._colRes.z;
          // Push lateral preference safely away from collided wall/building
          p.lat = THREE.MathUtils.clamp(
            p.lat - p.side * 0.45,
            p.side > 0 ? hw + 1.55 : -(hw + 3.55),
            p.side > 0 ? hw + 3.55 : -(hw + 1.55),
          );
        }
      }

      // Blocked-path / stuck recovery: if moving intent produces <0.28m progress in 2.0s, re-path!
      if ((p.state === 'WALKING' || p.state === 'RUNNING' || p.state === 'CROSSING') && p.currentSpeed > 0.3) {
        p.stuckTimer += dt;
        if (p.stuckTimer >= 2.0) {
          const moved = Math.hypot(p.wx - p.stuckCheckX, p.wz - p.stuckCheckZ);
          p.stuckCheckX = p.wx;
          p.stuckCheckZ = p.wz;
          p.stuckTimer = 0;
          if (moved < 0.28) {
            p.dir = p.dir === 1 ? -1 : 1;
            p.targetCrossSide = null;
            p.lat = p.baseLat;
            this.assignNewGoal(p, nightFactor, i + timeSec * 1.37, dayClockSec);
          }
        }
      } else {
        p.stuckCheckX = p.wx;
        p.stuckCheckZ = p.wz;
        p.stuckTimer = 0;
      }

      // Export crossing/on-road pedestrians so AI traffic vehicles brake and yield cleanly
      if (isCrossingNow || Math.abs(p.lat) < hw + 0.65) {
        this.crossingHazards.push({
          x: p.wx,
          z: p.wz,
          vx: Math.sin(p.headingYaw) * p.currentSpeed,
          vz: Math.cos(p.headingYaw) * p.currentSpeed,
          crossing: isCrossingNow,
        });
      }

      if (!isCrossingNow && !p.talkingToPlayer && p.partnerIndex < 0 && p.reactTimer <= 0) {
        if (p.currentSpeed < 0.1 && pDistSq < 5.5 * 5.5) {
          targetYaw = Math.atan2(playerX - p.wx, playerZ - p.wz);
        } else if (
          p.targetWaypoint &&
          p.currentSpeed < 0.1 &&
          (p.state === 'SITTING' || p.state === 'SHOP' || p.state === 'WAITING')
        ) {
          targetYaw = p.targetWaypoint.facingYaw;
        }
      }

      const prevYaw = p.headingYaw;
      p.headingYaw = dampAngle(p.headingYaw, targetYaw, p.panicTimer > 0 ? 10 : 6.2, dt);
      p.turnRateRad = dt > 0.0001 ? angleDiff(p.headingYaw, prevYaw) / dt : 0;

      const dx = p.wx - playerX;
      const dz = p.wz - playerZ;
      p.distSq = dx * dx + dz * dz;
      p.group.visible = false;

      if (p.rig && p.distSq > despawnSq) {
        this.despawnNpcRig(p);
      }

      if (p.rig) {
        const animState: NpcAiState =
          p.panicTimer > 0
            ? 'AVOIDING'
            : Math.abs(p.turnRateRad) > 0.8 && p.currentSpeed < 0.85
              ? 'TURN'
              : p.state;
        p.rig.setAiState(animState, p.currentSpeed, p.turnRateRad);
      }
    }

    // 2. Lazily spawn & render only closest NPCs within spawn distance
    this.candidateIndices.sort((a, b) => this.pedestrians[a].distSq - this.pedestrians[b].distSq);

    const visibleLimit = Math.min(maxVisible, this.candidateIndices.length);
    let visCount = 0;
    let culledCount = 0;
    let rigCount = 0;
    for (let i = 0; i < this.pedestrians.length; i++) {
      if (this.pedestrians[i].rig) rigCount++;
    }

    for (let k = 0; k < visibleLimit; k++) {
      const p = this.pedestrians[this.candidateIndices[k]];
      if (p.distSq > spawnSq) break;

      if (!p.rig) {
        this.spawnNpcRig(p);
        continue;
      }

      p.group.position.set(p.wx, p.wy, p.wz);
      p.group.rotation.y = p.headingYaw;

      // Frustum cull pedestrians behind camera (keeps AI navigation alive, skips GPU draw & bone updates)
      this._cullSphere.center.set(p.wx, p.wy + 0.95, p.wz);
      const inFrustum = !frustum || frustum.intersectsSphere(this._cullSphere);
      p.group.visible = inFrustum;
      if (!inFrustum) {
        culledCount++;
        continue;
      }
      visCount++;

      const dist = Math.sqrt(p.distSq);

      // Look-at priority: Player proximity / dialogue -> Nearby moving vehicle -> none
      if (dist < 8.5 && p.panicTimer <= 0 && (p.talkingToPlayer || dist < 5.5)) {
        const lookAmt = p.talkingToPlayer ? 1.0 : THREE.MathUtils.clamp((5.5 - dist) / 3.5, 0, 0.85);
        this._lookTmp.set(playerX, p.wy + 1.52, playerZ);
        p.rig.setLookTarget(this._lookTmp, lookAmt);
      } else {
        const vThreat = this.findClosestThreatVehicle(
          p.wx,
          p.wz,
          p.profile.lookAtVehicleRange,
          playerX,
          playerZ,
          playerSpeedMs,
          trafficHazards,
        );
        if (vThreat) {
          this._lookTmp.set(vThreat.x, p.wy + 1.35, vThreat.z);
          p.rig.setLookTarget(this._lookTmp, 0.72);
        } else {
          p.rig.setLookTarget(null, 0);
        }
      }

      let animateBones = false;
      let animDt = dt;
      if (dist <= fullAnimDist) {
        animateBones = true;
      } else if (dist <= throttleAnimDist) {
        const stride = profile.npcAnimStride;
        if ((this.frameCounter + p.frameOffset) % stride === 0) {
          animateBones = true;
          animDt = dt * stride;
        }
      }
      p.rig.update(animDt, timeSec, animateBones);
    }

    this.lastVisibleNpcs = visCount;
    this.lastCulledNpcs = culledCount;
    this.lastLoadedRigs = rigCount;

    // Periodically evict unused cached human GLB prototypes based on active quality memory budget
    if (this.frameCounter % 360 === 0) {
      trimHumanPrototypeCache(profile.humanCacheLimit);
    }

    // 3. Organic Indian street cattle
    for (let i = 0; i < this.cows.length; i++) {
      const c = this.cows[i];
      const s = this.track.samples[c.sampleIndex];
      c.timer -= dt;
      if (c.timer <= 0) {
        c.timer = 5.5 + (i % 3) * 2.2;
        c.targetLat = c.targetLat > 0 ? Math.max(-7.5, c.lat - 4.5) : Math.min(7.5, c.lat + 4.5);
      }
      const dLat = c.targetLat - c.lat;
      if (Math.abs(dLat) > 0.12) {
        c.lat += Math.sign(dLat) * Math.min(Math.abs(dLat), dt * 1.15);
      }
      c.x = s.x + s.nx * c.lat;
      c.z = s.z + s.nz * c.lat;
      const dx = c.x - playerX;
      const dz = c.z - playerZ;
      const vis = dx * dx + dz * dz <= spawnSq * 1.8;
      c.group.visible = vis;
      if (!vis) continue;
      c.group.position.set(c.x, sampleBankedRoadY(s, c.lat) + 0.02, c.z);
      const faceSign = dLat >= 0 ? 1 : -1;
      c.group.rotation.y = Math.atan2(s.nx * faceSign, s.nz * faceSign);
    }
  }

  public dispose(): void {
    this.disposed = true;
    for (let i = 0; i < this.pedestrians.length; i++) {
      this.pedestrians[i].rig?.dispose();
    }
    this.disposables.forEach((d) => d.dispose());
  }
}
