import * as THREE from 'three';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  aniso: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  wrapClamp = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrapClamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = wrapClamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

/** Generate a tangent-space normal map from a grayscale height canvas (0..255). */
function heightToNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.4): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const nCanvas = document.createElement('canvas');
  nCanvas.width = w;
  nCanvas.height = h;
  const nCtx = nCanvas.getContext('2d')!;
  const dst = nCtx.createImageData(w, h);
  const d = dst.data;

  const sample = (x: number, y: number): number => {
    const xx = ((x % w) + w) % w;
    const yy = ((y % h) + h) % h;
    return src[(yy * w + xx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hD = sample(x, y - 1);
      const hU = sample(x, y + 1);
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);
      const idx = (y * w + x) * 4;
      d[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  nCtx.putImageData(dst, 0, 0);
  return nCanvas;
}

export interface PbrMaterialMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
  metalnessMap?: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * High-resolution 512x512 procedural glass curtain-wall facade with interior office depth,
 * venetian blinds, ceiling lights, anodized aluminum mullions, sky-tinted reflective glass,
 * recessed frame normal map, and realistic night lighting map.
 */
export function createGlassCurtainPbr(maxAniso: number, seedNum = 101): PbrMaterialMaps {
  const size = 512;
  const rand = seeded(seedNum);

  const colC = document.createElement('canvas');
  colC.width = size;
  colC.height = size;
  const c = colC.getContext('2d')!;

  const rghC = document.createElement('canvas');
  rghC.width = size;
  rghC.height = size;
  const r = rghC.getContext('2d')!;

  const metC = document.createElement('canvas');
  metC.width = size;
  metC.height = size;
  const m = metC.getContext('2d')!;

  const hgtC = document.createElement('canvas');
  hgtC.width = size;
  hgtC.height = size;
  const h = hgtC.getContext('2d')!;

  const emiC = document.createElement('canvas');
  emiC.width = size;
  emiC.height = size;
  const e = emiC.getContext('2d')!;

  // Dark brushed anodized aluminum frame base
  c.fillStyle = '#1b2430';
  c.fillRect(0, 0, size, size);
  r.fillStyle = '#767676';
  r.fillRect(0, 0, size, size);
  m.fillStyle = '#c8c8c8';
  m.fillRect(0, 0, size, size);
  h.fillStyle = '#e8e8e8'; // raised mullions
  h.fillRect(0, 0, size, size);
  e.fillStyle = '#000000';
  e.fillRect(0, 0, size, size);

  const cols = 8;
  const rows = 8;
  const cw = size / cols;
  const ch = size / rows;

  for (let row = 0; row < rows; row++) {
    // Structural slab spandrel band across each floor
    const spH = 11;
    const spGrad = c.createLinearGradient(0, row * ch, 0, row * ch + spH);
    spGrad.addColorStop(0, '#2a3747');
    spGrad.addColorStop(1, '#121923');
    c.fillStyle = spGrad;
    c.fillRect(0, row * ch, size, spH);
    r.fillStyle = '#8e8e8e';
    r.fillRect(0, row * ch, size, spH);
    m.fillStyle = '#8c8c8c';
    m.fillRect(0, row * ch, size, spH);
    h.fillStyle = '#f8f8f8';
    h.fillRect(0, row * ch, size, spH);

    // Subtle floor occupancy variation
    const floorLitBias = rand() < 0.25 ? 0.65 : rand() < 0.65 ? 0.32 : 0.14;

    for (let col = 0; col < cols; col++) {
      const px = col * cw + 3;
      const py = row * ch + spH + 1.5;
      const pw = cw - 6;
      const ph = ch - spH - 4;

      // Reflective low-E glass pane with realistic vertical sky-to-horizon interior tone
      const paneRand = rand();
      const tint = Math.floor(paneRand * 22);
      const g = c.createLinearGradient(px, py, px, py + ph);
      g.addColorStop(0, `rgb(${64 + tint}, ${106 + tint}, ${142 + tint})`);
      g.addColorStop(0.55, `rgb(${40 + tint}, ${68 + tint}, ${96 + tint})`);
      g.addColorStop(1, `rgb(${26 + Math.floor(tint * 0.5)}, ${40 + Math.floor(tint * 0.5)}, ${58 + Math.floor(tint * 0.5)})`);
      c.fillStyle = g;
      c.fillRect(px, py, pw, ph);

      // Fake interior room depth (ceiling slab, recessed back wall, desk silhouette)
      c.fillStyle = `rgba(12, 18, 28, ${0.22 + rand() * 0.28})`;
      c.fillRect(px + 2, py + ph * 0.62, pw - 4, ph * 0.36);
      c.fillStyle = `rgba(210, 232, 250, ${0.06 + rand() * 0.1})`;
      c.fillRect(px + 3, py + 2, pw - 6, 4);

      // Occasional horizontal window blinds for natural architectural breakup
      if (rand() < 0.38) {
        const blindH = ph * (0.25 + rand() * 0.45);
        c.fillStyle = 'rgba(182, 198, 214, 0.28)';
        for (let by = py + 2; by < py + blindH; by += 4) {
          c.fillRect(px + 1, by, pw - 2, 1.8);
        }
      }

      // Glossy low-roughness glass (~0.08) vs rougher spandrel/mullions
      const rv = 16 + Math.floor(rand() * 14);
      r.fillStyle = `rgb(${rv},${rv},${rv})`;
      r.fillRect(px, py, pw, ph);
      m.fillStyle = '#dadada';
      m.fillRect(px, py, pw, ph);
      h.fillStyle = '#383838'; // recessed glass inside frame
      h.fillRect(px, py, pw, ph);

      // Subtle diagonal architectural reflection shimmer on select panes
      if (rand() < 0.45) {
        c.fillStyle = 'rgba(255, 240, 220, 0.08)';
        c.beginPath();
        c.moveTo(px, py + ph * 0.45);
        c.lineTo(px + pw * 0.55, py);
        c.lineTo(px + pw * 0.85, py);
        c.lineTo(px + pw * 0.25, py + ph * 0.55);
        c.closePath();
        c.fill();
      }

      // Interior night emissive office glow with ceiling strip lights & dark desks
      if (rand() < floorLitBias) {
        const isWarm = rand() < 0.62;
        const eg = e.createLinearGradient(px, py, px, py + ph);
        if (isWarm) {
          eg.addColorStop(0, '#fff0c8');
          eg.addColorStop(0.35, '#ffcf86');
          eg.addColorStop(1, '#5d3f1f');
        } else {
          eg.addColorStop(0, '#e0f2ff');
          eg.addColorStop(0.35, '#9ed0f5');
          eg.addColorStop(1, '#2a4158');
        }
        e.fillStyle = eg;
        e.fillRect(px + 2, py + 2, pw - 4, ph - 4);
        // Bright fluorescent ceiling strip + subtle interior column shadow
        e.fillStyle = '#ffffff';
        e.fillRect(px + 6, py + 4, pw - 12, 3);
        e.fillStyle = 'rgba(10,10,14,0.48)';
        e.fillRect(px + 2, py + ph * 0.66, pw - 4, ph * 0.3);
        if (rand() < 0.45) {
          e.fillStyle = 'rgba(0,0,0,0.42)';
          e.fillRect(px + pw * 0.35, py + 2, 4, ph - 4);
        }
      }
    }
  }

  const normalC = heightToNormalCanvas(hgtC, 2.2);
  const map = finalizeTex(colC, maxAniso, true, 1, 1);
  const normalMap = finalizeTex(normalC, maxAniso, false, 1, 1);
  const roughnessMap = finalizeTex(rghC, maxAniso, false, 1, 1);
  const metalnessMap = finalizeTex(metC, maxAniso, false, 1, 1);
  const emissiveMap = finalizeTex(emiC, maxAniso, true, 1, 1);

  return {
    map,
    normalMap,
    roughnessMap,
    metalnessMap,
    emissiveMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      emissiveMap.dispose();
    },
  };
}

/**
 * Photorealistic modern coastal concrete / travertine / stucco apartment facade (512x512)
 * with micro-grain plaster noise, weathering streaks under sills, recessed dark glazed
 * windows with mullions, balcony depth shadows, and warm night-lit interiors.
 */
export function createModernFacadePbr(
  maxAniso: number,
  baseHex: string,
  trimHex: string,
  seedNum = 202,
  withStorefront = false,
): PbrMaterialMaps {
  const size = 512;
  const rand = seeded(seedNum);

  const colC = document.createElement('canvas');
  colC.width = size;
  colC.height = size;
  const c = colC.getContext('2d')!;

  const rghC = document.createElement('canvas');
  rghC.width = size;
  rghC.height = size;
  const r = rghC.getContext('2d')!;

  const hgtC = document.createElement('canvas');
  hgtC.width = size;
  hgtC.height = size;
  const h = hgtC.getContext('2d')!;

  const emiC = document.createElement('canvas');
  emiC.width = size;
  emiC.height = size;
  const e = emiC.getContext('2d')!;

  c.fillStyle = baseHex;
  c.fillRect(0, 0, size, size);
  r.fillStyle = '#cfcfcf';
  r.fillRect(0, 0, size, size);
  h.fillStyle = '#bdbdbd';
  h.fillRect(0, 0, size, size);
  e.fillStyle = '#000000';
  e.fillRect(0, 0, size, size);

  // Subtle stucco / travertine micro-grain & vertical weathering
  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 1 + rand() * 3.5;
    const ht = 1 + rand() * 2.5;
    const light = rand() > 0.5;
    c.fillStyle = light ? 'rgba(255,250,242,0.08)' : 'rgba(24,20,16,0.075)';
    c.fillRect(x, y, w, ht);
    const rv = 185 + Math.floor(rand() * 55);
    r.fillStyle = `rgb(${rv},${rv},${rv})`;
    r.fillRect(x, y, w, ht);
    const hv = 175 + Math.floor(rand() * 35);
    h.fillStyle = `rgb(${hv},${hv},${hv})`;
    h.fillRect(x, y, w, ht);
  }

  // Subtle bottom dampness/ambient occlusion gradient
  const aoGrad = c.createLinearGradient(0, size * 0.72, 0, size);
  aoGrad.addColorStop(0, 'rgba(0,0,0,0)');
  aoGrad.addColorStop(1, 'rgba(28,24,20,0.22)');
  c.fillStyle = aoGrad;
  c.fillRect(0, size * 0.72, size, size * 0.28);

  const rows = 4;
  const cols = 4;
  const cw = size / cols;
  const ch = size / rows;

  for (let row = 0; row < rows; row++) {
    const isGroundShop = withStorefront && row === rows - 1;
    // Horizontal floor slab shadow & trim ledge
    const ledgeY = row * ch;
    c.fillStyle = trimHex;
    c.fillRect(0, ledgeY, size, 12);
    c.fillStyle = 'rgba(0,0,0,0.22)';
    c.fillRect(0, ledgeY + 12, size, 7);
    h.fillStyle = '#f2f2f2';
    h.fillRect(0, ledgeY, size, 12);
    r.fillStyle = '#b4b4b4';
    r.fillRect(0, ledgeY, size, 12);

    if (isGroundShop) {
      // Realistic recessed glazed ground-floor retail arcade bays
      for (let b = 0; b < 2; b++) {
        const bx = b * 256 + 18;
        const by = ledgeY + 26;
        const bw = 220;
        const bh = ch - 30;
        c.fillStyle = '#222832';
        c.fillRect(bx - 6, by - 6, bw + 12, bh + 8);
        const sg = c.createLinearGradient(bx, by, bx, by + bh);
        sg.addColorStop(0, '#3a4a5e');
        sg.addColorStop(0.5, '#1d242e');
        sg.addColorStop(1, '#3b2e22');
        c.fillStyle = sg;
        c.fillRect(bx, by, bw, bh);
        // Subtle warm retail shelves & glass mullions
        c.fillStyle = 'rgba(255,214,150,0.18)';
        c.fillRect(bx + 10, by + 18, bw - 20, bh - 28);
        c.fillStyle = '#181c22';
        c.fillRect(bx + bw * 0.5 - 3, by, 6, bh);
        r.fillStyle = '#242424';
        r.fillRect(bx, by, bw, bh);
        h.fillStyle = '#202020';
        h.fillRect(bx, by, bw, bh);
        // Warm illuminated shop interior at night
        const eg = e.createLinearGradient(bx, by, bx, by + bh);
        eg.addColorStop(0, '#ffe8b8');
        eg.addColorStop(0.65, '#f2b866');
        eg.addColorStop(1, '#63411e');
        e.fillStyle = eg;
        e.fillRect(bx + 8, by + 10, bw - 16, bh - 16);
      }
      continue;
    }

    // Subtle rain-runoff streaks below each upper floor window
    for (let col = 0; col < cols; col++) {
      const wx = col * cw + 20;
      const wy = ledgeY + 26;
      const ww = cw - 40;
      const wh = ch - 46;

      // Subtle weathering stain below sill
      const st = c.createLinearGradient(wx, wy + wh, wx, wy + wh + 22);
      st.addColorStop(0, 'rgba(30,26,22,0.14)');
      st.addColorStop(1, 'rgba(30,26,22,0)');
      c.fillStyle = st;
      c.fillRect(wx + 2, wy + wh + 4, ww - 4, 22);

      // Recessed window reveal shadow
      c.fillStyle = 'rgba(18, 22, 28, 0.45)';
      c.fillRect(wx - 4, wy - 4, ww + 8, wh + 10);
      h.fillStyle = '#1e1e1e';
      h.fillRect(wx, wy, ww, wh);

      // Low-roughness reflective architectural glass
      const wg = c.createLinearGradient(wx, wy, wx, wy + wh);
      wg.addColorStop(0, '#4c6b8a');
      wg.addColorStop(0.45, '#25384b');
      wg.addColorStop(1, '#182330');
      c.fillStyle = wg;
      c.fillRect(wx, wy, ww, wh);
      r.fillStyle = '#1c1c1c';
      r.fillRect(wx, wy, ww, wh);

      // Dark aluminum window frame & slim mullions
      c.strokeStyle = '#1f242c';
      c.lineWidth = 4;
      c.strokeRect(wx, wy, ww, wh);
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(wx + ww * 0.5, wy);
      c.lineTo(wx + ww * 0.5, wy + wh);
      c.moveTo(wx, wy + wh * 0.62);
      c.lineTo(wx + ww, wy + wh * 0.62);
      c.stroke();

      // Raised stone sill
      c.fillStyle = trimHex;
      c.fillRect(wx - 6, wy + wh, ww + 12, 6);
      h.fillStyle = '#f8f8f8';
      h.fillRect(wx - 6, wy + wh, ww + 12, 6);

      // Subtle glass balcony railing hint
      if (rand() < 0.6) {
        c.fillStyle = 'rgba(195, 220, 240, 0.24)';
        c.fillRect(wx - 6, wy + wh * 0.65, ww + 12, wh * 0.35);
        c.fillStyle = '#334155';
        c.fillRect(wx - 6, wy + wh * 0.65, ww + 12, 2.5);
      }

      // Warm apartment interior glow at night
      if (rand() < 0.44) {
        const isWarm = rand() < 0.78;
        const eg = e.createLinearGradient(wx, wy, wx, wy + wh);
        if (isWarm) {
          eg.addColorStop(0, '#ffe8b8');
          eg.addColorStop(0.5, '#e8ae5e');
          eg.addColorStop(1, '#4a3014');
        } else {
          eg.addColorStop(0, '#d8eeff');
          eg.addColorStop(0.6, '#7cb4e0');
          eg.addColorStop(1, '#1e3248');
        }
        e.fillStyle = eg;
        e.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
        e.fillStyle = 'rgba(0,0,0,0.45)';
        e.fillRect(wx + ww * 0.5 - 2, wy + 3, 4, wh - 6);
      }
    }
  }

  const normalC = heightToNormalCanvas(hgtC, 2.8);
  const map = finalizeTex(colC, maxAniso, true, 1, 1);
  const normalMap = finalizeTex(normalC, maxAniso, false, 1, 1);
  const roughnessMap = finalizeTex(rghC, maxAniso, false, 1, 1);
  const emissiveMap = finalizeTex(emiC, maxAniso, true, 1, 1);

  return {
    map,
    normalMap,
    roughnessMap,
    emissiveMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      emissiveMap.dispose();
    },
  };
}

