import * as THREE from 'three';

export interface AutoRickshawBuildResult {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  frontSteerPivots: THREE.Object3D[];
  headlightMats: THREE.MeshStandardMaterial[];
  brakeMats: THREE.MeshStandardMaterial[];
  halfLength: number;
  halfWidth: number;
  dispose: () => void;
}

interface LoftStation {
  z: number;
  halfW: number;
  bottomY: number;
  waistY: number;
  topY: number;
  shoulderIn?: number;
  crown?: number;
  bellyRound?: number;
}

/**
 * Generates a smooth closed lofted shell BufferGeometry with outward normals.
 * Used for the tapered narrow-nose green body tub and the curved yellow canvas roof.
 */
function createSmoothLoft(stations: LoftStation[], ringSegs = 20): THREE.BufferGeometry {
  const n = stations.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    const st = stations[i];
    const hw = Math.max(0.02, st.halfW);
    const shoulderIn = st.shoulderIn ?? 0.14;
    const crown = st.crown ?? 0.03;
    const belly = st.bellyRound ?? 0.12;
    const v = i / Math.max(1, n - 1);

    for (let j = 0; j <= ringSegs; j++) {
      const u = j / ringSegs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let x = 0;
      let y = 0;
      if (cosT >= 0) {
        const topW = hw * (1 - shoulderIn * Math.pow(cosT, 1.4));
        x = Math.sign(sinT) * Math.pow(Math.abs(sinT), 0.72) * topW;
        y = st.waistY + (st.topY - st.waistY) * Math.pow(cosT, 0.76) + crown * Math.pow(cosT, 2.0);
      } else {
        const d = Math.abs(cosT);
        const lowW = hw * (1 - belly * Math.pow(d, 1.3));
        const tuck = 0.52 + 0.48 * Math.sin((1 - d) * Math.PI * 0.5);
        x = Math.sign(sinT) * Math.pow(Math.abs(sinT), 0.65) * lowW * tuck;
        y = st.bottomY + (st.waistY - st.bottomY) * (1 - Math.pow(d, 0.85));
      }

      positions.push(x, y, st.z);
      uvs.push(u, v);
    }
  }

  const stride = ringSegs + 1;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  // Cap rear end (-Z)
  const rIdx = positions.length / 3;
  const rs = stations[0];
  positions.push(0, (rs.bottomY + rs.topY) * 0.5, rs.z);
  uvs.push(0.5, 0);
  for (let j = 0; j < ringSegs; j++) {
    indices.push(rIdx, j, j + 1);
  }

  // Cap front end (+Z)
  const fIdx = positions.length / 3;
  const fs = stations[n - 1];
  const fBase = (n - 1) * stride;
  positions.push(0, (fs.bottomY + fs.topY) * 0.5, fs.z);
  uvs.push(0.5, 1);
  for (let j = 0; j < ringSegs; j++) {
    indices.push(fIdx, fBase + j + 1, fBase + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an open-bottom curved canvas roof dome shell that smoothly arches over
 * the cabin and sweeps down to meet the rear green engine back panel.
 */
function createCurvedRoofShell(
  stations: { z: number; yEdge: number; halfW: number; domeH: number }[],
  thickness: number,
  acrossSegs = 16,
): THREE.BufferGeometry {
  const n = stations.length;
  const cols = acrossSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Build outer surface (0..n*cols-1) then inner surface (offset n*cols)
  for (let shell = 0; shell < 2; shell++) {
    const sign = shell === 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const st = stations[i];
      const v = i / Math.max(1, n - 1);
      for (let j = 0; j <= acrossSegs; j++) {
        const u = j / acrossSegs;
        const t = (u - 0.5) * 2; // -1..+1
        const angle = t * (Math.PI * 0.5);
        const xBase = Math.sin(angle) * st.halfW;
        const yBase = st.yEdge + Math.cos(angle) * st.domeH;
        const nx = Math.sin(angle) * 0.35;
        const ny = Math.cos(angle);
        const inv = 1 / Math.hypot(nx, ny);
        const offset = sign === 1 ? 0 : -thickness;
        positions.push(xBase + nx * inv * offset, yBase + ny * inv * offset, st.z);
        uvs.push(u, v);
      }
    }
  }

  const innerBase = n * cols;

  // Outer surface (facing up/outward)
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < acrossSegs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, d, b, b, d, c);
    }
  }
  // Inner surface (reversed winding so inside of roof is solid from driver/camera view)
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < acrossSegs; j++) {
      const a = innerBase + i * cols + j;
      const b = innerBase + (i + 1) * cols + j;
      const c = innerBase + (i + 1) * cols + (j + 1);
      const d = innerBase + i * cols + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }
  // Stitch front & rear lips
  for (let j = 0; j < acrossSegs; j++) {
    // Rear (i = 0)
    const o0 = j;
    const o1 = j + 1;
    const i0 = innerBase + j;
    const i1 = innerBase + j + 1;
    indices.push(o0, i0, o1, o1, i0, i1);
    // Front (i = n - 1)
    const fo0 = (n - 1) * cols + j;
    const fo1 = fo0 + 1;
    const fi0 = innerBase + fo0;
    const fi1 = fi0 + 1;
    indices.push(fo0, fo1, fi0, fo1, fi1, fi0);
  }
  // Stitch left & right canvas skirts
  for (let i = 0; i < n - 1; i++) {
    // Left (j = 0)
    const l0 = i * cols;
    const l1 = (i + 1) * cols;
    const li0 = innerBase + l0;
    const li1 = innerBase + l1;
    indices.push(l0, l1, li0, l1, li1, li0);
    // Right (j = acrossSegs)
    const r0 = i * cols + acrossSegs;
    const r1 = (i + 1) * cols + acrossSegs;
    const ri0 = innerBase + r0;
    const ri1 = innerBase + r1;
    indices.push(r0, ri0, r1, r1, ri0, ri1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth rounded pneumatic scooter-sized tire via LatheGeometry */
function createAutoTireGeometry(outerR: number, width: number): THREE.BufferGeometry {
  const innerR = outerR * 0.56;
  const hw = width * 0.5;
  const pts = [
    new THREE.Vector2(innerR, -hw * 0.85),
    new THREE.Vector2(innerR + (outerR - innerR) * 0.35, -hw),
    new THREE.Vector2(outerR * 0.94, -hw * 0.92),
    new THREE.Vector2(outerR, -hw * 0.62),
    new THREE.Vector2(outerR, hw * 0.62),
    new THREE.Vector2(outerR * 0.94, hw * 0.92),
    new THREE.Vector2(innerR + (outerR - innerR) * 0.35, hw),
    new THREE.Vector2(innerR, hw * 0.85),
    new THREE.Vector2(innerR, -hw * 0.85),
  ];
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Rounded rectangle helper path for smooth bevelled shapes */
function makeRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const rr = Math.min(r, hw * 0.9, hh * 0.9);
  const s = new THREE.Shape();
  s.moveTo(-hw + rr, -hh);
  s.lineTo(hw - rr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  s.lineTo(hw, hh - rr);
  s.quadraticCurveTo(hw, hh, hw - rr, hh);
  s.lineTo(-hw + rr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rr);
  s.lineTo(-hw, -hh + rr);
  s.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
  return s;
}

function makeRoundedRectPath(w: number, h: number, r: number): THREE.Path {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const rr = Math.min(r, hw * 0.9, hh * 0.9);
  const p = new THREE.Path();
  p.moveTo(-hw + rr, -hh);
  p.lineTo(hw - rr, -hh);
  p.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  p.lineTo(hw, hh - rr);
  p.quadraticCurveTo(hw, hh, hw - rr, hh);
  p.lineTo(-hw + rr, hh);
  p.quadraticCurveTo(-hw, hh, -hw, hh - rr);
  p.lineTo(-hw, -hh + rr);
  p.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
  return p;
}

let sharedIndianPlateTex: THREE.CanvasTexture | null = null;
function getIndianAutoPlateTexture(maxAniso = 4): THREE.CanvasTexture {
  if (!sharedIndianPlateTex) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;

    // Commercial yellow HSRP background
    ctx.fillStyle = '#F5C419';
    ctx.fillRect(0, 0, 512, 128);

    // Blue left IND band
    ctx.fillStyle = '#1D4ED8';
    ctx.fillRect(10, 10, 58, 108);
    // Tiny chakra ring + IND text
    ctx.strokeStyle = '#93C5FD';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(39, 44, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('IND', 39, 86);

    // Crisp outer embossed black border
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 8;
    ctx.strokeRect(5, 5, 502, 118);

    // Bold registration number
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 64px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('DL 1R 4829', 284, 67);

    // Mounting rivets
    ctx.fillStyle = '#6B7280';
    ctx.beginPath();
    ctx.arc(88, 28, 6, 0, Math.PI * 2);
    ctx.arc(482, 28, 6, 0, Math.PI * 2);
    ctx.fill();

    sharedIndianPlateTex = new THREE.CanvasTexture(c);
    sharedIndianPlateTex.colorSpace = THREE.SRGBColorSpace;
    sharedIndianPlateTex.anisotropy = Math.max(1, maxAniso);
  }
  return sharedIndianPlateTex;
}

/**
 * Builds an authentic Indian green-and-yellow 3-wheel Bajaj-style auto rickshaw:
 * - Exactly 3 wheels (1 centered front wheel under a narrow rounded nose, 2 rear wheels)
 * - Tall bevelled black-framed front windshield with wiper
 * - Single round chrome-bezel headlight centered on the nose
 * - Swept handlebar steering, instrument pod & front steering fork
 * - Driver seated middle-front gripping the handlebars
 * - Contoured rear passenger bench with open step-in sides & grab rails
 * - Curved yellow canvas roof that sweeps smoothly down to meet the green back panel
 * - Side mirrors, twin rear tail/brake lights, and Indian yellow HSRP number plates
 */
export function buildAuthenticAutoRickshaw(opts?: {
  primaryColor?: string;
  accentColor?: string;
  maxAniso?: number;
}): AutoRickshawBuildResult {
  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Object3D[] = [];
  const disposables: { dispose: () => void }[] = [];

  const trackDispose = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Materials calibrated to match non-washed-out vehicle PBR rules (roughness 0.35, metalness 0.3, clearcoat 0.5, clearcoatRoughness 0.2)
  const greenPaint = trackDispose(
    new THREE.MeshPhysicalMaterial({
      color: opts?.primaryColor || '#15803D',
      roughness: 0.35,
      metalness: 0.3,
      clearcoat: 0.5,
      clearcoatRoughness: 0.2,
      envMapIntensity: 0.55,
    }),
  );
  const yellowStripeMat = trackDispose(
    new THREE.MeshPhysicalMaterial({
      color: opts?.accentColor || '#F2BD18',
      roughness: 0.35,
      metalness: 0.3,
      clearcoat: 0.5,
      clearcoatRoughness: 0.2,
      envMapIntensity: 0.55,
    }),
  );
  const yellowCanvasMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: '#F2BD18',
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: 0.32,
    }),
  );
  const blackFrameMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: 0x16191f,
      roughness: 0.48,
      metalness: 0.35,
      envMapIntensity: 0.45,
    }),
  );
  const rubberMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: 0x17191d,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );
  const vinylSeatMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: 0x221e1b,
      roughness: 0.68,
      metalness: 0.06,
    }),
  );
  const chromeMat = trackDispose(
    new THREE.MeshPhysicalMaterial({
      color: 0xd9e0e8,
      roughness: 0.16,
      metalness: 0.92,
      envMapIntensity: 0.85,
    }),
  );
  const rimMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.28,
      metalness: 0.78,
      envMapIntensity: 0.65,
    }),
  );
  const glassMat = trackDispose(
    new THREE.MeshPhysicalMaterial({
      color: 0x102030,
      roughness: 0.06,
      metalness: 0.1,
      clearcoat: 0.65,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      envMapIntensity: 0.85,
    }),
  );
  const mirrorGlassMat = trackDispose(
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.06,
      metalness: 0.92,
      envMapIntensity: 0.95,
    }),
  );
  const headMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xffe49c,
      emissiveIntensity: 2.6,
      toneMapped: false,
    }),
  );
  const brakeMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 1.85,
      toneMapped: false,
    }),
  );
  const indicatorMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      toneMapped: false,
    }),
  );
  const plateMat = trackDispose(
    new THREE.MeshStandardMaterial({
      map: getIndianAutoPlateTexture(opts?.maxAniso ?? 4),
      roughness: 0.4,
      metalness: 0.12,
    }),
  );
  const driverShirtMat = trackDispose(new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.84, metalness: 0.0 }));
  const driverPantsMat = trackDispose(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.86, metalness: 0.0 }));
  const driverSkinMat = trackDispose(new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.78, metalness: 0.0 }));
  const driverHairMat = trackDispose(new THREE.MeshStandardMaterial({ color: 0x16161a, roughness: 0.9, metalness: 0.0 }));

  const addMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    cast = true,
    receive = true,
    parent: THREE.Object3D = group,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    parent.add(m);
    return m;
  };

  // =========================================================================
  // 1. GREEN LOWER BODY TUB: narrow rounded nose tapering to wide rear engine bay
  // =========================================================================
  const noseGeo = trackDispose(
    createSmoothLoft(
      [
        { z: 0.56, halfW: 0.56, bottomY: 0.31, waistY: 0.74, topY: 1.07, shoulderIn: 0.12, crown: 0.02, bellyRound: 0.18 },
        { z: 0.76, halfW: 0.52, bottomY: 0.36, waistY: 0.76, topY: 1.07, shoulderIn: 0.14, crown: 0.025, bellyRound: 0.2 },
        { z: 0.98, halfW: 0.44, bottomY: 0.43, waistY: 0.76, topY: 1.04, shoulderIn: 0.2, crown: 0.03, bellyRound: 0.24 },
        { z: 1.18, halfW: 0.33, bottomY: 0.48, waistY: 0.75, topY: 0.96, shoulderIn: 0.28, crown: 0.03, bellyRound: 0.26 },
        { z: 1.32, halfW: 0.19, bottomY: 0.56, waistY: 0.74, topY: 0.87, shoulderIn: 0.35, crown: 0.02, bellyRound: 0.28 },
      ],
      20,
    ),
  );
  addMesh(noseGeo, greenPaint);

  // Rear passenger tub & sculpted engine bay back panel (rounded corners, meets curved yellow canvas roof at y=1.06)
  const rearTubGeo = trackDispose(
    createSmoothLoft(
      [
        { z: -1.26, halfW: 0.56, bottomY: 0.34, waistY: 0.74, topY: 1.06, shoulderIn: 0.1, crown: 0.02, bellyRound: 0.16 },
        { z: -1.06, halfW: 0.64, bottomY: 0.31, waistY: 0.74, topY: 1.07, shoulderIn: 0.08, crown: 0.02, bellyRound: 0.15 },
        { z: -0.64, halfW: 0.64, bottomY: 0.31, waistY: 0.72, topY: 1.04, shoulderIn: 0.08, crown: 0.02, bellyRound: 0.14 },
        { z: -0.44, halfW: 0.62, bottomY: 0.31, waistY: 0.68, topY: 0.9, shoulderIn: 0.1, crown: 0.01, bellyRound: 0.14 },
        { z: -0.30, halfW: 0.60, bottomY: 0.30, waistY: 0.48, topY: 0.54, shoulderIn: 0.1, crown: 0.0, bellyRound: 0.12 },
      ],
      20,
    ),
  );
  addMesh(rearTubGeo, greenPaint);

  // Flat step-in floorboard pan bridging front cowl to rear passenger bay (keeps sides completely open!)
  const floorShape = makeRoundedRectShape(1.18, 1.56, 0.12);
  const floorGeo = trackDispose(
    new THREE.ExtrudeGeometry(floorShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 2,
    }),
  );
  floorGeo.rotateX(Math.PI / 2);
  const floorMesh = addMesh(floorGeo, greenPaint);
  floorMesh.position.set(0, 0.33, 0.02);

  // Dark anti-slip rubber cabin floor mat
  const matGeo = trackDispose(new THREE.BoxGeometry(1.06, 0.02, 1.38));
  const floorMat = addMesh(matGeo, rubberMat, false, true);
  floorMat.position.set(0, 0.355, 0.02);

  // Rounded side rocker sills along the open sides so entry feels sculpted
  const sillGeo = trackDispose(new THREE.CapsuleGeometry(0.045, 0.86, 4, 10));
  sillGeo.rotateX(Math.PI / 2);
  for (const sx of [-0.58, 0.58]) {
    const sill = addMesh(sillGeo, greenPaint);
    sill.position.set(sx, 0.35, 0.12);
  }

  // Sculpted rear wheel arch lips framing the two rear wheels
  const archGeo = trackDispose(new THREE.TorusGeometry(0.28, 0.042, 8, 16, Math.PI));
  archGeo.rotateY(Math.PI / 2);
  for (const sx of [-0.62, 0.62]) {
    const arch = addMesh(archGeo, greenPaint);
    arch.position.set(sx, 0.25, -0.80);
  }

  // =========================================================================
  // 2. CONTOURED YELLOW STRIPE hugging the green nose, side tubs, and back panel
  // =========================================================================
  const noseStripeGeo = trackDispose(
    createSmoothLoft(
      [
        { z: 0.55, halfW: 0.57, bottomY: 0.68, waistY: 0.77, topY: 0.86, shoulderIn: 0.08, crown: 0.0, bellyRound: 0.08 },
        { z: 0.76, halfW: 0.532, bottomY: 0.68, waistY: 0.77, topY: 0.86, shoulderIn: 0.1, crown: 0.0, bellyRound: 0.1 },
        { z: 0.98, halfW: 0.452, bottomY: 0.68, waistY: 0.77, topY: 0.85, shoulderIn: 0.14, crown: 0.0, bellyRound: 0.14 },
        { z: 1.18, halfW: 0.342, bottomY: 0.68, waistY: 0.76, topY: 0.84, shoulderIn: 0.18, crown: 0.0, bellyRound: 0.18 },
        { z: 1.328, halfW: 0.20, bottomY: 0.69, waistY: 0.76, topY: 0.82, shoulderIn: 0.22, crown: 0.0, bellyRound: 0.22 },
      ],
      18,
    ),
  );
  addMesh(noseStripeGeo, yellowStripeMat);

  const rearStripeGeo = trackDispose(
    createSmoothLoft(
      [
        { z: -1.272, halfW: 0.57, bottomY: 0.68, waistY: 0.77, topY: 0.86, shoulderIn: 0.08, crown: 0.0, bellyRound: 0.08 },
        { z: -1.06, halfW: 0.652, bottomY: 0.68, waistY: 0.77, topY: 0.86, shoulderIn: 0.06, crown: 0.0, bellyRound: 0.06 },
        { z: -0.64, halfW: 0.652, bottomY: 0.68, waistY: 0.77, topY: 0.85, shoulderIn: 0.06, crown: 0.0, bellyRound: 0.06 },
        { z: -0.43, halfW: 0.632, bottomY: 0.68, waistY: 0.76, topY: 0.83, shoulderIn: 0.06, crown: 0.0, bellyRound: 0.06 },
      ],
      18,
    ),
  );
  addMesh(rearStripeGeo, yellowStripeMat);

  // Rear engine vent louvers on green back panel
  const ventGeo = trackDispose(new THREE.BoxGeometry(0.46, 0.024, 0.03));
  for (let i = 0; i < 4; i++) {
    const v = addMesh(ventGeo, blackFrameMat, false, true);
    v.position.set(0, 0.42 + i * 0.048, -1.265);
  }

  // Tubular front & rear bumper guards
  const fBumperCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.46, 0.42, 1.06),
    new THREE.Vector3(-0.32, 0.42, 1.32),
    new THREE.Vector3(0, 0.42, 1.38),
    new THREE.Vector3(0.32, 0.42, 1.32),
    new THREE.Vector3(0.46, 0.42, 1.06),
  ]);
  addMesh(trackDispose(new THREE.TubeGeometry(fBumperCurve, 18, 0.022, 8, false)), blackFrameMat);

  const rBumperCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.56, 0.36, -1.16),
    new THREE.Vector3(-0.46, 0.36, -1.32),
    new THREE.Vector3(0.46, 0.36, -1.32),
    new THREE.Vector3(0.56, 0.36, -1.16),
  ]);
  addMesh(trackDispose(new THREE.TubeGeometry(rBumperCurve, 16, 0.024, 8, false)), blackFrameMat);

  // =========================================================================
  // 3. TALL FRONT WINDSHIELD WITH BEVELLED BLACK FRAME, WIPER & MIRRORS
  // =========================================================================
  const wsGroup = new THREE.Group();
  wsGroup.position.set(0, 1.05, 0.62);
  wsGroup.rotation.x = -0.14;
  group.add(wsGroup);

  const frameOuter = makeRoundedRectShape(1.16, 0.64, 0.09);
  frameOuter.holes.push(makeRoundedRectPath(1.02, 0.50, 0.055));
  const frameGeo = trackDispose(
    new THREE.ExtrudeGeometry(frameOuter, {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 3,
      curveSegments: 8,
    }),
  );
  frameGeo.center();
  const wsFrame = addMesh(frameGeo, blackFrameMat, true, true, wsGroup);
  wsFrame.position.set(0, 0.31, 0);

  const glassPaneShape = makeRoundedRectShape(1.03, 0.51, 0.055);
  const glassPaneGeo = trackDispose(new THREE.ShapeGeometry(glassPaneShape, 8));
  const wsGlass = new THREE.Mesh(glassPaneGeo, glassMat);
  wsGlass.position.set(0, 0.31, 0.008);
  wsGroup.add(wsGlass);

  // Central wiper motor hub, arm, and blade
  const wiperPivotGeo = trackDispose(new THREE.CylinderGeometry(0.024, 0.028, 0.04, 10));
  wiperPivotGeo.rotateX(Math.PI / 2);
  const wiperPivot = addMesh(wiperPivotGeo, blackFrameMat, false, false, wsGroup);
  wiperPivot.position.set(0, 0.06, 0.032);

  const wiperArm = new THREE.Group();
  wiperArm.position.set(0, 0.06, 0.036);
  wiperArm.rotation.z = 0.42;
  const wArmGeo = trackDispose(new THREE.BoxGeometry(0.018, 0.28, 0.012));
  const wArmMesh = addMesh(wArmGeo, blackFrameMat, false, false, wiperArm);
  wArmMesh.position.set(0, 0.14, 0);
  const wBladeGeo = trackDispose(new THREE.BoxGeometry(0.022, 0.34, 0.014));
  const wBladeMesh = addMesh(wBladeGeo, rubberMat, false, false, wiperArm);
  wBladeMesh.position.set(0.012, 0.24, 0.006);
  wBladeMesh.rotation.z = -0.18;
  wsGroup.add(wiperArm);

  // Side mirrors mounted on curved tubular stalks from the windshield frame
  const mirrorHousingShape = makeRoundedRectShape(0.14, 0.09, 0.035);
  const mirrorHousingGeo = trackDispose(
    new THREE.ExtrudeGeometry(mirrorHousingShape, {
      depth: 0.024,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    }),
  );
  mirrorHousingGeo.center();
  const mirrorFaceGeo = trackDispose(new THREE.ShapeGeometry(makeRoundedRectShape(0.115, 0.068, 0.024), 6));

  for (const s of [-1, 1]) {
    const stalkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.57, 0.20, 0.0),
      new THREE.Vector3(s * 0.69, 0.24, -0.02),
      new THREE.Vector3(s * 0.72, 0.30, -0.03),
    ]);
    addMesh(trackDispose(new THREE.TubeGeometry(stalkCurve, 10, 0.011, 6, false)), blackFrameMat, true, false, wsGroup);

    const mGroup = new THREE.Group();
    mGroup.position.set(s * 0.73, 0.31, -0.03);
    mGroup.rotation.y = s * -0.22;
    addMesh(mirrorHousingGeo, blackFrameMat, true, false, mGroup);
    const face = new THREE.Mesh(mirrorFaceGeo, mirrorGlassMat);
    face.position.z = -0.02;
    face.rotation.y = Math.PI;
    mGroup.add(face);
    wsGroup.add(mGroup);
  }

  // =========================================================================
  // 4. CURVED YELLOW CANVAS ROOF THAT SWEEPS DOWN TO MEET THE BACK PANEL
  // =========================================================================
  const roofGeo = trackDispose(
    createCurvedRoofShell(
      [
        { z: -1.25, yEdge: 1.04, halfW: 0.56, domeH: 0.08 }, // meets green back panel seamlessly!
        { z: -1.21, yEdge: 1.24, halfW: 0.59, domeH: 0.10 },
        { z: -1.10, yEdge: 1.44, halfW: 0.61, domeH: 0.11 },
        { z: -0.90, yEdge: 1.58, halfW: 0.62, domeH: 0.11 },
        { z: -0.58, yEdge: 1.63, halfW: 0.62, domeH: 0.10 },
        { z: -0.10, yEdge: 1.64, halfW: 0.61, domeH: 0.095 },
        { z: 0.34, yEdge: 1.62, halfW: 0.59, domeH: 0.085 },
        { z: 0.57, yEdge: 1.59, halfW: 0.56, domeH: 0.065 }, // meets top of windshield frame
      ],
      0.035,
      16,
    ),
  );
  addMesh(roofGeo, yellowCanvasMat);

  // Draped yellow canvas rear back-wall connecting roof curve down to rear green panel + clear rear window
  const rearCanvasShape = makeRoundedRectShape(1.12, 0.56, 0.09);
  rearCanvasShape.holes.push(makeRoundedRectPath(0.62, 0.24, 0.04));
  const rearCanvasGeo = trackDispose(
    new THREE.ExtrudeGeometry(rearCanvasShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.014,
      bevelSegments: 2,
    }),
  );
  rearCanvasGeo.center();
  const rearCanvas = addMesh(rearCanvasGeo, yellowCanvasMat);
  rearCanvas.position.set(0, 1.32, -1.20);
  rearCanvas.rotation.x = 0.14;

  const rearWinGeo = trackDispose(new THREE.ShapeGeometry(makeRoundedRectShape(0.63, 0.25, 0.04), 6));
  const rearWin = new THREE.Mesh(rearWinGeo, glassMat);
  rearWin.position.set(0, 1.32, -1.215);
  rearWin.rotation.x = 0.14;
  rearWin.rotation.y = Math.PI;
  group.add(rearWin);

  // Curved canvas side-panel gussets near the very back edge (leaving passenger sides wide open!)
  for (const s of [-1, 1]) {
    const postCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.60, 1.01, -1.04),
      new THREE.Vector3(s * 0.60, 1.34, -1.08),
      new THREE.Vector3(s * 0.59, 1.59, -0.92),
    ]);
    addMesh(trackDispose(new THREE.TubeGeometry(postCurve, 12, 0.018, 6, false)), blackFrameMat);

    // Subtle horizontal roof rail rib along open side
    const railCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.59, 1.58, -0.90),
      new THREE.Vector3(s * 0.60, 1.62, -0.25),
      new THREE.Vector3(s * 0.56, 1.61, 0.54),
    ]);
    addMesh(trackDispose(new THREE.TubeGeometry(railCurve, 12, 0.016, 6, false)), blackFrameMat);

    // Thin black rear corner trim meeting the roof edge
    const sideBack = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.59, 1.02, -0.60),
      new THREE.Vector3(s * 0.59, 1.24, -0.78),
      new THREE.Vector3(s * 0.60, 1.56, -0.88),
    ]);
    addMesh(trackDispose(new THREE.TubeGeometry(sideBack, 10, 0.012, 6, false)), blackFrameMat);
  }

  // Subtle internal canvas roof bows for realistic texture read
  for (const bz of [-0.62, -0.10, 0.36]) {
    const bowCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.56, 1.61, bz),
      new THREE.Vector3(0, 1.71, bz),
      new THREE.Vector3(0.56, 1.61, bz),
    ]);
    addMesh(trackDispose(new THREE.TubeGeometry(bowCurve, 12, 0.013, 6, false)), blackFrameMat, false, false);
  }

  // =========================================================================
  // 5. SINGLE HEADLIGHT ON THE NOSE, INDICATORS, TAIL LIGHTS & INDIAN PLATES
  // =========================================================================
  const hlHouseGeo = trackDispose(new THREE.CylinderGeometry(0.115, 0.10, 0.10, 18));
  hlHouseGeo.rotateX(Math.PI / 2);
  const hlHouse = addMesh(hlHouseGeo, blackFrameMat);
  hlHouse.position.set(0, 0.78, 1.28);

  const hlBezelGeo = trackDispose(new THREE.TorusGeometry(0.105, 0.018, 10, 20));
  const hlBezel = addMesh(hlBezelGeo, chromeMat);
  hlBezel.position.set(0, 0.78, 1.335);

  const hlLensGeo = trackDispose(new THREE.CircleGeometry(0.095, 18));
  const hlLens = new THREE.Mesh(hlLensGeo, headMat);
  hlLens.position.set(0, 0.78, 1.338);
  group.add(hlLens);

  // Small bevelled amber front turn signals flanking the lower nose
  const sigShape = makeRoundedRectShape(0.095, 0.055, 0.02);
  const sigGeo = trackDispose(
    new THREE.ExtrudeGeometry(sigShape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 }),
  );
  sigGeo.center();
  for (const s of [-1, 1]) {
    const sig = addMesh(sigGeo, indicatorMat, false, false);
    sig.position.set(s * 0.36, 0.79, 1.14);
    sig.rotation.y = s * 0.38;
  }

  // Twin rounded-bevelled rear tail/brake lights + amber corner blinkers
  const tlHouseGeo = trackDispose(
    new THREE.ExtrudeGeometry(makeRoundedRectShape(0.20, 0.095, 0.024), {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    }),
  );
  tlHouseGeo.center();
  const tlLensGeo = trackDispose(new THREE.BoxGeometry(0.115, 0.064, 0.02));
  const tlAmbGeo = trackDispose(new THREE.BoxGeometry(0.052, 0.064, 0.02));
  for (const s of [-1, 1]) {
    const th = addMesh(tlHouseGeo, blackFrameMat, false, false);
    th.position.set(s * 0.44, 0.68, -1.275);
    const tl = new THREE.Mesh(tlLensGeo, brakeMat);
    tl.position.set(s * 0.415, 0.68, -1.30);
    const ta = new THREE.Mesh(tlAmbGeo, indicatorMat);
    ta.position.set(s * 0.502, 0.68, -1.30);
    group.add(tl, ta);
  }

  // Front & rear Indian-style yellow HSRP commercial number plates
  const plateGeo = trackDispose(new THREE.PlaneGeometry(0.46, 0.125));
  const plateBackGeo = trackDispose(new THREE.BoxGeometry(0.48, 0.145, 0.016));

  const plateFBack = addMesh(plateBackGeo, blackFrameMat, false, false);
  plateFBack.position.set(0, 0.57, 1.325);
  plateFBack.rotation.x = 0.22;
  const plateF = new THREE.Mesh(plateGeo, plateMat);
  plateF.position.set(0, 0.572, 1.336);
  plateF.rotation.x = 0.22;
  group.add(plateF);

  const plateRBack = addMesh(plateBackGeo, blackFrameMat, false, false);
  plateRBack.position.set(0, 0.56, -1.278);
  const plateR = new THREE.Mesh(plateGeo, plateMat);
  plateR.position.set(0, 0.56, -1.289);
  plateR.rotation.y = Math.PI;
  group.add(plateR);

  // =========================================================================
  // 6. HANDLEBAR STEERING, METER POD, DRIVER (MIDDLE FRONT) & PASSENGER BENCH
  // =========================================================================
  // Dashboard meter pod inside windshield
  const dashGeo = trackDispose(new THREE.CylinderGeometry(0.065, 0.08, 0.09, 12));
  dashGeo.rotateX(Math.PI * 0.35);
  const dashPod = addMesh(dashGeo, blackFrameMat, false, false);
  dashPod.position.set(0, 1.03, 0.63);

  // Steering column + swept handlebar with rubber grips & brake levers
  const stemGeo = trackDispose(new THREE.CylinderGeometry(0.024, 0.028, 0.42, 8));
  const stem = addMesh(stemGeo, blackFrameMat, false, false);
  stem.position.set(0, 0.80, 0.62);
  stem.rotation.x = -0.26;

  const hbarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.29, 0.99, 0.47),
    new THREE.Vector3(-0.14, 1.00, 0.56),
    new THREE.Vector3(0, 0.99, 0.58),
    new THREE.Vector3(0.14, 1.00, 0.56),
    new THREE.Vector3(0.29, 0.99, 0.47),
  ]);
  addMesh(trackDispose(new THREE.TubeGeometry(hbarCurve, 16, 0.016, 8, false)), chromeMat, false, false);

  const gripGeo = trackDispose(new THREE.CylinderGeometry(0.022, 0.022, 0.11, 10));
  gripGeo.rotateZ(Math.PI / 2);
  for (const s of [-1, 1]) {
    const grip = addMesh(gripGeo, rubberMat, false, false);
    grip.position.set(s * 0.27, 0.99, 0.48);
    grip.rotation.y = s * -0.45;
  }

  // Contoured driver seat (middle front)
  const seatPedestal = addMesh(trackDispose(new THREE.BoxGeometry(0.18, 0.26, 0.22)), blackFrameMat);
  seatPedestal.position.set(0, 0.47, 0.10);
  const dSeatGeo = trackDispose(
    new THREE.ExtrudeGeometry(makeRoundedRectShape(0.40, 0.34, 0.09), {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.022,
      bevelSegments: 2,
    }),
  );
  dSeatGeo.rotateX(Math.PI / 2);
  const dSeat = addMesh(dSeatGeo, vinylSeatMat);
  dSeat.position.set(0, 0.66, 0.12);
  const dBackGeo = trackDispose(
    new THREE.ExtrudeGeometry(makeRoundedRectShape(0.36, 0.24, 0.07), {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 2,
    }),
  );
  dBackGeo.center();
  const dBack = addMesh(dBackGeo, vinylSeatMat);
  dBack.position.set(0, 0.78, -0.05);
  dBack.rotation.x = -0.18;

  // Seated driver in the middle front, arms gripping the handlebar ends
  const driverGroup = new THREE.Group();
  const torso = addMesh(trackDispose(new THREE.CapsuleGeometry(0.15, 0.28, 6, 12)), driverShirtMat, true, true, driverGroup);
  torso.position.set(0, 0.98, 0.10);
  torso.rotation.x = 0.16;

  const neck = addMesh(trackDispose(new THREE.CylinderGeometry(0.052, 0.06, 0.1, 8)), driverSkinMat, false, false, driverGroup);
  neck.position.set(0, 1.21, 0.14);

  const head = addMesh(trackDispose(new THREE.SphereGeometry(0.118, 14, 12)), driverSkinMat, true, true, driverGroup);
  head.position.set(0, 1.34, 0.15);

  const hair = addMesh(
    trackDispose(new THREE.SphereGeometry(0.122, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)),
    driverHairMat,
    false,
    false,
    driverGroup,
  );
  hair.position.set(0, 1.355, 0.135);
  hair.rotation.x = -0.25;

  // Bent legs reaching toward the floorboard
  const thighGeo = trackDispose(new THREE.CapsuleGeometry(0.062, 0.24, 4, 8));
  thighGeo.rotateX(Math.PI / 2);
  const calfGeo = trackDispose(new THREE.CapsuleGeometry(0.05, 0.24, 4, 8));
  for (const s of [-1, 1]) {
    const thigh = addMesh(thighGeo, driverPantsMat, false, false, driverGroup);
    thigh.position.set(s * 0.11, 0.68, 0.25);
    thigh.rotation.y = s * -0.14;
    const calf = addMesh(calfGeo, driverPantsMat, false, false, driverGroup);
    calf.position.set(s * 0.14, 0.50, 0.39);
    calf.rotation.x = -0.22;

    // Arm sweeping smoothly from shoulder to handlebar grip
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.17, 1.11, 0.12),
      new THREE.Vector3(s * 0.24, 1.03, 0.31),
      new THREE.Vector3(s * 0.26, 0.99, 0.47),
    ]);
    addMesh(trackDispose(new THREE.TubeGeometry(armCurve, 10, 0.038, 8, false)), driverShirtMat, true, false, driverGroup);
    const hand = addMesh(trackDispose(new THREE.SphereGeometry(0.04, 8, 8)), driverSkinMat, false, false, driverGroup);
    hand.position.set(s * 0.265, 0.99, 0.475);
  }
  group.add(driverGroup);

  // Rear passenger bench (bevelled vinyl cushion + angled backrest + side chrome armrests)
  const pSeatGeo = trackDispose(
    new THREE.ExtrudeGeometry(makeRoundedRectShape(1.10, 0.44, 0.08), {
      depth: 0.12,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2,
    }),
  );
  pSeatGeo.rotateX(Math.PI / 2);
  const pSeat = addMesh(pSeatGeo, vinylSeatMat);
  pSeat.position.set(0, 0.72, -0.78);

  const pBackGeo = trackDispose(
    new THREE.ExtrudeGeometry(makeRoundedRectShape(1.10, 0.42, 0.08), {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.022,
      bevelSegments: 2,
    }),
  );
  pBackGeo.center();
  const pBack = addMesh(pBackGeo, vinylSeatMat);
  pBack.position.set(0, 0.98, -1.03);
  pBack.rotation.x = -0.16;

  // Chrome side grab rails / armrests framing the open passenger sides
  for (const s of [-1, 1]) {
    const grabCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.56, 0.74, -0.58),
      new THREE.Vector3(s * 0.56, 0.89, -0.58),
      new THREE.Vector3(s * 0.56, 0.89, -0.96),
    ]);
    addMesh(trackDispose(new THREE.TubeGeometry(grabCurve, 10, 0.014, 6, false)), chromeMat, false, false);
  }

  // =========================================================================
  // 7. EXACTLY 3 WHEELS: 1 centered front wheel + steering fork, 2 rear wheels
  // =========================================================================
  const fTireGeo = trackDispose(createAutoTireGeometry(0.24, 0.135));
  const rTireGeo = trackDispose(createAutoTireGeometry(0.24, 0.155));
  const rimGeo = trackDispose(new THREE.CylinderGeometry(0.14, 0.14, 0.11, 16));
  rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = trackDispose(new THREE.CylinderGeometry(0.052, 0.058, 0.145, 10));
  hubGeo.rotateZ(Math.PI / 2);
  const drumGeo = trackDispose(new THREE.CylinderGeometry(0.11, 0.11, 0.09, 12));
  drumGeo.rotateZ(Math.PI / 2);

  // Front steering pivot (rotates Y for steering; inner wheel group rotates X for rolling!)
  const frontSteerPivot = new THREE.Group();
  frontSteerPivot.position.set(0, 0.24, 0.94);
  group.add(frontSteerPivot);
  frontSteerPivots.push(frontSteerPivot);

  // Rounded front wheel mudguard fender moving with steering fork
  const fenderGeo = trackDispose(new THREE.TorusGeometry(0.28, 0.085, 8, 16, Math.PI * 0.86));
  fenderGeo.rotateY(Math.PI / 2);
  fenderGeo.scale(0.85, 1.0, 1.0);
  const frontFender = addMesh(fenderGeo, greenPaint, true, true, frontSteerPivot);
  frontFender.rotation.z = Math.PI * 0.07;

  // Front steering fork legs
  const forkLegGeo = trackDispose(new THREE.CylinderGeometry(0.022, 0.020, 0.44, 8));
  for (const s of [-1, 1]) {
    const leg = addMesh(forkLegGeo, chromeMat, true, false, frontSteerPivot);
    leg.position.set(s * 0.095, 0.20, -0.02);
    leg.rotation.x = -0.18;
  }

  // Single centered front spinning wheel
  const frontSpin = new THREE.Group();
  addMesh(fTireGeo, rubberMat, true, true, frontSpin);
  addMesh(rimGeo, rimMat, false, false, frontSpin);
  addMesh(hubGeo, chromeMat, false, false, frontSpin);
  frontSteerPivot.add(frontSpin);
  wheels.push(frontSpin);

  // Rear left & right wheels (two at the rear)
  for (const s of [-1, 1]) {
    const rSpin = new THREE.Group();
    rSpin.position.set(s * 0.56, 0.24, -0.80);
    addMesh(rTireGeo, rubberMat, true, true, rSpin);
    addMesh(rimGeo, rimMat, false, false, rSpin);
    addMesh(hubGeo, chromeMat, false, false, rSpin);
    const drum = addMesh(drumGeo, blackFrameMat, false, false, rSpin);
    drum.position.x = -s * 0.04;
    group.add(rSpin);
    wheels.push(rSpin);
  }

  return {
    group,
    wheels,
    frontSteerPivots,
    headlightMats: [headMat],
    brakeMats: [brakeMat],
    halfLength: 1.35,
    halfWidth: 0.70,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
