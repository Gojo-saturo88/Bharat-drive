import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { getSharedDracoLoader, onKtx2LoaderReady, optimizeGlbMaterials } from './glbLoader.ts';

THREE.Cache.enabled = true;

export type GlbVehicleCategory = 'car' | 'bus' | 'truck' | 'bike';
export type NpcAnimState = 'idle' | 'walk' | 'run';

export interface ModelTransformSettings {
  scale: number;
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  heightOffset: number;
}

export interface ModelsManifest {
  npcs: string[];
  vehicles: Partial<Record<GlbVehicleCategory, string>>;
  transforms?: Record<string, ModelTransformSettings>;
}

export interface NpcGlbPrototype {
  url: string;
  scene: THREE.Group;
  clips: {
    idle: THREE.AnimationClip | null;
    walk: THREE.AnimationClip | null;
    run: THREE.AnimationClip | null;
  };
  allClips: THREE.AnimationClip[];
}

export interface NpcGlbInstance {
  group: THREE.Group;
  setState: (state: NpcAnimState, speed?: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

export interface VehicleGlbPrototype {
  category: GlbVehicleCategory;
  url: string;
  scene: THREE.Group;
  halfLength: number;
  halfWidth: number;
}

const VEHICLE_TARGET_LENGTH: Record<GlbVehicleCategory, number> = {
  car: 4.3,
  bus: 8.4,
  truck: 6.9,
  bike: 2.15,
};

const sharedLoader = new GLTFLoader();
sharedLoader.setMeshoptDecoder(MeshoptDecoder);
sharedLoader.setDRACOLoader(getSharedDracoLoader());
onKtx2LoaderReady((ktx2) => sharedLoader.setKTX2Loader(ktx2));

let manifestPromise: Promise<ModelsManifest> | null = null;
const npcProtoCache = new Map<string, Promise<NpcGlbPrototype | null>>();
const vehicleProtoCache = new Map<GlbVehicleCategory, Promise<VehicleGlbPrototype | null>>();

/** Fetch available optional CC0 .glb files from public/models/ and /admin uploads (zero 404s) */
export function fetchModelsManifest(): Promise<ModelsManifest> {
  if (!manifestPromise) {
    manifestPromise = fetch('/api/world-models')
      .then((res) => (res.ok ? res.json() : { npcs: [], vehicles: {} }))
      .then((data: Partial<ModelsManifest>) => ({
        npcs: Array.isArray(data.npcs) ? data.npcs : [],
        vehicles: data.vehicles && typeof data.vehicles === 'object' ? data.vehicles : {},
        transforms: data.transforms && typeof data.transforms === 'object' ? data.transforms : {},
      }))
      .catch(() => ({ npcs: [], vehicles: {}, transforms: {} }));
  }
  return manifestPromise;
}

function applyAdminTransform(wrapper: THREE.Group, tf: ModelTransformSettings | undefined): void {
  if (!tf) return;
  const s = Math.max(0.05, Math.min(25, Number(tf.scale) || 1));
  wrapper.scale.setScalar(s);
  wrapper.rotation.set(
    THREE.MathUtils.degToRad(Number(tf.rotationX) || 0),
    THREE.MathUtils.degToRad(Number(tf.rotationY) || 0),
    THREE.MathUtils.degToRad(Number(tf.rotationZ) || 0),
  );
  wrapper.position.y += Number(tf.heightOffset) || 0;
}

function classifyNpcClips(clips: THREE.AnimationClip[]): NpcGlbPrototype['clips'] {
  let idle: THREE.AnimationClip | null = null;
  let walk: THREE.AnimationClip | null = null;
  let run: THREE.AnimationClip | null = null;

  for (const clip of clips) {
    clip.optimize();
    const n = clip.name.toLowerCase();
    const isAction =
      n.includes('jump') ||
      n.includes('death') ||
      n.includes('punch') ||
      n.includes('slash') ||
      n.includes('kick') ||
      n.includes('hit') ||
      n.includes('clap');
    if (isAction) continue;
    if (!idle && (n.includes('idle') || n.includes('stand') || n.includes('breath'))) {
      idle = clip;
    } else if (!run && (n.includes('run') || n.includes('sprint') || n.includes('jog') || n.includes('fast'))) {
      run = clip;
    } else if (!walk && (n.includes('walk') || n.includes('step') || n.includes('move'))) {
      walk = clip;
    }
  }

  // Graceful fallbacks if a pack names clips generically
  if (!idle && clips.length > 0) idle = clips[0];
  if (!walk && clips.length > 1) walk = clips[1];
  if (!walk && idle) walk = idle;
  if (!run && walk) run = walk;

  return { idle, walk, run };
}

function loadGltf(url: string): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }> {
  return new Promise((resolve, reject) => {
    sharedLoader.load(url, resolve, undefined, reject);
  });
}

function normalizeGrounded(root: THREE.Group, targetSize: number, mode: 'height' | 'length'): { size: THREE.Vector3 } {
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return { size: new THREE.Vector3(1, 1.7, 1) };
  const rawSize = box.getSize(new THREE.Vector3());
  const dim =
    mode === 'height'
      ? Math.max(rawSize.y, 0.001)
      : Math.max(rawSize.z, rawSize.x, 0.001);
  const scale = targetSize / dim;
  root.scale.setScalar(scale);
  root.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(root);
  const center = scaledBox.getCenter(new THREE.Vector3());
  root.position.set(-center.x, -scaledBox.min.y, -center.z);
  root.updateMatrixWorld(true);

  return { size: scaledBox.getSize(new THREE.Vector3()) };
}

/** Load and cache one NPC .glb prototype once (shared geometry + shared optimized AnimationClips) */
export function loadNpcGlbPrototype(url: string): Promise<NpcGlbPrototype | null> {
  const existing = npcProtoCache.get(url);
  if (existing) return existing;

  const task = (async (): Promise<NpcGlbPrototype | null> => {
    try {
      const gltf = await loadGltf(url);
      const root = gltf.scene;
      normalizeGrounded(root, 1.74, 'height');
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.castShadow = false;
          mesh.receiveShadow = true;
        }
      });

      const manifest = await fetchModelsManifest();
      const inner = new THREE.Group();
      inner.add(root);
      applyAdminTransform(inner, manifest.transforms?.[url]);
      const wrapper = new THREE.Group();
      wrapper.add(inner);

      const clips = classifyNpcClips(gltf.animations || []);
      return {
        url,
        scene: wrapper,
        clips,
        allClips: gltf.animations || [],
      };
    } catch {
      return null;
    }
  })();

  npcProtoCache.set(url, task);
  return task;
}

