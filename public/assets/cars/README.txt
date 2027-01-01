Real 3D Car Models (.glb)
==========================

All four car classes load directly from this folder at runtime via Three.js
GLTFLoader with Meshopt decompression and local Basis/KTX2 transcoding
(`/public/basis/`). If a file fails to load, Apex Line automatically falls back
to its built-in procedural lofted car models.

Files:
- sports.glb   — Mid-Engine Supercar (LOD1, v2)
- muscle.glb   — Muscle Car (LOD1, v1)
- suv.glb      — Mid-Size SUV (LOD1, v1)
- formula.glb  — Open-Wheel Formula Car (LOD1, v1)

License:
All four models are original, unbranded assets released under CC0 1.0 Public
Domain (no attribution required, free for personal and commercial use).
Source: https://tevy.dev/models

Conventions:
- Units: meters, +Y up, +Z forward, tyres flush at Y = 0
- Separate nodes: wheel_FL, wheel_FR, wheel_RL, wheel_RR (+ steer_FL / steer_FR)
- Per-car customization in Apex Line dynamically recolors paint, accent/stripe,
  caliper, rim, headlight, and reactive brake-light materials per racer.
