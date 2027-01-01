import * as THREE from 'three';
import initJolt from 'jolt-physics/wasm';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import type { BodyStyle } from '../shared/types.ts';
import type { WorldCollider } from './worldColliders.ts';
import type { WorldHeightField } from './terrain3d.ts';
import { BUILDER_PROP_MAP, type BuilderPropKind } from '../shared/worldFeatures.ts';

type JoltModule = Awaited<ReturnType<typeof initJolt>>;

let joltPromise: Promise<JoltModule> | null = null;

/** Singleton WASM loader so JoltPhysics compiles once per browser session */
export function loadJolt(): Promise<JoltModule> {
  if (!joltPromise) {
    joltPromise = initJolt({
      locateFile: () => joltWasmUrl,
    });
  }
  return joltPromise;
}

// Collision layers
export const LAYER_STATIC = 0; // Terrain HeightFieldShape, road MeshShape, boxes & capsules
export const LAYER_VEHICLE = 1; // Driven vehicle & parked vehicles
export const LAYER_CHARACTER = 2; // On-foot CharacterVirtual
export const LAYER_DYNAMIC = 3; // Dynamic props / blockers
const NUM_OBJECT_LAYERS = 4;

const BP_STATIC = 0;
const BP_MOVING = 1;
const NUM_BP_LAYERS = 2;

export interface VehiclePhysicsSpec {
  body: BodyStyle;
  isMotorcycle: boolean;
  wheelCount: 2 | 3 | 4;
  chassisHalfExtents: [number, number, number];
  chassisOffsetY: number;
  comOffsetY: number;
  mass: number;
  wheelRadius: number;
  wheelWidth: number;
  suspensionMin: number;
  suspensionMax: number;
  suspensionFreq: number;
  suspensionDamp: number;
  maxSteerRad: number;
  maxTorque: number;
  maxRpm: number;
  diffRatio: number;
  maxBrakeTorque: number;
  maxHandBrakeTorque: number;
  longFriction: number;
  latFriction: number;
  wheels: {
    x: number;
    y: number;
    z: number;
    steerable: boolean;
    driven: boolean;
    handBrake: boolean;
  }[];
  gearRatios: number[];
  reverseRatios: number[];
}

/**
 * Per-vehicle JoltPhysics specifications tuned to match our 3D rig dimensions:
 * - cars (`coupe`, `muscle`, `suv`, `formula`): 4-wheel WheeledVehicleController
 * - heavy (`truck`, `bus`, `tractor`): 4-wheel WheeledVehicleController
 * - auto rickshaw (`auto`): EXACTLY 3-wheel WheeledVehicleController (1 front + 2 rear)
 * - bikes (`motorcycle`, `scooter`): 2-wheel MotorcycleController with lean balance
 */
