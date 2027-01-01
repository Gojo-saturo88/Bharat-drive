import * as THREE from 'three';

export type ColliderKind =
  | 'building'
  | 'shop'
  | 'stall'
  | 'temple'
  | 'pillar'
  | 'arch'
  | 'gate'
  | 'bridge_pier'
  | 'pole'
  | 'tree'
  | 'barrier'
  | 'water_edge'
  | 'wall';

export interface WorldCollider {
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  cosY: number;
  sinY: number;
  minY: number;
  maxY: number;
  kind?: ColliderKind;
}

/** Add an oriented 3D box collider matching Three.js Object3D rotation.y = yaw */
export function addBoxCollider(
  out: WorldCollider[],
  cx: number,
  cz: number,
  halfW: number,
  halfD: number,
  yaw: number,
  minY: number,
  maxY: number,
  kind: ColliderKind = 'building',
): void {
  if (halfW <= 0.01 || halfD <= 0.01 || maxY <= minY) return;
  out.push({
    cx,
    cz,
    halfW,
    halfD,
    cosY: Math.cos(yaw),
    sinY: Math.sin(yaw),
    minY,
    maxY,
    kind,
  });
}

/** Add a box collider positioned/rotated inside a parent transform (matching Three.js Y rotation) */
export function addLocalBoxCollider(
  out: WorldCollider[],
  parentX: number,
  parentZ: number,
  parentYaw: number,
  localX: number,
  localZ: number,
  halfW: number,
  halfD: number,
  localYaw: number,
  minY: number,
  maxY: number,
  kind: ColliderKind = 'building',
): void {
  const c = Math.cos(parentYaw);
  const s = Math.sin(parentYaw);
  const wx = parentX + localX * c + localZ * s;
  const wz = parentZ - localX * s + localZ * c;
  addBoxCollider(out, wx, wz, halfW, halfD, parentYaw + localYaw, minY, maxY, kind);
}

/** Add a compact square proxy collider for cylindrical trunks, poles, or columns */
export function addCylinderCollider(
  out: WorldCollider[],
  cx: number,
  cz: number,
  radius: number,
  minY: number,
  maxY: number,
  kind: ColliderKind = 'pole',
): void {
  addBoxCollider(out, cx, cz, radius, radius, 0, minY, maxY, kind);
}

export interface ColliderResolution {
  hit: boolean;
  x: number;
  z: number;
  nx: number;
  nz: number;
  maxPen: number;
  kind?: ColliderKind;
}

/**
 * Uniform 2D spatial hash grid for fast O(1)-nearby oriented box collision checks.
 * Zero per-frame heap allocations during resolution.
 */
export class SpatialColliderGrid {
  public readonly colliders: WorldCollider[];
  private readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly cells = new Map<string, number[]>();
  private readonly seenStamp: Uint32Array;
  private stamp = 1;

  constructor(colliders: WorldCollider[], cellSize = 24) {
    this.colliders = colliders;
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
    this.seenStamp = new Uint32Array(colliders.length);

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      const absCos = Math.abs(c.cosY);
      const absSin = Math.abs(c.sinY);
      const extX = absCos * c.halfW + absSin * c.halfD;
      const extZ = absSin * c.halfW + absCos * c.halfD;
      const minCX = Math.floor((c.cx - extX) * this.invCellSize);
      const maxCX = Math.floor((c.cx + extX) * this.invCellSize);
      const minCZ = Math.floor((c.cz - extZ) * this.invCellSize);
      const maxCZ = Math.floor((c.cz + extZ) * this.invCellSize);

      for (let gx = minCX; gx <= maxCX; gx++) {
        for (let gz = minCZ; gz <= maxCZ; gz++) {
          const key = `${gx},${gz}`;
          let bucket = this.cells.get(key);
          if (!bucket) {
            bucket = [];
            this.cells.set(key, bucket);
          }
          bucket.push(i);
        }
      }
    }
  }

  public resolveCircle(
    px: number,
    pz: number,
    py: number,
    entityHeight: number,
    radius: number,
    out: ColliderResolution,
  ): void {
    let x = px;
    let z = pz;
    let hit = false;
    let bestPen = 0;
    let bestNx = 0;
    let bestNz = 0;
    let bestKind: ColliderKind | undefined;

    this.stamp++;
    if (this.stamp >= 0xfffffff0) {
      this.seenStamp.fill(0);
      this.stamp = 1;
    }
    const curStamp = this.stamp;

    const minCX = Math.floor((x - radius) * this.invCellSize);
    const maxCX = Math.floor((x + radius) * this.invCellSize);
    const minCZ = Math.floor((z - radius) * this.invCellSize);
    const maxCZ = Math.floor((z + radius) * this.invCellSize);

    for (let gx = minCX; gx <= maxCX; gx++) {
      for (let gz = minCZ; gz <= maxCZ; gz++) {
        const bucket = this.cells.get(`${gx},${gz}`);
        if (!bucket) continue;

        for (let b = 0; b < bucket.length; b++) {
          const idx = bucket[b];
          if (this.seenStamp[idx] === curStamp) continue;
          this.seenStamp[idx] = curStamp;

          const bc = this.colliders[idx];
          // Respect vertical clearance so vehicles pass cleanly under elevated bridges, flyovers & skybridges
          if (py + entityHeight <= bc.minY || py >= bc.maxY) continue;

          const dx = x - bc.cx;
          const dz = z - bc.cz;
          const maxExtent = bc.halfW + bc.halfD + radius;
          if (Math.abs(dx) > maxExtent || Math.abs(dz) > maxExtent) continue;

          // World delta -> collider local frame
          const lx = dx * bc.cosY - dz * bc.sinY;
          const lz = dx * bc.sinY + dz * bc.cosY;
          const clampX = Math.max(-bc.halfW, Math.min(bc.halfW, lx));
          const clampZ = Math.max(-bc.halfD, Math.min(bc.halfD, lz));
          const ex = lx - clampX;
          const ez = lz - clampZ;
          const dSq = ex * ex + ez * ez;

          if (dSq < radius * radius) {
            const dist = Math.sqrt(dSq);
            let nlx = 0;
            let nlz = 0;
            let pen = 0;

            if (dist > 0.0005) {
              nlx = ex / dist;
              nlz = ez / dist;
              pen = radius - dist;
            } else {
              // Inside box: push out along nearest face to prevent ever getting stuck inside geometry
              const pxFace = bc.halfW - Math.abs(lx);
              const pzFace = bc.halfD - Math.abs(lz);
              if (pxFace < pzFace) {
                nlx = lx >= 0 ? 1 : -1;
                pen = pxFace + radius;
              } else {
                nlz = lz >= 0 ? 1 : -1;
                pen = pzFace + radius;
              }
            }

            // Local normal -> world normal
            const wnx = nlx * bc.cosY + nlz * bc.sinY;
            const wnz = -nlx * bc.sinY + nlz * bc.cosY;
            x += wnx * pen;
            z += wnz * pen;
            hit = true;
            if (pen >= bestPen) {
              bestPen = pen;
              bestNx = wnx;
              bestNz = wnz;
              bestKind = bc.kind;
            }
          }
        }
      }
    }

    out.hit = hit;
    out.x = x;
    out.z = z;
    out.nx = bestNx;
    out.nz = bestNz;
    out.maxPen = bestPen;
    out.kind = bestKind;
  }
}

