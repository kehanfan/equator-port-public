// GLB -> STL (the common format for factories and 3D printing), scaled to real size (mm). No dependencies: reads binary glTF itself.
//   Only uncompressed meshes (what Seed3D produces); Draco / meshopt compression is reported as an error instead of writing garbage.
import fs from 'node:fs';

const COMP = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function parseGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('Not a GLB file');
  let off = 12, json = null, bin = null;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4);
    const chunk = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8')); else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  if ((json.extensionsUsed || []).some(e => /draco|meshopt/i.test(e))) throw new Error('The model is compressed (Draco / meshopt); decompress it first, then convert');
  return { json, bin };
}

function accessor(g, i) {
  const a = g.json.accessors[i], bv = g.json.bufferViews[a.bufferView];
  const [T, size] = COMP[a.componentType], n = NUM[a.type];
  const stride = bv.byteStride || size * n;
  const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const out = new Float64Array(a.count * n);
  const dv = new DataView(g.bin.buffer, g.bin.byteOffset);
  const rd = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = dv[rd](base + k * stride + c * size, true);
  return { data: out, n, count: a.count };
}

const mul = (a, b) => { const o = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
function local(node) {
  if (node.matrix) return node.matrix;
  const [x, y, z, w] = node.rotation || [0, 0, 0, 1], [sx, sy, sz] = node.scale || [1, 1, 1], [tx, ty, tz] = node.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, (2 * (x * y + z * w)) * sx, (2 * (x * z - y * w)) * sx, 0,
    (2 * (x * y - z * w)) * sy, (1 - 2 * (x * x + z * z)) * sy, (2 * (y * z + x * w)) * sy, 0,
    (2 * (x * z + y * w)) * sz, (2 * (y * z - x * w)) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}

// Read every triangle (world coordinates)
export function triangles(glbPath) {
  const g = parseGlb(fs.readFileSync(glbPath));
  const tris = [];
  const walk = (ni, parent) => {
    const node = g.json.nodes[ni], m = mul(parent, local(node));
    if (node.mesh != null) for (const p of g.json.meshes[node.mesh].primitives) {
      if (p.mode != null && p.mode !== 4) continue;
      const pos = accessor(g, p.attributes.POSITION);
      const P = (k) => { const x = pos.data[k * 3], y = pos.data[k * 3 + 1], z = pos.data[k * 3 + 2]; return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]; };
      const idx = p.indices != null ? accessor(g, p.indices).data : Float64Array.from({ length: pos.count }, (_, k) => k);
      for (let t = 0; t + 2 < idx.length; t += 3) tris.push(P(idx[t]), P(idx[t + 1]), P(idx[t + 2]));
    }
    for (const c of node.children || []) walk(c, m);
  };
  const scene = g.json.scenes?.[g.json.scene || 0];
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const r of scene?.nodes || g.json.nodes.map((_, i) => i)) walk(r, I);
  return tris;
}

// To STL: glTF is Y-up, STL and slicers expect Z-up; the longest side (or the height) is scaled to size_mm and the base sits at 0
export function glbToStl(glbPath, stlPath, { size_mm = 200, fit = 'longest' } = {}) {
  const t = triangles(glbPath).map(([x, y, z]) => [x, -z, y]);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const v of t) for (let i = 0; i < 3; i++) { if (v[i] < min[i]) min[i] = v[i]; if (v[i] > max[i]) max[i] = v[i]; }
  const dims = max.map((v, i) => v - min[i]);
  const ref = fit === 'height' ? dims[2] : Math.max(...dims);
  const s = ref > 0 ? size_mm / ref : 1;
  const n = t.length / 3;
  const out = Buffer.alloc(84 + n * 50);
  out.write('Equator Port STL (mm)'.padEnd(80, ' '), 0, 'ascii');
  out.writeUInt32LE(n, 80);
  let o = 84;
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
  for (let k = 0; k < n; k++) {
    const [a, b, c] = [t[k * 3], t[k * 3 + 1], t[k * 3 + 2]].map(v => [(v[0] - cx) * s, (v[1] - cy) * s, (v[2] - min[2]) * s]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = u[1] * w[2] - u[2] * w[1], ny = u[2] * w[0] - u[0] * w[2], nz = u[0] * w[1] - u[1] * w[0];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const v of [nx, ny, nz, ...a, ...b, ...c]) { out.writeFloatLE(v, o); o += 4; }
    out.writeUInt16LE(0, o); o += 2;
  }
  fs.writeFileSync(stlPath, out);
  return { triangles: n, size_mm: dims.map(d => Math.round(d * s * 10) / 10), scale: s };
}
