import * as THREE from 'three';

export interface ScooterBuildResult {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  headlightMats: THREE.MeshStandardMaterial[];
  brakeMats: THREE.MeshStandardMaterial[];
  halfLength: number;
  halfWidth: number;
  dispose: () => void;
}

const WHEEL_R = 0.24;
const FRONT_WHEEL_Z = 0.64;
const REAR_WHEEL_Z = -0.58;

/** Helper to orient a CapsuleGeometry/CylinderGeometry segment cleanly between two 3D points. */
function makeLimbSegment(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
  disposables: { dispose: () => void }[],
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.02, dir.length());
  const geo = new THREE.CapsuleGeometry(radius, Math.max(0.01, len - radius * 1.4), 6, 12);
  disposables.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  return mesh;
}

/** Creates a smooth rounded pneumatic scooter tire using LatheGeometry (ground-contact radius exact). */
function createScooterTireGeometry(outerR: number, width: number): THREE.LatheGeometry {
  const hw = width * 0.5;
  const innerR = outerR * 0.58;
  const midR = (outerR + innerR) * 0.5;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(innerR, -hw * 0.72),
    new THREE.Vector2(innerR + 0.015, -hw * 0.86),
    new THREE.Vector2(midR, -hw * 0.98),
    new THREE.Vector2(outerR - 0.026, -hw * 0.88),
    new THREE.Vector2(outerR - 0.008, -hw * 0.5),
    new THREE.Vector2(outerR, -hw * 0.16),
    new THREE.Vector2(outerR, hw * 0.16),
    new THREE.Vector2(outerR - 0.008, hw * 0.5),
    new THREE.Vector2(outerR - 0.026, hw * 0.88),
    new THREE.Vector2(midR, hw * 0.98),
    new THREE.Vector2(innerR + 0.015, hw * 0.86),
    new THREE.Vector2(innerR, hw * 0.72),
    new THREE.Vector2(innerR, -hw * 0.72),
  ];
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateZ(Math.PI / 2); // align rolling axis with world X so rotation.x spins forward
  return geo;
}

/** Builds a crisp white Indian HSRP scooter license plate canvas texture. */
function createScooterPlateTexture(plateText: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 248, 88);
    // Blue IND band
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(8, 8, 28, 80);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('IND', 22, 66);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(plateText, 144, 52);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds an authentic, sleek modern Indian scooter (Activa / Jupiter / Ather silhouette)
 * with sculpted bevelled fairings, alloy wheels + disc brake, telescopic fork, curved fender,
 * LED projector headlamp + DRL, rearview mirrors, stepped dual seat, aluminum grab rail,
 * exhaust silencer, CVT case, HSRP number plate, and an organic seated rider with visor helmet.
 * Forward = +Z, Ground = y = 0.
 */
