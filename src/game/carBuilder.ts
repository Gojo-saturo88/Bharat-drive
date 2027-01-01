import * as THREE from 'three';
import type { RimStyle, SpoilerStyle, VehicleConfig } from '../shared/types.ts';
import { finishProps, lightTintHex } from '../shared/vehicles.ts';
import {
  createCarPaintFlakeTexture,
  createContactShadowTexture,
  createLiveryTexture,
  createNumberRoundelTexture,
} from './textures.ts';
import {
  applyGlbCustomization,
  CAR_PAINT_PBR,
  extractGlbLightMaterials,
  extractGlbWheels,
  getCustomModelMeta,
  loadCustomGlbModel,
  probeAndLoadCarGlb,
} from './glbLoader.ts';
import { buildIndianVehicle } from './indianVehicles.ts';

export interface SuspensionCornerIK {
  wheelPivot: THREE.Object3D;
  baseWheelX: number;
  baseWheelY: number;
  baseWheelZ: number;
  upperChassisLocal: THREE.Vector3;
  lowerChassisLocal: THREE.Vector3;
  strutChassisLocal: THREE.Vector3;
  upperArmMesh: THREE.Mesh;
  lowerArmMesh: THREE.Mesh;
  strutMesh: THREE.Mesh;
}

export interface CarRig {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  wheels: THREE.Object3D[];
  frontSteerPivots: THREE.Object3D[];
  headlights: THREE.MeshStandardMaterial[];
  brakeLights: THREE.MeshStandardMaterial[];
  flames: THREE.Mesh[];
  updateSuspensionIK: (wheelTravel: [number, number, number, number], bodyRoll: number, bodyPitch: number) => void;
  dispose: () => void;
}

const _ikUp = new THREE.Vector3(0, 1, 0);
const _ikStart = new THREE.Vector3();
const _ikEnd = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikEuler = new THREE.Euler();
const _ikQuat = new THREE.Quaternion();

let sharedShadowTex: THREE.CanvasTexture | null = null;
let sharedFlakeTex: THREE.CanvasTexture | null = null;

function getShadowTexture(): THREE.CanvasTexture {
  if (!sharedShadowTex) sharedShadowTex = createContactShadowTexture();
  return sharedShadowTex;
}

function getFlakeTexture(maxAniso: number): THREE.CanvasTexture {
  if (!sharedFlakeTex) sharedFlakeTex = createCarPaintFlakeTexture(maxAniso);
  return sharedFlakeTex;
}

interface LoftStation {
  z: number;
  halfW: number; // max flank half-width at waist
  bottomY: number;
  waistY: number; // shoulder crease height
  topY: number; // centerline height (hood/roof/deck)
  shoulderIn?: number; // top-edge inward taper ratio (0..0.45)
  crown?: number; // vertical dome arch on top surface
  bellyRound?: number; // rocker panel curve inward at bottom
  archFlare?: number; // subtle muscular fender flare outward
}

/**
 * Generates a smooth closed lofted automotive hull BufferGeometry with outward normals
 * and planar top-down UVs so livery stripes flow seamlessly nose-to-tail.
 */
function createLoftedHull(stations: LoftStation[], ringSegs = 20): THREE.BufferGeometry {
  const numStations = stations.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const minZ = stations[0].z;
  const maxZ = stations[numStations - 1].z;
  const spanZ = Math.max(0.001, maxZ - minZ);
  let maxHalfW = 0.001;
  for (const s of stations) {
    if (s.halfW + (s.archFlare ?? 0) > maxHalfW) maxHalfW = s.halfW + (s.archFlare ?? 0);
  }

  for (let i = 0; i < numStations; i++) {
    const st = stations[i];
    const hw = Math.max(0.015, st.halfW + (st.archFlare ?? 0));
    const h = Math.max(0.02, st.topY - st.bottomY);
    const waistFrac = THREE.MathUtils.clamp((st.waistY - st.bottomY) / h, 0.2, 0.88);
    const shoulderIn = st.shoulderIn ?? 0.16;
    const crown = st.crown ?? 0.06;
    const belly = st.bellyRound ?? 0.12;
    const vCoord = (st.z - minZ) / spanZ;

    // Sweep angle t in [0, 2*PI]: start at top centerline, go right flank, underbody, left flank
    for (let j = 0; j <= ringSegs; j++) {
      const u = j / ringSegs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta); // +1 right (+X), -1 left (-X)
      const cosT = Math.cos(theta); // +1 top, -1 bottom

      let x = 0;
      let y = 0;
      if (cosT >= 0) {
        // Upper body: smooth tumblehome shoulder rising to crowned hood/roof
        const sidePow = Math.pow(Math.abs(sinT), 0.72);
        const topWidth = hw * (1 - shoulderIn * Math.pow(cosT, 1.4));
        x = Math.sign(sinT) * sidePow * topWidth;
        const archLift = Math.pow(cosT, 0.78);
        const yBase = st.waistY + (st.topY - st.waistY) * archLift;
        const crownBump = crown * Math.pow(cosT, 2.2);
        y = yBase + crownBump;
      } else {
        // Lower body: curved door rocker tucking cleanly into flat undertray
        const downFrac = Math.abs(cosT);
        const rockerCurve = Math.sin((1 - downFrac) * Math.PI * 0.5);
        const lowerWidth = hw * (1 - belly * Math.pow(downFrac, 1.35));
        x = Math.sign(sinT) * Math.pow(Math.abs(sinT), 0.65) * lowerWidth * (0.38 + 0.62 * rockerCurve);
        y = st.bottomY + (st.waistY - st.bottomY) * (1 - Math.pow(downFrac, 0.85));
        if (waistFrac < 0.05) y = st.bottomY;
      }

      positions.push(x, y, st.z);
      // Map X/Z smoothly to canvas livery UV (hood/roof stripes centered at u=0.5)
      const uLivery = 0.5 + (x / (maxHalfW * 2.15));
      uvs.push(uLivery, vCoord);
    }
  }

  const stride = ringSegs + 1;
  for (let i = 0; i < numStations - 1; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      // Outward CCW winding when advancing along +Z and clockwise around (X, Y)
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  // Seal rear bumper cap (facing -Z)
  const rearCenterIdx = positions.length / 3;
  const rs = stations[0];
  positions.push(0, (rs.bottomY + rs.topY) * 0.5, rs.z);
  uvs.push(0.5, 0);
  for (let j = 0; j < ringSegs; j++) {
    indices.push(rearCenterIdx, j, j + 1);
  }

  // Seal front bumper cap (facing +Z)
  const frontCenterIdx = positions.length / 3;
  const fs = stations[numStations - 1];
  const fBase = (numStations - 1) * stride;
  positions.push(0, (fs.bottomY + fs.topY) * 0.5, fs.z);
  uvs.push(0.5, 1);
  for (let j = 0; j < ringSegs; j++) {
    indices.push(frontCenterIdx, fBase + j + 1, fBase + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a smooth revolved pneumatic tire using LatheGeometry with rounded sidewalls
 * and a crisp rim-protector bead.
 */
function createTireGeometry(outerR: number, width: number, radialSegs = 28): THREE.BufferGeometry {
  const innerR = outerR * 0.65;
  const hw = width * 0.5;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(innerR, -hw * 0.86),
    new THREE.Vector2(innerR + (outerR - innerR) * 0.25, -hw * 0.96),
    new THREE.Vector2(innerR + (outerR - innerR) * 0.68, -hw),
    new THREE.Vector2(outerR * 0.95, -hw * 0.92),
    new THREE.Vector2(outerR, -hw * 0.72),
    new THREE.Vector2(outerR, hw * 0.72),
    new THREE.Vector2(outerR * 0.95, hw * 0.92),
    new THREE.Vector2(innerR + (outerR - innerR) * 0.68, hw),
    new THREE.Vector2(innerR + (outerR - innerR) * 0.25, hw * 0.96),
    new THREE.Vector2(innerR, hw * 0.86),
    new THREE.Vector2(innerR, -hw * 0.86),
  ];
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildWheel(
  radius: number,
  width: number,
  rimStyle: RimStyle,
  rimColor: string,
  accentColor: string,
  disposables: { dispose: () => void }[],
): { pivot: THREE.Group; spinGroup: THREE.Group } {
  const pivot = new THREE.Group();
  const spinGroup = new THREE.Group();
  pivot.add(spinGroup);

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x16191f,
    roughness: 0.82,
    metalness: 0.08,
  });
  const rimMat = new THREE.MeshPhysicalMaterial({
    color: rimColor,
    roughness: 0.18,
    metalness: 0.94,
    clearcoat: 0.45,
  });
  const barrelDarkMat = new THREE.MeshStandardMaterial({
    color: 0x1f242d,
    roughness: 0.4,
    metalness: 0.72,
  });
  const discMat = new THREE.MeshStandardMaterial({
    color: 0x8b94a3,
    roughness: 0.3,
    metalness: 0.88,
  });
  const caliperMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    roughness: 0.24,
    metalness: 0.4,
    clearcoat: 0.8,
  });
  disposables.push(tireMat, rimMat, barrelDarkMat, discMat, caliperMat);

  // Revolved realistic rounded tire
  const tireGeo = createTireGeometry(radius, width, 28);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spinGroup.add(tire);
  disposables.push(tireGeo);

  // Outer machined rim lip ring on both faces
  const lipGeo = new THREE.TorusGeometry(radius * 0.65, width * 0.06, 10, 28);
  lipGeo.rotateY(Math.PI / 2);
  const barrelGeo = new THREE.CylinderGeometry(radius * 0.64, radius * 0.64, width * 0.84, 24, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, barrelDarkMat);
  spinGroup.add(barrel);
  disposables.push(lipGeo, barrelGeo);

  // Ventilated brake rotor & stationary painted caliper (mounted on non-spinning pivot!)
  const discGeo = new THREE.CylinderGeometry(radius * 0.49, radius * 0.49, width * 0.12, 24);
  discGeo.rotateZ(Math.PI / 2);
  const disc = new THREE.Mesh(discGeo, discMat);
  pivot.add(disc);
  disposables.push(discGeo);

  const calGeo = new THREE.BoxGeometry(width * 0.22, radius * 0.36, radius * 0.22);
  const caliper = new THREE.Mesh(calGeo, caliperMat);
  caliper.position.set(0, radius * 0.14, radius * 0.34);
  caliper.rotation.x = -0.35;
  pivot.add(caliper);
  disposables.push(calGeo);

  // Alloy spoke faces on both sides so left/right wheels match cleanly
  const sides = [-1, 1];
  for (const s of sides) {
    const lip = new THREE.Mesh(lipGeo, rimMat);
    lip.position.x = s * (width * 0.42);
    spinGroup.add(lip);

    const faceX = s * (width * 0.36);
    if (rimStyle === 'spoke5') {
      const spokeGeo = new THREE.BoxGeometry(width * 0.12, radius * 0.59, radius * 0.1);
      disposables.push(spokeGeo);
      for (let i = 0; i < 5; i++) {
        const spoke = new THREE.Mesh(spokeGeo, rimMat);
        const angle = (i / 5) * Math.PI * 2;
        spoke.position.set(faceX, Math.cos(angle) * radius * 0.32, Math.sin(angle) * radius * 0.32);
        spoke.rotation.x = angle;
        spinGroup.add(spoke);
      }
    } else if (rimStyle === 'mesh') {
      const spokeGeo = new THREE.BoxGeometry(width * 0.08, radius * 0.62, radius * 0.048);
      disposables.push(spokeGeo);
      for (let i = 0; i < 12; i++) {
        const spoke = new THREE.Mesh(spokeGeo, rimMat);
        const angle = (i / 12) * Math.PI * 2;
        spoke.position.set(faceX, Math.cos(angle) * radius * 0.31, Math.sin(angle) * radius * 0.31);
        spoke.rotation.x = angle + (i % 2 === 0 ? 0.34 : -0.34);
        spinGroup.add(spoke);
      }
    } else if (rimStyle === 'turbofan') {
      const plateGeo = new THREE.CylinderGeometry(radius * 0.59, radius * 0.59, width * 0.08, 22);
      plateGeo.rotateZ(Math.PI / 2);
      const plate = new THREE.Mesh(plateGeo, rimMat);
      plate.position.x = faceX;
      spinGroup.add(plate);
      disposables.push(plateGeo);

      const vaneGeo = new THREE.BoxGeometry(width * 0.12, radius * 0.44, radius * 0.055);
      disposables.push(vaneGeo);
      for (let i = 0; i < 10; i++) {
        const vane = new THREE.Mesh(vaneGeo, barrelDarkMat);
        const angle = (i / 10) * Math.PI * 2;
        vane.position.set(faceX + s * 0.015, Math.cos(angle) * radius * 0.33, Math.sin(angle) * radius * 0.33);
        vane.rotation.x = angle + 0.48;
        spinGroup.add(vane);
      }
    } else {
      // deepdish 6-spoke recessed
      const spokeGeo = new THREE.BoxGeometry(width * 0.1, radius * 0.5, radius * 0.11);
      disposables.push(spokeGeo);
      for (let i = 0; i < 6; i++) {
        const spoke = new THREE.Mesh(spokeGeo, rimMat);
        const angle = (i / 6) * Math.PI * 2;
        spoke.position.set(faceX - s * 0.06, Math.cos(angle) * radius * 0.25, Math.sin(angle) * radius * 0.25);
        spoke.rotation.x = angle;
        spinGroup.add(spoke);
      }
    }

    // Center hub + lug ring
    const hubGeo = new THREE.CylinderGeometry(radius * 0.17, radius * 0.19, width * 0.16, 16);
    hubGeo.rotateZ(Math.PI / 2);
    const hub = new THREE.Mesh(hubGeo, rimMat);
    hub.position.x = faceX;
    spinGroup.add(hub);

    const nutGeo = new THREE.CylinderGeometry(radius * 0.085, radius * 0.085, width * 0.18, 6);
    nutGeo.rotateZ(Math.PI / 2);
    const nut = new THREE.Mesh(nutGeo, caliperMat);
    nut.position.x = faceX + s * 0.025;
    spinGroup.add(nut);
    disposables.push(hubGeo, nutGeo);
  }

  return { pivot, spinGroup };
}

