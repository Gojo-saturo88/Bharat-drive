import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

export interface HindiShopSignDef {
  hindi: string;
  english: string;
  bg: string;
  fg: string;
  accent: string;
}

export const HINDI_SHOP_SIGNS: HindiShopSignDef[] = [
  { hindi: 'शर्मा चाय वाला', english: 'SHARMA CHAI STALL', bg: '#7C2D12', fg: '#FDE68A', accent: '#F59E0B' },
  { hindi: 'रॉयल मिठाई भंडार', english: 'SWEET SHOP', bg: '#9D174D', fg: '#FFFBEB', accent: '#FBBF24' },
  { hindi: 'किराना स्टोर', english: 'GENERAL STORE', bg: '#14532D', fg: '#FEF08A', accent: '#FB923C' },
  { hindi: 'कपड़ा बाज़ार', english: 'CLOTH EMPORIUM', bg: '#1E3A8A', fg: '#FDE047', accent: '#F43F5E' },
  { hindi: 'फूल वाला', english: 'MARIGOLD FLOWERS', bg: '#B45309', fg: '#FFFFFF', accent: '#FDE047' },
  { hindi: 'साइकिल मरम्मत', english: 'CYCLE REPAIR', bg: '#0F766E', fg: '#FEF3C7', accent: '#F97316' },
  { hindi: 'हाईवे ढाबा', english: 'HIGHWAY DHABA', bg: '#991B1B', fg: '#FDE047', accent: '#38BDF8' },
  { hindi: 'पुस्तक सदन', english: 'BOOK HOUSE', bg: '#3730A3', fg: '#FEF9C3', accent: '#FBBF24' },
];

