import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { BodyStyle, VehicleConfig } from '../shared/types.ts';
import type { CustomModelMeta } from '../shared/customModels.ts';

export const GLB_ASSET_PATHS: Partial<Record<BodyStyle, string>> = {
  coupe: '/assets/cars/sports.glb',
  supra_mk5: '/models/cars/toyota_supra.glb',
  bmw_m4_csl: '/models/cars/bmw_m4csl.glb',
  muscle: '/assets/cars/muscle.glb',
  suv: '/assets/cars/suv.glb',
  formula: '/assets/cars/formula.glb',
};

const TARGET_LENGTHS: Partial<Record<BodyStyle, number>> = {
  coupe: 4.56,
  supra_mk5: 4.38,
  bmw_m4_csl: 4.79,
  muscle: 4.82,
  suv: 4.72,
  formula: 5.1,
};

// Shared loader & decoded prototype cache so each .glb is fetched/decoded once across all cars
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('/draco/');
dracoLoader.setDecoderConfig({ type: 'wasm' });

const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
gltfLoader.setDRACOLoader(dracoLoader);

let ktx2Loader: KTX2Loader | null = null;
const ktx2Listeners: Array<(loader: KTX2Loader) => void> = [];
const availabilityCache = new Map<BodyStyle, boolean>();
const prototypeCache = new Map<BodyStyle, THREE.Group>();
const inflightLoads = new Map<BodyStyle, Promise<THREE.Group | null>>();

// Custom admin-uploaded .glb registry & lazy per-model cache
const customRegistry = new Map<string, CustomModelMeta>();
const customPrototypeCache = new Map<string, THREE.Group>();
const customInflightLoads = new Map<string, Promise<THREE.Group | null>>();
const customFailedIds = new Set<string>();

export function setCustomModelsRegistry(models: CustomModelMeta[]): void {
  customRegistry.clear();
  for (const m of models) {
    if (m.enabled) customRegistry.set(m.id, m);
  }
}

export function getCustomModelMeta(id: string | undefined): CustomModelMeta | null {
  if (!id) return null;
  return customRegistry.get(id) ?? null;
}

export async function loadCustomGlbModel(meta: CustomModelMeta): Promise<THREE.Group | null> {
  const cached = customPrototypeCache.get(meta.id);
  if (cached) return cached;
  if (customFailedIds.has(meta.id)) return null;

  const inflight = customInflightLoads.get(meta.id);
  if (inflight) return inflight;

  const task = (async (): Promise<THREE.Group | null> => {
    try {
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        gltfLoader.load(meta.url, resolve, undefined, reject);
      });
      const root = gltf.scene;
      // Center horizontally and seat bottom flush on Y = 0 so admin heightOffset is predictable
      const box = new THREE.Box3().setFromObject(root);
      if (!box.isEmpty()) {
        const center = box.getCenter(new THREE.Vector3());
        root.position.set(-center.x, -box.min.y, -center.z);
      }
      optimizeGlbMaterials(root);

      const wrapper = new THREE.Group();
      wrapper.add(root);
      customPrototypeCache.set(meta.id, wrapper);
      return wrapper;
    } catch {
      customFailedIds.add(meta.id);
      return null;
    } finally {
      customInflightLoads.delete(meta.id);
    }
  })();

  customInflightLoads.set(meta.id, task);
  return task;
}

/** Dispose all geometries, materials, and embedded textures under a Three.js object tree safely. */
export function disposeObject3DResources(root: THREE.Object3D): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const rawMat = mesh.material;
    const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
    for (const mat of mats) {
      if (seenMats.has(mat)) continue;
      seenMats.add(mat);
      const record = mat as unknown as Record<string, unknown>;
      for (const key of Object.keys(record)) {
        const val = record[key];
        if (val && typeof val === 'object' && (val as THREE.Texture).isTexture && !seenTex.has(val as THREE.Texture)) {
          seenTex.add(val as THREE.Texture);
          (val as THREE.Texture).dispose();
        }
      }
      mat.dispose();
    }
  });
}

export function getSharedDracoLoader(): DRACOLoader {
  return dracoLoader;
}

export function getSharedKtx2Loader(): KTX2Loader | null {
  return ktx2Loader;
}

