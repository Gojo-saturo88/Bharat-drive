import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type {
  AreaId,
  CameraMode,
  GraphicsQuality,
  MissionDef,
  RoomSnapshot,
  TrackId,
  TrackZoneId,
  VehicleConfig,
  WeatherMode,
} from '../shared/types.ts';
import { findClosestTrackPoint, getTrack, sampleBankedRoadY } from '../shared/tracks.ts';
import { BODY_OPTIONS, computeVehicleStats, DEFAULT_VEHICLE, lightTintHex, SPOILER_OPTIONS } from '../shared/vehicles.ts';
import type { JoltTuningOverrides } from './joltPhysics.ts';
import { getAreaForPosition, PARKED_VEHICLES, STORY_MISSION_1, STORY_NPCS } from '../shared/missions.ts';
import { buildCar, type CarRig } from './carBuilder.ts';
import { disposeGlbLoader, getCustomModelMeta, getGlbCacheStats, initGlbLoader } from './glbLoader.ts';
import { disposeHumanPrototypeCache, getHumanCacheStats } from './npcCharacterSystem.ts';
import { getQualityProfile } from './graphicsConfig.ts';
import { buildTrackScene, type BuiltTrack } from './trackBuilder.ts';
import { TrafficSystem } from './indianVehicles.ts';
import { IndianLifeSystem, type NearbyNpcPrompt } from './indianLife.ts';
import type { NpcDialogueInfo } from './npcAi.ts';
import {
  buildPlayerAvatar,
  buildStoryNpc,
  createMissionBeacon,
  createRainSystem,
  type MissionBeacon,
  type PlayerAvatarRig,
  type RainSystem,
  type StoryNpcRig,
} from './rainAndAvatar.ts';
import { createHdriSkyTexture, createShowroomFloorTexture, createSmokeSpriteTexture } from './textures.ts';
import { createAtmosphericSkyMaterial } from './worldShaders.ts';
import { RaceAudio } from './audio.ts';
import { buildColliderDebugLines, type ColliderResolution } from './worldColliders.ts';
import { JoltPhysicsWorld, loadJolt } from './joltPhysics.ts';
import {
  EXP_ROAD_Y,
  EXP_SIDEWALK_Y,
  isInsideCityExpansionBounds,
  isOnExpandedCityRoad,
} from './openWorldCity.ts';
import {
  ThirdPersonCharacterController,
  type OnFootInput,
  type OnFootTouchInput,
} from './characterController.ts';
import {
  buildBuilderPropMesh,
  CollectiblesSystem,
  NightFireflySystem,
  type BuiltBuilderProp,
} from './worldFeatures.ts';
import {
  getDayPhaseInfo,
  getWorldCollectibles,
  type BuilderPropKind,
  type DayPhaseInfo,
  type PlacedWorldProp,
  type WorldCollectibleDef,
} from '../shared/worldFeatures.ts';

export type TimeOfDayMode = 'auto' | 'day' | 'dusk' | 'night';

export interface NearbyPrompt {
  kind: 'enter' | 'ride' | 'exit' | 'talk';
  label: string;
}

export interface HudTelemetry {
  speedKmh: number;
  gear: number;
  rpm: number; // 0..1 normalized
  nitro: number; // 0..1
  drifting: boolean;
  boosting: boolean;
  offTrack: boolean;
  onFoot: boolean;
  ridingWithName: string | null;
  x: number;
  y: number;
  z: number;
  heading: number;
  zone: TrackZoneId;
  areaId: AreaId;
  areaLabel: string;
  raining: boolean;
  nearbyPrompt: NearbyPrompt | null;
  missionDistM: number | null;
  dayPhaseId: DayPhaseInfo['id'];
  dayPhaseLabel: string;
  dayPhaseShort: string;
}

export interface LocalPlayerStatePayload {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  steer: number;
  drifting: boolean;
  boosting: boolean;
  offTrack: boolean;
  onFoot: boolean;
  ridingWithId: string | null;
}

export interface ProjectedLabel {
  id: string;
  name: string;
  onFoot: boolean;
  riding: boolean;
  connected: boolean;
  x: number;
  y: number;
  visible: boolean;
}

interface RemotePlayerEntry {
  rig: CarRig;
  avatar: PlayerAvatarRig;
  configHash: string;
  currX: number;
  currY: number;
  currZ: number;
  currHeading: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetHeading: number;
  targetSpeed: number;
  targetSteer: number;
  drifting: boolean;
  boosting: boolean;
  onFoot: boolean;
  ridingWithId: string | null;
  connected: boolean;
  name: string;
  prevMatrixWorld: THREE.Matrix4;
  velProxy: THREE.Mesh;
  velMat: THREE.ShaderMaterial;
}

interface ParkedVehicleEntry {
  id: string;
  config: VehicleConfig;
  rig: CarRig;
  x: number;
  y: number;
  z: number;
  heading: number;
  active: boolean;
}

interface SmokeParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

export interface TouchInput {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  nitro: boolean;
}
export type { OnFootTouchInput };

export interface EngineCallbacks {
  onTelemetry: (t: HudTelemetry) => void;
  onSendState: (p: LocalPlayerStatePayload) => void;
  onLabels: (labels: ProjectedLabel[]) => void;
  onFps?: (fps: number) => void;
  onCameraChange?: (mode: CameraMode) => void;
  onToggleMap?: () => void;
  onToggleColliders?: (enabled: boolean) => void;
  onMissionEvent?: (event: 'picked_up' | 'completed') => void;
  onVehicleSwapped?: (config: VehicleConfig) => void;
  onCollectiblePicked?: (coin: WorldCollectibleDef) => void;
  onToggleBuilder?: (active: boolean) => void;
  onPlacedPropsChange?: (props: PlacedWorldProp[]) => void;
  onStartStoryMission?: (npcId: string) => void;
  onNearbyNpcChange?: (npc: NearbyNpcPrompt | null) => void;
  onNpcDialogueChange?: (dialogue: NpcDialogueInfo | null) => void;
}

// Per-object velocity buffer shader encoding screen-space displacement in RG
const VelocityBufferVertex = /* glsl */ `
  uniform mat4 uPrevViewProj;
  uniform mat4 uPrevModel;
  varying vec4 vCurrClip;
  varying vec4 vPrevClip;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vCurrClip = projectionMatrix * viewMatrix * worldPos;
    vec4 prevWorldPos = uPrevModel * vec4(position, 1.0);
    vPrevClip = uPrevViewProj * prevWorldPos;
    gl_Position = vCurrClip;
  }
`;

const VelocityBufferFragment = /* glsl */ `
  varying vec4 vCurrClip;
  varying vec4 vPrevClip;
  void main() {
    vec2 currNdc = vCurrClip.xy / max(0.0001, vCurrClip.w);
    vec2 prevNdc = vPrevClip.xy / max(0.0001, vPrevClip.w);
    vec2 vel = (currNdc - prevNdc) * 0.5;
    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

// Sharpness mask fragment shader for player car (B = 1.0 protects player car from motion blur!)
const PlayerMaskFragment = /* glsl */ `
  void main() {
    gl_FragColor = vec4(0.0, 0.0, 1.0, 1.0);
  }
`;

// Camera-movement motion blur (forward speed zoom + camera pan/turn streaks) while keeping the player's car sharp
const ObjectMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    tVelocity: { value: null },
    uVelocityScale: { value: 0.75 },
    uIntensity: { value: 0.0 },
    uCamTurnVel: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tVelocity;
    uniform float uVelocityScale;
    uniform float uIntensity;
    uniform float uCamTurnVel;
    varying vec2 vUv;
    void main() {
      vec4 velSample = texture2D(tVelocity, vUv);
      vec4 crisp = texture2D(tDiffuse, vUv);
      // Keep the player's car razor-sharp (B channel mask written by local player proxy)
      if (velSample.b > 0.45) {
        gl_FragColor = crisp;
        return;
      }

      vec2 center = vec2(0.5, 0.46);
      vec2 dir = vUv - center;
      float dist = length(dir);
      // Radial forward camera movement streak + horizontal camera yaw pan streak
      vec2 camRadial = dir * (uIntensity * 0.024 * smoothstep(0.14, 0.88, dist));
      vec2 camPan = vec2(uCamTurnVel * (0.45 + 0.55 * dist), 0.0);
      vec2 objVel = velSample.rg * uVelocityScale;
      vec2 vel = camRadial + camPan + (length(objVel) > 0.0008 ? objVel * 0.55 : vec2(0.0));
      float vLen = length(vel);
      if (vLen > 0.036) vel *= 0.036 / vLen;

      vec4 col = crisp;
      if (vLen > 0.0007) {
        float wSum = 1.0;
        for (int i = 1; i <= 5; i++) {
          float f = float(i) / 5.0;
          vec2 sUv = clamp(vUv - vel * f, 0.0, 1.0);
          // Do not bleed blurred scenery back across the protected player silhouette
          if (texture2D(tVelocity, sUv).b < 0.45) {
            float w = 1.0 - f * 0.68;
            col += texture2D(tDiffuse, sUv) * w;
            wSum += w;
          }
        }
        col /= wSum;
      }
      if (uIntensity > 0.002) {
        float vig = 1.0 - smoothstep(0.5, 1.15, dist) * (uIntensity * 0.22);
        col.rgb *= vig;
      }
      gl_FragColor = col;
    }
  `,
};

// GTA VI–inspired cinematic filmic color grading in linear HDR before OutputPass:
// cool teal-indigo shadows, warm golden-peach highlights, rich S-curve contrast, subtle film grain.
const ColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.15 },
    uSaturation: { value: 1.16 },
    uShadowTint: { value: new THREE.Vector3(0.84, 0.95, 1.12) },
    uHighlightTint: { value: new THREE.Vector3(1.12, 1.00, 0.88) },
    uSplitStrength: { value: 0.44 },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uSplitStrength;
    uniform float uTime;
    varying vec2 vUv;

    float filmHash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = max(tex.rgb, vec3(0.0));

      // Subtle horizontal anamorphic highlight streak on blazing sun/headlight/brake peaks
      vec3 hBlurL = texture2D(tDiffuse, vUv + vec2(-0.012, 0.0)).rgb;
      vec3 hBlurR = texture2D(tDiffuse, vUv + vec2(0.012, 0.0)).rgb;
      float streakL = max(0.0, dot(hBlurL, vec3(0.2126, 0.7152, 0.0722)) - 1.35);
      float streakR = max(0.0, dot(hBlurR, vec3(0.2126, 0.7152, 0.0722)) - 1.35);
      col += (hBlurL * min(0.55, streakL) + hBlurR * min(0.55, streakR)) * vec3(1.15, 0.88, 0.72) * 0.14;

      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float t = lum / (1.0 + lum); // perceptual 0..1 key for linear HDR

      // Filmic S-curve contrast applied as luminance ratio so HDR bloom peaks stay crisp
      float pivoted = t * t * (3.0 - 2.0 * t);
      float targetT = clamp(mix(t, pivoted, 0.62) * mix(0.91, 1.08, smoothstep(0.08, 0.66, t)), 0.0, 0.994);
      targetT = pow(targetT, mix(1.0, uContrast, 0.46));
      float targetLum = targetT / max(1.0 - targetT, 0.008);
      float lumScale = clamp(mix(1.0, targetLum / max(lum, 0.0005), 0.76), 0.42, 1.92);
      col *= lumScale;

      // Split-toning: cool teal-indigo shadows, warm golden-peach highlights
      float t2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float tk = t2 / (1.0 + t2);
      float shadowW = pow(clamp(1.0 - tk * 1.52, 0.0, 1.0), 1.4);
      float highlightW = pow(clamp((tk - 0.16) * 1.42, 0.0, 1.0), 1.2);
      vec3 gradeTint = mix(vec3(1.0), uShadowTint, shadowW * uSplitStrength);
      gradeTint = mix(gradeTint, uHighlightTint, highlightW * uSplitStrength);
      col *= gradeTint;

      // Subtle cool toe lift prevents crushed muddy blacks while deepening shadow hue
      col += vec3(0.004, 0.007, 0.014) * shadowW * 0.55;

      // Rich filmic saturation boost
      float finalLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(mix(vec3(finalLum), col, uSaturation), vec3(0.0));

      // Ultra-subtle cinema film grain whisper
      float grain = (filmHash(vUv * 540.0 + fract(uTime * 11.7)) - 0.5) * 0.012;
      col = max(col + vec3(grain), vec3(0.0));

      // Gentle optical vignette to frame the lit street corridor
      vec2 d = vUv - vec2(0.5);
      float vig = 1.0 - smoothstep(0.38, 0.96, length(d)) * 0.16;
      col *= vig;

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

function createVelocityMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPrevViewProj: { value: new THREE.Matrix4() },
      uPrevModel: { value: new THREE.Matrix4() },
    },
    vertexShader: VelocityBufferVertex,
    fragmentShader: VelocityBufferFragment,
    depthWrite: true,
    depthTest: true,
  });
}

function createPlayerMaskMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VelocityBufferVertex,
    fragmentShader: PlayerMaskFragment,
    uniforms: {
      uPrevViewProj: { value: new THREE.Matrix4() },
      uPrevModel: { value: new THREE.Matrix4() },
    },
    depthWrite: true,
    depthTest: true,
  });
}

function getVelProxyScale(body: VehicleConfig['body']): [number, number, number] {
  if (body === 'bus') return [2.5, 2.9, 9.2];
  if (body === 'truck') return [2.45, 2.8, 6.8];
  if (body === 'tractor') return [1.9, 2.1, 3.6];
  if (body === 'auto') return [1.65, 2.05, 3.18];
  if (body === 'motorcycle' || body === 'scooter') return [0.9, 1.35, 2.15];
  if (body === 'suv') return [2.15, 1.8, 4.75];
  if (body === 'formula') return [2.0, 0.95, 4.9];
  if (body === 'supra_mk5') return [1.96, 1.24, 4.4];
  if (body === 'bmw_m4_csl') return [2.02, 1.32, 4.78];
  if (body === 'muscle') return [2.05, 1.38, 4.85];
  return [1.98, 1.28, 4.6];
}

