import { sampleBankedRoadY, type TrackDef } from '../shared/tracks.ts';

export type NpcAiState =
  | 'IDLE'
  | 'WALK'
  | 'WALKING'
  | 'RUN'
  | 'RUNNING'
  | 'TURN'
  | 'WAIT'
  | 'WAITING'
  | 'CROSSING'
  | 'TALK'
  | 'TALKING'
  | 'SHOP'
  | 'SIT'
  | 'SITTING'
  | 'PHONE'
  | 'AVOID_OBSTACLE'
  | 'AVOIDING'
  | 'REACTING'
  | 'GO_HOME';

export type NpcBehaviorProfileId =
  | 'commuter'
  | 'shopper'
  | 'cautious'
  | 'hurried'
  | 'relaxed'
  | 'courier'
  | 'social';

export interface NpcBehaviorProfile {
  id: NpcBehaviorProfileId;
  walkSpeedMul: number;
  runChance: number;
  personalSpaceM: number;
  safeTrafficGapM: number;
  waitPatienceSec: number;
  crossRoadChance: number;
  lookAtVehicleRange: number;
}

export const BEHAVIOR_PROFILES: Record<NpcBehaviorProfileId, NpcBehaviorProfile> = {
  commuter: {
    id: 'commuter',
    walkSpeedMul: 1.12,
    runChance: 0.14,
    personalSpaceM: 0.85,
    safeTrafficGapM: 12,
    waitPatienceSec: 6,
    crossRoadChance: 0.34,
    lookAtVehicleRange: 13,
  },
  shopper: {
    id: 'shopper',
    walkSpeedMul: 0.92,
    runChance: 0.04,
    personalSpaceM: 0.98,
    safeTrafficGapM: 15,
    waitPatienceSec: 9,
    crossRoadChance: 0.25,
    lookAtVehicleRange: 11,
  },
  cautious: {
    id: 'cautious',
    walkSpeedMul: 0.8,
    runChance: 0.02,
    personalSpaceM: 1.28,
    safeTrafficGapM: 20,
    waitPatienceSec: 12,
    crossRoadChance: 0.18,
    lookAtVehicleRange: 16,
  },
  hurried: {
    id: 'hurried',
    walkSpeedMul: 1.25,
    runChance: 0.32,
    personalSpaceM: 0.72,
    safeTrafficGapM: 9.5,
    waitPatienceSec: 4,
    crossRoadChance: 0.42,
    lookAtVehicleRange: 11,
  },
  relaxed: {
    id: 'relaxed',
    walkSpeedMul: 0.85,
    runChance: 0.03,
    personalSpaceM: 1.05,
    safeTrafficGapM: 16,
    waitPatienceSec: 10,
    crossRoadChance: 0.22,
    lookAtVehicleRange: 12,
  },
  courier: {
    id: 'courier',
    walkSpeedMul: 1.32,
    runChance: 0.38,
    personalSpaceM: 0.75,
    safeTrafficGapM: 10,
    waitPatienceSec: 4.5,
    crossRoadChance: 0.4,
    lookAtVehicleRange: 13,
  },
  social: {
    id: 'social',
    walkSpeedMul: 0.96,
    runChance: 0.06,
    personalSpaceM: 0.92,
    safeTrafficGapM: 14,
    waitPatienceSec: 8,
    crossRoadChance: 0.28,
    lookAtVehicleRange: 13,
  },
};

export type IndianNpcRole =
  | 'student'
  | 'shopkeeper'
  | 'office_worker'
  | 'family'
  | 'pedestrian'
  | 'delivery'
  | 'elderly';

export type HumanAssetFormat = 'glb' | 'gltf' | 'vrm';
export type HumanRigFamily = 'rocketbox' | 'mixamo' | 'vrm';

export interface HumanModelSpec {
  id: string;
  url: string;
  format: HumanAssetFormat;
  rigFamily: HumanRigFamily;
  gender: 'male' | 'female';
  roles: IndianNpcRole[];
  label: string;
}

/**
 * Curated realistic adult human catalog (MIT-licensed Microsoft Rocketbox via ch-bas/rocketbox-threejs,
 * plus optional Ready Player Me / Mixamo GLBs and user-uploaded GLB/GLTF/VRM models).
 * Loaded lazily on demand when a spawned NPC enters player proximity—never all at once.
 */