export function getVehiclePhysicsSpec(body: BodyStyle): VehiclePhysicsSpec {
  if (body === 'auto') {
    // Rebuilt 3-wheel Bazaar Auto (scaled 1.18x in carBuilder.ts)
    return {
      body,
      isMotorcycle: false,
      wheelCount: 3,
      chassisHalfExtents: [0.76, 0.72, 1.38],
      chassisOffsetY: 0.96,
      comOffsetY: -0.52,
      mass: 680,
      wheelRadius: 0.28,
      wheelWidth: 0.16,
      suspensionMin: 0.08,
      suspensionMax: 0.34,
      suspensionFreq: 2.3,
      suspensionDamp: 0.75,
      maxSteerRad: 0.62,
      maxTorque: 360,
      maxRpm: 5800,
      diffRatio: 4.1,
      maxBrakeTorque: 1200,
      maxHandBrakeTorque: 2200,
      longFriction: 1.55,
      latFriction: 1.45,
      wheels: [
        { x: 0.0, y: 0.42, z: 1.11, steerable: true, driven: false, handBrake: false }, // Single centered front wheel
        { x: -0.66, y: 0.42, z: -0.94, steerable: false, driven: true, handBrake: true }, // Rear left
        { x: 0.66, y: 0.42, z: -0.94, steerable: false, driven: true, handBrake: true }, // Rear right
      ],
      gearRatios: [3.2, 2.0, 1.35, 1.0],
      reverseRatios: [-3.0],
    };
  }
  if (body === 'motorcycle') {
    return {
      body,
      isMotorcycle: true,
      wheelCount: 2,
      chassisHalfExtents: [0.24, 0.48, 0.92],
      chassisOffsetY: 0.72,
      comOffsetY: -0.35,
      mass: 240,
      wheelRadius: 0.34,
      wheelWidth: 0.14,
      suspensionMin: 0.08,
      suspensionMax: 0.32,
      suspensionFreq: 2.6,
      suspensionDamp: 0.85,
      maxSteerRad: 0.52,
      maxTorque: 210,
      maxRpm: 8800,
      diffRatio: 3.8,
      maxBrakeTorque: 650,
      maxHandBrakeTorque: 850,
      longFriction: 1.75,
      latFriction: 1.7,
      wheels: [
        { x: 0.0, y: 0.46, z: 0.78, steerable: true, driven: false, handBrake: false },
        { x: 0.0, y: 0.46, z: -0.76, steerable: false, driven: true, handBrake: true },
      ],
      gearRatios: [2.8, 1.9, 1.4, 1.1, 0.88],
      reverseRatios: [-2.2],
    };
  }
  if (body === 'scooter') {
    return {
      body,
      isMotorcycle: true,
      wheelCount: 2,
      chassisHalfExtents: [0.24, 0.46, 0.84],
      chassisOffsetY: 0.66,
      comOffsetY: -0.36,
      mass: 165,
      wheelRadius: 0.24,
      wheelWidth: 0.12,
      suspensionMin: 0.06,
      suspensionMax: 0.26,
      suspensionFreq: 2.6,
      suspensionDamp: 0.85,
      maxSteerRad: 0.56,
      maxTorque: 125,
      maxRpm: 7200,
      diffRatio: 4.4,
      maxBrakeTorque: 480,
      maxHandBrakeTorque: 650,
      longFriction: 1.65,
      latFriction: 1.6,
      wheels: [
        { x: 0.0, y: 0.36, z: 0.68, steerable: true, driven: false, handBrake: false },
        { x: 0.0, y: 0.36, z: -0.66, steerable: false, driven: true, handBrake: true },
      ],
      gearRatios: [3.2, 2.0, 1.35, 0.95],
      reverseRatios: [-2.4],
    };
  }
  if (body === 'truck') {
    return {
      body,
      isMotorcycle: false,
      wheelCount: 4,
      chassisHalfExtents: [1.18, 1.25, 3.25],
      chassisOffsetY: 1.55,
      comOffsetY: -0.95,
      mass: 4800,
      wheelRadius: 0.52,
      wheelWidth: 0.32,
      suspensionMin: 0.14,
      suspensionMax: 0.46,
      suspensionFreq: 1.7,
      suspensionDamp: 0.8,
      maxSteerRad: 0.48,
      maxTorque: 2100,
      maxRpm: 4200,
      diffRatio: 4.3,
      maxBrakeTorque: 7500,
      maxHandBrakeTorque: 9500,
      longFriction: 1.55,
      latFriction: 1.45,
      wheels: [
        { x: -1.04, y: 0.68, z: 2.15, steerable: true, driven: false, handBrake: false },
        { x: 1.04, y: 0.68, z: 2.15, steerable: true, driven: false, handBrake: false },
        { x: -1.04, y: 0.68, z: -1.95, steerable: false, driven: true, handBrake: true },
        { x: 1.04, y: 0.68, z: -1.95, steerable: false, driven: true, handBrake: true },
      ],
      gearRatios: [3.6, 2.25, 1.5, 1.08, 0.82],
      reverseRatios: [-3.2],
    };
  }
  if (body === 'bus') {
    return {
      body,
      isMotorcycle: false,
      wheelCount: 4,
      chassisHalfExtents: [1.22, 1.35, 3.95],
      chassisOffsetY: 1.65,
      comOffsetY: -1.05,
      mass: 6200,
      wheelRadius: 0.52,
      wheelWidth: 0.32,
      suspensionMin: 0.14,
      suspensionMax: 0.46,
      suspensionFreq: 1.65,
      suspensionDamp: 0.85,
      maxSteerRad: 0.46,
      maxTorque: 2500,
      maxRpm: 3800,
      diffRatio: 4.5,
      maxBrakeTorque: 9200,
      maxHandBrakeTorque: 11000,
      longFriction: 1.5,
      latFriction: 1.4,
      wheels: [
        { x: -1.06, y: 0.68, z: 2.65, steerable: true, driven: false, handBrake: false },
        { x: 1.06, y: 0.68, z: 2.65, steerable: true, driven: false, handBrake: false },
        { x: -1.06, y: 0.68, z: -2.45, steerable: false, driven: true, handBrake: true },
        { x: 1.06, y: 0.68, z: -2.45, steerable: false, driven: true, handBrake: true },
      ],
      gearRatios: [3.6, 2.3, 1.52, 1.1, 0.84],
      reverseRatios: [-3.2],
    };
  }
  if (body === 'tractor') {
    return {
      body,
      isMotorcycle: false,
      wheelCount: 4,
      chassisHalfExtents: [0.95, 0.9, 1.65],
      chassisOffsetY: 1.18,
      comOffsetY: -0.68,
      mass: 2400,
      wheelRadius: 0.52,
      wheelWidth: 0.36,
      suspensionMin: 0.1,
      suspensionMax: 0.36,
      suspensionFreq: 2.0,
      suspensionDamp: 0.85,
      maxSteerRad: 0.58,
      maxTorque: 1350,
      maxRpm: 3600,
      diffRatio: 4.8,
      maxBrakeTorque: 4200,
      maxHandBrakeTorque: 5200,
      longFriction: 1.8,
      latFriction: 1.65,
      wheels: [
        { x: -0.78, y: 0.68, z: 1.12, steerable: true, driven: false, handBrake: false },
        { x: 0.78, y: 0.68, z: 1.12, steerable: true, driven: false, handBrake: false },
        { x: -0.92, y: 0.68, z: -1.02, steerable: false, driven: true, handBrake: true },
        { x: 0.92, y: 0.68, z: -1.02, steerable: false, driven: true, handBrake: true },
      ],
      gearRatios: [4.0, 2.6, 1.7, 1.15],
      reverseRatios: [-3.5],
    };
  }
  if (body === 'suv') {
    return {
      body,
      isMotorcycle: false,
      wheelCount: 4,
      chassisHalfExtents: [0.98, 0.72, 2.15],
      chassisOffsetY: 0.96,
      comOffsetY: -0.52,
      mass: 2100,
      wheelRadius: 0.42,
      wheelWidth: 0.28,
      suspensionMin: 0.12,
      suspensionMax: 0.44,
      suspensionFreq: 1.95,
      suspensionDamp: 0.72,
      maxSteerRad: 0.5,
      maxTorque: 840,
      maxRpm: 6400,
      diffRatio: 3.7,
      maxBrakeTorque: 3400,
      maxHandBrakeTorque: 4600,
      longFriction: 1.68,
      latFriction: 1.58,
      wheels: [
        { x: -0.88, y: 0.56, z: 1.38, steerable: true, driven: true, handBrake: false },
        { x: 0.88, y: 0.56, z: 1.38, steerable: true, driven: true, handBrake: false },
        { x: -0.88, y: 0.56, z: -1.36, steerable: false, driven: true, handBrake: true },
        { x: 0.88, y: 0.56, z: -1.36, steerable: false, driven: true, handBrake: true },
      ],
      gearRatios: [3.2, 2.1, 1.48, 1.1, 0.86],
      reverseRatios: [-3.0],
    };
  }
  if (body === 'muscle') {
    return {
      body,
      isMotorcycle: false,
      wheelCount: 4,
      chassisHalfExtents: [0.96, 0.55, 2.25],
      chassisOffsetY: 0.76,
      comOffsetY: -0.44,
      mass: 1680,
      wheelRadius: 0.36,
      wheelWidth: 0.28,
      suspensionMin: 0.08,
      suspensionMax: 0.36,
      suspensionFreq: 2.15,
      suspensionDamp: 0.72,
      maxSteerRad: 0.5,
      maxTorque: 880,
      maxRpm: 7200,
      diffRatio: 3.45,
      maxBrakeTorque: 3200,
      maxHandBrakeTorque: 4200,
      longFriction: 1.65,
      latFriction: 1.45,
      wheels: [
        { x: -0.88, y: 0.5, z: 1.42, steerable: true, driven: false, handBrake: false },
        { x: 0.88, y: 0.5, z: 1.42, steerable: true, driven: false, handBrake: false },
        { x: -0.88, y: 0.5, z: -1.42, steerable: false, driven: true, handBrake: true },
        { x: 0.88, y: 0.5, z: -1.42, steerable: false, driven: true, handBrake: true },
      ],
      gearRatios: [3.1, 2.05, 1.42, 1.05, 0.82],
      reverseRatios: [-2.9],
    };
  }
  if (body === 'formula') {
    return {
      body,
      isMotorcycle: false,
      wheelCount: 4,
      chassisHalfExtents: [0.92, 0.4, 2.2],
      chassisOffsetY: 0.56,
      comOffsetY: -0.34,
      mass: 820,
      wheelRadius: 0.34,
      wheelWidth: 0.34,
      suspensionMin: 0.05,
      suspensionMax: 0.24,
      suspensionFreq: 3.2,
      suspensionDamp: 0.8,
      maxSteerRad: 0.46,
      maxTorque: 640,
      maxRpm: 11000,
      diffRatio: 3.6,
      maxBrakeTorque: 2600,
      maxHandBrakeTorque: 3400,
      longFriction: 2.05,
      latFriction: 2.15,
      wheels: [
        { x: -0.88, y: 0.44, z: 1.48, steerable: true, driven: false, handBrake: false },
        { x: 0.88, y: 0.44, z: 1.48, steerable: true, driven: false, handBrake: false },
        { x: -0.88, y: 0.44, z: -1.42, steerable: false, driven: true, handBrake: true },
        { x: 0.88, y: 0.44, z: -1.42, steerable: false, driven: true, handBrake: true },
      ],
      gearRatios: [2.9, 2.0, 1.48, 1.15, 0.92, 0.76],
      reverseRatios: [-2.6],
    };
  }
  if (body === 'supra_mk5') {
    return {
      body,
      isMotorcycle: false,
      wheelCount: 4,
      chassisHalfExtents: [0.93, 0.5, 2.15],
      chassisOffsetY: 0.7,
      comOffsetY: -0.44,
      mass: 1540,
      wheelRadius: 0.35,
      wheelWidth: 0.28,
      suspensionMin: 0.06,
      suspensionMax: 0.3,
      suspensionFreq: 2.45,
      suspensionDamp: 0.76,
      maxSteerRad: 0.54,
      maxTorque: 790,
      maxRpm: 7600,
      diffRatio: 3.35,
      maxBrakeTorque: 3350,
      maxHandBrakeTorque: 4400,
      longFriction: 1.78,
      latFriction: 1.62,
      wheels: [
        { x: -0.86, y: 0.48, z: 1.32, steerable: true, driven: false, handBrake: false },
        { x: 0.86, y: 0.48, z: 1.32, steerable: true, driven: false, handBrake: false },
        { x: -0.89, y: 0.48, z: -1.28, steerable: false, driven: true, handBrake: true },
        { x: 0.89, y: 0.48, z: -1.28, steerable: false, driven: true, handBrake: true },
      ],
      gearRatios: [3.2, 2.14, 1.54, 1.16, 0.92, 0.74],
      reverseRatios: [-2.85],
    };
  }
  if (body === 'bmw_m4_csl') {
    return {
      body,
      isMotorcycle: false,
      wheelCount: 4,
      chassisHalfExtents: [0.95, 0.52, 2.26],
      chassisOffsetY: 0.72,
      comOffsetY: -0.46,
      mass: 1625,
      wheelRadius: 0.36,
      wheelWidth: 0.3,
      suspensionMin: 0.06,
      suspensionMax: 0.28,
      suspensionFreq: 2.7,
      suspensionDamp: 0.8,
      maxSteerRad: 0.52,
      maxTorque: 840,
      maxRpm: 8000,
      diffRatio: 3.45,
      maxBrakeTorque: 3750,
      maxHandBrakeTorque: 4500,
      longFriction: 1.92,
      latFriction: 1.88,
      wheels: [
        { x: -0.89, y: 0.49, z: 1.44, steerable: true, driven: false, handBrake: false },
        { x: 0.89, y: 0.49, z: 1.44, steerable: true, driven: false, handBrake: false },
        { x: -0.91, y: 0.49, z: -1.42, steerable: false, driven: true, handBrake: true },
        { x: 0.91, y: 0.49, z: -1.42, steerable: false, driven: true, handBrake: true },
      ],
      gearRatios: [3.15, 2.1, 1.52, 1.14, 0.9, 0.72],
      reverseRatios: [-2.8],
    };
  }
  // Default: 'coupe' (Bharat GT) — balanced 4-wheel sports coupe
  return {
    body: 'coupe',
    isMotorcycle: false,
    wheelCount: 4,
    chassisHalfExtents: [0.94, 0.54, 2.12],
    chassisOffsetY: 0.74,
    comOffsetY: -0.44,
    mass: 1450,
    wheelRadius: 0.35,
    wheelWidth: 0.26,
    suspensionMin: 0.08,
    suspensionMax: 0.36,
    suspensionFreq: 2.25,
    suspensionDamp: 0.72,
    maxSteerRad: 0.5,
    maxTorque: 720,
    maxRpm: 7600,
    diffRatio: 3.55,
    maxBrakeTorque: 2900,
    maxHandBrakeTorque: 3800,
    longFriction: 1.75,
    latFriction: 1.72,
    wheels: [
      { x: -0.84, y: 0.48, z: 1.38, steerable: true, driven: true, handBrake: false },
      { x: 0.84, y: 0.48, z: 1.38, steerable: true, driven: true, handBrake: false },
      { x: -0.84, y: 0.48, z: -1.36, steerable: false, driven: true, handBrake: true },
      { x: 0.84, y: 0.48, z: -1.36, steerable: false, driven: true, handBrake: true },
    ],
    gearRatios: [3.15, 2.05, 1.42, 1.06, 0.82],
    reverseRatios: [-2.9],
  };
}