/** Subscribe auxiliary GLTFLoaders (NPCs / world props) to receive KTX2Loader once probed. */
export function onKtx2LoaderReady(cb: (loader: KTX2Loader) => void): void {
  if (ktx2Loader) {
    cb(ktx2Loader);
  } else {
    ktx2Listeners.push(cb);
  }
}

export function getGlbCacheStats(): {
  vehiclePrototypes: number;
  customPrototypes: number;
} {
  return {
    vehiclePrototypes: prototypeCache.size,
    customPrototypes: customPrototypeCache.size,
  };
}

export function initGlbLoader(renderer: THREE.WebGLRenderer): void {
  try {
    if (ktx2Loader) {
      ktx2Loader.detectSupport(renderer);
      return;
    }
    const loader = new KTX2Loader();
    loader.setTranscoderPath('/basis/');
    loader.detectSupport(renderer);
    gltfLoader.setKTX2Loader(loader);
    ktx2Loader = loader;
    for (const cb of ktx2Listeners) cb(loader);
    ktx2Listeners.length = 0;
  } catch {
    // Proceed without KTX2 transcoder if WebGL extension probe fails
  }
}

export function disposeGlbLoader(): void {
  for (const proto of prototypeCache.values()) disposeObject3DResources(proto);
  prototypeCache.clear();
  for (const proto of customPrototypeCache.values()) disposeObject3DResources(proto);
  customPrototypeCache.clear();
  availabilityCache.clear();
  customFailedIds.clear();
  ktx2Listeners.length = 0;
  dracoLoader.dispose();
  if (ktx2Loader) {
    ktx2Loader.dispose();
    ktx2Loader = null;
  }
}

export const CAR_PAINT_PBR = {
  roughness: 0.24,
  metalness: 0.42,
  clearcoat: 0.92,
  clearcoatRoughness: 0.08,
  envMapIntensity: 1.25,
} as const;

export function isHeadlightMaterialName(name: string): boolean {
  const n = name.toLowerCase();
  return (
    n.includes('headlight') ||
    n.includes('head_light') ||
    n.includes('light_front') ||
    n.includes('drl') ||
    n.includes('front_light')
  );
}

export function isBrakeLightMaterialName(name: string): boolean {
  const n = name.toLowerCase();
  return (
    n.includes('taillight') ||
    n.includes('tail_light') ||
    n.includes('rear_light') ||
    n.includes('light_rear') ||
    n.includes('brake') ||
    n.includes('rain_light')
  );
}