export function buildAuthenticIndianScooter(opts?: {
  primaryColor?: string;
  accentColor?: string;
  maxAniso?: number;
}): ScooterBuildResult {
  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const headlightMats: THREE.MeshStandardMaterial[] = [];
  const brakeMats: THREE.MeshStandardMaterial[] = [];
  const disposables: { dispose: () => void }[] = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- Materials calibrated for realistic clearcoat paint without washed-out highlights ---
  const bodyPaint = track(
    new THREE.MeshPhysicalMaterial({
      color: opts?.primaryColor || '#38BDF8',
      roughness: 0.28,
      metalness: 0.32,
      clearcoat: 0.65,
      clearcoatRoughness: 0.14,
      envMapIntensity: 0.6,
    }),
  );
  const darkPlastic = track(
    new THREE.MeshStandardMaterial({
      color: 0x1a1f27,
      roughness: 0.72,
      metalness: 0.08,
    }),
  );
  const rubberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x15181d,
      roughness: 0.9,
      metalness: 0.04,
    }),
  );
  const seatVinyl = track(
    new THREE.MeshStandardMaterial({
      color: 0x201c1a,
      roughness: 0.66,
      metalness: 0.06,
    }),
  );
  const chromeMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xdbe3ec,
      roughness: 0.16,
      metalness: 0.94,
      envMapIntensity: 0.85,
    }),
  );
  const alloyMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.3,
      metalness: 0.82,
    }),
  );
  const brushedAluMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.34,
      metalness: 0.72,
    }),
  );
  const caliperRed = track(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.38,
      metalness: 0.3,
    }),
  );
  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xfef3c7,
      emissiveIntensity: 1.9,
      roughness: 0.12,
      metalness: 0.1,
    }),
  );
  headlightMats.push(headlightMat);

  const drlMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0xbae6fd,
      emissiveIntensity: 1.6,
      roughness: 0.15,
    }),
  );
  headlightMats.push(drlMat);

  const brakeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xb91c1c,
      emissiveIntensity: 1.15,
      roughness: 0.25,
    }),
  );
  brakeMats.push(brakeMat);

  const blinkerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.55,
      roughness: 0.25,
    }),
  );
  const screenMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.65,
      roughness: 0.18,
    }),
  );

  // Rider materials
  const jacketMat = track(
    new THREE.MeshStandardMaterial({
      color: opts?.accentColor || '#F97316',
      roughness: 0.82,
      metalness: 0.02,
    }),
  );
  const jeansMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e3a5f,
      roughness: 0.9,
      metalness: 0.02,
    }),
  );
  const skinMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x8d5524,
      roughness: 0.72,
      metalness: 0.0,
    }),
  );
  const helmetMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x1e293b,
      roughness: 0.22,
      metalness: 0.28,
      clearcoat: 0.75,
      clearcoatRoughness: 0.12,
    }),
  );
  const helmetAccent = track(
    new THREE.MeshStandardMaterial({
      color: opts?.accentColor || '#F97316',
      roughness: 0.3,
      metalness: 0.15,
    }),
  );
  const visorMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x090d16,
      roughness: 0.06,
      metalness: 0.25,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.88,
    }),
  );
  const shoeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x262626,
      roughness: 0.8,
      metalness: 0.05,
    }),
  );

  // --- Shared Wheel Builder (rounded tire + 5-spoke alloy rim + optional disc brake) ---
  const tireGeo = track(createScooterTireGeometry(WHEEL_R, 0.115));
  const rimRingGeo = track(new THREE.TorusGeometry(WHEEL_R * 0.56, 0.018, 10, 22));
  rimRingGeo.rotateY(Math.PI / 2);
  const spokeGeo = track(new THREE.BoxGeometry(0.024, WHEEL_R * 0.56, 0.028));
  const hubGeo = track(new THREE.CylinderGeometry(0.044, 0.044, 0.085, 14));
  hubGeo.rotateZ(Math.PI / 2);
  const discGeo = track(new THREE.CylinderGeometry(0.118, 0.118, 0.01, 20));
  discGeo.rotateZ(Math.PI / 2);

  const buildWheel = (zPos: number, hasDisc: boolean): THREE.Group => {
    const wGroup = new THREE.Group();
    wGroup.position.set(0, WHEEL_R, zPos);

    const tire = new THREE.Mesh(tireGeo, rubberMat);
    tire.castShadow = true;
    wGroup.add(tire);

    const rim = new THREE.Mesh(rimRingGeo, alloyMat);
    wGroup.add(rim);

    const hub = new THREE.Mesh(hubGeo, brushedAluMat);
    wGroup.add(hub);

    for (let s = 0; s < 5; s++) {
      const ang = (s / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, alloyMat);
      spoke.position.set(0, Math.cos(ang) * WHEEL_R * 0.28, Math.sin(ang) * WHEEL_R * 0.28);
      spoke.rotation.x = ang;
      wGroup.add(spoke);
    }

    if (hasDisc) {
      const disc = new THREE.Mesh(discGeo, chromeMat);
      disc.position.x = -0.056;
      wGroup.add(disc);
    }

    wheels.push(wGroup);
    group.add(wGroup);
    return wGroup;
  };

  buildWheel(FRONT_WHEEL_Z, true);
  buildWheel(REAR_WHEEL_Z, false);

  // Static red front brake caliper hugging disc
  const caliperGeo = track(new THREE.BoxGeometry(0.042, 0.072, 0.056));
  const caliper = new THREE.Mesh(caliperGeo, caliperRed);
  caliper.position.set(-0.068, WHEEL_R + 0.055, FRONT_WHEEL_Z - 0.082);
  group.add(caliper);

  // --- Front Telescopic Forks ---
  const forkTopL = new THREE.Vector3(-0.082, 0.72, 0.545);
  const forkBotL = new THREE.Vector3(-0.082, WHEEL_R, FRONT_WHEEL_Z);
  const forkTopR = new THREE.Vector3(0.082, 0.72, 0.545);
  const forkBotR = new THREE.Vector3(0.082, WHEEL_R, FRONT_WHEEL_Z);
  group.add(makeLimbSegment(forkTopL, forkBotL, 0.02, chromeMat, disposables));
  group.add(makeLimbSegment(forkTopR, forkBotR, 0.02, chromeMat, disposables));
  // Lower black fork sliders
  group.add(makeLimbSegment(new THREE.Vector3(-0.082, 0.43, 0.602), forkBotL, 0.027, darkPlastic, disposables));
  group.add(makeLimbSegment(new THREE.Vector3(0.082, 0.43, 0.602), forkBotR, 0.027, darkPlastic, disposables));

  // --- Curved Front Fender / Mudguard (ExtrudeGeometry arc hugging front tire) ---
  const fenderShape = new THREE.Shape();
  const rOut = WHEEL_R + 0.052;
  const rIn = WHEEL_R + 0.026;
  const aStart = Math.PI * 0.22;
  const aEnd = Math.PI * 0.86;
  fenderShape.absarc(FRONT_WHEEL_Z, WHEEL_R, rOut, aStart, aEnd, false);
  fenderShape.absarc(FRONT_WHEEL_Z, WHEEL_R, rIn, aEnd, aStart, true);
  fenderShape.closePath();
  const fenderGeo = track(
    new THREE.ExtrudeGeometry(fenderShape, {
      depth: 0.145,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2,
      curveSegments: 16,
    }),
  );
  fenderGeo.translate(0, 0, -0.0725);
  fenderGeo.rotateY(-Math.PI / 2);
  const fender = new THREE.Mesh(fenderGeo, bodyPaint);
  fender.castShadow = true;
  group.add(fender);

  // --- Sculpted Front Apron / Leg Shield ---
  const apronShape = new THREE.Shape();
  apronShape.moveTo(0.32, 0.28); // meets floorboard
  apronShape.lineTo(0.54, 0.36);
  apronShape.quadraticCurveTo(0.75, 0.48, 0.78, 0.70); // rounded nose
  apronShape.quadraticCurveTo(0.77, 0.88, 0.62, 0.99); // top neck sweep
  apronShape.lineTo(0.49, 0.98);
  apronShape.quadraticCurveTo(0.48, 0.66, 0.32, 0.32); // inner curve facing rider
  apronShape.closePath();
  const apronGeo = track(
    new THREE.ExtrudeGeometry(apronShape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.025,
      bevelSegments: 3,
      curveSegments: 16,
    }),
  );
  apronGeo.translate(0, 0, -0.17);
  apronGeo.rotateY(-Math.PI / 2);
  const apron = new THREE.Mesh(apronGeo, bodyPaint);
  apron.castShadow = true;
  group.add(apron);

  // Matte dark inner knee shield panel behind apron
  const innerShieldShape = new THREE.Shape();
  innerShieldShape.moveTo(0.30, 0.30);
  innerShieldShape.lineTo(0.44, 0.36);
  innerShieldShape.quadraticCurveTo(0.51, 0.65, 0.50, 0.96);
  innerShieldShape.lineTo(0.45, 0.94);
  innerShieldShape.quadraticCurveTo(0.43, 0.62, 0.30, 0.33);
  innerShieldShape.closePath();
  const innerShieldGeo = track(
    new THREE.ExtrudeGeometry(innerShieldShape, {
      depth: 0.30,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.012,
      bevelSegments: 2,
    }),
  );
  innerShieldGeo.translate(0, 0, -0.15);
  innerShieldGeo.rotateY(-Math.PI / 2);
  group.add(new THREE.Mesh(innerShieldGeo, darkPlastic));

  // Front LED DRL strip & twin amber turn indicators flush on apron nose
  const drlGeo = track(new THREE.BoxGeometry(0.18, 0.032, 0.03));
  const drl = new THREE.Mesh(drlGeo, drlMat);
  drl.position.set(0, 0.77, 0.79);
  drl.rotation.x = -0.14;
  group.add(drl);

  const indGeo = track(new THREE.BoxGeometry(0.068, 0.038, 0.04));
  for (const s of [-1, 1]) {
    const ind = new THREE.Mesh(indGeo, blinkerMat);
    ind.position.set(s * 0.145, 0.765, 0.765);
    ind.rotation.y = s * 0.28;
    group.add(ind);
  }

  // Subtle chrome V-garnish accent on front apron
  const garnishGeo = track(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 8));
  for (const s of [-1, 1]) {
    const gMesh = new THREE.Mesh(garnishGeo, chromeMat);
    gMesh.position.set(s * 0.055, 0.66, 0.785);
    gMesh.rotation.z = s * -0.45;
    gMesh.rotation.x = 0.24;
    group.add(gMesh);
  }

  // --- Flat Textured Floorboard & Lower Belly Frame ---
  const floorGeo = track(new THREE.BoxGeometry(0.41, 0.08, 0.56));
  const floor = new THREE.Mesh(floorGeo, darkPlastic);
  floor.position.set(0, 0.26, 0.10);
  floor.castShadow = true;
  group.add(floor);

  const sideSkirtGeo = track(new THREE.BoxGeometry(0.43, 0.045, 0.50));
  const sideSkirt = new THREE.Mesh(sideSkirtGeo, bodyPaint);
  sideSkirt.position.set(0, 0.22, 0.08);
  group.add(sideSkirt);

  // --- Sculpted Sweeping Rear Body Tub & Side Cowls ---
  const rearShape = new THREE.Shape();
  rearShape.moveTo(-0.08, 0.24);
  rearShape.lineTo(0.02, 0.24);
  rearShape.quadraticCurveTo(0.02, 0.50, -0.05, 0.68); // underseat step-through
  rearShape.lineTo(-0.62, 0.74);
  rearShape.quadraticCurveTo(-0.78, 0.76, -0.84, 0.69); // crisp sporty tail tip
  rearShape.quadraticCurveTo(-0.82, 0.58, -0.70, 0.52); // lower tail sweep
  rearShape.quadraticCurveTo(-0.34, 0.44, -0.08, 0.24); // wheel arch opening
  rearShape.closePath();

  const rearGeo = track(
    new THREE.ExtrudeGeometry(rearShape, {
      depth: 0.36,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.028,
      bevelSegments: 3,
      curveSegments: 16,
    }),
  );
  rearGeo.translate(0, 0, -0.18);
  rearGeo.rotateY(-Math.PI / 2);
  const rearBody = new THREE.Mesh(rearGeo, bodyPaint);
  rearBody.castShadow = true;
  group.add(rearBody);

  // Side chrome trim swooshes along both flanks
  const trimCurveL = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.238, 0.49, -0.12),
    new THREE.Vector3(-0.245, 0.57, -0.38),
    new THREE.Vector3(-0.225, 0.66, -0.70),
  ]);
  const trimCurveR = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.238, 0.49, -0.12),
    new THREE.Vector3(0.245, 0.57, -0.38),
    new THREE.Vector3(0.225, 0.66, -0.70),
  ]);
  for (const c of [trimCurveL, trimCurveR]) {
    const tGeo = track(new THREE.TubeGeometry(c, 14, 0.011, 6, false));
    group.add(new THREE.Mesh(tGeo, chromeMat));
  }

  // --- Contoured Stepped Dual Seat ---
  const seatShape = new THREE.Shape();
  seatShape.moveTo(0.03, 0.68);
  seatShape.quadraticCurveTo(0.06, 0.74, -0.04, 0.76); // rider nose
  seatShape.lineTo(-0.30, 0.75); // rider pocket
  seatShape.quadraticCurveTo(-0.38, 0.79, -0.45, 0.80); // gentle step-up for pillion
  seatShape.lineTo(-0.67, 0.80);
  seatShape.quadraticCurveTo(-0.75, 0.79, -0.75, 0.73); // rear bolster
  seatShape.lineTo(-0.02, 0.67);
  seatShape.closePath();
  const seatGeo = track(
    new THREE.ExtrudeGeometry(seatShape, {
      depth: 0.28,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.018,
      bevelSegments: 3,
      curveSegments: 14,
    }),
  );
  seatGeo.translate(0, 0, -0.14);
  seatGeo.rotateY(-Math.PI / 2);
  const seat = new THREE.Mesh(seatGeo, seatVinyl);
  seat.castShadow = true;
  group.add(seat);

  // Curved brushed-aluminum pillion grab rail wrapping behind seat
  const grabCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.17, 0.755, -0.58),
    new THREE.Vector3(-0.185, 0.805, -0.74),
    new THREE.Vector3(-0.10, 0.835, -0.865),
    new THREE.Vector3(0.0, 0.84, -0.885),
    new THREE.Vector3(0.10, 0.835, -0.865),
    new THREE.Vector3(0.185, 0.805, -0.74),
    new THREE.Vector3(0.17, 0.755, -0.58),
  ]);
  const grabGeo = track(new THREE.TubeGeometry(grabCurve, 22, 0.016, 8, false));
  const grabRail = new THREE.Mesh(grabGeo, brushedAluMat);
  grabRail.castShadow = true;
  group.add(grabRail);

  // --- Rear Tail/Brake Lamp Cluster, Rear Mudguard & HSRP Plate ---
  const tailBarGeo = track(new THREE.BoxGeometry(0.24, 0.068, 0.048));
  const tailBar = new THREE.Mesh(tailBarGeo, brakeMat);
  tailBar.position.set(0, 0.695, -0.845);
  group.add(tailBar);

  const rearBlinkGeo = track(new THREE.BoxGeometry(0.056, 0.042, 0.036));
  for (const s of [-1, 1]) {
    const rb = new THREE.Mesh(rearBlinkGeo, blinkerMat);
    rb.position.set(s * 0.145, 0.695, -0.825);
    group.add(rb);
  }

  const mudFlapGeo = track(new THREE.BoxGeometry(0.18, 0.30, 0.035));
  const mudFlap = new THREE.Mesh(mudFlapGeo, darkPlastic);
  mudFlap.position.set(0, 0.45, -0.82);
  mudFlap.rotation.x = 0.34;
  group.add(mudFlap);

  const plateTex = track(createScooterPlateTexture('MH 02 EK 4812'));
  const plateMat = track(new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.45, metalness: 0.1 }));
  const plateGeo = track(new THREE.PlaneGeometry(0.20, 0.075));
  const plate = new THREE.Mesh(plateGeo, plateMat);
  plate.position.set(0, 0.51, -0.862);
  plate.rotation.y = Math.PI;
  plate.rotation.x = -0.28;
  group.add(plate);

  // --- Mechanical Details: CVT Case (left), Rear Shock, Exhaust Silencer (right) ---
  const cvtGeo = track(new THREE.CapsuleGeometry(0.075, 0.24, 6, 12));
  cvtGeo.rotateX(Math.PI / 2);
  const cvt = new THREE.Mesh(cvtGeo, brushedAluMat);
  cvt.position.set(-0.145, 0.29, -0.44);
  group.add(cvt);

  // Coil shock absorber on left side
  group.add(
    makeLimbSegment(
      new THREE.Vector3(-0.125, 0.50, -0.52),
      new THREE.Vector3(-0.125, 0.26, -0.56),
      0.022,
      caliperRed,
      disposables,
    ),
  );

  // Upswept black exhaust silencer with chrome heat shield on right side
  const exhCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.09, 0.22, -0.22),
    new THREE.Vector3(0.14, 0.24, -0.38),
    new THREE.Vector3(0.165, 0.31, -0.52),
  ]);
  const exhPipeGeo = track(new THREE.TubeGeometry(exhCurve, 12, 0.018, 8, false));
  group.add(new THREE.Mesh(exhPipeGeo, darkPlastic));

  const mufflerGeo = track(new THREE.CylinderGeometry(0.052, 0.044, 0.36, 14));
  mufflerGeo.rotateX(Math.PI / 2 - 0.22);
  const muffler = new THREE.Mesh(mufflerGeo, darkPlastic);
  muffler.position.set(0.165, 0.355, -0.66);
  muffler.castShadow = true;
  group.add(muffler);

  const shieldGeo = track(new THREE.BoxGeometry(0.018, 0.075, 0.26));
  const shield = new THREE.Mesh(shieldGeo, chromeMat);
  shield.position.set(0.215, 0.358, -0.65);
  shield.rotation.x = -0.22;
  group.add(shield);

  // Tucked center stand
  for (const s of [-1, 1]) {
    group.add(
      makeLimbSegment(
        new THREE.Vector3(s * 0.11, 0.22, -0.20),
        new THREE.Vector3(s * 0.14, 0.20, -0.38),
        0.012,
        darkPlastic,
        disposables,
      ),
    );
  }

  // --- Handlebar Cowl, Projector Headlamp, Digital Speedo, Grips & Mirrors ---
  const neckGeo = track(new THREE.CylinderGeometry(0.068, 0.088, 0.15, 14));
  const neck = new THREE.Mesh(neckGeo, darkPlastic);
  neck.position.set(0, 1.01, 0.525);
  neck.rotation.x = -0.22;
  group.add(neck);

  // Rounded handlebar fairing pod
  const cowlGeo = track(new THREE.SphereGeometry(0.14, 18, 14));
  cowlGeo.scale(1.22, 0.72, 0.78);
  const cowl = new THREE.Mesh(cowlGeo, bodyPaint);
  cowl.position.set(0, 1.095, 0.53);
  cowl.castShadow = true;
  group.add(cowl);

  // Bright projector LED headlamp centered on cowl
  const lampBezelGeo = track(new THREE.CylinderGeometry(0.072, 0.076, 0.03, 18));
  lampBezelGeo.rotateX(Math.PI / 2);
  const lampBezel = new THREE.Mesh(lampBezelGeo, chromeMat);
  lampBezel.position.set(0, 1.095, 0.625);
  group.add(lampBezel);

  const lampLensGeo = track(new THREE.SphereGeometry(0.064, 16, 12));
  lampLensGeo.scale(1, 0.88, 0.38);
  const lampLens = new THREE.Mesh(lampLensGeo, headlightMat);
  lampLens.position.set(0, 1.095, 0.635);
  group.add(lampLens);

  // Digital speedometer screen facing rider
  const screenGeo = track(new THREE.BoxGeometry(0.11, 0.056, 0.015));
  const screen = new THREE.Mesh(screenGeo, screenMat);
  screen.position.set(0, 1.125, 0.452);
  screen.rotation.x = -0.58;
  group.add(screen);

  // Swept handlebars, rubber grips & metallic brake levers
  for (const s of [-1, 1]) {
    const barStart = new THREE.Vector3(s * 0.13, 1.095, 0.52);
    const barEnd = new THREE.Vector3(s * 0.345, 1.11, 0.455);
    group.add(makeLimbSegment(barStart, barEnd, 0.016, chromeMat, disposables));

    const gripStart = new THREE.Vector3(s * 0.23, 1.102, 0.49);
    group.add(makeLimbSegment(gripStart, barEnd, 0.023, rubberMat, disposables));

    const leverGeo = track(new THREE.BoxGeometry(0.095, 0.012, 0.016));
    const lever = new THREE.Mesh(leverGeo, brushedAluMat);
    lever.position.set(s * 0.26, 1.095, 0.53);
    lever.rotation.y = s * -0.25;
    group.add(lever);

    // Chrome mirror stalk + rounded black teardrop rearview mirror
    const stalkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.185, 1.135, 0.51),
      new THREE.Vector3(s * 0.255, 1.245, 0.51),
      new THREE.Vector3(s * 0.335, 1.305, 0.50),
    ]);
    const stalkGeo = track(new THREE.TubeGeometry(stalkCurve, 10, 0.008, 6, false));
    group.add(new THREE.Mesh(stalkGeo, chromeMat));

    const mirrorGeo = track(new THREE.SphereGeometry(0.056, 12, 10));
    mirrorGeo.scale(1.18, 0.72, 0.34);
    const mirror = new THREE.Mesh(mirrorGeo, darkPlastic);
    mirror.position.set(s * 0.345, 1.315, 0.495);
    mirror.rotation.y = s * -0.35;
    group.add(mirror);
  }

  // --- Organic Seated Rider with Contoured Helmet & Curved Tinted Visor ---
  const hipL = new THREE.Vector3(-0.105, 0.82, -0.10);
  const hipR = new THREE.Vector3(0.105, 0.82, -0.10);
  const kneeL = new THREE.Vector3(-0.135, 0.68, 0.24);
  const kneeR = new THREE.Vector3(0.135, 0.68, 0.24);
  const ankleL = new THREE.Vector3(-0.145, 0.35, 0.18);
  const ankleR = new THREE.Vector3(0.145, 0.35, 0.18);

  // Legs (jeans)
  group.add(makeLimbSegment(hipL, kneeL, 0.072, jeansMat, disposables));
  group.add(makeLimbSegment(hipR, kneeR, 0.072, jeansMat, disposables));
  group.add(makeLimbSegment(kneeL, ankleL, 0.058, jeansMat, disposables));
  group.add(makeLimbSegment(kneeR, ankleR, 0.058, jeansMat, disposables));

  // Sneakers planted flat on the floorboard
  const shoeGeo = track(new THREE.CapsuleGeometry(0.044, 0.11, 5, 10));
  shoeGeo.rotateX(Math.PI / 2);
  for (const s of [-1, 1]) {
    const shoe = new THREE.Mesh(shoeGeo, shoeMat);
    shoe.position.set(s * 0.145, 0.33, 0.24);
    shoe.castShadow = true;
    group.add(shoe);
  }

  // Pelvis + sculpted jacket torso leaning naturally toward handlebars
  const pelvisGeo = track(new THREE.SphereGeometry(0.14, 14, 12));
  pelvisGeo.scale(1.12, 0.68, 0.92);
  const pelvis = new THREE.Mesh(pelvisGeo, jeansMat);
  pelvis.position.set(0, 0.82, -0.11);
  pelvis.castShadow = true;
  group.add(pelvis);

  const torsoGeo = track(new THREE.CapsuleGeometry(0.135, 0.26, 8, 14));
  torsoGeo.scale(1.14, 1.0, 0.78);
  const torso = new THREE.Mesh(torsoGeo, jacketMat);
  torso.position.set(0, 1.09, -0.04);
  torso.rotation.x = 0.16;
  torso.castShadow = true;
  group.add(torso);

  // Arms reaching naturally to handlebar grips with dark gloved hands
  const shoulderL = new THREE.Vector3(-0.175, 1.24, -0.01);
  const shoulderR = new THREE.Vector3(0.175, 1.24, -0.01);
  const elbowL = new THREE.Vector3(-0.26, 1.11, 0.21);
  const elbowR = new THREE.Vector3(0.26, 1.11, 0.21);
  const handL = new THREE.Vector3(-0.275, 1.105, 0.47);
  const handR = new THREE.Vector3(0.275, 1.105, 0.47);

  group.add(makeLimbSegment(shoulderL, elbowL, 0.05, jacketMat, disposables));
  group.add(makeLimbSegment(shoulderR, elbowR, 0.05, jacketMat, disposables));
  group.add(makeLimbSegment(elbowL, handL, 0.042, jacketMat, disposables));
  group.add(makeLimbSegment(elbowR, handR, 0.042, jacketMat, disposables));

  const gloveGeo = track(new THREE.SphereGeometry(0.042, 10, 8));
  for (const pos of [handL, handR]) {
    const glove = new THREE.Mesh(gloveGeo, darkPlastic);
    glove.position.copy(pos);
    group.add(glove);
  }

  // Neck
  const neckRiderGeo = track(new THREE.CylinderGeometry(0.048, 0.056, 0.09, 10));
  const neckRider = new THREE.Mesh(neckRiderGeo, skinMat);
  neckRider.position.set(0, 1.34, 0.0);
  group.add(neckRider);

  // Sleek contoured full-face glossy helmet + racing stripe + curved tinted visor
  const helmGeo = track(new THREE.SphereGeometry(0.132, 20, 16));
  helmGeo.scale(0.95, 1.03, 1.12);
  const helm = new THREE.Mesh(helmGeo, helmetMat);
  helm.position.set(0, 1.465, 0.015);
  helm.castShadow = true;
  group.add(helm);

  const stripeGeo = track(new THREE.TorusGeometry(0.132, 0.018, 8, 20, Math.PI * 0.85));
  stripeGeo.rotateY(Math.PI / 2); // arc now lies in YZ plane (x = 0) running front-to-back over top
  stripeGeo.rotateX(Math.PI * 0.08);
  stripeGeo.scale(1.0, 1.03, 1.12);
  const stripe = new THREE.Mesh(stripeGeo, helmetAccent);
  stripe.position.set(0, 1.468, 0.015);
  group.add(stripe);

  const visorGeo = track(
    new THREE.SphereGeometry(0.135, 18, 12, -Math.PI * 0.34, Math.PI * 0.68, Math.PI * 0.28, Math.PI * 0.32),
  );
  visorGeo.rotateY(Math.PI / 2); // center visor on +Z forward face before non-uniform scale
  visorGeo.scale(0.95, 1.02, 1.12);
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.position.set(0, 1.465, 0.025);
  group.add(visor);

  return {
    group,
    wheels,
    headlightMats,
    brakeMats,
    halfLength: 0.94,
    halfWidth: 0.42,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
