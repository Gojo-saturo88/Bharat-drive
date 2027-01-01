# Living-City Simulation Architecture

Bharat Drive combines rigged adult human NPCs, connected sidewalk navigation, daily activity schedules, paired conversations, and bidirectional vehicle–pedestrian yielding inside a modular, zero-GC-friendly loop.

## Referenced Repositories & Ideas Adopted
- **`ch-bas/rocketbox-threejs`**: Real rigged adult character assets (male/female variations, distinct clothing/appearances) loaded lazily through `src/game/npcCharacterSystem.ts`.
- **`mudiadamz/humans-threejs`**: Crowd spawning, distance-based LOD animation throttling, and frustum culling so off-screen pedestrians keep navigating without GPU or bone-skinning cost.
- **`Mugen87/yuka`**: Goal-oriented autonomous agent profiles (`commuter`, `shopper`, `cautious`, `hurried`, `relaxed`, `courier`, `social`) with personal-space steering and stuck recovery.
- **`isaac-mason/recast-navigation-js`**: Connected polygon navigation mesh concepts mirrored in `src/game/npcNavMesh.ts` (`three-pathfinding` welded sidewalk + 8 crosswalk zone).
- **`mikenevermiss/midnight-grid`**: Living city clock coupling day/night progression to pedestrian density, crossing frequency, and traffic obedience across intersections.

## Modular Architecture
- **`src/game/livingCitySimulation.ts`**:
  - `resolveDayPeriod(nightFactor, dayClockSec)`: maps the live cosine sun curve into `morning`, `midday`, `dusk`, and `night`.
  - `pickLivingCityRoutine(role, period, seed)`: role-specific weighted schedules (`WALKING`, `RUNNING`, `SHOP`, `SITTING`, `TALKING`, `PHONE`, `WAITING`, `GO_HOME`), duration windows, speed scales, and crossing biases.
  - `resolveSafeNpcSpawn(...)`: checks both `SpatialColliderGrid` (buildings, poles, awnings) and active `VehicleFootprint[]` (parked vehicles), nudging spawns safely within the sidewalk corridor before rendering or relocating.
  - `SocialPairCoordinator`: pairs nearby eligible sidewalk NPCs into synchronized face-to-face `TALKING` conversations (`6.5–11.5 s`) and releases them immediately on traffic panic, player interaction, horn, or separation.
- **`src/game/indianLife.ts`**:
  - Runs the multi-state FSM (`WALKING`, `RUNNING`, `WAITING`, `CROSSING`, `TALKING`, `SHOP`, `SITTING`, `PHONE`, `AVOIDING`, `REACTING`, `GO_HOME`), frustum culling, spatial-hash personal space, and dialogue interaction.
  - Exports zero-GC `getCrossingPedestrians(): PedestrianHazard[]` for any pedestrian crossing or stepping inside the roadway band.
  - Exposes `setParkedVehicleObstacles(vehicles)` to keep spawns clear when cars are parked or entered.
- **`src/game/indianVehicles.ts`**:
  - AI traffic obeys red/amber signals, slows for street cattle, yields laterally on horn, and **brakes/stops for crossing pedestrians** (`dist < 9.5 m` full stop, `< 18 m` creep, `< 24 m` slow down), illuminating brake lights automatically and resuming once the lane clears.
- **`src/game/RacingEngine.ts`**:
  - Synchronizes active parked vehicle footprints to `IndianLifeSystem` on world start, vehicle exit, and vehicle entry.
  - Passes `lifeSystem.getCrossingPedestrians()` to `TrafficSystem.update(...)` and `dayClockSec` to `IndianLifeSystem.update(...)` each frame.

## Daily Activity Matrix
| Period | Typical Patterns | Crossing Bias |
| --- | --- | --- |
| **Morning** | Commuters hurry (`WALKING`/`RUNNING`), students move fast, shops open | `1.2×` |
| **Midday** | Shopkeepers & families linger (`SHOP`), elderly & families sit (`SITTING`), students socialize | `1.0×` |
| **Dusk** | Social golden-hour peak (`TALKING`, `SITTING`, `WALKING`), commuters head home | `1.15×` |
| **Night** | Quiet streets, higher `GO_HOME`, fewer road crossings | `0.42×` |

## Testing Limits
Headless Node verification (`npx tsx`), TypeScript typechecking (`tsc --noEmit`), and production bundling (`vite build`) verify the simulation logic, types, and compilation. Live interactive WebGL visual verification in a real desktop/mobile browser was not executed in this container.
