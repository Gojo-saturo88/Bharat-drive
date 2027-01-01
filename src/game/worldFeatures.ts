import * as THREE from 'three';
import type { BuilderPropKind, WorldCollectibleDef } from '../shared/worldFeatures.ts';
import type { GraphicsQuality } from '../shared/types.ts';

export interface BuiltBuilderProp {
  group: THREE.Group;
  nightEmissives: { mat: THREE.MeshStandardMaterial; dayIntensity: number; nightIntensity: number }[];
  dispose: () => void;
}

/** Shared helper for creating soft round glowing dots (used for fireflies & warm lamp halos) */
function createSoftGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(255, 245, 195, 1.0)');
    grad.addColorStop(0.32, 'rgba(255, 200, 96, 0.72)');
    grad.addColorStop(0.7, 'rgba(255, 165, 50, 0.16)');
    grad.addColorStop(1.0, 'rgba(255, 150, 30, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeMat(
  color: number,
  roughness = 0.78,
  metalness = 0.08,
  emissive = 0x000000,
  emissiveIntensity = 0,
  ghost = false,
): THREE.MeshStandardMaterial {
  if (ghost) {
    return new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      roughness: 0.4,
    });
  }
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
  });
}

/** Build a lightweight, charming Indian street prop for the in-game World/Prop Builder */
export function buildBuilderPropMesh(kind: BuilderPropKind, ghost = false): BuiltBuilderProp {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const nightEmissives: BuiltBuilderProp['nightEmissives'] = [];

  const add = (
    geo: THREE.BufferGeometry,
    mat: THREE.MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    geos.push(geo);
    mats.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = !ghost;
    mesh.receiveShadow = !ghost;
    group.add(mesh);
    return mesh;
  };

  if (kind === 'chai_stall') {
    const wood = makeMat(0x7c4a26, 0.88, 0.05, 0, 0, ghost);
    const counter = makeMat(0xd97706, 0.72, 0.1, 0, 0, ghost);
    const awning = makeMat(0x16a34a, 0.85, 0.02, 0, 0, ghost);
    const stripe = makeMat(0xfacc15, 0.85, 0.02, 0, 0, ghost);
    const metal = makeMat(0x64748b, 0.4, 0.75, 0, 0, ghost);
    const lampMat = makeMat(0xfff3b0, 0.25, 0.0, 0xffb703, ghost ? 0.4 : 0.6, ghost);
    nightEmissives.push({ mat: lampMat, dayIntensity: 0.4, nightIntensity: 4.5 });

    add(new THREE.BoxGeometry(2.9, 1.05, 1.8), wood, 0, 0.52, 0);
    add(new THREE.BoxGeometry(3.0, 0.1, 1.92), counter, 0, 1.08, 0);
    // 4 corner bamboo poles
    for (const [px, pz] of [[-1.35, -0.82], [1.35, -0.82], [-1.35, 0.82], [1.35, 0.82]]) {
      add(new THREE.CylinderGeometry(0.055, 0.065, 2.55, 6), wood, px, 1.28, pz);
    }
    // Sloped festive awning + yellow trim fascia
    add(new THREE.BoxGeometry(3.2, 0.12, 2.2), awning, 0, 2.54, 0, 0.1, 0, 0);
    add(new THREE.BoxGeometry(3.24, 0.24, 0.08), stripe, 0, 2.4, 1.08);
    // Tea kettle & glowing lantern bulb
    add(new THREE.CylinderGeometry(0.16, 0.2, 0.24, 8), metal, -0.65, 1.25, 0.3);
    add(new THREE.SphereGeometry(0.14, 10, 8), lampMat, 0.5, 2.25, 0.5);
    add(new THREE.SphereGeometry(0.12, 10, 8), lampMat, -0.5, 2.25, 0.5);
  } else if (kind === 'speed_ramp') {
    const steel = makeMat(0x475569, 0.52, 0.65, 0, 0, ghost);
    const topDeck = makeMat(0xea580c, 0.68, 0.18, 0, 0, ghost);
    const stripe = makeMat(0xfef08a, 0.62, 0.08, 0, 0, ghost);
    // Angled deck matching Jolt collider pitch (-0.24 rad) so vehicles launch upward along +Z
    add(new THREE.BoxGeometry(4.4, 0.32, 6.2), steel, 0, 0.42, 0, -0.24, 0, 0);
    add(new THREE.BoxGeometry(4.1, 0.06, 6.0), topDeck, 0, 0.59, 0, -0.24, 0, 0);
    add(new THREE.BoxGeometry(0.45, 0.08, 5.6), stripe, -1.5, 0.61, 0, -0.24, 0, 0);
    add(new THREE.BoxGeometry(0.45, 0.08, 5.6), stripe, 1.5, 0.61, 0, -0.24, 0, 0);
    // Rear support wedge legs
    add(new THREE.BoxGeometry(0.28, 1.05, 0.28), steel, -1.9, 0.52, 2.5);
    add(new THREE.BoxGeometry(0.28, 1.05, 0.28), steel, 1.9, 0.52, 2.5);
  } else if (kind === 'marigold_arch') {
    const pillarMat = makeMat(0xfef3c7, 0.85, 0.02, 0, 0, ghost);
    const saffron = makeMat(0xf97316, 0.8, 0.04, 0, 0, ghost);
    const yellow = makeMat(0xfacc15, 0.78, 0.04, 0, 0, ghost);
    const bulbMat = makeMat(0xfffbeb, 0.2, 0.0, 0xfbbf24, ghost ? 0.5 : 0.65, ghost);
    nightEmissives.push({ mat: bulbMat, dayIntensity: 0.35, nightIntensity: 5.0 });

    // Wide open center gap so cars, buses, and trucks drive straight through
    add(new THREE.BoxGeometry(0.85, 4.6, 0.85), pillarMat, -4.2, 2.3, 0);
    add(new THREE.BoxGeometry(0.85, 4.6, 0.85), pillarMat, 4.2, 2.3, 0);
    add(new THREE.BoxGeometry(9.4, 0.72, 0.78), saffron, 0, 4.78, 0);
    add(new THREE.BoxGeometry(8.9, 0.32, 0.9), yellow, 0, 4.35, 0);
    // Draped marigold bulbs across the span
    for (let i = -3; i <= 3; i++) {
      add(new THREE.SphereGeometry(0.16, 8, 6), i % 2 === 0 ? bulbMat : yellow, i * 1.15, 4.02, 0.22);
    }
  } else if (kind === 'street_lamp') {
    const poleMat = makeMat(0x334155, 0.52, 0.72, 0, 0, ghost);
    const bulbMat = makeMat(0xfffbeb, 0.18, 0.0, 0xffd166, ghost ? 0.45 : 0.5, ghost);
    nightEmissives.push({ mat: bulbMat, dayIntensity: 0.25, nightIntensity: 6.2 });

    add(new THREE.CylinderGeometry(0.12, 0.2, 5.4, 8), poleMat, 0, 2.7, 0);
    add(new THREE.BoxGeometry(1.5, 0.12, 0.16), poleMat, 0.62, 5.26, 0);
    add(new THREE.BoxGeometry(0.55, 0.16, 0.34), poleMat, 1.25, 5.2, 0);
    add(new THREE.SphereGeometry(0.2, 10, 8), bulbMat, 1.25, 5.05, 0);
  } else if (kind === 'banyan_tree') {
    const bark = makeMat(0x5b3b24, 0.95, 0.02, 0, 0, ghost);
    const leafA = makeMat(0x2d6a4f, 0.86, 0.02, 0, 0, ghost);
    const leafB = makeMat(0x40916c, 0.84, 0.02, 0, 0, ghost);

    add(new THREE.CylinderGeometry(0.38, 0.62, 4.0, 8), bark, 0, 2.0, 0);
    add(new THREE.IcosahedronGeometry(2.6, 1), leafA, 0, 4.9, 0, 0, 0, 0).scale.set(1.22, 0.72, 1.2);
    add(new THREE.IcosahedronGeometry(1.85, 1), leafB, 1.25, 4.35, 0.8).scale.set(1.1, 0.68, 1.1);
    add(new THREE.IcosahedronGeometry(1.75, 1), leafB, -1.2, 4.45, -0.75).scale.set(1.05, 0.68, 1.05);
  } else if (kind === 'barricade') {
    const orange = makeMat(0xea580c, 0.62, 0.08, 0, 0, ghost);
    const white = makeMat(0xf1f5f9, 0.65, 0.05, 0, 0, ghost);
    const base = makeMat(0x475569, 0.85, 0.1, 0, 0, ghost);

    add(new THREE.BoxGeometry(2.8, 0.24, 0.72), base, 0, 0.12, 0);
    add(new THREE.BoxGeometry(2.7, 0.72, 0.42), orange, 0, 0.6, 0);
    for (const sx of [-0.85, 0, 0.85]) {
      add(new THREE.BoxGeometry(0.34, 0.74, 0.45), white, sx, 0.6, 0, 0, 0, 0.22);
    }
  } else if (kind === 'signboard') {
    const poleMat = makeMat(0x475569, 0.5, 0.65, 0, 0, ghost);
    const boardMat = makeMat(0x0369a1, 0.5, 0.2, 0x0284c7, ghost ? 0.35 : 0.22, ghost);
    const trimMat = makeMat(0xf8fafc, 0.6, 0.1, 0x38bdf8, ghost ? 0.25 : 0.12, ghost);
    nightEmissives.push({ mat: boardMat, dayIntensity: 0.15, nightIntensity: 1.45 });
    nightEmissives.push({ mat: trimMat, dayIntensity: 0.1, nightIntensity: 1.8 });

    add(new THREE.CylinderGeometry(0.09, 0.11, 3.4, 8), poleMat, -0.9, 1.7, 0);
    add(new THREE.CylinderGeometry(0.09, 0.11, 3.4, 8), poleMat, 0.9, 1.7, 0);
    add(new THREE.BoxGeometry(2.6, 1.15, 0.16), boardMat, 0, 2.85, 0);
    add(new THREE.BoxGeometry(2.4, 0.12, 0.18), trimMat, 0, 3.02, 0);
    add(new THREE.BoxGeometry(1.5, 0.12, 0.18), trimMat, -0.35, 2.7, 0);
  } else {
    // Bazaar umbrella + wooden crate + warm hanging string light
    const crateMat = makeMat(0x92400e, 0.88, 0.04, 0, 0, ghost);
    const poleMat = makeMat(0x334155, 0.55, 0.6, 0, 0, ghost);
    const canopyMat = makeMat(0xdb2777, 0.82, 0.02, 0, 0, ghost);
    const bulbMat = makeMat(0xfef9c3, 0.2, 0.0, 0xfbbf24, ghost ? 0.4 : 0.5, ghost);
    nightEmissives.push({ mat: bulbMat, dayIntensity: 0.25, nightIntensity: 4.0 });

    add(new THREE.BoxGeometry(1.55, 0.88, 1.55), crateMat, 0, 0.44, 0);
    add(new THREE.CylinderGeometry(0.06, 0.07, 2.9, 8), poleMat, 0, 1.45, 0);
    add(new THREE.ConeGeometry(2.15, 0.88, 8), canopyMat, 0, 2.95, 0);
    add(new THREE.SphereGeometry(0.14, 8, 6), bulbMat, 0.42, 2.42, 0.42);
  }

  return {
    group,
    nightEmissives,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

/** Floating Heritage Coins scattered across Bharat Drive for open-world exploration */
export class CollectiblesSystem {
  public readonly group = new THREE.Group();
  private defs: WorldCollectibleDef[];
  private collected = new Set<string>();
  private meshes = new Map<string, { root: THREE.Group; coin: THREE.Mesh; ring: THREE.Mesh; baseY: number; phase: number }>();
  private coinGeo: THREE.CylinderGeometry;
  private coinMat: THREE.MeshStandardMaterial;
  private innerGeo: THREE.CylinderGeometry;
  private innerMat: THREE.MeshStandardMaterial;
  private ringGeo: THREE.RingGeometry;
  private ringMat: THREE.MeshBasicMaterial;

  constructor(defs: WorldCollectibleDef[], initialCollected: Iterable<string>) {
    this.defs = defs;
    for (const id of initialCollected) this.collected.add(id);

    this.coinGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.16, 18);
    this.coinGeo.rotateX(Math.PI / 2);
    this.coinMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 0.72,
      metalness: 0.72,
      roughness: 0.24,
      toneMapped: false,
    });
    this.innerGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.19, 12);
    this.innerGeo.rotateX(Math.PI / 2);
    this.innerMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.55,
      metalness: 0.5,
      roughness: 0.3,
    });
    this.ringGeo = new THREE.RingGeometry(0.76, 1.05, 24);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    defs.forEach((def, idx) => {
      const root = new THREE.Group();
      root.position.set(def.x, def.y, def.z);
      const coin = new THREE.Mesh(this.coinGeo, this.coinMat);
      const inner = new THREE.Mesh(this.innerGeo, this.innerMat);
      coin.add(inner);
      const ring = new THREE.Mesh(this.ringGeo, this.ringMat);
      ring.position.y = -0.92;
      root.add(coin, ring);
      root.visible = !this.collected.has(def.id);
      this.group.add(root);
      this.meshes.set(def.id, { root, coin, ring, baseY: def.y, phase: idx * 0.65 });
    });
  }

  public syncCollected(ids: Iterable<string>): void {
    this.collected.clear();
    for (const id of ids) this.collected.add(id);
    for (const [id, entry] of this.meshes.entries()) {
      entry.root.visible = !this.collected.has(id);
    }
  }

  public update(nowSec: number, px: number, py: number, pz: number, pickupRadius = 3.8): WorldCollectibleDef | null {
    let picked: WorldCollectibleDef | null = null;
    const rSq = pickupRadius * pickupRadius;

    for (const def of this.defs) {
      if (this.collected.has(def.id)) continue;
      const entry = this.meshes.get(def.id);
      if (!entry) continue;

      const dx = px - def.x;
      const dz = pz - def.z;
      const dSq = dx * dx + dz * dz;
      // Only animate coins within 180m for peak mobile FPS
      if (dSq < 32400) {
        entry.coin.rotation.y = nowSec * 2.1 + entry.phase;
        entry.coin.position.y = Math.sin(nowSec * 2.8 + entry.phase) * 0.22;
        const pulse = 0.88 + Math.sin(nowSec * 3.4 + entry.phase) * 0.14;
        entry.ring.scale.setScalar(pulse);
      }

      if (!picked && dSq < rSq && Math.abs(py - (def.y - 1.0)) < 3.6) {
        this.collected.add(def.id);
        entry.root.visible = false;
        picked = def;
      }
    }
    return picked;
  }

  public dispose(): void {
    this.coinGeo.dispose();
    this.coinMat.dispose();
    this.innerGeo.dispose();
    this.innerMat.dispose();
    this.ringGeo.dispose();
    this.ringMat.dispose();
  }
}

