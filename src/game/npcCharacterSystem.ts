import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { GLTFAnimationPointerExtension } from '@needle-tools/three-animation-pointer';
import {
  BUNDLED_HUMAN_MODELS,
  type HumanAssetFormat,
  type HumanModelSpec,
  type HumanRigFamily,
  type NpcAiState,
  type NpcIdentity,
} from './npcAi.ts';
import {
  CharacterAnimationController,
  collectBoneRestQuats,
  collectRigBoneMap,
  retargetAnimationClip,
  sanitizeRocketboxClip,
  type CharacterAnimState,
} from './characterAnimationSystem.ts';
import {
  disposeObject3DResources,
  getSharedDracoLoader,
  onKtx2LoaderReady,
} from './glbLoader.ts';

export interface RiggedHumanInstance {
  group: THREE.Group;
  modelId: string;
  rigFamily: HumanRigFamily;
  format: HumanAssetFormat;
  getAnimState: () => CharacterAnimState;
  setAiState: (state: NpcAiState, moveSpeed: number, turnRateRad?: number) => void;
  triggerVehicleTransition: (mode: 'enter' | 'exit', durationSec?: number) => void;
  setLookTarget: (worldPos: THREE.Vector3 | null, amount: number) => void;
  setShirtColor: (hex: number | string) => void;
  update: (dt: number, timeSec: number, animateBones?: boolean) => void;
  dispose: () => void;
}

interface MixamoDonorClips {
  idle: THREE.AnimationClip | null;
  walk: THREE.AnimationClip | null;
  run: THREE.AnimationClip | null;
  talk: THREE.AnimationClip | null;
  look: THREE.AnimationClip | null;
  restQuats: Map<string, THREE.Quaternion>;
}

interface RocketboxClipBank {
  clips: Map<string, THREE.AnimationClip>;
}

interface LoadedHumanPrototype {
  spec: HumanModelSpec;
  scene: THREE.Object3D;
  baseScale: number;
  yOffset: number;
  nativeClips: THREE.AnimationClip[];
  isVrm: boolean;
  isMichellish: boolean;
}

// Shared lightweight smartphone prop for PHONE state (prop only, never a human mesh!)
let sharedPhoneGeo: THREE.BoxGeometry | null = null;
let sharedPhoneMat: THREE.MeshStandardMaterial | null = null;
function getPhoneProp(): { geo: THREE.BoxGeometry; mat: THREE.MeshStandardMaterial } {
  if (!sharedPhoneGeo) sharedPhoneGeo = new THREE.BoxGeometry(0.068, 0.138, 0.012);
  if (!sharedPhoneMat) {
    sharedPhoneMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.45,
      roughness: 0.2,
      metalness: 0.65,
    });
  }
  return { geo: sharedPhoneGeo, mat: sharedPhoneMat };
}

// Single GLTFLoader supporting GLB, GLTF, Meshopt, Draco, KTX2/BasisU, WebP Rocketbox, VRM 0.x/1.0, and KHR_animation_pointer
const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
gltfLoader.setDRACOLoader(getSharedDracoLoader());
onKtx2LoaderReady((ktx2) => gltfLoader.setKTX2Loader(ktx2));
gltfLoader.register((parser) => new VRMLoaderPlugin(parser));
gltfLoader.register((parser) => new GLTFAnimationPointerExtension(parser));

// Lazy ref-counted LRU prototype caches — models load strictly on demand with concurrency cap
const protoCache = new Map<string, LoadedHumanPrototype | null>();
const protoRefCount = new Map<string, number>();
const protoLastUsed = new Map<string, number>();
let protoTick = 0;
const inflightLoads = new Map<string, Promise<LoadedHumanPrototype | null>>();
let activeLoadCount = 0;
const MAX_CONCURRENT_LOADS = 2;
const loadWaitQueue: Array<() => void> = [];

export function getHumanCacheStats(): {
  cachedPrototypes: number;
  activeInstances: number;
} {
  let activeInstances = 0;
  for (const n of protoRefCount.values()) activeInstances += n;
  return {
    cachedPrototypes: protoCache.size,
    activeInstances,
  };
}

