# Open-World City & Chunk Streaming Research — BHARAT DRIVE

Date: 2027-01-01  
Stack: React 19 + TypeScript + Three.js `0.188.0` + JoltPhysics + Vite

## 1. Repository Research
All 4 requested repositories were inspected via the GitHub API and source listings:

| Repository | Stars | License | Inspected Structure | Key Patterns & Decision |
|---|---|---|---|---|
| [`obecerra3/OpenWorldJS`](https://github.com/obecerra3/OpenWorldJS) | 24 | **None declared (404)** | `js/game/{player,physics,world,multiplayer}`, Ammo.js moving terrain height chunk | **Architecture pattern adopted**: distance-threshold chunk activation/loading centered on the player. No source copied (no license). |
| [`jarvisar/citydriver2`](https://github.com/jarvisar/citydriver2) | 3 | **None declared (404)** | `src/mapgen/{road-hierarchy,districts,lots,road-network}`, `src/world/{chunk-batches,city-streets,city-parks,junction-geometry,street-furniture}` | **Architecture pattern adopted**: strict separation of road hierarchy/intersections, lot zoning (commercial/residential/parking/parks), and chunk-batched rendering. No source copied (no license). |
| [`kostslava/open-skylines`](https://github.com/kostslava/open-skylines) | 0 | **None declared (404)** | `js/{core,gfx,meshes,sim,traffic,transit,world}.js` (Arterial browser city builder) | **Architecture pattern adopted**: zoned city block districts (residential, commercial, market, public space) with day/night window emissives. No source copied (no license). |
| [`evancodez/dreamdriver`](https://github.com/evancodez/dreamdriver) | 0 | **None declared (404)** | README & `src/{world,vehicle,art,fx,gameplay}` (1.8 km island, 85 segments, 100% procedural canvas textures & meshes) | **Architecture pattern adopted**: zero-external-asset procedural PBR asphalt/paver/facade generation. No source copied (no license). |

Because none of the 4 repositories declares an SPDX open-source license, **zero code or assets were copied** from them; all implementation in `src/game/openWorldCity.ts` is original code for Bharat Drive.

## 2. Implemented Open-World City Expansion (`src/game/openWorldCity.ts`)
- **Single-Source-of-Truth Connected Road Network** (connected straight off `GRAND_TRACK`'s flat City Boulevard `x = 0, y = 0`):
  - **10 connected road segments** (`14 m` wide 2-lane avenues with dashed amber centerlines, white edge lines, curved-arm street lamps, flush asphalt junctions, stop bars, and zebra crosswalks).
  - **16 intersections** (including **11 cycling 3-phase traffic signals** synced live on Green 9 s → Amber 2 s → Red 6 s):
    - **North 4-Way Intersection (`z = -52`)**: branches both **West** into the new metropolitan grid (`x = 0 → -460`) and **East** along the north Downtown connector (`x = 0 → +244`).
    - **East Promenade Loop (`x = +244`, `z = +262`)**: loops south past the existing Downtown skyline and reconnects straight back into City Boulevard at `z = +262`.
    - **West Metropolitan Grid (`x ∈ [-460, -236]`, `z ∈ [-52, +316]`)**: 3 N–S avenues × 4 E–W cross-streets forming a fully connected, drivable street grid with zero dead ends.
- **Real World Streaming / Chunk Loading (`12` Zoned Urban Block Chunks)**:
  - Each block (`commercial`, `market`, `residential`, `parking`, `plaza`, `east_promenade`) lazily builds its Three.js group & instanced PBR meshes when within quality-scaled `loadRadius` (`320 / 450 / 580 / 740 m`, throttled to **max 1 chunk built per frame**) and **unloads & disposes** its local geometries when beyond `loadRadius + 120 m`.
  - Shared PBR textures/materials remain cached across chunk loads to eliminate GC spikes, while deterministic building/shop/booth/fountain/pole/tree colliders stay active in `SpatialColliderGrid` and JoltPhysics at all times.
- **District Features**:
  - **Commercial**: glass-curtain & cool-facade chamfered towers, retail awnings, illuminated signage, rooftop water tanks, palms, benches.
  - **Market / Shops**: colorful multi-storey bazaar rows, overhanging awnings, Hindi+English shopfronts, roadside parked cars, benches.
  - **Residential**: warm-plaster & stone mid-rise apartments, rooftop tanks, garden trees/palms, driveway parking, street seating.
  - **Parking Spaces**: asphalt parking lots with painted bay stripes, ticketing booth with boom arm, EV charging bollards, flood-lit perimeter trees, composite parked cars.
  - **Public Spaces / Plazas**: raised stone courtyard, lawn, central tiered fountain with animated water spout, shade trees/palms, radial park benches.
  - **East Promenade**: waterfront strip with shops, palms, benches, and street lighting facing the existing Downtown towers.

## 3. Preserved Areas & Modified Files
- `src/game/openWorldCity.ts` *(new)* — Road network, intersections, signals, streamed district chunks, colliders, spatial queries.
- `src/game/noise.ts` — Expanded flat coastal city basin west to `x = -520` and locked the expansion grid flat at `y = 0.0` (preserving bay, bridge, highway, mountains & tunnel).
- `src/game/terrain3d.ts` — Expanded terrain heightfield (`worldSize = 1792`, `offsetX = -716`) to comfortably contain the west grid.
- `src/game/indianCity.ts` — Cut clean openings in bazaar shops, raised footpaths, poles, and bollards at `z = -52` (both sides) and `z = +262` (east).
- `src/game/trackBuilder.ts` — Cut drive-through openings in sandstone kerb walls and barrier fences/colliders at the intersections; excluded expansion footprints from legacy random skyscrapers and mid-rise boulevard blocks; mounted/updated/disposed `openWorldCity` and merged its colliders & traffic signals.
- `src/game/RacingEngine.ts` — Lifted main-track barrier lateral clamps inside `isInsideCityExpansionBounds`, kept `offTrack = false` on expanded city roads, and grounded fallback movement smoothly at `EXP_ROAD_Y`.

## 4. Honest Limitations
- Expanded city blocks are built procedurally on a flat `y = 0.0` coastal plain; road-side AI traffic and NPCs still primarily circulate on the main `GRAND_TRACK` spline loop rather than turning onto the new west cross-streets.
- Live visual drive-through verification and real-device mobile FPS profiling were not executed inside this container.