export interface JoltVehicleState {
  prevPos: THREE.Vector3;
  currPos: THREE.Vector3;
  prevQuat: THREE.Quaternion;
  currQuat: THREE.Quaternion;
  speedMs: number;
  forwardSpeedMs: number;
  rpm: number;
  gear: number;
  wheelAngles: number[];
  wheelSteerAngles: number[];
}

export interface JoltCharacterState {
  prevPos: THREE.Vector3;
  currPos: THREE.Vector3;
  yaw: number;
  grounded: boolean;
  speedMs: number;
}

export interface JoltTuningOverrides {
  torqueMult: number;     // from engine tuning + admin speed multiplier
  gripMult: number;       // from tires/aero/spoiler + admin handling multiplier
  brakeMult: number;      // from tires/spoiler
  boostMult: number;      // from nitro tuning + admin speed multiplier
  steerMult: number;      // from handling multiplier
  maxRpmMult: number;     // from engine tuning
}

export const DEFAULT_JOLT_TUNING: JoltTuningOverrides = {
  torqueMult: 1,
  gripMult: 1,
  brakeMult: 1,
  boostMult: 1,
  steerMult: 1,
  maxRpmMult: 1,
};

/**
 * Full JoltPhysics.js (WASM) world owning:
 * - Static HeightFieldShape terrain matching Three.js Terrain3D identically
 * - Static MeshShape road/kerb/footpath surface
 * - Static BoxShape & CapsuleShape world colliders (buildings, shops, poles, trees, arches, bridge piers)
 * - Parked vehicle static BoxShapes (toggled on enter/exit)
 * - Active dynamic vehicle using WheeledVehicleController (cars/trucks/bus/tractor/3-wheel auto)
 *   or MotorcycleController (motorcycles & scooters)
 * - On-foot CharacterVirtual with stair-stepping over kerbs/footpaths
 * - Fixed 60 Hz simulation accumulator with transform interpolation
 * - Adaptive tuning (garage upgrades + /admin multipliers), wet-road grip, and quality step budget
 */
export class JoltPhysicsWorld {
  public readonly Jolt: JoltModule;
  public readonly joltInterface: InstanceType<JoltModule['JoltInterface']>;
  public readonly physicsSystem: InstanceType<JoltModule['PhysicsSystem']>;
  public readonly bodyInterface: InstanceType<JoltModule['BodyInterface']>;

  private staticBodyIDs: InstanceType<JoltModule['BodyID']>[] = [];
  private parkedBodies = new Map<string, InstanceType<JoltModule['BodyID']>>();
  private builderPropBodies = new Map<string, InstanceType<JoltModule['BodyID']>[]>();

  // Active vehicle constraint & controller
  private vehicleBodyID: InstanceType<JoltModule['BodyID']> | null = null;
  private vehicleConstraint: InstanceType<JoltModule['VehicleConstraint']> | null = null;
  private vehicleStepListener: InstanceType<JoltModule['VehicleConstraintStepListener']> | null = null;
  private vehicleController: InstanceType<JoltModule['WheeledVehicleController']> | null = null;
  private vehicleSpec: VehiclePhysicsSpec | null = null;
  private vehicleTuning: JoltTuningOverrides = { ...DEFAULT_JOLT_TUNING };
  private vehicleCollisionTester: InstanceType<JoltModule['VehicleCollisionTester']> | null = null;
  public vehicleState: JoltVehicleState | null = null;

  // On-foot CharacterVirtual
  private character: InstanceType<JoltModule['CharacterVirtual']> | null = null;
  private characterUpdateSettings: InstanceType<JoltModule['ExtendedUpdateSettings']>;
  private charBpFilter: InstanceType<JoltModule['DefaultBroadPhaseLayerFilter']>;
  private charObjFilter: InstanceType<JoltModule['DefaultObjectLayerFilter']>;
  private charBodyFilter: InstanceType<JoltModule['BodyFilter']>;
  private charShapeFilter: InstanceType<JoltModule['ShapeFilter']>;
  private gravityVec: InstanceType<JoltModule['Vec3']>;
  private tmpVec3: InstanceType<JoltModule['Vec3']>;
  private tmpRVec3: InstanceType<JoltModule['RVec3']>;
  private tmpQuat: InstanceType<JoltModule['Quat']>;
  private _tmpThreeQuat = new THREE.Quaternion();
  private _tmpThreeVec = new THREE.Vector3();
  private _tmpFwdVec = new THREE.Vector3();
  public characterState: JoltCharacterState = {
    prevPos: new THREE.Vector3(),
    currPos: new THREE.Vector3(),
    yaw: 0,
    grounded: true,
    speedMs: 0,
  };

  // Fixed 60 Hz accumulator & adaptive quality / weather settings
  public readonly fixedDt = 1 / 60;
  private accumulator = 0;
  private collisionSteps = 1;
  private maxSubSteps = 4;
  private wetGripFactor = 1.0; // 1.0 dry -> 0.68 heavy monsoon
  private appliedWetGrip = 1.0;

  // Frame-rate-independent smoothed driver inputs
  private inputForward = 0;
  private inputRight = 0;
  private inputBrake = 0;
  private inputHandBrake = 0;
  private inputBoost = false;
  private smoothedSteer = 0;
  private upsideDownTimer = 0;
  private _tmpUpVec = new THREE.Vector3();

  constructor(Jolt: JoltModule) {
    this.Jolt = Jolt;

    // Layer & collision filter tables
    const bpLayerInterface = new Jolt.BroadPhaseLayerInterfaceTable(NUM_OBJECT_LAYERS, NUM_BP_LAYERS);
    const bpStatic = new Jolt.BroadPhaseLayer(BP_STATIC);
    const bpMoving = new Jolt.BroadPhaseLayer(BP_MOVING);
    bpLayerInterface.MapObjectToBroadPhaseLayer(LAYER_STATIC, bpStatic);
    bpLayerInterface.MapObjectToBroadPhaseLayer(LAYER_VEHICLE, bpMoving);
    bpLayerInterface.MapObjectToBroadPhaseLayer(LAYER_CHARACTER, bpMoving);
    bpLayerInterface.MapObjectToBroadPhaseLayer(LAYER_DYNAMIC, bpMoving);
    Jolt.destroy(bpStatic);
    Jolt.destroy(bpMoving);

    const objectLayerPairFilter = new Jolt.ObjectLayerPairFilterTable(NUM_OBJECT_LAYERS);
    objectLayerPairFilter.EnableCollision(LAYER_STATIC, LAYER_VEHICLE);
    objectLayerPairFilter.EnableCollision(LAYER_STATIC, LAYER_CHARACTER);
    objectLayerPairFilter.EnableCollision(LAYER_STATIC, LAYER_DYNAMIC);
    objectLayerPairFilter.EnableCollision(LAYER_VEHICLE, LAYER_VEHICLE);
    objectLayerPairFilter.EnableCollision(LAYER_VEHICLE, LAYER_CHARACTER);
    objectLayerPairFilter.EnableCollision(LAYER_VEHICLE, LAYER_DYNAMIC);
    objectLayerPairFilter.EnableCollision(LAYER_CHARACTER, LAYER_DYNAMIC);
    objectLayerPairFilter.EnableCollision(LAYER_DYNAMIC, LAYER_DYNAMIC);

    const objectVsBpFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(
      bpLayerInterface,
      NUM_BP_LAYERS,
      objectLayerPairFilter,
      NUM_OBJECT_LAYERS,
    );

    const settings = new Jolt.JoltSettings();
    settings.mMaxBodies = 4096;
    settings.mMaxBodyPairs = 4096;
    settings.mMaxContactConstraints = 4096;
    settings.mBroadPhaseLayerInterface = bpLayerInterface;
    settings.mObjectLayerPairFilter = objectLayerPairFilter;
    settings.mObjectVsBroadPhaseLayerFilter = objectVsBpFilter;

    this.joltInterface = new Jolt.JoltInterface(settings);
    Jolt.destroy(settings);

    this.physicsSystem = this.joltInterface.GetPhysicsSystem();
    this.bodyInterface = this.physicsSystem.GetBodyInterface();

    // Strong downward gravity (-12.5 feels crisp and arcade-responsive in driving games)
    this.gravityVec = new Jolt.Vec3(0, -12.5, 0);
    this.physicsSystem.SetGravity(this.gravityVec);

    this.tmpVec3 = new Jolt.Vec3(0, 0, 0);
    this.tmpRVec3 = new Jolt.RVec3(0, 0, 0);
    this.tmpQuat = new Jolt.Quat(0, 0, 0, 1);

    this.characterUpdateSettings = new Jolt.ExtendedUpdateSettings();
    this.characterUpdateSettings.mStickToFloorStepDown.Set(0, -0.5, 0);
    this.characterUpdateSettings.mWalkStairsStepUp.Set(0, 0.38, 0);
    this.characterUpdateSettings.mWalkStairsMinStepForward = 0.08;
    this.characterUpdateSettings.mWalkStairsStepForwardTest = 0.16;

    this.charBpFilter = new Jolt.DefaultBroadPhaseLayerFilter(
      this.joltInterface.GetObjectVsBroadPhaseLayerFilter(),
      LAYER_CHARACTER,
    );
    this.charObjFilter = new Jolt.DefaultObjectLayerFilter(
      this.joltInterface.GetObjectLayerPairFilter(),
      LAYER_CHARACTER,
    );
    this.charBodyFilter = new Jolt.BodyFilter();
    this.charShapeFilter = new Jolt.ShapeFilter();
  }