/** Lightweight feature probe for WebGPU availability; renderer remains WebGL2 with full fallback. */
export function hasWebGpuSupport(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

const _camGoal = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _projVec = new THREE.Vector3();
// Golden evening low sun direction matching sky shader & god rays
const _sunOffset = new THREE.Vector3(340, 128, 220).normalize().multiplyScalar(118);
const _lightDir = new THREE.Vector3().copy(_sunOffset).normalize();
const _lightRight = new THREE.Vector3(0, 1, 0).cross(_lightDir).normalize();
const _lightUp = new THREE.Vector3().crossVectors(_lightDir, _lightRight).normalize();
const _snapTmp = new THREE.Vector3();

// 6-speed gear upper km/h thresholds (for crisp automatic shifting + hysteresis)
const GEAR_MAX_KMH = [0, 58, 106, 156, 206, 256, 330];

function angleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function hashVehicle(v: VehicleConfig): string {
  return `${v.body}|${v.customModelId ?? ''}|${v.color}|${v.accentColor}|${v.finish}|${v.livery}|${v.spoiler}|${v.rimStyle}|${v.rimColor}|${v.lightTint}|${v.carNumber}`;
}

export class RacingEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private maxAniso: number;
  private quality: GraphicsQuality = 'medium';
  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private audio = new RaceAudio();

  // Environments
  private garageEnvTex: THREE.Texture;
  private raceSkyTex: THREE.Texture;
  private raceEnvTex: THREE.Texture;

  // Post-processing & per-object velocity buffer
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private motionPass: ShaderPass | null = null;
  private colorGradingPass: ShaderPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private velocityTarget: THREE.WebGLRenderTarget | null = null;
  private velocityScene = new THREE.Scene();
  private velProxyGeo = new THREE.BoxGeometry(1, 1, 1);
  private localVelProxy: THREE.Mesh;
  private localVelMat: THREE.ShaderMaterial;
  private localPrevMatrix = new THREE.Matrix4();
  private prevViewProj = new THREE.Matrix4();
  private _currViewProjTmp = new THREE.Matrix4();
  private _nextViewProjTmp = new THREE.Matrix4();
  private hasPrevViewProj = false;
  private velClearColor = new THREE.Color(0x000000);
  private prevClearColor = new THREE.Color();

  // Lighting
  private keyLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private ambientFill: THREE.AmbientLight;
  private rimLight: THREE.DirectionalLight;
  private studioLights: THREE.Object3D[] = [];

  // Dynamic vehicle headlights & brake lights (cast real-time shadows at dusk/night/tunnel)
  private vehicleLightRig: THREE.Group;
  private headlightL: THREE.SpotLight;
  private headlightR: THREE.SpotLight;
  private brakeSpot: THREE.SpotLight;
  private hlConeMat: THREE.ShaderMaterial;
  private hlConeGeo: THREE.ConeGeometry;
  private hlConeL: THREE.Mesh;
  private hlConeR: THREE.Mesh;
  private hlColorTmp = new THREE.Color();
  private hlIvory = new THREE.Color('#FFF2D4');
  private localBraking = false;
  private headlightFactor = 0;

  // Mode
  private mode: 'garage' | 'world' = 'garage';
  private cameraMode: CameraMode = 'chase';
  private muted = false;

  // Showroom
  private showroomGroup: THREE.Group;
  private turntableGroup: THREE.Group;
  private garageCar: CarRig | null = null;
  private garageCarHash = '';
  private garageAngle = 0.72;
  private garagePitch = 0.2;
  private garageDist = 6.6;
  private dragging = false;
  private dragX = 0;
  private dragY = 0;
  private userOrbitTimer = 0;

  // Open World State
  private activeTrackId: TrackId | null = null;
  private builtTrack: BuiltTrack | null = null;
  private trafficSystem: TrafficSystem | null = null;
  private lifeSystem: IndianLifeSystem | null = null;
  private rainSystem: RainSystem | null = null;
  private missionBeacon: MissionBeacon | null = null;
  private parkedVehicles: ParkedVehicleEntry[] = [];
  private debugColliders = false;
  private colliderDebugObj: { object: THREE.LineSegments; dispose: () => void } | null = null;
  private lastBumpAudioTime = 0;
  private colRes: ColliderResolution = { hit: false, x: 0, z: 0, nx: 0, nz: 0, maxPen: 0 };
  private joltWorld: JoltPhysicsWorld | null = null;
  private joltLoading = false;
  private joltActiveBody: VehicleConfig['body'] | null = null;
  private joltTuningKey = '';
  private _interpPos = new THREE.Vector3();
  private _interpQuat = new THREE.Quaternion();
  private _interpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private _fwdTmp = new THREE.Vector3();
  private _rightTmp = new THREE.Vector3();
  private builderActive = false;
  private builderKind: BuilderPropKind = 'chai_stall';
  private builderYawOffset = 0;
  private builderGhost: BuiltBuilderProp | null = null;
  private placedProps: { data: PlacedWorldProp; mesh: BuiltBuilderProp }[] = [];
  private placedPropsGroup = new THREE.Group();
  private collectiblesSystem: CollectiblesSystem | null = null;
  private collectedIds = new Set<string>();
  private fireflySystem: NightFireflySystem | null = null;
  private vikramNpc: StoryNpcRig | null = null;
  private charGrounded = true;
  private dayPhase: DayPhaseInfo = { id: 'day', label: 'Daylight', short: 'DAY', lampFactor: 0, fireflyFactor: 0 };
  private morningFogCol = new THREE.Color('#E8C39E');
  private morningSunCol = new THREE.Color('#FFD7A1');
  private activeMission: MissionDef | null = null;
  private missionStage: 'pickup' | 'drop' | null = null;
  private weatherMode: WeatherMode = 'auto';
  private weatherClockSec = 0;
  private rainIntensity = 0;
  private timeOfDayMode: TimeOfDayMode = 'auto';
  private dayClockSec = 30; // opens in iconic warm golden-hour sunset glow
  private currentNightFactor = 0.34;
  private sunDirTmp = new THREE.Vector3(340, 128, 220).normalize();
  private dayColor = new THREE.Color('#CBE0F0');
  private duskColor = new THREE.Color('#DF8460');
  private nightColor = new THREE.Color('#141A30');
  private rainFogColor = new THREE.Color('#5A6A7C');
  private daySunCol = new THREE.Color('#FFF2D6');
  private duskSunCol = new THREE.Color('#FF994D');
  private nightSunCol = new THREE.Color('#7FA8EC');
  private dayHemiSky = new THREE.Color('#9ED0F8');
  private duskHemiSky = new THREE.Color('#F29584');
  private nightHemiSky = new THREE.Color('#3C588C');
  private dayHemiGround = new THREE.Color('#6F5844');
  private duskHemiGround = new THREE.Color('#472D30');
  private nightHemiGround = new THREE.Color('#141724');
  private _tmpFogCol = new THREE.Color();
  private _tmpSunCol = new THREE.Color();
  private _tmpHemiSky = new THREE.Color();
  private _tmpHemiGround = new THREE.Color();
  private hornCooldown = 0;
  private localPlayerId = '';
  private room: RoomSnapshot | null = null;
  private localCar: CarRig | null = null;
  private localCarHash = '';
  private localVehicleConfig: VehicleConfig | null = null;
  private localAvatar: PlayerAvatarRig;
  private remotes = new Map<string, RemotePlayerEntry>();
  private worldInitialized = false;

  // Local player physics / walking / passenger state
  private px = 0;
  private py = 0;
  private pz = 0;
  private vx = 0;
  private vz = 0;
  private heading = 0;
  private speed = 0;
  private steer = 0;
  private nitro = 1;
  private drifting = false;
  private boosting = false;
  private offTrack = false;
  private onFoot = false;
  private ridingWithId: string | null = null;
  private nearbyPrompt: NearbyPrompt | null = null;
  private nearbyTargetId: string | null = null;
  private nearbyNpc: NearbyNpcPrompt | null = null;
  private activeNpcDialogue: NpcDialogueInfo | null = null;
  private npcCheckAccum = 0;
  private currentZone: TrackZoneId = 'city';
  private lastSampleIndex = 0;
  private roadSlope = 0;

  // Dynamic suspension & weight transfer
  private bodyRoll = 0;
  private bodyPitch = 0;
  private suspY = 0;
  private suspVel = 0;
  private prevSpeed = 0;
  private currentGear = 1;
  private rpm = 0.15;
  private shiftKick = 0;
  private stateSendAccum = 0;
  private hudSendAccum = 0;
  private camInitialized = false;
  private camRoll = 0;
  private camShake = 0;
  private orbitYawOffset = 0.52;
  private orbitPitch = 0.36;
  private lastCamFov = 52;
  private missionEventCooldown = 0;
  private lastBreakerTime = 0;

  // Tire smoke pool (soft radial billowing canvas sprite puffs)
  private smokeParticles: SmokeParticle[] = [];
  private smokeGeo: THREE.PlaneGeometry;
  private smokeTex: THREE.CanvasTexture;
  private smokeSpawnAccum = 0;
  private underSparkAccum = 0;

  // Collision & underbody spark pool
  private sparks: SparkParticle[] = [];
  private sparkGeo: THREE.BoxGeometry;
  private sparkMat: THREE.MeshBasicMaterial;

  // Dynamic tyre skid marks pool (ring buffer aligned flat on elevated road)
  private skidPool: THREE.Mesh[] = [];
  private skidGeo: THREE.PlaneGeometry;
  private skidMat: THREE.MeshBasicMaterial;
  private skidCursor = 0;
  private skidAccum = 0;

  // Vehicle driving input state (kept strictly separate from on-foot controls)
  private keys = new Set<string>();
  private touch: TouchInput = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    nitro: false,
  };
  // On-foot third-person character controller & separate touch state
  private characterCtrl = new ThirdPersonCharacterController();
  private onFootTouch: OnFootTouchInput = {
    moveX: 0,
    moveZ: 0,
    run: false,
    jump: false,
  };
  private dragPointerId: number | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, initialQuality: GraphicsQuality = 'medium') {
    this.container = container;
    this.callbacks = callbacks;
    this.quality = initialQuality;

    this.isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    initGlbLoader(this.renderer);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0E131B');
    this.scene.fog = new THREE.FogExp2('#0E131B', 0.015);

    // Pre-bake studio showroom environment + rich GTA VI golden-hour Sky Shader PMREM
    // so glossy clearcoat paint, chrome, puddles, and glass mirror vivid sun, coral clouds & horizon.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    this.garageEnvTex = pmrem.fromScene(new RoomEnvironment(), 0.035).texture;
    this.raceSkyTex = createHdriSkyTexture();

    const skyEnvScene = new THREE.Scene();
    const skyEnvGeo = new THREE.SphereGeometry(40, 32, 20);
    const skyEnvMat = createAtmosphericSkyMaterial(this.sunDirTmp, 6);
    skyEnvMat.uniforms.uNightFactor.value = 0.34;
    skyEnvScene.add(new THREE.Mesh(skyEnvGeo, skyEnvMat));
    this.raceEnvTex = pmrem.fromScene(skyEnvScene, 0.018).texture;
    skyEnvGeo.dispose();
    skyEnvMat.dispose();
    pmrem.dispose();

    this.scene.environment = this.garageEnvTex;
    this.scene.environmentIntensity = 0.78;

    this.camera = new THREE.PerspectiveCamera(
      52,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.2,
      2400,
    );

    // 3-point lighting rig
    this.keyLight = new THREE.DirectionalLight('#FFF1DC', 1.25);
    this.keyLight.position.set(12, 18, 10);
    this.keyLight.shadow.camera.near = 6;
    this.keyLight.shadow.camera.far = 280;
    this.keyLight.shadow.camera.left = -56;
    this.keyLight.shadow.camera.right = 56;
    this.keyLight.shadow.camera.top = 56;
    this.keyLight.shadow.camera.bottom = -56;
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.025;
    this.keyLight.shadow.radius = 2.8;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.hemiLight = new THREE.HemisphereLight('#D4E6F8', '#8C735B', 0.62);
    this.scene.add(this.hemiLight);

    this.ambientFill = new THREE.AmbientLight('#FFF4E0', 0.32);
    this.scene.add(this.ambientFill);

    this.rimLight = new THREE.DirectionalLight('#9AC2FF', 0.45);
    this.rimLight.position.set(-10, 8, -14);
    this.scene.add(this.rimLight);

    // Dynamic vehicle headlights & brake lights rig (attached to scene, synced to player vehicle)
    this.vehicleLightRig = new THREE.Group();
    this.vehicleLightRig.rotation.order = 'YXZ';
    this.vehicleLightRig.visible = false;

    const makeHeadlightSpot = (offsetX: number, targetX: number): THREE.SpotLight => {
      const spot = new THREE.SpotLight(0xfff2d4, 0, 76, Math.PI / 5.0, 0.62, 1.35);
      spot.position.set(offsetX, 0.72, 2.05);
      spot.target.position.set(targetX, -0.55, 28);
      spot.shadow.mapSize.set(512, 512);
      spot.shadow.camera.near = 0.5;
      spot.shadow.camera.far = 64;
      spot.shadow.bias = -0.0008;
      spot.shadow.normalBias = 0.04;
      spot.shadow.radius = 2.2;
      this.vehicleLightRig.add(spot);
      this.vehicleLightRig.add(spot.target);
      return spot;
    };
    this.headlightL = makeHeadlightSpot(-0.66, -0.45);
    this.headlightR = makeHeadlightSpot(0.66, 0.45);

    this.brakeSpot = new THREE.SpotLight(0xff2626, 0, 22, Math.PI / 2.2, 0.8, 1.45);
    this.brakeSpot.position.set(0, 0.82, -2.2);
    this.brakeSpot.target.position.set(0, -0.35, -12);
    this.brakeSpot.shadow.mapSize.set(256, 256);
    this.brakeSpot.shadow.camera.near = 0.4;
    this.brakeSpot.shadow.camera.far = 20;
    this.brakeSpot.shadow.bias = -0.001;
    this.brakeSpot.shadow.normalBias = 0.03;
    this.vehicleLightRig.add(this.brakeSpot);
    this.vehicleLightRig.add(this.brakeSpot.target);

    // Subtle soft volumetric headlight beam cones for dusk/night/rain clarity
    this.hlConeGeo = new THREE.ConeGeometry(2.6, 18, 20, 1, true);
    // Point apex at origin (0,0,0) and flare forward along +Z
    this.hlConeGeo.translate(0, -9, 0);
    this.hlConeGeo.rotateX(-Math.PI / 2);
    this.hlConeMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#FFF2D4') },
        uOpacity: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float fade = pow(clamp(vUv.y, 0.0, 1.0), 1.9) * smoothstep(0.0, 0.14, 1.0 - vUv.y);
          gl_FragColor = vec4(uColor, fade * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const makeCone = (sx: number): THREE.Mesh => {
      const cone = new THREE.Mesh(this.hlConeGeo, this.hlConeMat);
      cone.position.set(sx, 0.68, 2.25);
      cone.rotation.x = 0.06;
      cone.frustumCulled = false;
      this.vehicleLightRig.add(cone);
      return cone;
    };
    this.hlConeL = makeCone(-0.66);
    this.hlConeR = makeCone(0.66);

    this.scene.add(this.vehicleLightRig);

    // Showroom studio environment
    this.showroomGroup = new THREE.Group();
    this.turntableGroup = new THREE.Group();
    this.showroomGroup.add(this.turntableGroup);
    this.buildShowroom();
    this.scene.add(this.showroomGroup);

    // Tire smoke pool (soft radial billowing canvas sprite billboards)
    this.smokeTex = createSmokeSpriteTexture();
    this.smokeGeo = new THREE.PlaneGeometry(1.15, 1.15);
    for (let i = 0; i < 84; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.smokeTex,
        color: 0xf4ebe2,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.smokeGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.smokeParticles.push({ mesh, mat, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.72 });
    }

    // Bright additive golden spark pool for underbody scrapes & guardrail/car collisions
    this.sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.62);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffd26a,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    for (let i = 0; i < 56; i++) {
      const mesh = new THREE.Mesh(this.sparkGeo, this.sparkMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.sparks.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.36 });
    }

    // Dynamic tyre skid marks pool (flat road-aligned decals)
    this.skidGeo = new THREE.PlaneGeometry(0.34, 1.45);
    this.skidGeo.rotateX(-Math.PI / 2);
    this.skidMat = new THREE.MeshBasicMaterial({
      color: 0x0b0d10,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    for (let i = 0; i < 180; i++) {
      const m = new THREE.Mesh(this.skidGeo, this.skidMat);
      m.visible = false;
      this.scene.add(m);
      this.skidPool.push(m);
    }

    // Sharpness protection mask proxy for local player car (prevents camera motion blur on player's car!)
    this.localVelMat = createPlayerMaskMaterial();
    this.localVelProxy = new THREE.Mesh(this.velProxyGeo, this.localVelMat);
    this.localVelProxy.visible = false;
    this.velocityScene.add(this.localVelProxy);

    // Local walking player avatar & mission beacon
    this.localAvatar = buildPlayerAvatar('#EF4444');
    this.localAvatar.group.visible = false;
    this.scene.add(this.localAvatar.group);

    this.missionBeacon = createMissionBeacon();
    this.scene.add(this.missionBeacon.group);

    this.rainSystem = createRainSystem(this.quality);
    this.scene.add(this.rainSystem.object);

    // Apply initial graphics quality (sets DPR, shadows, bloom, motion blur)
    this.setGraphicsQuality(initialQuality);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Event bindings
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);

    this.lastTime = performance.now();
    this.tick();
  }

  private ensureComposer(): void {
    if (this.isSoftwareGl || this.composer) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);

    const gl = this.renderer.getContext();
    const supportsHalfFloat = Boolean(
      this.renderer.capabilities.isWebGL2 &&
        (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')),
    );
    const hdrType = supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    const velTarget = new THREE.WebGLRenderTarget(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)), {
      type: hdrType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.velocityTarget = velTarget;

    // Explicit half-float HDR render target for true HDR bloom & linear post-processing
    const hdrTarget = new THREE.WebGLRenderTarget(w, h, {
      type: hdrType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      samples: 0,
    });

    const composer = new EffectComposer(this.renderer, hdrTarget);
    composer.addPass(new RenderPass(this.scene, this.camera));

    // Cinematic linear HDR bloom (High preset only): threshold protects car body paint
    // while giving sunset rims, headlights, tail/brake lights & neon signs rich halo glow.
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      0.28,
      0.42,
      supportsHalfFloat ? 1.25 : 0.94,
    );
    bloom.enabled = this.quality === 'high' || this.quality === 'ultra';
    composer.addPass(bloom);

    const motion = new ShaderPass(ObjectMotionBlurShader);
    motion.uniforms.tVelocity.value = velTarget.texture;
    composer.addPass(motion);

    const colorGrading = new ShaderPass(ColorGradingShader);
    composer.addPass(colorGrading);

    // Single ACES Filmic tone mapping + linear-to-sRGB output conversion
    composer.addPass(new OutputPass());

    // Subpixel Morphological Anti-Aliasing (High/Ultra preset, runs in sRGB space after OutputPass)
    const smaa = new SMAAPass();
    smaa.enabled = this.quality === 'high' || this.quality === 'ultra';
    composer.addPass(smaa);

    this.composer = composer;
    this.bloomPass = bloom;
    this.motionPass = motion;
    this.colorGradingPass = colorGrading;
    this.smaaPass = smaa;
  }

  private readonly _camFrustum = new THREE.Frustum();
  private readonly _frustumProjScreen = new THREE.Matrix4();
  private shadowFrameCounter = 0;
  private lastShadowCamX = 1e9;
  private lastShadowCamZ = 1e9;
  private lastShadowNight = -1;

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    const profile = getQualityProfile(quality);
    this.joltWorld?.setQualityBudget(quality);
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);

    const dprCap = profile.dprCap;
    this.drsScale = 1.0;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, dprCap));
    this.renderer.setSize(w, h);

    // Sync camera far plane to quality draw distance for tighter depth precision & earlier culling
    if (Math.abs(this.camera.far - profile.cameraFar) > 1) {
      this.camera.far = profile.cameraFar;
      this.camera.updateProjectionMatrix();
    }

    const shadowsOn = !this.isSoftwareGl && profile.shadowsEnabled;
    this.renderer.shadowMap.enabled = shadowsOn;
    // Smart directional shadow throttling: skip redundant shadow passes on LOW/MEDIUM
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = shadowsOn;
    this.keyLight.castShadow = shadowsOn;
    const mapRes = profile.shadowMapSize;
    const frustumHalf = profile.shadowFrustumHalf;
    const sCam = this.keyLight.shadow.camera;
    sCam.left = -frustumHalf;
    sCam.right = frustumHalf;
    sCam.top = frustumHalf;
    sCam.bottom = -frustumHalf;
    sCam.far = profile.shadowFar;
    sCam.updateProjectionMatrix();
    this.keyLight.shadow.radius = profile.shadowRadius;
    if (this.keyLight.shadow.mapSize.width !== mapRes) {
      this.keyLight.shadow.mapSize.width = mapRes;
      this.keyLight.shadow.mapSize.height = mapRes;
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }

    if (!this.isSoftwareGl && profile.postProcessEnabled) {
      this.ensureComposer();
      if (this.bloomPass) {
        this.bloomPass.enabled = true;
        this.bloomPass.strength = profile.bloomStrength;
        this.bloomPass.radius = profile.bloomRadius;
      }
      if (this.smaaPass) {
        this.smaaPass.enabled = profile.smaaEnabled;
      }
      if (this.motionPass) {
        this.motionPass.enabled = profile.motionBlurEnabled;
        this.motionPass.uniforms.uVelocityScale.value = profile.motionVelocityScale;
      }
      if (this.colorGradingPass) {
        this.colorGradingPass.enabled = true;
      }
      this.composer?.setSize(w, h);
      this.velocityTarget?.setSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    } else {
      if (this.bloomPass) this.bloomPass.enabled = false;
      if (this.smaaPass) this.smaaPass.enabled = false;
      if (this.motionPass) this.motionPass.enabled = false;
      if (this.colorGradingPass) this.colorGradingPass.enabled = false;
    }

    this.adaptiveReduced = false;
    this.lowFpsAccum = 0;
    this.highFpsAccum = 0;
    this.shadowFrameCounter = 0;
    this.lastShadowNight = -1;

    // Toggle High/Ultra planar wet road reflections + god rays immediately
    if (this.builtTrack) {
      this.builtTrack.setReflectionsEnabled(!this.isSoftwareGl && profile.reflectionsEnabled);
      this.builtTrack.setVolumetricEnabled(!this.isSoftwareGl && profile.volumetricsEnabled);
      this.builtTrack.setGodRaysEnabled(!this.isSoftwareGl && profile.godRaysEnabled);
    }
    if (this.rainSystem) {
      this.scene.remove(this.rainSystem.object);
      this.rainSystem.dispose();
      this.rainSystem = createRainSystem(quality);
      this.scene.add(this.rainSystem.object);
    }
    if (this.fireflySystem) {
      this.scene.remove(this.fireflySystem.points);
      this.fireflySystem.dispose();
      this.fireflySystem = new NightFireflySystem(quality);
      this.scene.add(this.fireflySystem.points);
    }
    if (this.mode === 'world' && this.activeTrackId && this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = profile.fogDensity;
    }
  }

  /** Programmatic performance snapshot (renderer draw calls, memory, chunks, NPCs, caches). */
  public getPerformanceStats() {
    return {
      quality: this.quality,
      drsScale: this.drsScale,
      render: {
        calls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        points: this.renderer.info.render.points,
        lines: this.renderer.info.render.lines,
      },
      memory: {
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
      },
      chunks: this.builtTrack?.getOpenWorldStats?.() ?? null,
      npcs: this.lifeSystem?.getStats() ?? null,
      traffic: this.trafficSystem?.getStats() ?? null,
      glbCache: getGlbCacheStats(),
      humanCache: getHumanCacheStats(),
    };
  }

  private buildShowroom(): void {
    // Indoor turntable garage preview removed in favor of the live outdoor golden-hour city showcase
    this.showroomGroup.visible = false;
  }

  public unlockAudio(): void {

    this.audio.unlock();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.audio.setMuted(muted);
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
  }

  public setTouchInput(partial: Partial<TouchInput>): void {
    Object.assign(this.touch, partial);
  }

  public setOnFootTouchInput(partial: Partial<OnFootTouchInput>): void {
    if (partial.moveX !== undefined) this.onFootTouch.moveX = Math.max(-1, Math.min(1, partial.moveX));
    if (partial.moveZ !== undefined) this.onFootTouch.moveZ = Math.max(-1, Math.min(1, partial.moveZ));
    if (partial.run !== undefined) this.onFootTouch.run = partial.run;
    if (partial.jump !== undefined) this.onFootTouch.jump = partial.jump;
  }

  private clearAllTouchInputs(): void {
    this.touch.throttle = false;
    this.touch.brake = false;
    this.touch.left = false;
    this.touch.right = false;
    this.touch.drift = false;
    this.touch.nitro = false;
    this.onFootTouch.moveX = 0;
    this.onFootTouch.moveZ = 0;
    this.onFootTouch.run = false;
    this.onFootTouch.jump = false;
    this.dragging = false;
    this.dragPointerId = null;
  }

  public setGarageVehicle(config: VehicleConfig): void {
    this.localVehicleConfig = config;
    this.ensureLocalCar(config);
  }

  /** Live outdoor golden-hour city street showcase replacing the old indoor turntable garage */
  public enterGarageMode(config: VehicleConfig): void {
    const wasWorld = this.mode === 'world';
    this.mode = 'garage';
    this.showroomGroup.visible = false;
    this.audio.updateTelemetry(false, 0, 1, false, false, false);

    this.ensureWorld();
    this.applyWorldEnvironment();
    this.ensureLocalCar(config);
    if (!this.worldInitialized) {
      this.spawnAtWorldStart();
    }
    if (this.localCar) {
      this.localCar.group.visible = true;
      this.localCar.group.position.set(this.px, this.py, this.pz);
      this.localCar.group.rotation.y = this.heading;
    }
    this.localAvatar.group.visible = false;

    if (!wasWorld) {
      // Hero front-3/4 angle showcasing vehicle & sunset city avenue
      this.garageAngle = this.heading + 0.68;
      this.garagePitch = 0.16;
      this.garageDist = 7.4;
    }

    this.headlightL.castShadow = false;
    this.headlightR.castShadow = false;
    this.brakeSpot.castShadow = false;
    this.localBraking = false;
    if (this.motionPass) this.motionPass.uniforms.uIntensity.value = 0;
    this.hasPrevViewProj = false;
    this.callbacks.onLabels([]);
  }

  private hideWorldObjects(): void {
    if (this.builtTrack) this.builtTrack.group.visible = false;
    if (this.colliderDebugObj) this.colliderDebugObj.object.visible = false;
    this.vehicleLightRig.visible = false;
    if (this.localCar) this.localCar.group.visible = false;
    this.localAvatar.group.visible = false;
    if (this.trafficSystem) this.trafficSystem.group.visible = false;
    if (this.lifeSystem) {
      this.lifeSystem.group.visible = false;
      this.lifeSystem.closeDialogue();
    }
    if (this.nearbyNpc) {
      this.nearbyNpc = null;
      this.callbacks.onNearbyNpcChange?.(null);
    }
    if (this.activeNpcDialogue) {
      this.activeNpcDialogue = null;
      this.callbacks.onNpcDialogueChange?.(null);
    }
    if (this.rainSystem) this.rainSystem.object.visible = false;
    if (this.fireflySystem) this.fireflySystem.points.visible = false;
    if (this.collectiblesSystem) this.collectiblesSystem.group.visible = false;
    if (this.vikramNpc) this.vikramNpc.group.visible = false;
    this.placedPropsGroup.visible = false;
    if (this.builderGhost) this.builderGhost.group.visible = false;
    if (this.missionBeacon) this.missionBeacon.group.visible = false;
    for (const pv of this.parkedVehicles) pv.rig.group.visible = false;
    for (const r of this.remotes.values()) {
      r.rig.group.visible = false;
      r.avatar.group.visible = false;
    }
    for (const p of this.smokeParticles) p.mesh.visible = false;
    for (const s of this.sparks) s.mesh.visible = false;
    for (const k of this.skidPool) k.visible = false;
  }

  private ensureWorld(): void {
    const trackId: TrackId = 'grand_loop';
    if (this.activeTrackId === trackId && this.builtTrack) {
      this.builtTrack.group.visible = true;
      if (this.trafficSystem) this.trafficSystem.group.visible = true;
      if (this.lifeSystem) this.lifeSystem.group.visible = true;
      if (this.collectiblesSystem) this.collectiblesSystem.group.visible = true;
      if (this.vikramNpc) this.vikramNpc.group.visible = true;
      this.placedPropsGroup.visible = true;
      for (const pv of this.parkedVehicles) pv.rig.group.visible = pv.active;
      this.syncColliderDebugVisual();
      return;
    }
    if (this.colliderDebugObj) {
      this.scene.remove(this.colliderDebugObj.object);
      this.colliderDebugObj.dispose();
      this.colliderDebugObj = null;
    }
    if (this.builtTrack) {
      this.scene.remove(this.builtTrack.group);
      this.builtTrack.dispose();
    }
    if (this.trafficSystem) {
      this.scene.remove(this.trafficSystem.group);
      this.trafficSystem.dispose();
      this.trafficSystem = null;
    }
    if (this.lifeSystem) {
      this.scene.remove(this.lifeSystem.group);
      this.lifeSystem.dispose();
      this.lifeSystem = null;
    }
    for (const pv of this.parkedVehicles) {
      this.scene.remove(pv.rig.group);
      pv.rig.dispose();
    }
    this.parkedVehicles = [];

    const track = getTrack(trackId);
    const enableReflections = !this.isSoftwareGl && (this.quality === 'high' || this.quality === 'ultra');
    this.builtTrack = buildTrackScene(track, this.maxAniso, this.quality, enableReflections);
    // Turn gantry lights gently green/off for open-world vibe
    this.builtTrack.startLights.forEach((mat) => {
      mat.color.setHex(0x22c55e);
      mat.emissive.setHex(0x22c55e);
      mat.emissiveIntensity = 1.6;
    });
    this.scene.add(this.builtTrack.group);

    this.lifeSystem = new IndianLifeSystem(track, this.quality, this.builtTrack.colliderGrid);
    this.scene.add(this.lifeSystem.group);

    this.trafficSystem = new TrafficSystem(track, this.quality, this.maxAniso);
    this.scene.add(this.trafficSystem.group);

    // Spawn parked drivable vehicles along connected areas
    for (const def of PARKED_VEHICLES) {
      const cfg: VehicleConfig = {
        ...structuredClone(DEFAULT_VEHICLE),
        body: def.body,
        color: def.color,
        accentColor: def.accentColor,
      };
      const closest = findClosestTrackPoint(track, def.x, def.z, 0);
      const y = sampleBankedRoadY(closest.sample, closest.lateral);
      const rig = buildCar(cfg, this.maxAniso);
      rig.group.position.set(def.x, y, def.z);
      rig.group.rotation.y = def.heading;
      this.scene.add(rig.group);
      this.parkedVehicles.push({
        id: def.id,
        config: cfg,
        rig,
        x: def.x,
        y,
        z: def.z,
        heading: def.heading,
        active: true,
      });
    }
    this.syncParkedVehicleObstacles();

    this.activeTrackId = trackId;
    this.scene.add(this.placedPropsGroup);
    if (!this.collectiblesSystem) {
      this.collectiblesSystem = new CollectiblesSystem(getWorldCollectibles(), this.collectedIds);
      this.scene.add(this.collectiblesSystem.group);
    }
    this.collectiblesSystem.group.visible = true;
    this.placedPropsGroup.visible = true;
    if (!this.fireflySystem) {
      this.fireflySystem = new NightFireflySystem(this.quality);
      this.scene.add(this.fireflySystem.points);
    }
    if (!this.vikramNpc) {
      const v = STORY_NPCS.vikram;
      this.vikramNpc = buildStoryNpc(v.shirtColor, 0xf59e0b);
      this.vikramNpc.group.position.set(v.x, v.y, v.z);
      this.vikramNpc.group.rotation.y = v.heading;
      this.scene.add(this.vikramNpc.group);
    }
    this.vikramNpc.group.visible = true;
    this.syncColliderDebugVisual();
    for (const k of this.skidPool) k.visible = false;
    this.initJoltWorld();
  }

  private initJoltWorld(): void {
    if (this.joltWorld || this.joltLoading || !this.builtTrack || this.disposed) return;
    this.joltLoading = true;
    loadJolt()
      .then((Jolt) => {
        if (this.disposed || !this.builtTrack) return;
        const world = new JoltPhysicsWorld(Jolt);
        world.loadWorld(
          this.builtTrack.heightField,
          this.builtTrack.roadDeckGeo,
          this.builtTrack.buildingColliders,
        );
        for (const pv of this.parkedVehicles) {
          if (pv.active) {
            world.addParkedVehicle(pv.id, pv.config.body, pv.x, pv.y, pv.z, pv.heading);
          }
        }
        for (const pp of this.placedProps) {
          world.addBuilderProp(pp.data.id, pp.data.kind, pp.data.x, pp.data.y, pp.data.z, pp.data.yaw);
        }
        world.setQualityBudget(this.quality);
        world.setRainIntensity(this.rainIntensity);
        this.joltWorld = world;
        this.joltLoading = false;
        if (this.worldInitialized) {
          if (this.onFoot) {
            world.ensureCharacter(this.px, this.py, this.pz, this.heading);
          } else if (this.localVehicleConfig && !this.ridingWithId) {
            const { key, tuning } = this.computeJoltTuning(this.localVehicleConfig);
            world.spawnVehicle(this.localVehicleConfig.body, this.px, this.py, this.pz, this.heading, tuning);
            this.joltActiveBody = this.localVehicleConfig.body;
            this.joltTuningKey = key;
          }
        }
      })
      .catch((err) => {
        this.joltLoading = false;
        console.error('JoltPhysics.js initialization failed:', err);
      });
  }

  // ---- In-Game World / Prop Builder API ----
  private computeGhostTransform(): { x: number; y: number; z: number; yaw: number } {
    const dist = this.onFoot ? 4.4 : 8.2;
    const x = this.px + Math.sin(this.heading) * dist;
    const z = this.pz + Math.cos(this.heading) * dist;
    let y = this.py;
    if (this.builtTrack) {
      const track = getTrack('grand_loop');
      const closest = findClosestTrackPoint(track, x, z, this.lastSampleIndex);
      if (Math.abs(closest.lateral) <= track.barrierOffset + 1.5) {
        y = sampleBankedRoadY(closest.sample, closest.lateral);
      } else {
        y = this.builtTrack.heightField.sampleHeight(x, z);
      }
    }
    return { x, y, z, yaw: this.heading + this.builderYawOffset };
  }

  private ensureBuilderGhost(): void {
    if (this.builderGhost) {
      this.scene.remove(this.builderGhost.group);
      this.builderGhost.dispose();
      this.builderGhost = null;
    }
    if (!this.builderActive) return;
    this.builderGhost = buildBuilderPropMesh(this.builderKind, true);
    this.scene.add(this.builderGhost.group);
    const t = this.computeGhostTransform();
    this.builderGhost.group.position.set(t.x, t.y, t.z);
    this.builderGhost.group.rotation.y = t.yaw;
  }

  public setBuilderActive(active: boolean): void {
    this.builderActive = active;
    if (active) {
      this.ensureBuilderGhost();
    } else if (this.builderGhost) {
      this.builderGhost.group.visible = false;
    }
  }

  public setBuilderKind(kind: BuilderPropKind): void {
    this.builderKind = kind;
    if (this.builderActive) {
      this.ensureBuilderGhost();
    }
  }

  public rotateBuilderProp(deltaRad: number): void {
    this.builderYawOffset += deltaRad;
  }

  public placeBuilderProp(): PlacedWorldProp | null {
    if (this.mode !== 'world') return null;
    const t = this.computeGhostTransform();
    const data: PlacedWorldProp = {
      id: `prop_${Date.now()}_${Math.floor(Math.random() * 999)}`,
      kind: this.builderKind,
      x: Number(t.x.toFixed(2)),
      y: Number(t.y.toFixed(2)),
      z: Number(t.z.toFixed(2)),
      yaw: Number(t.yaw.toFixed(3)),
    };
    const mesh = buildBuilderPropMesh(data.kind, false);
    mesh.group.position.set(data.x, data.y, data.z);
    mesh.group.rotation.y = data.yaw;
    this.placedPropsGroup.add(mesh.group);
    this.placedProps.push({ data, mesh });
    this.joltWorld?.addBuilderProp(data.id, data.kind, data.x, data.y, data.z, data.yaw);
    this.audio.playPlaceProp(false);
    this.callbacks.onPlacedPropsChange?.(this.placedProps.map((p) => p.data));
    return data;
  }

  public undoBuilderProp(): void {
    const last = this.placedProps.pop();
    if (!last) return;
    this.placedPropsGroup.remove(last.mesh.group);
    last.mesh.dispose();
    this.joltWorld?.removeBuilderProp(last.data.id);
    this.audio.playPlaceProp(true);
    this.callbacks.onPlacedPropsChange?.(this.placedProps.map((p) => p.data));
  }

  public clearBuilderProps(): void {
    for (const pp of this.placedProps) {
      this.placedPropsGroup.remove(pp.mesh.group);
      pp.mesh.dispose();
    }
    this.placedProps = [];
    this.joltWorld?.clearBuilderProps();
    this.audio.playPlaceProp(true);
    this.callbacks.onPlacedPropsChange?.([]);
  }

  public loadPlacedProps(props: PlacedWorldProp[]): void {
    for (const pp of this.placedProps) {
      this.placedPropsGroup.remove(pp.mesh.group);
      pp.mesh.dispose();
    }
    this.placedProps = [];
    this.joltWorld?.clearBuilderProps();
    for (const data of props) {
      const mesh = buildBuilderPropMesh(data.kind, false);
      mesh.group.position.set(data.x, data.y, data.z);
      mesh.group.rotation.y = data.yaw;
      this.placedPropsGroup.add(mesh.group);
      this.placedProps.push({ data, mesh });
      this.joltWorld?.addBuilderProp(data.id, data.kind, data.x, data.y, data.z, data.yaw);
    }
  }

  public syncCollectedCoins(ids: Iterable<string>): void {
    this.collectedIds.clear();
    for (const id of ids) this.collectedIds.add(id);
    this.collectiblesSystem?.syncCollected(this.collectedIds);
  }

  public setDebugColliders(enabled: boolean): void {
    this.debugColliders = enabled;
    this.syncColliderDebugVisual();
  }

  private syncColliderDebugVisual(): void {
    if (!this.debugColliders || this.mode !== 'world' || !this.builtTrack) {
      if (this.colliderDebugObj) this.colliderDebugObj.object.visible = false;
      return;
    }
    if (!this.colliderDebugObj) {
      this.colliderDebugObj = buildColliderDebugLines(this.builtTrack.colliderGrid.colliders);
      this.scene.add(this.colliderDebugObj.object);
    }
    this.colliderDebugObj.object.visible = true;
  }

  private applyWorldEnvironment(): void {
    const track = getTrack('grand_loop');
    this.scene.environment = this.raceEnvTex;
    this.scene.environmentIntensity = 0.88;
    this.renderer.toneMappingExposure = 1.06;
    this.scene.background = this.raceSkyTex;
    const fogDens = this.quality === 'low' ? 0.0019 : this.quality === 'medium' ? 0.0010 : 0.00072;
    if (!(this.scene.fog instanceof THREE.FogExp2)) {
      this.scene.fog = new THREE.FogExp2(track.fogColor, fogDens);
    } else {
      this.scene.fog.density = fogDens;
    }
    this.rimLight.intensity = 0.52;
  }

  private ensureLocalCar(vehicle: VehicleConfig): void {
    this.localVehicleConfig = vehicle;
    this.localAvatar.setColor(vehicle.color);
    const h = hashVehicle(vehicle);
    if (!this.localCar || this.localCarHash !== h) {
      if (this.localCar) {
        this.scene.remove(this.localCar.group);
        this.localCar.dispose();
      }
      this.localCar = buildCar(vehicle, this.maxAniso);
      this.localCarHash = h;
      this.localCar.group.position.set(this.px, this.py, this.pz);
      this.localCar.group.rotation.y = this.heading;
      this.scene.add(this.localCar.group);
    }
    this.localCar.group.visible = this.mode === 'garage' ? true : !this.onFoot && !this.ridingWithId;
    this.localAvatar.group.visible = this.mode === 'world' && this.onFoot && !this.ridingWithId;
  }

  private spawnAtWorldStart(): void {
    const track = getTrack('grand_loop');
    const s = track.samples[0];
    this.px = s.x + s.nx * 2.5;
    this.py = s.y;
    this.pz = s.z + s.nz * 2.5;
    this.heading = Math.atan2(s.tx, s.tz);
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.prevSpeed = 0;
    this.steer = 0;
    this.nitro = 1;
    this.drifting = false;
    this.boosting = false;
    this.offTrack = false;
    this.onFoot = false;
    this.clearAllTouchInputs();
    this.ridingWithId = null;
    this.currentGear = 1;
    this.rpm = 0.14;
    this.lastSampleIndex = 0;
    this.roadSlope = s.slope;
    this.camInitialized = false;
    this.worldInitialized = true;
    if (this.localCar) {
      this.localCar.group.position.set(this.px, this.py, this.pz);
      this.localCar.group.rotation.y = this.heading;
    }
    if (this.joltWorld && this.localVehicleConfig) {
      const { key, tuning } = this.computeJoltTuning(this.localVehicleConfig);
      this.joltWorld.spawnVehicle(this.localVehicleConfig.body, this.px, this.py, this.pz, this.heading, tuning);
      this.joltActiveBody = this.localVehicleConfig.body;
      this.joltTuningKey = key;
    }
  }

  /** Translate Garage upgrades, spoiler aero, and /admin custom model multipliers into JoltPhysics settings */
  private computeJoltTuning(vehicle: VehicleConfig): { key: string; tuning: JoltTuningOverrides } {
    const t = vehicle.tuning;
    const spoiler = SPOILER_OPTIONS.find((s) => s.id === vehicle.spoiler) ?? SPOILER_OPTIONS[0];
    const customMeta = getCustomModelMeta(vehicle.customModelId);
    const adminSpeed = customMeta ? Math.max(0.5, Math.min(2.0, customMeta.speed || 1)) : 1;
    const adminHandling = customMeta ? Math.max(0.5, Math.min(2.0, customMeta.handling || 1)) : 1;

    const tuning: JoltTuningOverrides = {
      torqueMult: (0.84 + (t.engine - 1) * 0.12) * adminSpeed,
      maxRpmMult: 0.96 + (t.engine - 1) * 0.04,
      gripMult: (0.84 + (t.tires - 1) * 0.08 + (t.aero - 1) * 0.04 + spoiler.gripBonus * 0.08) * adminHandling,
      brakeMult: 0.88 + (t.tires - 1) * 0.1 + Math.max(0, spoiler.gripBonus) * 0.06,
      boostMult: (0.8 + (t.nitro - 1) * 0.16) * adminSpeed,
      steerMult: 0.92 + (adminHandling - 1) * 0.35,
    };
    const key = [
      vehicle.body,
      t.engine,
      t.tires,
      t.aero,
      t.nitro,
      vehicle.spoiler,
      adminSpeed.toFixed(2),
      adminHandling.toFixed(2),
    ].join('|');
    return { key, tuning };
  }

  public enterSoloMode(vehicle: VehicleConfig): void {
    this.room = null;
    this.localPlayerId = 'solo';
    this.mode = 'world';
    this.showroomGroup.visible = false;
    this.ensureWorld();
    this.applyWorldEnvironment();
    this.ensureLocalCar(vehicle);

    // Clear remote players
    for (const entry of this.remotes.values()) {
      this.scene.remove(entry.rig.group);
      this.scene.remove(entry.avatar.group);
      entry.rig.dispose();
      entry.avatar.dispose();
      this.velocityScene.remove(entry.velProxy);
      entry.velMat.dispose();
    }
    this.remotes.clear();
    this.ridingWithId = null;

    if (!this.worldInitialized) {
      this.spawnAtWorldStart();
    }
    this.updateMissionBeacon();
    this.callbacks.onLabels([]);
  }

  public setPlayerVehicle(vehicle: VehicleConfig, forceRebuild = false): void {
    if (forceRebuild) {
      this.localCarHash = '';
      this.garageCarHash = '';
    }
    this.ensureLocalCar(vehicle);
    if (this.mode === 'garage') {
      this.setGarageVehicle(vehicle);
    }
    if (this.onFoot) {
      // Hop straight into the newly equipped garage vehicle
      this.onFoot = false;
      this.clearAllTouchInputs();
      this.ridingWithId = null;
      if (this.localCar) this.localCar.group.visible = true;
      this.localAvatar.group.visible = false;
    }
    if (this.joltWorld && !this.ridingWithId && this.mode === 'world' && this.worldInitialized) {
      const { key, tuning } = this.computeJoltTuning(vehicle);
      if (this.joltActiveBody !== vehicle.body || this.joltTuningKey !== key) {
        this.joltWorld.spawnVehicle(vehicle.body, this.px, this.py, this.pz, this.heading, tuning);
        this.joltActiveBody = vehicle.body;
        this.joltTuningKey = key;
      }
    }
  }

  public honkHorn(): void {
    if (this.onFoot || this.hornCooldown > 0) return;
    this.hornCooldown = 0.42;
    const body = this.localVehicleConfig?.body ?? 'auto';
    this.audio.playHorn(body);
    this.trafficSystem?.triggerHorn(this.px, this.pz);
    this.lifeSystem?.triggerHorn(this.px, this.pz);
  }

  public setTimeOfDay(mode: TimeOfDayMode): void {
    this.timeOfDayMode = mode;
  }

  public setWeather(mode: WeatherMode): void {
    this.weatherMode = mode;
  }

  public setActiveMission(mission: MissionDef | null, stage: 'pickup' | 'drop' | null): void {
    this.activeMission = mission;
    this.missionStage = stage;
    this.updateMissionBeacon();
  }

  private updateMissionBeacon(): void {
    if (!this.missionBeacon || !this.activeMission || !this.missionStage) {
      this.missionBeacon?.setTarget(0, 0, 0, 0xf59e0b, false);
      return;
    }
    const tx = this.missionStage === 'pickup' ? this.activeMission.pickupX : this.activeMission.dropX;
    const tz = this.missionStage === 'pickup' ? this.activeMission.pickupZ : this.activeMission.dropZ;
    const track = getTrack('grand_loop');
    const closest = findClosestTrackPoint(track, tx, tz, 0);
    const ty = sampleBankedRoadY(closest.sample, closest.lateral);
    const color = this.missionStage === 'pickup' ? 0xf59e0b : 0x22c55e;
    this.missionBeacon.setTarget(tx, ty, tz, color, true);
  }

  public interactWithNearbyNpc(advance = false): void {
    if (this.mode !== 'world' || !this.lifeSystem) return;
    const targetId = advance && this.activeNpcDialogue ? this.activeNpcDialogue.npcId : this.nearbyNpc?.npcId;
    if (!targetId) return;
    const info = this.lifeSystem.interactWithNpc(targetId, advance);
    this.activeNpcDialogue = info;
    this.callbacks.onNpcDialogueChange?.(info);
  }

  public closeNpcDialogue(): void {
    if (!this.lifeSystem && !this.activeNpcDialogue) return;
    this.lifeSystem?.closeDialogue();
    this.activeNpcDialogue = null;
    this.callbacks.onNpcDialogueChange?.(null);
  }

  public triggerInteract(): void {
    if (this.mode !== 'world') return;
    // 0. If standing near story NPC Vikram Shetty, talk & launch the Spice Run delivery mission
    if (this.nearbyPrompt?.kind === 'talk' && this.nearbyTargetId === STORY_NPCS.vikram.id) {
      this.callbacks.onStartStoryMission?.(STORY_NPCS.vikram.id);
      return;
    }
    // 1. If riding as passenger, exit beside the driver
    if (this.ridingWithId) {
      const driver = this.remotes.get(this.ridingWithId);
      if (driver) {
        this.px = driver.currX + Math.cos(driver.currHeading) * 2.6;
        this.pz = driver.currZ - Math.sin(driver.currHeading) * 2.6;
        this.py = driver.currY;
        this.heading = driver.currHeading;
      }
      this.ridingWithId = null;
      this.onFoot = true;
      this.clearAllTouchInputs();
      this.vx = 0;
      this.vz = 0;
      this.speed = 0;
      this.characterCtrl.reset(this.heading, true);
      if (this.localCar) this.localCar.group.visible = false;
      this.localAvatar.group.visible = true;
      this.localAvatar.triggerVehicleTransition('exit', 0.68);
      this.joltWorld?.ensureCharacter(this.px, this.py, this.pz, this.heading);
      return;
    }

    // 2. If driving, park the current vehicle right here and step out on foot
    if (!this.onFoot && this.localVehicleConfig) {
      this.parkOrUpdateDroppedVehicle(this.localVehicleConfig, this.px, this.py, this.pz, this.heading);
      const rx = Math.cos(this.heading);
      const rz = -Math.sin(this.heading);
      this.px -= rx * 2.4;
      this.pz -= rz * 2.4;
      this.vx = 0;
      this.vz = 0;
      this.speed = 0;
      this.drifting = false;
      this.boosting = false;
      this.onFoot = true;
      this.clearAllTouchInputs();
      this.characterCtrl.reset(this.heading, true);
      if (this.localCar) this.localCar.group.visible = false;
      this.localAvatar.group.visible = true;
      this.localAvatar.triggerVehicleTransition('exit', 0.68);
      if (this.joltWorld) {
        this.joltWorld.destroyActiveVehicle();
        this.joltActiveBody = null;
        this.joltWorld.ensureCharacter(this.px, this.py, this.pz, this.heading);
      }
      return;
    }

    // 3. On foot: check nearby friend driver to ride as passenger first
    if (this.nearbyPrompt?.kind === 'ride' && this.nearbyTargetId) {
      const driver = this.remotes.get(this.nearbyTargetId);
      if (driver && !driver.onFoot && !driver.ridingWithId) {
        this.ridingWithId = this.nearbyTargetId;
        this.onFoot = false;
        this.clearAllTouchInputs();
        this.vx = 0;
        this.vz = 0;
        this.speed = 0;
        if (this.localCar) this.localCar.group.visible = false;
        this.localAvatar.triggerVehicleTransition('enter', 0.36);
        this.localAvatar.group.visible = false;
        this.joltWorld?.destroyActiveVehicle();
        this.joltActiveBody = null;
        return;
      }
    }

    // 4. On foot: enter nearby parked vehicle
    if (this.nearbyPrompt?.kind === 'enter' && this.nearbyTargetId) {
      const pv = this.parkedVehicles.find((p) => p.id === this.nearbyTargetId && p.active);
      if (pv) {
        pv.active = false;
        pv.rig.group.visible = false;
        this.px = pv.x;
        this.py = pv.y;
        this.pz = pv.z;
        this.heading = pv.heading;
        this.vx = 0;
        this.vz = 0;
        this.speed = 0;
        this.localAvatar.triggerVehicleTransition('enter', 0.36);
        this.onFoot = false;
        this.clearAllTouchInputs();
        this.ridingWithId = null;
        this.joltWorld?.removeParkedVehicle(pv.id);
        this.syncParkedVehicleObstacles();
        this.ensureLocalCar(pv.config);
        if (this.joltWorld) {
          const { key, tuning } = this.computeJoltTuning(pv.config);
          this.joltWorld.spawnVehicle(pv.config.body, pv.x, pv.y, pv.z, pv.heading, tuning);
          this.joltActiveBody = pv.config.body;
          this.joltTuningKey = key;
        }
        this.callbacks.onVehicleSwapped?.(pv.config);
      }
    }
  }

  private syncParkedVehicleObstacles(): void {
    if (!this.lifeSystem) return;
    const footprints: { x: number; z: number; radius: number }[] = [];
    for (let i = 0; i < this.parkedVehicles.length; i++) {
      const pv = this.parkedVehicles[i];
      if (!pv.active) continue;
      footprints.push({ x: pv.x, z: pv.z, radius: 2.65 });
    }
    this.lifeSystem.setParkedVehicleObstacles(footprints);
  }

  private parkOrUpdateDroppedVehicle(cfg: VehicleConfig, x: number, y: number, z: number, heading: number): void {
    let slot = this.parkedVehicles.find((p) => p.id === 'pv_player_last');
    if (slot) {
      const sameHash = hashVehicle(slot.config) === hashVehicle(cfg);
      if (!sameHash) {
        this.scene.remove(slot.rig.group);
        slot.rig.dispose();
        slot.rig = buildCar(cfg, this.maxAniso);
        this.scene.add(slot.rig.group);
      }
      slot.config = structuredClone(cfg);
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.heading = heading;
      slot.active = true;
      slot.rig.group.position.set(x, y, z);
      slot.rig.group.rotation.y = heading;
      slot.rig.group.visible = true;
      this.joltWorld?.addParkedVehicle(slot.id, slot.config.body, x, y, z, heading);
      this.syncParkedVehicleObstacles();
      return;
    }
    const rig = buildCar(cfg, this.maxAniso);
    rig.group.position.set(x, y, z);
    rig.group.rotation.y = heading;
    this.scene.add(rig.group);
    this.parkedVehicles.push({
      id: 'pv_player_last',
      config: structuredClone(cfg),
      rig,
      x,
      y,
      z,
      heading,
      active: true,
    });
    this.joltWorld?.addParkedVehicle('pv_player_last', cfg.body, x, y, z, heading);
    this.syncParkedVehicleObstacles();
  }

  public syncRoom(playerId: string, room: RoomSnapshot): void {
    this.localPlayerId = playerId;
    this.room = room;
    this.mode = 'world';
    this.showroomGroup.visible = false;

    this.ensureWorld();
    this.applyWorldEnvironment();

    const seenIds = new Set<string>();
    for (const p of room.players) {
      if (p.id === playerId) {
        this.ensureLocalCar(p.vehicle);
        if (!this.worldInitialized) {
          this.px = p.x;
          this.py = p.y;
          this.pz = p.z;
          this.heading = p.heading;
          this.worldInitialized = true;
          this.camInitialized = false;
        }
      } else {
        seenIds.add(p.id);
        const h = hashVehicle(p.vehicle);
        let entry = this.remotes.get(p.id);
        if (!entry) {
          const rig = buildCar(p.vehicle, this.maxAniso);
          this.scene.add(rig.group);
          const avatar = buildPlayerAvatar(p.vehicle.color);
          this.scene.add(avatar.group);
          const velMat = createVelocityMaterial();
          const velProxy = new THREE.Mesh(this.velProxyGeo, velMat);
          const [vxS, vyS, vzS] = getVelProxyScale(p.vehicle.body);
          velProxy.scale.set(vxS, vyS, vzS);
          this.velocityScene.add(velProxy);
          entry = {
            rig,
            avatar,
            configHash: h,
            currX: p.x,
            currY: p.y ?? 0,
            currZ: p.z,
            currHeading: p.heading,
            targetX: p.x,
            targetY: p.y ?? 0,
            targetZ: p.z,
            targetHeading: p.heading,
            targetSpeed: p.speed,
            targetSteer: p.steer,
            drifting: p.drifting,
            boosting: p.boosting,
            onFoot: p.onFoot,
            ridingWithId: p.ridingWithId,
            connected: p.connected,
            name: p.name,
            prevMatrixWorld: new THREE.Matrix4(),
            velProxy,
            velMat,
          };
          rig.group.position.set(p.x, p.y ?? 0, p.z);
          rig.group.rotation.y = p.heading;
          rig.group.updateMatrixWorld();
          entry.prevMatrixWorld.copy(rig.group.matrixWorld);
          this.remotes.set(p.id, entry);
        } else {
          if (entry.configHash !== h) {
            this.scene.remove(entry.rig.group);
            entry.rig.dispose();
            entry.rig = buildCar(p.vehicle, this.maxAniso);
            entry.configHash = h;
            this.scene.add(entry.rig.group);
            entry.avatar.setColor(p.vehicle.color);
            const [vxS, vyS, vzS] = getVelProxyScale(p.vehicle.body);
            entry.velProxy.scale.set(vxS, vyS, vzS);
          }
          entry.targetX = p.x;
          entry.targetY = p.y ?? 0;
          entry.targetZ = p.z;
          entry.targetHeading = p.heading;
          entry.targetSpeed = p.speed;
          entry.targetSteer = p.steer;
          entry.drifting = p.drifting;
          entry.boosting = p.boosting;
          entry.onFoot = p.onFoot;
          entry.ridingWithId = p.ridingWithId;
          entry.connected = p.connected;
          entry.name = p.name;
        }
        const hideBecauseRiding = Boolean(p.ridingWithId);
        entry.rig.group.visible = p.connected && !p.onFoot && !hideBecauseRiding;
        entry.avatar.group.visible = p.connected && p.onFoot && !hideBecauseRiding;
      }
    }

    for (const [id, entry] of this.remotes.entries()) {
      if (!seenIds.has(id)) {
        if (this.ridingWithId === id) {
          this.ridingWithId = null;
          this.onFoot = true;
          this.localAvatar.group.visible = true;
        }
        this.scene.remove(entry.rig.group);
        this.scene.remove(entry.avatar.group);
        entry.rig.dispose();
        entry.avatar.dispose();
        this.velocityScene.remove(entry.velProxy);
        entry.velMat.dispose();
        this.remotes.delete(id);
      }
    }
    this.updateMissionBeacon();
  }

  public resetLocalToTrack(): void {
    if (!this.activeTrackId) return;
    const track = getTrack(this.activeTrackId);
    const closest = findClosestTrackPoint(track, this.px, this.pz, this.lastSampleIndex);
    this.px = closest.sample.x;
    this.py = closest.sample.y;
    this.pz = closest.sample.z;
    this.heading = Math.atan2(closest.sample.tx, closest.sample.tz);
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.ridingWithId = null;
    this.hasPrevViewProj = false;
    if (this.joltWorld) {
      if (this.onFoot) {
        this.joltWorld.ensureCharacter(this.px, this.py, this.pz, this.heading);
      } else if (this.localVehicleConfig) {
        const { key, tuning } = this.computeJoltTuning(this.localVehicleConfig);
        if (this.joltActiveBody !== this.localVehicleConfig.body || this.joltTuningKey !== key) {
          this.joltWorld.spawnVehicle(this.localVehicleConfig.body, this.px, this.py, this.pz, this.heading, tuning);
          this.joltActiveBody = this.localVehicleConfig.body;
          this.joltTuningKey = key;
        } else {
          this.joltWorld.teleportVehicle(this.px, this.py, this.pz, this.heading);
        }
      }
    }
  }

  public playMissionComplete(): void {
    this.audio.playMissionComplete();
  }

  private spawnSmoke(x: number, y: number, z: number): void {
    const p = this.smokeParticles.find((sp) => !sp.mesh.visible);
    if (!p) return;
    p.mesh.visible = true;
    p.mesh.position.set(x + (Math.random() - 0.5) * 0.4, y + 0.25, z + (Math.random() - 0.5) * 0.4);
    p.mesh.scale.setScalar(0.65 + Math.random() * 0.55);
    p.mat.opacity = 0.48;
    p.vx = (Math.random() - 0.5) * 1.8;
    p.vy = 1.8 + Math.random() * 1.2;
    p.vz = (Math.random() - 0.5) * 1.8;
    p.life = 0;
    p.maxLife = 0.55 + Math.random() * 0.35;
  }

  private spawnSparks(x: number, y: number, z: number, count = 6): void {
    for (let i = 0; i < count; i++) {
      const s = this.sparks.find((sp) => !sp.mesh.visible);
      if (!s) break;
      s.mesh.visible = true;
      s.mesh.position.set(x, y + 0.55, z);
      s.vx = (Math.random() - 0.5) * 18;
      s.vy = 3.5 + Math.random() * 8;
      s.vz = (Math.random() - 0.5) * 18;
      s.mesh.lookAt(x + s.vx, y + 0.55 + s.vy, z + s.vz);
      s.life = 0;
      s.maxLife = 0.22 + Math.random() * 0.22;
    }
  }

  private placeSkidMark(x: number, y: number, z: number, heading: number, slope: number): void {
    const m = this.skidPool[this.skidCursor];
    this.skidCursor = (this.skidCursor + 1) % this.skidPool.length;
    m.visible = true;
    m.position.set(x, y + 0.06, z);
    m.rotation.order = 'YXZ';
    m.rotation.y = heading;
    m.rotation.x = -Math.atan(slope);
  }

  private spawnUnderSparks(x: number, y: number, z: number, fx: number, fz: number, speed: number, count = 4): void {
    const back = -Math.max(8, Math.abs(speed) * 0.45);
    for (let i = 0; i < count; i++) {
      const s = this.sparks.find((sp) => !sp.mesh.visible);
      if (!s) break;
      s.mesh.visible = true;
      s.mesh.position.set(x + (Math.random() - 0.5) * 1.15, y + 0.14, z + (Math.random() - 0.5) * 1.4);
      s.vx = fx * back + (Math.random() - 0.5) * 8;
      s.vy = 2.0 + Math.random() * 4.5;
      s.vz = fz * back + (Math.random() - 0.5) * 8;
      s.mesh.lookAt(s.mesh.position.x + s.vx, s.mesh.position.y + s.vy, s.mesh.position.z + s.vz);
      s.life = 0;
      s.maxLife = 0.18 + Math.random() * 0.2;
    }
  }

  private stepParticles(dt: number): void {
    const camQuat = this.camera.quaternion;
    for (const p of this.smokeParticles) {
      if (!p.mesh.visible) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.quaternion.copy(camQuat);
      const t = p.life / p.maxLife;
      p.mesh.scale.setScalar(0.85 + t * 2.4);
      p.mat.opacity = 0.56 * (1 - t);
    }

    for (const s of this.sparks) {
      if (!s.mesh.visible) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.mesh.visible = false;
        continue;
      }
      s.vy -= 28 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.lookAt(s.mesh.position.x + s.vx, s.mesh.position.y + s.vy, s.mesh.position.z + s.vz);
    }
  }

  private applySlideResponse(nx: number, nz: number, hitSpeedThreshold: number, sparkScale: number): void {
    const vn = this.vx * nx + this.vz * nz;
    if (vn < 0) {
      // Remove inward component with slight separation so the vehicle slides cleanly and never sticks
      this.vx -= nx * vn * 1.06;
      this.vz -= nz * vn * 1.06;
      const damp = Math.abs(vn) > 10 ? 0.90 : 0.96;
      this.vx *= damp;
      this.vz *= damp;
      const now = performance.now();
      if (Math.abs(vn) > hitSpeedThreshold) {
        this.camShake = Math.max(this.camShake, Math.min(0.28, Math.abs(vn) * 0.012));
        this.spawnSparks(this.px - nx * sparkScale, this.py + 0.45, this.pz - nz * sparkScale, 4);
        if (now - this.lastBumpAudioTime > 160) {
          this.audio.playBump();
          this.lastBumpAudioTime = now;
        }
      }
    }
  }

  private resolveBuildingCollision(radius: number, entityHeight: number, slide: boolean): void {
    if (!this.builtTrack) return;
    const grid = this.builtTrack.colliderGrid;
    const res = this.colRes;
    // Up to 3 relaxation passes so vehicles slide cleanly out of tight corners without getting stuck
    for (let pass = 0; pass < 3; pass++) {
      grid.resolveCircle(this.px, this.pz, this.py, entityHeight, radius, res);
      if (!res.hit) break;
      this.px = res.x;
      this.pz = res.z;
      if (slide) {
        this.applySlideResponse(res.nx, res.nz, 4.5, radius);
      }
    }
  }

  private resolveParkedAndCowCollisions(radius: number, slide: boolean): void {
    // Parked drivable vehicles along roadside bays & landmarks
    for (let i = 0; i < this.parkedVehicles.length; i++) {
      const pv = this.parkedVehicles[i];
      if (!pv.active) continue;
      const b = pv.config.body;
      const pvHalfW =
        b === 'truck' || b === 'bus'
          ? 1.35
          : b === 'tractor'
            ? 1.1
            : b === 'auto'
              ? 0.83
              : b === 'motorcycle' || b === 'scooter'
                ? 0.48
                : 1.02;
      const pvHalfL =
        b === 'bus'
          ? 4.3
          : b === 'truck'
            ? 3.7
            : b === 'tractor'
              ? 1.9
              : b === 'auto'
                ? 1.59
                : b === 'motorcycle' || b === 'scooter'
                  ? 1.15
                  : 2.35;
      const pvHeight =
        b === 'truck' || b === 'bus'
          ? 3.2
          : b === 'tractor'
            ? 2.3
            : b === 'auto'
              ? 2.06
              : 1.75;
      if (Math.abs(this.py - pv.y) > pvHeight + 0.6) continue;

      // Exact oriented bounding box check matching parked vehicle heading and footprint
      const sinH = Math.sin(pv.heading);
      const cosH = Math.cos(pv.heading);
      const dx = this.px - pv.x;
      const dz = this.pz - pv.z;
      const localRight = dx * cosH - dz * sinH;
      const localFwd = dx * sinH + dz * cosH;
      const clampedR = Math.max(-pvHalfW, Math.min(pvHalfW, localRight));
      const clampedF = Math.max(-pvHalfL, Math.min(pvHalfL, localFwd));
      const offR = localRight - clampedR;
      const offF = localFwd - clampedF;
      const distSq = offR * offR + offF * offF;
      if (distSq < radius * radius) {
        let nR = 0;
        let nF = 0;
        let pen = 0;
        if (distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          nR = offR / dist;
          nF = offF / dist;
          pen = radius - dist;
        } else {
          // Center inside box: eject along shallowest axis
          const penR = pvHalfW - Math.abs(localRight);
          const penF = pvHalfL - Math.abs(localFwd);
          if (penR < penF) {
            nR = localRight >= 0 ? 1 : -1;
            pen = penR + radius;
          } else {
            nF = localFwd >= 0 ? 1 : -1;
            pen = penF + radius;
          }
        }
        const nx = nR * cosH + nF * sinH;
        const nz = -nR * sinH + nF * cosH;
        this.px += nx * pen;
        this.pz += nz * pen;
        if (slide) {
          this.applySlideResponse(nx, nz, 4.0, radius);
        }
      }
    }

    // Wandering cows (soft push + nudge cow gently toward shoulder)
    if (this.lifeSystem) {
      const cowCol = this.lifeSystem.resolveCowCollision(this.px, this.pz, radius);
      if (cowCol.hit) {
        this.px += cowCol.pushX;
        this.pz += cowCol.pushZ;
        if (slide) {
          const vn = this.vx * cowCol.nx + this.vz * cowCol.nz;
          if (vn < 0) {
            this.vx -= cowCol.nx * vn * 1.05;
            this.vz -= cowCol.nz * vn * 1.05;
            this.vx *= 0.88;
            this.vz *= 0.88;
            const now = performance.now();
            if (Math.abs(vn) > 3.5 && now - this.lastBumpAudioTime > 220) {
              this.audio.playBump();
              this.lastBumpAudioTime = now;
            }
          }
        }
      }
      // Spawned pedestrians (solid push on foot, gentle nudge + sidestep panic when driving)
      const npcCol = this.lifeSystem.resolveNpcCollision(this.px, this.pz, radius, !this.onFoot);
      if (npcCol.hit) {
        this.px += npcCol.pushX;
        this.pz += npcCol.pushZ;
        if (slide && !this.onFoot) {
          const vn = this.vx * npcCol.nx + this.vz * npcCol.nz;
          if (vn < 0) {
            this.vx -= npcCol.nx * vn * 0.65;
            this.vz -= npcCol.nz * vn * 0.65;
          }
        }
      }
    }
  }

  private updateNearbyPrompt(): void {
    if (this.ridingWithId) {
      const driver = this.remotes.get(this.ridingWithId);
      this.nearbyTargetId = this.ridingWithId;
      this.nearbyPrompt = {
        kind: 'exit',
        label: driver ? `Leave ${driver.name}'s ride` : 'Exit passenger seat',
      };
      return;
    }
    // Show story NPC prompt whenever player approaches Vikram Shetty before starting his delivery
    if (this.activeMission?.id !== STORY_MISSION_1.id) {
      const v = STORY_NPCS.vikram;
      if (Math.hypot(this.px - v.x, this.pz - v.z) < 6.8) {
        this.nearbyTargetId = v.id;
        this.nearbyPrompt = { kind: 'talk', label: `Talk to ${v.name}` };
        return;
      }
    }
    if (!this.onFoot) {
      this.nearbyTargetId = null;
      this.nearbyPrompt = { kind: 'exit', label: 'Step out' };
      return;
    }
    // Check nearby driving remote friend first so passenger riding is effortless
    let bestFriendId: string | null = null;
    let bestFriendDist = 5.4;
    for (const [id, r] of this.remotes.entries()) {
      if (!r.connected || r.onFoot || r.ridingWithId) continue;
      const d = Math.hypot(this.px - r.currX, this.pz - r.currZ);
      if (d < bestFriendDist) {
        bestFriendDist = d;
        bestFriendId = id;
      }
    }
    if (bestFriendId) {
      const f = this.remotes.get(bestFriendId)!;
      this.nearbyTargetId = bestFriendId;
      this.nearbyPrompt = { kind: 'ride', label: `Ride with ${f.name}` };
      return;
    }

    // Check nearby parked vehicle
    let bestPv: ParkedVehicleEntry | null = null;
    let bestPvDist = 5.2;
    for (const pv of this.parkedVehicles) {
      if (!pv.active) continue;
      const d = Math.hypot(this.px - pv.x, this.pz - pv.z);
      if (d < bestPvDist) {
        bestPvDist = d;
        bestPv = pv;
      }
    }
    if (bestPv) {
      const meta = BODY_OPTIONS.find((b) => b.id === bestPv!.config.body);
      this.nearbyTargetId = bestPv.id;
      this.nearbyPrompt = { kind: 'enter', label: `Drive ${meta?.label ?? bestPv.config.body}` };
      return;
    }

    this.nearbyTargetId = null;
    this.nearbyPrompt = null;
  }

  private checkMissionProximity(dt: number): number | null {
    if (this.missionEventCooldown > 0) this.missionEventCooldown = Math.max(0, this.missionEventCooldown - dt);
    if (!this.activeMission || !this.missionStage) return null;
    const tx = this.missionStage === 'pickup' ? this.activeMission.pickupX : this.activeMission.dropX;
    const tz = this.missionStage === 'pickup' ? this.activeMission.pickupZ : this.activeMission.dropZ;
    const dist = Math.hypot(this.px - tx, this.pz - tz);
    if (dist < 10.5 && this.missionEventCooldown <= 0) {
      this.missionEventCooldown = 1.0;
      if (this.missionStage === 'pickup') {
        this.callbacks.onMissionEvent?.('picked_up');
      } else {
        this.audio.playMissionComplete();
        this.callbacks.onMissionEvent?.('completed');
      }
    }
    return Math.round(dist);
  }

  private emitSyncAndHud(dt: number, speedKmh: number, missionDistM: number | null): void {
    // Emit network state at ~15 Hz (66ms) when inside a room
    this.stateSendAccum += dt;
    if (this.room && this.stateSendAccum >= 0.066) {
      this.stateSendAccum = 0;
      this.callbacks.onSendState({
        x: this.px,
        y: this.py,
        z: this.pz,
        heading: this.heading,
        speed: this.speed,
        steer: this.steer,
        drifting: this.drifting,
        boosting: this.boosting,
        offTrack: this.offTrack,
        onFoot: this.onFoot,
        ridingWithId: this.ridingWithId,
      });
    }

    // Emit HUD telemetry at ~20 Hz
    this.hudSendAccum += dt;
    if (this.hudSendAccum >= 0.05) {
      this.hudSendAccum = 0;
      const area = getAreaForPosition(this.px, this.pz);
      const driver = this.ridingWithId ? this.remotes.get(this.ridingWithId) : null;
      this.callbacks.onTelemetry({
        speedKmh: Math.round(speedKmh),
        gear: this.currentGear,
        rpm: this.rpm,
        nitro: this.nitro,
        drifting: this.drifting,
        boosting: this.boosting,
        offTrack: this.offTrack,
        onFoot: this.onFoot,
        ridingWithName: driver?.name ?? null,
        x: this.px,
        y: this.py,
        z: this.pz,
        heading: this.heading,
        zone: this.currentZone,
        areaId: area.id,
        areaLabel: area.label,
        raining: this.rainIntensity > 0.25,
        nearbyPrompt: this.nearbyPrompt,
        missionDistM,
        dayPhaseId: this.dayPhase.id,
        dayPhaseLabel: this.dayPhase.label,
        dayPhaseShort: this.dayPhase.short,
      });
    }
  }

  private stepLocalPhysics(dt: number, nowSec: number): void {
    const track = getTrack('grand_loop');

    // Mode A: Riding as passenger inside a friend's vehicle
    if (this.ridingWithId) {
      const driver = this.remotes.get(this.ridingWithId);
      if (!driver || !driver.connected || driver.onFoot || driver.ridingWithId) {
        this.ridingWithId = null;
        this.onFoot = true;
        this.localAvatar.group.visible = true;
      } else {
        this.px = driver.currX;
        this.py = driver.currY;
        this.pz = driver.currZ;
        this.heading = driver.currHeading;
        this.speed = driver.targetSpeed;
        this.steer = driver.targetSteer;
        this.drifting = driver.drifting;
        this.boosting = driver.boosting;
        const closest = findClosestTrackPoint(track, this.px, this.pz, this.lastSampleIndex);
        this.lastSampleIndex = closest.index;
        this.currentZone = closest.sample.zone;
        this.roadSlope = closest.sample.slope;
        this.audio.updateTelemetry(false, 0.2, 1, false, false, this.currentZone === 'tunnel');
        this.updateNearbyPrompt();
        const missionDistM = this.checkMissionProximity(dt);
        this.emitSyncAndHud(dt, Math.abs(this.speed) * 3.45, missionDistM);
        return;
      }
    }

    const fwdKey = this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touch.throttle;
    const backKey = this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touch.brake;
    const leftKey = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touch.left;
    const rightKey = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touch.right;
    const driftKey = this.keys.has('Space') || this.touch.drift;
    const nitroKey = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touch.nitro;

    // Mode B: Third-person on-foot character (strictly separated from vehicle controls)
    if (this.onFoot) {
      if (this.localCar) this.localCar.group.visible = false;
      this.localAvatar.group.visible = true;

      const keyMoveZ =
        (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
      const keyMoveX =
        (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
      const footInput: OnFootInput = {
        moveX: Math.abs(this.onFootTouch.moveX) > 0.05 ? this.onFootTouch.moveX : keyMoveX,
        moveZ: Math.abs(this.onFootTouch.moveZ) > 0.05 ? this.onFootTouch.moveZ : keyMoveZ,
        run: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.onFootTouch.run,
        jump: this.keys.has('Space') || this.onFootTouch.jump,
      };

      const stepRes = this.characterCtrl.stepMovement(footInput, dt);
      this.heading = stepRes.heading;
      this.vx = stepRes.vx;
      this.vz = stepRes.vz;
      this.speed = stepRes.speed;
      this.drifting = false;
      this.boosting = false;

      if (this.joltWorld) {
        if (!this.joltWorld.hasCharacter()) {
          this.joltWorld.ensureCharacter(this.px, this.py, this.pz, this.heading);
        }
        const alpha = this.joltWorld.step(dt, true, this.vx, this.vz, stepRes.triggerJump || footInput.jump);
        const cs = this.joltWorld.characterState;
        this.charGrounded = cs.grounded;
        this.characterCtrl.syncExternalGrounded(cs.grounded);
        this._interpPos.lerpVectors(cs.prevPos, cs.currPos, alpha);
        this.px = this._interpPos.x;
        this.py = this._interpPos.y;
        this.pz = this._interpPos.z;
        const walkClosest = findClosestTrackPoint(track, this.px, this.pz, this.lastSampleIndex);
        this.lastSampleIndex = walkClosest.index;
        const inCityExpWalk = isInsideCityExpansionBounds(this.px, this.pz);
        this.currentZone = inCityExpWalk ? 'city' : walkClosest.sample.zone;
        this.roadSlope = inCityExpWalk && Math.abs(walkClosest.lateral) > track.barrierOffset ? 0 : walkClosest.sample.slope;
      } else {
        // Full smooth fallback with swept collisions, coyote time, jump buffer, and gravity
        const walkDist = Math.abs(this.speed * dt);
        const walkSteps = Math.max(1, Math.min(4, Math.ceil(walkDist / 0.45)));
        const walkSubDt = dt / walkSteps;
        const maxWalkLat = track.barrierOffset + 6.5;
        let walkClosest = findClosestTrackPoint(track, this.px, this.pz, this.lastSampleIndex);
        for (let st = 0; st < walkSteps; st++) {
          this.px += this.vx * walkSubDt;
          this.pz += this.vz * walkSubDt;
          walkClosest = findClosestTrackPoint(track, this.px, this.pz, this.lastSampleIndex);
          this.lastSampleIndex = walkClosest.index;
          if (!isInsideCityExpansionBounds(this.px, this.pz) && Math.abs(walkClosest.lateral) > maxWalkLat) {
            const sign = walkClosest.lateral > 0 ? 1 : -1;
            this.px = walkClosest.sample.x + walkClosest.sample.nx * (sign * maxWalkLat);
            this.pz = walkClosest.sample.z + walkClosest.sample.nz * (sign * maxWalkLat);
          }
          this.resolveBuildingCollision(0.55, 1.75, false);
          this.resolveParkedAndCowCollisions(0.55, false);
        }
        const inCityExpWalk = isInsideCityExpansionBounds(this.px, this.pz);
        this.currentZone = inCityExpWalk ? 'city' : walkClosest.sample.zone;
        const postClosest = findClosestTrackPoint(track, this.px, this.pz, this.lastSampleIndex);
        const onExpOutside = inCityExpWalk && Math.abs(postClosest.lateral) > track.barrierOffset;
        const walkTargetY = onExpOutside
          ? isOnExpandedCityRoad(this.px, this.pz)
            ? EXP_ROAD_Y
            : EXP_SIDEWALK_Y
          : sampleBankedRoadY(postClosest.sample, postClosest.lateral);
        this.py = this.characterCtrl.stepVerticalFallback(this.py, walkTargetY, stepRes.triggerJump, dt);
        this.charGrounded = this.characterCtrl.grounded;
        this.roadSlope = onExpOutside ? 0 : postClosest.sample.slope;
      }

      this.localAvatar.group.position.set(this.px, this.py, this.pz);
      this.localAvatar.group.rotation.y = this.heading;
      this.localAvatar.updateWalk(this.speed, nowSec, this.charGrounded);
      this.audio.updateTelemetry(false, 0, 1, false, false, false);

      // Anchor shadow frustum near walking player
      this.keyLight.target.position.set(this.px, this.py, this.pz);
      this.keyLight.position.copy(this.keyLight.target.position).add(_sunOffset);

      this.updateNearbyPrompt();
      const missionDistM = this.checkMissionProximity(dt);
      this.emitSyncAndHud(dt, Math.abs(this.speed) * 3.6, missionDistM);
      return;
    }

    // Mode C: Driving vehicle
    if (!this.localVehicleConfig || !this.localCar) return;
    this.localCar.group.visible = true;
    this.localAvatar.group.visible = false;

    // JoltPhysics.js (WASM) fixed-60Hz vehicle controller path
    if (this.joltWorld) {
      const { key, tuning } = this.computeJoltTuning(this.localVehicleConfig);
      if (this.joltActiveBody !== this.localVehicleConfig.body || this.joltTuningKey !== key) {
        this.joltWorld.spawnVehicle(this.localVehicleConfig.body, this.px, this.py, this.pz, this.heading, tuning);
        this.joltActiveBody = this.localVehicleConfig.body;
        this.joltTuningKey = key;
      }
      const vsPrev = this.joltWorld.vehicleState;
      const prevFwdMs = vsPrev?.forwardSpeedMs ?? 0;
      const joltForward = fwdKey ? 1 : backKey && prevFwdMs <= 1.2 ? -1 : 0;
      const joltBrake = backKey && prevFwdMs > 1.2 ? 1 : 0;
      const joltRight = (rightKey ? 1 : 0) - (leftKey ? 1 : 0);
      const joltHandBrake = driftKey ? 1 : 0;

      const baseStats = computeVehicleStats(this.localVehicleConfig);
      this.boosting = nitroKey && this.nitro > 0.04 && prevFwdMs > 4;
      if (this.boosting) {
        this.nitro = Math.max(0, this.nitro - dt / baseStats.nitroCapacity);
      } else {
        this.nitro = Math.min(1, this.nitro + (baseStats.nitroRecharge + (this.drifting ? 0.14 : 0)) * dt);
      }

      this.joltWorld.setVehicleInput(joltForward, joltRight, joltBrake, joltHandBrake, this.boosting);
      const alpha = this.joltWorld.step(dt, false, 0, 0, false);
      const vs = this.joltWorld.vehicleState;
      if (vs) {
        this._interpPos.lerpVectors(vs.prevPos, vs.currPos, alpha);
        this._interpQuat.slerpQuaternions(vs.prevQuat, vs.currQuat, alpha);

        this.px = this._interpPos.x;
        this.py = this._interpPos.y;
        this.pz = this._interpPos.z;
        this._fwdTmp.set(0, 0, 1).applyQuaternion(this._interpQuat);
        this._rightTmp.set(1, 0, 0).applyQuaternion(this._interpQuat);
        this.heading = Math.atan2(this._fwdTmp.x, this._fwdTmp.z);
        this._interpEuler.setFromQuaternion(this._interpQuat, 'YXZ');
        this.bodyPitch = this._interpEuler.x;
        this.bodyRoll = this._interpEuler.z;
        const speedDrop = this.prevSpeed - vs.forwardSpeedMs;
        this.prevSpeed = vs.forwardSpeedMs;
        this.speed = vs.forwardSpeedMs;
        this.vx = this._fwdTmp.x * this.speed;
        this.vz = this._fwdTmp.z * this.speed;
        this.steer = THREE.MathUtils.damp(this.steer, (leftKey ? 1 : 0) - (rightKey ? 1 : 0), 11, dt);
        this.drifting = joltHandBrake > 0.5 && Math.abs(this.speed) > 9 && Math.abs(this.steer) > 0.15;

        // Detect hard Jolt wall/barrier impacts for crisp sparks, shake & thud sound
        if (speedDrop > 8.5 && Math.abs(this.prevSpeed) >= 0) {
          const nowMs = performance.now();
          this.camShake = Math.max(this.camShake, Math.min(0.26, speedDrop * 0.015));
          this.spawnSparks(this.px + this._fwdTmp.x * 1.4, this.py + 0.55, this.pz + this._fwdTmp.z * 1.4, 6);
          if (nowMs - this.lastBumpAudioTime > 170) {
            this.audio.playBump();
            this.lastBumpAudioTime = nowMs;
          }
        }

        const jBody = this.localVehicleConfig.body;
        const jRadius =
          jBody === 'truck' || jBody === 'bus'
            ? 1.75
            : jBody === 'tractor'
              ? 1.3
              : jBody === 'auto'
                ? 0.92
                : jBody === 'motorcycle' || jBody === 'scooter'
                  ? 0.65
                  : 1.15;

        // Collisions against moving Indian traffic (previously skipped in Jolt mode!)
        if (this.trafficSystem) {
          const col = this.trafficSystem.resolvePlayerCollision(this.px, this.pz, jRadius);
          if (col.hit) {
            const pLen = Math.hypot(col.pushX, col.pushZ);
            if (pLen > 0.001) {
              const nx = col.pushX / pLen;
              const nz = col.pushZ / pLen;
              const impact = this.joltWorld.applyExternalCollision(
                col.pushX,
                col.pushZ,
                nx,
                nz,
                jBody === 'truck' || jBody === 'bus' ? 0.9 : 0.78,
              );
              this.px += col.pushX;
              this.pz += col.pushZ;
              if (impact > 3.5) {
                const nowMs = performance.now();
                this.camShake = Math.max(this.camShake, Math.min(0.28, impact * 0.014));
                this.spawnSparks(this.px - nx * jRadius, this.py + 0.5, this.pz - nz * jRadius, 5);
                if (nowMs - this.lastBumpAudioTime > 180) {
                  this.audio.playBump();
                  this.lastBumpAudioTime = nowMs;
                }
              }
            }
          }
        }

        // Collisions against wandering cows (nudges cow toward shoulder + soft bounce)
        if (this.lifeSystem) {
          const cowCol = this.lifeSystem.resolveCowCollision(this.px, this.pz, jRadius);
          if (cowCol.hit) {
            const impact = this.joltWorld.applyExternalCollision(
              cowCol.pushX,
              cowCol.pushZ,
              cowCol.nx,
              cowCol.nz,
              0.84,
            );
            this.px += cowCol.pushX;
            this.pz += cowCol.pushZ;
            if (impact > 3.0) {
              const nowMs = performance.now();
              this.camShake = Math.max(this.camShake, 0.14);
              if (nowMs - this.lastBumpAudioTime > 220) {
                this.audio.playBump();
                this.lastBumpAudioTime = nowMs;
              }
            }
          }
          const npcCol = this.lifeSystem.resolveNpcCollision(this.px, this.pz, jRadius, true);
          if (npcCol.hit) {
            this.joltWorld.applyExternalCollision(npcCol.pushX, npcCol.pushZ, npcCol.nx, npcCol.nz, 0.94);
            this.px += npcCol.pushX;
            this.pz += npcCol.pushZ;
          }
        }

        // Soft bump against remote multiplayer vehicles
        for (const remote of this.remotes.values()) {
          if (!remote.connected || remote.onFoot || remote.ridingWithId) continue;
          const dx = this.px - remote.currX;
          const dz = this.pz - remote.currZ;
          const dist = Math.hypot(dx, dz);
          const minDist = jRadius + 1.3;
          if (dist > 0.01 && dist < minDist) {
            const nx = dx / dist;
            const nz = dz / dist;
            const push = (minDist - dist) * 0.65;
            this.joltWorld.applyExternalCollision(nx * push, nz * push, nx, nz, 0.86);
            this.px += nx * push;
            this.pz += nz * push;
          }
        }

        // Physical speed breaker bump impulse
        if (this.builtTrack && Math.abs(this.speed) > 2.5) {
          const nowMs = performance.now();
          if (nowMs - this.lastBreakerTime > 260) {
            const breakers = this.builtTrack.speedBreakers;
            for (let i = 0; i < breakers.length; i++) {
              const b = breakers[i];
              const dx = this.px - b.x;
              const dz = this.pz - b.z;
              if (dx * dx + dz * dz < (b.halfWidth + 1.5) ** 2 && Math.abs(dx * b.tx + dz * b.tz) < b.radius) {
                this.lastBreakerTime = nowMs;
                const spdAbs = Math.abs(this.speed);
                this.joltWorld.applyVerticalBump(Math.min(2.1, spdAbs * 0.065), spdAbs > 26 ? 0.94 : 0.985);
                this.camShake = Math.max(this.camShake, Math.min(0.11, spdAbs * 0.004));
                break;
              }
            }
          }
        }

        // Safety recovery if vehicle ever falls below water/ground
        if (this.py < -2.6) {
          this.resetLocalToTrack();
          return;
        }

        const closest = findClosestTrackPoint(track, this.px, this.pz, this.lastSampleIndex);
        this.lastSampleIndex = closest.index;
        const absLat = Math.abs(closest.lateral);
        const onExpRoadJolt = isOnExpandedCityRoad(this.px, this.pz, 0.6);
        this.offTrack = absLat > track.roadWidth * 0.5 + 1.4 && !onExpRoadJolt;
        this.currentZone = onExpRoadJolt || isInsideCityExpansionBounds(this.px, this.pz) ? 'city' : closest.sample.zone;
        this.roadSlope = onExpRoadJolt ? 0 : closest.sample.slope;

        const speedKmh = Math.abs(this.speed) * 3.6;
        const maxRpm =
          this.localVehicleConfig.body === 'formula'
            ? 11000
            : this.localVehicleConfig.body === 'bmw_m4_csl'
              ? 8000
              : this.localVehicleConfig.body === 'motorcycle'
                ? 8800
                : this.localVehicleConfig.body === 'bus' || this.localVehicleConfig.body === 'truck'
                  ? 4200
                  : this.localVehicleConfig.body === 'auto'
                    ? 5800
                    : 7600;
        this.currentGear = vs.gear;
        this.rpm = THREE.MathUtils.damp(this.rpm, Math.max(0.14, Math.min(1.0, vs.rpm / maxRpm)), 11, dt);

        // Apply interpolated Jolt rigid-body transform directly to visual rig
        this.localCar.group.position.set(this.px, this.py, this.pz);
        this.localCar.group.quaternion.copy(this._interpQuat);
        this.localCar.bodyPivot.rotation.set(0, 0, 0);

        for (let i = 0; i < this.localCar.wheels.length; i++) {
          const wAngle = vs.wheelAngles[i % vs.wheelAngles.length] ?? 0;
          this.localCar.wheels[i].rotation.x = wAngle;
        }
        const steerAngle = vs.wheelSteerAngles[0] ?? this.steer * 0.36;
        for (const fp of this.localCar.frontSteerPivots) {
          fp.rotation.y = steerAngle;
        }

        this.localBraking = joltBrake > 0.1;
        const hlF = this.headlightFactor;
        for (const bm of this.localCar.brakeLights) {
          bm.emissiveIntensity = this.localBraking ? 5.2 : 1.0 + hlF * 1.45;
        }
        for (const hm of this.localCar.headlights) {
          hm.emissiveIntensity = 1.6 + hlF * 2.4;
        }
        for (const flame of this.localCar.flames) {
          flame.visible = this.boosting;
          if (this.boosting) flame.scale.set(1, 1, 0.8 + Math.random() * 0.55);
        }

        const hardCorner = Math.abs(this.steer) > 0.52 && speedKmh > 78;
        if (this.drifting || hardCorner || this.offTrack || (this.localBraking && speedKmh > 55)) {
          const rearX = this.px - this._fwdTmp.x * 1.55;
          const rearZ = this.pz - this._fwdTmp.z * 1.55;
          this.smokeSpawnAccum += dt;
          if (this.smokeSpawnAccum >= 0.032) {
            this.smokeSpawnAccum = 0;
            this.spawnSmoke(rearX + this._rightTmp.x * 0.85, this.py, rearZ + this._rightTmp.z * 0.85);
            this.spawnSmoke(rearX - this._rightTmp.x * 0.85, this.py, rearZ - this._rightTmp.z * 0.85);
          }
          if (!this.offTrack) {
            this.skidAccum += dt;
            if (this.skidAccum >= 0.045) {
              this.skidAccum = 0;
              this.placeSkidMark(rearX + this._rightTmp.x * 0.85, this.py, rearZ + this._rightTmp.z * 0.85, this.heading, this.roadSlope);
              this.placeSkidMark(rearX - this._rightTmp.x * 0.85, this.py, rearZ - this._rightTmp.z * 0.85, this.heading, this.roadSlope);
            }
          }
        }

        // Shadow frustum anchored with texel-grid snapping
        const leadX = this.px + this._fwdTmp.x * Math.min(22, Math.max(0, this.speed * 0.45));
        const leadZ = this.pz + this._fwdTmp.z * Math.min(22, Math.max(0, this.speed * 0.45));
        const sRes = Math.max(512, this.keyLight.shadow.mapSize.width);
        const frustumWidth = this.keyLight.shadow.camera.right - this.keyLight.shadow.camera.left;
        const texelSize = frustumWidth / sRes;
        _snapTmp.set(leadX, this.py, leadZ);
        const uCoord = Math.round(_snapTmp.dot(_lightRight) / texelSize) * texelSize;
        const vCoord = Math.round(_snapTmp.dot(_lightUp) / texelSize) * texelSize;
        const dCoord = _snapTmp.dot(_lightDir);
        this.keyLight.target.position
          .set(0, 0, 0)
          .addScaledVector(_lightRight, uCoord)
          .addScaledVector(_lightUp, vCoord)
          .addScaledVector(_lightDir, dCoord);
        this.keyLight.position.copy(this.keyLight.target.position).add(_sunOffset);

        this.audio.updateTelemetry(
          true,
          this.rpm,
          this.currentGear,
          this.drifting && !this.offTrack,
          this.boosting,
          this.currentZone === 'tunnel',
          this.localVehicleConfig?.body,
        );

        if (this.motionPass && this.motionPass.enabled && this.quality !== 'low' && !this.isSoftwareGl && !this.adaptiveReduced) {
          const qFactor = this.quality === 'ultra' ? 1.12 : this.quality === 'high' ? 1.0 : 0.55;
          const blurTarget = (Math.max(0, (speedKmh - 115) / 165) * 0.78 + (this.boosting ? 0.52 : 0)) * qFactor;
          this.motionPass.uniforms.uIntensity.value = THREE.MathUtils.damp(
            this.motionPass.uniforms.uIntensity.value,
            Math.min(1.0, blurTarget),
            7,
            dt,
          );
          const turnStreak = THREE.MathUtils.clamp(this.steer * Math.min(1, speedKmh / 180) * 0.012 * qFactor, -0.016, 0.016);
          this.motionPass.uniforms.uCamTurnVel.value = THREE.MathUtils.damp(
            this.motionPass.uniforms.uCamTurnVel.value,
            turnStreak,
            8,
            dt,
          );
        }

        this.updateNearbyPrompt();
        const missionDistM = this.checkMissionProximity(dt);
        this.emitSyncAndHud(dt, speedKmh, missionDistM);
        return;
      }
    }

    const baseStats = computeVehicleStats(this.localVehicleConfig);
    const customMeta = getCustomModelMeta(this.localVehicleConfig.customModelId);
    const stats = customMeta
      ? {
          ...baseStats,
          topSpeed: baseStats.topSpeed * customMeta.speed,
          accel: baseStats.accel * customMeta.speed,
          grip: baseStats.grip * customMeta.handling,
          driftTurn: baseStats.driftTurn * (0.65 + 0.35 * customMeta.handling),
        }
      : baseStats;

    const throttle = (fwdKey ? 1 : 0) - (backKey ? 1 : 0);
    const steerInput = (leftKey ? 1 : 0) - (rightKey ? 1 : 0);

    this.steer = THREE.MathUtils.damp(this.steer, steerInput, 11, dt);

    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);

    let forwardVel = this.vx * fx + this.vz * fz;
    let lateralVel = this.vx * rx + this.vz * rz;

    const closest = findClosestTrackPoint(track, this.px, this.pz, this.lastSampleIndex);
    this.lastSampleIndex = closest.index;
    const absLat = Math.abs(closest.lateral);
    const onExpRoad = isOnExpandedCityRoad(this.px, this.pz, 0.6);
    this.offTrack = absLat > track.roadWidth * 0.5 + 1.4 && !onExpRoad;
    this.currentZone = onExpRoad || isInsideCityExpansionBounds(this.px, this.pz) ? 'city' : closest.sample.zone;

    // Slight wet-road slip in rain
    const rainSlip = this.rainIntensity > 0.25 ? 0.86 : 1.0;

    // Nitro activation
    this.boosting = nitroKey && this.nitro > 0.04 && forwardVel > 6;
    if (this.boosting) {
      this.nitro = Math.max(0, this.nitro - dt / stats.nitroCapacity);
    } else {
      const driftBonus = this.drifting ? 0.14 : 0;
      this.nitro = Math.min(1, this.nitro + (stats.nitroRecharge + driftBonus) * dt);
    }

    // Steering & grip-based drifting
    const speedFactor = Math.min(1, Math.abs(forwardVel) / 14);
    const reverseSign = forwardVel >= -1 ? 1 : -1;
    const slipAngle = Math.abs(Math.atan2(lateralVel, Math.max(8, Math.abs(forwardVel))));
    const handbrakeDrift = driftKey && Math.abs(forwardVel) > 16 && Math.abs(this.steer) > 0.12;
    this.drifting = handbrakeDrift || (slipAngle > 0.19 && Math.abs(forwardVel) > 18);

    const turnRate =
      (handbrakeDrift ? 2.55 * stats.driftTurn * 0.85 : 2.15) * (0.45 + 0.55 * (stats.grip / 8.5));
    if (Math.abs(forwardVel) > 0.5) {
      this.heading += this.steer * turnRate * speedFactor * reverseSign * dt;
    }

    const nfx = Math.sin(this.heading);
    const nfz = Math.cos(this.heading);
    const nrx = Math.cos(this.heading);
    const nrz = -Math.sin(this.heading);

    // Subtle elevation gravity pull on mountain climbs & descents
    forwardVel += -closest.sample.slope * 22 * dt;

    // Acceleration / Braking with weight transfer feel
    const maxSpeed = stats.topSpeed * (this.boosting ? stats.nitroPower : 1) * (this.offTrack ? 0.72 : 1);
    if (throttle > 0) {
      const boostMul = this.boosting ? 1.55 : 1.0;
      forwardVel += stats.accel * boostMul * throttle * dt;
    } else if (throttle < 0) {
      if (forwardVel > 2) {
        forwardVel -= stats.accel * 2.05 * dt;
      } else {
        forwardVel -= stats.accel * 0.68 * dt;
      }
    } else {
      forwardVel *= Math.max(0, 1 - dt * 0.72);
    }

    if (forwardVel > maxSpeed) {
      forwardVel = THREE.MathUtils.damp(forwardVel, maxSpeed, this.boosting ? 4 : 3.2, dt);
    }
    if (forwardVel < -19) forwardVel = -19;

    const baseGrip = (this.offTrack ? stats.grip * 0.68 : stats.grip) * rainSlip;
    const lateralGrip = handbrakeDrift ? 2.1 : slipAngle > 0.22 ? baseGrip * 0.52 : baseGrip;
    lateralVel *= Math.max(0, 1 - lateralGrip * dt);

    this.vx = nfx * forwardVel + nrx * lateralVel;
    this.vz = nfz * forwardVel + nrz * lateralVel;

    const bodyType = this.localVehicleConfig.body;
    const carRadius =
      bodyType === 'truck' || bodyType === 'bus'
        ? 2.05
        : bodyType === 'tractor'
          ? 1.5
          : bodyType === 'auto'
            ? 0.92
            : bodyType === 'motorcycle' || bodyType === 'scooter'
              ? 0.72
              : 1.4;
    const vehicleHeight =
      bodyType === 'truck' || bodyType === 'bus'
        ? 3.2
        : bodyType === 'tractor'
          ? 2.3
          : bodyType === 'auto'
            ? 2.06
            : bodyType === 'motorcycle' || bodyType === 'scooter'
              ? 1.5
              : 1.7;

    // Sub-stepped driving movement prevents high-speed tunneling through thin walls, pillars, and gates
    const moveDist = Math.hypot(this.vx * dt, this.vz * dt);
    const subSteps = Math.max(1, Math.min(8, Math.ceil(moveDist / 0.85)));
    const subDt = dt / subSteps;
    const maxLat = track.barrierOffset - 1.35;
    let postClosest = closest;

    for (let st = 0; st < subSteps; st++) {
      this.px += this.vx * subDt;
      this.pz += this.vz * subDt;

      // Road corridor containment (barriers & edges near water) with smooth sliding; open inside expanded city grid!
      postClosest = findClosestTrackPoint(track, this.px, this.pz, this.lastSampleIndex);
      this.lastSampleIndex = postClosest.index;
      if (!isInsideCityExpansionBounds(this.px, this.pz) && Math.abs(postClosest.lateral) > maxLat) {
        const sign = postClosest.lateral > 0 ? 1 : -1;
        this.px = postClosest.sample.x + postClosest.sample.nx * (sign * maxLat);
        this.pz = postClosest.sample.z + postClosest.sample.nz * (sign * maxLat);
        const inwardNx = -postClosest.sample.nx * sign;
        const inwardNz = -postClosest.sample.nz * sign;
        this.applySlideResponse(inwardNx, inwardNz, 5.0, 0.9);
      }

      // Spatial-grid oriented box collisions against buildings, shops, stalls, temples, piers, arches, gates, poles, trees & barriers
      this.resolveBuildingCollision(carRadius, vehicleHeight, true);

      // Parked vehicles & wandering cows
      this.resolveParkedAndCowCollisions(carRadius, true);
    }

    // Recompute forward speed after any impact/slide damping so HUD & gearing stay accurate
    forwardVel = this.vx * nfx + this.vz * nfz;
    const accelG = (forwardVel - this.prevSpeed) / Math.max(0.001, dt);
    this.prevSpeed = forwardVel;
    this.speed = forwardVel;

    // Soft bump with remote vehicles
    for (const remote of this.remotes.values()) {
      if (!remote.connected || remote.onFoot || remote.ridingWithId) continue;
      const dx = this.px - remote.currX;
      const dz = this.pz - remote.currZ;
      const dist = Math.hypot(dx, dz);
      const minDist = carRadius + 1.35;
      if (dist > 0.01 && dist < minDist) {
        const push = (minDist - dist) * 0.65;
        const nx = dx / dist;
        const nz = dz / dist;
        this.px += nx * push;
        this.pz += nz * push;
        this.applySlideResponse(nx, nz, 5.0, carRadius);
      }
    }

    const inCityExp = isInsideCityExpansionBounds(this.px, this.pz) && Math.abs(postClosest.lateral) > track.barrierOffset;
    const bankedY = inCityExp ? EXP_ROAD_Y : sampleBankedRoadY(postClosest.sample, postClosest.lateral);
    this.py = THREE.MathUtils.damp(this.py, bankedY, 18, dt);
    this.roadSlope = THREE.MathUtils.damp(this.roadSlope, inCityExp ? 0 : postClosest.sample.slope, 10, dt);

    const trackDot = nfx * postClosest.sample.tx + nfz * postClosest.sample.tz;

    // 6-Speed Automatic Transmission + RPM curve
    const speedKmh = Math.abs(this.speed) * 3.45;
    if (speedKmh > GEAR_MAX_KMH[this.currentGear] - 6 && this.currentGear < 6) {
      this.currentGear++;
      this.shiftKick = 0.036;
    } else if (this.currentGear > 1 && speedKmh < GEAR_MAX_KMH[this.currentGear - 1] - 18) {
      this.currentGear--;
    }
    const gMin = GEAR_MAX_KMH[this.currentGear - 1];
    const gMax = GEAR_MAX_KMH[this.currentGear];
    const rawRpm = (speedKmh - gMin * 0.65) / Math.max(20, gMax - gMin * 0.65);
    this.rpm = THREE.MathUtils.damp(this.rpm, Math.max(0.14, Math.min(1.0, rawRpm)), 11, dt);
    this.shiftKick = THREE.MathUtils.damp(this.shiftKick, 0, 12, dt);

    // Speed breakers tactile suspension bump
    if (this.builtTrack && Math.abs(forwardVel) > 2.0) {
      const breakers = this.builtTrack.speedBreakers;
      for (let i = 0; i < breakers.length; i++) {
        const b = breakers[i];
        const dx = this.px - b.x;
        const dz = this.pz - b.z;
        if (dx * dx + dz * dz < (b.halfWidth + 1.5) ** 2 && Math.abs(dx * b.tx + dz * b.tz) < b.radius) {
          this.suspVel += Math.min(2.6, Math.abs(forwardVel) * 0.055) * dt * 26;
          if (Math.abs(forwardVel) > 28) {
            this.vx *= 0.992;
            this.vz *= 0.992;
          }
        }
      }
    }

    // Slide-and-damp collision against lane-following Indian traffic
    if (this.trafficSystem) {
      const col = this.trafficSystem.resolvePlayerCollision(
        this.px,
        this.pz,
        bodyType === 'truck' || bodyType === 'bus' ? 1.55 : bodyType === 'motorcycle' || bodyType === 'scooter' ? 0.65 : 1.05,
      );
      if (col.hit) {
        this.px += col.pushX;
        this.pz += col.pushZ;
        const pLen = Math.hypot(col.pushX, col.pushZ);
        if (pLen > 0.001) {
          this.applySlideResponse(col.pushX / pLen, col.pushZ / pLen, 3.5, carRadius * 0.85);
        } else {
          const damp = bodyType === 'truck' || bodyType === 'bus' ? 0.9 : 0.78;
          this.vx *= damp;
          this.vz *= damp;
        }
      }
    }

    // Final safety pass so moving traffic pushes never leave the player inside a static collider
    this.resolveBuildingCollision(carRadius, vehicleHeight, false);

    // Active suspension vertical spring + weight transfer pitch/roll + spline banking roll
    const onCurb = absLat > track.roadWidth * 0.5 - 0.6 && absLat < track.roadWidth * 0.5 + 1.5;
    const roadJitter =
      (onCurb ? Math.sin(performance.now() * 0.085) * 0.055 : 0) +
      (this.offTrack ? Math.sin(performance.now() * 0.11) * 0.065 : 0);
    const suspStiff = bodyType === 'auto' ? 115 : bodyType === 'truck' || bodyType === 'bus' ? 95 : 140;
    const suspForce = -this.suspY * suspStiff - this.suspVel * 14 + roadJitter * 32;
    this.suspVel += suspForce * dt;
    this.suspY = Math.max(-0.16, Math.min(0.16, this.suspY + this.suspVel * dt));

    const rollSign = bodyType === 'motorcycle' || bodyType === 'scooter' ? 1 : -1;
    const rollGain =
      bodyType === 'motorcycle' || bodyType === 'scooter'
        ? 0.28
        : bodyType === 'auto'
          ? 0.14
          : bodyType === 'truck' || bodyType === 'bus'
            ? 0.1
            : 0.072;
    const targetRoll =
      postClosest.sample.bankAngle * trackDot +
      rollSign * this.steer * Math.min(1.2, Math.abs(forwardVel) / 36) * rollGain;
    const targetPitch =
      -Math.atan(this.roadSlope) +
      THREE.MathUtils.clamp(-accelG * 0.0018, -0.055, 0.065) +
      this.shiftKick;
    this.bodyRoll = THREE.MathUtils.damp(this.bodyRoll, targetRoll, bodyType === 'truck' || bodyType === 'bus' ? 6.5 : 9.5, dt);
    this.bodyPitch = THREE.MathUtils.damp(this.bodyPitch, targetPitch, 9.5, dt);

    // Update local car 3D visuals
    this.localCar.group.position.set(this.px, this.py + this.suspY * 0.4, this.pz);
    this.localCar.group.rotation.y = this.heading;
    this.localCar.bodyPivot.rotation.z = this.bodyRoll;
    this.localCar.bodyPivot.rotation.x = this.bodyPitch;

    const leftBump = postClosest.lateral < 0 && onCurb ? Math.sin(performance.now() * 0.095) * 0.045 : 0;
    const rightBump = postClosest.lateral > 0 && onCurb ? Math.sin(performance.now() * 0.095 + 1.2) * 0.045 : 0;
    const latCompress = this.steer * Math.min(1, Math.abs(forwardVel) / 40) * 0.04;
    const pitchCompress = THREE.MathUtils.clamp(accelG * 0.0012, -0.04, 0.04);
    this.localCar.updateSuspensionIK(
      [
        -this.suspY * 0.55 - latCompress + pitchCompress + leftBump,
        -this.suspY * 0.55 + latCompress + pitchCompress + rightBump,
        -this.suspY * 0.55 - latCompress - pitchCompress + leftBump * 0.85,
        -this.suspY * 0.55 + latCompress - pitchCompress + rightBump * 0.85,
      ],
      this.bodyRoll,
      this.bodyPitch,
    );

    for (const w of this.localCar.wheels) w.rotation.x += forwardVel * dt * 2.1;
    for (const fp of this.localCar.frontSteerPivots) fp.rotation.y = this.steer * 0.36;

    const braking = throttle < 0 && forwardVel > 0.5;
    this.localBraking = braking;
    const hlF = this.headlightFactor;
    for (const bm of this.localCar.brakeLights) {
      bm.emissiveIntensity = braking ? 5.2 : 1.0 + hlF * 1.45;
    }
    for (const hm of this.localCar.headlights) {
      hm.emissiveIntensity = 1.6 + hlF * 2.4;
    }
    for (const flame of this.localCar.flames) {
      flame.visible = this.boosting;
      if (this.boosting) flame.scale.set(1, 1, 0.8 + Math.random() * 0.55);
    }

    const hardCorner = Math.abs(this.steer) > 0.52 && speedKmh > 92;
    if (this.drifting || hardCorner || this.offTrack || (braking && speedKmh > 60)) {
      const rearX = this.px - nfx * 1.55;
      const rearZ = this.pz - nfz * 1.55;
      this.smokeSpawnAccum += dt;
      if (this.smokeSpawnAccum >= 0.032) {
        this.smokeSpawnAccum = 0;
        this.spawnSmoke(rearX + nrx * 0.88, this.py, rearZ + nrz * 0.88);
        this.spawnSmoke(rearX - nrx * 0.88, this.py, rearZ - nrz * 0.88);
      }
      if (!this.offTrack) {
        this.skidAccum += dt;
        if (this.skidAccum >= 0.045) {
          this.skidAccum = 0;
          this.placeSkidMark(rearX + nrx * 0.88, this.py, rearZ + nrz * 0.88, this.heading, this.roadSlope);
          this.placeSkidMark(rearX - nrx * 0.88, this.py, rearZ - nrz * 0.88, this.heading, this.roadSlope);
        }
      }
    }

    if (speedKmh > 120 && (onCurb || Math.abs(this.suspY) > 0.085)) {
      this.underSparkAccum += dt;
      if (this.underSparkAccum >= 0.045) {
        this.underSparkAccum = 0;
        this.spawnUnderSparks(this.px, this.py, this.pz, nfx, nfz, forwardVel, 3);
      }
    }

    // Keep shadow frustum anchored around local vehicle with texel-grid snapping
    const leadX = this.px + nfx * Math.min(22, Math.max(0, forwardVel * 0.45));
    const leadZ = this.pz + nfz * Math.min(22, Math.max(0, forwardVel * 0.45));
    const sRes = Math.max(512, this.keyLight.shadow.mapSize.width);
    const frustumWidth = this.keyLight.shadow.camera.right - this.keyLight.shadow.camera.left;
    const texelSize = frustumWidth / sRes;
    _snapTmp.set(leadX, this.py, leadZ);
    const uCoord = Math.round(_snapTmp.dot(_lightRight) / texelSize) * texelSize;
    const vCoord = Math.round(_snapTmp.dot(_lightUp) / texelSize) * texelSize;
    const dCoord = _snapTmp.dot(_lightDir);
    this.keyLight.target.position
      .set(0, 0, 0)
      .addScaledVector(_lightRight, uCoord)
      .addScaledVector(_lightUp, vCoord)
      .addScaledVector(_lightDir, dCoord);
    this.keyLight.position.copy(this.keyLight.target.position).add(_sunOffset);

    const inTunnel = this.currentZone === 'tunnel';
    this.audio.updateTelemetry(
      true,
      this.rpm,
      this.currentGear,
      this.drifting && !this.offTrack,
      this.boosting,
      inTunnel,
      this.localVehicleConfig?.body,
    );

    if (this.motionPass && this.motionPass.enabled && this.quality !== 'low' && !this.isSoftwareGl && !this.adaptiveReduced) {
      const qFactor = this.quality === 'ultra' ? 1.12 : this.quality === 'high' ? 1.0 : 0.55;
      const blurTarget = (Math.max(0, (speedKmh - 115) / 165) * 0.78 + (this.boosting ? 0.52 : 0)) * qFactor;
      this.motionPass.uniforms.uIntensity.value = THREE.MathUtils.damp(
        this.motionPass.uniforms.uIntensity.value,
        Math.min(1.0, blurTarget),
        7,
        dt,
      );
      const turnStreak = THREE.MathUtils.clamp(this.steer * Math.min(1, speedKmh / 180) * 0.012 * qFactor, -0.016, 0.016);
      this.motionPass.uniforms.uCamTurnVel.value = THREE.MathUtils.damp(
        this.motionPass.uniforms.uCamTurnVel.value,
        turnStreak,
        8,
        dt,
      );
    }

    this.updateNearbyPrompt();
    const missionDistM = this.checkMissionProximity(dt);
    this.emitSyncAndHud(dt, speedKmh, missionDistM);
  }

  private stepRemotes(dt: number, nowSec: number): void {
    for (const r of this.remotes.values()) {
      r.currX = THREE.MathUtils.damp(r.currX, r.targetX, 11, dt);
      r.currY = THREE.MathUtils.damp(r.currY, r.targetY, 12, dt);
      r.currZ = THREE.MathUtils.damp(r.currZ, r.targetZ, 11, dt);
      const dh = angleDiff(r.currHeading, r.targetHeading);
      r.currHeading += dh * (1 - Math.exp(-12 * dt));

      const hideBecauseRiding = Boolean(r.ridingWithId);
      r.rig.group.visible = r.connected && !r.onFoot && !hideBecauseRiding;
      r.avatar.group.visible = r.connected && r.onFoot && !hideBecauseRiding;

      if (r.rig.group.visible) {
        r.rig.group.position.set(r.currX, r.currY, r.currZ);
        r.rig.group.rotation.y = r.currHeading;
        for (const w of r.rig.wheels) w.rotation.x += r.targetSpeed * dt * 2.1;
        for (const fp of r.rig.frontSteerPivots) fp.rotation.y = r.targetSteer * 0.34;
        for (const flame of r.rig.flames) {
          flame.visible = r.boosting;
          if (r.boosting) flame.scale.set(1, 1, 0.8 + Math.random() * 0.45);
        }
      }
      if (r.avatar.group.visible) {
        r.avatar.group.position.set(r.currX, r.currY, r.currZ);
        r.avatar.group.rotation.y = r.currHeading;
        r.avatar.updateWalk(r.targetSpeed, nowSec);
      }
    }
  }

  private updateCamera(dt: number): void {
    if (this.mode === 'garage') {
      if (!this.dragging) {
        this.userOrbitTimer = Math.max(0, this.userOrbitTimer - dt);
        if (this.userOrbitTimer <= 0) {
          this.garageAngle += dt * 0.14;
        }
      }
      const dist = this.garageDist;
      const cx = this.px + Math.sin(this.garageAngle) * Math.cos(this.garagePitch) * dist;
      const cy = this.py + Math.sin(this.garagePitch) * dist + 1.05;
      const cz = this.pz + Math.cos(this.garageAngle) * Math.cos(this.garagePitch) * dist;
      _camGoal.set(cx, cy, cz);
      _camLook.set(this.px, this.py + 0.85, this.pz);
      if (!this.camInitialized) {
        this.camera.position.copy(_camGoal);
        this.camInitialized = true;
      } else {
        this.camera.position.lerp(_camGoal, 1 - Math.exp(-7.5 * dt));
      }
      this.camera.lookAt(_camLook);
      if (Math.abs(this.camera.fov - 46) > 0.2) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 46, 6, dt);
        this.camera.updateProjectionMatrix();
        this.lastCamFov = this.camera.fov;
      }
      // Keep sun shadow frustum centered around the showcased car on the street
      this.keyLight.target.position.set(this.px, this.py, this.pz);
      this.keyLight.position.set(
        this.px + this.sunDirTmp.x * 115,
        this.py + this.sunDirTmp.y * 115,
        this.pz + this.sunDirTmp.z * 115,
      );
      return;
    }

    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    this.camShake = THREE.MathUtils.damp(this.camShake, 0, 10, dt);
    const sx = this.camShake > 0.005 ? (Math.random() - 0.5) * this.camShake : 0;
    const sy = this.camShake > 0.005 ? (Math.random() - 0.5) * this.camShake : 0;

    if (this.onFoot) {
      this.characterCtrl.updateCamera(this.camera, this.px, this.py, this.pz, dt, sx, sy);
      this.lastCamFov = this.camera.fov;
      this.camInitialized = true;
      return;
    }

    if (this.cameraMode === 'cockpit') {
      const body = this.localVehicleConfig?.body;
      const eyeY =
        this.py +
        (body === 'bus' || body === 'truck'
          ? 2.15
          : body === 'suv'
            ? 1.56
            : body === 'formula'
              ? 0.94
              : body === 'supra_mk5'
                ? 1.1
                : body === 'bmw_m4_csl'
                  ? 1.14
                  : 1.18);
      const seatBack = body === 'formula' ? 0.05 : body === 'bus' || body === 'truck' ? 1.1 : -0.18;
      const seatSide = body === 'formula' || body === 'motorcycle' || body === 'scooter' || body === 'auto' ? 0 : 0.34; // Right-hand drive (India)
      const rx = Math.cos(this.heading);
      const rz = -Math.sin(this.heading);
      this.camera.position.set(
        this.px + fx * seatBack + rx * seatSide + sx * 0.35,
        eyeY + sy * 0.35,
        this.pz + fz * seatBack + rz * seatSide,
      );
      this.camera.lookAt(
        this.px + fx * 30 + rx * (seatSide * 0.3 - this.steer * 2.2),
        eyeY - 0.14 + Math.sin(Math.atan(this.roadSlope)) * 30,
        this.pz + fz * 30 + rz * (seatSide * 0.3 - this.steer * 2.2),
      );
      this.camRoll = THREE.MathUtils.damp(this.camRoll, -this.steer * 0.018 * Math.min(1, Math.abs(this.speed) / 48), 8, dt);
      this.camera.rotation.z += this.camRoll;
      const targetFov = this.boosting ? 68 : 58 + Math.min(6, Math.abs(this.speed) * 0.08);
      const nextFov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
      if (Math.abs(nextFov - this.lastCamFov) > 0.05) {
        this.camera.fov = nextFov;
        this.camera.updateProjectionMatrix();
        this.lastCamFov = nextFov;
      }
      return;
    }

    if (this.cameraMode === 'hood') {
      const body = this.localVehicleConfig?.body;
      const camY =
        this.py + (body === 'bus' || body === 'truck' ? 2.45 : body === 'suv' ? 1.88 : body === 'formula' ? 1.15 : 1.42);
      this.camera.position.set(this.px + fx * 0.45 + sx, camY + sy, this.pz + fz * 0.45);
      this.camera.lookAt(
        this.px + fx * 28,
        camY - 0.24 + Math.sin(Math.atan(this.roadSlope)) * 28,
        this.pz + fz * 28,
      );
      const targetFov = this.boosting ? 74 : 62 + Math.min(8, Math.abs(this.speed) * 0.11);
      const nextFov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
      if (Math.abs(nextFov - this.lastCamFov) > 0.05) {
        this.camera.fov = nextFov;
        this.camera.updateProjectionMatrix();
        this.lastCamFov = nextFov;
      }
      return;
    }

    const body = this.localVehicleConfig?.body;
    const isLarge = body === 'bus' || body === 'truck';
    if (this.cameraMode === 'orbit') {
      if (!this.dragging) {
        this.userOrbitTimer = Math.max(0, this.userOrbitTimer - dt);
        if (this.userOrbitTimer <= 0) {
          this.orbitYawOffset += dt * 0.22;
        }
      }
      const dist = isLarge ? 16.5 : 12.2;
      const ang = this.heading + Math.PI + this.orbitYawOffset;
      const horiz = Math.cos(this.orbitPitch) * dist;
      const vert = Math.sin(this.orbitPitch) * dist + (isLarge ? 2.0 : 1.4);
      _camGoal.set(this.px + Math.sin(ang) * horiz, this.py + vert, this.pz + Math.cos(ang) * horiz);
      _camLook.set(this.px + fx * 2.5, this.py + (isLarge ? 1.8 : 1.2), this.pz + fz * 2.5);
    } else {
      // Dynamic chase camera: blends softly with steer drift & follows road slope over hills/bridges
      const dist = (isLarge ? 14.2 : 9.8) + Math.min(1.6, Math.abs(this.speed) * 0.032) + (this.boosting ? 1.15 : 0);
      const slopePitchLift = THREE.MathUtils.clamp(-this.roadSlope * 8.5, -1.6, 2.2);
      const baseHeight = this.currentZone === 'tunnel' ? 3.55 : isLarge ? 5.3 : 3.95;
      const height = Math.max(2.6, baseHeight + slopePitchLift);
      const sideLead = this.drifting ? -this.steer * 1.4 : -this.steer * 0.45;
      const chaseX = this.px - fx * dist + Math.cos(this.heading) * sideLead + sx;
      const chaseZ = this.pz - fz * dist - Math.sin(this.heading) * sideLead;
      _camGoal.set(chaseX, this.py + height + sy, chaseZ);
      _camLook.set(
        this.px + fx * (8.5 + Math.min(4.5, Math.abs(this.speed) * 0.1)),
        this.py + (isLarge ? 1.85 : 1.25) + Math.sin(Math.atan(this.roadSlope)) * 6.0,
        this.pz + fz * (8.5 + Math.min(4.5, Math.abs(this.speed) * 0.1)),
      );
    }

    if (!this.camInitialized) {
      this.camera.position.copy(_camGoal);
      this.camInitialized = true;
    } else {
      const followRate = this.cameraMode === 'orbit' ? 7 : 9.5;
      this.camera.position.lerp(_camGoal, 1 - Math.exp(-followRate * dt));
    }
    this.camera.lookAt(_camLook);
    this.camRoll = THREE.MathUtils.damp(this.camRoll, -this.steer * 0.024 * Math.min(1, Math.abs(this.speed) / 45), 6, dt);
    this.camera.rotation.z += this.camRoll;

    const targetFov = this.boosting ? 67 : 54 + Math.min(9, Math.abs(this.speed) * 0.12);
    const nextFov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
    if (Math.abs(nextFov - this.lastCamFov) > 0.05) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
      this.lastCamFov = nextFov;
    }
  }

  private projectPlayerLabels(): void {
    if (this.mode !== 'world' || this.remotes.size === 0) {
      this.callbacks.onLabels([]);
      return;
    }
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const labels: ProjectedLabel[] = [];

    for (const [id, r] of this.remotes.entries()) {
      if (!r.connected || r.ridingWithId) continue;
      _projVec.set(r.currX, r.currY + (r.onFoot ? 2.15 : 2.65), r.currZ);
      _projVec.project(this.camera);
      const dist = Math.hypot(r.currX - this.camera.position.x, r.currZ - this.camera.position.z);
      const visible =
        _projVec.z < 1 &&
        dist < 160 &&
        _projVec.x > -0.95 &&
        _projVec.x < 0.95 &&
        _projVec.y > -0.95 &&
        _projVec.y < 0.95;
      labels.push({
        id,
        name: r.name,
        onFoot: r.onFoot,
        riding: Boolean(r.ridingWithId),
        connected: r.connected,
        x: (_projVec.x * 0.5 + 0.5) * width,
        y: (-_projVec.y * 0.5 + 0.5) * height,
        visible,
      });
    }
    this.callbacks.onLabels(labels);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private labelAccum = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private adaptiveReduced = false;
  private drsScale = 1.0;
  private lowFpsAccum = 0;
  private highFpsAccum = 0;

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTime) / 1000);
    const dt = Math.min(0.06, rawDt);
    this.lastTime = now;

    this.fpsFrames++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.45) {
      const windowSec = this.fpsAccum;
      const fps = Math.round(this.fpsFrames / windowSec);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
      this.callbacks.onFps?.(fps);

      // Smooth Dynamic Resolution Scaling (DRS) + adaptive pass shedding to hold >= 30 FPS
      if (!this.isSoftwareGl && this.quality !== 'low' && this.mode === 'world') {
        const isHighOrUltra = this.quality === 'high' || this.quality === 'ultra';
        const dprCap = this.quality === 'ultra' ? 2.0 : this.quality === 'high' ? 1.75 : 1.25;
        if (fps < 36 && this.drsScale > 0.78) {
          this.drsScale = Math.max(0.78, this.drsScale - 0.06);
          const nextDpr = Math.max(0.85, Math.min(window.devicePixelRatio || 1, dprCap) * this.drsScale);
          this.renderer.setPixelRatio(nextDpr);
        } else if (fps >= 54 && this.drsScale < 1.0) {
          this.drsScale = Math.min(1.0, this.drsScale + 0.04);
          const nextDpr = Math.min(window.devicePixelRatio || 1, dprCap) * this.drsScale;
          this.renderer.setPixelRatio(nextDpr);
        }
        if (fps < 28) {
          this.lowFpsAccum += windowSec;
          this.highFpsAccum = 0;
          if (!this.adaptiveReduced && this.lowFpsAccum >= 1.8) {
            this.adaptiveReduced = true;
            this.builtTrack?.setGodRaysEnabled(false);
            this.builtTrack?.setReflectionsEnabled(false);
            if (this.motionPass) this.motionPass.enabled = false;
            if (this.bloomPass) this.bloomPass.enabled = false;
            if (this.smaaPass) this.smaaPass.enabled = false;
            this.renderer.setPixelRatio(1);
            this.joltWorld?.setQualityBudget('low');
          }
        } else if (fps >= 48) {
          this.lowFpsAccum = 0;
          if (this.adaptiveReduced) {
            this.highFpsAccum += windowSec;
            if (this.highFpsAccum >= 5.0) {
              this.adaptiveReduced = false;
              this.builtTrack?.setGodRaysEnabled(isHighOrUltra);
              this.builtTrack?.setReflectionsEnabled(isHighOrUltra);
              if (this.motionPass) this.motionPass.enabled = isHighOrUltra;
              if (this.bloomPass) this.bloomPass.enabled = isHighOrUltra;
              if (this.smaaPass) this.smaaPass.enabled = isHighOrUltra;
              this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap) * this.drsScale);
              this.joltWorld?.setQualityBudget(this.quality);
            }
          }
        } else {
          this.lowFpsAccum = Math.max(0, this.lowFpsAccum - windowSec * 0.5);
          this.highFpsAccum = Math.max(0, this.highFpsAccum - windowSec * 0.5);
        }
      }
    }

    if (this.hornCooldown > 0) this.hornCooldown = Math.max(0, this.hornCooldown - dt);

    const nowSec = now * 0.001;
    if (this.mode === 'world' || this.mode === 'garage') {
      // Smooth 4-phase Morning -> Daylight -> Golden Dusk -> Night cycle (~120s on auto)
      let targetNight = this.currentNightFactor;
      if (this.timeOfDayMode === 'auto') {
        this.dayClockSec += dt;
        targetNight = 0.5 - 0.5 * Math.cos((this.dayClockSec / 120) * Math.PI * 2);
      } else if (this.timeOfDayMode === 'day') {
        targetNight = 0.08;
      } else if (this.timeOfDayMode === 'dusk') {
        targetNight = 0.45;
      } else {
        targetNight = 0.96;
      }
      this.currentNightFactor = THREE.MathUtils.damp(this.currentNightFactor, targetNight, 2.2, dt);
      this.dayPhase = getDayPhaseInfo(this.currentNightFactor, this.dayClockSec, this.timeOfDayMode === 'auto');

      // Smooth weather cycle (rain + wet reflective roads active on High/Ultra presets)
      let targetRain = 0;
      if (this.quality === 'high' || this.quality === 'ultra') {
        if (this.weatherMode === 'rain') {
          targetRain = 0.85;
        } else if (this.weatherMode === 'auto') {
          this.weatherClockSec += dt;
          targetRain = Math.sin((this.weatherClockSec / 95) * Math.PI * 2) > 0.45 ? 0.65 : 0;
        }
      }
      this.rainIntensity = THREE.MathUtils.damp(this.rainIntensity, targetRain, 0.9, dt);
      this.joltWorld?.setRainIntensity(this.rainIntensity);

      const nf = this.currentNightFactor;
      const sunAngle = (1 - nf) * 1.15 + 0.14;
      this.sunDirTmp.set(Math.cos(sunAngle) * 340, Math.sin(sunAngle) * 280, 220).normalize();

      const isMorningPhase = this.dayPhase.id === 'morning';
      const fogCol = nf < 0.5
        ? this._tmpFogCol.copy(this.dayColor).lerp(isMorningPhase ? this.morningFogCol : this.duskColor, nf * 2)
        : this._tmpFogCol.copy(this.duskColor).lerp(this.nightColor, (nf - 0.5) * 2);
      if (this.rainIntensity > 0.05) fogCol.lerp(this.rainFogColor, this.rainIntensity * 0.42);
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.copy(fogCol);
        const baseDens = this.quality === 'low' ? 0.0021 : this.quality === 'medium' ? 0.0011 : 0.0008;
        this.scene.fog.density = baseDens + this.rainIntensity * 0.00085;
      }
      const sunCol = nf < 0.5
        ? this._tmpSunCol.copy(this.daySunCol).lerp(isMorningPhase ? this.morningSunCol : this.duskSunCol, nf * 2)
        : this._tmpSunCol.copy(this.duskSunCol).lerp(this.nightSunCol, (nf - 0.5) * 2);
      this.keyLight.color.copy(sunCol);
      if (nf < 0.5) {
        this._tmpHemiSky.copy(this.dayHemiSky).lerp(this.duskHemiSky, nf * 2);
        this._tmpHemiGround.copy(this.dayHemiGround).lerp(this.duskHemiGround, nf * 2);
      } else {
        this._tmpHemiSky.copy(this.duskHemiSky).lerp(this.nightHemiSky, (nf - 0.5) * 2);
        this._tmpHemiGround.copy(this.duskHemiGround).lerp(this.nightHemiGround, (nf - 0.5) * 2);
      }
      this.hemiLight.color.copy(this._tmpHemiSky);
      this.hemiLight.groundColor.copy(this._tmpHemiGround);
      const rainDim = 1 - this.rainIntensity * 0.35;
      const inTunnel = this.currentZone === 'tunnel';
      this.keyLight.intensity = THREE.MathUtils.damp(this.keyLight.intensity, inTunnel ? 0.55 : (2.45 - nf * 1.65) * rainDim, 4, dt);
      this.hemiLight.intensity = THREE.MathUtils.damp(this.hemiLight.intensity, inTunnel ? 0.62 : (1.24 - nf * 0.54) * (1 - this.rainIntensity * 0.1), 4, dt);
      this.ambientFill.intensity = THREE.MathUtils.damp(this.ambientFill.intensity, inTunnel ? 0.28 : 0.36 - nf * 0.22, 4, dt);
      this.rimLight.color.setHex(nf > 0.58 ? 0x6ea8ff : 0xffb38a);
      this.rimLight.intensity = 0.48 + nf * 0.3;
      this.scene.environmentIntensity = inTunnel ? 0.5 : 0.98 - nf * 0.56;
      const duskPeak = Math.max(0, 1 - Math.abs(nf - 0.44) * 3.0);
      this.renderer.toneMappingExposure = 1.04 + duskPeak * 0.05 - Math.max(0, nf - 0.55) * 0.12;
      if (this.colorGradingPass) {
        this.colorGradingPass.uniforms.uTime.value = nowSec;
      }

      // Update dynamic vehicle headlights & brake lights (real-time shadows in dusk/night/tunnel)
      const targetLightFactor = inTunnel ? 1.0 : THREE.MathUtils.smoothstep(nf, 0.22, 0.72);
      this.headlightFactor = THREE.MathUtils.damp(this.headlightFactor, targetLightFactor, 4.5, dt);

      // Dusk & night life loop: illuminate player-placed chai stalls, lamps, marigold arches & signs
      const lampF = inTunnel ? 1.0 : this.dayPhase.lampFactor;
      for (const pp of this.placedProps) {
        for (const em of pp.mesh.nightEmissives) {
          em.mat.emissiveIntensity = em.dayIntensity + (em.nightIntensity - em.dayIntensity) * lampF;
        }
      }

      if (this.mode === 'world') {
        this.stepLocalPhysics(dt, nowSec);
      }
      this.updateVehicleLights();
      if (this.mode === 'world') {
        this.stepRemotes(dt, nowSec);
        this.stepParticles(dt);
        this.missionBeacon?.update(nowSec);

        // Update builder ghost placement preview right ahead of player
        if (this.builderActive && this.builderGhost) {
          const gt = this.computeGhostTransform();
          this.builderGhost.group.visible = true;
          this.builderGhost.group.position.set(gt.x, gt.y, gt.z);
          this.builderGhost.group.rotation.y = gt.yaw;
        }

        // Update exploration collectibles & trigger golden spark burst on pickup
        if (this.collectiblesSystem) {
          const picked = this.collectiblesSystem.update(
            nowSec,
            this.px,
            this.py,
            this.pz,
            this.onFoot ? 2.6 : 4.0,
          );
          if (picked) {
            this.collectedIds.add(picked.id);
            this.audio.playCoinPickup();
            this.spawnSparks(picked.x, picked.y, picked.z, 12);
            this.callbacks.onCollectiblePicked?.(picked);
          }
        }
      }

      // Soft round golden drifting fireflies around trees & roads at dusk/night
      this.fireflySystem?.update(nowSec, this.px, this.py, this.pz, this.dayPhase.fireflyFactor);
      this.vikramNpc?.update(nowSec, this.activeMission?.id !== STORY_MISSION_1.id);

      if (this.trafficSystem && this.builtTrack && this.lifeSystem) {
        this.trafficSystem.update(
          dt,
          this.px,
          this.pz,
          this.builtTrack.trafficSignals,
          this.lifeSystem.cows,
          nf,
          this.quality,
          this._camFrustum,
          this.lifeSystem.getCrossingPedestrians(),
        );
      }
      if (this.lifeSystem) {
        this.lifeSystem.update(
          dt,
          nowSec,
          this.px,
          this.pz,
          this.quality,
          this.onFoot ? 0 : Math.abs(this.speed),
          this.trafficSystem?.getHazards(),
          this.currentNightFactor,
          this._camFrustum,
          this.dayClockSec,
        );
        this.npcCheckAccum += dt;
        if (this.npcCheckAccum >= 0.2) {
          this.npcCheckAccum = 0;
          const nextNpc = this.lifeSystem.getNearbyInteractableNpc(this.px, this.pz);
          if (
            nextNpc?.npcId !== this.nearbyNpc?.npcId ||
            (nextNpc && this.nearbyNpc && Math.abs(nextNpc.distM - this.nearbyNpc.distM) > 0.6)
          ) {
            this.nearbyNpc = nextNpc;
            this.callbacks.onNearbyNpcChange?.(nextNpc);
          }
          if (this.activeNpcDialogue && !nextNpc) {
            this.activeNpcDialogue = null;
            this.lifeSystem.closeDialogue();
            this.callbacks.onNpcDialogueChange?.(null);
          } else if (this.activeNpcDialogue && nextNpc && nextNpc.npcId !== this.activeNpcDialogue.npcId) {
            // Keep dialogue open only while the same NPC is still reasonably nearby
            this.activeNpcDialogue = null;
            this.lifeSystem.closeDialogue();
            this.callbacks.onNpcDialogueChange?.(null);
          }
        }
      }
    }

    this.updateCamera(dt);
    // Refresh reusable camera frustum once per frame for chunk, NPC, and traffic culling
    this.camera.updateMatrixWorld();
    this._frustumProjScreen.multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    );
    this._camFrustum.setFromProjectionMatrix(this._frustumProjScreen);

    if (this.mode === 'world' || this.mode === 'garage') {
      this.rainSystem?.update(dt, this.camera.position, this.rainIntensity);
      if (this.builtTrack) {
        this.builtTrack.setDayNight(this.currentNightFactor, this.sunDirTmp);
        this.builtTrack.setRainIntensity(this.rainIntensity);
        this.builtTrack.update(nowSec, this.camera.position, this.quality, this.currentNightFactor, this._camFrustum);
      }
    }

    // Smart directional shadow map throttling (avoids redundant shadow passes on LOW/MEDIUM or static views)
    if (this.renderer.shadowMap.enabled) {
      const profile = getQualityProfile(this.quality);
      this.shadowFrameCounter++;
      const movedSq =
        (this.px - this.lastShadowCamX) ** 2 + (this.pz - this.lastShadowCamZ) ** 2;
      const sunShifted = Math.abs(this.currentNightFactor - this.lastShadowNight) > 0.015;
      if (
        this.shadowFrameCounter % profile.shadowUpdateStride === 0 ||
        movedSq > 2.25 ||
        sunShifted
      ) {
        this.renderer.shadowMap.needsUpdate = true;
        this.lastShadowCamX = this.px;
        this.lastShadowCamZ = this.pz;
        this.lastShadowNight = this.currentNightFactor;
      }
    }

    if (this.composer && !this.isSoftwareGl && (this.quality === 'high' || this.quality === 'ultra') && !this.adaptiveReduced) {
      if (this.motionPass?.enabled && this.velocityTarget && this.mode === 'world') {
        this.renderVelocityBuffer();
      }
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.labelAccum += dt;
    if (this.labelAccum >= 0.05) {
      this.labelAccum = 0;
      this.projectPlayerLabels();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private renderVelocityBuffer(): void {
    if (!this.velocityTarget) return;
    this.camera.updateMatrixWorld();
    this._currViewProjTmp.copy(this.prevViewProj);
    this._nextViewProjTmp.multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    );
    const useVP = this.hasPrevViewProj ? this._currViewProjTmp : this._nextViewProjTmp;

    // Sync local player velocity proxy
    if (this.localCar && this.localCar.group.visible && this.localVehicleConfig) {
      this.localCar.group.updateMatrixWorld();
      const [vxS, vyS, vzS] = getVelProxyScale(this.localVehicleConfig.body);
      this.localVelProxy.visible = this.cameraMode !== 'hood' && this.cameraMode !== 'cockpit';
      this.localVelProxy.position.set(this.px, this.py + vyS * 0.48, this.pz);
      this.localVelProxy.rotation.set(0, this.heading, 0);
      this.localVelProxy.scale.set(vxS, vyS, vzS);
      this.localVelProxy.updateMatrixWorld();
      this.localVelMat.uniforms.uPrevViewProj.value.copy(useVP);
      this.localVelMat.uniforms.uPrevModel.value.copy(
        this.hasPrevViewProj ? this.localPrevMatrix : this.localVelProxy.matrixWorld,
      );
      this.localPrevMatrix.copy(this.localVelProxy.matrixWorld);
    } else {
      this.localVelProxy.visible = false;
    }

    // Sync rival car velocity proxies
    for (const r of this.remotes.values()) {
      r.velProxy.visible = r.rig.group.visible;
      if (!r.rig.group.visible) continue;
      r.velProxy.position.set(r.currX, r.currY + r.velProxy.scale.y * 0.48, r.currZ);
      r.velProxy.rotation.set(0, r.currHeading, 0);
      r.velProxy.updateMatrixWorld();
      r.velMat.uniforms.uPrevViewProj.value.copy(useVP);
      r.velMat.uniforms.uPrevModel.value.copy(
        this.hasPrevViewProj ? r.prevMatrixWorld : r.velProxy.matrixWorld,
      );
      r.prevMatrixWorld.copy(r.velProxy.matrixWorld);
    }

    const prevTarget = this.renderer.getRenderTarget();
    const prevAlpha = this.renderer.getClearAlpha();
    this.renderer.getClearColor(this.prevClearColor);

    this.renderer.setRenderTarget(this.velocityTarget);
    this.renderer.setClearColor(this.velClearColor, 1.0);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.velocityScene, this.camera);

    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(this.prevClearColor, prevAlpha);

    this.prevViewProj.copy(this._nextViewProjTmp);
    this.hasPrevViewProj = true;
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const dprCap = this.quality === 'low' ? 1.0 : this.quality === 'medium' ? 1.25 : 1.75;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, dprCap));
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
    this.velocityTarget?.setSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    this.audio.unlock();
    this.keys.add(e.code);

    if (this.mode === 'world') {
      if (e.code === 'KeyV') {
        this.setBuilderActive(!this.builderActive);
        this.callbacks.onToggleBuilder?.(this.builderActive);
      }
      if (this.builderActive) {
        if (e.code === 'KeyQ' || e.code === 'KeyZ') this.rotateBuilderProp(-Math.PI / 8);
        if (e.code === 'KeyE' || e.code === 'Enter') {
          this.placeBuilderProp();
          return;
        }
        if (e.code === 'Backspace') {
          this.undoBuilderProp();
          return;
        }
      }
      if (e.code === 'KeyE') this.triggerInteract();
      if (e.code === 'KeyT' && (this.nearbyNpc || this.activeNpcDialogue)) {
        const advance = Boolean(
          this.activeNpcDialogue && (!this.nearbyNpc || this.activeNpcDialogue.npcId === this.nearbyNpc.npcId),
        );
        this.interactWithNearbyNpc(advance);
      }
      if (e.code === 'Escape' && this.activeNpcDialogue) {
        this.closeNpcDialogue();
      }
      if (e.code === 'KeyH') this.honkHorn();
      if (e.code === 'KeyR') this.resetLocalToTrack();
      if (e.code === 'KeyM') this.callbacks.onToggleMap?.();
      if (e.code === 'KeyB') {
        this.debugColliders = !this.debugColliders;
        this.syncColliderDebugVisual();
        this.callbacks.onToggleColliders?.(this.debugColliders);
      }
      if (e.code === 'KeyC') {
        const order: CameraMode[] = ['chase', 'hood', 'cockpit', 'orbit'];
        const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
        this.cameraMode = next;
        this.callbacks.onCameraChange?.(next);
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    const canFootLook = this.mode === 'world' && this.onFoot && !this.builderActive;
    if (this.mode !== 'garage' && this.cameraMode !== 'orbit' && !canFootLook) return;
    if (this.dragging && this.dragPointerId !== null) return;
    this.dragging = true;
    this.dragPointerId = e.pointerId;
    this.dragX = e.clientX;
    this.dragY = e.clientY;
    this.userOrbitTimer = 4.5;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    if (this.dragPointerId !== null && e.pointerId !== this.dragPointerId) return;
    const dx = e.clientX - this.dragX;
    const dy = e.clientY - this.dragY;
    this.dragX = e.clientX;
    this.dragY = e.clientY;
    if (this.mode === 'garage') {
      this.garageAngle -= dx * 0.008;
      this.garagePitch = Math.max(0.08, Math.min(0.95, this.garagePitch + dy * 0.006));
      this.userOrbitTimer = 4.5;
    } else if (this.mode === 'world' && this.onFoot && !this.builderActive) {
      this.characterCtrl.addLookDelta(dx, dy);
    } else if (this.cameraMode === 'orbit') {
      this.orbitYawOffset -= dx * 0.009;
      this.orbitPitch = Math.max(0.14, Math.min(0.92, this.orbitPitch + dy * 0.006));
      this.userOrbitTimer = 4.5;
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.dragPointerId !== null && e.pointerId !== this.dragPointerId) return;
    this.dragging = false;
    this.dragPointerId = null;
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
  };

  public getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  private updateVehicleLights(): void {
    const show = (this.mode === 'world' || this.mode === 'garage') && Boolean(this.localCar) && !this.ridingWithId;
    this.vehicleLightRig.visible = show;
    if (!show || !this.localCar) return;

    this.vehicleLightRig.position.copy(this.localCar.group.position);
    if (this.joltWorld) {
      this.vehicleLightRig.quaternion.copy(this.localCar.group.quaternion);
    } else {
      this.vehicleLightRig.rotation.set(this.bodyPitch, this.localCar.group.rotation.y, 0, 'YXZ');
    }

    const lf = this.headlightFactor;
    const active = lf > 0.04;
    const tint = lightTintHex(this.localVehicleConfig?.lightTint ?? 'amber');
    this.hlColorTmp.copy(this.hlIvory).lerp(this.headlightL.color.set(tint), 0.35);

    this.headlightL.color.copy(this.hlColorTmp);
    this.headlightR.color.copy(this.hlColorTmp);
    this.hlConeMat.uniforms.uColor.value.copy(this.hlColorTmp);

    const isSingleHeadlight =
      this.localVehicleConfig?.body === 'auto' ||
      this.localVehicleConfig?.body === 'motorcycle' ||
      this.localVehicleConfig?.body === 'scooter';
    const isAuto = this.localVehicleConfig?.body === 'auto';

    if (isSingleHeadlight) {
      const hlY = isAuto ? 0.92 : 0.86;
      const hlZ = isAuto ? 1.58 : 1.05;
      this.headlightL.position.set(0, hlY, hlZ);
      this.headlightL.target.position.set(0, -0.55, 28);
      this.hlConeL.position.set(0, hlY - 0.03, hlZ + 0.14);
      this.hlConeR.visible = false;
      this.brakeSpot.position.set(0, isAuto ? 0.8 : 0.76, isAuto ? -1.56 : -1.15);
    } else {
      this.headlightL.position.set(-0.66, 0.72, 2.05);
      this.headlightL.target.position.set(-0.45, -0.55, 28);
      this.headlightR.position.set(0.66, 0.72, 2.05);
      this.headlightR.target.position.set(0.45, -0.55, 28);
      this.hlConeL.position.set(-0.66, 0.68, 2.25);
      this.hlConeR.position.set(0.66, 0.68, 2.25);
      this.hlConeR.visible = true;
      this.brakeSpot.position.set(0, 0.82, -2.2);
    }

    const beamIntensity = active ? lf * (isSingleHeadlight ? 82 : 58) : 0;
    this.headlightL.intensity = beamIntensity;
    this.headlightR.intensity = isSingleHeadlight ? 0 : beamIntensity;
    this.hlConeMat.uniforms.uOpacity.value = active ? lf * (0.045 + this.rainIntensity * 0.05) : 0;

    // Rear tail/brake light SpotLight washes the road behind the vehicle in crimson
    const brakeActive = this.localBraking && !this.onFoot;
    this.brakeSpot.intensity = brakeActive ? 2.8 + lf * 20 : active ? lf * 4.2 : 0;

    // Real-time headlight/brake shadows strictly on High preset when frame rate is healthy
    const canShadow = !this.isSoftwareGl && (this.quality === 'high' || this.quality === 'ultra') && !this.adaptiveReduced && lf > 0.08;
    const wantLeftShadow = canShadow;
    const wantRightShadow = false; // single key headlight shadow gives crisp cast shadow at half the GPU cost
    const wantBrakeShadow = false;
    if (this.headlightL.castShadow !== wantLeftShadow) this.headlightL.castShadow = wantLeftShadow;
    if (this.headlightR.castShadow !== wantRightShadow) this.headlightR.castShadow = wantRightShadow;
    if (this.brakeSpot.castShadow !== wantBrakeShadow) this.brakeSpot.castShadow = wantBrakeShadow;
  }

  public getMuted(): boolean {
    return this.muted;
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    this.audio.dispose();
    this.garageCar?.dispose();
    this.localCar?.dispose();
    this.localAvatar.dispose();
    this.rainSystem?.dispose();
    this.fireflySystem?.dispose();
    this.collectiblesSystem?.dispose();
    this.vikramNpc?.dispose();
    this.builderGhost?.dispose();
    for (const pp of this.placedProps) pp.mesh.dispose();
    this.missionBeacon?.dispose();
    for (const pv of this.parkedVehicles) pv.rig.dispose();
    this.colliderDebugObj?.dispose();
    this.joltWorld?.dispose();
    this.joltWorld = null;
    this.builtTrack?.dispose();
    this.trafficSystem?.dispose();
    this.lifeSystem?.dispose();
    for (const r of this.remotes.values()) {
      r.rig.dispose();
      r.avatar.dispose();
      r.velMat.dispose();
    }
    this.velProxyGeo.dispose();
    this.localVelMat.dispose();
    this.velocityTarget?.dispose();
    this.smokeGeo.dispose();
    this.smokeTex.dispose();
    this.smokeParticles.forEach((p) => p.mat.dispose());
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.skidGeo.dispose();
    this.skidMat.dispose();
    this.garageEnvTex.dispose();
    this.raceSkyTex.dispose();
    this.raceEnvTex.dispose();
    this.hlConeGeo.dispose();
    this.hlConeMat.dispose();
    this.headlightL.shadow.map?.dispose();
    this.headlightR.shadow.map?.dispose();
    this.brakeSpot.shadow.map?.dispose();
    this.composer?.dispose();
    disposeHumanPrototypeCache();
    disposeGlbLoader();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