export function optimizeGlbMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((raw) => {
      if (!raw) return;
      const mat = raw as THREE.MeshStandardMaterial & {
        transmission?: number;
        clearcoat?: number;
        clearcoatRoughness?: number;
      };
      const name = (mat.name || '').toLowerCase();
      const meshName = (mesh.name || '').toLowerCase();

      // Keep headlights & tail/brake lights glowing above the raised HDR bloom threshold
      if (isHeadlightMaterialName(name) || isHeadlightMaterialName(meshName)) {
        if ('emissive' in mat) {
          if (mat.emissive.getHex() === 0x000000) mat.emissive.setHex(0xfff1cc);
          mat.emissiveIntensity = Math.max(mat.emissiveIntensity || 0, 2.6);
        }
        mat.toneMapped = false;
        mat.needsUpdate = true;
        return;
      }
      if (isBrakeLightMaterialName(name) || isBrakeLightMaterialName(meshName)) {
        if ('emissive' in mat) {
          if (mat.emissive.getHex() === 0x000000) mat.emissive.setHex(0xef4444);
          mat.emissiveIntensity = Math.max(mat.emissiveIntensity || 0, 1.85);
        }
        mat.toneMapped = false;
        mat.needsUpdate = true;
        return;
      }

      // Replace expensive multi-pass transmission glass with crisp reflective tinted glass
      // so 8 cars + planar Reflector + bloom stay fast on mid-range phones.
      if (
        (typeof mat.transmission === 'number' && mat.transmission > 0) ||
        name === 'glass' ||
        name === 'glass_clear' ||
        name === 'lens_clear' ||
        name === 'lens_red' ||
        name.includes('windshield') ||
        name.includes('window')
      ) {
        mat.transmission = 0;
        mat.transparent = true;
        mat.depthWrite = false;
        if (name.includes('lens_red')) {
          mat.opacity = 0.72;
          mat.roughness = 0.12;
        } else if (name.includes('lens_clear') || name.includes('glass_clear')) {
          mat.opacity = 0.36;
          mat.roughness = 0.08;
        } else {
          mat.opacity = 0.58;
          mat.roughness = 0.08;
          mat.metalness = 0.12;
        }
        if ('clearcoat' in mat) {
          mat.clearcoat = 0.6;
          mat.clearcoatRoughness = 0.08;
        }
        mat.envMapIntensity = 0.85;
        mat.needsUpdate = true;
        return;
      }

      // Normalize car paint & glossy exterior materials on uploaded & built-in .glb cars
      const isChrome = name.includes('chrome') || name.includes('mirror');
      const isRubber = name.includes('tire') || name.includes('tyre') || name.includes('rubber') || name.includes('seat') || name.includes('interior');
      const isEmissiveBright = 'emissive' in mat && mat.emissiveIntensity > 1.0 && mat.emissive.getHex() !== 0x000000;
      const isPaintLike =
        name.includes('paint') ||
        name.includes('body') ||
        name.includes('car') ||
        name.includes('exterior') ||
        name.includes('chassis') ||
        name.includes('hood') ||
        name.includes('door') ||
        name.includes('roof') ||
        name.includes('fender') ||
        (typeof mat.clearcoat === 'number' && mat.clearcoat > 0.1) ||
        (!isChrome && !isRubber && !isEmissiveBright && typeof mat.roughness === 'number' && mat.roughness < 0.32);

      if (isEmissiveBright) {
        mat.toneMapped = false;
        mat.envMapIntensity = 0.55;
      } else if (isChrome) {
        mat.envMapIntensity = 0.85;
      } else if (isPaintLike) {
        mat.roughness = CAR_PAINT_PBR.roughness;
        mat.metalness = CAR_PAINT_PBR.metalness;
        if ('clearcoat' in mat) {
          mat.clearcoat = CAR_PAINT_PBR.clearcoat;
          mat.clearcoatRoughness = CAR_PAINT_PBR.clearcoatRoughness;
        }
        mat.envMapIntensity = CAR_PAINT_PBR.envMapIntensity;
        mat.needsUpdate = true;
      } else if ('envMapIntensity' in mat) {
        mat.envMapIntensity = Math.min(mat.envMapIntensity ?? 0.55, 0.55);
      }
    });
  });
}

export function extractGlbLightMaterials(root: THREE.Object3D): {
  headLights: THREE.MeshStandardMaterial[];
  brakeLights: THREE.MeshStandardMaterial[];
} {
  const headLights: THREE.MeshStandardMaterial[] = [];
  const brakeLights: THREE.MeshStandardMaterial[] = [];
  const seen = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((raw) => {
      if (!raw || seen.has(raw)) return;
      seen.add(raw);
      const mat = raw as THREE.MeshStandardMaterial;
      if (!('emissive' in mat)) return;
      const mName = (mat.name || '').toLowerCase();
      const meshName = (mesh.name || '').toLowerCase();
      if (isHeadlightMaterialName(mName) || isHeadlightMaterialName(meshName)) {
        headLights.push(mat);
      } else if (isBrakeLightMaterialName(mName) || isBrakeLightMaterialName(meshName)) {
        brakeLights.push(mat);
      }
    });
  });

  return { headLights, brakeLights };
}

export async function probeAndLoadCarGlb(body: BodyStyle): Promise<THREE.Group | null> {
  const cached = prototypeCache.get(body);
  if (cached) return cached;

  if (availabilityCache.get(body) === false) return null;

  const inflight = inflightLoads.get(body);
  if (inflight) return inflight;

  const task = (async (): Promise<THREE.Group | null> => {
    const url = GLB_ASSET_PATHS[body];
    if (!url) {
      availabilityCache.set(body, false);
      return null;
    }
    try {
      const head = await fetch(url, { method: 'HEAD' });
      const contentType = head.headers.get('content-type') ?? '';
      if (!head.ok || contentType.includes('text/html')) {
        availabilityCache.set(body, false);
        return null;
      }

      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        gltfLoader.load(url, resolve, undefined, reject);
      });

      const root = gltf.scene;
      // Measure & normalize scale to match race physics hitbox
      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3());
      const maxHorizontal = Math.max(size.z, size.x, 0.001);
      const scale = (TARGET_LENGTHS[body] ?? 4.6) / maxHorizontal;
      root.scale.setScalar(scale);

      // Recompute after scaling and seat tyres flush on Y = 0, centered on X/Z (+Z forward)
      root.updateMatrixWorld(true);
      const scaledBox = new THREE.Box3().setFromObject(root);
      const center = scaledBox.getCenter(new THREE.Vector3());
      root.position.set(-center.x, -scaledBox.min.y, -center.z);

      optimizeGlbMaterials(root);

      const wrapper = new THREE.Group();
      wrapper.add(root);
      availabilityCache.set(body, true);
      prototypeCache.set(body, wrapper);
      return wrapper;
    } catch {
      availabilityCache.set(body, false);
      return null;
    } finally {
      inflightLoads.delete(body);
    }
  })();

  inflightLoads.set(body, task);
  return task;
}