/**
 * Instantiate an NPC sharing the prototype's BufferGeometry, materials, and AnimationClips.
 * Uses SkeletonUtils.clone so each NPC has its own independent skeletal pose.
 */
export function instantiateNpcGlb(proto: NpcGlbPrototype, phaseSeed = 0): NpcGlbInstance {
  const group = new THREE.Group();
  const cloned = SkeletonUtils.clone(proto.scene) as THREE.Group;
  group.add(cloned);

  const hasClips = Boolean(proto.clips.idle || proto.clips.walk || proto.clips.run);
  const mixer = hasClips ? new THREE.AnimationMixer(cloned) : null;

  const actions: Partial<Record<NpcAnimState, THREE.AnimationAction>> = {};
  if (mixer) {
    if (proto.clips.idle) {
      const a = mixer.clipAction(proto.clips.idle);
      a.loop = THREE.LoopRepeat;
      actions.idle = a;
    }
    if (proto.clips.walk) {
      const a = mixer.clipAction(proto.clips.walk);
      a.loop = THREE.LoopRepeat;
      actions.walk = a;
    }
    if (proto.clips.run) {
      const a = mixer.clipAction(proto.clips.run);
      a.loop = THREE.LoopRepeat;
      actions.run = a;
    }
  }

  let currentState: NpcAnimState = 'idle';
  const startAction = actions.idle ?? actions.walk ?? actions.run;
  if (startAction) {
    startAction.time = (phaseSeed * 0.37) % Math.max(0.1, startAction.getClip().duration);
    startAction.play();
  }

  return {
    group,
    setState: (state: NpcAnimState, speed = 1.6) => {
      if (!mixer) return;
      const target = actions[state] ?? actions.walk ?? actions.idle;
      if (!target) return;
      if (state === 'walk') {
        target.timeScale = Math.max(0.75, Math.min(1.5, speed / 1.7));
      } else if (state === 'run') {
        target.timeScale = Math.max(1.05, Math.min(1.65, speed / 3.6));
      } else {
        target.timeScale = 1;
      }

      if (state === currentState) return;
      const prev = actions[currentState];
      if (prev && prev !== target) {
        prev.fadeOut(0.18);
      }
      target.reset().fadeIn(0.18).play();
      currentState = state;
    },
    update: (dt: number) => {
      mixer?.update(dt);
    },
    dispose: () => {
      if (mixer) {
        mixer.stopAllAction();
        mixer.uncacheRoot(cloned);
      }
      // Geometries, textures, and AnimationClips are shared across prototypes — do not dispose here.
    },
  };
}

