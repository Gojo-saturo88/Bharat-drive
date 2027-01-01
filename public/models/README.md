# Optional CC0 `.glb` Models for Bharat Drive

Drop CC0 `.glb` files from **Kenney** (`https://kenney.nl/assets`) or **Quaternius** (`https://quaternius.com/`) into this folder. The server automatically exposes them via `GET /api/models` with zero 404 errors when empty, and the game seamlessly upgrades built-in fallback models as soon as files are present.

## Expected Filenames

### NPCs (human models with Idle / Walk / Run animations)
- `npc_1.glb`
- `npc_2.glb`
- `npc_3.glb`
- `npc_4.glb`

### Vehicles
- `car.glb`
- `bus.glb`
- `truck.glb`
- `bike.glb`

## Conventions
- Units: meters, `+Y` up, `+Z` forward, feet/tyres grounded at `Y = 0` (the loader automatically scales and grounds models).
- Geometry and animation clips are loaded once and shared across all NPCs and vehicles via `SkeletonUtils.clone` (NPCs) and `Object3D.clone` (vehicles).
- See `CREDITS.md` in the project root for verified pack pages and CC0 licenses.
