# Bharat Drive — Open-World Optimization Research & Measurements

## 1. Inspected Repositories & Compatibility Matrix

| Repository | License | Stack / Compatibility with Bharat Drive (`three@0.188`, WebGL2) | Status & Integration |
| --- | --- | --- | --- |
| [gkjohnson/three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) | MIT | Compatible Three.js extension for accelerating triangle-mesh raycasting & spatial queries | Evaluated; not added as runtime dependency because Bharat Drive resolves ground height analytically (`sampleTerrainHeight` / `sampleBankedRoadY`) and box collisions via `SpatialColliderGrid` (measured **7.1× faster** than naive scan across 1,500 boxes). Recommended if future custom high-poly triangle mesh raycasting is added. |
| [donmccurdy/glTF-Transform](https://github.com/donmccurdy/glTF-Transform) | MIT | Offline CLI/SDK for GLB pruning, deduplication, quantization, Meshopt, Draco, WebP, and KTX2 compression | Used as reference for offline optimization pipeline; added `scripts/inspect-assets.mjs` (`npm run inspect:assets`) to audit all GLBs for compression coverage. |
| [zeux/meshoptimizer](https://github.com/zeux/meshoptimizer) | MIT | Directly compatible via `MeshoptDecoder` bundled with `three@0.188` | **Active** in `glbLoader.ts`, `npcCharacterSystem.ts`, and `npcAndVehicleGlb.ts` (all 4 bundled car GLBs + all 12 Rocketbox humans + 2 animation banks use `EXT_meshopt_compression`). |
| [google/draco](https://github.com/google/draco) | Apache-2.0 | Directly compatible via `DRACOLoader` bundled with `three@0.188` | **Newly enabled** with self-hosted decoders copied to `public/draco/` (`draco_decoder.js`, `draco_decoder.wasm`, `draco_wasm_wrapper.js` — 746 KB total, zero CDN dependency) across `glbLoader.ts`, `npcCharacterSystem.ts`, and `npcAndVehicleGlb.ts`. |
| [google/basis_universal](https://github.com/google/basis_universal) | Apache-2.0 | Directly compatible via `KTX2Loader` + `public/basis/basis_transcoder.{js,wasm}` | **Active & expanded**: `glbLoader.ts` already probed KTX2 support for cars; now shared via `onKtx2LoaderReady()` with `npcCharacterSystem.ts` and `npcAndVehicleGlb.ts`. |
| [drawcall-ai/lod](https://github.com/drawcall-ai/lod) | Open-source (Three.js) | Requires **WebGPURenderer** (`three/webgpu`), **not** directly compatible with Bharat Drive's WebGL2 `THREE.WebGLRenderer` + `EffectComposer` pipeline | Pattern reference only; kept native WebGL2-compatible `THREE.LOD`, `InstancedMesh`, chunk streaming, and frustum culling for broad desktop + mobile browser compatibility. |

## 2. Implemented Optimizations

### Centralized Graphics Quality Profiles (`src/game/graphicsConfig.ts`)
Replaced scattered hardcoded magic numbers with a single source of truth for **LOW**, **MEDIUM**, **HIGH**, and **ULTRA**:
- **LOW**: DPR cap `1.0`, `camera.far = 620`, shadows disabled, chunk load `310 m`, max visible NPCs `10` (`78 m` spawn), traffic cull `185 m`, human prototype cache limit `6`, post-processing & reflections off.
- **MEDIUM**: DPR cap `1.25`, `camera.far = 820`, `1024` shadow map (`42 m` frustum, stride `2`), chunk load `440 m`, max visible NPCs `16` (`105 m` spawn), traffic cull `260 m`, cache limit `10`, volumetrics on, post-processing & reflections off.
- **HIGH**: DPR cap `1.75`, `camera.far = 1100`, `1536` shadow map (`56 m` frustum, stride `1`), chunk load `580 m`, max visible NPCs `22` (`128 m` spawn), traffic cull `340 m`, cache limit `14`, reflections + bloom + SMAA + motion blur on.
- **ULTRA**: DPR cap `2.0`, `camera.far = 1400`, `2048` shadow map (`72 m` frustum, stride `1`), chunk load `740 m`, max visible NPCs `28` (`150 m` spawn), traffic cull `420 m`, cache limit `18`, reflections + bloom + SMAA + motion blur on.

### Frustum Culling, LOD & Shadow Efficiency
- **Open-world city chunks (`src/game/openWorldCity.ts`)**:
  - Added per-chunk bounding spheres and reusable `THREE.Frustum` culling so chunks behind the camera set `group.visible = false` and skip all instanced draw calls.
  - Only enable `castShadow` on instanced building meshes within `shadowFrustumHalf + 68 m` instead of casting shadows from distant blocks outside the shadow camera.
  - Preserved max 1 lazy chunk build per frame with unload & disposal outside `loadRadius + unloadMargin`.
- **Distance-based NPCs (`src/game/indianLife.ts`)**:
  - Driven by `QUALITY_PROFILES` (`npcMaxVisible`, `npcSpawnDist`, `npcFullAnimDist`, `npcThrottleAnimDist`, `npcAnimStride`).
  - Added camera `THREE.Frustum` culling so off-screen pedestrians skip GPU draws and `AnimationMixer` bone updates while keeping AI state/navigation active.
- **Traffic vehicles (`src/game/indianVehicles.ts`)**:
  - Driven by `QUALITY_PROFILES[quality].trafficCullDist`.
  - Added camera `THREE.Frustum` culling while keeping position updates active so reversing into a vehicle behind the camera still collides accurately.
- **Directional shadow throttling (`src/game/RacingEngine.ts`)**:
  - Switched `renderer.shadowMap.autoUpdate = false` and trigger `shadowMap.needsUpdate = true` based on quality `shadowUpdateStride`, movement (`> 1.5 m`), or sun angle shift.
  - Synced `camera.far` to the active quality preset for tighter depth precision and earlier culling.

### Compression, Caching, Lazy Loading & Memory Management
- **Unified GLB decoder support (`src/game/glbLoader.ts`, `npcCharacterSystem.ts`, `npcAndVehicleGlb.ts`)**:
  - Self-hosted Draco WASM decoders in `public/draco/` (`746 KB`).
  - Shared `KTX2Loader` (`/basis/`) and `MeshoptDecoder` across vehicles, humans, and world prop loaders.
- **Ref-counted LRU human prototype cache (`src/game/npcCharacterSystem.ts`)**:
  - Tracks active instance reference counts and last-used timestamps; `trimHumanPrototypeCache(profile.humanCacheLimit)` runs periodically and **only** evicts prototypes with zero active NPCs.
- **Full GPU resource disposal (`src/game/glbLoader.ts`, `npcCharacterSystem.ts`, `RacingEngine.ts`)**:
  - Added `disposeObject3DResources()` to dispose geometries, materials, and embedded textures safely.
  - `RacingEngine.dispose()` now calls both `disposeHumanPrototypeCache()` and `disposeGlbLoader()`.
- **Programmatic diagnostics (`RacingEngine.getPerformanceStats()`)**:
  - Exposes real `renderer.info.render` (draw calls, triangles, points, lines), `renderer.info.memory` (geometries, textures), chunk loaded/visible/culled counts, NPC visible/culled/loaded counts, traffic visible/culled counts, and cache sizes without cluttering the game UI.

## 3. Actual Measured Data (No Fabricated FPS Claims)

### Asset Inventory (`npm run inspect:assets`)
- **21 GLB files** totaling **19.14 MB**
  - **Compressed: 11.46 MB**
    - All 4 car GLBs (`sports.glb`, `formula.glb`, `muscle.glb`, `suv.glb`): `EXT_meshopt_compression` + `KHR_mesh_quantization` + `KHR_texture_basisu` (KTX2)
    - All 12 Rocketbox human GLBs: `EXT_meshopt_compression` + `KHR_mesh_quantization` + `EXT_texture_webp`
    - 2 Rocketbox animation banks: `EXT_meshopt_compression`
  - **Uncompressed legacy assets remaining: 7.67 MB**
    - `public/models/humans/michelle.glb` (`3200.1 KB`, PNG textures)
    - `public/models/humans/xbot_anims.glb` (`2861.4 KB`, animations)
    - `public/models/humans/rpm_human.glb` (`1795.8 KB`, JPEG/PNG textures)
    - Recommended follow-up: compress these 3 legacy GLBs offline with `@gltf-transform/cli` (`meshopt` + `webp`/`ktx2`).
- **Self-hosted decoder additions**: `public/draco/` (`746 KB`: `draco_decoder.js` 501 KB, `draco_decoder.wasm` 188 KB, `draco_wasm_wrapper.js` 58 KB).

### Collision Query Microbenchmark (`npx tsx`, Node.js v22, 1,500 oriented box colliders, 20,000 queries)
| Method | Time (20,000 queries) | Matching Hits | Speedup |
| --- | --- | --- | --- |
| Naive O(N) loop | `124.79 ms` | `4055` | `1.0×` |
| `SpatialColliderGrid` (cellSize = 24 m) | `17.56 ms` | `4055` | **`7.1×`** |

### Before vs. After Scope & Limitations
- **Verified in this environment**: asset inspection, `SpatialColliderGrid` query benchmark, TypeScript check (`tsc --noEmit`), and Vite production build (`vite build`).
- **Not measured in this container**: real-time GPU frame rate (FPS), frame-time percentiles, GPU VRAM usage, and before/after WebGL draw-call counts during live driving/walking on desktop or mobile browsers. Do **not** claim specific FPS gains until benchmarked on target desktop and mobile hardware using `engine.getPerformanceStats()`.
