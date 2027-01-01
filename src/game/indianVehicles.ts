import * as THREE from 'three';
import { sampleBankedRoadY, type TrackDef } from '../shared/tracks.ts';
import type { GraphicsQuality } from '../shared/types.ts';
import { getQualityProfile } from './graphicsConfig.ts';
import { createHornOkPleaseTexture } from './indianTextures.ts';
import { createContactShadowTexture } from './textures.ts';
import type { TrafficSignalState } from './indianCity.ts';
import type { CowEntity } from './indianLife.ts';
import { buildAuthenticAutoRickshaw } from './autoRickshawBuilder.ts';
import { buildAuthenticIndianScooter } from './scooterBuilder.ts';
import {
  instantiateVehicleGlb,
  loadVehicleGlbPrototype,
  type GlbVehicleCategory,
} from './npcAndVehicleGlb.ts';
import type { VehicleHazard } from './indianLife.ts';
import type { PedestrianHazard } from './livingCitySimulation.ts';

export type IndianVehicleKind =
  | 'auto'
  | 'erickshaw'
  | 'scooter'
  | 'motorcycle'
  | 'car'
  | 'bus'
  | 'truck'
  | 'tractor'
  | 'cyclerickshaw';

let sharedHornOkTex: THREE.CanvasTexture | null = null;
function getHornOkTex(maxAniso = 4): THREE.CanvasTexture {
  if (!sharedHornOkTex) {
    sharedHornOkTex = createHornOkPleaseTexture(maxAniso);
  }
  return sharedHornOkTex;
}

let sharedShadowGeo: THREE.PlaneGeometry | null = null;
let sharedShadowMat: THREE.MeshBasicMaterial | null = null;
function getSharedVehicleShadow(): { geo: THREE.PlaneGeometry; mat: THREE.MeshBasicMaterial } {
  if (!sharedShadowGeo || !sharedShadowMat) {
    sharedShadowGeo = new THREE.PlaneGeometry(1, 1);
    sharedShadowGeo.rotateX(-Math.PI / 2);
    const tex = createContactShadowTexture();
    sharedShadowMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
  }
  return { geo: sharedShadowGeo, mat: sharedShadowMat };
}

export interface IndianVehicleMesh {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  frontSteerPivots?: THREE.Object3D[];
  headlightMats: THREE.MeshStandardMaterial[];
  brakeMats: THREE.MeshStandardMaterial[];
  halfLength: number;
  halfWidth: number;
  dispose: () => void;
}

