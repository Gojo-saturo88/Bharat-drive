import * as THREE from 'three';
import { sampleBankedRoadY, type TrackDef, type TrackSample } from '../shared/tracks.ts';
import type { GraphicsQuality } from '../shared/types.ts';
import { addBoxCollider, addCylinderCollider, addLocalBoxCollider, type WorldCollider } from './worldColliders.ts';
import {
  createDhabaSignTexture,
  createHindiSignTexture,
  createMustardGroundTexture,
  createSpeedBreakerTexture,
  createTollSignTexture,
  HINDI_SHOP_SIGNS,
} from './indianTextures.ts';
import {
  createChamferedTowerGeo,
  createCrossTuftGeo,
  createDroopingFrondGeo,
  createLeafCanopyCardGeo,
  createLeafClusterTexture,
  createModernFacadePbr,
  createMustardTuftTexture,
  createPalmFrondTexture,
  createStoneAshlarPbr,
} from './realisticCityPbr.ts';
import { isPointInJunctionOpening } from './openWorldCity.ts';

export interface SpeedBreakerDef {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  halfWidth: number;
  radius: number;
}

export interface TrafficSignalState {
  sampleIndex: number;
  x: number;
  y: number;
  z: number;
  phaseOffset: number;
  state: 'green' | 'amber' | 'red';
  redMat: THREE.MeshStandardMaterial;
  amberMat: THREE.MeshStandardMaterial;
  greenMat: THREE.MeshStandardMaterial;
}

