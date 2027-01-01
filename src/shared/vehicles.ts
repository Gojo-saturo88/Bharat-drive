import type {
  BodyStyle,
  DerivedStats,
  LightTint,
  LiveryStyle,
  PaintFinish,
  RimStyle,
  SpoilerStyle,
  VehicleConfig,
  VehicleTuning,
} from './types.ts';
import { sanitizeModelId } from './customModels.ts';

export interface BodyOption {
  id: BodyStyle;
  label: string;
  classLabel: string;
  tagline: string;
  priceInr: number;
  baseSpeed: number;
  baseAccel: number;
  baseGrip: number;
  baseBoost: number;
}

export const BODY_OPTIONS: BodyOption[] = [
  { id: 'scooter', label: 'City Scooter', classLabel: 'Scooter', tagline: 'Starter lane weaver', priceInr: 0, baseSpeed: 54, baseAccel: 76, baseGrip: 84, baseBoost: 72 },
  { id: 'auto', label: 'Bazaar Auto', classLabel: 'Auto', tagline: 'Nimble 3-wheeler', priceInr: 0, baseSpeed: 56, baseAccel: 72, baseGrip: 76, baseBoost: 84 },
  { id: 'motorcycle', label: 'Street Moto', classLabel: 'Motorcycle', tagline: 'Rapid sprint & lean', priceInr: 900, baseSpeed: 80, baseAccel: 92, baseGrip: 86, baseBoost: 80 },
  { id: 'coupe', label: 'Bharat GT', classLabel: 'Car', tagline: 'Balanced sports coupe', priceInr: 1800, baseSpeed: 80, baseAccel: 78, baseGrip: 80, baseBoost: 74 },
  { id: 'supra_mk5', label: 'Toyota Supra MK5', classLabel: 'Sports Car', tagline: 'Twin-scroll B58 drift coupe', priceInr: 0, baseSpeed: 89, baseAccel: 86, baseGrip: 85, baseBoost: 92 },
  { id: 'bmw_m4_csl', label: 'BMW M4 CSL', classLabel: 'Track Coupe', tagline: 'Lightweight S58 apex weapon', priceInr: 0, baseSpeed: 93, baseAccel: 90, baseGrip: 91, baseBoost: 86 },
  { id: 'muscle', label: 'V8 Stradale', classLabel: 'Car', tagline: 'Raw straight-line pull', priceInr: 2600, baseSpeed: 86, baseAccel: 80, baseGrip: 66, baseBoost: 82 },
  { id: 'suv', label: 'Ridge GT-X', classLabel: 'SUV', tagline: 'Heavy grip & stability', priceInr: 2400, baseSpeed: 72, baseAccel: 68, baseGrip: 82, baseBoost: 78 },
  { id: 'tractor', label: 'Kisan Tractor', classLabel: 'Tractor', tagline: 'High-torque farm pull', priceInr: 1200, baseSpeed: 42, baseAccel: 58, baseGrip: 88, baseBoost: 68 },
  { id: 'truck', label: 'Highway King', classLabel: 'Truck', tagline: 'Horn OK Please hauler', priceInr: 3200, baseSpeed: 64, baseAccel: 48, baseGrip: 68, baseBoost: 90 },
  { id: 'bus', label: 'Metro Express', classLabel: 'Bus', tagline: 'City passenger coach', priceInr: 3600, baseSpeed: 60, baseAccel: 44, baseGrip: 72, baseBoost: 82 },
  { id: 'formula', label: 'Mono R1', classLabel: 'Sports Car', tagline: 'Low-slung aero cruiser', priceInr: 5500, baseSpeed: 88, baseAccel: 88, baseGrip: 92, baseBoost: 70 },
];

export const DEFAULT_OWNED_VEHICLES: BodyStyle[] = ['scooter', 'auto', 'coupe', 'supra_mk5', 'bmw_m4_csl'];

