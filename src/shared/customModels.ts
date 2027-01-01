import type { BodyStyle } from './types.ts';

export type ModelCategory = 'car' | 'auto' | 'bike' | 'bus' | 'truck' | 'human' | 'animal' | 'building';

export const ALL_MODEL_CATEGORIES: ModelCategory[] = [
  'car',
  'auto',
  'bike',
  'bus',
  'truck',
  'human',
  'animal',
  'building',
];

export const VEHICLE_MODEL_CATEGORIES: ModelCategory[] = ['car', 'auto', 'bike', 'bus', 'truck'];

export const MAX_MODEL_BYTES = 20 * 1024 * 1024; // 20 MB
export const TRIANGLE_WARN_THRESHOLD = 100_000;

export const CATEGORY_LABELS: Record<ModelCategory, string> = {
  car: 'Car',
  auto: 'Auto Rickshaw',
  bike: 'Bike / Moto',
  bus: 'Bus',
  truck: 'Truck',
  human: 'Human',
  animal: 'Animal',
  building: 'Building',
};

export function isVehicleCategory(cat: ModelCategory): boolean {
  return VEHICLE_MODEL_CATEGORIES.includes(cat);
}

/** Built-in fallback BodyStyle used for physics/collision and if custom GLB loading fails. */
export function categoryToFallbackBody(cat: ModelCategory): BodyStyle {
  switch (cat) {
    case 'auto':
      return 'auto';
    case 'bike':
      return 'motorcycle';
    case 'bus':
      return 'bus';
    case 'truck':
      return 'truck';
    case 'car':
    default:
      return 'coupe';
  }
}

export interface CustomModelMeta {
  id: string;
  name: string;
  category: ModelCategory;
  fileName: string;
  fileSize: number;
  url: string;
  scale: number;
  rotationX: number; // degrees
  rotationY: number; // degrees
  rotationZ: number; // degrees
  heightOffset: number; // meters
  speed: number; // 0.5..2.0 multiplier for vehicles
  handling: number; // 0.5..2.0 multiplier for vehicles
  enabled: boolean;
  triangleCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface CustomModelPatch {
  name?: string;
  category?: ModelCategory;
  scale?: number;
  rotationX?: number;
  rotationY?: number;
  rotationZ?: number;
  heightOffset?: number;
  speed?: number;
  handling?: number;
  enabled?: boolean;
  triangleCount?: number;
}

export function sanitizeModelName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Untitled Model';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 60);
  return cleaned || 'Untitled Model';
}

export function sanitizeModelCategory(raw: unknown): ModelCategory {
  if (typeof raw === 'string' && ALL_MODEL_CATEGORIES.includes(raw as ModelCategory)) {
    return raw as ModelCategory;
  }
  return 'car';
}

export function clampNum(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeModelId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (!/^[a-f0-9-]{8,64}$/i.test(raw)) return null;
  return raw;
}