/**
 * Extracts steerable front pivots and forward-spinning wheel groups from a cloned GLB car.
 * Each wheel node is wrapped inside a fresh identity-rotated `spinGroup` so original
 * right-side rest quaternions (e.g. 180° Y flip on wheel_FR / wheel_RR) remain intact
 * and `spinGroup.rotation.x += delta` always rolls all 4 tyres forward!
 */
export function extractGlbWheels(root: THREE.Object3D): {
  wheels: THREE.Object3D[];
  frontSteerPivots: THREE.Object3D[];
} {
  const wheelNodes: { node: THREE.Object3D; isFront: boolean; corner: 'fl' | 'fr' | 'rl' | 'rr' }[] = [];
  const steerMap = new Map<'fl' | 'fr', THREE.Object3D>();

  root.traverse((obj) => {
    const raw = obj.name.toLowerCase();
    // Skip duplicate sub-mesh children (e.g. wheel_fl_mesh)
    if (raw.includes('mesh') || raw.includes('caliper') || raw.includes('nut') || raw.includes('cover')) {
      return;
    }
    if (raw === 'steer_fl' || raw === 'steer-fl') {
      steerMap.set('fl', obj);
    } else if (raw === 'steer_fr' || raw === 'steer-fr') {
      steerMap.set('fr', obj);
    } else if (raw === 'wheel_fl' || raw === 'wheel-fl' || raw.includes('front_left') || raw.includes('wheel_lf')) {
      wheelNodes.push({ node: obj, isFront: true, corner: 'fl' });
    } else if (raw === 'wheel_fr' || raw === 'wheel-fr' || raw.includes('front_right') || raw.includes('wheel_rf')) {
      wheelNodes.push({ node: obj, isFront: true, corner: 'fr' });
    } else if (raw === 'wheel_rl' || raw === 'wheel-rl' || raw.includes('rear_left') || raw.includes('wheel_lr')) {
      wheelNodes.push({ node: obj, isFront: false, corner: 'rl' });
    } else if (raw === 'wheel_rr' || raw === 'wheel-rr' || raw.includes('rear_right') || raw.includes('wheel_rr')) {
      wheelNodes.push({ node: obj, isFront: false, corner: 'rr' });
    }
  });

  const wheels: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Object3D[] = [];

  for (const { node, isFront, corner } of wheelNodes) {
    const parent = node.parent;
    if (!parent) continue;

    // Spin wrapper keeps identity rotation so +X spin always rolls forward (+Z)
    const spinGroup = new THREE.Group();
    spinGroup.name = `${node.name}_spin`;

    if (isFront) {
      const existingSteer = steerMap.get(corner as 'fl' | 'fr');
      if (existingSteer) {
        spinGroup.position.copy(node.position);
        node.position.set(0, 0, 0);
        parent.add(spinGroup);
        spinGroup.add(node);
        frontSteerPivots.push(existingSteer);
      } else {
        // Wrap front wheel in a fresh steerPivot when the GLB has no steer_FL/steer_FR node
        const steerPivot = new THREE.Group();
        steerPivot.name = `${node.name}_steer`;
        steerPivot.position.copy(node.position);
        node.position.set(0, 0, 0);
        parent.add(steerPivot);
        steerPivot.add(spinGroup);
        spinGroup.add(node);
        frontSteerPivots.push(steerPivot);
      }
    } else {
      spinGroup.position.copy(node.position);
      node.position.set(0, 0, 0);
      parent.add(spinGroup);
      spinGroup.add(node);
    }

    wheels.push(spinGroup);
  }

  return { wheels, frontSteerPivots };
}

