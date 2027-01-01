import * as THREE from 'three';
import type { GraphicsQuality } from '../shared/types.ts';
import { BUNDLED_HUMAN_MODELS, generateNpcIdentity } from './npcAi.ts';
import { loadAndInstantiateHuman, type RiggedHumanInstance } from './npcCharacterSystem.ts';
import { createContactShadowTexture } from './textures.ts';

let sharedAvatarShadowGeo: THREE.PlaneGeometry | null = null;
let sharedAvatarShadowMat: THREE.MeshBasicMaterial | null = null;
function getAvatarShadow(): { geo: THREE.PlaneGeometry; mat: THREE.MeshBasicMaterial } {
  if (!sharedAvatarShadowGeo || !sharedAvatarShadowMat) {
    sharedAvatarShadowGeo = new THREE.PlaneGeometry(0.95, 0.95);
    sharedAvatarShadowGeo.rotateX(-Math.PI / 2);
    sharedAvatarShadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
  }
  return { geo: sharedAvatarShadowGeo, mat: sharedAvatarShadowMat };
}

export interface PlayerAvatarRig {
  group: THREE.Group;
  updateWalk: (speed: number, timeSec: number, grounded?: boolean) => void;
  triggerVehicleTransition: (mode: 'enter' | 'exit', durationSec?: number) => void;
  setColor: (shirtHex: string) => void;
  dispose: () => void;
}

/** Realistic rigged adult player avatar loaded lazily via Rocketbox GLB (zero box mannequins) */
export function buildPlayerAvatar(shirtHex = '#EF4444'): PlayerAvatarRig {
  const group = new THREE.Group();
  const sh = getAvatarShadow();
  const shadow = new THREE.Mesh(sh.geo, sh.mat);
  shadow.position.y = 0.025;
  shadow.visible = false;
  group.add(shadow);

  let rig: RiggedHumanInstance | null = null;
  let disposed = false;
  let currentColor = shirtHex;
  let lastTimeSec = 0;

  const identity = generateNpcIdentity(0, 0, 1, BUNDLED_HUMAN_MODELS);
  const casualMale = BUNDLED_HUMAN_MODELS.find((m) => m.id === 'rb_sports_male_01') ?? BUNDLED_HUMAN_MODELS[0];
  identity.id = 'player_avatar';
  identity.name = 'Player';
  identity.modelId = casualMale.id;
  identity.modelSpec = casualMale;
  identity.tintStrength = 0.45;
  identity.topHex = new THREE.Color(shirtHex).getHex();

  void loadAndInstantiateHuman(identity).then((inst) => {
    if (disposed || !inst) return;
    inst.setShirtColor(currentColor);
    rig = inst;
    shadow.visible = true;
    group.add(inst.group);
  });

  return {
    group,
    updateWalk: (speed: number, timeSec: number, grounded = true) => {
      const dt = lastTimeSec > 0 ? Math.min(0.05, Math.max(0.001, timeSec - lastTimeSec)) : 0.016;
      lastTimeSec = timeSec;
      if (!rig) return;
      const absSpeed = Math.abs(speed);
      if (!grounded) {
        rig.setAiState('IDLE', 0);
        shadow.scale.setScalar(0.68);
      } else {
        shadow.scale.setScalar(1.0);
        if (absSpeed > 6.2) {
          rig.setAiState('RUN', absSpeed);
        } else if (absSpeed > 0.25) {
          rig.setAiState('WALK', absSpeed);
        } else {
          rig.setAiState('IDLE', 0);
        }
      }
      rig.update(dt, timeSec, true);
    },
    triggerVehicleTransition: (mode: 'enter' | 'exit', durationSec = 0.72) => {
      rig?.triggerVehicleTransition(mode, durationSec);
    },
    setColor: (nextHex: string) => {
      currentColor = nextHex;
      rig?.setShirtColor(nextHex);
    },
    dispose: () => {
      disposed = true;
      rig?.dispose();
    },
  };
}

export interface StoryNpcRig {
  group: THREE.Group;
  update: (timeSec: number, showMarker: boolean) => void;
  dispose: () => void;
}