export function buildIndianVehicle(
  kind: IndianVehicleKind,
  opts?: {
    primaryColor?: string;
    accentColor?: string;
    maxAniso?: number;
  },
): IndianVehicleMesh {
  if (kind === 'auto') {
    const auto = buildAuthenticAutoRickshaw(opts);
    // Grounded contact shadow sized to exact 3-wheel footprint
    const sh = getSharedVehicleShadow();
    const shadow = new THREE.Mesh(sh.geo, sh.mat);
    shadow.scale.set(auto.halfWidth * 2.25, 1, auto.halfLength * 2.15);
    shadow.position.y = 0.02;
    auto.group.add(shadow);
    return auto;
  }

  if (kind === 'scooter') {
    const scooter = buildAuthenticIndianScooter(opts);
    const sh = getSharedVehicleShadow();
    const shadow = new THREE.Mesh(sh.geo, sh.mat);
    shadow.scale.set(scooter.halfWidth * 2.55, 1, scooter.halfLength * 2.25);
    shadow.position.y = 0.02;
    scooter.group.add(shadow);
    return scooter;
  }

  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const headlightMats: THREE.MeshStandardMaterial[] = [];
  const brakeMats: THREE.MeshStandardMaterial[] = [];
  const disposables: { dispose: () => void }[] = [];

  const mkMat = (color: THREE.ColorRepresentation, rough = 0.55, metal = 0.15) => {
    // Balanced automotive clearcoat on painted panels while keeping matte cloth/tyres standard
    const m = rough <= 0.48 && metal >= 0.1
      ? new THREE.MeshPhysicalMaterial({
          color,
          roughness: 0.35,
          metalness: 0.3,
          clearcoat: 0.5,
          clearcoatRoughness: 0.2,
          envMapIntensity: 0.55,
        })
      : new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    disposables.push(m);
    return m;
  };
  const mkBox = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    disposables.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z);
    // Only main vehicle body shells cast real shadows (tiny bulbs/bars/mirrors rely on contact shadow disc)
    m.castShadow = w * d >= 0.9 && h >= 0.4;
    m.receiveShadow = true;
    return m;
  };
  const mkWheel = (rad: number, width: number, x: number, y: number, z: number, rimColor = 0xd1d5db) => {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    const tGeo = new THREE.CylinderGeometry(rad, rad, width, 12);
    tGeo.rotateZ(Math.PI / 2);
    const rGeo = new THREE.CylinderGeometry(rad * 0.56, rad * 0.56, width + 0.02, 8);
    rGeo.rotateZ(Math.PI / 2);
    disposables.push(tGeo, rGeo);
    wg.add(new THREE.Mesh(tGeo, tyreMat), new THREE.Mesh(rGeo, mkMat(rimColor, 0.3, 0.7)));
    group.add(wg);
    wheels.push(wg);
    return wg;
  };

  const tyreMat = mkMat(0x16181d, 0.9, 0.05);
  const darkMat = mkMat(0x1f242c, 0.65, 0.25);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f1d2e,
    roughness: 0.08,
    metalness: 0.12,
    clearcoat: 0.65,
    clearcoatRoughness: 0.08,
    reflectivity: 0.8,
    transparent: true,
    opacity: 0.78,
    envMapIntensity: 0.85,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: 0xffe4a0,
    emissiveIntensity: 2.4,
    toneMapped: false,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xef4444,
    emissiveIntensity: 1.75,
    toneMapped: false,
  });
  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9e0e8,
    roughness: 0.16,
    metalness: 0.92,
    envMapIntensity: 0.85,
  });
  disposables.push(glassMat, headMat, brakeMat, chromeMat);
  headlightMats.push(headMat);
  brakeMats.push(brakeMat);

  let halfLength = 2.0;
  let halfWidth = 0.95;

  if (kind === 'erickshaw') {
    const teal = mkMat(opts?.primaryColor || '#0D9488', 0.4, 0.2);
    const white = mkMat(opts?.accentColor || '#F8FAFC', 0.45, 0.1);
    group.add(
      mkBox(1.32, 0.48, 2.55, teal, 0, 0.55, 0),
      mkBox(1.32, 0.12, 2.45, white, 0, 1.88, -0.05), // flat canopy roof
      mkBox(1.22, 0.54, 0.08, glassMat, 0, 1.38, 1.05),
      mkBox(0.06, 1.18, 0.06, chromeMat, -0.6, 1.28, 1.02),
      mkBox(0.06, 1.18, 0.06, chromeMat, 0.6, 1.28, 1.02),
      mkBox(0.06, 1.18, 0.06, chromeMat, -0.6, 1.28, -1.16),
      mkBox(0.06, 1.18, 0.06, chromeMat, 0.6, 1.28, -1.16),
      mkBox(1.18, 0.34, 0.62, darkMat, 0, 0.92, -0.78),
      mkBox(0.22, 0.16, 0.08, headMat, 0, 0.88, 1.3),
      mkBox(0.2, 0.1, 0.06, brakeMat, -0.45, 0.7, -1.28),
      mkBox(0.2, 0.1, 0.06, brakeMat, 0.45, 0.7, -1.28),
    );
    mkWheel(0.28, 0.12, 0, 0.28, 1.05);
    mkWheel(0.28, 0.14, -0.64, 0.28, -0.92);
    mkWheel(0.28, 0.14, 0.64, 0.28, -0.92);
    halfLength = 1.45;
    halfWidth = 0.78;
  } else if (kind === 'motorcycle') {
    const tank = mkMat(opts?.primaryColor || '#DC2626', 0.22, 0.65);
    const jacket = mkMat(opts?.accentColor || '#1E293B', 0.65, 0.1);
    const helm = mkMat('#F8FAFC', 0.18, 0.3);
    group.add(
      mkBox(0.32, 0.36, 1.25, darkMat, 0, 0.52, -0.05), // engine/frame
      mkBox(0.42, 0.32, 0.72, tank, 0, 0.88, 0.26), // sculpted fuel tank
      mkBox(0.3, 0.16, 0.78, darkMat, 0, 0.78, -0.45), // seat
      mkBox(0.08, 0.58, 0.08, chromeMat, -0.14, 0.66, 0.74), // fork L
      mkBox(0.08, 0.58, 0.08, chromeMat, 0.14, 0.66, 0.74), // fork R
      mkBox(0.76, 0.08, 0.1, darkMat, 0, 1.02, 0.68), // handlebar
      mkBox(0.22, 0.2, 0.1, headMat, 0, 0.92, 0.88), // headlight
      mkBox(0.18, 0.1, 0.08, brakeMat, 0, 0.8, -0.92), // tail light
      mkBox(0.12, 0.12, 0.72, chromeMat, 0.24, 0.38, -0.55), // exhaust pipe
      // Sporty leaning rider
      mkBox(0.4, 0.56, 0.28, jacket, 0, 1.22, -0.12),
      mkBox(0.28, 0.26, 0.3, helm, 0, 1.62, 0.02),
      mkBox(0.24, 0.1, 0.08, darkMat, 0, 1.6, 0.16), // visor
    );
    mkWheel(0.34, 0.14, 0, 0.34, 0.86, 0x334155);
    mkWheel(0.34, 0.18, 0, 0.34, -0.82, 0x334155);
    halfLength = 1.25;
    halfWidth = 0.5;
  } else if (kind === 'bus') {
    const paint = mkMat(opts?.primaryColor || '#B91C1C', 0.42, 0.2);
    const stripe = mkMat(opts?.accentColor || '#FACC15', 0.45, 0.1);
    group.add(
      mkBox(2.55, 2.75, 9.6, paint, 0, 1.9, 0),
      mkBox(2.58, 0.45, 9.64, stripe, 0, 1.48, 0),
      mkBox(2.42, 0.95, 0.12, glassMat, 0, 2.42, 4.78), // front windshield
      mkBox(2.58, 0.86, 8.2, glassMat, 0, 2.42, -0.15), // side windows band
      mkBox(2.2, 0.25, 6.2, darkMat, 0, 3.4, -0.4), // roof rack
      mkBox(1.8, 0.32, 0.12, headMat, 0, 3.05, 4.79), // route board glow
      mkBox(0.38, 0.22, 0.1, headMat, -0.9, 0.95, 4.82),
      mkBox(0.38, 0.22, 0.1, headMat, 0.9, 0.95, 4.82),
      mkBox(0.32, 0.32, 0.08, brakeMat, -0.95, 1.05, -4.82),
      mkBox(0.32, 0.32, 0.08, brakeMat, 0.95, 1.05, -4.82),
    );
    for (const wz of [3.1, -2.9]) {
      mkWheel(0.56, 0.34, -1.2, 0.56, wz, 0x334155);
      mkWheel(0.56, 0.34, 1.2, 0.56, wz, 0x334155);
    }
    halfLength = 5.0;
    halfWidth = 1.4;
  } else if (kind === 'truck') {
    // Iconic Painted Indian Goods Truck with "Horn OK Please" back art!
    const cabCol = mkMat(opts?.primaryColor || '#F59E0B', 0.35, 0.25);
    const cargoCol = mkMat(opts?.accentColor || '#0F766E', 0.55, 0.15);
    const redTrim = mkMat('#DC2626', 0.45, 0.2);
    const hornOkMat = new THREE.MeshStandardMaterial({
      map: getHornOkTex(opts?.maxAniso ?? 4),
      roughness: 0.42,
      emissive: 0x2a1400,
      emissiveIntensity: 0.22,
    });
    disposables.push(hornOkMat);

    group.add(
      // Chassis frame
      mkBox(2.2, 0.38, 7.6, darkMat, 0, 0.72, -0.2),
      // Decorated cab with iconic tall crown
      mkBox(2.42, 2.05, 2.35, cabCol, 0, 1.88, 2.55),
      mkBox(2.46, 0.65, 1.15, redTrim, 0, 3.16, 2.85), // painted cab crown
      mkBox(2.24, 0.78, 0.12, glassMat, 0, 2.28, 3.72), // windshield
      mkBox(2.48, 0.22, 0.24, chromeMat, 0, 0.88, 3.84), // bumper
      // Tall painted wooden cargo box
      mkBox(2.48, 2.45, 5.2, cargoCol, 0, 2.15, -1.35),
      mkBox(2.54, 0.24, 5.26, redTrim, 0, 3.25, -1.35),
      mkBox(2.54, 0.24, 5.26, cabCol, 0, 1.12, -1.35),
      // Headlights & taillights
      mkBox(0.36, 0.22, 0.1, headMat, -0.84, 1.18, 3.76),
      mkBox(0.36, 0.22, 0.1, headMat, 0.84, 1.18, 3.76),
      mkBox(0.34, 0.24, 0.08, brakeMat, -0.88, 1.1, -3.98),
      mkBox(0.34, 0.24, 0.08, brakeMat, 0.88, 1.1, -3.98),
    );
    // "HORN OK PLEASE" rear board facing chasing drivers!
    const backGeo = new THREE.PlaneGeometry(2.38, 1.78);
    disposables.push(backGeo);
    const backArt = new THREE.Mesh(backGeo, hornOkMat);
    backArt.position.set(0, 2.2, -3.98);
    backArt.rotation.y = Math.PI;
    group.add(backArt);

    mkWheel(0.56, 0.34, -1.16, 0.56, 2.55, 0x991b1b);
    mkWheel(0.56, 0.34, 1.16, 0.56, 2.55, 0x991b1b);
    mkWheel(0.56, 0.38, -1.16, 0.56, -1.85, 0x991b1b);
    mkWheel(0.56, 0.38, 1.16, 0.56, -1.85, 0x991b1b);
    mkWheel(0.56, 0.38, -1.16, 0.56, -3.1, 0x991b1b);
    mkWheel(0.56, 0.38, 1.16, 0.56, -3.1, 0x991b1b);
    halfLength = 4.1;
    halfWidth = 1.38;
  } else if (kind === 'tractor') {
    const red = mkMat(opts?.primaryColor || '#DC2626', 0.42, 0.25);
    const yellow = mkMat(0xfacc15, 0.4, 0.2);
    group.add(
      mkBox(1.15, 0.92, 2.15, red, 0, 1.25, 0.72), // hood
      mkBox(1.55, 0.35, 1.9, darkMat, 0, 0.8, -0.35), // chassis
      mkBox(0.75, 0.55, 0.65, darkMat, 0, 1.35, -0.85), // seat
      mkBox(0.1, 1.3, 0.1, darkMat, 0.48, 2.15, 0.68), // exhaust stack
      mkBox(0.24, 0.22, 0.08, headMat, -0.42, 1.28, 1.82),
      mkBox(0.24, 0.22, 0.08, headMat, 0.42, 1.28, 1.82),
      mkBox(0.2, 0.14, 0.06, brakeMat, -0.58, 1.15, -1.32),
      mkBox(0.2, 0.14, 0.06, brakeMat, 0.58, 1.15, -1.32),
      // Rear mudguards
      mkBox(0.45, 0.22, 1.45, red, -0.95, 1.55, -0.85),
      mkBox(0.45, 0.22, 1.45, red, 0.95, 1.55, -0.85),
    );
    // Small front, massive rear wheels!
    mkWheel(0.42, 0.22, -0.78, 0.42, 1.45, 0xfacc15);
    mkWheel(0.42, 0.22, 0.78, 0.42, 1.45, 0xfacc15);
    mkWheel(0.84, 0.42, -0.96, 0.84, -0.85, 0xfacc15);
    mkWheel(0.84, 0.42, 0.96, 0.84, -0.85, 0xfacc15);
    void yellow;
    halfLength = 2.0;
    halfWidth = 1.2;
  } else if (kind === 'car') {
    // Sleek city sedan fallback (automatically upgraded by public/models/car.glb when present)
    const body = mkMat(opts?.primaryColor || '#2563EB', 0.35, 0.3);
    const cabin = mkMat(opts?.accentColor || '#1E293B', 0.25, 0.2);
    group.add(
      mkBox(1.86, 0.56, 4.2, body, 0, 0.62, 0),
      mkBox(1.62, 0.48, 2.05, cabin, 0, 1.12, -0.18),
      mkBox(0.32, 0.14, 0.08, headMat, -0.64, 0.66, 2.1),
      mkBox(0.32, 0.14, 0.08, headMat, 0.64, 0.66, 2.1),
      mkBox(0.36, 0.14, 0.08, brakeMat, -0.64, 0.66, -2.1),
      mkBox(0.36, 0.14, 0.08, brakeMat, 0.64, 0.66, -2.1),
    );
    mkWheel(0.34, 0.22, -0.88, 0.34, 1.32);
    mkWheel(0.34, 0.22, 0.88, 0.34, 1.32);
    mkWheel(0.34, 0.22, -0.88, 0.34, -1.28);
    mkWheel(0.34, 0.22, 0.88, 0.34, -1.28);
    halfLength = 2.15;
    halfWidth = 0.96;
  } else {
    // Cycle Rickshaw
    const frame = mkMat(opts?.primaryColor || '#1D4ED8', 0.45, 0.35);
    const hood = mkMat(opts?.accentColor || '#BE185D', 0.78, 0.05);
    group.add(
      mkBox(1.12, 0.24, 1.15, frame, 0, 0.65, -0.42), // rear passenger platform
      mkBox(1.08, 0.58, 0.24, hood, 0, 1.05, -0.92), // backrest
      mkBox(1.16, 0.1, 1.1, hood, 0, 1.72, -0.52), // folding canopy top
      mkBox(0.06, 0.95, 0.06, chromeMat, -0.52, 1.22, -0.92),
      mkBox(0.06, 0.95, 0.06, chromeMat, 0.52, 1.22, -0.92),
      mkBox(0.18, 0.12, 1.1, frame, 0, 0.68, 0.55), // front bike frame
      mkBox(0.62, 0.06, 0.08, chromeMat, 0, 1.05, 0.98), // handlebar
      // Cyclist rider
      mkBox(0.32, 0.52, 0.22, mkMat('#EAB308', 0.85, 0), 0, 1.16, 0.48),
      mkBox(0.22, 0.22, 0.22, mkMat(0x8d5524, 0.8, 0), 0, 1.54, 0.52),
      mkBox(0.14, 0.14, 0.06, headMat, 0, 0.96, 1.12),
    );
    mkWheel(0.38, 0.08, 0, 0.38, 1.06, 0xe2e8f0);
    mkWheel(0.42, 0.08, -0.62, 0.42, -0.55, 0xe2e8f0);
    mkWheel(0.42, 0.08, 0.62, 0.42, -0.55, 0xe2e8f0);
    halfLength = 1.2;
    halfWidth = 0.72;
  }

  // Shared soft radial contact shadow grounding every Indian vehicle onto the asphalt
  const shadowAsset = getSharedVehicleShadow();
  const shadowMesh = new THREE.Mesh(shadowAsset.geo, shadowAsset.mat);
  shadowMesh.position.y = 0.035;
  shadowMesh.scale.set(halfWidth * 2.55, 1, halfLength * 2.35);
  group.add(shadowMesh);

  return {
    group,
    wheels,
    headlightMats,
    brakeMats,
    halfLength,
    halfWidth,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

interface TrafficAgent {
  kind: IndianVehicleKind;
  rig: IndianVehicleMesh;
  sampleDist: number; // arc length along track
  laneOffset: number; // signed lateral offset
  baseLane: number;
  cruiseSpeed: number;
  currentSpeed: number;
  dir: 1 | -1;
}

const TRAFFIC_SPECS: { kind: IndianVehicleKind; speed: number; primary: string; accent: string }[] = [
  { kind: 'auto', speed: 12, primary: '#15803D', accent: '#FACC15' },
  { kind: 'car', speed: 16, primary: '#E11D48', accent: '#1E293B' },
  { kind: 'erickshaw', speed: 9.5, primary: '#0D9488', accent: '#F8FAFC' },
  { kind: 'scooter', speed: 13.5, primary: '#38BDF8', accent: '#F97316' },
  { kind: 'motorcycle', speed: 17, primary: '#DC2626', accent: '#1E293B' },
  { kind: 'bus', speed: 11.5, primary: '#B91C1C', accent: '#FACC15' },
  { kind: 'truck', speed: 12.5, primary: '#F59E0B', accent: '#0F766E' },
  { kind: 'tractor', speed: 7.2, primary: '#DC2626', accent: '#FACC15' },
  { kind: 'cyclerickshaw', speed: 5.5, primary: '#1D4ED8', accent: '#BE185D' },
];

const KIND_TO_GLB_CATEGORY: Partial<Record<IndianVehicleKind, GlbVehicleCategory>> = {
  car: 'car',
  bus: 'bus',
  truck: 'truck',
  motorcycle: 'bike',
};

export class TrafficSystem {
  public readonly group = new THREE.Group();
  private agents: TrafficAgent[] = [];
  private hazards: VehicleHazard[] = [];
  private track: TrackDef;
  private hornTimer = 0;
  private hornPos = new THREE.Vector3();
  private disposed = false;

  constructor(track: TrackDef, quality: GraphicsQuality, maxAniso: number) {
    this.track = track;
    const count = quality === 'low' ? 12 : quality === 'medium' ? 16 : 22;
    for (let i = 0; i < count; i++) {
      const spec = TRAFFIC_SPECS[i % TRAFFIC_SPECS.length];
      const rig = buildIndianVehicle(spec.kind, {
        primaryColor: spec.primary,
        accentColor: spec.accent,
        maxAniso,
      });
      const dir: 1 | -1 = i % 3 === 0 ? -1 : 1;
      const baseLane = dir === 1 ? (i % 2 === 0 ? 5.2 : 8.1) : -6.6;
      const sampleDist = ((i + 0.5) / count) * track.length;
      this.group.add(rig.group);
      this.agents.push({
        kind: spec.kind,
        rig,
        sampleDist,
        laneOffset: baseLane,
        baseLane,
        cruiseSpeed: spec.speed * (0.9 + (i % 4) * 0.08),
        currentSpeed: spec.speed,
        dir,
      });
      this.hazards.push({ x: 0, z: 0, speed: 0 });
    }

    // Upgrade car, bus, truck & bike rigs asynchronously if CC0 .glb models exist in public/models/
    const categories: GlbVehicleCategory[] = ['car', 'bus', 'truck', 'bike'];
    for (const cat of categories) {
      void loadVehicleGlbPrototype(cat).then((proto) => {
        if (this.disposed || !proto) return;
        for (let i = 0; i < this.agents.length; i++) {
          const a = this.agents[i];
          if (KIND_TO_GLB_CATEGORY[a.kind] !== cat) continue;
          const prevPos = a.rig.group.position.clone();
          const prevRotY = a.rig.group.rotation.y;
          const prevVis = a.rig.group.visible;
          const inst = instantiateVehicleGlb(proto);
          const shadowAsset = getSharedVehicleShadow();
          const shadowMesh = new THREE.Mesh(shadowAsset.geo, shadowAsset.mat);
          shadowMesh.position.y = 0.035;
          shadowMesh.scale.set(proto.halfWidth * 2.55, 1, proto.halfLength * 2.35);
          inst.group.add(shadowMesh);
          inst.group.position.copy(prevPos);
          inst.group.rotation.y = prevRotY;
          inst.group.visible = prevVis;

          this.group.remove(a.rig.group);
          a.rig.dispose();
          a.rig = {
            group: inst.group,
            wheels: inst.wheels,
            headlightMats: [],
            brakeMats: [],
            halfLength: proto.halfLength,
            halfWidth: proto.halfWidth,
            dispose: () => {
              // Shared GLB geometry/materials stay cached in prototype
            },
          };
          this.group.add(inst.group);
        }
      });
    }
  }

  public getHazards(): VehicleHazard[] {
    return this.hazards;
  }

  public triggerHorn(px: number, pz: number): void {
    this.hornTimer = 1.1;
    this.hornPos.set(px, 0, pz);
  }

  private readonly _cullSphere = new THREE.Sphere(new THREE.Vector3(), 4.6);
  private lastVisibleCount = 0;
  private lastCulledCount = 0;
  private lastYieldingCount = 0;

  public getStats(): { visible: number; culled: number; total: number; yieldingToPedestrians: number } {
    return {
      visible: this.lastVisibleCount,
      culled: this.lastCulledCount,
      total: this.agents.length,
      yieldingToPedestrians: this.lastYieldingCount,
    };
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    signals: TrafficSignalState[],
    cows: CowEntity[],
    nightFactor: number,
    quality: GraphicsQuality,
    frustum?: THREE.Frustum,
    pedestrianHazards?: PedestrianHazard[],
  ): void {
    if (this.hornTimer > 0) this.hornTimer = Math.max(0, this.hornTimer - dt);
    const profile = getQualityProfile(quality);
    const n = this.track.samples.length;
    const cullDistSq = profile.trafficCullDist * profile.trafficCullDist;
    const len = this.track.length;
    let visCount = 0;
    let culledCount = 0;
    let yieldingCount = 0;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      let targetSpeed = a.cruiseSpeed;

      const u = ((a.sampleDist / len) % 1 + 1) % 1;
      const idx = Math.floor(u * n) % n;
      const s = this.track.samples[idx];
      const worldX = s.x + s.nx * a.laneOffset;
      const worldZ = s.z + s.nz * a.laneOffset;

      // 1. Stop at Red / Amber traffic signals ahead!
      for (let k = 0; k < signals.length; k++) {
        const sig = signals[k];
        if (sig.state === 'green') continue;
        const dx = sig.x - worldX;
        const dz = sig.z - worldZ;
        const dist = Math.hypot(dx, dz);
        if (dist < 28 && dist > 2.5) {
          const forwardDot = (dx * s.tx + dz * s.tz) * a.dir;
          if (forwardDot > 0) {
            targetSpeed = 0;
            break;
          }
        }
      }

      // 2. Slow down for cows on or near the lane!
      if (targetSpeed > 0.5) {
        for (let c = 0; c < cows.length; c++) {
          const cow = cows[c];
          const dx = cow.x - worldX;
          const dz = cow.z - worldZ;
          const dist = Math.hypot(dx, dz);
          if (dist < 20) {
            const forwardDot = (dx * s.tx + dz * s.tz) * a.dir;
            if (forwardDot > 0 && Math.abs(dx * s.nx + dz * s.nz) < 4.5) {
              targetSpeed = Math.min(targetSpeed, dist < 9 ? 0.5 : 3.2);
            }
          }
        }
      }

      // 2.5. Brake and yield for pedestrians crossing the road or stepping into lane!
      if (targetSpeed > 0.2 && pedestrianHazards && pedestrianHazards.length > 0) {
        let yieldedHere = false;
        for (let p = 0; p < pedestrianHazards.length; p++) {
          const ped = pedestrianHazards[p];
          const dx = ped.x - worldX;
          const dz = ped.z - worldZ;
          const dist = Math.hypot(dx, dz);
          if (dist < 24) {
            const forwardDot = (dx * s.tx + dz * s.tz) * a.dir;
            if (forwardDot > 0) {
              const latSep = Math.abs(dx * s.nx + dz * s.nz);
              const lateralGuard = ped.crossing ? 5.2 : 4.1;
              if (latSep < lateralGuard) {
                const yieldSpeed = dist < 9.5 ? 0 : dist < 18 ? 2.4 : 5.2;
                if (yieldSpeed < targetSpeed) {
                  targetSpeed = yieldSpeed;
                  yieldedHere = true;
                }
              }
            }
          }
        }
        if (yieldedHere) yieldingCount++;
      }

      // 3. Yield / gently move outer when player honks nearby
      let desiredLane = a.baseLane;
      if (this.hornTimer > 0) {
        const hDist = Math.hypot(worldX - this.hornPos.x, worldZ - this.hornPos.z);
        if (hDist < 28) {
          desiredLane = a.baseLane + Math.sign(a.baseLane || 1) * 1.9;
        }
      }
      a.laneOffset += (desiredLane - a.laneOffset) * Math.min(1, dt * 3.5);

      // Smooth accelerate / brake
      const accel = targetSpeed < a.currentSpeed ? (targetSpeed === 0 ? 16 : 14) : 6.5;
      a.currentSpeed += Math.sign(targetSpeed - a.currentSpeed) * Math.min(Math.abs(targetSpeed - a.currentSpeed), accel * dt);
      a.sampleDist = (a.sampleDist + a.dir * a.currentSpeed * dt + len) % len;

      // Update world transform & hazard coordinates for footpath NPC avoidance
      const nx = s.x + s.nx * a.laneOffset;
      const nz = s.z + s.nz * a.laneOffset;
      this.hazards[i].x = nx;
      this.hazards[i].z = nz;
      this.hazards[i].speed = a.currentSpeed;
      const dxP = nx - playerX;
      const dzP = nz - playerZ;
      const distSq = dxP * dxP + dzP * dzP;
      const ny = sampleBankedRoadY(s, a.laneOffset) + 0.02;
      const inDist = distSq <= cullDistSq;
      this._cullSphere.center.set(nx, ny + 1.4, nz);
      const inFrustum = !frustum || frustum.intersectsSphere(this._cullSphere);
      const visible = inDist && inFrustum;
      a.rig.group.visible = visible;
      a.rig.group.position.set(nx, ny, nz);
      if (!visible) {
        if (inDist) culledCount++;
        continue;
      }
      visCount++;

      const sNext = this.track.samples[(idx + a.dir + n) % n];
      const segDx = sNext.x - s.x;
      const segDz = sNext.z - s.z;
      const segHoriz = Math.max(0.01, Math.hypot(segDx, segDz));
      const slopePitch = Math.atan2(sNext.y - s.y, segHoriz);
      a.rig.group.rotation.order = 'YXZ';
      a.rig.group.rotation.set(-Math.max(-0.35, Math.min(0.35, slopePitch)), Math.atan2(s.tx * a.dir, s.tz * a.dir), 0);

      const spin = a.currentSpeed * dt * 2.2;
      for (let w = 0; w < a.rig.wheels.length; w++) {
        a.rig.wheels[w].rotation.x += spin;
      }
      const braking = a.currentSpeed < targetSpeed - 1 || targetSpeed < 1;
      for (let b = 0; b < a.rig.brakeMats.length; b++) {
        a.rig.brakeMats[b].emissiveIntensity = braking ? 4.2 : 0.9 + nightFactor * 1.4;
      }
      for (let h = 0; h < a.rig.headlightMats.length; h++) {
        a.rig.headlightMats[h].emissiveIntensity = 1.2 + nightFactor * 3.0;
      }
    }
    this.lastVisibleCount = visCount;
    this.lastCulledCount = culledCount;
    this.lastYieldingCount = yieldingCount;
  }

  public resolvePlayerCollision(
    px: number,
    pz: number,
    playerRadius: number,
  ): { hit: boolean; pushX: number; pushZ: number } {
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const pos = a.rig.group.position;
      const dx = px - pos.x;
      const dz = pz - pos.z;
      const hw = a.rig.halfWidth;
      const hl = a.rig.halfLength;
      const bound = hl + hw + playerRadius;
      if (Math.abs(dx) > bound || Math.abs(dz) > bound) continue;

      // Exact oriented box check matching each vehicle's true width & length
      const yaw = a.rig.group.rotation.y;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      const cx = Math.max(-hw, Math.min(hw, lx));
      const cz = Math.max(-hl, Math.min(hl, lz));
      const ex = lx - cx;
      const ez = lz - cz;
      const dSq = ex * ex + ez * ez;
      if (dSq < playerRadius * playerRadius) {
        const d = Math.sqrt(dSq);
        let nlx = 0;
        let nlz = 0;
        let pen = 0;
        if (d > 0.0005) {
          nlx = ex / d;
          nlz = ez / d;
          pen = playerRadius - d;
        } else {
          const pxFace = hw - Math.abs(lx);
          const pzFace = hl - Math.abs(lz);
          if (pxFace < pzFace) {
            nlx = lx >= 0 ? 1 : -1;
            pen = pxFace + playerRadius;
          } else {
            nlz = lz >= 0 ? 1 : -1;
            pen = pzFace + playerRadius;
          }
        }
        const wnx = nlx * c + nlz * s;
        const wnz = -nlx * s + nlz * c;
        return { hit: true, pushX: wnx * pen, pushZ: wnz * pen };
      }
    }
    return { hit: false, pushX: 0, pushZ: 0 };
  }

  public dispose(): void {
    this.disposed = true;
    this.agents.forEach((a) => a.rig.dispose());
  }
}
