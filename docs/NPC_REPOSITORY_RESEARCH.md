# NPC Repository Research — BHARAT DRIVE / APEX LINE ULTIMATE

Date: 2027-01-01  
Target Stack: React 19 + TypeScript + Three.js `0.188.0` + Vite

## Summary of Requested Repositories (Direct GitHub Inspection)

| Repository | License | Three.js Compatibility | Key Findings | Decision |
|---|---|---|---|---|
| [`ch-bas/rocketbox-threejs`](https://github.com/ch-bas/rocketbox-threejs) | **MIT** (`LICENSE` + `LICENSE-ROCKETBOX.md`, Microsoft Rocketbox `Copyright (c) 2020 Microsoft`) | **Exact match (`three@0.188.0`)** | 115 realistic rigged adult humans converted to meshopt + WebP `.glb` (~0.35–0.6 MB at `low` LOD), feet on `y = 0`, facing `+Z`, clean hair opacity maps, plus **25 shared motion-captured animation clips** (`rocketbox-anims-male.glb` & `rocketbox-anims-female.glb`: `idle`, `idle_breathe`, `idle_look_around`, `walk`, `stroll`, `turn_left_90`, `turn_right_90`, `sit_chair_idle`, `talk`, `listen`, `wave`, `phone_talk`, `phone_text`, etc.). | **Integrated**: Extracted **12 distinct adult humans (6 male + 6 female)** + both animation bundles (8.7 MB total) with `LICENSE-ROCKETBOX.md` & `CREDITS.md` preserved inside `public/models/humans/rocketbox/`. |
| [`mudiadamz/humans-threejs`](https://github.com/mudiadamz/humans-threejs) | **None / Unspecified** (GitHub license API returned `Not Found`) | Targets Three.js `0.180.x` | Low-poly instanced humans (`human-male.glb`, `human-female.glb`). Because no explicit open-source license file exists, assets cannot safely be redistributed. | **Rejected for asset reuse**; only noted crowd-instancing & procedural variety concepts. |
| [`pixiv/three-vrm`](https://github.com/pixiv/three-vrm) | **MIT** | **`three >= 0.137`** (`@pixiv/three-vrm@3.7.0` installed cleanly) | Official Three.js loader plugin (`VRMLoaderPlugin`) supporting VRM 0.x & 1.0 rigged avatars, normalized humanoid bones, spring bones, and look-at/expressions. | **Integrated**: Installed `@pixiv/three-vrm@3.7.0` and registered `VRMLoaderPlugin` inside `npcCharacterSystem.ts` so `.vrm` human models load natively alongside `.glb` and `.gltf`. |

## License Compliance
- **`public/models/humans/rocketbox/LICENSE-ROCKETBOX.md`** and **`CREDITS.md`** are kept unmodified alongside the extracted Rocketbox GLBs (`Copyright (c) 2020 Microsoft`, MIT License; Gonzalez-Franco M, et al. 2020 citation included).
- **`@pixiv/three-vrm`** is MIT-licensed.
- **`rpm_human.glb`**, **`michelle.glb`**, and **`xbot_anims.glb`** come from the official `mrdoob/three.js` repository (`examples/models/gltf/`). Verify Ready Player Me / Mixamo redistribution terms before commercial launch.
- **No assets** were copied from `mudiadamz/humans-threejs` due to missing license metadata.

## Earlier Evaluated Repositories (Phase 1 NPC Overhaul)
Previously assessed architectural references (no raw assets copied): `norio/ecctrl-vrm`, `Louis3797/r3f-world-with-character`, `bankutech/open-city-3d`, `gmetrixr/walkable`, `AnushkaMadushanka/virtual-showroom`, `Conv-AI/ThreeJs-World-Tutorial`, `jays0606/3d-avatar-controller`, `grep-many/perspecta`, `askalice/threejs-worldgen`.