/** Soft round drifting fireflies / dusk orbs that bring night-time Bharat Drive alive */
export class NightFireflySystem {
  public readonly points: THREE.Points;
  private geo: THREE.BufferGeometry;
  private mat: THREE.PointsMaterial;
  private tex: THREE.CanvasTexture;
  private offsets: Float32Array;
  private speeds: Float32Array;
  private count: number;

  constructor(quality: GraphicsQuality) {
    this.count = quality === 'low' ? 32 : quality === 'medium' ? 64 : 110;
    const pos = new Float32Array(this.count * 3);
    this.offsets = new Float32Array(this.count * 3);
    this.speeds = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 8 + Math.random() * 58;
      this.offsets[i * 3] = Math.cos(ang) * dist;
      this.offsets[i * 3 + 1] = 0.8 + Math.random() * 7.2;
      this.offsets[i * 3 + 2] = Math.sin(ang) * dist;
      this.speeds[i] = 0.45 + Math.random() * 0.9;
      pos[i * 3] = this.offsets[i * 3];
      pos[i * 3 + 1] = this.offsets[i * 3 + 1];
      pos[i * 3 + 2] = this.offsets[i * 3 + 2];
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.tex = createSoftGlowTexture();
    this.mat = new THREE.PointsMaterial({
      map: this.tex,
      color: 0xffd166,
      size: 0.72,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
  }

  public update(nowSec: number, cx: number, cy: number, cz: number, factor: number): void {
    this.points.visible = factor > 0.04;
    if (!this.points.visible) return;
    this.mat.opacity = Math.min(0.85, factor * 0.78);
    const attr = this.geo.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const sp = this.speeds[i];
      const ox = this.offsets[i * 3];
      const oy = this.offsets[i * 3 + 1];
      const oz = this.offsets[i * 3 + 2];
      arr[i * 3] = cx + ox + Math.sin(nowSec * sp + i) * 1.8;
      arr[i * 3 + 1] = cy + oy + Math.cos(nowSec * sp * 1.3 + i * 0.7) * 0.85;
      arr[i * 3 + 2] = cz + oz + Math.cos(nowSec * sp * 0.9 + i * 1.2) * 1.8;
    }
    attr.needsUpdate = true;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