export const PAINT_SWATCHES: { name: string; hex: string }[] = [
  { name: 'Rosso Corsa', hex: '#D62828' },
  { name: 'Marigold', hex: '#F26419' },
  { name: 'Taxi Yellow', hex: '#EAB308' },
  { name: 'Auto Green', hex: '#15803D' },
  { name: 'Riviera Blue', hex: '#1D63B8' },
  { name: 'Glacier White', hex: '#E8ECF2' },
  { name: 'Graphite', hex: '#2A303C' },
  { name: 'Obsidian', hex: '#111419' },
  { name: 'Burgundy', hex: '#6F1D2C' },
  { name: 'Ice Silver', hex: '#9BA5B4' },
];

export const ACCENT_SWATCHES: { name: string; hex: string }[] = [
  { name: 'White', hex: '#F4F6F9' },
  { name: 'Crimson', hex: '#EF4444' },
  { name: 'Amber', hex: '#F59E0B' },
  { name: 'Obsidian', hex: '#111419' },
  { name: 'Azure', hex: '#38BDF8' },
  { name: 'Lime', hex: '#84CC16' },
  { name: 'Titanium', hex: '#94A3B8' },
  { name: 'Gold', hex: '#D9A441' },
];

export const RIM_COLORS: { name: string; hex: string }[] = [
  { name: 'Machined Silver', hex: '#C4CCD6' },
  { name: 'Gunmetal', hex: '#444C5C' },
  { name: 'Satin Bronze', hex: '#9B7653' },
  { name: 'Matte Black', hex: '#181C24' },
  { name: 'Gold', hex: '#C99B3B' },
  { name: 'White', hex: '#E5E9F0' },
];

export const FINISH_OPTIONS: { id: PaintFinish; label: string; roughness: number; metalness: number; clearcoat: number }[] = [
  { id: 'metallic', label: 'Metallic', roughness: 0.35, metalness: 0.3, clearcoat: 0.5 },
  { id: 'gloss', label: 'Gloss', roughness: 0.35, metalness: 0.3, clearcoat: 0.5 },
  { id: 'matte', label: 'Matte', roughness: 0.72, metalness: 0.15, clearcoat: 0.08 },
  { id: 'pearl', label: 'Pearl', roughness: 0.35, metalness: 0.3, clearcoat: 0.5 },
];

export const LIVERY_OPTIONS: { id: LiveryStyle; label: string }[] = [
  { id: 'none', label: 'Clean' },
  { id: 'center', label: 'Center Stripe' },
  { id: 'dual', label: 'Dual Stripe' },
  { id: 'side', label: 'Side Spear' },
  { id: 'chevron', label: 'Arrow Hood' },
  { id: 'number', label: 'Roundel' },
];

export const SPOILER_OPTIONS: { id: SpoilerStyle; label: string; gripBonus: number; speedDrag: number }[] = [
  { id: 'none', label: 'None', gripBonus: -0.35, speedDrag: 1.8 },
  { id: 'lip', label: 'Ducktail', gripBonus: 0.0, speedDrag: 0.8 },
  { id: 'gt', label: 'GT Wing', gripBonus: 0.45, speedDrag: -0.8 },
  { id: 'swan', label: 'Swan Neck', gripBonus: 0.7, speedDrag: -1.3 },
  { id: 'wing', label: 'Aero Deck', gripBonus: 0.95, speedDrag: -2.0 },
];

export const RIM_OPTIONS: { id: RimStyle; label: string }[] = [
  { id: 'spoke5', label: '5-Spoke' },
  { id: 'mesh', label: 'Cross Mesh' },
  { id: 'turbofan', label: 'Turbofan' },
  { id: 'deepdish', label: 'Deep Dish' },
];

export const LIGHT_TINTS: { id: LightTint; label: string; hex: string }[] = [
  { id: 'amber', label: 'Amber', hex: '#F59E0B' },
  { id: 'ice', label: 'Xenon', hex: '#BAE6FD' },
  { id: 'emerald', label: 'Emerald', hex: '#34D399' },
  { id: 'crimson', label: 'Crimson', hex: '#F43F5E' },
  { id: 'violet', label: 'Violet', hex: '#A78BFA' },
];