export const BUNDLED_HUMAN_MODELS: HumanModelSpec[] = [
  // Rocketbox Male Adults (6 distinct real adult bodies, faces, hair & clothing)
  {
    id: 'rb_male_adult_01',
    url: '/models/humans/rocketbox/Male_Adult_01.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'male',
    roles: ['pedestrian', 'student', 'family'],
    label: 'Casual Adult Male 01',
  },
  {
    id: 'rb_male_adult_04',
    url: '/models/humans/rocketbox/Male_Adult_04.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'male',
    roles: ['pedestrian', 'elderly', 'shopkeeper'],
    label: 'Adult Male 04',
  },
  {
    id: 'rb_male_adult_08',
    url: '/models/humans/rocketbox/Male_Adult_08.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'male',
    roles: ['shopkeeper', 'family', 'elderly'],
    label: 'Adult Male 08',
  },
  {
    id: 'rb_business_male_01',
    url: '/models/humans/rocketbox/Business_Male_01.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'male',
    roles: ['office_worker', 'family'],
    label: 'Office Male 01',
  },
  {
    id: 'rb_delivery_male_01',
    url: '/models/humans/rocketbox/Delivery_Male_01.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'male',
    roles: ['delivery', 'shopkeeper'],
    label: 'Delivery Courier Male',
  },
  {
    id: 'rb_sports_male_01',
    url: '/models/humans/rocketbox/Sports_Male_01.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'male',
    roles: ['student', 'pedestrian'],
    label: 'Athletic Male',
  },
  // Rocketbox Female Adults (6 distinct real adult bodies, faces, hair & clothing)
  {
    id: 'rb_female_adult_01',
    url: '/models/humans/rocketbox/Female_Adult_01.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'female',
    roles: ['pedestrian', 'student', 'family'],
    label: 'Casual Adult Female 01',
  },
  {
    id: 'rb_female_adult_04',
    url: '/models/humans/rocketbox/Female_Adult_04.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'female',
    roles: ['family', 'pedestrian', 'elderly'],
    label: 'Adult Female 04',
  },
  {
    id: 'rb_female_adult_09',
    url: '/models/humans/rocketbox/Female_Adult_09.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'female',
    roles: ['elderly', 'family', 'pedestrian'],
    label: 'Adult Female 09',
  },
  {
    id: 'rb_business_female_01',
    url: '/models/humans/rocketbox/Business_Female_01.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'female',
    roles: ['office_worker', 'family'],
    label: 'Office Female 01',
  },
  {
    id: 'rb_chef_female_01',
    url: '/models/humans/rocketbox/Chef_Female_01.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'female',
    roles: ['shopkeeper', 'delivery'],
    label: 'Market Vendor Female',
  },
  {
    id: 'rb_sports_female_01',
    url: '/models/humans/rocketbox/Sports_Female_01.low.glb',
    format: 'glb',
    rigFamily: 'rocketbox',
    gender: 'female',
    roles: ['student', 'pedestrian'],
    label: 'Athletic Female',
  },
  // Additional Mixamo/RPM GLB variations (already bundled)
  {
    id: 'rpm_human_male',
    url: '/models/humans/rpm_human.glb',
    format: 'glb',
    rigFamily: 'mixamo',
    gender: 'male',
    roles: ['student', 'pedestrian', 'office_worker'],
    label: 'RPM Male Variation',
  },
  {
    id: 'michelle_female',
    url: '/models/humans/michelle.glb',
    format: 'glb',
    rigFamily: 'mixamo',
    gender: 'female',
    roles: ['student', 'pedestrian', 'family'],
    label: 'Mixamo Female Variation',
  },
];

export interface NpcIdentity {
  id: string;
  name: string;
  role: IndianNpcRole;
  roleLabel: string;
  gender: 'male' | 'female';
  modelId: string;
  modelSpec: HumanModelSpec;
  skinHex: number;
  topHex: number;
  bottomHex: number;
  shoeHex: number;
  headwearHex: number;
  beardHex: number;
  tintStrength: number;
  showBeard: boolean;
  showHeadwear: boolean;
  heightScale: number;
  dialogues: string[];
  homeSampleDist: number;
  homeSide: 1 | -1;
}