/** Realistic coursed sandstone / limestone ashlar PBR texture with normal & roughness relief. */
export function createStoneAshlarPbr(maxAniso: number, baseHex: string, seedNum = 303): PbrMaterialMaps {
  const size = 512;
  const rand = seeded(seedNum);

  const colC = document.createElement('canvas');
  colC.width = size;
  colC.height = size;
  const c = colC.getContext('2d')!;

  const rghC = document.createElement('canvas');
  rghC.width = size;
  rghC.height = size;
  const r = rghC.getContext('2d')!;

  const hgtC = document.createElement('canvas');
  hgtC.width = size;
  hgtC.height = size;
  const h = hgtC.getContext('2d')!;

  c.fillStyle = '#4e4840'; // deep mortar
  c.fillRect(0, 0, size, size);
  r.fillStyle = '#e5e5e5';
  r.fillRect(0, 0, size, size);
  h.fillStyle = '#3a3a3a';
  h.fillRect(0, 0, size, size);

  const baseColor = new THREE.Color(baseHex);
  const rowH = 32;
  for (let row = 0; row < size / rowH; row++) {
    let x = -(row % 2 === 0 ? 0 : 40);
    while (x < size) {
      const bw = 56 + Math.floor(rand() * 44);
      const tone = 0.86 + rand() * 0.24;
      const cr = Math.min(255, Math.round(baseColor.r * 255 * tone));
      const cg = Math.min(255, Math.round(baseColor.g * 255 * tone));
      const cb = Math.min(255, Math.round(baseColor.b * 255 * tone));
      c.fillStyle = `rgb(${cr},${cg},${cb})`;
      c.fillRect(x + 2, row * rowH + 2, bw - 4, rowH - 4);

      const rv = 175 + Math.floor(rand() * 45);
      r.fillStyle = `rgb(${rv},${rv},${rv})`;
      r.fillRect(x + 2, row * rowH + 2, bw - 4, rowH - 4);

      const hv = 160 + Math.floor(rand() * 75);
      h.fillStyle = `rgb(${hv},${hv},${hv})`;
      h.fillRect(x + 2, row * rowH + 2, bw - 4, rowH - 4);
      x += bw;
    }
  }

  // Fine mineral pitting
  for (let i = 0; i < 4500; i++) {
    const px = rand() * size;
    const py = rand() * size;
    c.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    c.fillRect(px, py, 2, 2);
    h.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)';
    h.fillRect(px, py, 2, 2);
  }

  const normalC = heightToNormalCanvas(hgtC, 3.2);
  const map = finalizeTex(colC, maxAniso, true, 1, 1);
  const normalMap = finalizeTex(normalC, maxAniso, false, 1, 1);
  const roughnessMap = finalizeTex(rghC, maxAniso, false, 1, 1);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/** Realistic alpha-tested broadleaf cluster card texture so trees look organic, not Minecraft balls. */