export const MAX_TUNING_POINTS = 14;

export const DEFAULT_VEHICLE: VehicleConfig = {
  body: 'auto',
  color: '#15803D',
  accentColor: '#FACC15',
  finish: 'gloss',
  livery: 'none',
  spoiler: 'none',
  rimStyle: 'spoke5',
  rimColor: '#C4CCD6',
  lightTint: 'amber',
  carNumber: 7,
  tuning: {
    engine: 4,
    tires: 4,
    aero: 3,
    nitro: 3,
  },
};

export const ALL_BODY_IDS: BodyStyle[] = [
  'coupe',
  'supra_mk5',
  'bmw_m4_csl',
  'muscle',
  'suv',
  'formula',
  'auto',
  'motorcycle',
  'scooter',
  'bus',
  'truck',
  'tractor',
];

export function computeVehicleStats(v: VehicleConfig): DerivedStats {
  const body = BODY_OPTIONS.find((b) => b.id === v.body) ?? BODY_OPTIONS[0];
  const spoiler = SPOILER_OPTIONS.find((s) => s.id === v.spoiler) ?? SPOILER_OPTIONS[0];
  const { engine, tires, aero, nitro } = v.tuning;

  let topSpeedUnits = 56 + body.baseSpeed * 0.14 + engine * 2.1 + spoiler.speedDrag * 0.45;
  let accelUnits = 22 + body.baseAccel * 0.08 + engine * 1.8 + nitro * 0.5;
  if (v.body === 'tractor') {
    topSpeedUnits = 28 + engine * 1.4;
    accelUnits = 16 + engine * 1.3;
  } else if (v.body === 'bus') {
    topSpeedUnits = 42 + engine * 1.6;
    accelUnits = 14 + engine * 1.2;
  } else if (v.body === 'truck') {
    topSpeedUnits = 48 + engine * 1.8;
    accelUnits = 15 + engine * 1.2;
  } else if (v.body === 'auto') {
    topSpeedUnits = 38 + engine * 1.6;
    accelUnits = 20 + engine * 1.6;
  } else if (v.body === 'scooter') {
    topSpeedUnits = 36 + engine * 1.6;
    accelUnits = 22 + engine * 1.6;
  } else if (v.body === 'supra_mk5') {
    topSpeedUnits = 67 + engine * 2.3 + spoiler.speedDrag * 0.4;
    accelUnits = 30.5 + engine * 1.9 + nitro * 0.65;
  } else if (v.body === 'bmw_m4_csl') {
    topSpeedUnits = 71 + engine * 2.4 + spoiler.speedDrag * 0.35;
    accelUnits = 32.5 + engine * 2.0 + nitro * 0.55;
  }

  const gripFactor = 4.2 + body.baseGrip * 0.028 + tires * 0.48 + aero * 0.36 + spoiler.gripBonus;
  const driftTurn = 1.24 + (tires + aero) * 0.04;
  const nitroPower = 1.24 + nitro * 0.032;
  const nitroCapacity = 2.4 + nitro * 0.55;
  const nitroRecharge = 0.085 + nitro * 0.014;

  const clampPct = (n: number) => Math.max(20, Math.min(100, Math.round(n)));

  return {
    topSpeed: topSpeedUnits,
    accel: accelUnits,
    grip: gripFactor,
    driftTurn,
    nitroPower,
    nitroCapacity,
    nitroRecharge,
    statBars: {
      speed: clampPct(body.baseSpeed * 0.65 + engine * 6.5 + spoiler.speedDrag * 2.2),
      acceleration: clampPct(body.baseAccel * 0.62 + engine * 6.2 + nitro * 2.5),
      handling: clampPct(body.baseGrip * 0.62 + tires * 5.2 + aero * 4.5 + spoiler.gripBonus * 8),
      boost: clampPct(body.baseBoost * 0.58 + nitro * 8.2),
    },
  };
}

export function lightTintHex(tint: LightTint): string {
  return LIGHT_TINTS.find((t) => t.id === tint)?.hex ?? '#F59E0B';
}