export interface NavWaypoint {
  id: number;
  sampleDist: number;
  lat: number;
  side: 1 | -1;
  kind: 'footpath' | 'shop' | 'bench' | 'bus_stop' | 'home' | 'crosswalk';
  x: number;
  y: number;
  z: number;
  facingYaw: number;
}

export interface NpcDialogueInfo {
  npcId: string;
  name: string;
  roleLabel: string;
  text: string;
  lineIndex: number;
  totalLines: number;
}

export const ROLE_LABELS: Record<IndianNpcRole, string> = {
  student: 'College Student',
  shopkeeper: 'Market Shopkeeper',
  office_worker: 'Office Commuter',
  family: 'City Resident',
  pedestrian: 'Street Pedestrian',
  delivery: 'Delivery Courier',
  elderly: 'Senior Resident',
};

const MALE_NAMES = [
  'Aarav Sharma',
  'Vikram Patel',
  'Rohan Nair',
  'Kabir Verma',
  'Arjun Mehta',
  'Deepak Iyer',
  'Rajesh Gupta',
  'Siddharth Rao',
  'Sameer Khan',
  'Nikhil Joshi',
  'Manish Kulkarni',
  'Aditya Singh',
  'Pranav Desai',
  'Suresh Pillai',
];

const FEMALE_NAMES = [
  'Priya Deshmukh',
  'Ananya Reddy',
  'Meera Krishnan',
  'Sunita Kapoor',
  'Kavita Malhotra',
  'Neha Choudhary',
  'Fatima Sheikh',
  'Pooja Bhatia',
  'Lakshmi Menon',
  'Riya Banerjee',
  'Divya Agarwal',
  'Asha Chatterjee',
];

const SKIN_TONES = [0xd4a373, 0xc68e62, 0xb87a4e, 0x9e6740, 0xdfb186, 0xcaa07a];
const HAIR_TONES = [0x1b1918, 0x26201c, 0x3a2f29, 0x9ca3af];

const WARDROBES: Record<IndianNpcRole, { tops: number[]; bottoms: number[]; shoes: number[]; headwear: number[] }> = {
  student: {
    tops: [0x2563eb, 0x16a34a, 0xe11d48, 0xf59e0b, 0x7c3aed, 0x0d9488],
    bottoms: [0x1e293b, 0x334155, 0x3b4d63, 0x475569],
    shoes: [0xf1f5f9, 0x1e293b, 0x374151],
    headwear: [0x1f2937, 0x2563eb, 0xd97706],
  },
  shopkeeper: {
    tops: [0xf8fafc, 0xd97706, 0x059669, 0x0284c7, 0xb45309],
    bottoms: [0x374151, 0x1f2937, 0x4b5563],
    shoes: [0x3f2e21, 0x1c1917],
    headwear: [0xfef3c7, 0x78350f],
  },
  office_worker: {
    tops: [0xe0f2fe, 0xf1f5f9, 0x334155, 0x1e3a8a, 0x475569],
    bottoms: [0x0f172a, 0x1e293b, 0x334155],
    shoes: [0x1c1917, 0x3b2314],
    headwear: [0x1e293b],
  },
  family: {
    tops: [0xdb2777, 0xf97316, 0x0d9488, 0x8b5cf6, 0xeab308, 0x10b981],
    bottoms: [0x334155, 0x475569, 0x1e293b],
    shoes: [0x451a03, 0x1f2937, 0xd6d3d1],
    headwear: [0xbe123c, 0xd97706],
  },
  pedestrian: {
    tops: [0x0ea5e9, 0xf43f5e, 0x22c55e, 0xfb923c, 0xa855f7, 0xe2e8f0],
    bottoms: [0x1f2937, 0x334155, 0x3f3f46, 0x475569],
    shoes: [0x27272a, 0xe5e7eb, 0x44403c],
    headwear: [0x1e293b, 0x991b1b],
  },
  delivery: {
    tops: [0xea580c, 0x16a34a, 0x2563eb, 0xfacc15],
    bottoms: [0x18181b, 0x27272a],
    shoes: [0x111827, 0x374151],
    headwear: [0x18181b, 0xea580c],
  },
  elderly: {
    tops: [0xf1f5f9, 0xfef3c7, 0x94a3b8, 0x78716c, 0xdbeafe],
    bottoms: [0x334155, 0x57534e, 0x1e293b],
    shoes: [0x3f2e21, 0x292524],
    headwear: [0xe5e7eb, 0x78350f],
  },
};