  /**
   * Populate Jolt with static HeightFieldShape terrain, static MeshShape road ribbon,
   * and static BoxShape / CapsuleShape world colliders.
   */
  public loadWorld(
    heightField: WorldHeightField,
    roadDeckGeo: THREE.BufferGeometry,
    colliders: WorldCollider[],
  ): void {
    this.clearWorldBodies();
    const Jolt = this.Jolt;
    const identityQuat = new Jolt.Quat(0, 0, 0, 1);

    // 1. Static HeightFieldShape terrain (exact same height samples as Terrain3D)
    const hfSettings = new Jolt.HeightFieldShapeSettings();
    hfSettings.mSampleCount = heightField.sampleCount;
    hfSettings.mBlockSize = 2;
    hfSettings.mOffset.Set(heightField.offsetX, 0, heightField.offsetZ);
    hfSettings.mScale.Set(heightField.scaleX, 1, heightField.scaleZ);
    const totalSamples = heightField.samples.length;
    hfSettings.mHeightSamples.reserve(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      hfSettings.mHeightSamples.push_back(heightField.samples[i]);
    }
    const hfResult = hfSettings.Create();
    if (hfResult.IsValid()) {
      const hfBodySettings = new Jolt.BodyCreationSettings(
        hfResult.Get(),
        new Jolt.RVec3(0, 0, 0),
        identityQuat,
        Jolt.EMotionType_Static,
        LAYER_STATIC,
      );
      hfBodySettings.mFriction = 0.85;
      const bodyId = this.bodyInterface.CreateAndAddBody(hfBodySettings, Jolt.EActivation_DontActivate);
      this.staticBodyIDs.push(bodyId);
      Jolt.destroy(hfBodySettings);
    }
    Jolt.destroy(hfSettings);

    // 2. Static MeshShape for the banked road, raised kerbs, footpaths & elevated bridges
    const posAttr = roadDeckGeo.attributes.position as THREE.BufferAttribute;
    const idxAttr = roadDeckGeo.index;
    if (posAttr && idxAttr) {
      const triList = new Jolt.TriangleList();
      const v0 = new Jolt.Vec3(0, 0, 0);
      const v1 = new Jolt.Vec3(0, 0, 0);
      const v2 = new Jolt.Vec3(0, 0, 0);
      const triCount = Math.floor(idxAttr.count / 3);
      triList.reserve(triCount);
      for (let t = 0; t < triCount; t++) {
        const i0 = idxAttr.getX(t * 3);
        const i1 = idxAttr.getX(t * 3 + 1);
        const i2 = idxAttr.getX(t * 3 + 2);
        const x0 = posAttr.getX(i0), y0 = posAttr.getY(i0), z0 = posAttr.getZ(i0);
        const x1 = posAttr.getX(i1), y1 = posAttr.getY(i1), z1 = posAttr.getZ(i1);
        const x2 = posAttr.getX(i2), y2 = posAttr.getY(i2), z2 = posAttr.getZ(i2);
        v0.Set(x0, y0, z0);
        v1.Set(x1, y1, z1);
        v2.Set(x2, y2, z2);
        const e1x = x1 - x0; const e1z = z1 - z0;
        const e2x = x2 - x0; const e2z = z2 - z0;
        const ny = e1z * e2x - e1x * e2z;
        const tri = ny >= 0 ? new Jolt.Triangle(v0, v1, v2) : new Jolt.Triangle(v0, v2, v1);
        triList.push_back(tri);
        Jolt.destroy(tri);
      }
      Jolt.destroy(v0); Jolt.destroy(v1); Jolt.destroy(v2);

      const meshSettings = new Jolt.MeshShapeSettings(triList);
      meshSettings.mActiveEdgeCosThresholdAngle = 0.996;
      const meshResult = meshSettings.Create();
      if (meshResult.IsValid()) {
        const roadBodySettings = new Jolt.BodyCreationSettings(
          meshResult.Get(),
          new Jolt.RVec3(0, 0, 0),
          identityQuat,
          Jolt.EMotionType_Static,
          LAYER_STATIC,
        );
        roadBodySettings.mFriction = 0.95;
        roadBodySettings.mRestitution = 0.0;
        const bodyId = this.bodyInterface.CreateAndAddBody(roadBodySettings, Jolt.EActivation_DontActivate);
        this.staticBodyIDs.push(bodyId);
        Jolt.destroy(roadBodySettings);
      }
      Jolt.destroy(meshSettings);
      Jolt.destroy(triList);
    }

    // 3. Static BoxShape (buildings, shops, walls, barriers, bridge piers, arches, stalls)
    //    and CapsuleShape (tree trunks & poles)
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      const height = Math.max(0.5, c.maxY - c.minY);
      const halfH = height * 0.5;
      const centerY = c.minY + halfH;
      const yaw = Math.atan2(c.sinY, c.cosY);
      const isCapsule = c.kind === 'pole' || c.kind === 'tree';

      let shapeSettings:
        | InstanceType<JoltModule['CapsuleShapeSettings']>
        | InstanceType<JoltModule['BoxShapeSettings']>;

      if (isCapsule) {
        const radius = Math.max(0.18, Math.min(c.halfW, c.halfD));
        const cylHalf = Math.max(0.1, halfH - radius);
        shapeSettings = new Jolt.CapsuleShapeSettings(cylHalf, radius);
      } else {
        const boxHalf = new Jolt.Vec3(Math.max(0.1, c.halfW), halfH, Math.max(0.1, c.halfD));
        shapeSettings = new Jolt.BoxShapeSettings(boxHalf, 0.04);
        Jolt.destroy(boxHalf);
      }

      const sr = shapeSettings.Create();
      if (sr.IsValid()) {
        const q = new Jolt.Quat(0, Math.sin(yaw * 0.5), 0, Math.cos(yaw * 0.5));
        const pos = new Jolt.RVec3(c.cx, centerY, c.cz);
        const bs = new Jolt.BodyCreationSettings(sr.Get(), pos, q, Jolt.EMotionType_Static, LAYER_STATIC);
        bs.mFriction = 0.28;
        bs.mRestitution = 0.05;
        const bodyId = this.bodyInterface.CreateAndAddBody(bs, Jolt.EActivation_DontActivate);
        this.staticBodyIDs.push(bodyId);
        Jolt.destroy(bs);
        Jolt.destroy(pos);
        Jolt.destroy(q);
      }
      Jolt.destroy(shapeSettings);
    }