const DEBUG_COLORS: Record<ColliderKind, [number, number, number]> = {
  building: [0.22, 0.74, 0.97], // sky
  shop: [0.38, 0.65, 0.98], // blue
  stall: [0.98, 0.75, 0.14], // amber
  temple: [0.96, 0.62, 0.04], // gold
  pillar: [0.97, 0.44, 0.44], // red
  arch: [0.98, 0.57, 0.24], // orange
  gate: [0.95, 0.36, 0.36], // crimson
  bridge_pier: [0.94, 0.27, 0.27], // bright red
  pole: [0.2, 0.83, 0.6], // emerald
  tree: [0.13, 0.77, 0.37], // green
  barrier: [0.75, 0.52, 0.99], // violet
  water_edge: [0.18, 0.83, 0.93], // cyan
  wall: [0.66, 0.33, 0.97], // purple
};

/** Build a single draw-call LineSegments wireframe mesh visualizing every collider box */
export function buildColliderDebugLines(colliders: WorldCollider[]): {
  object: THREE.LineSegments;
  dispose: () => void;
} {
  // 12 edges * 2 vertices per box = 24 vertices * 3 floats
  const totalVerts = colliders.length * 24;
  const positions = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  let vi = 0;
  const writeEdge = (
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    r: number, g: number, b: number,
  ) => {
    const o0 = vi * 3;
    positions[o0] = x0;
    positions[o0 + 1] = y0;
    positions[o0 + 2] = z0;
    colors[o0] = r;
    colors[o0 + 1] = g;
    colors[o0 + 2] = b;
    vi++;
    const o1 = vi * 3;
    positions[o1] = x1;
    positions[o1 + 1] = y1;
    positions[o1 + 2] = z1;
    colors[o1] = r;
    colors[o1 + 1] = g;
    colors[o1 + 2] = b;
    vi++;
  };

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const [r, g, b] = DEBUG_COLORS[c.kind ?? 'building'];
    const wx = (lx: number, lz: number) => c.cx + lx * c.cosY + lz * c.sinY;
    const wz = (lx: number, lz: number) => c.cz - lx * c.sinY + lz * c.cosY;

    const hw = c.halfW;
    const hd = c.halfD;
    const y0 = c.minY;
    const y1 = Math.min(c.maxY, c.minY + 18); // cap towering skyscrapers visually for readability

    const x00 = wx(-hw, -hd), z00 = wz(-hw, -hd);
    const x10 = wx(hw, -hd), z10 = wz(hw, -hd);
    const x11 = wx(hw, hd), z11 = wz(hw, hd);
    const x01 = wx(-hw, hd), z01 = wz(-hw, hd);

    // Bottom face
    writeEdge(x00, y0, z00, x10, y0, z10, r, g, b);
    writeEdge(x10, y0, z10, x11, y0, z11, r, g, b);
    writeEdge(x11, y0, z11, x01, y0, z01, r, g, b);
    writeEdge(x01, y0, z01, x00, y0, z00, r, g, b);
    // Top face
    writeEdge(x00, y1, z00, x10, y1, z10, r, g, b);
    writeEdge(x10, y1, z10, x11, y1, z11, r, g, b);
    writeEdge(x11, y1, z11, x01, y1, z01, r, g, b);
    writeEdge(x01, y1, z01, x00, y1, z00, r, g, b);
    // Vertical edges
    writeEdge(x00, y0, z00, x00, y1, z00, r, g, b);
    writeEdge(x10, y0, z10, x10, y1, z10, r, g, b);
    writeEdge(x11, y0, z11, x11, y1, z11, r, g, b);
    writeEdge(x01, y0, z01, x01, y1, z01, r, g, b);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    depthTest: true,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  return {
    object: lines,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
