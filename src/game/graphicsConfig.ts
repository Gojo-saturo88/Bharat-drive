import type { GraphicsQuality } from '../shared/types.ts';

/**
 * Single source of truth for LOW / MEDIUM / HIGH / ULTRA rendering, streaming,
 * shadow, NPC, traffic, and memory budgets across desktop and mobile browsers.
 */
export interface GraphicsQualityProfile {
  dprCap: number;
  cameraFar: number;
  fogDensity: number;
  anisotropyCap: number;

  // Shadows
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowFrustumHalf: number;
  shadowFar: number;
  shadowRadius: number;
  /** Minimum frames between directional shadow updates (1 = every frame). */
  shadowUpdateStride: number;

  // World streaming & culling
  chunkLoadRadius: number;
  chunkUnloadMargin: number;
  lodDistanceMultiplier: number;

  // Distance-based NPC & traffic budgets
  npcMaxVisible: number;
  npcSpawnDist: number;
  npcFullAnimDist: number;
  npcThrottleAnimDist: number;
  npcAnimStride: number;
  trafficCullDist: number;
  humanCacheLimit: number;

  // Lighting, reflections & post-processing
  reflectionsEnabled: boolean;
  volumetricsEnabled: boolean;
  godRaysEnabled: boolean;
  postProcessEnabled: boolean;
  bloomStrength: number;
  bloomRadius: number;
  smaaEnabled: boolean;
  motionBlurEnabled: boolean;
  motionVelocityScale: number;
}

export const QUALITY_PROFILES: Record<GraphicsQuality, GraphicsQualityProfile> = {
  low: {
    dprCap: 1.0,
    cameraFar: 620,
    fogDensity: 0.0021,
    anisotropyCap: 2,
    shadowsEnabled: false,
    shadowMapSize: 512,
    shadowFrustumHalf: 32,
    shadowFar: 180,
    shadowRadius: 1.2,
    shadowUpdateStride: 4,
    chunkLoadRadius: 310,
    chunkUnloadMargin: 110,
    lodDistanceMultiplier: 0.72,
    npcMaxVisible: 10,
    npcSpawnDist: 78,
    npcFullAnimDist: 22,
    npcThrottleAnimDist: 56,
    npcAnimStride: 3,
    trafficCullDist: 185,
    humanCacheLimit: 6,
    reflectionsEnabled: false,
    volumetricsEnabled: false,
    godRaysEnabled: false,
    postProcessEnabled: false,
    bloomStrength: 0,
    bloomRadius: 0,
    smaaEnabled: false,
    motionBlurEnabled: false,
    motionVelocityScale: 0,
  },
  medium: {
    dprCap: 1.25,
    cameraFar: 820,
    fogDensity: 0.00108,
    anisotropyCap: 4,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    shadowFrustumHalf: 42,
    shadowFar: 260,
    shadowRadius: 1.8,
    shadowUpdateStride: 2,
    chunkLoadRadius: 440,
    chunkUnloadMargin: 120,
    lodDistanceMultiplier: 1.0,
    npcMaxVisible: 16,
    npcSpawnDist: 105,
    npcFullAnimDist: 28,
    npcThrottleAnimDist: 68,
    npcAnimStride: 2,
    trafficCullDist: 260,
    humanCacheLimit: 10,
    reflectionsEnabled: false,
    volumetricsEnabled: true,
    godRaysEnabled: false,
    postProcessEnabled: false,
    bloomStrength: 0,
    bloomRadius: 0,
    smaaEnabled: false,
    motionBlurEnabled: false,
    motionVelocityScale: 0,
  },
  high: {
    dprCap: 1.75,
    cameraFar: 1100,
    fogDensity: 0.00078,
    anisotropyCap: 8,
    shadowsEnabled: true,
    shadowMapSize: 1536,
    shadowFrustumHalf: 56,
    shadowFar: 290,
    shadowRadius: 2.6,
    shadowUpdateStride: 1,
    chunkLoadRadius: 580,
    chunkUnloadMargin: 140,
    lodDistanceMultiplier: 1.25,
    npcMaxVisible: 22,
    npcSpawnDist: 128,
    npcFullAnimDist: 34,
    npcThrottleAnimDist: 78,
    npcAnimStride: 2,
    trafficCullDist: 340,
    humanCacheLimit: 14,
    reflectionsEnabled: true,
    volumetricsEnabled: true,
    godRaysEnabled: true,
    postProcessEnabled: true,
    bloomStrength: 0.28,
    bloomRadius: 0.42,
    smaaEnabled: true,
    motionBlurEnabled: true,
    motionVelocityScale: 0.85,
  },
  ultra: {
    dprCap: 2.0,
    cameraFar: 1400,
    fogDensity: 0.00062,
    anisotropyCap: 16,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    shadowFrustumHalf: 72,
    shadowFar: 340,
    shadowRadius: 3.0,
    shadowUpdateStride: 1,
    chunkLoadRadius: 740,
    chunkUnloadMargin: 160,
    lodDistanceMultiplier: 1.5,
    npcMaxVisible: 28,
    npcSpawnDist: 150,
    npcFullAnimDist: 42,
    npcThrottleAnimDist: 92,
    npcAnimStride: 2,
    trafficCullDist: 420,
    humanCacheLimit: 18,
    reflectionsEnabled: true,
    volumetricsEnabled: true,
    godRaysEnabled: true,
    postProcessEnabled: true,
    bloomStrength: 0.34,
    bloomRadius: 0.48,
    smaaEnabled: true,
    motionBlurEnabled: true,
    motionVelocityScale: 0.95,
  },
};

export function getQualityProfile(quality: GraphicsQuality): GraphicsQualityProfile {
  return QUALITY_PROFILES[quality] ?? QUALITY_PROFILES.medium;
}