    Jolt.destroy(identityQuat);
    this.physicsSystem.OptimizeBroadPhase();
  }

  /** Register a static oriented box collider for a parked vehicle */
  public addParkedVehicle(id: string, body: BodyStyle, x: number, y: number, z: number, heading: number): void {
    this.removeParkedVehicle(id);
    const Jolt = this.Jolt;
    const spec = getVehiclePhysicsSpec(body);
    const [hx, hy, hz] = spec.chassisHalfExtents;
    const boxHalf = new Jolt.Vec3(hx, hy, hz);
    const boxSettings = new Jolt.BoxShapeSettings(boxHalf, 0.05);
    Jolt.destroy(boxHalf);
    const sr = boxSettings.Create();
    if (sr.IsValid()) {
      const q = new Jolt.Quat(0, Math.sin(heading * 0.5), 0, Math.cos(heading * 0.5));
      const pos = new Jolt.RVec3(x, y + spec.chassisOffsetY, z);
      const bs = new Jolt.BodyCreationSettings(sr.Get(), pos, q, Jolt.EMotionType_Static, LAYER_VEHICLE);
      bs.mFriction = 0.5;
      const bid = this.bodyInterface.CreateAndAddBody(bs, Jolt.EActivation_DontActivate);
      this.parkedBodies.set(id, bid);
      Jolt.destroy(bs);
      Jolt.destroy(pos);
      Jolt.destroy(q);
    }
    Jolt.destroy(boxSettings);
  }

  public removeParkedVehicle(id: string): void {
    const bid = this.parkedBodies.get(id);
    if (!bid) return;
    this.bodyInterface.RemoveBody(bid);
    this.bodyInterface.DestroyBody(bid);
    this.parkedBodies.delete(id);
  }

  /** Add static JoltPhysics colliders for a player-placed world prop (supports tilted ramps, 2-pillar arches & capsules) */
  public addBuilderProp(id: string, kind: BuilderPropKind, x: number, y: number, z: number, yaw: number): void {
    this.removeBuilderProp(id);
    const meta = BUILDER_PROP_MAP.get(kind);
    if (!meta) return;
    const Jolt = this.Jolt;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const ids: InstanceType<JoltModule['BodyID']>[] = [];

    for (const c of meta.colliders) {
      const wx = x + c.ox * cosY + c.oz * sinY;
      const wz = z - c.ox * sinY + c.oz * cosY;
      const wy = y + c.oy;

      let shapeSettings:
        | InstanceType<JoltModule['BoxShapeSettings']>
        | InstanceType<JoltModule['CapsuleShapeSettings']>;

      if (c.kind === 'capsule') {
        shapeSettings = new Jolt.CapsuleShapeSettings(c.hy, c.hx);
      } else {
        const half = new Jolt.Vec3(c.hx, c.hy, c.hz);
        shapeSettings = new Jolt.BoxShapeSettings(half, 0.04);
        Jolt.destroy(half);
      }

      const sr = shapeSettings.Create();
      if (sr.IsValid()) {
        // Combine prop yaw with optional ramp pitch around local X axis
        const pitch = c.pitch ?? 0;
        this._tmpThreeQuat.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
        const q = new Jolt.Quat(
          this._tmpThreeQuat.x,
          this._tmpThreeQuat.y,
          this._tmpThreeQuat.z,
          this._tmpThreeQuat.w,
        );
        const pos = new Jolt.RVec3(wx, wy, wz);
        const bs = new Jolt.BodyCreationSettings(sr.Get(), pos, q, Jolt.EMotionType_Static, LAYER_STATIC);
        bs.mFriction = c.kind === 'ramp' ? 0.92 : 0.35;
        bs.mRestitution = 0.04;
        const bid = this.bodyInterface.CreateAndAddBody(bs, Jolt.EActivation_DontActivate);
        ids.push(bid);
        Jolt.destroy(bs);
        Jolt.destroy(pos);
        Jolt.destroy(q);
      }
      Jolt.destroy(shapeSettings);
    }

    if (ids.length > 0) {
      this.builderPropBodies.set(id, ids);
    }
  }

  public removeBuilderProp(id: string): void {
    const ids = this.builderPropBodies.get(id);
    if (!ids) return;
    for (const bid of ids) {
      this.bodyInterface.RemoveBody(bid);
      this.bodyInterface.DestroyBody(bid);
    }
    this.builderPropBodies.delete(id);
  }

  public clearBuilderProps(): void {
    for (const ids of this.builderPropBodies.values()) {
      for (const bid of ids) {
        this.bodyInterface.RemoveBody(bid);
        this.bodyInterface.DestroyBody(bid);
      }
    }
    this.builderPropBodies.clear();
  }

  /** Adapt Jolt solver budget to GraphicsQuality so mobile holds >= 30 FPS */
  public setQualityBudget(quality: 'low' | 'medium' | 'high' | 'ultra'): void {
    if (quality === 'low') {
      this.collisionSteps = 1;
      this.maxSubSteps = 2;
    } else if (quality === 'medium') {
      this.collisionSteps = 1;
      this.maxSubSteps = 3;
    } else if (quality === 'high') {
      this.collisionSteps = 2;
      this.maxSubSteps = 4;
    } else {
      this.collisionSteps = 2;
      this.maxSubSteps = 5;
    }
  }

  /** Adapt tire friction curves live as monsoon rain intensity changes (0 = dry, 1 = heavy rain) */
  public setRainIntensity(rainIntensity: number): void {
    const r = Math.max(0, Math.min(1, rainIntensity));
    this.wetGripFactor = 1.0 - r * 0.3; // 1.0 dry -> 0.70 heavy monsoon
    if (!this.vehicleConstraint || !this.vehicleSpec) return;
    if (Math.abs(this.wetGripFactor - this.appliedWetGrip) < 0.04) return;
    this.appliedWetGrip = this.wetGripFactor;

    const totalGrip = this.vehicleTuning.gripMult * this.wetGripFactor;
    const count = this.vehicleSpec.wheels.length;
    for (let i = 0; i < count; i++) {
      const ws = this.Jolt.castObject(
        this.vehicleConstraint.GetWheel(i).GetSettings(),
        this.Jolt.WheelSettingsWV,
      );
      ws.mLongitudinalFriction.Clear();
      ws.mLongitudinalFriction.AddPoint(0.0, 0.0);
      ws.mLongitudinalFriction.AddPoint(0.08, this.vehicleSpec.longFriction * totalGrip);
      ws.mLongitudinalFriction.AddPoint(0.25, this.vehicleSpec.longFriction * 0.92 * totalGrip);
      ws.mLongitudinalFriction.AddPoint(1.0, this.vehicleSpec.longFriction * 0.72 * totalGrip);

      ws.mLateralFriction.Clear();
      ws.mLateralFriction.AddPoint(0.0, 0.0);
      ws.mLateralFriction.AddPoint(4.0, this.vehicleSpec.latFriction * totalGrip);
      ws.mLateralFriction.AddPoint(20.0, this.vehicleSpec.latFriction * 0.85 * totalGrip);
    }
  }

  /** Spawn or swap the active player vehicle controller in Jolt with Garage & /admin tuning overrides */
  public spawnVehicle(
    body: BodyStyle,
    x: number,
    y: number,
    z: number,
    heading: number,
    tuning?: Partial<JoltTuningOverrides>,
  ): void {
    this.destroyActiveVehicle();
    const Jolt = this.Jolt;
    const spec = getVehiclePhysicsSpec(body);
    this.vehicleSpec = spec;
    this.vehicleTuning = {
      torqueMult: tuning?.torqueMult ?? 1,
      gripMult: tuning?.gripMult ?? 1,
      brakeMult: tuning?.brakeMult ?? 1,
      boostMult: tuning?.boostMult ?? 1,
      steerMult: tuning?.steerMult ?? 1,
      maxRpmMult: tuning?.maxRpmMult ?? 1,
    };
    this.appliedWetGrip = this.wetGripFactor;
    const effectiveGrip = this.vehicleTuning.gripMult * this.wetGripFactor;

    const [hx, hy, hz] = spec.chassisHalfExtents;
    const boxHalf = new Jolt.Vec3(hx, hy, hz);
    const boxSettings = new Jolt.BoxShapeSettings(boxHalf, 0.06);
    Jolt.destroy(boxHalf);

    // OffsetCenterOfMass keeps vehicles stable and grounded during spirited cornering.
    // Note: comSettings holds a RefConst<ShapeSettings> to boxSettings (refcount = 1),
    // so destroying comSettings after Create() releases boxSettings automatically.
    const comOffset = new Jolt.Vec3(0, spec.comOffsetY, 0);
    const comSettings = new Jolt.OffsetCenterOfMassShapeSettings(comOffset, boxSettings);
    Jolt.destroy(comOffset);

    const shapeRes = comSettings.Create();
    Jolt.destroy(comSettings);
    if (!shapeRes.IsValid()) return;

    const q = new Jolt.Quat(0, Math.sin(heading * 0.5), 0, Math.cos(heading * 0.5));
    const spawnPos = new Jolt.RVec3(x, y + spec.chassisOffsetY + 0.18, z);

    const bodySettings = new Jolt.BodyCreationSettings(
      shapeRes.Get(),
      spawnPos,
      q,
      Jolt.EMotionType_Dynamic,
      LAYER_VEHICLE,
    );
    bodySettings.mOverrideMassProperties = Jolt.EOverrideMassProperties_CalculateInertia;
    bodySettings.mMassPropertiesOverride.mMass = spec.mass;
    bodySettings.mFriction = 0.4;
    bodySettings.mRestitution = 0.05;
    bodySettings.mLinearDamping = 0.04;
    bodySettings.mAngularDamping = 0.18;
    bodySettings.mAllowSleeping = false;

    const vehicleBody = this.bodyInterface.CreateBody(bodySettings);
    this.vehicleBodyID = vehicleBody.GetID();
    this.bodyInterface.AddBody(this.vehicleBodyID, Jolt.EActivation_Activate);
    Jolt.destroy(bodySettings);
    Jolt.destroy(spawnPos);
    Jolt.destroy(q);

    // Build VehicleConstraint with WheeledVehicleController or MotorcycleController
    const vcSettings = new Jolt.VehicleConstraintSettings();
    vcSettings.mUp.Set(0, 1, 0);
    vcSettings.mForward.Set(0, 0, 1);
    vcSettings.mMaxPitchRollAngle = spec.isMotorcycle ? THREE.MathUtils.degToRad(58) : THREE.MathUtils.degToRad(48);

    const drivenIndices: number[] = [];
    for (let i = 0; i < spec.wheels.length; i++) {
      const w = spec.wheels[i];
      const ws = new Jolt.WheelSettingsWV();
      ws.mPosition.Set(w.x, w.y - spec.chassisOffsetY, w.z);
      ws.mSuspensionDirection.Set(0, -1, 0);
      ws.mSteeringAxis.Set(0, 1, 0);
      ws.mWheelUp.Set(0, 1, 0);
      ws.mWheelForward.Set(0, 0, 1);
      ws.mSuspensionMinLength = spec.suspensionMin;
      ws.mSuspensionMaxLength = spec.suspensionMax;
      ws.mSuspensionSpring.mMode = Jolt.ESpringMode_FrequencyAndDamping;
      ws.mSuspensionSpring.mFrequency = spec.suspensionFreq;
      ws.mSuspensionSpring.mDamping = spec.suspensionDamp;
      ws.mRadius = spec.wheelRadius;
      ws.mWidth = spec.wheelWidth;
      ws.mMaxSteerAngle = w.steerable ? Math.min(0.76, spec.maxSteerRad * this.vehicleTuning.steerMult) : 0;
      ws.mMaxBrakeTorque = spec.maxBrakeTorque * this.vehicleTuning.brakeMult;
      ws.mMaxHandBrakeTorque = w.handBrake ? spec.maxHandBrakeTorque * this.vehicleTuning.brakeMult : 0;

      // Friction curves (slip vs grip coefficient), adapted to Garage upgrades + live weather rain
      ws.mLongitudinalFriction.Clear();
      ws.mLongitudinalFriction.AddPoint(0.0, 0.0);
      ws.mLongitudinalFriction.AddPoint(0.08, spec.longFriction * effectiveGrip);
      ws.mLongitudinalFriction.AddPoint(0.25, spec.longFriction * 0.92 * effectiveGrip);
      ws.mLongitudinalFriction.AddPoint(1.0, spec.longFriction * 0.72 * effectiveGrip);

      ws.mLateralFriction.Clear();
      ws.mLateralFriction.AddPoint(0.0, 0.0);
      ws.mLateralFriction.AddPoint(4.0, spec.latFriction * effectiveGrip);
      ws.mLateralFriction.AddPoint(20.0, spec.latFriction * 0.85 * effectiveGrip);

      vcSettings.mWheels.push_back(ws);
      if (w.driven) drivenIndices.push(i);
    }

    // Anti-roll bar on 4-wheel vehicles and rear axle of 3-wheel auto
    if (spec.wheelCount === 4) {
      const arbFront = new Jolt.VehicleAntiRollBar();
      arbFront.mLeftWheel = 0;
      arbFront.mRightWheel = 1;
      arbFront.mStiffness = spec.mass * 0.95;
      vcSettings.mAntiRollBars.push_back(arbFront);

      const arbRear = new Jolt.VehicleAntiRollBar();
      arbRear.mLeftWheel = 2;
      arbRear.mRightWheel = 3;
      arbRear.mStiffness = spec.mass * 0.95;
      vcSettings.mAntiRollBars.push_back(arbRear);
    } else if (spec.wheelCount === 3) {
      const arbRear = new Jolt.VehicleAntiRollBar();
      arbRear.mLeftWheel = 1;
      arbRear.mRightWheel = 2;
      arbRear.mStiffness = spec.mass * 1.4;
      vcSettings.mAntiRollBars.push_back(arbRear);
    }

    // Controller settings: MotorcycleController for 2-wheelers, WheeledVehicleController for cars/trucks/auto
    const ctrlSettings = spec.isMotorcycle
      ? new Jolt.MotorcycleControllerSettings()
      : new Jolt.WheeledVehicleControllerSettings();

    ctrlSettings.mEngine.mMaxTorque = spec.maxTorque * this.vehicleTuning.torqueMult;
    ctrlSettings.mEngine.mMinRPM = 1000;
    ctrlSettings.mEngine.mMaxRPM = spec.maxRpm * this.vehicleTuning.maxRpmMult;
    ctrlSettings.mEngine.mInertia = spec.isMotorcycle ? 0.25 : 0.5;
    ctrlSettings.mEngine.mAngularDamping = 0.2;

    ctrlSettings.mTransmission.mMode = Jolt.ETransmissionMode_Auto;
    ctrlSettings.mTransmission.mGearRatios.clear();
    for (const r of spec.gearRatios) ctrlSettings.mTransmission.mGearRatios.push_back(r);
    ctrlSettings.mTransmission.mReverseGearRatios.clear();
    for (const r of spec.reverseRatios) ctrlSettings.mTransmission.mReverseGearRatios.push_back(r);
    ctrlSettings.mTransmission.mSwitchTime = 0.1;
    ctrlSettings.mTransmission.mClutchReleaseTime = 0.09;
    ctrlSettings.mTransmission.mSwitchLatency = 0.06;
    ctrlSettings.mTransmission.mShiftUpRPM = spec.maxRpm * 0.82;
    ctrlSettings.mTransmission.mShiftDownRPM = spec.maxRpm * 0.34;
    ctrlSettings.mTransmission.mClutchStrength = 16;

    if (spec.isMotorcycle) {
      const mc = ctrlSettings as InstanceType<JoltModule['MotorcycleControllerSettings']>;
      mc.mMaxLeanAngle = THREE.MathUtils.degToRad(34);
      mc.mLeanSpringConstant = 4800;
      mc.mLeanSpringDamping = 920;
      mc.mLeanSpringIntegrationCoefficient = 0.0;
      mc.mLeanSmoothingFactor = 0.78;

      const diff = new Jolt.VehicleDifferentialSettings();
      diff.mLeftWheel = 1;
      diff.mRightWheel = -1;
      diff.mDifferentialRatio = spec.diffRatio;
      diff.mEngineTorqueRatio = 1.0;
      mc.mDifferentials.push_back(diff);
    } else if (spec.wheelCount === 3) {
      // 3-wheel auto rickshaw: single rear differential connecting wheel 1 (RL) & wheel 2 (RR)
      const diff = new Jolt.VehicleDifferentialSettings();
      diff.mLeftWheel = 1;
      diff.mRightWheel = 2;
      diff.mDifferentialRatio = spec.diffRatio;
      diff.mEngineTorqueRatio = 1.0;
      ctrlSettings.mDifferentials.push_back(diff);
    } else {
      const frontDriven = drivenIndices.includes(0) && drivenIndices.includes(1);
      const rearDriven = drivenIndices.includes(2) && drivenIndices.includes(3);
      if (frontDriven && rearDriven) {
        const dF = new Jolt.VehicleDifferentialSettings();
        dF.mLeftWheel = 0; dF.mRightWheel = 1; dF.mDifferentialRatio = spec.diffRatio; dF.mEngineTorqueRatio = 0.45;
        ctrlSettings.mDifferentials.push_back(dF);
        const dR = new Jolt.VehicleDifferentialSettings();
        dR.mLeftWheel = 2; dR.mRightWheel = 3; dR.mDifferentialRatio = spec.diffRatio; dR.mEngineTorqueRatio = 0.55;
        ctrlSettings.mDifferentials.push_back(dR);
      } else if (rearDriven) {
        const dR = new Jolt.VehicleDifferentialSettings();
        dR.mLeftWheel = 2; dR.mRightWheel = 3; dR.mDifferentialRatio = spec.diffRatio; dR.mEngineTorqueRatio = 1.0;
        ctrlSettings.mDifferentials.push_back(dR);
      } else {
        const dF = new Jolt.VehicleDifferentialSettings();
        dF.mLeftWheel = 0; dF.mRightWheel = 1; dF.mDifferentialRatio = spec.diffRatio; dF.mEngineTorqueRatio = 1.0;
        ctrlSettings.mDifferentials.push_back(dF);
      }
    }

    vcSettings.mController = ctrlSettings;

    const constraint = new Jolt.VehicleConstraint(vehicleBody, vcSettings);
    this.vehicleCollisionTester = new Jolt.VehicleCollisionTesterCastCylinder(LAYER_VEHICLE, 0.05);
    constraint.SetVehicleCollisionTester(this.vehicleCollisionTester);

    this.physicsSystem.AddConstraint(constraint);
    const stepListener = new Jolt.VehicleConstraintStepListener(constraint);
    this.physicsSystem.AddStepListener(stepListener);

    this.vehicleConstraint = constraint;
    this.vehicleStepListener = stepListener;
    this.vehicleController = Jolt.castObject(constraint.GetController(), Jolt.WheeledVehicleController);

    Jolt.destroy(vcSettings);

    const startPos = new THREE.Vector3(x, y, z);
    const startQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    this.vehicleState = {
      prevPos: startPos.clone(),
      currPos: startPos.clone(),
      prevQuat: startQuat.clone(),
      currQuat: startQuat.clone(),
      speedMs: 0,
      forwardSpeedMs: 0,
      rpm: 1000,
      gear: 1,
      wheelAngles: new Array(spec.wheels.length).fill(0),
      wheelSteerAngles: new Array(spec.wheels.length).fill(0),
    };
  }

  public setVehicleInput(forward: number, right: number, brake: number, handBrake: number, boost: boolean): void {
    this.inputForward = forward;
    this.inputRight = right;
    this.inputBrake = brake;
    this.inputHandBrake = handBrake;
    this.inputBoost = boost;
    if (!this.vehicleController || !this.vehicleBodyID) return;
    if (forward !== 0 || brake > 0 || handBrake > 0) {
      this.bodyInterface.ActivateBody(this.vehicleBodyID);
    }
  }

  /** Apply smooth physical push-out and velocity slide response from moving traffic, cows, or remote players */
  public applyExternalCollision(
    pushX: number,
    pushZ: number,
    nx: number,
    nz: number,
    dampFactor = 0.86,
  ): number {
    if (!this.vehicleBodyID || !this.vehicleState) return 0;
    const p = this.bodyInterface.GetPosition(this.vehicleBodyID);
    const q = this.bodyInterface.GetRotation(this.vehicleBodyID);
    const lv = this.bodyInterface.GetLinearVelocity(this.vehicleBodyID);
    const vx = lv.GetX();
    const vy = lv.GetY();
    const vz = lv.GetZ();
    const vn = vx * nx + vz * nz;

    this.tmpRVec3.Set(p.GetX() + pushX, p.GetY(), p.GetZ() + pushZ);
    this.bodyInterface.SetPositionAndRotation(this.vehicleBodyID, this.tmpRVec3, q, this.Jolt.EActivation_Activate);

    let impactSpeed = 0;
    if (vn < 0) {
      impactSpeed = Math.abs(vn);
      const outVx = (vx - nx * vn * 1.12) * dampFactor;
      const outVz = (vz - nz * vn * 1.12) * dampFactor;
      this.tmpVec3.Set(outVx, vy, outVz);
      this.bodyInterface.SetLinearVelocity(this.vehicleBodyID, this.tmpVec3);
    }
    this.vehicleState.currPos.x += pushX;
    this.vehicleState.currPos.z += pushZ;
    this.vehicleState.prevPos.x += pushX;
    this.vehicleState.prevPos.z += pushZ;
    return impactSpeed;
  }

  /** Apply vertical bump impulse for speed breakers */
  public applyVerticalBump(upVelocityDelta: number, dragFactor = 1.0): void {
    if (!this.vehicleBodyID) return;
    const lv = this.bodyInterface.GetLinearVelocity(this.vehicleBodyID);
    this.tmpVec3.Set(lv.GetX() * dragFactor, Math.min(4.2, lv.GetY() + upVelocityDelta), lv.GetZ() * dragFactor);
    this.bodyInterface.SetLinearVelocity(this.vehicleBodyID, this.tmpVec3);
    this.bodyInterface.ActivateBody(this.vehicleBodyID);
  }

  /** Check if vehicle is upside down or stuck sideways on a slope */
  public isVehicleFlipped(): boolean {
    return this.upsideDownTimer > 1.1;
  }

  public teleportVehicle(x: number, y: number, z: number, heading: number): void {
    if (!this.vehicleBodyID || !this.vehicleSpec || !this.vehicleState) return;
    const Jolt = this.Jolt;
    this.tmpRVec3.Set(x, y + this.vehicleSpec.chassisOffsetY + 0.2, z);
    const q = new Jolt.Quat(0, Math.sin(heading * 0.5), 0, Math.cos(heading * 0.5));
    this.bodyInterface.SetPositionAndRotation(this.vehicleBodyID, this.tmpRVec3, q, Jolt.EActivation_Activate);
    this.tmpVec3.Set(0, 0, 0);
    this.bodyInterface.SetLinearAndAngularVelocity(this.vehicleBodyID, this.tmpVec3, this.tmpVec3);
    Jolt.destroy(q);

    this.vehicleState.prevPos.set(x, y, z);
    this.vehicleState.currPos.set(x, y, z);
    this.vehicleState.prevQuat.set(0, Math.sin(heading * 0.5), 0, Math.cos(heading * 0.5));
    this.vehicleState.currQuat.copy(this.vehicleState.prevQuat);
    this.vehicleState.speedMs = 0;
    this.vehicleState.forwardSpeedMs = 0;
  }

  public destroyActiveVehicle(): void {
    if (this.vehicleStepListener) {
      this.physicsSystem.RemoveStepListener(this.vehicleStepListener);
      this.vehicleStepListener = null;
    }
    if (this.vehicleConstraint) {
      this.physicsSystem.RemoveConstraint(this.vehicleConstraint);
      this.vehicleConstraint = null;
    }
    if (this.vehicleBodyID) {
      this.bodyInterface.RemoveBody(this.vehicleBodyID);
      this.bodyInterface.DestroyBody(this.vehicleBodyID);
      this.vehicleBodyID = null;
    }
    this.vehicleController = null;
    this.vehicleCollisionTester = null;
    this.vehicleSpec = null;
    this.vehicleState = null;
  }

  public hasCharacter(): boolean {
    return this.character !== null;
  }

  /** Create or reposition the on-foot CharacterVirtual capsule */
  public ensureCharacter(x: number, y: number, z: number, yaw: number): void {
    const Jolt = this.Jolt;
    if (!this.character) {
      const capsule = new Jolt.CapsuleShapeSettings(0.55, 0.34);
      const res = capsule.Create();
      Jolt.destroy(capsule);
      if (!res.IsValid()) return;

      const settings = new Jolt.CharacterVirtualSettings();
      settings.mShape = res.Get();
      settings.mShapeOffset.Set(0, 0.89, 0); // feet rest directly at position.y
      settings.mMass = 72;
      settings.mMaxSlopeAngle = THREE.MathUtils.degToRad(46);
      settings.mSupportingVolume = new Jolt.Plane(new Jolt.Vec3(0, 1, 0), -0.34);
      settings.mUp.Set(0, 1, 0);

      const pos = new Jolt.RVec3(x, y + 0.08, z);
      const q = new Jolt.Quat(0, Math.sin(yaw * 0.5), 0, Math.cos(yaw * 0.5));
      this.character = new Jolt.CharacterVirtual(settings, pos, q, this.physicsSystem);
      Jolt.destroy(settings);
      Jolt.destroy(pos);
      Jolt.destroy(q);
    } else {
      this.tmpRVec3.Set(x, y + 0.08, z);
      this.character.SetPosition(this.tmpRVec3);
      this.tmpVec3.Set(0, 0, 0);
      this.character.SetLinearVelocity(this.tmpVec3);
    }
    this.characterState.prevPos.set(x, y, z);
    this.characterState.currPos.set(x, y, z);
    this.characterState.yaw = yaw;
    this.characterState.speedMs = 0;
  }

  /**
   * Fixed 60 Hz physics step with accumulator. Returns interpolation alpha in [0, 1].
   */
  public step(
    dt: number,
    characterMode: boolean,
    charMoveX: number,
    charMoveZ: number,
    charJump: boolean,
  ): number {
    this.accumulator = Math.min(this.accumulator + Math.min(dt, 0.05), this.fixedDt * this.maxSubSteps);

    while (this.accumulator >= this.fixedDt) {
      this.accumulator -= this.fixedDt;

      // Save previous transforms before physics step
      if (this.vehicleState) {
        this.vehicleState.prevPos.copy(this.vehicleState.currPos);
        this.vehicleState.prevQuat.copy(this.vehicleState.currQuat);
      }
      if (this.character) {
        this.characterState.prevPos.copy(this.characterState.currPos);
      }

      // Apply speed-sensitive steering, fixed-rate boost & aerodynamic downforce inside the 60Hz tick
      if (!characterMode && this.vehicleController && this.vehicleBodyID && this.vehicleSpec && this.vehicleState) {
        const speedAbs = Math.abs(this.vehicleState.forwardSpeedMs);
        const speedNorm = Math.min(1, speedAbs / 52);
        const steerScale = this.inputHandBrake > 0.5
          ? 0.92 - speedNorm * 0.22
          : 1.0 - speedNorm * 0.44;
        const targetSteer = this.inputRight * steerScale;
        const steerRate = Math.abs(targetSteer) > Math.abs(this.smoothedSteer) ? 9.5 : 13.0;
        this.smoothedSteer += (targetSteer - this.smoothedSteer) * Math.min(1, steerRate * this.fixedDt);
        this.vehicleController.SetDriverInput(this.inputForward, this.smoothedSteer, this.inputBrake, this.inputHandBrake);

        // Frame-rate-independent Nitro boost impulse
        if (this.inputBoost && this.inputForward > 0.1) {
          const q = this.bodyInterface.GetRotation(this.vehicleBodyID);
          this._tmpThreeQuat.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
          this._tmpFwdVec.set(0, 0, 1).applyQuaternion(this._tmpThreeQuat);
          const mag = this.vehicleSpec.mass * 0.22 * this.vehicleTuning.boostMult;
          this.tmpVec3.Set(this._tmpFwdVec.x * mag, 0, this._tmpFwdVec.z * mag);
          this.bodyInterface.AddImpulse(this.vehicleBodyID, this.tmpVec3);
        }

        // Aerodynamic downforce keeps cars planted over highway crests & bridge ramps
        if (speedAbs > 16 && !this.vehicleSpec.isMotorcycle) {
          const aeroCoeff =
            this.vehicleSpec.body === 'formula'
              ? 0.58
              : this.vehicleSpec.body === 'bmw_m4_csl'
                ? 0.42
                : this.vehicleSpec.body === 'supra_mk5'
                  ? 0.36
                  : this.vehicleSpec.body === 'coupe' || this.vehicleSpec.body === 'muscle'
                    ? 0.32
                    : 0.18;
          const downImpulse = -Math.min(this.vehicleSpec.mass * 1.4, aeroCoeff * speedAbs * speedAbs) * this.fixedDt;
          this.tmpVec3.Set(0, downImpulse, 0);
          this.bodyInterface.AddImpulse(this.vehicleBodyID, this.tmpVec3);
        }
      }

      // Advance Jolt physics world by exactly 1/60s with quality-adapted collision substeps
      this.joltInterface.Step(this.fixedDt, this.collisionSteps);

      // Update CharacterVirtual inside fixed 60Hz tick
      if (characterMode && this.character) {
        this.character.UpdateGroundVelocity();
        const vel = this.character.GetLinearVelocity();
        const groundState = this.character.GetGroundState();
        const grounded = groundState === this.Jolt.EGroundState_OnGround;
        let vy = vel.GetY();
        if (grounded) {
          vy = charJump ? 5.6 : Math.max(-0.5, vy);
        } else {
          vy += -14.0 * this.fixedDt;
        }
        this.tmpVec3.Set(charMoveX, vy, charMoveZ);
        this.character.SetLinearVelocity(this.tmpVec3);

        this.character.ExtendedUpdate(
          this.fixedDt,
          this.gravityVec,
          this.characterUpdateSettings,
          this.charBpFilter,
          this.charObjFilter,
          this.charBodyFilter,
          this.charShapeFilter,
          this.joltInterface.GetTempAllocator(),
        );

        const cp = this.character.GetPosition();
        this.characterState.currPos.set(cp.GetX(), cp.GetY(), cp.GetZ());
        this.characterState.grounded = this.character.GetGroundState() === this.Jolt.EGroundState_OnGround;
        this.characterState.speedMs = Math.hypot(charMoveX, charMoveZ);
      }

      // Pull active vehicle chassis & wheel transforms from Jolt
      if (this.vehicleBodyID && this.vehicleSpec && this.vehicleState && this.vehicleConstraint && this.vehicleController) {
        const p = this.bodyInterface.GetPosition(this.vehicleBodyID);
        const q = this.bodyInterface.GetRotation(this.vehicleBodyID);
        const lv = this.bodyInterface.GetLinearVelocity(this.vehicleBodyID);

        const quat = this.vehicleState.currQuat.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
        // Convert chassis center back to ground-aligned visual rig origin (subtract rotated chassisOffsetY)
        this._tmpThreeVec.set(0, this.vehicleSpec.chassisOffsetY, 0).applyQuaternion(quat);
        this.vehicleState.currPos.set(
          p.GetX() - this._tmpThreeVec.x,
          p.GetY() - this._tmpThreeVec.y,
          p.GetZ() - this._tmpThreeVec.z,
        );

        this._tmpFwdVec.set(0, 0, 1).applyQuaternion(quat);
        this.vehicleState.speedMs = Math.hypot(lv.GetX(), lv.GetY(), lv.GetZ());
        this.vehicleState.forwardSpeedMs =
          lv.GetX() * this._tmpFwdVec.x + lv.GetY() * this._tmpFwdVec.y + lv.GetZ() * this._tmpFwdVec.z;
        this.vehicleState.rpm = this.vehicleController.GetEngine().GetCurrentRPM();
        this.vehicleState.gear = Math.max(1, this.vehicleController.GetTransmission().GetCurrentGear());

        for (let i = 0; i < this.vehicleSpec.wheels.length; i++) {
          const wh = this.vehicleConstraint.GetWheel(i);
          this.vehicleState.wheelAngles[i] = wh.GetRotationAngle();
          this.vehicleState.wheelSteerAngles[i] = wh.GetSteerAngle();
        }

        // Auto-recover flipped vehicle after ~1.1s so the player never stays stuck upside down
        this._tmpUpVec.set(0, 1, 0).applyQuaternion(quat);
        if (this._tmpUpVec.y < 0.25) {
          this.upsideDownTimer += this.fixedDt;
          if (this.upsideDownTimer > 1.15) {
            this.upsideDownTimer = 0;
            const fwdYaw = Math.atan2(this._tmpFwdVec.x, this._tmpFwdVec.z);
            this.teleportVehicle(
              this.vehicleState.currPos.x,
              this.vehicleState.currPos.y + 0.55,
              this.vehicleState.currPos.z,
              fwdYaw,
            );
          }
        } else {
          this.upsideDownTimer = Math.max(0, this.upsideDownTimer - this.fixedDt * 2);
        }
      }
    }

    return Math.max(0, Math.min(1, this.accumulator / this.fixedDt));
  }

  private clearWorldBodies(): void {
    this.destroyActiveVehicle();
    this.clearBuilderProps();
    for (const bid of this.parkedBodies.values()) {
      this.bodyInterface.RemoveBody(bid);
      this.bodyInterface.DestroyBody(bid);
    }
    this.parkedBodies.clear();
    for (const bid of this.staticBodyIDs) {
      this.bodyInterface.RemoveBody(bid);
      this.bodyInterface.DestroyBody(bid);
    }
    this.staticBodyIDs = [];
  }

  public dispose(): void {
    this.clearWorldBodies();
    const Jolt = this.Jolt;
    if (this.character) {
      Jolt.destroy(this.character);
      this.character = null;
    }
    Jolt.destroy(this.characterUpdateSettings);
    Jolt.destroy(this.charBpFilter);
    Jolt.destroy(this.charObjFilter);
    Jolt.destroy(this.charBodyFilter);
    Jolt.destroy(this.charShapeFilter);
    Jolt.destroy(this.gravityVec);
    Jolt.destroy(this.tmpVec3);
    Jolt.destroy(this.tmpRVec3);
    Jolt.destroy(this.tmpQuat);
    Jolt.destroy(this.joltInterface);
  }
}