/** Evict unused cached human prototypes beyond maxEntries (never evicts actively spawned NPCs). */
export function trimHumanPrototypeCache(maxEntries: number): number {
  if (protoCache.size <= maxEntries) return 0;
  const candidates: Array<{ id: string; lastUsed: number }> = [];
  for (const [id, proto] of protoCache.entries()) {
    if (!proto) continue;
    if ((protoRefCount.get(id) ?? 0) > 0) continue;
    candidates.push({ id, lastUsed: protoLastUsed.get(id) ?? 0 });
  }
  candidates.sort((a, b) => a.lastUsed - b.lastUsed);
  let evicted = 0;
  for (const c of candidates) {
    if (protoCache.size <= maxEntries) break;
    const proto = protoCache.get(c.id);
    if (proto) disposeObject3DResources(proto.scene);
    protoCache.delete(c.id);
    protoRefCount.delete(c.id);
    protoLastUsed.delete(c.id);
    evicted++;
  }
  return evicted;
}

/** Dispose all cached human prototypes and shared smartphone prop geometry/material. */
export function disposeHumanPrototypeCache(): void {
  for (const proto of protoCache.values()) {
    if (proto) disposeObject3DResources(proto.scene);
  }
  protoCache.clear();
  protoRefCount.clear();
  protoLastUsed.clear();
  if (sharedPhoneGeo) {
    sharedPhoneGeo.dispose();
    sharedPhoneGeo = null;
  }
  if (sharedPhoneMat) {
    sharedPhoneMat.dispose();
    sharedPhoneMat = null;
  }
}

let rbAnimsPromise: Record<'male' | 'female', Promise<RocketboxClipBank | null> | undefined> = {
  male: undefined,
  female: undefined,
};
let mixamoDonorPromise: Promise<MixamoDonorClips | null> | null = null;
let customCatalogPromise: Promise<HumanModelSpec[]> | null = null;

async function withConcurrencyLimit<T>(fn: () => Promise<T>): Promise<T> {
  if (activeLoadCount >= MAX_CONCURRENT_LOADS) {
    await new Promise<void>((resolve) => loadWaitQueue.push(resolve));
  }
  activeLoadCount++;
  try {
    return await fn();
  } finally {
    activeLoadCount--;
    const next = loadWaitQueue.shift();
    if (next) next();
  }
}