/** Realistic rigged story NPC (Vikram Shetty) with glowing beacon marker — zero primitive box humans */
export function buildStoryNpc(shirtHex: string, markerColor = 0xf59e0b): StoryNpcRig {
  const root = new THREE.Group();
  const sh = getAvatarShadow();
  const shadow = new THREE.Mesh(sh.geo, sh.mat);
  shadow.position.y = 0.025;
  shadow.visible = false;
  root.add(shadow);

  let rig: RiggedHumanInstance | null = null;
  let disposed = false;
  let lastTimeSec = 0;

  const identity = generateNpcIdentity(2, 0, 1, BUNDLED_HUMAN_MODELS);
  const vendorSpec = BUNDLED_HUMAN_MODELS.find((m) => m.id === 'rb_delivery_male_01') ?? BUNDLED_HUMAN_MODELS[0];
  identity.id = 'story_vikram';
  identity.name = 'Vikram Shetty';
  identity.role = 'shopkeeper';
  identity.modelId = vendorSpec.id;
  identity.modelSpec = vendorSpec;
  identity.tintStrength = 0.32;
  identity.topHex = new THREE.Color(shirtHex).getHex();

  void loadAndInstantiateHuman(identity).then((inst) => {
    if (disposed || !inst) return;
    inst.setShirtColor(shirtHex);
    inst.setAiState('SHOP', 0);
    rig = inst;
    shadow.visible = true;
    root.add(inst.group);
  });

  const markerGeo = new THREE.OctahedronGeometry(0.32, 0);
  const markerMat = new THREE.MeshBasicMaterial({ color: markerColor });
  const marker = new THREE.Mesh(markerGeo, markerMat);
  marker.position.y = 2.55;
  root.add(marker);

  const ringGeo = new THREE.RingGeometry(0.75, 1.0, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: markerColor,
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.08;
  root.add(ring);

  return {
    group: root,
    update: (timeSec, showMarker) => {
      const dt = lastTimeSec > 0 ? Math.min(0.05, Math.max(0.001, timeSec - lastTimeSec)) : 0.016;
      lastTimeSec = timeSec;
      if (rig) {
        rig.update(dt, timeSec, true);
      }
      marker.visible = showMarker;
      ring.visible = showMarker;
      if (showMarker) {
        marker.position.y = 2.52 + Math.sin(timeSec * 3.2) * 0.16;
        marker.rotation.y = timeSec * 1.9;
        const p = 0.9 + Math.sin(timeSec * 3.5) * 0.12;
        ring.scale.set(p, 1, p);
      }
    },
    dispose: () => {
      disposed = true;
      rig?.dispose();
      markerGeo.dispose();
      markerMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
    },
  };
}

export interface RainSystem {
  object: THREE.LineSegments;
  update: (dt: number, camPos: THREE.Vector3, intensity: number) => void;
  dispose: () => void;
}

/** Lightweight zero-GC falling rain streaks centered around the active camera */
export function createRainSystem(quality: GraphicsQuality): RainSystem {
  const dropCount = quality === 'low' ? 320 : quality === 'medium' ? 680 : 1100;
  const radius = 58;
  const height = 42;

  const positions = new Float32Array(dropCount * 6);
  const offsets = new Float32Array(dropCount * 3);
  const speeds = new Float32Array(dropCount);

  for (let i = 0; i < dropCount; i++) {
    offsets[i * 3] = (Math.random() - 0.5) * radius * 2;
    offsets[i * 3 + 1] = Math.random() * height;
    offsets[i * 3 + 2] = (Math.random() - 0.5) * radius * 2;
    speeds[i] = 28 + Math.random() * 14;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: 0xcbe3ff,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });

  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.visible = false;

  return {
    object: lines,
    update: (dt, camPos, intensity) => {
      if (intensity <= 0.02) {
        lines.visible = false;
        return;
      }
      lines.visible = true;
      mat.opacity = 0.14 + intensity * 0.38;
      const arr = geo.attributes.position.array as Float32Array;
      const streakLen = 1.45 + intensity * 1.1;

      for (let i = 0; i < dropCount; i++) {
        let oy = offsets[i * 3 + 1] - speeds[i] * dt;
        if (oy < -4) oy += height;
        offsets[i * 3 + 1] = oy;

        const wx = camPos.x + offsets[i * 3];
        const wy = camPos.y - 6 + oy;
        const wz = camPos.z + offsets[i * 3 + 2];

        const base = i * 6;
        arr[base] = wx;
        arr[base + 1] = wy;
        arr[base + 2] = wz;
        arr[base + 3] = wx - 0.18;
        arr[base + 4] = wy - streakLen;
        arr[base + 5] = wz;
      }
      geo.attributes.position.needsUpdate = true;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

export interface MissionBeacon {
  group: THREE.Group;
  setTarget: (x: number, y: number, z: number, colorHex: number, active: boolean) => void;
  update: (timeSec: number) => void;
  dispose: () => void;
}

/** Crisp vertical light column + ground ring marking mission pickup / dropoff */
export function createMissionBeacon(): MissionBeacon {
  const group = new THREE.Group();
  group.visible = false;

  const colGeo = new THREE.CylinderGeometry(3.2, 3.2, 34, 16, 1, true);
  const colMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const col = new THREE.Mesh(colGeo, colMat);
  col.position.y = 17;

  const ringGeo = new THREE.RingGeometry(3.2, 4.4, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.22;

  group.add(col, ring);

  return {
    group,
    setTarget: (x, y, z, colorHex, active) => {
      group.visible = active;
      if (!active) return;
      group.position.set(x, y, z);
      colMat.color.setHex(colorHex);
      ringMat.color.setHex(colorHex);
    },
    update: (timeSec) => {
      if (!group.visible) return;
      const pulse = 1 + Math.sin(timeSec * 3.5) * 0.08;
      ring.scale.set(pulse, 1, pulse);
    },
    dispose: () => {
      colGeo.dispose();
      colMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
    },
  };
}