export interface GlbCustomizationResult {
  headLights: THREE.MeshStandardMaterial[];
  brakeLights: THREE.MeshStandardMaterial[];
}

/**
 * Clones recolorable materials per car instance so every player & AI rival renders
 * their own Garage paint color, finish, accent stripes/calipers, rim color, headlight
 * tint, and reactive brake lights without mutating shared prototype materials.
 */
export function applyGlbCustomization(
  root: THREE.Object3D,
  config: VehicleConfig,
  _finish: { roughness: number; metalness: number; clearcoat: number },
  tintHex: string | number,
  disposables: { dispose: () => void }[],
): GlbCustomizationResult {
  const matCache = new Map<THREE.Material, THREE.Material>();
  const headLights: THREE.MeshStandardMaterial[] = [];
  const brakeLights: THREE.MeshStandardMaterial[] = [];

  const primaryNames = new Set(['paint', 'paint_body', 'paint_primary', 'paint_primary_body']);
  const accentNames = new Set([
    'paint_accent',
    'paint_accent_body',
    'stripe_body',
    'caliper',
    'paint_secondary',
    'paint_secondary_body',
  ]);
  const rimNames = new Set(['rim_paint', 'rim']);
  const headLightNames = new Set(['light_front', 'light_front_body', 'light_drl', 'headlight', 'headlights']);
  const rearLightNames = new Set([
    'light_rear',
    'light_rear_body',
    'rain_light',
    'rain_light_body',
    'taillight',
    'taillights',
    'brake_light',
  ]);

  const cloneIfNeeded = (raw: THREE.Material): THREE.Material => {
    const existing = matCache.get(raw);
    if (existing) return existing;

    const name = (raw.name || '').toLowerCase();
    const isPrimary = primaryNames.has(name);
    const isAccent = accentNames.has(name);
    const isRim = rimNames.has(name);
    const isHead = headLightNames.has(name) || isHeadlightMaterialName(name);
    const isRear = rearLightNames.has(name) || isBrakeLightMaterialName(name);

    if (!isPrimary && !isAccent && !isRim && !isHead && !isRear) {
      return raw;
    }

    const cloned = raw.clone() as THREE.MeshPhysicalMaterial;
    disposables.push(cloned);
    matCache.set(raw, cloned);

    if (isPrimary) {
      cloned.color.set(config.color);
      cloned.roughness = CAR_PAINT_PBR.roughness;
      cloned.metalness = CAR_PAINT_PBR.metalness;
      if ('clearcoat' in cloned) {
        cloned.clearcoat = CAR_PAINT_PBR.clearcoat;
        cloned.clearcoatRoughness = CAR_PAINT_PBR.clearcoatRoughness;
      }
      cloned.envMapIntensity = CAR_PAINT_PBR.envMapIntensity;
    } else if (isAccent) {
      if (name === 'paint_secondary' || name === 'paint_secondary_body') {
        cloned.color.set(config.body === 'formula' ? '#E8EDF5' : config.accentColor);
      } else {
        cloned.color.set(config.accentColor);
      }
      cloned.roughness = CAR_PAINT_PBR.roughness;
      cloned.metalness = CAR_PAINT_PBR.metalness;
      if ('clearcoat' in cloned) {
        cloned.clearcoat = CAR_PAINT_PBR.clearcoat;
        cloned.clearcoatRoughness = CAR_PAINT_PBR.clearcoatRoughness;
      }
      cloned.envMapIntensity = CAR_PAINT_PBR.envMapIntensity;
    } else if (isRim) {
      cloned.color.set(config.rimColor);
      cloned.roughness = 0.28;
      cloned.metalness = 0.8;
      cloned.envMapIntensity = 0.7;
    } else if (isHead) {
      cloned.color.set(0xffffff);
      cloned.emissive.set(tintHex);
      cloned.emissiveIntensity = 2.8;
      cloned.toneMapped = false;
      headLights.push(cloned);
    } else if (isRear) {
      cloned.color.set(0x7f1d1d);
      cloned.emissive.setHex(0xef4444);
      cloned.emissiveIntensity = 1.85;
      cloned.toneMapped = false;
      brakeLights.push(cloned);
    }

    cloned.needsUpdate = true;
    return cloned;
  };

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(cloneIfNeeded);
    } else if (mesh.material) {
      mesh.material = cloneIfNeeded(mesh.material);
    }
  });

  return { headLights, brakeLights };
}