export function createLeafClusterTexture(maxAniso: number, seedNum = 505): THREE.CanvasTexture {
  const size = 256;
  const rand = seeded(seedNum);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Subtle dark twig center
  ctx.strokeStyle = '#3b2b1d';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.9);
  ctx.quadraticCurveTo(size * 0.48, size * 0.5, size * 0.5, size * 0.2);
  ctx.stroke();

  // Layered individual painted leaves with natural highlight/shadow gradient
  const leafCount = 96;
  for (let i = 0; i < leafCount; i++) {
    const angle = rand() * Math.PI * 2;
    const rad = Math.pow(rand(), 0.58) * (size * 0.41);
    const lx = size * 0.5 + Math.cos(angle) * rad;
    const ly = size * 0.48 + Math.sin(angle) * rad;
    const rx = 13 + rand() * 14;
    const ry = 6 + rand() * 7;
    const rot = angle + (rand() - 0.5) * 0.9;
    const shade = Math.max(0, Math.min(1, 0.35 + (1 - ly / size) * 0.45 + (rand() - 0.5) * 0.3));
    const rr = Math.round(38 + shade * 68);
    const gg = Math.round(78 + shade * 98);
    const bb = Math.round(28 + shade * 42);

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    // Tiny center leaf vein
    ctx.strokeStyle = `rgba(180,220,110,${0.25 * shade})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-rx * 0.7, 0);
    ctx.lineTo(rx * 0.7, 0);
    ctx.stroke();
    ctx.restore();
  }

  return finalizeTex(c, maxAniso, true, 1, 1, true);
}

/** Realistic curved palm frond alpha-cutout card texture for coastal boulevard palms. */
export function createPalmFrondTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Central rachis stem
  ctx.strokeStyle = '#4e5d28';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h);
  ctx.lineTo(w * 0.5, 10);
  ctx.stroke();

  // Sharp tapered pinnate leaflets along both sides
  for (let y = h - 18; y > 18; y -= 10) {
    const t = 1 - y / h;
    const len = Math.sin(t * Math.PI) * 58 + 10;
    const gCol = Math.round(92 + t * 52);
    const rCol = Math.round(42 + t * 38);
    ctx.fillStyle = `rgb(${rCol},${gCol},28)`;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y);
      ctx.quadraticCurveTo(w * 0.5 + side * len * 0.6, y - 10, w * 0.5 + side * len, y + 6);
      ctx.quadraticCurveTo(w * 0.5 + side * len * 0.55, y - 1, w * 0.5, y + 4);
      ctx.closePath();
      ctx.fill();
    }
  }
  return finalizeTex(c, maxAniso, true, 1, 1, true);
}

/** Alpha-tested yellow mustard wildflower tuft card (replaces Minecraft yellow cones). */
export function createMustardTuftTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 128;
  const rand = seeded(606);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  for (let i = 0; i < 16; i++) {
    const bx = 26 + rand() * 76;
    const tx = bx + (rand() - 0.5) * 38;
    const ty = 14 + rand() * 42;
    ctx.strokeStyle = rand() > 0.4 ? '#4d7c0f' : '#3f6212';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx, size);
    ctx.quadraticCurveTo((bx + tx) * 0.5, size * 0.55, tx, ty);
    ctx.stroke();

    // Small clusters of soft golden blossoms
    for (let b = 0; b < 5; b++) {
      const fx = tx + (rand() - 0.5) * 16;
      const fy = ty + (rand() - 0.5) * 18;
      ctx.fillStyle = b % 2 === 0 ? '#fde047' : '#facc15';
      ctx.beginPath();
      ctx.arc(fx, fy, 4 + rand() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return finalizeTex(c, maxAniso, true, 1, 1, true);
}

// =====================================================================
// Shared Non-Square / Curved / Chamfered Architectural Geometries
// =====================================================================

/** Rounded-corner extruded tower prism centered at X/Z=0, Y in [0, 1] (zero sharp Minecraft corners!) */
export function createChamferedTowerGeo(cornerRadius = 0.14, curveSegs = 4): THREE.BufferGeometry {
  const r = Math.min(0.42, Math.max(0.03, cornerRadius));
  const h = 0.5;
  const s = new THREE.Shape();
  s.moveTo(-h + r, -h);
  s.lineTo(h - r, -h);
  s.quadraticCurveTo(h, -h, h, -h + r);
  s.lineTo(h, h - r);
  s.quadraticCurveTo(h, h, h - r, h);
  s.lineTo(-h + r, h);
  s.quadraticCurveTo(-h, h, -h, h - r);
  s.lineTo(-h, -h + r);
  s.quadraticCurveTo(-h, -h, -h + r, -h);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 1,
    bevelEnabled: false,
    curveSegments: curveSegs,
    steps: 1,
  });
  // Rotate so extrusion runs along +Y from 0 to 1
  geo.rotateX(-Math.PI / 2);
  // Tile UVs cleanly along perimeter (horizontal) and height (vertical)
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.7) {
      uv.setXY(i, px + 0.5, pz + 0.5);
    } else {
      const ang = Math.atan2(pz, px) / (Math.PI * 2) + 0.5;
      uv.setXY(i, ang * 4.0, py * 1.0);
    }
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Smooth curved elliptical/oval glass skyscraper prism centered at X/Z=0, Y in [0, 1] */
export function createEllipticalTowerGeo(segments = 24, topScaleX = 0.92, topScaleZ = 0.92): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.5, 0.5, 1, segments, 1, false);
  geo.translate(0, 0.5, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, y));
    const sx = THREE.MathUtils.lerp(1.0, topScaleX, t);
    const sz = THREE.MathUtils.lerp(1.0, topScaleZ, t);
    pos.setX(i, pos.getX(i) * sx);
    pos.setZ(i, pos.getZ(i) * sz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted twisting glass supertall landmark (replaces rotated Minecraft boxes) */
export function createTwistedTowerGeo(totalTwistRad = Math.PI * 0.42, heightSegs = 14, radialSegs = 28): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.38, 0.52, 1, radialSegs, heightSegs, false);
  geo.translate(0, 0.5, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Elongate into an architectural sail/lens ellipse
    const ex = x * 1.28;
    const ez = z * 0.72;
    const angle = y * totalTwistRad;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    pos.setXYZ(i, ex * c - ez * s, y, ex * s + ez * c);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Smooth angled skyscraper crown wedge centered at X/Z=0, Y in [0, 1] */
export function createSlantedCrownGeo(segments = 20): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.49, 0.5, 1, segments, 1, false);
  geo.translate(0, 0.5, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > 0.5) {
      const z = pos.getZ(i);
      pos.setY(i, 0.25 + (z + 0.5) * 0.75);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Curved botanical cross-card geometry for lush non-blocky tree canopies */
export function createLeafCanopyCardGeo(): THREE.BufferGeometry {
  const groupVerts: number[] = [];
  const groupNormals: number[] = [];
  const groupUvs: number[] = [];
  const groupIndices: number[] = [];
  let vertOffset = 0;

  const pushPlane = (rotY: number, rotX: number, yOff: number, scale: number) => {
    const p = new THREE.PlaneGeometry(scale, scale, 1, 1);
    p.rotateX(rotX);
    p.rotateY(rotY);
    p.translate(0, yOff, 0);
    const pos = p.attributes.position;
    const nor = p.attributes.normal;
    const uv = p.attributes.uv;
    const idx = p.index!;
    for (let i = 0; i < pos.count; i++) {
      groupVerts.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      // Spherical outward normals soften foliage lighting dramatically (like GTA / Unreal trees)
      const nx = pos.getX(i);
      const ny = pos.getY(i) + 0.4;
      const nz = pos.getZ(i);
      const len = Math.hypot(nx, ny, nz) || 1;
      groupNormals.push(nx / len * 0.8 + nor.getX(i) * 0.2, ny / len * 0.8 + nor.getY(i) * 0.2, nz / len * 0.8 + nor.getZ(i) * 0.2);
      groupUvs.push(uv.getX(i), uv.getY(i));
    }
    for (let i = 0; i < idx.count; i++) {
      groupIndices.push(idx.getX(i) + vertOffset);
    }
    vertOffset += pos.count;
    p.dispose();
  };

  // 5 intersecting tilted botanical cards forming a rich, soft organic tree crown
  pushPlane(0, 0.14, 0, 2.75);
  pushPlane(Math.PI / 3, -0.18, 0.12, 2.65);
  pushPlane((Math.PI * 2) / 3, 0.16, -0.06, 2.65);
  pushPlane(Math.PI * 0.15, -Math.PI * 0.36, 0.55, 2.35);
  pushPlane(Math.PI * 0.65, Math.PI * 0.38, -0.35, 2.25);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(groupVerts, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(groupNormals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(groupUvs, 2));
  geo.setIndex(groupIndices);
  geo.computeBoundingSphere();
  return geo;
}

/** Graceful curved palm frond geometry drooping naturally outward from crown */
export function createDroopingFrondGeo(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1.4, 4.6, 1, 5);
  geo.translate(0, 2.3, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / 4.6;
    // Outward arch then graceful downward droop
    const zOut = t * 4.4;
    const yArch = Math.sin(t * Math.PI * 0.85) * 1.45 - t * t * 1.55;
    pos.setZ(i, zOut);
    pos.setY(i, yArch);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Smooth organic rock boulder (subdivided + soft procedural displacement, zero flat dodecahedrons) */
export function createOrganicBoulderGeo(seedNum = 99): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      0.86 +
      0.14 * Math.sin(x * 3.1 + seedNum) * Math.cos(y * 2.7 - z * 2.1) +
      0.08 * Math.sin(z * 4.3 + y * 3.4);
    pos.setXYZ(i, x * n * 1.25, y * n * 0.72, z * n);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Crossed alpha-billboard tuft for realistic grass/mustard wildflowers */
export function createCrossTuftGeo(width = 1.6, height = 1.3): THREE.BufferGeometry {
  const p1 = new THREE.PlaneGeometry(width, height);
  p1.translate(0, height * 0.5, 0);
  const p2 = new THREE.PlaneGeometry(width, height);
  p2.rotateY(Math.PI * 0.5);
  p2.translate(0, height * 0.5, 0);

  const verts = new Float32Array([
    ...(p1.attributes.position.array as Float32Array),
    ...(p2.attributes.position.array as Float32Array),
  ]);
  const uvs = new Float32Array([
    ...(p1.attributes.uv.array as Float32Array),
    ...(p2.attributes.uv.array as Float32Array),
  ]);
  const norms = new Float32Array(verts.length);
  for (let i = 0; i < verts.length / 3; i++) {
    norms[i * 3] = 0;
    norms[i * 3 + 1] = 1;
    norms[i * 3 + 2] = 0;
  }
  const idx = [0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('normal', new THREE.BufferAttribute(norms, 3));
  geo.setIndex(idx);
  p1.dispose();
  p2.dispose();
  return geo;
}