export function finishProps(finish: PaintFinish) {
  return FINISH_OPTIONS.find((f) => f.id === finish) ?? FINISH_OPTIONS[0];
}

const VALID_HEX = /^#[0-9a-fA-F]{6}$/;

export function sanitizeVehicleConfig(input: unknown): VehicleConfig {
  if (!input || typeof input !== 'object') return structuredClone(DEFAULT_VEHICLE);
  const raw = input as Partial<VehicleConfig>;
  const finishIds: PaintFinish[] = ['metallic', 'matte', 'gloss', 'pearl'];
  const liveryIds: LiveryStyle[] = ['none', 'center', 'dual', 'side', 'chevron', 'number'];
  const spoilerIds: SpoilerStyle[] = ['none', 'lip', 'gt', 'swan', 'wing'];
  const rimIds: RimStyle[] = ['spoke5', 'mesh', 'turbofan', 'deepdish'];
  const tintIds: LightTint[] = ['amber', 'ice', 'emerald', 'crimson', 'violet'];

  const clampTune = (val: unknown, fallback: number) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(1, Math.min(5, Math.round(num)));
  };

  const vals: VehicleTuning = {
    engine: clampTune(raw.tuning?.engine, DEFAULT_VEHICLE.tuning.engine),
    tires: clampTune(raw.tuning?.tires, DEFAULT_VEHICLE.tuning.tires),
    aero: clampTune(raw.tuning?.aero, DEFAULT_VEHICLE.tuning.aero),
    nitro: clampTune(raw.tuning?.nitro, DEFAULT_VEHICLE.tuning.nitro),
  };

  const keys: (keyof VehicleTuning)[] = ['nitro', 'aero', 'tires', 'engine'];
  while (vals.engine + vals.tires + vals.aero + vals.nitro > MAX_TUNING_POINTS) {
    for (const k of keys) {
      if (vals.engine + vals.tires + vals.aero + vals.nitro <= MAX_TUNING_POINTS) break;
      if (vals[k] > 1) vals[k] -= 1;
    }
  }

  const carNumRaw = Number(raw.carNumber);
  const carNumber = Number.isFinite(carNumRaw) ? Math.max(0, Math.min(99, Math.round(carNumRaw))) : 7;

  return {
    body: ALL_BODY_IDS.includes(raw.body as BodyStyle) ? (raw.body as BodyStyle) : DEFAULT_VEHICLE.body,
    color: typeof raw.color === 'string' && VALID_HEX.test(raw.color) ? raw.color : DEFAULT_VEHICLE.color,
    accentColor:
      typeof raw.accentColor === 'string' && VALID_HEX.test(raw.accentColor)
        ? raw.accentColor
        : DEFAULT_VEHICLE.accentColor,
    finish: finishIds.includes(raw.finish as PaintFinish) ? (raw.finish as PaintFinish) : DEFAULT_VEHICLE.finish,
    livery: liveryIds.includes(raw.livery as LiveryStyle) ? (raw.livery as LiveryStyle) : DEFAULT_VEHICLE.livery,
    spoiler: spoilerIds.includes(raw.spoiler as SpoilerStyle) ? (raw.spoiler as SpoilerStyle) : DEFAULT_VEHICLE.spoiler,
    rimStyle: rimIds.includes(raw.rimStyle as RimStyle) ? (raw.rimStyle as RimStyle) : DEFAULT_VEHICLE.rimStyle,
    rimColor: typeof raw.rimColor === 'string' && VALID_HEX.test(raw.rimColor) ? raw.rimColor : DEFAULT_VEHICLE.rimColor,
    lightTint: tintIds.includes(raw.lightTint as LightTint) ? (raw.lightTint as LightTint) : DEFAULT_VEHICLE.lightTint,
    carNumber,
    tuning: vals,
    ...(sanitizeModelId(raw.customModelId) ? { customModelId: sanitizeModelId(raw.customModelId)! } : {}),
  };
}