export interface BuiltIndianCity {
  group: THREE.Group;
  colliders: WorldCollider[];
  speedBreakers: SpeedBreakerDef[];
  trafficSignals: TrafficSignalState[];
  update: (timeSec: number, camPos: THREE.Vector3, nightFactor: number) => void;
  dispose: () => void;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeLocalGroup(
  cx: number,
  cz: number,
  list: { cx: number; cz: number; obj: THREE.Object3D; maxDistSq: number }[],
  maxDist: number,
): THREE.Group {
  const g = new THREE.Group();
  list.push({ cx, cz, obj: g, maxDistSq: maxDist * maxDist });
  return g;
}

function placeSample(obj: THREE.Object3D, s: TrackSample, lat: number, yOffset = 0, faceOut = false) {
  obj.position.set(s.x + s.nx * lat, sampleBankedRoadY(s, lat) + yOffset, s.z + s.nz * lat);
  if (faceOut) {
    // Rotate so +Z faces toward the road centerline
    obj.rotation.y = Math.atan2(-s.nx * Math.sign(lat || 1), -s.nz * Math.sign(lat || 1));
  } else {
    obj.rotation.y = Math.atan2(s.tx, s.tz);
  }
}

export function buildIndianCityProps(
  track: TrackDef,
  quality: GraphicsQuality,
  maxAniso: number,
): BuiltIndianCity {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const colliders: WorldCollider[] = [];
  const culledGroups: { cx: number; cz: number; obj: THREE.Object3D; maxDistSq: number }[] = [];
  const speedBreakers: SpeedBreakerDef[] = [];
  const trafficSignals: TrafficSignalState[] = [];
  const festivalLightMats: THREE.MeshStandardMaterial[] = [];
  const shopGlowMats: THREE.MeshStandardMaterial[] = [];
  const diyaMats: THREE.MeshStandardMaterial[] = [];
  const rand = seeded(20261230);

  const hw = track.roadWidth * 0.5;
  const samples = track.samples;
  const n = samples.length;

  // Shared materials & high-res PBR textures
  const shopFacadePbr = createModernFacadePbr(maxAniso, '#f0e5d4', '#f8f2e8', 411, true);
  const stonePbr = createStoneAshlarPbr(maxAniso, '#dfd0b8', 433);
  const tollTex = createTollSignTexture(maxAniso);
  const dhabaTex = createDhabaSignTexture(maxAniso);
  const speedBreakerTex = createSpeedBreakerTexture(maxAniso);
  const mustardTex = createMustardGroundTexture(maxAniso);
  const signTexList = HINDI_SHOP_SIGNS.map((d) => createHindiSignTexture(d, maxAniso));
  disposables.push(shopFacadePbr, stonePbr, tollTex, dhabaTex, speedBreakerTex, mustardTex, ...signTexList);

  const shopFacadeMat = new THREE.MeshStandardMaterial({
    map: shopFacadePbr.map,
    normalMap: shopFacadePbr.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: shopFacadePbr.roughnessMap,
    emissive: 0xffffff,
    emissiveMap: shopFacadePbr.emissiveMap,
    emissiveIntensity: 0.35,
    roughness: 1.0,
    metalness: 0.08,
    envMapIntensity: 0.9,
  });
  shopGlowMats.push(shopFacadeMat);
  const warmPlasterMat = new THREE.MeshStandardMaterial({ color: 0xf4e4c8, roughness: 0.84 });
  const terracottaMat = new THREE.MeshStandardMaterial({ color: 0xd06844, roughness: 0.78 });
  const saffronMat = new THREE.MeshStandardMaterial({ color: 0xe67c24, roughness: 0.68 });
  const creamStoneMat = new THREE.MeshStandardMaterial({
    map: stonePbr.map,
    normalMap: stonePbr.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: stonePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.88 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.38, metalness: 0.76 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xa2a9b2, roughness: 0.78 });
  const whitePaintMat = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.75 });
  const wireMat = new THREE.LineBasicMaterial({ color: 0x16191f, transparent: true, opacity: 0.85 });
  const speedBreakerMat = new THREE.MeshStandardMaterial({
    map: speedBreakerTex,
    roughness: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const mustardGroundMat = new THREE.MeshStandardMaterial({
    map: mustardTex,
    roughness: 0.96,
  });
  const shopWarmBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    emissive: 0xffb347,
    emissiveIntensity: 0.6,
    roughness: 0.25,
  });
  const diyaMat = new THREE.MeshStandardMaterial({
    color: 0xffe49e,
    emissive: 0xff9f1c,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });
  shopGlowMats.push(shopWarmBulbMat);
  diyaMats.push(diyaMat);

  const festColors = [0xffb703, 0xfb8500, 0xff006e, 0x06d6a0, 0xffe066];
  const festMats = festColors.map((hex) => {
    const m = new THREE.MeshStandardMaterial({
      color: hex,
      emissive: hex,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });
    festivalLightMats.push(m);
    return m;
  });

  disposables.push(
    shopFacadeMat,
    warmPlasterMat,
    terracottaMat,
    saffronMat,
    creamStoneMat,
    woodMat,
    darkMetalMat,
    concreteMat,
    whitePaintMat,
    wireMat,
    speedBreakerMat,
    mustardGroundMat,
    shopWarmBulbMat,
    diyaMat,
    ...festMats,
  );

  // =========================================================
  // 1. BAZAAR SHOPS (Instanced colourful blocks + Hindi signboards + chai stalls)
  // =========================================================
  const shopIndices: number[] = [];
  for (let i = 0; i < n - 2; i += 2) {
    const s = samples[i];
    if (s.zone !== 'city') continue;
    // Leave small gap for the flyover overpass at t ~ 0.095
    if (s.t > 0.082 && s.t < 0.112) continue;
    shopIndices.push(i);
  }

  const bazaarColors = [
    0xe89b6b, 0x4ea8a6, 0xe8b94d, 0xd86c70, 0x82b39b,
    0xf1d5a8, 0x6f96c4, 0xc76b4c, 0xd98aa0, 0xc9a87a, 0x6b9e78, 0xd6a55c,
  ];
  const awningColors = [0xdc2626, 0x0284c7, 0xd97706, 0x059669, 0xbe185d, 0x4338ca];
  const tankColors = [0x1e293b, 0x1d4ed8, 0x0f172a, 0xd97706, 0x334155];
  const dummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();

  const shopGeo = createChamferedTowerGeo(0.14, 4);
  const awningGeo = createChamferedTowerGeo(0.22, 2);
  const tankGeo = new THREE.CylinderGeometry(0.85, 0.85, 1.6, 14);
  const balconyGeo = createChamferedTowerGeo(0.24, 3);
  const acUnitGeo = createChamferedTowerGeo(0.2, 2);
  const winGlowGeo = new THREE.PlaneGeometry(1.55, 1.35);
  const signGeo = new THREE.PlaneGeometry(6.8, 2.1);
  const footGeo = createChamferedTowerGeo(0.08, 2);
  disposables.push(shopGeo, awningGeo, tankGeo, balconyGeo, acUnitGeo, winGlowGeo, signGeo, footGeo);

  const shopEntries: { x: number; y: number; z: number; rotY: number; w: number; h: number; d: number; hex: number; awningHex: number; side: number; idx: number }[] = [];
  shopIndices.forEach((sIdx) => {
    const s = samples[sIdx];
    const yaw = Math.atan2(s.tx, s.tz);
    ([-1, 1] as const).forEach((side) => {
      const w = 10.5 + rand() * 3.8;
      const d = 9.0 + rand() * 4.5;
      const h = 7.4 + rand() * 11.4; // 2–5 storey varied Indian street frontage
      const lat = side * (track.barrierOffset + 4.4 + d * 0.5);
      const sx = s.x + s.nx * lat;
      const sz = s.z + s.nz * lat;
      // Leave clean drive-through intersection mouths onto the expanded city road network
      if (isPointInJunctionOpening(sx, sz, 6.5)) return;
      shopEntries.push({
        x: sx,
        y: sampleBankedRoadY(s, side * track.barrierOffset),
        z: sz,
        rotY: yaw,
        w,
        h,
        d,
        hex: bazaarColors[Math.floor(rand() * bazaarColors.length)],
        awningHex: awningColors[Math.floor(rand() * awningColors.length)],
        side,
        idx: sIdx,
      });
    });
  });

  // Instanced shops
  const shopMesh = new THREE.InstancedMesh(shopGeo, shopFacadeMat, shopEntries.length);
  shopMesh.receiveShadow = true;
  shopMesh.castShadow = quality !== 'low';
  const awningMat = new THREE.MeshStandardMaterial({ roughness: 0.82 });
  const awningMesh = new THREE.InstancedMesh(awningGeo, awningMat, shopEntries.length);
  const tankMat = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.24 });
  const tankMesh = new THREE.InstancedMesh(tankGeo, tankMat, shopEntries.length);
  const balconyMat = new THREE.MeshPhysicalMaterial({ color: 0xdbeafe, roughness: 0.14, metalness: 0.35, clearcoat: 0.88, envMapIntensity: 1.25 });
  const acUnitMat = new THREE.MeshStandardMaterial({ color: 0xd8dce0, roughness: 0.42, metalness: 0.4 });
  const winGlowMat = new THREE.MeshStandardMaterial({
    color: 0x263447,
    emissive: 0xffc870,
    emissiveIntensity: 0.2,
    roughness: 0.12,
    metalness: 0.68,
  });
  shopGlowMats.push(winGlowMat);
  const footMat = new THREE.MeshStandardMaterial({ color: 0xbfb3a2, roughness: 0.92 });
  const footMesh = new THREE.InstancedMesh(footGeo, footMat, shopIndices.length * 2);
  disposables.push(awningMat, tankMat, balconyMat, acUnitMat, winGlowMat, footMat);

  const balMats: THREE.Matrix4[] = [];
  const balCols: number[] = [];
  const acMats: THREE.Matrix4[] = [];
  const winMats: THREE.Matrix4[] = [];
  const winCols: number[] = [];

  shopEntries.forEach((e, i) => {
    const s = samples[e.idx];
    dummy.position.set(e.x, e.y - 0.15, e.z);
    dummy.rotation.set(0, e.rotY, 0);
    dummy.scale.set(e.d, e.h, e.w);
    dummy.updateMatrix();
    shopMesh.setMatrixAt(i, dummy.matrix);
    tmpCol.setHex(e.hex);
    shopMesh.setColorAt(i, tmpCol);
    // Solid shop building collider (matches scale d, h, w and rotation.y = rotY)
    addBoxCollider(colliders, e.x, e.z, e.d * 0.5, e.w * 0.5, e.rotY, e.y - 0.2, e.y + e.h, 'shop');

    // Sleek overhanging chamfered canopy over the footpath
    const awnDist = e.d * 0.5 + 1.1;
    const ax = e.x - s.nx * e.side * awnDist;
    const az = e.z - s.nz * e.side * awnDist;
    dummy.position.set(ax, e.y + 3.65, az);
    dummy.rotation.set(0, e.rotY + (e.side > 0 ? Math.PI / 2 : -Math.PI / 2), 0);
    dummy.rotateX(0.22);
    dummy.scale.set(e.w * 0.84, 0.18, 2.7);
    dummy.updateMatrix();
    awningMesh.setMatrixAt(i, dummy.matrix);
    tmpCol.setHex(e.awningHex);
    awningMesh.setColorAt(i, tmpCol);

    // Rooftop water tank (charcoal/blue/amber Indian tanks)
    dummy.position.set(e.x + (rand() - 0.5) * 2.5, e.y + e.h + 0.65, e.z + (rand() - 0.5) * 2.5);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(0.8 + rand() * 0.45);
    dummy.updateMatrix();
    tankMesh.setMatrixAt(i, dummy.matrix);
    tmpCol.setHex(tankColors[Math.floor(rand() * tankColors.length)]);
    tankMesh.setColorAt(i, tmpCol);

    // Projecting upper-floor balconies, AC units, and warm night-lit window panes
    const floors = Math.floor((e.h - 4.2) / 3.4);
    const faceDist = e.d * 0.5 + 0.08;
    const faceYaw = Math.atan2(-s.nx * e.side, -s.nz * e.side);
    for (let fl = 0; fl < Math.min(floors, 3); fl++) {
      const fy = e.y + 6.4 + fl * 3.45;
      if (rand() < 0.72) {
        const bx = e.x - s.nx * e.side * (e.d * 0.5 + 0.58) + s.tx * ((rand() - 0.5) * 2.6);
        const bz = e.z - s.nz * e.side * (e.d * 0.5 + 0.58) + s.tz * ((rand() - 0.5) * 2.6);
        dummy.position.set(bx, fy - 0.88, bz);
        dummy.rotation.set(0, e.rotY, 0);
        dummy.scale.set(1.35, 1.05 + rand() * 0.2, 3.6 + rand() * 1.4);
        dummy.updateMatrix();
        balMats.push(dummy.matrix.clone());
        balCols.push(rand() < 0.5 ? e.hex : 0xebe3d5);
      }
      if (rand() < 0.55) {
        const shift = (rand() < 0.5 ? -1 : 1) * (e.w * 0.28);
        const acx = e.x - s.nx * e.side * (e.d * 0.5 + 0.24) + s.tx * shift;
        const acz = e.z - s.nz * e.side * (e.d * 0.5 + 0.24) + s.tz * shift;
        dummy.position.set(acx, fy - 0.05, acz);
        dummy.rotation.set(0, e.rotY, 0);
        dummy.scale.set(0.45, 0.58, 0.92);
        dummy.updateMatrix();
        acMats.push(dummy.matrix.clone());
      }
      for (let wi = -1; wi <= 1; wi++) {
        if (rand() < 0.38) continue;
        const wOff = wi * 2.85;
        dummy.position.set(
          e.x - s.nx * e.side * faceDist + s.tx * wOff,
          fy + 0.2,
          e.z - s.nz * e.side * faceDist + s.tz * wOff,
        );
        dummy.rotation.set(0, faceYaw, 0);
        dummy.scale.set(0.95, 0.95, 1);
        dummy.updateMatrix();
        winMats.push(dummy.matrix.clone());
        const warmRoll = rand();
        winCols.push(warmRoll > 0.72 ? 0xffe49e : warmRoll > 0.35 ? 0xf5c878 : 0x8fb8d8);
      }
    }
  });

  // Raised concrete footpaths running along the bazaar edges
  let fIdx = 0;
  shopIndices.forEach((sIdx) => {
    const s = samples[sIdx];
    const yaw = Math.atan2(s.tx, s.tz);
    ([-1, 1] as const).forEach((side) => {
      const lat = side * (hw + 2.4);
      const fx = s.x + s.nx * lat;
      const fz = s.z + s.nz * lat;
      if (isPointInJunctionOpening(fx, fz, 5.5)) return;
      dummy.position.set(fx, sampleBankedRoadY(s, side * hw) - 0.02, fz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(3.6, 0.24, 15.5);
      dummy.updateMatrix();
      footMesh.setMatrixAt(fIdx++, dummy.matrix);
    });
  });
  footMesh.count = fIdx;

  shopMesh.computeBoundingSphere();
  awningMesh.computeBoundingSphere();
  tankMesh.computeBoundingSphere();
  footMesh.computeBoundingSphere();
  group.add(shopMesh, awningMesh, tankMesh, footMesh);

  if (balMats.length > 0) {
    const balconyMesh = new THREE.InstancedMesh(balconyGeo, balconyMat, balMats.length);
    balMats.forEach((m, idx) => {
      balconyMesh.setMatrixAt(idx, m);
      tmpCol.setHex(balCols[idx]);
      balconyMesh.setColorAt(idx, tmpCol);
    });
    balconyMesh.receiveShadow = true;
    balconyMesh.computeBoundingSphere();
    group.add(balconyMesh);
  }
  if (acMats.length > 0) {
    const acMesh = new THREE.InstancedMesh(acUnitGeo, acUnitMat, acMats.length);
    acMats.forEach((m, idx) => acMesh.setMatrixAt(idx, m));
    acMesh.computeBoundingSphere();
    group.add(acMesh);
  }
  if (winMats.length > 0) {
    const winMesh = new THREE.InstancedMesh(winGlowGeo, winGlowMat, winMats.length);
    winMats.forEach((m, idx) => {
      winMesh.setMatrixAt(idx, m);
      tmpCol.setHex(winCols[idx]);
      winMesh.setColorAt(idx, tmpCol);
    });
    winMesh.computeBoundingSphere();
    group.add(winMesh);
  }

  // Hindi signboards & warm shop bulbs (distance-culled per shop cluster)
  const signMats = signTexList.map((tex) => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, emissive: 0x332211, emissiveIntensity: 0.18 }));
  disposables.push(...signMats);
  shopGlowMats.push(...signMats);

  const bulbGeo = new THREE.SphereGeometry(0.18, 6, 6);
  const stallRoofGeo = new THREE.BoxGeometry(4.4, 0.18, 3.0);
  const stallBaseGeo = new THREE.BoxGeometry(3.8, 1.05, 1.8);
  const kettleGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.36, 6);
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 3.2, 6);
  disposables.push(bulbGeo, stallRoofGeo, stallBaseGeo, kettleGeo, poleGeo);

  shopEntries.forEach((e, i) => {
    const s = samples[e.idx];
    const cg = makeLocalGroup(e.x, e.z, culledGroups, quality === 'low' ? 105 : quality === 'medium' ? 150 : 225);
    // Hindi signboard mounted on shop front facing road
    const sm = new THREE.Mesh(signGeo, signMats[i % signMats.length]);
    const dist = e.d * 0.5 + 0.18;
    sm.position.set(e.x - s.nx * e.side * dist, e.y + 4.9, e.z - s.nz * e.side * dist);
    sm.rotation.y = Math.atan2(-s.nx * e.side, -s.nz * e.side);
    cg.add(sm);

    // Every 4th shop slot: cozy roadside Chai Stall with canopy, counter, kettle & warm bulb
    if (i % 5 === 0) {
      const stall = new THREE.Group();
      const stallLat = e.side * (track.barrierOffset + 2.4);
      placeSample(stall, s, stallLat, 0.1, true);

      const counter = new THREE.Mesh(stallBaseGeo, woodMat);
      counter.position.set(0, 0.52, 0);
      const roof = new THREE.Mesh(stallRoofGeo, saffronMat);
      roof.position.set(0, 2.85, 0);
      roof.rotation.x = 0.12;
      const kettle = new THREE.Mesh(kettleGeo, concreteMat);
      kettle.position.set(0.6, 1.24, 0.2);
      const bulb = new THREE.Mesh(bulbGeo, shopWarmBulbMat);
      bulb.position.set(0, 2.58, 0.8);
      stall.add(counter, roof, kettle, bulb);
      for (const px of [-1.8, 1.8]) {
        for (const pz of [-1.1, 1.1]) {
          const p = new THREE.Mesh(poleGeo, darkMetalMat);
          p.position.set(px, 1.4, pz);
          stall.add(p);
        }
      }
      cg.add(stall);
      // Solid chai stall counter collider
      addBoxCollider(
        colliders,
        stall.position.x,
        stall.position.z,
        1.95,
        1.05,
        stall.rotation.y,
        stall.position.y,
        stall.position.y + 3.0,
        'stall',
      );
    }
    group.add(cg);
  });

  // =========================================================
  // 2. OVERHEAD WIRES & FESTIVAL MARIGOLD / FAIRY LIGHT STRINGS across bazaar lanes
  // =========================================================
  const wireStep = quality === 'low' ? 10 : 6;
  const mastGeo = new THREE.CylinderGeometry(0.11, 0.14, 9.6, 6);
  const festBulbGeo = new THREE.SphereGeometry(0.24, 6, 6);
  disposables.push(mastGeo, festBulbGeo);

  const festBulbMatrices: THREE.Matrix4[] = [];
  const festBulbColors: number[] = [];
  const wireCullDist = quality === 'low' ? 110 : quality === 'medium' ? 155 : 230;
  for (let i = 10; i < n - 12; i += wireStep) {
    const s = samples[i];
    if (s.zone !== 'city') continue;
    if (s.t > 0.08 && s.t < 0.115) continue;

    const cg = makeLocalGroup(s.x, s.z, culledGroups, wireCullDist);
    const poleLat = track.barrierOffset + 1.8;
    const baseY = s.y;

    for (const side of [-1, 1]) {
      const px = s.x + s.nx * side * poleLat;
      const pz = s.z + s.nz * side * poleLat;
      if (isPointInJunctionOpening(px, pz, 4.0)) continue;
      const pole = new THREE.Mesh(mastGeo, darkMetalMat);
      pole.position.set(px, baseY + 4.8, pz);
      cg.add(pole);
      addCylinderCollider(colliders, px, pz, 0.22, baseY - 0.2, baseY + 9.6, 'pole');
    }

    // Sagging tangled overhead utility wires crossing the lane
    for (let w = 0; w < 2; w++) {
      const pts: THREE.Vector3[] = [];
      const hBase = 8.4 + w * 0.55;
      for (let k = 0; k <= 8; k++) {
        const u = k / 8;
        const lat = THREE.MathUtils.lerp(-poleLat, poleLat, u);
        const sag = Math.sin(u * Math.PI) * (1.1 + w * 0.45);
        pts.push(new THREE.Vector3(s.x + s.nx * lat, baseY + hBase - sag, s.z + s.nz * lat));
      }
      const lGeo = new THREE.BufferGeometry().setFromPoints(pts);
      disposables.push(lGeo);
      cg.add(new THREE.Line(lGeo, wireMat));
    }

    // Collect festival marigold & fairy light bulbs for a single batched InstancedMesh draw call
    const festCount = quality === 'low' ? 9 : 13;
    for (let k = 1; k < festCount; k++) {
      const u = k / festCount;
      const lat = THREE.MathUtils.lerp(-poleLat + 0.6, poleLat - 0.6, u);
      const sag = Math.sin(u * Math.PI) * 1.45;
      dummy.position.set(s.x + s.nx * lat, baseY + 7.55 - sag, s.z + s.nz * lat);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      festBulbMatrices.push(dummy.matrix.clone());
      festBulbColors.push(festColors[(k + i) % festColors.length]);
    }
    group.add(cg);
  }
  const festInstMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  disposables.push(festInstMat);
  if (festBulbMatrices.length > 0) {
    const festInst = new THREE.InstancedMesh(festBulbGeo, festInstMat, festBulbMatrices.length);
    for (let idx = 0; idx < festBulbMatrices.length; idx++) {
      festInst.setMatrixAt(idx, festBulbMatrices[idx]);
      tmpCol.setHex(festBulbColors[idx]);
      festInst.setColorAt(idx, tmpCol);
    }
    festInst.computeBoundingSphere();
    group.add(festInst);
  }

  // =========================================================
  // 3. TEMPLES with domes / shikharas, arches & saffron flags
  // =========================================================
  const buildTemple = (scale = 1): THREE.Group => {
    const t = new THREE.Group();
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(16, 2.2, 16), creamStoneMat);
    plinth.position.y = 1.1;
    const hall = new THREE.Mesh(new THREE.BoxGeometry(11.5, 6.2, 11.5), terracottaMat);
    hall.position.y = 5.3;
    // Smooth curved LatheGeometry temple shikhara spire (replaces 8-sided cone)
    const shikharaPts: THREE.Vector2[] = [];
    for (let k = 0; k <= 12; k++) {
      const t = k / 12;
      shikharaPts.push(new THREE.Vector2(Math.max(0.4, 5.4 * Math.pow(1 - t * 0.88, 0.72)), t * 9.5));
    }
    const shikhara1 = new THREE.Mesh(new THREE.LatheGeometry(shikharaPts, 20), creamStoneMat);
    shikhara1.position.y = 8.4;
    const domeCap = new THREE.Mesh(new THREE.SphereGeometry(2.1, 18, 12), saffronMat);
    domeCap.position.y = 17.6;
    const kalash = new THREE.Mesh(new THREE.ConeGeometry(0.62, 2.8, 14), diyaMat);
    kalash.position.y = 20.2;

    // 4 curved corner chhatri domes
    const chGeo = new THREE.SphereGeometry(1.55, 16, 10);
    for (const sx of [-4.4, 4.4]) {
      for (const sz of [-4.4, 4.4]) {
        const d = new THREE.Mesh(chGeo, creamStoneMat);
        d.position.set(sx, 9.2, sz);
        const f = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.3, 12), saffronMat);
        f.position.set(sx, 11.2, sz);
        t.add(d, f);
      }
    }
    // Rounded arched gateway pillars
    const gatePillarGeo = new THREE.CylinderGeometry(0.62, 0.72, 5.2, 14);
    const gateL = new THREE.Mesh(gatePillarGeo, creamStoneMat);
    gateL.position.set(-3.1, 4.6, 6.2);
    const gateR = new THREE.Mesh(gatePillarGeo, creamStoneMat);
    gateR.position.set(3.1, 4.6, 6.2);
    const gateTop = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.3, 1.6), saffronMat);
    gateTop.position.set(0, 7.2, 6.2);

    // Tall saffron flag pole
    const fPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 8.5, 6), woodMat);
    fPole.position.set(0, 21.8, 0);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 0.08), saffronMat);
    flag.position.set(1.3, 25.0, 0);

    // Warm diyas lining plinth edge
    const dGeo = new THREE.SphereGeometry(0.28, 6, 6);
    for (let k = -3; k <= 3; k++) {
      const lamp = new THREE.Mesh(dGeo, diyaMat);
      lamp.position.set(k * 2.1, 2.35, 8.05);
      t.add(lamp);
    }

    t.add(plinth, hall, shikhara1, domeCap, kalash, gateL, gateR, gateTop, fPole, flag);
    t.scale.setScalar(scale);
    return t;
  };

  // Place 3 iconic temples: Old City East, River Ghat Bank, Mountain Ridge Shrine
  const templePlacements: { idx: number; lat: number; scale: number }[] = [
    { idx: Math.floor(n * 0.055), lat: -36, scale: 1.05 },
    { idx: Math.floor(n * 0.185), lat: 38, scale: 1.15 },
    { idx: Math.floor(n * 0.66), lat: 32, scale: 0.92 },
  ];
  templePlacements.forEach((tp) => {
    const s = samples[tp.idx];
    const temple = buildTemple(tp.scale);
    placeSample(temple, s, tp.lat, -0.4, true);
    group.add(temple);

    const sc = tp.scale;
    const baseY = temple.position.y;
    const yaw = temple.rotation.y;
    // Temple main hall & plinth collider
    addLocalBoxCollider(colliders, temple.position.x, temple.position.z, yaw, 0, -0.4 * sc, 7.8 * sc, 6.2 * sc, 0, baseY, baseY + 18 * sc, 'temple');
    // Two separate arched gateway pillars (open archway middle!)
    addLocalBoxCollider(colliders, temple.position.x, temple.position.z, yaw, -3.1 * sc, 6.2 * sc, 0.75 * sc, 0.75 * sc, 0, baseY, baseY + 7.2 * sc, 'arch');
    addLocalBoxCollider(colliders, temple.position.x, temple.position.z, yaw, 3.1 * sc, 6.2 * sc, 0.75 * sc, 0.75 * sc, 0, baseY, baseY + 7.2 * sc, 'arch');
  });

  // =========================================================
  // 4. FLYOVER OVERPASS crossing the City Boulevard (~t = 0.096)
  // =========================================================
  const flyIdx = Math.floor(n * 0.096);
  const flyS = samples[flyIdx];
  const flyGroup = new THREE.Group();
  placeSample(flyGroup, flyS, 0, 0, false);

  const deckGeo = new THREE.BoxGeometry(108, 1.9, 13.5);
  const deck = new THREE.Mesh(deckGeo, concreteMat);
  deck.position.y = 10.6;
  deck.castShadow = quality !== 'low';
  deck.receiveShadow = true;
  const parapetGeo = new THREE.BoxGeometry(108, 1.35, 0.7);
  const pF = new THREE.Mesh(parapetGeo, whitePaintMat);
  pF.position.set(0, 12.1, 6.4);
  const pB = new THREE.Mesh(parapetGeo, whitePaintMat);
  pB.position.set(0, 12.1, -6.4);

  const pierGeo = new THREE.CylinderGeometry(1.4, 1.85, 11, 16);
  const flyY = flyGroup.position.y;
  const flyYaw = flyGroup.rotation.y;
  for (const px of [-24, 24, -44, 44]) {
    const p = new THREE.Mesh(pierGeo, concreteMat);
    p.position.set(px, 5.2, 0);
    p.castShadow = quality !== 'low';
    flyGroup.add(p);
    // Solid flyover pier (vehicles drive cleanly between piers!)
    addLocalBoxCollider(colliders, flyGroup.position.x, flyGroup.position.z, flyYaw, px, 0, 1.65, 1.85, 0, flyY - 0.5, flyY + 10.6, 'bridge_pier');
  }
  // Elevated flyover deck collider (minY leaves full road clearance underneath!)
  addLocalBoxCollider(colliders, flyGroup.position.x, flyGroup.position.z, flyYaw, 0, 0, 54, 6.8, 0, flyY + 9.6, flyY + 12.8, 'bridge_pier');
  // Street lamps along flyover top
  const lampPostGeo = new THREE.CylinderGeometry(0.1, 0.14, 4.8, 6);
  for (const lx of [-38, -18, 0, 18, 38]) {
    const post = new THREE.Mesh(lampPostGeo, darkMetalMat);
    post.position.set(lx, 14.5, 6.1);
    const bulb = new THREE.Mesh(bulbGeo, shopWarmBulbMat);
    bulb.position.set(lx, 16.9, 5.8);
    flyGroup.add(post, bulb);
  }
  flyGroup.add(deck, pF, pB);
  group.add(flyGroup);
  disposables.push(deckGeo, parapetGeo, pierGeo, lampPostGeo);

  // =========================================================
  // 5. RIVER GHATS (stepped stone stairs descending to water + umbrellas + diyas)
  // =========================================================
  const ghatGroup = new THREE.Group();
  const stepGeo = new THREE.BoxGeometry(74, 0.65, 3.6);
  const ghatBaseX = 148;
  const ghatBaseZ = 345;
  ghatGroup.position.set(ghatBaseX, 0, ghatBaseZ);
  ghatGroup.rotation.y = Math.PI * 0.18;
  for (let st = 0; st < 11; st++) {
    const step = new THREE.Mesh(stepGeo, creamStoneMat);
    step.position.set(0, 3.2 - st * 0.44, st * 2.8);
    step.receiveShadow = true;
    ghatGroup.add(step);
  }
  // Colourful river ghat umbrellas & glowing evening diyas
  const umbGeo = new THREE.ConeGeometry(2.6, 1.35, 8);
  const umbPoleGeo = new THREE.CylinderGeometry(0.08, 0.08, 3.1, 6);
  for (let u = 0; u < 6; u++) {
    const ux = -26 + u * 10.4;
    const pole = new THREE.Mesh(umbPoleGeo, woodMat);
    pole.position.set(ux, 4.4, 2.2);
    const canopy = new THREE.Mesh(umbGeo, u % 2 === 0 ? saffronMat : terracottaMat);
    canopy.position.set(ux, 5.9, 2.2);
    ghatGroup.add(pole, canopy);
    addLocalBoxCollider(colliders, ghatBaseX, ghatBaseZ, ghatGroup.rotation.y, ux, 2.2, 0.18, 0.18, 0, 2.8, 6.2, 'pole');
  }
  // Solid stepped ghat riverbank retaining edge near water
  addLocalBoxCollider(colliders, ghatBaseX, ghatBaseZ, ghatGroup.rotation.y, 0, 27.5, 37, 1.4, 0, -2, 3.5, 'water_edge');
  const ghatDiyaGeo = new THREE.SphereGeometry(0.26, 6, 6);
  for (let d = 0; d < 18; d++) {
    const lamp = new THREE.Mesh(ghatDiyaGeo, diyaMat);
    lamp.position.set(-32 + d * 3.8, -0.35 + (d % 2) * 0.44, 26.5 + (d % 3) * 1.1);
    ghatGroup.add(lamp);
  }
  group.add(ghatGroup);
  disposables.push(stepGeo, umbGeo, umbPoleGeo, ghatDiyaGeo);

  // =========================================================
  // 6. TOLL PLAZA spanning the Highway (~t = 0.425)
  // =========================================================
  const tollIdx = Math.floor(n * 0.425);
  const tollS = samples[tollIdx];
  const tollGroup = new THREE.Group();
  placeSample(tollGroup, tollS, 0, 0, false);

  const canopyGeo = new THREE.BoxGeometry(track.roadWidth + 14, 1.6, 11.5);
  const canopy = new THREE.Mesh(canopyGeo, whitePaintMat);
  canopy.position.y = 7.6;
  canopy.castShadow = quality !== 'low';
  const canopyTrim = new THREE.Mesh(new THREE.BoxGeometry(track.roadWidth + 14.3, 0.55, 11.8), saffronMat);
  canopyTrim.position.y = 8.4;

  // Toll Hindi+English overhead signboard facing oncoming drivers
  const tollSignMat = new THREE.MeshStandardMaterial({
    map: tollTex,
    roughness: 0.35,
    emissive: 0x064e3b,
    emissiveIntensity: 0.25,
  });
  shopGlowMats.push(tollSignMat);
  const tollSignGeo = new THREE.PlaneGeometry(track.roadWidth + 8, 3.3);
  const tSignF = new THREE.Mesh(tollSignGeo, tollSignMat);
  tSignF.position.set(0, 7.65, -5.85);
  tSignF.rotation.y = Math.PI;
  const tSignB = new THREE.Mesh(tollSignGeo, tollSignMat);
  tSignB.position.set(0, 7.65, 5.85);

  // Toll booths positioned on the shoulders + center island (leaving wide fast drive-through lanes!)
  const boothGeo = new THREE.BoxGeometry(2.2, 3.2, 5.2);
  const tollY = tollGroup.position.y;
  const tollYaw = tollGroup.rotation.y;
  for (const bx of [-hw - 2.4, 0, hw + 2.4]) {
    const booth = new THREE.Mesh(boothGeo, whitePaintMat);
    booth.position.set(bx, 1.6, 0);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.4, 5.5), terracottaMat);
    roof.position.set(bx, 3.35, 0);
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 7.6, 0.9), concreteMat);
    pillar.position.set(bx, 3.8, 0);
    const lamp = new THREE.Mesh(bulbGeo, shopWarmBulbMat);
    lamp.position.set(bx, 6.7, 2.2);
    tollGroup.add(booth, roof, pillar, lamp);
    // Booth/pillar collider (leaves wide open drive-through lanes between booths!)
    addLocalBoxCollider(colliders, tollGroup.position.x, tollGroup.position.z, tollYaw, bx, 0, 1.15, 2.65, 0, tollY, tollY + 7.6, 'pillar');
  }
  // Elevated toll canopy (drive cleanly underneath!)
  addLocalBoxCollider(colliders, tollGroup.position.x, tollGroup.position.z, tollYaw, 0, 0, hw + 7, 5.8, 0, tollY + 6.8, tollY + 8.7, 'arch');
  // Raised boom barriers above the open drive-through lanes
  const boomGeo = new THREE.BoxGeometry(7.2, 0.16, 0.16);
  for (const sgn of [-1, 1]) {
    const boom = new THREE.Mesh(boomGeo, speedBreakerMat);
    boom.position.set(sgn * (hw * 0.48), 2.8, 1.4);
    boom.rotation.z = sgn * 0.72; // raised open for smooth racing!
    tollGroup.add(boom);
  }
  tollGroup.add(canopy, canopyTrim, tSignF, tSignB);
  group.add(tollGroup);
  disposables.push(canopyGeo, tollSignMat, tollSignGeo, boothGeo, boomGeo);

  // =========================================================
  // 7. HIGHWAY DHABAS & YELLOW MUSTARD FIELDS
  // =========================================================
  const dhabaSignMat = new THREE.MeshStandardMaterial({
    map: dhabaTex,
    roughness: 0.4,
    emissive: 0x3b1200,
    emissiveIntensity: 0.25,
  });
  shopGlowMats.push(dhabaSignMat);
  disposables.push(dhabaSignMat);

  const dhabaIdxs = [Math.floor(n * 0.465), Math.floor(n * 0.515), Math.floor(n * 0.70)];
  dhabaIdxs.forEach((dIdx, k) => {
    const s = samples[dIdx];
    const side = k % 2 === 0 ? 1 : -1;
    const dg = new THREE.Group();
    placeSample(dg, s, side * (track.barrierOffset + 12.5), 0, true);

    const shed = new THREE.Mesh(new THREE.BoxGeometry(16, 4.4, 9.5), warmPlasterMat);
    shed.position.y = 2.2;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(18.5, 0.5, 13.5), terracottaMat);
    roof.position.y = 4.65;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 3.2), dhabaSignMat);
    sign.position.set(0, 6.2, 6.2);
    // Warm string of lights under roof
    for (let b = -3; b <= 3; b++) {
      const bulb = new THREE.Mesh(bulbGeo, festMats[Math.abs(b) % festMats.length]);
      bulb.position.set(b * 2.2, 4.25, 6.5);
      dg.add(bulb);
    }
    // Charpoys (traditional woven cots) out front
    const cotGeo = new THREE.BoxGeometry(2.1, 0.48, 1.15);
    for (const cx of [-4.2, -1.2, 2.2, 5.1]) {
      const cot = new THREE.Mesh(cotGeo, woodMat);
      cot.position.set(cx, 0.35, 8.2);
      dg.add(cot);
    }
    dg.add(shed, roof, sign);
    group.add(dg);
    addBoxCollider(colliders, dg.position.x, dg.position.z, 8.2, 4.9, dg.rotation.y, dg.position.y, dg.position.y + 5.2, 'shop');
  });

  // Sweeping vibrant Yellow Mustard Fields flanking the Highway (alpha-cutout wildflower tufts, zero cones!)
  const fieldGeo = new THREE.PlaneGeometry(68, 68);
  fieldGeo.rotateX(-Math.PI / 2);
  const mustardTuftTex = createMustardTuftTexture(maxAniso);
  const mustardStalkGeo = createCrossTuftGeo(2.3, 1.55);
  const mustardStalkMat = new THREE.MeshStandardMaterial({
    map: mustardTuftTex,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.86,
  });
  const fieldSamples: number[] = [];
  for (let i = 0; i < n; i += 9) {
    if (samples[i].zone === 'highway' && (samples[i].t < 0.41 || samples[i].t > 0.445)) {
      fieldSamples.push(i);
    }
  }
  const stalksPerField = quality === 'low' ? 18 : quality === 'medium' ? 28 : 40;
  const totalStalks = Math.max(1, fieldSamples.length * stalksPerField);
  const mustardInst = new THREE.InstancedMesh(mustardStalkGeo, mustardStalkMat, totalStalks);
  let mIdx = 0;
  fieldSamples.forEach((fSIdx, fi) => {
    const s = samples[fSIdx];
    const side = fi % 2 === 0 ? 1 : -1;
    const fx = s.x + s.nx * side * (track.barrierOffset + 46);
    const fz = s.z + s.nz * side * (track.barrierOffset + 46);
    const fy = s.y - 0.85;
    const bed = new THREE.Mesh(fieldGeo, mustardGroundMat);
    bed.position.set(fx, fy, fz);
    bed.rotation.y = Math.atan2(s.tx, s.tz);
    bed.receiveShadow = true;
    group.add(bed);

    for (let k = 0; k < stalksPerField && mIdx < totalStalks; k++) {
      dummy.position.set(
        fx + (rand() - 0.5) * 60,
        fy,
        fz + (rand() - 0.5) * 60,
      );
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const sc = 0.85 + rand() * 0.65;
      dummy.scale.set(sc * 1.15, sc, sc * 1.15);
      dummy.updateMatrix();
      mustardInst.setMatrixAt(mIdx, dummy.matrix);
      tmpCol.setHSL(0.13 + (rand() - 0.5) * 0.02, 0.25, 0.88 + (rand() - 0.5) * 0.14);
      mustardInst.setColorAt(mIdx, tmpCol);
      mIdx++;
    }
  });
  mustardInst.computeBoundingSphere();
  group.add(mustardInst);
  disposables.push(fieldGeo, mustardTuftTex, mustardStalkGeo, mustardStalkMat);

  // =========================================================
  // 8. SPEED BREAKERS (yellow/black humps along Bazaar & near Toll)
  // =========================================================
  const breakerIdxs = [
    Math.floor(n * 0.04),
    Math.floor(n * 0.125),
    Math.floor(n * 0.165),
    Math.floor(n * 0.42),
    Math.floor(n * 0.955),
  ];
  const breakerGeo = new THREE.CylinderGeometry(0.32, 0.45, track.roadWidth - 1.2, 8, 1, false, 0, Math.PI);
  breakerGeo.rotateZ(Math.PI / 2);
  breakerGeo.scale(1, 0.58, 3.2);
  disposables.push(breakerGeo);

  breakerIdxs.forEach((bIdx) => {
    const s = samples[bIdx];
    const m = new THREE.Mesh(breakerGeo, speedBreakerMat);
    m.position.set(s.x, s.y + 0.03, s.z);
    m.rotation.y = Math.atan2(s.tx, s.tz);
    m.receiveShadow = true;
    group.add(m);
    speedBreakers.push({
      x: s.x,
      y: s.y,
      z: s.z,
      tx: s.tx,
      tz: s.tz,
      halfWidth: hw,
      radius: 2.2,
    });
  });

  // =========================================================
  // 9. TRAFFIC SIGNALS (Red / Amber / Green cycles that traffic obeys)
  // =========================================================
  const sigIdxs = [Math.floor(n * 0.075), Math.floor(n * 0.15), Math.floor(n * 0.435)];
  const sigPoleGeo = new THREE.CylinderGeometry(0.14, 0.18, 7.2, 6);
  const sigArmGeo = new THREE.BoxGeometry(5.6, 0.28, 0.28);
  const sigBoxGeo = new THREE.BoxGeometry(0.85, 2.2, 0.65);
  const sigLampGeo = new THREE.SphereGeometry(0.24, 8, 8);
  disposables.push(sigPoleGeo, sigArmGeo, sigBoxGeo, sigLampGeo);

  sigIdxs.forEach((sigIdx, k) => {
    const s = samples[sigIdx];
    const sigGroup = new THREE.Group();
    placeSample(sigGroup, s, hw + 1.4, 0, false);

    const pole = new THREE.Mesh(sigPoleGeo, darkMetalMat);
    pole.position.set(0, 3.6, 0);
    const arm = new THREE.Mesh(sigArmGeo, darkMetalMat);
    arm.position.set(-2.6, 6.8, 0);
    const box = new THREE.Mesh(sigBoxGeo, darkMetalMat);
    box.position.set(-4.8, 6.3, 0);

    const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.2 });
    const amberMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.2 });
    const greenMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 2.2 });
    disposables.push(redMat, amberMat, greenMat);

    const lR = new THREE.Mesh(sigLampGeo, redMat);
    lR.position.set(-4.8, 7.0, -0.35);
    const lA = new THREE.Mesh(sigLampGeo, amberMat);
    lA.position.set(-4.8, 6.3, -0.35);
    const lG = new THREE.Mesh(sigLampGeo, greenMat);
    lG.position.set(-4.8, 5.6, -0.35);

    sigGroup.add(pole, arm, box, lR, lA, lG);
    group.add(sigGroup);
    addCylinderCollider(colliders, sigGroup.position.x, sigGroup.position.z, 0.25, sigGroup.position.y, sigGroup.position.y + 7.2, 'pole');

    trafficSignals.push({
      sampleIndex: sigIdx,
      x: s.x,
      y: s.y,
      z: s.z,
      phaseOffset: k * 5.7,
      state: 'green',
      redMat,
      amberMat,
      greenMat,
    });
  });

  // =========================================================
  // 10. LUSH BOTANICAL BANYAN/NEEM & COASTAL ROYAL PALMS (Zero Minecraft icosahedrons!)
  // =========================================================
  const treeCount = quality === 'low' ? 62 : quality === 'medium' ? 112 : quality === 'high' ? 164 : 212;
  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.42, 1, 8);
  trunkGeo.translate(0, 0.5, 0);
  const treeCanopyGeo = createLeafCanopyCardGeo();
  treeCanopyGeo.scale(2.6, 2.2, 2.6);
  const frondGeo = createDroopingFrondGeo();
  const leafTex = createLeafClusterTexture(maxAniso, 809);
  const palmTex = createPalmFrondTexture(maxAniso);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x523b2c, roughness: 0.94 });
  const canopyMat = new THREE.MeshStandardMaterial({
    map: leafTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.78,
  });
  const palmMat = new THREE.MeshStandardMaterial({
    map: palmTex,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.72,
  });

  const broadList: { x: number; y: number; z: number; sc: number }[] = [];
  const palmList: { x: number; y: number; z: number; sc: number; tx: number; tz: number }[] = [];
  for (let i = 0; i < treeCount * 3 && broadList.length + palmList.length < treeCount; i++) {
    const s = samples[Math.floor(rand() * n)];
    if (s.zone === 'bridge' || s.zone === 'tunnel') continue;
    const side = rand() > 0.5 ? 1 : -1;
    const dist = s.zone === 'city'
      ? track.barrierOffset + 2.8 + rand() * 1.4 // sleek boulevard palms framing city street!
      : track.barrierOffset + 12 + rand() * 34;
    const tx = s.x + s.nx * side * dist;
    const tz = s.z + s.nz * side * dist;
    const sc = 0.78 + rand() * 0.65;
    if (s.zone === 'city' || rand() < 0.35) {
      palmList.push({ x: tx, y: s.y, z: tz, sc, tx: (rand() - 0.5) * 0.14, tz: (rand() - 0.5) * 0.14 });
    } else {
      broadList.push({ x: tx, y: s.y, z: tz, sc });
    }
    addCylinderCollider(colliders, tx, tz, 0.42 * sc, s.y - 0.2, s.y + 5.5 * sc, 'tree');
  }

  if (broadList.length > 0) {
    const bTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, broadList.length);
    const bCrowns = new THREE.InstancedMesh(treeCanopyGeo, canopyMat, broadList.length);
    broadList.forEach((b, i) => {
      const th = 5.2 * b.sc;
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(b.sc, th, b.sc);
      dummy.updateMatrix();
      bTrunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(b.x, b.y + th + 0.8 * b.sc, b.z);
      dummy.scale.set(b.sc * (1.05 + rand() * 0.3), b.sc * 0.92, b.sc * (1.05 + rand() * 0.3));
      dummy.updateMatrix();
      bCrowns.setMatrixAt(i, dummy.matrix);
      tmpCol.setHSL(0.26 + (rand() - 0.5) * 0.05, 0.36, 0.58 + rand() * 0.14);
      bCrowns.setColorAt(i, tmpCol);
    });
    bTrunks.computeBoundingSphere();
    bCrowns.computeBoundingSphere();
    group.add(bTrunks, bCrowns);
  }

  if (palmList.length > 0) {
    const frondsPer = 7;
    const pTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmList.length);
    const pFronds = new THREE.InstancedMesh(frondGeo, palmMat, palmList.length * frondsPer);
    let fi = 0;
    palmList.forEach((p, i) => {
      const th = 10.2 * p.sc;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.tx, rand() * Math.PI * 2, p.tz);
      dummy.scale.set(p.sc * 0.72, th, p.sc * 0.72);
      dummy.updateMatrix();
      pTrunks.setMatrixAt(i, dummy.matrix);

      const topX = p.x + Math.sin(p.tz) * -th * 0.82;
      const topZ = p.z + Math.sin(p.tx) * th * 0.82;
      const topY = p.y + th * 0.95;
      for (let f = 0; f < frondsPer; f++) {
        const yaw = (f / frondsPer) * Math.PI * 2 + rand() * 0.3;
        dummy.position.set(topX, topY, topZ);
        dummy.rotation.set(0.16 + (f % 2) * 0.2, yaw, 0);
        dummy.scale.setScalar(p.sc * (0.85 + rand() * 0.25));
        dummy.updateMatrix();
        pFronds.setMatrixAt(fi++, dummy.matrix);
      }
    });
    pTrunks.computeBoundingSphere();
    pFronds.computeBoundingSphere();
    group.add(pTrunks, pFronds);
  }
  disposables.push(trunkGeo, treeCanopyGeo, frondGeo, leafTex, palmTex, trunkMat, canopyMat, palmMat);

  // =========================================================
  // 11. URBAN STREET FURNITURE (Crosswalks, Bollards, Benches, Planters & Glass Bus Shelters)
  // =========================================================
  // Zebra crosswalks at traffic signal intersections + main downtown plaza
  const crossStripeGeo = new THREE.PlaneGeometry(0.68, 3.6);
  crossStripeGeo.rotateX(-Math.PI / 2);
  const crossMat = new THREE.MeshStandardMaterial({
    color: 0xe8edf2,
    roughness: 0.78,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const crossIdxs = [...sigIdxs, Math.floor(n * 0.025), Math.floor(n * 0.115)];
  const stripesPerCross = 9;
  const crosswalkMesh = new THREE.InstancedMesh(crossStripeGeo, crossMat, crossIdxs.length * stripesPerCross);
  let cwIdx = 0;
  crossIdxs.forEach((idx) => {
    const s = samples[idx % n];
    const yaw = Math.atan2(s.tx, s.tz);
    for (let k = 0; k < stripesPerCross; k++) {
      const lat = ((k / (stripesPerCross - 1)) - 0.5) * (track.roadWidth - 2.6);
      dummy.position.set(s.x + s.nx * lat, sampleBankedRoadY(s, lat) + 0.045, s.z + s.nz * lat);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      crosswalkMesh.setMatrixAt(cwIdx++, dummy.matrix);
    }
  });
  crosswalkMesh.computeBoundingSphere();
  crosswalkMesh.receiveShadow = true;
  group.add(crosswalkMesh);
  disposables.push(crossStripeGeo, crossMat);

  // Sidewalk bollards with reflective amber bands along city/bazaar curbs
  const bollardStep = quality === 'low' ? 14 : 9;
  const bollardPts: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < n; i += bollardStep) {
    const s = samples[i];
    if (s.zone !== 'city') continue;
    for (const side of [-1, 1] as const) {
      const lat = side * (hw + 1.05);
      const bx = s.x + s.nx * lat;
      const bz = s.z + s.nz * lat;
      if (isPointInJunctionOpening(bx, bz, 3.0)) continue;
      bollardPts.push({
        x: bx,
        y: sampleBankedRoadY(s, side * hw),
        z: bz,
      });
    }
  }
  if (bollardPts.length > 0) {
    const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.88, 10);
    postGeo.translate(0, 0.44, 0);
    const bandGeo = new THREE.CylinderGeometry(0.116, 0.116, 0.12, 10);
    bandGeo.translate(0, 0.72, 0);
    const amberBandMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.35,
    });
    const postMesh = new THREE.InstancedMesh(postGeo, darkMetalMat, bollardPts.length);
    const bandMesh = new THREE.InstancedMesh(bandGeo, amberBandMat, bollardPts.length);
    bollardPts.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postMesh.setMatrixAt(idx, dummy.matrix);
      bandMesh.setMatrixAt(idx, dummy.matrix);
    });
    postMesh.computeBoundingSphere();
    bandMesh.computeBoundingSphere();
    group.add(postMesh, bandMesh);
    disposables.push(postGeo, bandGeo, amberBandMat);
  }

  // Street benches & concrete planter boxes with botanical leaf-card shrubs
  const furniturePts: { s: TrackSample; side: -1 | 1; lat: number }[] = [];
  for (let i = 10; i < n; i += quality === 'low' ? 32 : 20) {
    const s = samples[i];
    if (s.zone !== 'city') continue;
    const side: -1 | 1 = i % 40 < 20 ? 1 : -1;
    furniturePts.push({ s, side, lat: side * (track.barrierOffset + 2.1) });
  }
  if (furniturePts.length > 0) {
    const benchWoodMat = new THREE.MeshStandardMaterial({ color: 0x7c4a28, roughness: 0.82, metalness: 0.05 });
    const planterMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.88, metalness: 0.05 });
    const seatGeo = new THREE.BoxGeometry(2.1, 0.09, 0.56);
    const backGeo = new THREE.BoxGeometry(2.1, 0.38, 0.08);
    const legGeo = new THREE.BoxGeometry(0.1, 0.48, 0.52);
    const boxPlanterGeo = new THREE.BoxGeometry(1.5, 0.62, 1.5);
    const shrubGeo = createLeafCanopyCardGeo();
    shrubGeo.scale(0.68, 0.56, 0.68);

    const seats = new THREE.InstancedMesh(seatGeo, benchWoodMat, furniturePts.length);
    const backs = new THREE.InstancedMesh(backGeo, benchWoodMat, furniturePts.length);
    const legs = new THREE.InstancedMesh(legGeo, darkMetalMat, furniturePts.length * 2);
    const planters = new THREE.InstancedMesh(boxPlanterGeo, planterMat, furniturePts.length);
    const shrubs = new THREE.InstancedMesh(shrubGeo, canopyMat, furniturePts.length);

    let legIdx = 0;
    furniturePts.forEach((f, idx) => {
      const baseX = f.s.x + f.s.nx * f.lat;
      const baseZ = f.s.z + f.s.nz * f.lat;
      const baseY = sampleBankedRoadY(f.s, f.side * hw);
      const yaw = Math.atan2(f.s.tx, f.s.tz) + (f.side > 0 ? -Math.PI / 2 : Math.PI / 2);

      // Seat
      dummy.position.set(baseX, baseY + 0.48, baseZ);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      seats.setMatrixAt(idx, dummy.matrix);

      // Backrest slightly behind seat facing road
      dummy.position.set(baseX + Math.sin(yaw) * -0.24, baseY + 0.72, baseZ + Math.cos(yaw) * -0.24);
      dummy.rotation.set(0.12, yaw, 0);
      dummy.updateMatrix();
      backs.setMatrixAt(idx, dummy.matrix);

      // Legs
      for (const lx of [-0.82, 0.82]) {
        dummy.position.set(baseX + Math.cos(yaw) * lx, baseY + 0.24, baseZ - Math.sin(yaw) * lx);
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();
        legs.setMatrixAt(legIdx++, dummy.matrix);
      }

      // Companion planter box beside bench
      const px = baseX + f.s.tx * 2.25;
      const pz = baseZ + f.s.tz * 2.25;
      dummy.position.set(px, baseY + 0.31, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      planters.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(px, baseY + 0.96, pz);
      dummy.rotation.set(0, yaw + idx * 0.7, 0);
      dummy.updateMatrix();
      shrubs.setMatrixAt(idx, dummy.matrix);
      tmpCol.setHSL(0.28 + (rand() - 0.5) * 0.04, 0.38, 0.56 + rand() * 0.12);
      shrubs.setColorAt(idx, tmpCol);
    });
    seats.computeBoundingSphere();
    backs.computeBoundingSphere();
    legs.computeBoundingSphere();
    planters.computeBoundingSphere();
    shrubs.computeBoundingSphere();
    group.add(seats, backs, legs, planters, shrubs);
    disposables.push(benchWoodMat, planterMat, seatGeo, backGeo, legGeo, boxPlanterGeo, shrubGeo);
  }

  // Modern glass & steel bus shelters at key city stops
  const shelterStops = [Math.floor(n * 0.045), Math.floor(n * 0.105), Math.floor(n * 0.175)];
  const shelterRoofGeo = new THREE.BoxGeometry(5.2, 0.16, 2.2);
  const shelterGlassGeo = new THREE.BoxGeometry(5.0, 2.45, 0.08);
  const shelterSideGeo = new THREE.BoxGeometry(0.08, 2.45, 1.9);
  const shelterPillarGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.55, 8);
  const shelterAdGeo = new THREE.PlaneGeometry(0.95, 1.65);
  const shelterGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x8cc2dc,
    roughness: 0.1,
    metalness: 0.12,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const shelterAdMat = new THREE.MeshStandardMaterial({
    color: 0xfff3cc,
    emissive: 0xffc864,
    emissiveIntensity: 0.85,
    roughness: 0.3,
  });
  shopGlowMats.push(shelterAdMat);
  disposables.push(shelterRoofGeo, shelterGlassGeo, shelterSideGeo, shelterPillarGeo, shelterAdGeo, shelterGlassMat, shelterAdMat);

  shelterStops.forEach((idx, k) => {
    const s = samples[idx % n];
    const side = k % 2 === 0 ? 1 : -1;
    const sg = new THREE.Group();
    placeSample(sg, s, side * (track.barrierOffset + 2.85), 0, side < 0);
    const roof = new THREE.Mesh(shelterRoofGeo, darkMetalMat);
    roof.position.set(0, 2.6, 0);
    roof.castShadow = true;
    const back = new THREE.Mesh(shelterGlassGeo, shelterGlassMat);
    back.position.set(0, 1.32, 0.92);
    const sideP = new THREE.Mesh(shelterSideGeo, shelterGlassMat);
    sideP.position.set(-2.48, 1.32, 0);
    const adPanel = new THREE.Mesh(shelterAdGeo, shelterAdMat);
    adPanel.position.set(2.44, 1.35, 0);
    adPanel.rotation.y = -Math.PI / 2;
    sg.add(roof, back, sideP, adPanel);
    for (const px of [-2.35, 0, 2.35]) {
      const p = new THREE.Mesh(shelterPillarGeo, darkMetalMat);
      p.position.set(px, 1.28, 0.92);
      sg.add(p);
    }
    group.add(sg);
    addBoxCollider(colliders, sg.position.x, sg.position.z, 2.6, 1.1, sg.rotation.y, sg.position.y, sg.position.y + 2.7, 'stall');
  });

  return {
    group,
    colliders,
    speedBreakers,
    trafficSignals,
    update: (timeSec, camPos, nightFactor) => {
      // Distance-cull shop signs, chai stalls, overhead wires & festival bulbs near camera/player
      for (let i = 0; i < culledGroups.length; i++) {
        const cg = culledGroups[i];
        const dx = cg.cx - camPos.x;
        const dz = cg.cz - camPos.z;
        cg.obj.visible = dx * dx + dz * dz <= cg.maxDistSq;
      }

      // Cycle traffic signals: 9s green -> 2s amber -> 6s red (17s period)
      for (let i = 0; i < trafficSignals.length; i++) {
        const sig = trafficSignals[i];
        const phase = (timeSec + sig.phaseOffset) % 17;
        const nextState: 'green' | 'amber' | 'red' = phase < 9 ? 'green' : phase < 11 ? 'amber' : 'red';
        if (nextState !== sig.state) {
          sig.state = nextState;
          sig.redMat.emissiveIntensity = nextState === 'red' ? 3.5 : 0.12;
          sig.amberMat.emissiveIntensity = nextState === 'amber' ? 3.5 : 0.12;
          sig.greenMat.emissiveIntensity = nextState === 'green' ? 3.2 : 0.12;
        }
      }

      // Festival lights, shop bulbs & temple diyas brighten warmly at dusk & night
      const festGlow = 0.35 + nightFactor * 2.85 + Math.sin(timeSec * 3.8) * 0.25 * nightFactor;
      const festScale = 0.9 + nightFactor * 0.95 + Math.sin(timeSec * 3.8) * 0.08 * nightFactor;
      festInstMat.color.setRGB(festScale, festScale, festScale);
      for (let i = 0; i < festivalLightMats.length; i++) {
        festivalLightMats[i].emissiveIntensity = festGlow + Math.sin(timeSec * 4.5 + i * 1.4) * 0.2 * nightFactor;
      }
      const shopGlow = 0.18 + nightFactor * 1.65;
      for (let i = 0; i < shopGlowMats.length; i++) {
        shopGlowMats[i].emissiveIntensity = shopGlow;
      }
      const diyaGlow = 0.75 + nightFactor * 2.9 + Math.sin(timeSec * 7.2) * 0.25;
      for (let i = 0; i < diyaMats.length; i++) {
        diyaMats[i].emissiveIntensity = diyaGlow;
      }
    },
    dispose: () => {
      const seen = new Set<{ dispose: () => void }>();
      for (let i = 0; i < disposables.length; i++) {
        const d = disposables[i];
        if (!seen.has(d)) {
          seen.add(d);
          d.dispose();
        }
      }
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && !seen.has(mesh.geometry)) {
          seen.add(mesh.geometry);
          mesh.geometry.dispose();
        }
        const mat = mesh.material;
        if (Array.isArray(mat)) {
          for (let i = 0; i < mat.length; i++) {
            if (mat[i] && !seen.has(mat[i])) {
              seen.add(mat[i]);
              mat[i].dispose();
            }
          }
        } else if (mat && !seen.has(mat)) {
          seen.add(mat);
          mat.dispose();
        }
      });
    },
  };
}