export function createHindiSignTexture(def: HindiShopSignDef, maxAniso = 4): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 160);
  ctx.fillStyle = def.bg;
  ctx.fillRect(0, 0, 512, 160);

  // Ornamental border
  ctx.strokeStyle = def.accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, 476, 124);

  // Corner marigold dots
  for (const [cx, cy] of [
    [26, 26],
    [486, 26],
    [26, 134],
    [486, 134],
  ]) {
    ctx.fillStyle = '#FBBF24';
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = def.fg;
  ctx.font = 'bold 54px "Noto Sans Devanagari", "Kohinoor Devanagari", "Mangal", sans-serif';
  ctx.fillText(def.hindi, 256, 68);

  ctx.fillStyle = def.accent;
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(def.english, 256, 118);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createTollSignTexture(maxAniso = 4): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 192);
  ctx.fillStyle = '#0B5E3E';
  ctx.fillRect(0, 0, 1024, 192);

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 1000, 168);

  ctx.fillStyle = '#FBBF24';
  ctx.fillRect(18, 18, 988, 12);
  ctx.fillRect(18, 162, 988, 12);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 64px "Noto Sans Devanagari", "Mangal", sans-serif';
  ctx.fillText('टोल प्लाज़ा', 512, 74);
  ctx.fillStyle = '#FDE68A';
  ctx.font = 'bold 38px sans-serif';
  ctx.fillText('TOLL PLAZA  •  FAST LANE  •  SLOW DOWN', 512, 134);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createHornOkPleaseTexture(maxAniso = 4): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 384);
  // Vibrant Indian folk-art base
  const grad = ctx.createLinearGradient(0, 0, 0, 384);
  grad.addColorStop(0, '#DC2626');
  grad.addColorStop(0.5, '#F59E0B');
  grad.addColorStop(1, '#0F766E');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 384);

  // Scalloped border stripes
  ctx.strokeStyle = '#FDE047';
  ctx.lineWidth = 14;
  ctx.strokeRect(12, 12, 488, 360);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.strokeRect(26, 26, 460, 332);

  // Decorative lotus/sun burst behind OK
  ctx.save();
  ctx.translate(256, 178);
  for (let i = 0; i < 12; i++) {
    ctx.rotate(Math.PI / 6);
    ctx.fillStyle = i % 2 === 0 ? '#FEF08A' : '#FB7185';
    ctx.beginPath();
    ctx.ellipse(0, -68, 12, 22, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#1E3A8A';
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#FDE047';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.restore();

  // Marigold dots along top & bottom
  for (let i = 0; i < 9; i++) {
    const x = 64 + i * 48;
    ctx.fillStyle = i % 2 === 0 ? '#F97316' : '#FDE047';
    ctx.beginPath();
    ctx.arc(x, 52, 9, 0, Math.PI * 2);
    ctx.arc(x, 332, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 54px sans-serif';
  ctx.fillStyle = '#111827';
  ctx.fillText('HORN', 96, 180);
  ctx.fillText('PLEASE', 410, 180);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('HORN', 92, 176);
  ctx.fillText('PLEASE', 406, 176);

  ctx.font = '900 66px sans-serif';
  ctx.fillStyle = '#FDE047';
  ctx.fillText('OK', 256, 182);

  ctx.fillStyle = '#FEF3C7';
  ctx.font = 'bold 28px "Noto Sans Devanagari", "Mangal", sans-serif';
  ctx.fillText('शुभ  •  लाभ  •  KEEP DISTANCE', 256, 286);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createIndianShopFacadeTexture(maxAniso = 4): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  // Warm sunlit lime-plaster base so side walls never read flat or dark
  ctx.fillStyle = '#FAF2E4';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle vertical plaster variation & cornice trims
  ctx.fillStyle = '#EFE3CF';
  ctx.fillRect(0, 0, 512, 18);
  ctx.fillRect(0, 162, 512, 14);
  ctx.fillRect(0, 316, 512, 14);
  ctx.fillRect(0, 492, 512, 20);

  // Two upper residential floors with shuttered windows, warm glass, and balcony railings
  const floorYs = [42, 198];
  for (const fy of floorYs) {
    for (let i = 0; i < 3; i++) {
      const wx = 38 + i * 164;
      // Window recess + warm lit interior pane
      ctx.fillStyle = '#2B3748';
      ctx.fillRect(wx, fy, 92, 92);
      ctx.fillStyle = i === 1 ? '#FDE68A' : '#E2C08D';
      ctx.globalAlpha = i === 1 ? 0.55 : 0.34;
      ctx.fillRect(wx + 12, fy + 12, 68, 68);
      ctx.globalAlpha = 1;
      // Timber shutter frame + muntin cross
      ctx.strokeStyle = '#92400E';
      ctx.lineWidth = 6;
      ctx.strokeRect(wx, fy, 92, 92);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(wx + 46, fy);
      ctx.lineTo(wx + 46, fy + 92);
      ctx.moveTo(wx, fy + 48);
      ctx.lineTo(wx + 92, fy + 48);
      ctx.stroke();

      // Painted wood shutters flanking each window
      ctx.fillStyle = i % 2 === 0 ? '#0F766E' : '#B45309';
      ctx.fillRect(wx - 16, fy + 2, 14, 88);
      ctx.fillRect(wx + 94, fy + 2, 14, 88);

      // Stone sill + wrought-iron balcony railing across lower half
      ctx.fillStyle = '#DFD2BE';
      ctx.fillRect(wx - 18, fy + 92, 128, 10);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(wx - 16, fy + 66);
      ctx.lineTo(wx + 108, fy + 66);
      for (let rx = wx - 12; rx <= wx + 104; rx += 14) {
        ctx.moveTo(rx, fy + 66);
        ctx.lineTo(rx, fy + 92);
      }
      ctx.stroke();
    }
  }

  // Painted signboard fascia band above ground-floor shops
  ctx.fillStyle = '#B45309';
  ctx.fillRect(26, 338, 224, 34);
  ctx.fillStyle = '#FDE68A';
  ctx.fillRect(34, 346, 208, 18);
  ctx.fillStyle = '#1E3A8A';
  ctx.fillRect(264, 338, 222, 34);
  ctx.fillStyle = '#FEF08A';
  ctx.fillRect(272, 346, 206, 18);

  // Twin ground-floor shop bays (left corrugated shutter + right lit display shop front)
  ctx.fillStyle = '#64748B';
  ctx.fillRect(28, 378, 220, 114);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  for (let y = 390; y < 490; y += 11) {
    ctx.beginPath();
    ctx.moveTo(28, y);
    ctx.lineTo(248, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#92400E';
  ctx.lineWidth = 6;
  ctx.strokeRect(26, 376, 224, 118);

  // Right bay: open illuminated glass storefront showing warm shop interior
  ctx.fillStyle = '#452A1B';
  ctx.fillRect(266, 378, 218, 114);
  ctx.fillStyle = '#FCD34D';
  ctx.globalAlpha = 0.42;
  ctx.fillRect(276, 386, 198, 96);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#9A3412';
  ctx.fillRect(288, 434, 174, 10);
  ctx.fillRect(288, 456, 174, 10);
  ctx.strokeStyle = '#0F766E';
  ctx.lineWidth = 6;
  ctx.strokeRect(264, 376, 222, 118);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createSpeedBreakerTexture(maxAniso = 4): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 64);
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#FACC15';
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 24, 64);
    ctx.lineTo(x + 48, 0);
    ctx.lineTo(x + 24, 0);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(4, 1);
  tex.anisotropy = maxAniso;
  return tex;
}

export function createMustardGroundTexture(maxAniso = 4): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#3F6212';
  ctx.fillRect(0, 0, 256, 256);

  // Leaf patches
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#4D7C0F' : '#365314';
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 8 + Math.random() * 14, 6 + Math.random() * 10);
  }
  // Dense golden mustard flower dots
  for (let i = 0; i < 950; i++) {
    ctx.fillStyle = i % 3 === 0 ? '#FDE047' : i % 3 === 1 ? '#FACC15' : '#EAB308';
    const r = 1.5 + Math.random() * 2.8;
    ctx.beginPath();
    ctx.arc(Math.random() * 256, Math.random() * 256, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.anisotropy = maxAniso;
  return tex;
}

export function createDhabaSignTexture(maxAniso = 4): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 160);
  ctx.fillStyle = '#7F1D1D';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#FACC15';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FDE047';
  ctx.font = 'bold 54px "Noto Sans Devanagari", "Mangal", sans-serif';
  ctx.fillText('शेर-ए-पंजाब ढाबा', 256, 66);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('24 HR TEA  •  PARATHA  •  TRUCK STOP', 256, 120);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}