async function headOk(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

async function safeLoadGltf(url: string): Promise<GLTF | null> {
  try {
    const ok = await headOk(url);
    if (!ok) return null;
    return await withConcurrencyLimit(() => gltfLoader.loadAsync(url));
  } catch {
    return null;
  }
}

function getRocketboxClipBank(gender: 'male' | 'female'): Promise<RocketboxClipBank | null> {
  if (!rbAnimsPromise[gender]) {
    const url =
      gender === 'female'
        ? '/models/humans/rocketbox/animations/rocketbox-anims-female.glb'
        : '/models/humans/rocketbox/animations/rocketbox-anims-male.glb';
    rbAnimsPromise[gender] = safeLoadGltf(url).then((gltf) => {
      if (!gltf) return null;
      const clips = new Map<string, THREE.AnimationClip>();
      for (const c of gltf.animations) {
        const lower = c.name.toLowerCase();
        const isTurn = lower.includes('turn_');
        const lockH =
          lower === 'walk' ||
          lower === 'stroll' ||
          lower === 'walk_start' ||
          lower === 'walk_stop' ||
          lower === 'sit_down_chair' ||
          lower === 'stand_up_chair' ||
          lower === 'phone_talk' ||
          isTurn;
        clips.set(lower, sanitizeRocketboxClip(c, lockH, isTurn));
      }
      return { clips };
    });
  }
  return rbAnimsPromise[gender]!;
}

function getMixamoDonorClips(): Promise<MixamoDonorClips | null> {
  if (!mixamoDonorPromise) {
    mixamoDonorPromise = safeLoadGltf('/models/humans/xbot_anims.glb').then((gltf) => {
      if (!gltf) return null;
      const find = (name: string) => gltf.animations.find((c) => c.name.toLowerCase().includes(name)) ?? null;
      return {
        idle: find('idle'),
        walk: find('walk'),
        run: find('run'),
        talk: find('agree'),
        look: find('headshake'),
        restQuats: collectBoneRestQuats(gltf.scene),
      };
    });
  }
  return mixamoDonorPromise;
}

/** Discover optional user-uploaded .glb / .gltf / .vrm human models from /api/world-models */
export function getAvailableHumanCatalog(): Promise<HumanModelSpec[]> {
  if (!customCatalogPromise) {
    customCatalogPromise = (async () => {
      const combined = [...BUNDLED_HUMAN_MODELS];
      try {
        const resp = await fetch('/api/world-models');
        if (resp.ok) {
          const list = (await resp.json()) as { id?: string; name?: string; category?: string; url?: string }[];
          if (Array.isArray(list)) {
            for (const item of list) {
              if (item.category !== 'human' || !item.url) continue;
              const ok = await headOk(item.url);
              if (!ok) continue;
              const lower = item.url.toLowerCase();
              const format: HumanAssetFormat = lower.endsWith('.vrm')
                ? 'vrm'
                : lower.endsWith('.gltf')
                  ? 'gltf'
                  : 'glb';
              combined.push({
                id: `custom_${item.id ?? combined.length}`,
                url: item.url,
                format,
                rigFamily: format === 'vrm' ? 'vrm' : 'mixamo',
                gender: (item.name ?? '').toLowerCase().includes('female') ? 'female' : 'male',
                roles: ['pedestrian', 'student', 'family', 'office_worker'],
                label: item.name ?? 'Custom Human',
              });
            }
          }
        }
      } catch {
        // Optional registry unavailable — proceed with bundled MIT assets
      }
      return combined;
    })();
  }
  return customCatalogPromise;
}

async function loadPrototypeOnDemand(spec: HumanModelSpec): Promise<LoadedHumanPrototype | null> {
  if (protoCache.has(spec.id)) {
    protoLastUsed.set(spec.id, ++protoTick);
    return protoCache.get(spec.id) ?? null;
  }
  if (inflightLoads.has(spec.id)) return inflightLoads.get(spec.id)!;

  const task = (async (): Promise<LoadedHumanPrototype | null> => {
    const gltf = await safeLoadGltf(spec.url);
    if (!gltf) {
      protoCache.set(spec.id, null);
      return null;
    }

    const vrm = (gltf.userData as { vrm?: VRM } | undefined)?.vrm;
    let scene: THREE.Object3D = gltf.scene;
    let isVrm = false;

    if (vrm) {
      isVrm = true;
      if (vrm.meta?.metaVersion === '0') {
        VRMUtils.rotateVRM0(vrm);
      }
      scene = vrm.scene;
    }

    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    const size = new THREE.Vector3();
    box.getSize(size);
    const targetHeight = spec.gender === 'female' ? 1.66 : 1.75;
    const rawH = Math.max(0.01, size.y);
    const baseScale = spec.rigFamily === 'rocketbox' ? 1.0 : targetHeight / rawH;
    const yOffset = spec.rigFamily === 'rocketbox' ? -box.min.y * 0.92 : -box.min.y * baseScale;

    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = true;
      }
    });

    const isMichellish = spec.id.includes('michelle') || scene.getObjectByName('mixamorig:Hips') !== undefined;
    const proto: LoadedHumanPrototype = {
      spec,
      scene,
      baseScale,
      yOffset,
      nativeClips: gltf.animations ?? [],
      isVrm,
      isMichellish,
    };
    protoCache.set(spec.id, proto);
    protoLastUsed.set(spec.id, ++protoTick);
    return proto;
  })();

  inflightLoads.set(spec.id, task);
  try {
    return await task;
  } finally {
    inflightLoads.delete(spec.id);
  }
}

const _tmpTint = new THREE.Color();

