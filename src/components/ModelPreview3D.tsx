import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AlertTriangle, Box, Loader2 } from 'lucide-react';
import { TRIANGLE_WARN_THRESHOLD } from '../shared/customModels.ts';
import { optimizeGlbMaterials } from '../game/glbLoader.ts';

interface ModelPreview3DProps {
  file?: File | null;
  url?: string | null;
  authToken?: string | null;
  scale: number;
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  heightOffset: number;
  onStats?: (stats: { triangles: number }) => void;
}

function countTriangles(root: THREE.Object3D): number {
  let tris = 0;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry;
    if (geo.index) {
      tris += Math.round(geo.index.count / 3);
    } else if (geo.attributes.position) {
      tris += Math.round(geo.attributes.position.count / 3);
    }
  });
  return tris;
}

export function ModelPreview3D({
  file,
  url,
  authToken,
  scale,
  rotationX,
  rotationY,
  rotationZ,
  heightOffset,
  onStats,
}: ModelPreview3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const modelPivotRef = useRef<THREE.Group | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const onStatsRef = useRef(onStats);
  onStatsRef.current = onStats;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [triangles, setTriangles] = useState<number>(0);

  // Initialize Three.js preview scene once
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0E131B');

    const camera = new THREE.PerspectiveCamera(40, Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight), 0.05, 500);
    camera.position.set(5.2, 3.2, 6.2);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.42;
    pmrem.dispose();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 1.0, 0);
    controls.update();
    controlsRef.current = controls;

    // Balanced studio lighting
    const hemi = new THREE.HemisphereLight('#FFF5E4', '#263042', 0.72);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight('#FFE8C8', 1.45);
    keyLight.position.set(6, 10, 7);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight('#7EB5FF', 0.55);
    rimLight.position.set(-7, 5, -6);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(16, 16, '#334155', '#1E293B');
    scene.add(grid);

    const axes = new THREE.AxesHelper(1.5);
    axes.position.y = 0.01;
    scene.add(axes);

    const pivot = new THREE.Group();
    scene.add(pivot);
    modelPivotRef.current = pivot;

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(mount);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
      modelPivotRef.current = null;
      controlsRef.current = null;
      cameraRef.current = null;
    };
  }, []);

  // Load GLB from local File or remote URL
  useEffect(() => {
    const pivot = modelPivotRef.current;
    if (!pivot) return;

    // Clear previous model
    while (pivot.children.length > 0) {
      const child = pivot.children[0];
      pivot.remove(child);
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => m?.dispose?.());
        }
      });
    }
    setTriangles(0);
    setError(null);

    if (!file && !url) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);

    const run = async () => {
      setLoading(true);
      try {
        let loadUrl: string;
        if (file) {
          objectUrl = URL.createObjectURL(file);
          loadUrl = objectUrl;
        } else {
          const res = await fetch(url!, {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
          });
          if (!res.ok) {
            throw new Error(`Failed to fetch model (${res.status}).`);
          }
          const blob = await res.blob();
          objectUrl = URL.createObjectURL(blob);
          loadUrl = objectUrl;
        }

        const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
          loader.load(loadUrl, resolve, undefined, reject);
        });
        if (cancelled) return;

        const root = gltf.scene;
        optimizeGlbMaterials(root);
        const tris = countTriangles(root);
        setTriangles(tris);
        onStatsRef.current?.({ triangles: tris });

        // Center horizontally and seat lowest vertex on Y = 0 inside inner wrapper
        const box = new THREE.Box3().setFromObject(root);
        const center = box.getCenter(new THREE.Vector3());
        root.position.set(-center.x, -box.min.y, -center.z);

        const wrapper = new THREE.Group();
        wrapper.add(root);
        pivot.add(wrapper);

        // Frame camera comfortably around the object
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z, 1.5);
        const cam = cameraRef.current;
        const ctrl = controlsRef.current;
        if (cam && ctrl) {
          const d = maxDim * Math.max(scale, 0.25) * 1.9;
          ctrl.target.set(0, Math.max(0.5, size.y * 0.45 * scale + heightOffset), 0);
          cam.position.set(d * 0.85, d * 0.55 + Math.max(0, heightOffset), d * 0.95);
          ctrl.update();
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to preview .glb file.');
        }
      } finally {
        if (!cancelled) setLoading(false);
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
          objectUrl = null;
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, url, authToken]);

  // Apply live transform edits without reloading the model
  useEffect(() => {
    const pivot = modelPivotRef.current;
    if (!pivot) return;
    pivot.scale.setScalar(Math.max(0.05, scale));
    pivot.rotation.set(
      THREE.MathUtils.degToRad(rotationX),
      THREE.MathUtils.degToRad(rotationY),
      THREE.MathUtils.degToRad(rotationZ),
    );
    pivot.position.y = heightOffset;
  }, [scale, rotationX, rotationY, rotationZ, heightOffset]);

  const overBudget = triangles > TRIANGLE_WARN_THRESHOLD;

  return (
    <div className="relative w-full h-[320px] sm:h-[360px] rounded-xl overflow-hidden border border-white/12 bg-[#0E131B]">
      <div ref={mountRef} className="w-full h-full" />

      {/* Top-left triangle count badge */}
      {triangles > 0 && (
        <div
          className={`absolute top-3 left-3 flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border ${
            overBudget
              ? 'bg-red-950/90 border-red-400/60 text-red-200'
              : 'bg-[#0B0E14]/88 border-white/15 text-[#E2E8F0]'
          }`}
        >
          {overBudget ? <AlertTriangle className="w-3.5 h-3.5 text-red-300" /> : <Box className="w-3.5 h-3.5 text-amber-400" />}
          <span>{triangles.toLocaleString()} tris</span>
        </div>
      )}

      {/* High triangle count warning banner */}
      {overBudget && (
        <div className="absolute bottom-3 inset-x-3 flex items-center gap-2 px-3 py-2 rounded-lg bg-red-950/92 border border-red-400/50 text-xs text-red-100">
          <AlertTriangle className="w-4 h-4 text-red-300 shrink-0" />
          <span>
            High polygon count ({triangles.toLocaleString()} triangles). Models over 100,000 triangles may reduce FPS on mobile devices.
          </span>
        </div>
      )}

      {/* Empty placeholder */}
      {!file && !url && !loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
          <Box className="w-8 h-8 text-[#475569] mb-2" />
          <p className="text-xs text-[#94A3B8]">Select a model or choose a .glb file to preview it in 3D</p>
        </div>
      )}

      {/* Loading overlay */}
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0B0E14]/65">
          <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
        </div>
      )}

      {/* Error overlay */}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B0E14]/88 p-4 text-center">
          <AlertTriangle className="w-6 h-6 text-red-400 mb-2" />
          <p className="text-xs text-red-200 max-w-xs">{error}</p>
        </div>
      )}
    </div>
  );
}