function buildSpoiler(
  spoiler: SpoilerStyle,
  yDeck: number,
  zRear: number,
  width: number,
  paintMat: THREE.Material,
  carbonMat: THREE.Material,
  accentMat: THREE.Material,
  disposables: { dispose: () => void }[],
): THREE.Group {
  const g = new THREE.Group();
  if (spoiler === 'none') return g;

  if (spoiler === 'lip') {
    const lipGeo = new THREE.CylinderGeometry(0.08, 0.14, width * 0.88, 12);
    lipGeo.rotateZ(Math.PI / 2);
    const lip = new THREE.Mesh(lipGeo, paintMat);
    lip.position.set(0, yDeck + 0.08, zRear + 0.08);
    lip.scale.set(1, 0.85, 1.55);
    lip.castShadow = true;
    g.add(lip);
    disposables.push(lipGeo);
  } else if (spoiler === 'gt') {
    const airfoil = new THREE.Shape();
    airfoil.moveTo(-0.22, 0);
    airfoil.quadraticCurveTo(0, 0.065, 0.22, 0.02);
    airfoil.quadraticCurveTo(0, -0.02, -0.22, 0);
    const bladeGeo = new THREE.ExtrudeGeometry(airfoil, {
      depth: width * 1.04,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    bladeGeo.center();
    bladeGeo.rotateY(Math.PI / 2);
    const blade = new THREE.Mesh(bladeGeo, carbonMat);
    blade.position.set(0, yDeck + 0.44, zRear + 0.04);
    blade.rotation.x = 0.14;
    blade.castShadow = true;
    g.add(blade);
    const strutGeo = new THREE.BoxGeometry(0.07, 0.44, 0.22);
    const sL = new THREE.Mesh(strutGeo, carbonMat);
    sL.position.set(-width * 0.28, yDeck + 0.21, zRear + 0.09);
    const sR = new THREE.Mesh(strutGeo, carbonMat);
    sR.position.set(width * 0.28, yDeck + 0.21, zRear + 0.09);
    const endGeo = new THREE.BoxGeometry(0.04, 0.26, 0.5);
    const eL = new THREE.Mesh(endGeo, accentMat);
    eL.position.set(-width * 0.53, yDeck + 0.43, zRear + 0.04);
    const eR = new THREE.Mesh(endGeo, accentMat);
    eR.position.set(width * 0.53, yDeck + 0.43, zRear + 0.04);
    g.add(sL, sR, eL, eR);
    disposables.push(bladeGeo, strutGeo, endGeo);
  } else if (spoiler === 'swan') {
    const bladeGeo = new THREE.BoxGeometry(width * 1.14, 0.06, 0.46);
    const blade = new THREE.Mesh(bladeGeo, carbonMat);
    blade.position.set(0, yDeck + 0.58, zRear - 0.1);
    blade.rotation.x = 0.18;
    blade.castShadow = true;
    g.add(blade);
    const strutGeo = new THREE.BoxGeometry(0.06, 0.68, 0.18);
    const sL = new THREE.Mesh(strutGeo, accentMat);
    sL.position.set(-width * 0.22, yDeck + 0.34, zRear + 0.04);
    sL.rotation.x = -0.35;
    const sR = new THREE.Mesh(strutGeo, accentMat);
    sR.position.set(width * 0.22, yDeck + 0.34, zRear + 0.04);
    sR.rotation.x = -0.35;
    const endGeo = new THREE.BoxGeometry(0.045, 0.32, 0.56);
    const eL = new THREE.Mesh(endGeo, paintMat);
    eL.position.set(-width * 0.57, yDeck + 0.56, zRear - 0.1);
    const eR = new THREE.Mesh(endGeo, paintMat);
    eR.position.set(width * 0.57, yDeck + 0.56, zRear - 0.1);
    g.add(sL, sR, eL, eR);
    disposables.push(bladeGeo, strutGeo, endGeo);
  } else {
    // Dual-element aero deck
    const blade1Geo = new THREE.BoxGeometry(width * 1.12, 0.055, 0.34);
    const blade2Geo = new THREE.BoxGeometry(width * 1.12, 0.048, 0.24);
    const b1 = new THREE.Mesh(blade1Geo, carbonMat);
    b1.position.set(0, yDeck + 0.42, zRear);
    b1.rotation.x = 0.12;
    const b2 = new THREE.Mesh(blade2Geo, accentMat);
    b2.position.set(0, yDeck + 0.63, zRear - 0.14);
    b2.rotation.x = 0.24;
    const endGeo = new THREE.BoxGeometry(0.05, 0.56, 0.56);
    const eL = new THREE.Mesh(endGeo, carbonMat);
    eL.position.set(-width * 0.56, yDeck + 0.42, zRear - 0.06);
    const eR = new THREE.Mesh(endGeo, carbonMat);
    eR.position.set(width * 0.56, yDeck + 0.42, zRear - 0.06);
    b1.castShadow = true;
    b2.castShadow = true;
    g.add(b1, b2, eL, eR);
    disposables.push(blade1Geo, blade2Geo, endGeo);
  }

  return g;
}

function addWheelArches(
  parent: THREE.Group,
  positions: [number, number, number, number, number][],
  archMat: THREE.Material,
  wellMat: THREE.Material,
  disposables: { dispose: () => void }[],
): void {
  for (const [wx, wy, wz, rad, w] of positions) {
    const side = wx < 0 ? -1 : 1;
    // Dark recessed wheel well backing
    const wellGeo = new THREE.CylinderGeometry(rad * 1.16, rad * 1.16, w * 1.18, 20);
    wellGeo.rotateZ(Math.PI / 2);
    const well = new THREE.Mesh(wellGeo, wellMat);
    well.position.set(wx - side * 0.06, wy + 0.04, wz);
    parent.add(well);

    // Sculpted half-torus fender lip arch
    const lipGeo = new THREE.TorusGeometry(rad * 1.14, 0.055, 8, 20, Math.PI);
    lipGeo.rotateY(Math.PI / 2);
    const lip = new THREE.Mesh(lipGeo, archMat);
    lip.position.set(wx + side * (w * 0.42), wy + 0.04, wz);
    parent.add(lip);

    disposables.push(wellGeo, lipGeo);
  }
}

export function buildCar(config: VehicleConfig, maxAniso = 4): CarRig {
  // Custom drivable Indian vehicles (Auto Rickshaw, Motorcycle, Scooter, Bus, Truck, Tractor)
  if (
    config.body === 'auto' ||
    config.body === 'motorcycle' ||
    config.body === 'scooter' ||
    config.body === 'bus' ||
    config.body === 'truck' ||
    config.body === 'tractor'
  ) {
    const group = new THREE.Group();
    const bodyPivot = new THREE.Group();
    group.add(bodyPivot);
    const iv = buildIndianVehicle(config.body, {
      primaryColor: config.color,
      accentColor: config.accentColor,
      maxAniso,
    });
    const scale =
      config.body === 'auto'
        ? 1.18
        : config.body === 'motorcycle'
          ? 1.38
          : config.body === 'scooter'
            ? 1.32
            : config.body === 'bus'
              ? 0.84
              : config.body === 'tractor'
                ? 1.05
                : 0.92;
    iv.group.scale.setScalar(scale);
    bodyPivot.add(iv.group);

    const isTwoWheeler = config.body === 'motorcycle' || config.body === 'scooter';
    const shadowW = isTwoWheeler
      ? 1.5
      : config.body === 'auto'
        ? 1.95
        : config.body === 'bus'
          ? 3.0
          : config.body === 'truck'
            ? 3.2
            : config.body === 'tractor'
              ? 2.5
              : 2.3;
    const shadowL = isTwoWheeler
      ? 3.1
      : config.body === 'auto'
        ? 3.45
        : config.body === 'bus'
          ? 9.6
          : config.body === 'truck'
            ? 7.8
            : config.body === 'tractor'
              ? 4.4
              : 4.2;
    const shadowGeo = new THREE.PlaneGeometry(shadowW, shadowL);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: getShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.025;
    group.add(shadowMesh);

    const steerWheels =
      iv.frontSteerPivots && iv.frontSteerPivots.length > 0
        ? iv.frontSteerPivots
        : config.body === 'truck' || config.body === 'bus' || config.body === 'tractor'
          ? iv.wheels.slice(0, 2)
          : iv.wheels.length > 0
            ? [iv.wheels[0]]
            : [];

    let disposed = false;
    const rig: CarRig = {
      group,
      bodyPivot,
      wheels: iv.wheels,
      frontSteerPivots: steerWheels,
      headlights: iv.headlightMats,
      brakeLights: iv.brakeMats,
      flames: [],
      updateSuspensionIK: () => {},
      dispose: () => {
        disposed = true;
        iv.dispose();
        shadowGeo.dispose();
        shadowMat.dispose();
      },
    };

    const customMeta = getCustomModelMeta(config.customModelId);
    if (customMeta) {
      void loadCustomGlbModel(customMeta).then((proto) => {
        if (!proto || disposed) return;
        const glbClone = proto.clone(true);
        glbClone.scale.setScalar(Math.max(0.05, customMeta.scale));
        glbClone.rotation.set(
          THREE.MathUtils.degToRad(customMeta.rotationX),
          THREE.MathUtils.degToRad(customMeta.rotationY),
          THREE.MathUtils.degToRad(customMeta.rotationZ),
        );
        glbClone.position.y = customMeta.heightOffset;
        for (const child of bodyPivot.children) {
          child.visible = false;
        }
        bodyPivot.add(glbClone);
        const found = extractGlbWheels(glbClone);
        if (found.wheels.length > 0) {
          rig.wheels.length = 0;
          rig.wheels.push(...found.wheels);
        }
        if (found.frontSteerPivots.length > 0) {
          rig.frontSteerPivots.length = 0;
          rig.frontSteerPivots.push(...found.frontSteerPivots);
        }
        const lights = extractGlbLightMaterials(glbClone);
        if (lights.headLights.length > 0) {
          rig.headlights.length = 0;
          rig.headlights.push(...lights.headLights);
        }
        if (lights.brakeLights.length > 0) {
          rig.brakeLights.length = 0;
          rig.brakeLights.push(...lights.brakeLights);
        }
      });
    }

    return rig;
  }

  const disposables: { dispose: () => void }[] = [];
  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  const fProps = finishProps(config.finish);
  const tintHex = lightTintHex(config.lightTint);

  const liveryTex = createLiveryTexture(config.color, config.accentColor, config.livery, config.carNumber, maxAniso);
  const roundelTex = createNumberRoundelTexture(config.carNumber, config.accentColor);
  disposables.push(liveryTex, roundelTex);

  const flakeTex = getFlakeTexture(maxAniso);
  const useFlakes = config.finish === 'metallic' || config.finish === 'pearl';

  // Balanced automotive PBR car paint (non-washed-out satin-gloss clearcoat)
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: liveryTex,
    normalMap: useFlakes ? flakeTex : null,
    normalScale: new THREE.Vector2(0.06, 0.06),
    roughness: CAR_PAINT_PBR.roughness,
    metalness: CAR_PAINT_PBR.metalness,
    clearcoat: CAR_PAINT_PBR.clearcoat,
    clearcoatRoughness: CAR_PAINT_PBR.clearcoatRoughness,
    envMapIntensity: CAR_PAINT_PBR.envMapIntensity,
  });
  const solidPaintMat = new THREE.MeshPhysicalMaterial({
    color: config.color,
    normalMap: useFlakes ? flakeTex : null,
    normalScale: new THREE.Vector2(0.06, 0.06),
    roughness: CAR_PAINT_PBR.roughness,
    metalness: CAR_PAINT_PBR.metalness,
    clearcoat: CAR_PAINT_PBR.clearcoat,
    clearcoatRoughness: CAR_PAINT_PBR.clearcoatRoughness,
    envMapIntensity: CAR_PAINT_PBR.envMapIntensity,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: config.accentColor,
    roughness: CAR_PAINT_PBR.roughness,
    metalness: CAR_PAINT_PBR.metalness,
    clearcoat: CAR_PAINT_PBR.clearcoat,
    clearcoatRoughness: CAR_PAINT_PBR.clearcoatRoughness,
    envMapIntensity: CAR_PAINT_PBR.envMapIntensity,
  });
  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x181c23,
    roughness: 0.42,
    metalness: 0.28,
    clearcoat: 0.35,
    clearcoatRoughness: 0.28,
    envMapIntensity: 0.45,
  });
  const wellMat = new THREE.MeshStandardMaterial({
    color: 0x0b0d11,
    roughness: 0.95,
    metalness: 0.05,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c1624,
    roughness: 0.08,
    metalness: 0.12,
    clearcoat: 0.65,
    clearcoatRoughness: 0.08,
    reflectivity: 0.8,
    transparent: true,
    opacity: 0.86,
    envMapIntensity: 0.85,
  });
  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x1b1f26,
    roughness: 0.88,
    metalness: 0.05,
  });
  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9e0e8,
    roughness: 0.16,
    metalness: 0.92,
    envMapIntensity: 0.85,
  });
  const headlightLensMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.06,
    metalness: 0.08,
    clearcoat: 0.6,
    transparent: true,
    opacity: 0.36,
    envMapIntensity: 0.65,
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: tintHex,
    emissiveIntensity: 2.8,
    roughness: 0.1,
    toneMapped: false,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xef4444,
    emissiveIntensity: 1.85,
    roughness: 0.12,
    toneMapped: false,
  });
  const exhaustMat = chromeMat;
  const flameMat = new THREE.MeshBasicMaterial({
    color: tintHex,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  disposables.push(
    paintMat,
    solidPaintMat,
    accentMat,
    carbonMat,
    wellMat,
    glassMat,
    interiorMat,
    chromeMat,
    headlightLensMat,
    drlMat,
    brakeLightMat,
    flameMat,
  );

  // Soft grounded contact shadow
  const shadowGeo = new THREE.PlaneGeometry(3.35, 5.95);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.025;
  group.add(shadowMesh);
  disposables.push(shadowGeo, shadowMat);

  const wheels: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Object3D[] = [];
  const flames: THREE.Mesh[] = [];

  const addExhaustPair = (xOffset: number, y: number, z: number, radius = 0.105) => {
    const outerGeo = new THREE.CylinderGeometry(radius, radius * 1.05, 0.36, 18);
    outerGeo.rotateX(Math.PI / 2);
    const boreGeo = new THREE.CylinderGeometry(radius * 0.78, radius * 0.78, 0.38, 14);
    boreGeo.rotateX(Math.PI / 2);
    const flameGeo = new THREE.ConeGeometry(radius * 1.15, 1.4, 12);
    flameGeo.rotateX(-Math.PI / 2);
    flameGeo.translate(0, 0, -0.7);
    disposables.push(outerGeo, boreGeo, flameGeo);
    for (const s of [-1, 1]) {
      const pipe = new THREE.Mesh(outerGeo, exhaustMat);
      pipe.position.set(s * xOffset, y, z);
      const bore = new THREE.Mesh(boreGeo, wellMat);
      bore.position.set(s * xOffset, y, z - 0.015);
      bodyPivot.add(pipe, bore);
      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(s * xOffset, y, z - 0.16);
      flame.visible = false;
      bodyPivot.add(flame);
      flames.push(flame);
    }
  };

  let wheelPositions: [number, number, number, number, number][] = [];
  let spoilerY = 0.9;
  let spoilerZ = -2.0;
  let spoilerW = 1.9;

  if (config.body === 'formula') {
    // Sleek lofted open-wheel Formula monocoque + sculpted sidepods
    const monoStations: LoftStation[] = [
      { z: -2.0, halfW: 0.24, bottomY: 0.26, waistY: 0.44, topY: 0.54, shoulderIn: 0.25, crown: 0.04 },
      { z: -1.35, halfW: 0.42, bottomY: 0.24, waistY: 0.54, topY: 0.96, shoulderIn: 0.48, crown: 0.06 },
      { z: -0.65, halfW: 0.48, bottomY: 0.22, waistY: 0.58, topY: 1.04, shoulderIn: 0.52, crown: 0.06 },
      { z: 0.05, halfW: 0.44, bottomY: 0.22, waistY: 0.56, topY: 0.66, shoulderIn: 0.22, crown: 0.04 },
      { z: 0.95, halfW: 0.34, bottomY: 0.26, waistY: 0.48, topY: 0.62, shoulderIn: 0.28, crown: 0.06 },
      { z: 1.85, halfW: 0.23, bottomY: 0.25, waistY: 0.38, topY: 0.48, shoulderIn: 0.3, crown: 0.05 },
      { z: 2.55, halfW: 0.14, bottomY: 0.23, waistY: 0.31, topY: 0.36, shoulderIn: 0.35, crown: 0.04 },
    ];
    const monoGeo = createLoftedHull(monoStations, 18);
    const mono = new THREE.Mesh(monoGeo, paintMat);
    mono.castShadow = true;
    mono.receiveShadow = true;
    bodyPivot.add(mono);

    // Sculpted sidepod radiator cowls
    const podStations: LoftStation[] = [
      { z: -1.25, halfW: 0.22, bottomY: 0.24, waistY: 0.42, topY: 0.52, shoulderIn: 0.28, crown: 0.03 },
      { z: -0.55, halfW: 0.34, bottomY: 0.24, waistY: 0.52, topY: 0.66, shoulderIn: 0.24, crown: 0.04 },
      { z: 0.28, halfW: 0.33, bottomY: 0.24, waistY: 0.5, topY: 0.64, shoulderIn: 0.2, crown: 0.03 },
      { z: 0.68, halfW: 0.24, bottomY: 0.26, waistY: 0.44, topY: 0.56, shoulderIn: 0.18, crown: 0.02 },
    ];
    const podGeo = createLoftedHull(podStations, 14);
    const podL = new THREE.Mesh(podGeo, solidPaintMat);
    podL.position.x = -0.62;
    const podR = new THREE.Mesh(podGeo, solidPaintMat);
    podR.position.x = 0.62;
    podL.castShadow = true;
    podR.castShadow = true;
    bodyPivot.add(podL, podR);

    // Carbon floorplank & rear diffuser
    const floorGeo = new THREE.BoxGeometry(1.76, 0.08, 2.75);
    const floor = new THREE.Mesh(floorGeo, carbonMat);
    floor.position.set(0, 0.2, -0.35);
    floor.castShadow = true;
    bodyPivot.add(floor);

    // Curved front wing assembly
    const fWingGeo = new THREE.BoxGeometry(2.38, 0.06, 0.52);
    const fWing = new THREE.Mesh(fWingGeo, carbonMat);
    fWing.position.set(0, 0.2, 2.48);
    fWing.castShadow = true;
    const fFlapGeo = new THREE.BoxGeometry(2.32, 0.045, 0.26);
    const fFlap = new THREE.Mesh(fFlapGeo, accentMat);
    fFlap.position.set(0, 0.28, 2.3);
    fFlap.rotation.x = 0.26;
    const fEndGeo = new THREE.BoxGeometry(0.045, 0.26, 0.6);
    const fEndL = new THREE.Mesh(fEndGeo, accentMat);
    fEndL.position.set(-1.19, 0.3, 2.44);
    const fEndR = new THREE.Mesh(fEndGeo, accentMat);
    fEndR.position.set(1.19, 0.3, 2.44);
    bodyPivot.add(fWing, fFlap, fEndL, fEndR);

    // Exposed suspension wishbones are articulated analytically via SuspensionCornerIK below

    // Driver helmet with glossy visor + titanium halo
    const helmetGeo = new THREE.SphereGeometry(0.24, 18, 16);
    const helmet = new THREE.Mesh(helmetGeo, accentMat);
    helmet.position.set(0, 0.85, -0.05);
    const visorGeo = new THREE.SphereGeometry(0.246, 16, 10, 0, Math.PI * 2, Math.PI * 0.3, Math.PI * 0.22);
    const visor = new THREE.Mesh(visorGeo, glassMat);
    visor.position.set(0, 0.85, -0.04);
    const haloGeo = new THREE.TorusGeometry(0.32, 0.036, 10, 22, Math.PI);
    haloGeo.rotateX(Math.PI / 2);
    const halo = new THREE.Mesh(haloGeo, carbonMat);
    halo.position.set(0, 0.95, 0.14);
    const pillarGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.32, 8);
    const hp = new THREE.Mesh(pillarGeo, carbonMat);
    hp.position.set(0, 0.82, 0.44);
    hp.rotation.x = 0.45;
    bodyPivot.add(helmet, visor, halo, hp);

    // Nose light & rear FIA rain light
    const nlGeo = new THREE.BoxGeometry(0.16, 0.05, 0.06);
    const nl = new THREE.Mesh(nlGeo, drlMat);
    nl.position.set(0, 0.33, 2.58);
    const rlGeo = new THREE.BoxGeometry(0.18, 0.16, 0.08);
    const rl = new THREE.Mesh(rlGeo, brakeLightMat);
    rl.position.set(0, 0.4, -2.02);
    bodyPivot.add(nl, rl);

    // Nose race number roundel
    const rGeo = new THREE.PlaneGeometry(0.42, 0.42);
    rGeo.rotateX(-Math.PI / 2 + 0.16);
    const rMat = new THREE.MeshBasicMaterial({ map: roundelTex, transparent: true });
    const roundel = new THREE.Mesh(rGeo, rMat);
    roundel.position.set(0, 0.58, 1.48);
    bodyPivot.add(roundel);

    addExhaustPair(0.14, 0.38, -1.96, 0.09);
    disposables.push(monoGeo, podGeo, floorGeo, fWingGeo, fFlapGeo, fEndGeo, helmetGeo, visorGeo, haloGeo, pillarGeo, nlGeo, rlGeo, rGeo, rMat);

    wheelPositions = [
      [-1.08, 0.38, 1.56, 0.38, 0.35],
      [1.08, 0.38, 1.56, 0.38, 0.35],
      [-1.12, 0.43, -1.42, 0.43, 0.46],
      [1.12, 0.43, -1.42, 0.43, 0.46],
    ];
    spoilerY = 0.62;
    spoilerZ = -2.06;
    spoilerW = 1.88;
  } else {
    // Sculpted lofted curves for Sports Coupe, Supra MK5, BMW M4 CSL, Muscle Fastback, and Athletic SUV
    const isMuscle = config.body === 'muscle';
    const isSuv = config.body === 'suv';
    const isSupra = config.body === 'supra_mk5';
    const isM4Csl = config.body === 'bmw_m4_csl';

    let bodyStations: LoftStation[] = [];
    let glassStations: LoftStation[] = [];
    let len = 4.56;
    let width = 2.02;

    if (isSuv) {
      len = 4.72;
      width = 2.14;
      bodyStations = [
        { z: -2.36, halfW: 0.9, bottomY: 0.42, waistY: 1.02, topY: 1.14, shoulderIn: 0.14, crown: 0.04, bellyRound: 0.18 },
        { z: -2.05, halfW: 1.04, bottomY: 0.38, waistY: 1.08, topY: 1.18, shoulderIn: 0.12, crown: 0.04, bellyRound: 0.16, archFlare: 0.05 },
        { z: -1.46, halfW: 1.06, bottomY: 0.38, waistY: 1.1, topY: 1.2, shoulderIn: 0.12, crown: 0.05, archFlare: 0.08 },
        { z: -0.65, halfW: 1.04, bottomY: 0.38, waistY: 1.08, topY: 1.18, shoulderIn: 0.12, crown: 0.05, bellyRound: 0.14 },
        { z: 0.48, halfW: 1.04, bottomY: 0.38, waistY: 1.08, topY: 1.18, shoulderIn: 0.13, crown: 0.06, bellyRound: 0.14 },
        { z: 1.44, halfW: 1.05, bottomY: 0.38, waistY: 1.04, topY: 1.15, shoulderIn: 0.14, crown: 0.07, archFlare: 0.08 },
        { z: 2.05, halfW: 0.98, bottomY: 0.4, waistY: 0.96, topY: 1.08, shoulderIn: 0.18, crown: 0.06, bellyRound: 0.16 },
        { z: 2.36, halfW: 0.84, bottomY: 0.44, waistY: 0.88, topY: 0.98, shoulderIn: 0.2, crown: 0.05, bellyRound: 0.2 },
      ];
      glassStations = [
        { z: -2.02, halfW: 0.86, bottomY: 1.08, waistY: 1.28, topY: 1.66, shoulderIn: 0.22, crown: 0.07 },
        { z: -1.45, halfW: 0.9, bottomY: 1.1, waistY: 1.38, topY: 1.74, shoulderIn: 0.22, crown: 0.08 },
        { z: -0.35, halfW: 0.9, bottomY: 1.1, waistY: 1.38, topY: 1.75, shoulderIn: 0.22, crown: 0.08 },
        { z: 0.45, halfW: 0.88, bottomY: 1.1, waistY: 1.32, topY: 1.66, shoulderIn: 0.24, crown: 0.07 },
        { z: 0.92, halfW: 0.84, bottomY: 1.12, waistY: 1.16, topY: 1.22, shoulderIn: 0.2, crown: 0.03 },
      ];
      wheelPositions = [
        [-1.02, 0.48, 1.44, 0.48, 0.38],
        [1.02, 0.48, 1.44, 0.48, 0.38],
        [-1.03, 0.49, -1.46, 0.49, 0.4],
        [1.03, 0.49, -1.46, 0.49, 0.4],
      ];
      spoilerY = 1.66;
      spoilerZ = -1.98;
      spoilerW = 1.84;
    } else if (isMuscle) {
      len = 4.82;
      width = 2.08;
      bodyStations = [
        { z: -2.41, halfW: 0.88, bottomY: 0.28, waistY: 0.72, topY: 0.9, shoulderIn: 0.14, crown: 0.04, bellyRound: 0.18 },
        { z: -2.05, halfW: 1.0, bottomY: 0.24, waistY: 0.82, topY: 0.96, shoulderIn: 0.14, crown: 0.05 },
        { z: -1.42, halfW: 1.03, bottomY: 0.24, waistY: 0.86, topY: 0.98, shoulderIn: 0.14, crown: 0.06, archFlare: 0.075 },
        { z: -0.55, halfW: 0.98, bottomY: 0.24, waistY: 0.84, topY: 0.95, shoulderIn: 0.15, crown: 0.05, bellyRound: 0.14 },
        { z: 0.55, halfW: 0.99, bottomY: 0.24, waistY: 0.83, topY: 0.94, shoulderIn: 0.15, crown: 0.06, bellyRound: 0.14 },
        { z: 1.45, halfW: 1.02, bottomY: 0.24, waistY: 0.82, topY: 0.92, shoulderIn: 0.16, crown: 0.08, archFlare: 0.07 },
        { z: 2.08, halfW: 0.95, bottomY: 0.26, waistY: 0.72, topY: 0.84, shoulderIn: 0.18, crown: 0.07, bellyRound: 0.18 },
        { z: 2.41, halfW: 0.82, bottomY: 0.28, waistY: 0.62, topY: 0.74, shoulderIn: 0.22, crown: 0.05, bellyRound: 0.22 },
      ];
      glassStations = [
        { z: -1.68, halfW: 0.76, bottomY: 0.9, waistY: 0.94, topY: 0.99, shoulderIn: 0.25, crown: 0.03 },
        { z: -0.95, halfW: 0.82, bottomY: 0.88, waistY: 1.08, topY: 1.24, shoulderIn: 0.26, crown: 0.08 },
        { z: -0.18, halfW: 0.84, bottomY: 0.88, waistY: 1.12, topY: 1.28, shoulderIn: 0.26, crown: 0.08 },
        { z: 0.55, halfW: 0.8, bottomY: 0.89, waistY: 1.02, topY: 1.12, shoulderIn: 0.28, crown: 0.05 },
        { z: 0.92, halfW: 0.74, bottomY: 0.88, waistY: 0.92, topY: 0.96, shoulderIn: 0.24, crown: 0.02 },
      ];
      wheelPositions = [
        [-0.98, 0.4, 1.45, 0.4, 0.34],
        [0.98, 0.4, 1.45, 0.4, 0.34],
        [-1.02, 0.42, -1.42, 0.42, 0.4],
        [1.02, 0.42, -1.42, 0.42, 0.4],
      ];
      spoilerY = 0.96;
      spoilerZ = -2.14;
      spoilerW = 1.9;
    } else if (isSupra) {
      // Toyota GR Supra MK5 (A90): long sweeping hood, tight waist, wide muscular rear haunches
      len = 4.38;
      width = 1.98;
      bodyStations = [
        { z: -2.19, halfW: 0.86, bottomY: 0.25, waistY: 0.72, topY: 0.92, shoulderIn: 0.16, crown: 0.06, bellyRound: 0.2 },
        { z: -1.82, halfW: 0.98, bottomY: 0.22, waistY: 0.82, topY: 0.98, shoulderIn: 0.16, crown: 0.07 },
        { z: -1.28, halfW: 1.04, bottomY: 0.2, waistY: 0.88, topY: 0.99, shoulderIn: 0.2, crown: 0.08, archFlare: 0.09 },
        { z: -0.45, halfW: 0.9, bottomY: 0.2, waistY: 0.78, topY: 0.88, shoulderIn: 0.2, crown: 0.06, bellyRound: 0.16 },
        { z: 0.45, halfW: 0.93, bottomY: 0.2, waistY: 0.78, topY: 0.86, shoulderIn: 0.2, crown: 0.07, bellyRound: 0.16 },
        { z: 1.32, halfW: 0.99, bottomY: 0.21, waistY: 0.79, topY: 0.86, shoulderIn: 0.22, crown: 0.08, archFlare: 0.075 },
        { z: 1.92, halfW: 0.88, bottomY: 0.22, waistY: 0.6, topY: 0.68, shoulderIn: 0.26, crown: 0.07, bellyRound: 0.22 },
        { z: 2.19, halfW: 0.66, bottomY: 0.24, waistY: 0.46, topY: 0.52, shoulderIn: 0.3, crown: 0.05, bellyRound: 0.26 },
      ];
      glassStations = [
        { z: -1.66, halfW: 0.66, bottomY: 0.88, waistY: 0.94, topY: 0.98, shoulderIn: 0.26, crown: 0.04 },
        { z: -1.04, halfW: 0.74, bottomY: 0.84, waistY: 1.04, topY: 1.2, shoulderIn: 0.3, crown: 0.09 },
        { z: -0.28, halfW: 0.76, bottomY: 0.84, waistY: 1.08, topY: 1.25, shoulderIn: 0.3, crown: 0.1 },
        { z: 0.36, halfW: 0.72, bottomY: 0.82, waistY: 0.98, topY: 1.08, shoulderIn: 0.28, crown: 0.06 },
        { z: 0.72, halfW: 0.66, bottomY: 0.8, waistY: 0.84, topY: 0.88, shoulderIn: 0.26, crown: 0.03 },
      ];
      wheelPositions = [
        [-0.93, 0.38, 1.32, 0.38, 0.34],
        [0.93, 0.38, 1.32, 0.38, 0.34],
        [-0.99, 0.4, -1.28, 0.4, 0.39],
        [0.99, 0.4, -1.28, 0.4, 0.39],
      ];
      spoilerY = 0.96;
      spoilerZ = -1.96;
      spoilerW = 1.84;
    } else if (isM4Csl) {
      // BMW M4 CSL (G82): chiseled track coupe stance, bold front fascia, sculpted CSL ducktail
      len = 4.79;
      width = 2.04;
      bodyStations = [
        { z: -2.39, halfW: 0.88, bottomY: 0.26, waistY: 0.74, topY: 0.94, shoulderIn: 0.14, crown: 0.05, bellyRound: 0.18 },
        { z: -2.02, halfW: 0.99, bottomY: 0.22, waistY: 0.82, topY: 0.96, shoulderIn: 0.14, crown: 0.05 },
        { z: -1.42, halfW: 1.03, bottomY: 0.21, waistY: 0.86, topY: 0.98, shoulderIn: 0.16, crown: 0.06, archFlare: 0.085 },
        { z: -0.5, halfW: 0.96, bottomY: 0.21, waistY: 0.82, topY: 0.92, shoulderIn: 0.16, crown: 0.05, bellyRound: 0.14 },
        { z: 0.52, halfW: 0.97, bottomY: 0.21, waistY: 0.82, topY: 0.92, shoulderIn: 0.16, crown: 0.06, bellyRound: 0.14 },
        { z: 1.44, halfW: 1.01, bottomY: 0.22, waistY: 0.81, topY: 0.9, shoulderIn: 0.18, crown: 0.06, archFlare: 0.075 },
        { z: 2.06, halfW: 0.94, bottomY: 0.23, waistY: 0.72, topY: 0.82, shoulderIn: 0.18, crown: 0.06, bellyRound: 0.18 },
        { z: 2.39, halfW: 0.8, bottomY: 0.25, waistY: 0.62, topY: 0.72, shoulderIn: 0.22, crown: 0.04, bellyRound: 0.22 },
      ];
      glassStations = [
        { z: -1.7, halfW: 0.76, bottomY: 0.88, waistY: 0.94, topY: 0.98, shoulderIn: 0.24, crown: 0.03 },
        { z: -1.0, halfW: 0.82, bottomY: 0.86, waistY: 1.08, topY: 1.28, shoulderIn: 0.24, crown: 0.07 },
        { z: -0.18, halfW: 0.84, bottomY: 0.86, waistY: 1.12, topY: 1.32, shoulderIn: 0.24, crown: 0.07 },
        { z: 0.52, halfW: 0.8, bottomY: 0.86, waistY: 1.02, topY: 1.12, shoulderIn: 0.26, crown: 0.05 },
        { z: 0.9, halfW: 0.74, bottomY: 0.86, waistY: 0.9, topY: 0.94, shoulderIn: 0.24, crown: 0.02 },
      ];
      wheelPositions = [
        [-0.97, 0.39, 1.44, 0.39, 0.35],
        [0.97, 0.39, 1.44, 0.39, 0.35],
        [-1.01, 0.41, -1.42, 0.41, 0.4],
        [1.01, 0.41, -1.42, 0.41, 0.4],
      ];
      spoilerY = 0.98;
      spoilerZ = -2.14;
      spoilerW = 1.9;
    } else {
      // Sculpted Sports Coupe (Apex GT) — sweeping curves & muscular rear haunches
      len = 4.56;
      width = 2.02;
      bodyStations = [
        { z: -2.28, halfW: 0.84, bottomY: 0.26, waistY: 0.68, topY: 0.86, shoulderIn: 0.16, crown: 0.05, bellyRound: 0.2 },
        { z: -1.9, halfW: 0.98, bottomY: 0.22, waistY: 0.78, topY: 0.92, shoulderIn: 0.16, crown: 0.06 },
        { z: -1.36, halfW: 1.03, bottomY: 0.21, waistY: 0.84, topY: 0.96, shoulderIn: 0.18, crown: 0.07, archFlare: 0.085 },
        { z: -0.45, halfW: 0.94, bottomY: 0.21, waistY: 0.78, topY: 0.89, shoulderIn: 0.18, crown: 0.06, bellyRound: 0.15 },
        { z: 0.45, halfW: 0.95, bottomY: 0.21, waistY: 0.76, topY: 0.86, shoulderIn: 0.18, crown: 0.05, bellyRound: 0.15 },
        { z: 1.38, halfW: 0.99, bottomY: 0.22, waistY: 0.76, topY: 0.84, shoulderIn: 0.2, crown: 0.06, archFlare: 0.075 },
        { z: 1.98, halfW: 0.9, bottomY: 0.23, waistY: 0.62, topY: 0.72, shoulderIn: 0.24, crown: 0.06, bellyRound: 0.2 },
        { z: 2.28, halfW: 0.72, bottomY: 0.25, waistY: 0.5, topY: 0.58, shoulderIn: 0.28, crown: 0.05, bellyRound: 0.24 },
      ];
      glassStations = [
        { z: -1.62, halfW: 0.68, bottomY: 0.86, waistY: 0.9, topY: 0.94, shoulderIn: 0.24, crown: 0.03 },
        { z: -0.92, halfW: 0.78, bottomY: 0.82, waistY: 1.02, topY: 1.18, shoulderIn: 0.28, crown: 0.08 },
        { z: -0.14, halfW: 0.8, bottomY: 0.82, waistY: 1.06, topY: 1.24, shoulderIn: 0.28, crown: 0.09 },
        { z: 0.58, halfW: 0.76, bottomY: 0.81, waistY: 0.98, topY: 1.08, shoulderIn: 0.28, crown: 0.06 },
        { z: 0.96, halfW: 0.68, bottomY: 0.78, waistY: 0.82, topY: 0.86, shoulderIn: 0.26, crown: 0.03 },
      ];
      wheelPositions = [
        [-0.95, 0.39, 1.38, 0.39, 0.34],
        [0.95, 0.39, 1.38, 0.39, 0.34],
        [-0.99, 0.41, -1.36, 0.41, 0.39],
        [0.99, 0.41, -1.36, 0.41, 0.39],
      ];
      spoilerY = 0.9;
      spoilerZ = -2.02;
      spoilerW = 1.88;
    }

    // Main curved lofted painted bodywork
    const hullGeo = createLoftedHull(bodyStations, 22);
    const hull = new THREE.Mesh(hullGeo, paintMat);
    hull.castShadow = true;
    hull.receiveShadow = true;
    bodyPivot.add(hull);
    disposables.push(hullGeo);

    // Sculpted glass canopy dome
    const glassGeo = createLoftedHull(glassStations, 18);
    const glass = new THREE.Mesh(glassGeo, glassMat);
    glass.castShadow = true;
    bodyPivot.add(glass);
    disposables.push(glassGeo);

    // Painted roof panel over the cabin crown
    const roofGeo = new THREE.BoxGeometry(width * (isSuv ? 0.62 : 0.5), 0.06, isSuv ? 1.85 : 0.95);
    const roof = new THREE.Mesh(roofGeo, solidPaintMat);
    roof.position.set(0, isSuv ? 1.79 : isMuscle ? 1.33 : 1.29, isSuv ? -0.82 : -0.34);
    roof.castShadow = true;
    bodyPivot.add(roof);
    disposables.push(roofGeo);

    // Dark interior seat, dashboard & steering wheel silhouettes visible behind glass / cockpit camera
    const seatGeo = new THREE.BoxGeometry(0.42, 0.44, 0.34);
    const sL = new THREE.Mesh(seatGeo, interiorMat);
    sL.position.set(-0.34, isSuv ? 1.28 : 0.95, -0.35);
    const sR = new THREE.Mesh(seatGeo, interiorMat);
    sR.position.set(0.34, isSuv ? 1.28 : 0.95, -0.35);
    const dashGeo = new THREE.BoxGeometry(1.18, 0.22, 0.36);
    const dash = new THREE.Mesh(dashGeo, interiorMat);
    dash.position.set(0, isSuv ? 1.18 : 0.88, 0.32);
    const wheelRimGeo = new THREE.TorusGeometry(0.145, 0.022, 8, 20);
    const steeringWheel = new THREE.Mesh(wheelRimGeo, carbonMat);
    steeringWheel.position.set(0.34, isSuv ? 1.26 : 0.96, 0.14);
    steeringWheel.rotation.x = -0.32;
    bodyPivot.add(sL, sR, dash, steeringWheel);
    disposables.push(seatGeo, dashGeo, wheelRimGeo);

    // Front carbon splitter wing with endplates & dive-plane canards + side aero skirts
    const splitGeo = new THREE.BoxGeometry(width * 0.98, 0.075, 0.78);
    const splitter = new THREE.Mesh(splitGeo, carbonMat);
    splitter.position.set(0, isSuv ? 0.37 : 0.19, len * 0.45);
    splitter.castShadow = true;
    const fEndGeo = new THREE.BoxGeometry(0.055, isSuv ? 0.18 : 0.22, 0.62);
    const fEndL = new THREE.Mesh(fEndGeo, accentMat);
    fEndL.position.set(-width * 0.48, isSuv ? 0.45 : 0.28, len * 0.45);
    const fEndR = new THREE.Mesh(fEndGeo, accentMat);
    fEndR.position.set(width * 0.48, isSuv ? 0.45 : 0.28, len * 0.45);
    bodyPivot.add(splitter, fEndL, fEndR);
    disposables.push(fEndGeo);

    const skirtGeo = new THREE.BoxGeometry(0.14, 0.09, len * 0.48);
    const skL = new THREE.Mesh(skirtGeo, carbonMat);
    skL.position.set(-width * 0.49, isSuv ? 0.38 : 0.21, 0);
    const skR = new THREE.Mesh(skirtGeo, carbonMat);
    skR.position.set(width * 0.49, isSuv ? 0.38 : 0.21, 0);
    bodyPivot.add(skL, skR);

    const diffGeo = new THREE.BoxGeometry(width * 0.78, 0.24, 0.28);
    const diffuser = new THREE.Mesh(diffGeo, carbonMat);
    diffuser.position.set(0, isSuv ? 0.44 : 0.28, -len * 0.475);
    bodyPivot.add(diffuser);
    const finGeo = new THREE.BoxGeometry(0.035, 0.2, 0.32);
    for (const fx of [-0.45, -0.15, 0.15, 0.45]) {
      const fin = new THREE.Mesh(finGeo, carbonMat);
      fin.position.set(fx, isSuv ? 0.43 : 0.27, -len * 0.485);
      bodyPivot.add(fin);
    }
    disposables.push(splitGeo, skirtGeo, diffGeo, finGeo);

    // Recessed fender wheel arches
    addWheelArches(bodyPivot, wheelPositions, isSuv ? carbonMat : solidPaintMat, wellMat, disposables);

    // Class-specific exterior sculpting
    if (isMuscle) {
      // Sculpted twin-nostril hood bulge / scoop
      const scoopGeo = new THREE.CylinderGeometry(0.32, 0.44, 1.15, 10);
      scoopGeo.rotateX(Math.PI / 2);
      scoopGeo.scale(1, 0.32, 1);
      const scoop = new THREE.Mesh(scoopGeo, carbonMat);
      scoop.position.set(0, 0.96, 1.15);
      bodyPivot.add(scoop);
      disposables.push(scoopGeo);
    } else if (isSuv) {
      // Sleek aluminum roof rails & front brushed skid plate
      const railGeo = new THREE.CylinderGeometry(0.036, 0.036, 1.95, 10);
      railGeo.rotateX(Math.PI / 2);
      const railL = new THREE.Mesh(railGeo, chromeMat);
      railL.position.set(-0.62, 1.84, -0.82);
      const railR = new THREE.Mesh(railGeo, chromeMat);
      railR.position.set(0.62, 1.84, -0.82);
      const skidGeo = new THREE.BoxGeometry(width * 0.56, 0.2, 0.18);
      const skid = new THREE.Mesh(skidGeo, chromeMat);
      skid.position.set(0, 0.48, len * 0.485);
      bodyPivot.add(railL, railR, skid);
      disposables.push(railGeo, skidGeo);
    } else if (isSupra) {
      // Integrated Supra GR ducktail lip + double-bubble carbon roof accent
      const duckGeo = new THREE.BoxGeometry(width * 0.72, 0.12, 0.26);
      const duck = new THREE.Mesh(duckGeo, solidPaintMat);
      duck.position.set(0, 0.95, -len * 0.47);
      duck.rotation.x = -0.22;
      const bubbleGeo = new THREE.CylinderGeometry(0.18, 0.2, 0.92, 12);
      bubbleGeo.rotateX(Math.PI / 2);
      bubbleGeo.scale(1.15, 0.3, 1);
      const bL = new THREE.Mesh(bubbleGeo, carbonMat);
      bL.position.set(-0.24, 1.32, -0.34);
      const bR = new THREE.Mesh(bubbleGeo, carbonMat);
      bR.position.set(0.24, 1.32, -0.34);
      bodyPivot.add(duck, bL, bR);
      disposables.push(duckGeo, bubbleGeo);
    } else if (isM4Csl) {
      // Iconic BMW M4 CSL twin-kidney grille border, yellow motorsport DRL tint & ducktail
      const kidneyGeo = new THREE.BoxGeometry(0.32, 0.38, 0.08);
      const rimTrimMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3, metalness: 0.55 });
      const borderGeo = new THREE.BoxGeometry(0.36, 0.42, 0.06);
      for (const s of [-1, 1]) {
        const kb = new THREE.Mesh(borderGeo, rimTrimMat);
        kb.position.set(s * 0.21, 0.51, len * 0.486);
        const k = new THREE.Mesh(kidneyGeo, wellMat);
        k.position.set(s * 0.21, 0.51, len * 0.492);
        bodyPivot.add(kb, k);
      }
      const cslDuckGeo = new THREE.BoxGeometry(width * 0.76, 0.16, 0.24);
      const cslDuck = new THREE.Mesh(cslDuckGeo, carbonMat);
      cslDuck.position.set(0, 0.98, -len * 0.478);
      cslDuck.rotation.x = -0.32;
      const cslRoofGeo = new THREE.BoxGeometry(width * 0.52, 0.055, 1.08);
      const cslRoof = new THREE.Mesh(cslRoofGeo, carbonMat);
      cslRoof.position.set(0, 1.34, -0.32);
      bodyPivot.add(cslDuck, cslRoof);
      // Yellow laser-style CSL DRL signature
      drlMat.emissive.setHex(0xfacc15);
      drlMat.emissiveIntensity = 3.2;
      disposables.push(kidneyGeo, rimTrimMat, borderGeo, cslDuckGeo, cslRoofGeo);
    }

    // Front recessed intake grille with horizontal slats
    const grilleGeo = new THREE.BoxGeometry(width * 0.54, isSuv ? 0.34 : 0.2, 0.12);
    const grille = new THREE.Mesh(grilleGeo, wellMat);
    grille.position.set(0, isSuv ? 0.72 : 0.38, len * 0.482);
    bodyPivot.add(grille);
    disposables.push(grilleGeo);

    // Sculpted projector headlight clusters with DRL signature bars + clear lens covers
    const hlHousingGeo = new THREE.BoxGeometry(0.46, isSuv ? 0.14 : 0.1, 0.16);
    const drlGeo = new THREE.BoxGeometry(0.4, 0.035, 0.05);
    const projGeo = new THREE.SphereGeometry(0.045, 10, 10);
    const lensGeo = new THREE.BoxGeometry(0.48, isSuv ? 0.15 : 0.11, 0.04);
    for (const s of [-1, 1]) {
      const hy = isSuv ? 0.88 : isMuscle ? 0.68 : 0.58;
      const hz = len * 0.456;
      const hx = s * (width * 0.32);

      const hBox = new THREE.Mesh(hlHousingGeo, wellMat);
      hBox.position.set(hx, hy, hz);
      hBox.rotation.y = s * -0.22;

      const drl = new THREE.Mesh(drlGeo, drlMat);
      drl.position.set(hx, hy - 0.025, hz + 0.06);
      drl.rotation.y = s * -0.22;

      const p1 = new THREE.Mesh(projGeo, drlMat);
      p1.position.set(hx - s * 0.08, hy + 0.015, hz + 0.05);

      const lens = new THREE.Mesh(lensGeo, headlightLensMat);
      lens.position.set(hx, hy, hz + 0.08);
      lens.rotation.y = s * -0.22;

      bodyPivot.add(hBox, drl, p1, lens);
    }
    disposables.push(hlHousingGeo, drlGeo, projGeo, lensGeo);

    // Full-width / sculpted smoked LED taillight bar
    const tlY = isSuv ? 1.0 : isMuscle ? 0.78 : 0.74;
    const tlZ = -len * 0.486;
    const tlHousingGeo = new THREE.BoxGeometry(width * 0.78, 0.11, 0.08);
    const tlBarGeo = new THREE.BoxGeometry(width * 0.74, 0.048, 0.06);
    const tlHouse = new THREE.Mesh(tlHousingGeo, wellMat);
    tlHouse.position.set(0, tlY, tlZ);
    const tlBar = new THREE.Mesh(tlBarGeo, brakeLightMat);
    tlBar.position.set(0, tlY, tlZ - 0.03);
    bodyPivot.add(tlHouse, tlBar);
    disposables.push(tlHousingGeo, tlBarGeo);

    // Aerodynamic wing mirrors with stalks
    const mirrorGeo = new THREE.SphereGeometry(0.11, 12, 10);
    mirrorGeo.scale(1.25, 0.65, 0.8);
    const stalkGeo = new THREE.BoxGeometry(0.16, 0.04, 0.06);
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(mirrorGeo, solidPaintMat);
      m.position.set(s * (width * 0.52), isSuv ? 1.18 : isMuscle ? 0.94 : 0.88, 0.52);
      const st = new THREE.Mesh(stalkGeo, carbonMat);
      st.position.set(s * (width * 0.44), isSuv ? 1.14 : isMuscle ? 0.91 : 0.85, 0.52);
      bodyPivot.add(m, st);
    }
    disposables.push(mirrorGeo, stalkGeo);

    // Door race number roundels tucked smoothly on flanks
    const doorGeo = new THREE.PlaneGeometry(0.5, 0.5);
    const doorMat = new THREE.MeshBasicMaterial({ map: roundelTex, transparent: true });
    for (const s of [-1, 1]) {
      const d = new THREE.Mesh(doorGeo, doorMat);
      d.position.set(s * (width * 0.486 + (isSuv ? 0.05 : 0.0)), isSuv ? 0.82 : 0.56, -0.05);
      d.rotation.y = s * (Math.PI / 2);
      bodyPivot.add(d);
    }
    disposables.push(doorGeo, doorMat);

    // Quad/dual gleaming chrome exhaust tips with dark inner bores
    addExhaustPair(isSuv ? 0.54 : 0.46, isSuv ? 0.4 : 0.27, -len * 0.488, 0.1);
    if (!isSuv) {
      addExhaustPair(0.68, 0.27, -len * 0.484, 0.085);
    }
  }

  // Mount revolved realistic spinning & steering wheels + articulated IK double-wishbone links
  const ikCorners: SuspensionCornerIK[] = [];
  const ikLinkGeo = new THREE.CylinderGeometry(config.body === 'formula' ? 0.024 : 0.028, config.body === 'formula' ? 0.024 : 0.028, 1, 8);
  const ikStrutGeo = new THREE.CylinderGeometry(0.036, 0.03, 1, 8);
  const ikStrutMat = new THREE.MeshStandardMaterial({
    color: config.accentColor,
    roughness: 0.28,
    metalness: 0.65,
  });
  disposables.push(ikLinkGeo, ikStrutGeo, ikStrutMat);

  const orientLink = (mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
    _ikDir.subVectors(b, a);
    const len = Math.max(0.05, _ikDir.length());
    mesh.position.addVectors(a, b).multiplyScalar(0.5);
    mesh.scale.set(1, len, 1);
    _ikDir.multiplyScalar(1 / len);
    mesh.quaternion.setFromUnitVectors(_ikUp, _ikDir);
  };

  wheelPositions.forEach(([wx, wy, wz, rad, w], idx) => {
    const { pivot, spinGroup } = buildWheel(rad, w, config.rimStyle, config.rimColor, config.accentColor, disposables);
    pivot.position.set(wx, wy, wz);
    group.add(pivot);
    wheels.push(spinGroup);
    if (idx < 2) frontSteerPivots.push(pivot);

    const side = wx < 0 ? -1 : 1;
    const innerX = side * (config.body === 'formula' ? 0.26 : 0.38);
    const upperChassisLocal = new THREE.Vector3(innerX, wy + (config.body === 'formula' ? 0.14 : 0.22), wz - 0.06);
    const lowerChassisLocal = new THREE.Vector3(innerX, wy - 0.09, wz + 0.06);
    const strutChassisLocal = new THREE.Vector3(innerX + side * 0.12, wy + (config.body === 'formula' ? 0.24 : 0.38), wz);

    const upperArmMesh = new THREE.Mesh(ikLinkGeo, carbonMat);
    const lowerArmMesh = new THREE.Mesh(ikLinkGeo, carbonMat);
    const strutMesh = new THREE.Mesh(ikStrutGeo, ikStrutMat);
    group.add(upperArmMesh, lowerArmMesh, strutMesh);

    ikCorners.push({
      wheelPivot: pivot,
      baseWheelX: wx,
      baseWheelY: wy,
      baseWheelZ: wz,
      upperChassisLocal,
      lowerChassisLocal,
      strutChassisLocal,
      upperArmMesh,
      lowerArmMesh,
      strutMesh,
    });
  });

  const updateSuspensionIK = (
    wheelTravel: [number, number, number, number],
    bodyRoll: number,
    bodyPitch: number,
  ) => {
    _ikEuler.set(bodyPitch, 0, bodyRoll, 'XYZ');
    _ikQuat.setFromEuler(_ikEuler);

    for (let i = 0; i < ikCorners.length; i++) {
      const c = ikCorners[i];
      const travel = wheelTravel[i];
      const side = c.baseWheelX < 0 ? -1 : 1;
      const hubY = c.baseWheelY + travel;
      c.wheelPivot.position.y = hubY;

      // Solve upper wishbone link from rotated chassis mount to upper knuckle pin
      _ikStart.copy(c.upperChassisLocal).applyQuaternion(_ikQuat).add(bodyPivot.position);
      _ikEnd.set(c.baseWheelX - side * 0.14, hubY + 0.12, c.baseWheelZ);
      orientLink(c.upperArmMesh, _ikStart, _ikEnd);

      // Solve lower wishbone link from rotated chassis mount to lower knuckle ball joint
      _ikStart.copy(c.lowerChassisLocal).applyQuaternion(_ikQuat).add(bodyPivot.position);
      _ikEnd.set(c.baseWheelX - side * 0.14, hubY - 0.08, c.baseWheelZ);
      orientLink(c.lowerArmMesh, _ikStart, _ikEnd);

      // Solve telescoping coilover strut linking chassis shock tower to lower knuckle
      _ikStart.copy(c.strutChassisLocal).applyQuaternion(_ikQuat).add(bodyPivot.position);
      _ikEnd.set(c.baseWheelX - side * 0.18, hubY - 0.03, c.baseWheelZ);
      orientLink(c.strutMesh, _ikStart, _ikEnd);
    }
  };

  // Run one initial IK solve so showroom stance is seated immediately
  updateSuspensionIK([0, 0, 0, 0], 0, 0);

  // Mount sculpted rear wing / spoiler
  const spoilerGroup = buildSpoiler(
    config.spoiler,
    spoilerY,
    spoilerZ,
    spoilerW,
    solidPaintMat,
    carbonMat,
    accentMat,
    disposables,
  );
  bodyPivot.add(spoilerGroup);

  let disposed = false;
  const rig: CarRig = {
    group,
    bodyPivot,
    wheels,
    frontSteerPivots,
    headlights: [drlMat],
    brakeLights: [brakeLightMat],
    flames,
    updateSuspensionIK,
    dispose: () => {
      disposed = true;
      disposables.forEach((d) => d.dispose());
    },
  };

  const customMeta = getCustomModelMeta(config.customModelId);
  if (customMeta) {
    // Load admin-uploaded custom .glb lazily; built-in car stays visible if loading fails
    void loadCustomGlbModel(customMeta).then((proto) => {
      if (!proto || disposed) return;
      const glbClone = proto.clone(true);
      glbClone.scale.setScalar(Math.max(0.05, customMeta.scale));
      glbClone.rotation.set(
        THREE.MathUtils.degToRad(customMeta.rotationX),
        THREE.MathUtils.degToRad(customMeta.rotationY),
        THREE.MathUtils.degToRad(customMeta.rotationZ),
      );
      glbClone.position.y = customMeta.heightOffset;
      const custom = applyGlbCustomization(glbClone, config, fProps, tintHex, disposables);
      for (const child of bodyPivot.children) {
        child.visible = false;
      }
      for (const child of group.children) {
        if (child !== bodyPivot && child !== shadowMesh) {
          child.visible = false;
        }
      }
      bodyPivot.add(glbClone);
      const found = extractGlbWheels(glbClone);
      if (found.wheels.length > 0) {
        rig.wheels.length = 0;
        rig.wheels.push(...found.wheels);
      }
      if (found.frontSteerPivots.length > 0) {
        rig.frontSteerPivots.length = 0;
        rig.frontSteerPivots.push(...found.frontSteerPivots);
      }
      if (custom.headLights.length > 0) {
        rig.headlights.length = 0;
        rig.headlights.push(...custom.headLights);
      }
      if (custom.brakeLights.length > 0) {
        rig.brakeLights.length = 0;
        rig.brakeLights.push(...custom.brakeLights);
      }
    });
  } else {
    // Load real CC0 .glb cars from /public/assets/cars/ and swap cleanly when ready
    void probeAndLoadCarGlb(config.body).then((proto) => {
      if (!proto || disposed) return;
      const glbClone = proto.clone(true);
      const custom = applyGlbCustomization(glbClone, config, fProps, tintHex, disposables);
      for (const child of bodyPivot.children) {
        child.visible = false;
      }
      for (const child of group.children) {
        if (child !== bodyPivot && child !== shadowMesh) {
          child.visible = false;
        }
      }
      bodyPivot.add(glbClone);
      const found = extractGlbWheels(glbClone);
      if (found.wheels.length > 0) {
        rig.wheels.length = 0;
        rig.wheels.push(...found.wheels);
      }
      if (found.frontSteerPivots.length > 0) {
        rig.frontSteerPivots.length = 0;
        rig.frontSteerPivots.push(...found.frontSteerPivots);
      }
      if (custom.headLights.length > 0) {
        rig.headlights.length = 0;
        rig.headlights.push(...custom.headLights);
      }
      if (custom.brakeLights.length > 0) {
        rig.brakeLights.length = 0;
        rig.brakeLights.push(...custom.brakeLights);
      }
    });
  }

  return rig;
}