function tintMaterialClone(
  mesh: THREE.Mesh,
  identity: NpcIdentity,
  clonedMats: THREE.Material[],
  shirtMatRefs: THREE.MeshStandardMaterial[],
): void {
  const applyOne = (orig: THREE.Material): THREE.Material => {
    const name = (orig.name || mesh.name || '').toLowerCase();
    const isStandard = orig instanceof THREE.MeshStandardMaterial || orig instanceof THREE.MeshPhysicalMaterial;
    if (!isStandard) return orig;

    if (name.includes('eye') || name.includes('teeth') || name.includes('opacity') || name.includes('hair')) {
      if (identity.modelSpec.rigFamily === 'rocketbox' && (name.includes('opacity') || name.includes('hair'))) {
        const m = orig.clone();
        m.alphaTest = Math.max(m.alphaTest, 0.32);
        m.roughness = Math.max(0.75, m.roughness);
        clonedMats.push(m);
        return m;
      }
      return orig;
    }

    if (identity.modelSpec.rigFamily === 'rocketbox') {
      if (name.includes('body')) {
        const m = orig.clone();
        _tmpTint.setHex(identity.topHex).lerp(new THREE.Color(0xffffff), 1 - identity.tintStrength);
        m.color.copy(_tmpTint);
        m.roughness = Math.max(0.62, m.roughness);
        clonedMats.push(m);
        shirtMatRefs.push(m);
        return m;
      }
      if (name.includes('head')) {
        const m = orig.clone();
        _tmpTint.setHex(identity.skinHex).lerp(new THREE.Color(0xffffff), 0.72);
        m.color.copy(_tmpTint);
        m.roughness = Math.max(0.58, m.roughness);
        clonedMats.push(m);
        return m;
      }
      return orig;
    }

    if (name.includes('beard')) {
      const m = orig.clone();
      m.color.setHex(identity.beardHex);
      clonedMats.push(m);
      return m;
    }
    if (name.includes('headwear') || name.includes('cap') || name.includes('hat')) {
      const m = orig.clone();
      m.color.setHex(identity.headwearHex);
      clonedMats.push(m);
      return m;
    }
    if (name.includes('outfit_top') || name.includes('shirt') || name.includes('top')) {
      const m = orig.clone();
      m.color.setHex(identity.topHex);
      m.roughness = Math.max(0.58, m.roughness);
      clonedMats.push(m);
      shirtMatRefs.push(m);
      return m;
    }
    if (name.includes('outfit_bottom') || name.includes('pants') || name.includes('trouser')) {
      const m = orig.clone();
      m.color.setHex(identity.bottomHex);
      clonedMats.push(m);
      return m;
    }
    if (name.includes('footwear') || name.includes('shoe')) {
      const m = orig.clone();
      m.color.setHex(identity.shoeHex);
      clonedMats.push(m);
      return m;
    }
    if (name.includes('skin') || name.includes('body')) {
      const m = orig.clone();
      if (name.includes('ch03_body')) {
        _tmpTint.setHex(identity.topHex).lerp(new THREE.Color(0xffffff), 0.62);
        m.color.copy(_tmpTint);
      } else {
        m.color.setHex(identity.skinHex);
        m.roughness = 0.62;
      }
      clonedMats.push(m);
      shirtMatRefs.push(m);
      return m;
    }
    return orig;
  };

  if (Array.isArray(mesh.material)) {
    mesh.material = mesh.material.map(applyOne);
  } else if (mesh.material) {
    mesh.material = applyOne(mesh.material);
  }
}