const DIALOGUES: Record<IndianNpcRole, string[][]> = {
  student: [
    [
      'Heading to the main campus before the afternoon lecture starts.',
      'That car sounds sharp—just slow down near the zebra crossing!',
      'Try driving toward the outer hills once you leave downtown.',
    ],
    [
      'Waiting for my friends near the bus shelter. Monsoon clouds are rolling in fast.',
      'You can press C anytime to check out the cockpit view.',
    ],
  ],
  shopkeeper: [
    [
      'Fresh chai and snacks just opened down the block!',
      'Evening rush gets busy on this road, especially when it starts raining.',
      'Look out for Vikram by the marker if you want a quick delivery job.',
    ],
    [
      'Keep an eye on the signal ahead—people cross right after the green blinks.',
      'Parking right beside the bollards keeps the footpath clear for shoppers.',
    ],
  ],
  office_worker: [
    [
      'Just stepping out from the office block for five minutes of fresh air.',
      'Rain makes these asphalt streets shine like mirrors at dusk.',
      'Have a safe drive—auto-rickshaws turn quickly in traffic!',
    ],
    [
      'Checking route updates on my phone before catching the evening shuttle.',
      'The new street lights near the market look great after sunset.',
    ],
  ],
  family: [
    [
      'Taking a relaxed evening walk past the planters and market stalls.',
      'The city feels much livelier with the new bus stops and benches.',
    ],
    [
      'My cousins love watching the sunset over the highway edge outside town.',
      'Drive gently near the market corner, alright?',
    ],
  ],
  pedestrian: [
    [
      'Good weather for a stroll today, just hoping the rain holds off.',
      'Press H if traffic freezes ahead—the cars and cattle react to your horn.',
      'Catch you later!',
    ],
    [
      'Nice ride! Ever visited the garage dock to switch vehicles?',
      'Stay safe around the sharp downtown turn.',
    ],
  ],
  delivery: [
    [
      'Two orders left in this sector before I wrap up my shift!',
      'Shortcuts around the loop save minutes, just watch out for bollards.',
      'Onward to the next drop!',
    ],
    [
      'Checking the drop pin—downtown traffic always peaks right around dusk.',
      'If you spot glowing mission beacons, those pay well.',
    ],
  ],
  elderly: [
    [
      'This road used to be so quiet years ago—now the whole city hums with life.',
      'Always enjoy sitting on the bench here watching the golden hour.',
      'Godspeed on your drive, youngster.',
    ],
    [
      'Taking my daily walk along the shade trees. Keep your eyes on the crosswalks!',
      'A gentle horn works much better than speeding past.',
    ],
  ],
};

const ROLE_ORDER: IndianNpcRole[] = [
  'student',
  'shopkeeper',
  'office_worker',
  'family',
  'pedestrian',
  'delivery',
  'elderly',
];

