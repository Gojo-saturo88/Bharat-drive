import { getTrack, sampleBankedRoadY } from './tracks.ts';

export type BuilderPropKind =
  | 'chai_stall'
  | 'barricade'
  | 'marigold_arch'
  | 'street_lamp'
  | 'banyan_tree'
  | 'speed_ramp'
  | 'signboard'
  | 'umbrella';

export interface BuilderPropColliderDef {
  kind: 'box' | 'capsule' | 'ramp';
  /** Local offset from prop origin (x right, y center above ground, z forward) */
  ox: number;
  oy: number;
  oz: number;
  /** Half-extents (or [radius, halfCyl, radius] for capsule) */
  hx: number;
  hy: number;
  hz: number;
  /** Optional pitch tilt in radians (used by speed_ramp) */
  pitch?: number;
}

export interface BuilderPropMeta {
  id: BuilderPropKind;
  label: string;
  shortLabel: string;
  accent: string;
  hasNightGlow: boolean;
  colliders: BuilderPropColliderDef[];
}

export interface PlacedWorldProp {
  id: string;
  kind: BuilderPropKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export const BUILDER_PROPS: BuilderPropMeta[] = [
  {
    id: 'chai_stall',
    label: 'Chai Stall',
    shortLabel: 'Chai',
    accent: '#F59E0B',
    hasNightGlow: true,
    colliders: [
      { kind: 'box', ox: 0, oy: 1.25, oz: 0, hx: 1.45, hy: 1.25, hz: 1.0 },
    ],
  },
  {
    id: 'speed_ramp',
    label: 'Speed Ramp',
    shortLabel: 'Ramp',
    accent: '#FB923C',
    hasNightGlow: false,
    // Tilted upward along +Z so vehicles drive smoothly up and launch off
    colliders: [
      { kind: 'ramp', ox: 0, oy: 0.42, oz: 0, hx: 2.2, hy: 0.16, hz: 3.1, pitch: -0.24 },
    ],
  },
  {
    id: 'marigold_arch',
    label: 'Marigold Arch',
    shortLabel: 'Arch',
    accent: '#FACC15',
    hasNightGlow: true,
    // Two side pillars keep the center lane wide open for driving through
    colliders: [
      { kind: 'box', ox: -4.2, oy: 2.3, oz: 0, hx: 0.45, hy: 2.3, hz: 0.45 },
      { kind: 'box', ox: 4.2, oy: 2.3, oz: 0, hx: 0.45, hy: 2.3, hz: 0.45 },
    ],
  },
  {
    id: 'street_lamp',
    label: 'Street Lamp',
    shortLabel: 'Lamp',
    accent: '#FDE68A',
    hasNightGlow: true,
    colliders: [
      { kind: 'capsule', ox: 0, oy: 2.8, oz: 0, hx: 0.22, hy: 2.55, hz: 0.22 },
    ],
  },
  {
    id: 'banyan_tree',
    label: 'Banyan Tree',
    shortLabel: 'Tree',
    accent: '#4ADE80',
    hasNightGlow: false,
    colliders: [
      { kind: 'capsule', ox: 0, oy: 2.4, oz: 0, hx: 0.52, hy: 1.85, hz: 0.52 },
    ],
  },
  {
    id: 'barricade',
    label: 'Road Barrier',
    shortLabel: 'Block',
    accent: '#EF4444',
    hasNightGlow: false,
    colliders: [
      { kind: 'box', ox: 0, oy: 0.55, oz: 0, hx: 1.4, hy: 0.55, hz: 0.35 },
    ],
  },
  {
    id: 'signboard',
    label: 'Road Sign',
    shortLabel: 'Sign',
    accent: '#38BDF8',
    hasNightGlow: true,
    colliders: [
      { kind: 'capsule', ox: -0.9, oy: 1.8, oz: 0, hx: 0.14, hy: 1.6, hz: 0.14 },
      { kind: 'capsule', ox: 0.9, oy: 1.8, oz: 0, hx: 0.14, hy: 1.6, hz: 0.14 },
    ],
  },
  {
    id: 'umbrella',
    label: 'Bazaar Umbrella',
    shortLabel: 'Shade',
    accent: '#EC4899',
    hasNightGlow: true,
    colliders: [
      { kind: 'box', ox: 0, oy: 0.55, oz: 0, hx: 0.85, hy: 0.55, hz: 0.85 },
    ],
  },
];

export const BUILDER_PROP_MAP = new Map<BuilderPropKind, BuilderPropMeta>(
  BUILDER_PROPS.map((p) => [p.id, p]),
);

export interface WorldCollectibleDef {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  rewardInr: number;
}

const COLLECTIBLE_COUNT = 24;
const COLLECTIBLE_LABELS = [
  'City Gate Token',
  'Chai Corner Coin',
  'Old Bazaar Star',
  'Spice Market Coin',
  'Clock Tower Token',
  'Temple Square Coin',
  'Bazaar Arch Star',
  'Ghat Steps Coin',
  'Riverside Token',
  'Bridge Entry Coin',
  'Sea Link Star',
  'Bay View Coin',
  'Harbor Light Token',
  'Highway Mile Coin',
  'Toll Plaza Star',
  'Dhaba Stop Coin',
  'Mustard Field Token',
  'Village Well Coin',
  'Mango Grove Star',
  'Foothill Bend Coin',
  'Ghat Crest Token',
  'Pine Curve Coin',
  'Summit Pass Star',
  'Tunnel Echo Coin',
];

let cachedCollectibles: WorldCollectibleDef[] | null = null;

/** Generate 24 handcrafted Heritage Coins evenly distributed along the connected road network */
export function getWorldCollectibles(): WorldCollectibleDef[] {
  if (cachedCollectibles) return cachedCollectibles;
  const track = getTrack('grand_loop');
  const n = track.samples.length;
  const items: WorldCollectibleDef[] = [];
  for (let i = 0; i < COLLECTIBLE_COUNT; i++) {
    const t = (i + 0.5) / COLLECTIBLE_COUNT;
    const idx = Math.floor(t * n) % n;
    const s = track.samples[idx];
    // Alternate left / center / right lanes so exploration feels lively
    const laneChoices = [-0.46, 0, 0.46, -0.32, 0.34];
    const lat = laneChoices[i % laneChoices.length] * track.roadWidth;
    const x = s.x + s.nx * lat;
    const z = s.z + s.nz * lat;
    const y = sampleBankedRoadY(s, lat) + 1.05;
    items.push({
      id: `coin_${i + 1}`,
      label: COLLECTIBLE_LABELS[i % COLLECTIBLE_LABELS.length],
      x,
      y,
      z,
      rewardInr: i % 4 === 3 ? 250 : 150,
    });
  }
  cachedCollectibles = items;
  return items;
}

export type DayPhaseId = 'morning' | 'day' | 'dusk' | 'night';

export interface DayPhaseInfo {
  id: DayPhaseId;
  label: string;
  short: string;
  lampFactor: number;
  fireflyFactor: number;
}

/** Map continuous nightFactor (0..1) + cycle clock to a rich 4-phase day/night life loop */
export function getDayPhaseInfo(nightFactor: number, dayClockSec: number, isAuto: boolean): DayPhaseInfo {
  if (nightFactor >= 0.66) {
    return {
      id: 'night',
      label: 'Night',
      short: 'NIGHT',
      lampFactor: 1.0,
      fireflyFactor: Math.min(1, (nightFactor - 0.58) / 0.25),
    };
  }
  if (nightFactor >= 0.32) {
    const isMorning = isAuto && Math.sin((dayClockSec / 120) * Math.PI * 2) < 0;
    if (isMorning) {
      return {
        id: 'morning',
        label: 'Morning',
        short: 'AM',
        lampFactor: Math.max(0, (nightFactor - 0.32) * 1.4),
        fireflyFactor: 0.15,
      };
    }
    return {
      id: 'dusk',
      label: 'Golden Dusk',
      short: 'DUSK',
      lampFactor: Math.min(0.85, (nightFactor - 0.24) * 1.9),
      fireflyFactor: Math.min(0.8, (nightFactor - 0.32) * 1.6),
    };
  }
  return {
    id: 'day',
    label: 'Daylight',
    short: 'DAY',
    lampFactor: 0.0,
    fireflyFactor: 0.0,
  };
}