/** Load and cache one optional vehicle .glb (car, bus, truck, or bike) from public/models/ */
export async function loadVehicleGlbPrototype(category: GlbVehicleCategory): Promise<VehicleGlbPrototype | null> {
  const existing = vehicleProtoCache.get(category);
  if (existing) return existing;

  const task = (async (): Promise<VehicleGlbPrototype | null> => {
    const manifest = await fetchModelsManifest();
    const url = manifest.vehicles[category];
    if (!url) return null;

    try {
      const gltf = await loadGltf(url);
      const root = gltf.scene;
      // Rotate horizontally if the model's longest dimension lies along X instead of Z
      const rawBox = new THREE.Box3().setFromObject(root);
      if (!rawBox.isEmpty()) {
        const rawSize = rawBox.getSize(new THREE.Vector3());
        if (rawSize.x > rawSize.z * 1.15) {
          root.rotation.y = Math.PI * 0.5;
          root.updateMatrixWorld(true);
        }
      }
      const { size } = normalizeGrounded(root, VEHICLE_TARGET_LENGTH[category], 'length');
      optimizeGlbMaterials(root);
      // Mobile FPS: only let the single largest solid body mesh cast real shadows; tiny trim/interior/glass rely on contact shadow disc
      let largestMesh: THREE.Mesh | null = null;
      let largestVol = 0;
      const tmpSize = new THREE.Vector3();
      const tmpBox = new THREE.Box3();
      root.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const m = obj as THREE.Mesh;
        m.castShadow = false;
        const mat = Array.isArray(m.material) ? m.material[0] : m.material;
        if (mat && (mat as THREE.Material).transparent) return;
        m.geometry.computeBoundingBox();
        if (m.geometry.boundingBox) {
          tmpBox.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
          tmpBox.getSize(tmpSize);
          const vol = tmpSize.x * tmpSize.y * tmpSize.z;
          if (vol > largestVol) {
            largestVol = vol;
            largestMesh = m;
          }
        }
      });
      if (largestMesh) {
        (largestMesh as THREE.Mesh).castShadow = true;
      }

      const inner = new THREE.Group();
      inner.add(root);
      const tf = manifest.transforms?.[url];
      applyAdminTransform(inner, tf);
      const scaleMult = Math.max(0.2, Math.min(4, Number(tf?.scale) || 1));

      const wrapper = new THREE.Group();
      wrapper.add(inner);
      return {
        category,
        url,
        scene: wrapper,
        halfLength: Math.max(0.85, size.z * 0.5 * scaleMult),
        halfWidth: Math.max(0.4, size.x * 0.5 * scaleMult),
      };
    } catch {
      return null;
    }
  })();

  vehicleProtoCache.set(category, task);
  return task;
}

/** Clone a shared vehicle GLB prototype and collect any wheel sub-nodes for rolling */
export function instantiateVehicleGlb(proto: VehicleGlbPrototype): {
  group: THREE.Group;
  wheels: THREE.Object3D[];
} {
  const cloned = proto.scene.clone(true);
  const wheels: THREE.Object3D[] = [];
  const wheelSet = new Set<THREE.Object3D>();
  cloned.traverse((obj) => {
    const n = obj.name.toLowerCase();
    if (
      (n.includes('wheel') || n.includes('tyre') || n.includes('tire')) &&
      !n.includes('mesh') &&
      !n.includes('caliper') &&
      !n.includes('cover')
    ) {
      let ancestorPicked = false;
      let p = obj.parent;
      while (p) {
        if (wheelSet.has(p)) {
          ancestorPicked = true;
          break;
        }
        p = p.parent;
      }
      if (!ancestorPicked) {
        wheels.push(obj);
        wheelSet.add(obj);
      }
    }
  });
  return { group: cloned, wheels };
}

/** Load all available NPC prototypes once (up to 4 distinct human models) */
export async function loadAllNpcGlbPrototypes(): Promise<NpcGlbPrototype[]> {
  const manifest = await fetchModelsManifest();
  if (manifest.npcs.length === 0) return [];
  const loaded = await Promise.all(manifest.npcs.slice(0, 4).map((url) => loadNpcGlbPrototype(url)));
  return loaded.filter((p): p is NpcGlbPrototype => p !== null);
}
