# Character Animation System Report — BHARAT DRIVE

Date: 2027-01-01  
Stack: React 19 + TypeScript + Three.js `0.188.0` + `@pixiv/three-vrm@3.7.0` + `@needle-tools/three-animation-pointer@1.1.3`

## 1. Repository Research
All 4 requested repositories were inspected directly via GitHub API:

| Repository | License | Stack / Compatibility | Decision |
|---|---|---|---|
| [`venus01015/R3F-FBX-Character-Animation`](https://github.com/venus01015/R3F-FBX-Character-Animation) | **MIT** | R3F starter (2022) demonstrating FBX walk/run/dance state switching | **Concept only** — vanilla Three.js + GLB/GLTF/VRM used here to preserve existing architecture |
| [`pmndrs/drei`](https://github.com/pmndrs/drei) | **MIT** | Active R3F helper library (`useAnimations` fade/cleanup pattern) | **Pattern adopted** directly in vanilla Three.js `CharacterAnimationController` |
| [`pmndrs/react-three-fiber`](https://github.com/pmndrs/react-three-fiber) | **MIT** | React renderer for Three.js | **Not installed** — preserves existing `RacingEngine` without rewriting working game systems |
| [`needle-tools/three-animation-pointer`](https://github.com/needle-tools/three-animation-pointer) | **MIT** | `three >= 0.165.0` (`@needle-tools/three-animation-pointer@1.1.3`) | **Integrated** — registered `GLTFAnimationPointerExtension` on `GLTFLoader` for `KHR_animation_pointer` support |

## 2. Implemented Animation System
### Core Module: `src/game/characterAnimationSystem.ts`
- **Unified `CharacterAnimationController`** driving `THREE.AnimationMixer` across all 3 rig families (**Rocketbox 3ds Max Biped `Bip01`**, **Mixamo / Ready Player Me**, and **VRM 0.x/1.0 normalized humanoid bones**).
- **Implemented Animation States**:
  - Idle (`idle` / `idle_breathe`)
  - Looking around (`idle_look_around` + damped head sweep fallback)
  - Walk start / Walking / Strolling / Walk stop (`walk_start` → `walk` / `stroll` → `walk_stop`)
  - Running (`run` retargeted on Mixamo/RPM/VRM; speed-matched `walk` + damped forward spine lean on Rocketbox)
  - Turning (`turn_left_90` / `turn_right_90` with damped pelvis heading twist)
  - Sitting (`sit_down_chair` → `sit_chair_idle` → `stand_up_chair` chained transitions)
  - Talking / Listening (`talk` & `listen` conversational crossfades)
  - Phone usage (`phone_talk` / `phone_text` with attached handheld smartphone prop)
  - Vehicle entry / exit (`triggerVehicleTransition('enter' | 'exit')` chained crouch/stand-up sequences)
- **Foot-Sliding, Snapping & Rotation Fixes**:
  - Exact calibrated ground speeds from Rocketbox `index.json` (`female walk: 1.214 m/s`, `male walk: 1.012 m/s`, `female stroll: 0.926 m/s`, `male stroll: 0.693 m/s`, Mixamo `1.42 / 3.4 m/s`) driving exponentially damped `action.timeScale`.
  - `crossFadeTo(next, dur, false)` (`warp = false`) prevents abrupt cadence jumps/snapping across clips of different lengths.
  - Quaternion **hemisphere continuity check** (`prev.dot(curr) < 0 => negate`) in both `sanitizeRocketboxClip` and `retargetAnimationClip` prevents 360° bone flips.
  - Strips `.scale` tracks and locks horizontal `Bip01 Pelvis.position` (`x, z`) while preserving vertical bob (`y`).
  - Rig-aware secondary bone axes (`Bip01` local **X** yaw vs Mixamo/VRM local **Y** yaw) for player look-at and spine lean.

### Updated Files
- `package.json` / `package-lock.json` — Added `@needle-tools/three-animation-pointer@1.1.3` (MIT).
- `src/game/characterAnimationSystem.ts` — *(new)* Unified controller, calibrated gait table, hemisphere-safe retargeting & sanitization.
- `src/game/npcCharacterSystem.ts` — Registered `GLTFAnimationPointerExtension`, wired `CharacterAnimationController`, exposed `getAnimState` and `triggerVehicleTransition`.
- `src/game/rainAndAvatar.ts` — Exposed `triggerVehicleTransition` on `PlayerAvatarRig`.
- `src/game/RacingEngine.ts` — Triggered smooth `exit` (0.68 s stand-up transition) and `enter` (0.36 s crouch transition) sequences on vehicle enter/exit without blocking controls or physics.

## 3. Honest Limitations
- Rocketbox does not include a native `run` clip; Rocketbox running uses speed-matched `walk` plus a damped spine forward lean.
- Vehicle **entry** runs instantaneously from the physics/gameplay perspective so player controls stay snappy (no forced camera lock), while **exit** plays the full 0.68 s `stand_up_chair` transition immediately beside the car door.
- Headless WebGL visual bone-deformation verification and real-device phone FPS testing were not run in this container.
