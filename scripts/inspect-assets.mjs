import fs from 'node:fs';
import path from 'node:path';

/**
 * Inspects all .glb assets under public/ and reports file sizes, mesh/primitive counts,
 * embedded image MIME types, and compression extensions (Meshopt, Draco, KTX2/BasisU, WebP).
 *
 * Usage: node scripts/inspect-assets.mjs
 */
function inspectGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') return null;
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  const exts = json.extensionsUsed || [];
  const meshes = json.meshes ? json.meshes.length : 0;
  const prims = (json.meshes || []).reduce((acc, m) => acc + (m.primitives || []).length, 0);
  const images = (json.images || []).length;
  const imgTypes = [...new Set((json.images || []).map((i) => i.mimeType || 'uri'))];
  const compressed = exts.filter((e) => /meshopt|draco|basisu|webp|quantization/i.test(e));
  return {
    file: path.relative(process.cwd(), filePath),
    sizeKB: +(buf.length / 1024).toFixed(1),
    meshes,
    prims,
    images,
    imgTypes,
    compressed,
  };
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (name.endsWith('.glb')) out.push(p);
  }
  return out;
}

const rows = walk(path.resolve('public'))
  .map(inspectGlb)
  .filter(Boolean)
  .sort((a, b) => b.sizeKB - a.sizeKB);

let totalKB = 0;
let compressedKB = 0;
let uncompressedKB = 0;
for (const r of rows) {
  totalKB += r.sizeKB;
  if (r.compressed.length > 0) compressedKB += r.sizeKB;
  else uncompressedKB += r.sizeKB;
  const tag = r.compressed.length > 0 ? r.compressed.join(', ') : 'UNCOMPRESSED';
  console.log(`${String(r.sizeKB).padStart(7)} KB | ${String(r.prims).padStart(3)} prims | ${tag.padEnd(60)} | ${r.file}`);
}
console.log('---');
console.log(`Total GLBs: ${rows.length} | ${(totalKB / 1024).toFixed(2)} MB total`);
console.log(`Compressed: ${(compressedKB / 1024).toFixed(2)} MB | Uncompressed: ${(uncompressedKB / 1024).toFixed(2)} MB`);
