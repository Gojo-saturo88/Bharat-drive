# NPC Upgrade Report — BHARAT DRIVE / APEX LINE ULTIMATE

Date: 2027-01-01  
Stack: React 19 + TypeScript + Three.js `0.188.0` + `@pixiv/three-vrm@3.7.0` + Vite

## 1. Repository & License Inspection
Full notes are recorded in `docs/NPC_REPOSITORY_RESEARCH.md`:
- **`ch-bas/rocketbox-threejs`** (**MIT**, Microsoft Rocketbox `Copyright (c) 2020 Microsoft`, targets `three@0.188.0`) — **Integrated** 12 realistic adult humans (6 male + 6 female, meshopt + WebP `.glb`, `low` crowd LOD, 358–600 KB each) + both shared animation bundles (`rocketbox-anims-male.glb` & `rocketbox-anims-female.glb`, 25 motion-captured clips) + unmodified `LICENSE-ROCKETBOX.md` and `CREDITS.md` (8.7 MB total).
- **`pixiv/three-vrm`** (**MIT**, `three >= 0.137`) — **Integrated** via `@pixiv/three-vrm@3.7.0` (`VRMLoaderPlugin`, `VRMUtils.rotateVRM0`, spring bones, normalized humanoid bones, `VRMUtils.deepDispose`).
- **`mudiadamz/humans-threejs`** (**No license found**) — **Rejected for asset reuse** so no unlicensed assets are bundled.

## 2. Modified & Added Files
### Added Assets & Dependencies
- `package.json` / `package-lock.json` — Added `@pixiv/three-vrm` (`3.7.0`, MIT).
- `public/models/humans/rocketbox/` — 12 MIT-licensed adult human GLBs (`Male_Adult_01`, `Male_Adult_04`, `Male_Adult_08`, `Business_Male_01`, `Delivery_Male_01`, `Sports_Male_01`, `Female_Adult_01`, `Female_Adult_04`, `Female_Adult_09`, `Business_Female_01`, `Chef_Female_01`, `Sports_Female_01`), `animations/rocketbox-anims-{male,female}.glb`, `animations/index.json`, `LICENSE-ROCKETBOX.md`, `CREDITS.md`.
- Existing retained fallbacks/variations: `public/models/humans/{rpm_human,michelle,xbot_anims}.glb`.

### Modified Source & Docs
- `src/game/npcAi.ts` — Expanded `BUNDLED_HUMAN_MODELS` (14 adult specs: 12 Rocketbox + RPM + Michelle) with `format` (`glb` | `gltf` | `vrm`), `rigFamily` (`rocketbox` | `mixamo` | `vrm`), `gender`, role mapping, subtle photographic tint strength, and explicit `RUN` & `TURN` AI states.
- `src/game/npcCharacterSystem.ts` — Registered `MeshoptDecoder` and `VRMLoaderPlugin` on `GLTFLoader`; implemented lazy on-demand prototype streaming (`MAX_CONCURRENT_LOADS = 2`) with caching; added in-place horizontal root-motion stripping on Rocketbox `Bip01 Pelvis.position` tracks; added damped pelvis turning for `turn_left_90` / `turn_right_90`; supported GLB/GLTF/VRM custom uploads via `/api/world-models`; unified animation blending (`idle`, `idle_look`, `walk`, `stroll`, `run`, `turn_left`, `turn_right`, `sit`, `talk`, `listen`, `phone`, `wave`) and `Neck`/`Head` look-at across all 3 rig families (accounting for 3ds Max Biped X-axis yaw on Rocketbox).
- `src/game/indianLife.ts` — Added true distance-based **spawn/despawn** with hysteresis (`spawnDist: 78–150 m`, `despawnDist = spawnDist + 26 m`), clean GPU disposal on despawn, angular velocity tracking to drive `TURN` animations, exact sidewalk curb ground height (`sampleBankedRoadY + 0.16`), and **`resolveNpcCollision(px, pz, radius, isVehicle)`** (solid human separation on foot, gentle nudge + lateral dodge panic when driving).
- `src/game/rainAndAvatar.ts` — Switched `buildPlayerAvatar` (`Sports_Male_01`) and `buildStoryNpc` (`Delivery_Male_01` for Vikram Shetty) to the lazy Rocketbox loader (zero box mannequins).
- `src/game/RacingEngine.ts` — Wired `lifeSystem.resolveNpcCollision(...)` in both on-foot/non-Jolt and Jolt vehicle collision paths.
- `docs/NPC_REPOSITORY_RESEARCH.md` & `docs/NPC_UPGRADE_REPORT.md` — Updated with exact repo/license findings and test results.

## 3. Verification Results
- `tsc --noEmit` (`lint_applet`): **PASS** (0 errors).
- `vite build` (`compile_applet`): **PASS** (clean production bundle).
- Static check for primitive human placeholders (`indianLife.ts`, `rainAndAvatar.ts`, `npcCharacterSystem.ts`, `npcAi.ts`): **0 `BoxGeometry` humans, 0 `fallbackRoot` mannequins** (only the `0.068 × 0.138 × 0.012 m` handheld smartphone prop).
- HTTP `200` verification (`FAIL=0`):
  - `200 /`, `/admin`, `/api/health`, `/api/world-models`
  - `200` on all 12 Rocketbox adult GLBs, both Rocketbox animation bundles, `LICENSE-ROCKETBOX.md`, `rpm_human.glb`, `michelle.glb`, and `xbot_anims.glb`.

## 4. Honest Limitations
- Rocketbox does not ship a dedicated `run` clip; running/dodging on Rocketbox avatars smoothly blends speed-matched `walk` with a subtle spine forward lean, while Mixamo/RPM avatars play the retargeted `run` clip.
- No bundled `.vrm` sample file is included by default; native VRM 0.x/1.0 loading is enabled via `@pixiv/three-vrm@3.7.0` whenever a user uploads a `.vrm` human model via `/admin`.
- Live headless WebGL screenshot inspection, visual limb-pose/root-motion verification, multiplayer/voice QA, and real-device phone FPS profiling were not executed inside this container. Please test walking up to, colliding with, and talking (`T`) to Rocketbox pedestrians in-browser to verify ground contact, hair alpha, and turning transitions.
