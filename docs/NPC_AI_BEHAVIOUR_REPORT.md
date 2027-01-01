# AI NPC Behaviour System Report — BHARAT DRIVE

Date: 2027-01-01  
Stack: React 19 + TypeScript + Three.js `0.188.0` + `three-pathfinding@1.3.0` (MIT)

## 1. Repository Research
All 4 requested repositories were inspected directly via GitHub API and npm:

| Repository | License | Latest / Peer Deps | Assessment | Decision |
|---|---|---|---|---|
| [`donmccurdy/three-pathfinding`](https://github.com/donmccurdy/three-pathfinding) | **MIT** | `1.3.0` (`three: 0.x.x`, pure JS, native `.d.ts`) | Lightweight A* + funnel NavMesh queries with zero WASM payload | **Integrated** in `src/game/npcNavMesh.ts` |
| [`Mugen87/yuka`](https://github.com/Mugen87/yuka) | **MIT** | `0.7.8` | Classic Game AI steering/FSM library | **Patterns adopted** (separation steering, personal space, state transitions) natively with zero extra bundle overhead |
| [`isaac-mason/navcat`](https://github.com/isaac-mason/navcat) | **MIT** | `0.5.0` (`three >= 0.180.0`) | Modern pure-JS 3D floor-based NavMesh builder & query library | Good future upgrade if multi-floor interior buildings are added |
| [`isaac-mason/recast-navigation-js`](https://github.com/isaac-mason/recast-navigation-js) | **MIT** | `@recast-navigation/core@0.44.0` | WASM port of Recast/Detour | **Deferred** to avoid shipping heavy WASM payloads on a mid-range mobile 30 FPS budget |

## 2. Implemented AI Behaviour System
- **Real Sidewalk + Crosswalk NavMesh (`src/game/npcNavMesh.ts`)**:
  - Builds a triangulated `THREE.BufferGeometry` directly from the banked city spline covering both left/right sidewalks plus periodic zebra crosswalk bridge quads linking both sides.
  - Feeds geometry into `Pathfinding.createZone(geo, 0.35)` with shared edge vertices at every crosswalk so both sidewalks and all crosswalks weld into a single connected navigation group for real A* + funnel path queries (`findPath`, `pickRandomPoint`, `findNearestCrosswalk`).
- **9-State FSM** (wired to `CharacterAnimationController`):
  - `IDLE`, `WALKING`, `RUNNING`, `WAITING`, `CROSSING`, `TALKING`, `AVOIDING`, `REACTING`, `SITTING` (plus schedule states `SHOP`, `PHONE`, `GO_HOME` and `TURN`).
- **7 Distinct Behaviour Profiles (`src/game/npcAi.ts`)**:
  - `commuter`, `shopper`, `cautious`, `hurried`, `relaxed`, `courier`, `social` — each with unique walk speed multiplier, run chance, personal space radius (`0.72–1.28 m`), safe road-crossing traffic gap (`9.5–20 m`), wait patience (`4–12 s`), road-crossing probability, and vehicle look-at range (`11–16 m`).
- **Real World Obstacles, Personal Space & Crosswalk Safety (`src/game/indianLife.ts`)**:
  - **Active NavMesh Path Steering**: follows `p.navPath[p.navPathIdx]` corner-by-corner (advancing within `1.6 m`) and automatically engages safe curb `WAITING`→`CROSSING` when the next path corner crosses to the opposite sidewalk.
  - **SpatialColliderGrid integration** (`builtTrack.colliderGrid` passed from `RacingEngine.ts`): prevents NPCs from walking through buildings, walls, shops, stalls, poles, trees, or barriers using O(1) oriented-box push-out.
  - **O(1) spatial hash grid** (`SPATIAL_CELL_SIZE = 4.0 m`) for pedestrian-to-pedestrian personal-space separation.
  - **Safe Crosswalk Logic & Tuned Vehicle Panic Radii**: stops on the curb in `WAITING` state when vehicles/player approach within `profile.safeTrafficGapM`, panics only inside `7.2 m` on sidewalks vs. `11.5 m` while `CROSSING` (calm `REACTING` look-at out to `12.0 m`), crosses safely (`CROSSING`) when clear, flips sidewalk side, and resumes `WALKING`.
  - **Head/Neck Vehicle Look-At**: smoothly looks toward passing vehicles when not talking to or right beside the player.
  - **Blocked-Path Recovery**: detects stuck NPCs (`< 0.28 m` progress over `2.0 s`), flips/nudges laterally, and re-paths via `CityNavMesh`.

## 3. Modified / Added Files
- `package.json` / `package-lock.json` — Added `three-pathfinding@1.3.0` (MIT).
- `src/game/npcNavMesh.ts` — *(new)* Triangulated city sidewalk + crosswalk NavMesh using `three-pathfinding`.
- `src/game/npcAi.ts` — Added canonical 9-state FSM labels and 7 `BEHAVIOR_PROFILES`.
- `src/game/characterAnimationSystem.ts` — Mapped `WALKING`, `RUNNING`, `WAITING`, `CROSSING`, `TALKING`, `AVOIDING`, `REACTING`, `SITTING` cleanly to animations.
- `src/game/indianLife.ts` — Integrated `CityNavMesh`, `SpatialColliderGrid`, O(1) spatial-hash separation, crosswalk waiting/crossing, vehicle look-at, reactions, and stuck recovery.
- `src/game/RacingEngine.ts` — Passed `this.builtTrack.colliderGrid` to `IndianLifeSystem`.

## 4. Honest Limitations
- NavMesh coverage spans the main city corridor sidewalks and crosswalks rather than full arbitrary off-road terrain or building interiors.
- Automated headless browser stress tests of crowded crosswalks and real-device phone FPS profiling were not executed inside this container. Please test standing at a crosswalk as cars approach to verify waiting, vehicle look-at, and crossing transitions live.
