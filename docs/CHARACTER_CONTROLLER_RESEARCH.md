# Third-Person On-Foot Character System — Research & Integration

## 1. Existing Stack Compatibility Check
Bharat Drive runs on:
- `react@19.0.1`
- `three@0.188.0` (vanilla Three.js — **not** `@react-three/fiber`)
- `jolt-physics@1.1.2` (WASM `CharacterVirtual` + vehicle physics)
- `vite@8.3.0` + `typescript@7.0.2`

Because this project does **not** use React Three Fiber (`@react-three/fiber`) or Rapier (`@react-three/rapier`), installing any of the three R3F/Rapier packages below would add incompatible React/physics peer dependencies and duplicate rendering engines. All reusable controller patterns were implemented natively in TypeScript + Three.js.

## 2. Evaluated Repositories

| Repository | Stack & Dependencies | License | Decision | Adopted Patterns |
| --- | --- | --- | --- | --- |
| [pmndrs/ecctrl](https://github.com/pmndrs/ecctrl) (`v2.0.2`) | React Three Fiber + Rapier | MIT | Pattern reference only (incompatible peer stack) | Floating-capsule movement feel, coyote time, jump input buffering, damped spring-arm follow camera with pitch clamping & auto-align |
| [gitforkedio/R3FCharacterControl](https://github.com/gitforkedio/R3FCharacterControl) | React `18.2`, Three `0.153`, `@react-three/fiber@8.13.3`, `@react-three/rapier@1.1.1` | MIT | Pattern reference only (legacy versions & R3F/Rapier) | Smooth velocity acceleration/deceleration damping and clean walk/run state separation |
| [3merillon/React-Three-Fiber-Character-Controller](https://github.com/3merillon/React-Three-Fiber-Character-Controller) | React `18.3.1`, Three `0.179.1`, `@react-three/fiber@8.15.19`, `@react-three/rapier@1.3.0` | MIT | Pattern reference only (R3F/Rapier) | Mobile virtual thumbstick layout paired with separate touch camera orbit drag |

## 3. Native Implementation Summary
- **`src/game/characterController.ts`** (new, zero extra dependencies)
  - Separate `OnFootInput` and `OnFootTouchInput` types so driving controls never leak into walking controls.
  - `ThirdPersonCharacterController`:
    - Camera-relative 360° movement (unit-circle clamped so diagonals match cardinal speed).
    - Smooth ground/air acceleration & deceleration (`walkSpeed: 5.2 m/s`, `runSpeed: 10.2 m/s`).
    - Shortest-angle `wrapAngleRad` character yaw rotation.
    - Coyote time (`0.12 s`), jump buffer (`0.12 s`), gravity (`22 m/s²`), and jump velocity (`8.4 m/s`) for fallback physics while Jolt WASM initializes, plus synced trigger/grounded handoff for Jolt `CharacterVirtual`.
    - Damped spring-arm follow camera with mouse/touch drag orbit (`camPitch` clamped `[0.12, 0.92]` rad), sprint distance/FOV response (`54° → 60°`), and gentle auto-align when strafing.
    - Reusable scratch `THREE.Vector3` instances for zero per-frame allocations inside `updateCamera`.
- **`src/game/rainAndAvatar.ts`**
  - Respects `grounded` during jumps so the rigged avatar does not run in mid-air and scales the per-instance contact shadow during airborne states without mutating shared shadow material opacity.
- **`src/game/RacingEngine.ts`**
  - Strictly separates `this.touch` (vehicle driving) from `this.onFootTouch` (on-foot walking/running/jumping) and clears all touch/drag states on every enter/exit vehicle transition.
  - Preserves existing JoltPhysics vehicle physics and `KeyE` park/exit/enter/ride flows untouched.
  - Grounding fallback distinguishes `EXP_ROAD_Y` (`0.035`) vs `EXP_SIDEWALK_Y` (`0.19`) in expanded city blocks.
  - Multi-touch-safe pointer ID tracking lets players use the mobile joystick with one thumb while dragging the camera with another.
- **`src/App.tsx` & `src/components/OpenWorldHud.tsx`**
  - Dedicated on-foot mobile HUD: bottom-left multi-touch virtual thumbstick + `ENTER`/`CAR` button, bottom-right `WALK`/`RUN ON` toggle + circular `JUMP` hold button.
  - Driving mobile controls (`◀`, `▶`, `DRIFT`, `DoorOpen`, `Horn`, `NOS`, `BRK`, `GAS`) remain completely separate and unchanged.
  - Desktop control hints adapt dynamically between on-foot and driving modes.

## 4. Verification & Limitations
- Automated verification:
  - Unit sanity script via `npx tsx` covering camera-relative movement directions, diagonal normalization, walk vs. run speeds, shortest-angle rotation, coyote-time/buffered jump & landing, and camera pitch clamping.
  - Production build (`vite build`) and TypeScript check (`tsc --noEmit`).
- Not executed in this container:
  - Live interactive visual browser/WebGL playtesting of JoltPhysics collisions, avatar animation blending, or real-device multi-touch mobile gestures.