function seededUnit(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export function generateNpcIdentity(
  index: number,
  homeSampleDist: number,
  homeSide: 1 | -1,
  catalog: HumanModelSpec[] = BUNDLED_HUMAN_MODELS,
): NpcIdentity {
  const role = ROLE_ORDER[index % ROLE_ORDER.length];
  const desiredGender: 'male' | 'female' = index % 2 === 0 ? 'male' : 'female';

  // Prefer matching role & gender from our realistic adult catalog
  const poolRoleGender = catalog.filter((m) => m.gender === desiredGender && m.roles.includes(role));
  const poolGender = catalog.filter((m) => m.gender === desiredGender);
  const pool = poolRoleGender.length > 0 ? poolRoleGender : poolGender.length > 0 ? poolGender : catalog;
  const modelSpec = pool[index % pool.length];

  const names = modelSpec.gender === 'female' ? FEMALE_NAMES : MALE_NAMES;
  const name = names[(index * 5 + Math.floor(index / 2)) % names.length];

  const palette = WARDROBES[role];
  const pick = <T,>(arr: T[], salt: number): T =>
    arr[Math.floor(seededUnit(index * 13.7 + salt) * arr.length) % arr.length];

  const roleLines = DIALOGUES[role];
  const dialogues = roleLines[index % roleLines.length];

  return {
    id: `npc_${index}_${role}`,
    name,
    role,
    roleLabel: ROLE_LABELS[role],
    gender: modelSpec.gender,
    modelId: modelSpec.id,
    modelSpec,
    skinHex: pick(SKIN_TONES, 1.3),
    topHex: pick(palette.tops, 2.7),
    bottomHex: pick(palette.bottoms, 4.1),
    shoeHex: pick(palette.shoes, 5.9),
    headwearHex: pick(palette.headwear, 7.3),
    beardHex: role === 'elderly' ? 0x9ca3af : pick(HAIR_TONES.slice(0, 3), 8.5),
    // Subtle per-instance tint on Rocketbox photographic textures prevents washed/neon clothing while diversifying duplicates
    tintStrength: modelSpec.rigFamily === 'rocketbox' ? 0.18 + seededUnit(index * 6.3 + 2.1) * 0.16 : 0.72,
    showBeard: modelSpec.gender === 'male' && (role === 'elderly' || seededUnit(index * 9.2 + 3.1) > 0.55),
    showHeadwear:
      modelSpec.gender === 'male' && (role === 'delivery' || (role === 'student' && seededUnit(index * 5.7) > 0.55)),
    heightScale: (role === 'elderly' ? 0.95 : 0.96) + seededUnit(index * 3.9 + 11.4) * 0.09,
    dialogues,
    homeSampleDist,
    homeSide,
  };
}

/** Build a deterministic NavMesh-style waypoint graph along both city sidewalks */
export function buildCityWaypointGraph(track: TrackDef): NavWaypoint[] {
  const waypoints: NavWaypoint[] = [];
  const n = track.samples.length;
  const len = track.length;
  const hw = track.roadWidth * 0.5;
  const cityMin = 0.012 * len;
  const cityMax = 0.228 * len;
  let id = 0;

  const step = 14;
  for (let d = cityMin; d <= cityMax; d += step) {
    const u = ((d / len) % 1 + 1) % 1;
    const s = track.samples[Math.floor(u * n) % n];

    for (const side of [-1, 1] as const) {
      const idx = Math.round((d - cityMin) / step);
      let kind: NavWaypoint['kind'] = 'footpath';
      let latOffset = 2.35;

      if (idx % 7 === 0) {
        kind = 'bus_stop';
        latOffset = 2.8;
      } else if (idx % 5 === 2) {
        kind = 'shop';
        latOffset = 3.15;
      } else if (idx % 6 === 3) {
        kind = 'bench';
        latOffset = 3.0;
      } else if (idx % 8 === 4) {
        kind = 'crosswalk';
        latOffset = 1.85;
      } else if (idx % 4 === 1) {
        kind = 'home';
        latOffset = 3.3;
      }

      const lat = side * (hw + latOffset);
      const y = sampleBankedRoadY(s, side * hw) + 0.16;
      const facingYaw =
        kind === 'shop'
          ? Math.atan2(s.nx * side, s.nz * side)
          : kind === 'bench' || kind === 'bus_stop' || kind === 'crosswalk'
            ? Math.atan2(-s.nx * side, -s.nz * side)
            : Math.atan2(s.tx * side, s.tz * side);

      waypoints.push({
        id: id++,
        sampleDist: d,
        lat,
        side,
        kind,
        x: s.x + s.nx * lat,
        y,
        z: s.z + s.nz * lat,
        facingYaw,
      });
    }
  }
  return waypoints;
}

export interface SchedulePick {
  state: NpcAiState;
  waypoint: NavWaypoint | null;
  duration: number;
}

/** Pick next daily-schedule state & waypoint using role habits and time of day (nightFactor 0..1) */
export function pickScheduleDestination(
  role: IndianNpcRole,
  waypoints: NavWaypoint[],
  side: 1 | -1,
  currentDist: number,
  nightFactor: number,
  seed: number,
): SchedulePick {
  const r = seededUnit(seed * 17.3 + currentDist * 0.03);
  const r2 = seededUnit(seed * 29.1 + 5.7);

  const sideNodes = waypoints.filter((w) => w.side === side);
  const findNearestKind = (kind: NavWaypoint['kind']): NavWaypoint | null => {
    const pool = sideNodes.filter((w) => w.kind === kind && Math.abs(w.sampleDist - currentDist) < 68);
    if (pool.length === 0) return null;
    return pool[Math.floor(r2 * pool.length) % pool.length];
  };

  if (nightFactor > 0.72 && role !== 'delivery' && role !== 'shopkeeper') {
    if (r < 0.58) {
      return {
        state: 'GO_HOME',
        waypoint: findNearestKind('home'),
        duration: 12 + r2 * 8,
      };
    }
    if (r < 0.78) {
      return { state: 'WAIT', waypoint: findNearestKind('bus_stop'), duration: 5 + r2 * 5 };
    }
  }

  switch (role) {
    case 'shopkeeper':
      if (r < 0.38) return { state: 'SHOP', waypoint: findNearestKind('shop'), duration: 9 + r2 * 7 };
      if (r < 0.58) return { state: 'IDLE', waypoint: null, duration: 5 + r2 * 4 };
      if (r < 0.75) return { state: 'PHONE', waypoint: null, duration: 6 + r2 * 5 };
      return { state: 'WALK', waypoint: findNearestKind('footpath'), duration: 8 + r2 * 6 };

    case 'elderly':
      if (r < 0.36) return { state: 'SIT', waypoint: findNearestKind('bench'), duration: 11 + r2 * 8 };
      if (r < 0.6) return { state: 'IDLE', waypoint: null, duration: 6 + r2 * 5 };
      if (r < 0.85) return { state: 'WALK', waypoint: findNearestKind('footpath'), duration: 10 + r2 * 6 };
      return { state: 'WAIT', waypoint: findNearestKind('bus_stop'), duration: 6 + r2 * 5 };

    case 'student':
      if (r < 0.32) return { state: 'PHONE', waypoint: null, duration: 6 + r2 * 5 };
      if (r < 0.55) return { state: 'WAIT', waypoint: findNearestKind('bus_stop'), duration: 6 + r2 * 6 };
      if (r < 0.75) return { state: 'WALK', waypoint: findNearestKind('crosswalk'), duration: 9 + r2 * 6 };
      return { state: 'SHOP', waypoint: findNearestKind('shop'), duration: 7 + r2 * 5 };

    case 'delivery':
      if (r < 0.52) return { state: 'WALK', waypoint: findNearestKind('shop') ?? findNearestKind('home'), duration: 10 + r2 * 6 };
      if (r < 0.8) return { state: 'PHONE', waypoint: null, duration: 5 + r2 * 4 };
      return { state: 'WAIT', waypoint: findNearestKind('crosswalk'), duration: 4 + r2 * 4 };

    case 'office_worker':
      if (r < 0.34) return { state: 'PHONE', waypoint: null, duration: 6 + r2 * 5 };
      if (r < 0.58) return { state: 'WAIT', waypoint: findNearestKind('bus_stop'), duration: 6 + r2 * 6 };
      if (r < 0.84) return { state: 'WALK', waypoint: findNearestKind('footpath'), duration: 10 + r2 * 6 };
      return { state: 'SIT', waypoint: findNearestKind('bench'), duration: 7 + r2 * 6 };

    case 'family':
      if (r < 0.35) return { state: 'SHOP', waypoint: findNearestKind('shop'), duration: 8 + r2 * 6 };
      if (r < 0.58) return { state: 'SIT', waypoint: findNearestKind('bench'), duration: 8 + r2 * 6 };
      if (r < 0.84) return { state: 'WALK', waypoint: findNearestKind('footpath'), duration: 10 + r2 * 6 };
      return { state: 'IDLE', waypoint: null, duration: 5 + r2 * 4 };

    default:
      if (r < 0.48) return { state: 'WALK', waypoint: findNearestKind('footpath'), duration: 10 + r2 * 7 };
      if (r < 0.65) return { state: 'PHONE', waypoint: null, duration: 6 + r2 * 5 };
      if (r < 0.82) return { state: 'IDLE', waypoint: null, duration: 5 + r2 * 4 };
      return { state: 'WAIT', waypoint: findNearestKind('crosswalk'), duration: 5 + r2 * 5 };
  }
}