export async function loadAndInstantiateHuman(identity: NpcIdentity): Promise<RiggedHumanInstance | null> {
  const proto = await loadPrototypeOnDemand(identity.modelSpec);
  if (!proto) return null;

  const group = new THREE.Group();
  let cloned: THREE.Object3D;
  let vrmRef: VRM | null = null;

  if (proto.isVrm) {
    const freshGltf = await safeLoadGltf(identity.modelSpec.url);
    if (!freshGltf) return null;
    const vrm = (freshGltf.userData as { vrm?: VRM } | undefined)?.vrm ?? null;
    if (vrm) {
      if (vrm.meta?.metaVersion === '0') VRMUtils.rotateVRM0(vrm);
      vrmRef = vrm;
      cloned = vrm.scene;
    } else {
      cloned = SkeletonUtils.clone(proto.scene);
    }
  } else {
    cloned = SkeletonUtils.clone(proto.scene);
  }

  const scale = proto.baseScale * identity.heightScale;
  cloned.scale.setScalar(scale);
  const baseModelY = proto.yOffset * identity.heightScale;
  cloned.position.y = baseModelY;
  group.add(cloned);

  const clonedMats: THREE.Material[] = [];
  const shirtMatRefs: THREE.MeshStandardMaterial[] = [];
  cloned.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      const lower = (m.name || '').toLowerCase();
      if (identity.modelSpec.id.startsWith('rpm_')) {
        if (lower.includes('beard') && !identity.showBeard) {
          m.visible = false;
          return;
        }
        if ((lower.includes('headwear') || lower.includes('hat')) && !identity.showHeadwear) {
          m.visible = false;
          return;
        }
      }
      tintMaterialClone(m, identity, clonedMats, shirtMatRefs);
    }
  });

  // Attach shared smartphone prop to right hand (hidden except in PHONE state)
  const bones = collectRigBoneMap(cloned);
  const boneRightHand =
    vrmRef?.humanoid?.getNormalizedBoneNode('rightHand') ??
    bones.get('Bip01 R Hand') ??
    bones.get('RightHand') ??
    null;

  let phoneMesh: THREE.Mesh | null = null;
  if (boneRightHand) {
    const p = getPhoneProp();
    phoneMesh = new THREE.Mesh(p.geo, p.mat);
    phoneMesh.position.set(0, 0.08, 0.04);
    phoneMesh.rotation.set(0.35, 0, 0);
    phoneMesh.visible = false;
    boneRightHand.add(phoneMesh);
  }

  // Assemble full clip map for unified CharacterAnimationController
  const clips: Partial<Record<CharacterAnimState, THREE.AnimationClip | null>> = {};
  if (identity.modelSpec.rigFamily === 'rocketbox') {
    const bank = await getRocketboxClipBank(identity.gender);
    if (bank) {
      clips.idle = bank.clips.get('idle') ?? bank.clips.get('idle_breathe') ?? null;
      clips.look_around = bank.clips.get('idle_look_around') ?? null;
      clips.walk_start = bank.clips.get('walk_start') ?? null;
      clips.walk = bank.clips.get('walk') ?? null;
      clips.stroll = bank.clips.get('stroll') ?? null;
      clips.walk_stop = bank.clips.get('walk_stop') ?? null;
      clips.turn_left = bank.clips.get('turn_left_90') ?? null;
      clips.turn_right = bank.clips.get('turn_right_90') ?? null;
      clips.sit_enter = bank.clips.get('sit_down_chair') ?? null;
      clips.sit_idle = bank.clips.get('sit_chair_idle') ?? null;
      clips.sit_exit = bank.clips.get('stand_up_chair') ?? null;
      clips.talk = bank.clips.get('talk') ?? null;
      clips.listen = bank.clips.get('listen') ?? null;
      clips.phone_talk = bank.clips.get('phone_talk') ?? null;
      clips.phone_text = bank.clips.get('phone_text') ?? null;
      clips.wave = bank.clips.get('wave') ?? null;
    }
  } else {
    const donor = await getMixamoDonorClips();
    if (donor) {
      const hipBob = proto.isMichellish || proto.isVrm ? 0 : 0.0085;
      const retarget = (c: THREE.AnimationClip | null, name: string, bob = 0) =>
        c ? retargetAnimationClip(c, donor.restQuats, bones, bob, name) : null;
      clips.idle = retarget(donor.idle, 'npc_idle', hipBob) ?? proto.nativeClips[0] ?? null;
      clips.walk = retarget(donor.walk, 'npc_walk', hipBob);
      clips.run = retarget(donor.run, 'npc_run', hipBob);
      clips.talk = retarget(donor.talk, 'npc_talk', 0);
      clips.look_around = retarget(donor.look, 'npc_look', 0);
    } else if (proto.nativeClips.length > 0) {
      clips.idle = proto.nativeClips[0];
    }
  }

  const controller = new CharacterAnimationController({
    root: cloned,
    outerGroup: group,
    rigFamily: identity.modelSpec.rigFamily,
    gender: identity.gender,
    baseModelY,
    vrmRef,
    seed: Math.round(identity.homeSampleDist * 10) + (identity.gender === 'female' ? 1 : 0),
    clips,
    phoneMesh,
  });

  const cachedId = identity.modelId;
  protoRefCount.set(cachedId, (protoRefCount.get(cachedId) ?? 0) + 1);
  protoLastUsed.set(cachedId, ++protoTick);
  let instanceDisposed = false;

  return {
    group,
    modelId: identity.modelId,
    rigFamily: identity.modelSpec.rigFamily,
    format: identity.modelSpec.format,
    getAnimState: () => controller.getState(),
    setAiState: (state, moveSpeed, turnRateRad = 0) => controller.setAiState(state, moveSpeed, turnRateRad),
    triggerVehicleTransition: (mode, durationSec) => controller.triggerVehicleTransition(mode, durationSec),
    setLookTarget: (worldPos, amount) => controller.setLookTarget(worldPos, amount),
    setShirtColor: (hex) => {
      for (const m of shirtMatRefs) m.color.set(hex);
    },
    update: (dt, timeSec, animateBones = true) => controller.update(dt, timeSec, animateBones),
    dispose: () => {
      if (instanceDisposed) return;
      instanceDisposed = true;
      const nextCount = Math.max(0, (protoRefCount.get(cachedId) ?? 1) - 1);
      protoRefCount.set(cachedId, nextCount);
      protoLastUsed.set(cachedId, ++protoTick);
      controller.dispose();
      for (const m of clonedMats) m.dispose();
      if (phoneMesh && boneRightHand) boneRightHand.remove(phoneMesh);
      if (vrmRef) VRMUtils.deepDispose(vrmRef.scene);
    },
  };
}
