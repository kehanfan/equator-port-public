#!/usr/bin/env node
// No-CJK check: the project is English only. Scans every tracked and untracked (not ignored) text file,
// plus every file name, for Chinese characters, full-width punctuation, Japanese, Korean and Cyrillic text. Exits 1 if anything is found.
//   node tools/no-cjk.mjs            summary per file
//   node tools/no-cjk.mjs --lines    also print each offending line (first 5 per file)
//   node tools/no-cjk.mjs path ...   only check these paths (folders or files)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), showLines = args.includes('--lines'), only = args.filter(a => !a.startsWith('--'));
const CJK = /[\u2e80-\u2fdf\u3000-\u303f\u3040-\u30ff\u3100-\u312f\u31a0-\u31bf\u31f0-\u31ff\u3200-\u33ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\u0400-\u052f\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7af\ud7b0-\ud7ff]/;
const files = execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files', '-co', '--exclude-standard', ...only], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n').filter(Boolean);
const IMAGES = /\.(png|jpe?g|webp|gif|avif|ico|pdf|mp4|webm|glb|gltf|bin|woff2?|ttf|otf|gz|zip)$/i;
let bad = 0, badLines = 0;
const rows = [];
for (const f of files) {
  const p = path.join(ROOT, f);
  if (CJK.test(f)) rows.push({ f, name: true, n: 0, lines: [] });
  if (IMAGES.test(f) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) continue;
  const buf = fs.readFileSync(p);
  if (buf.includes(0)) continue;   // binary
  const ls = buf.toString('utf8').split('\n');
  const hit = []; ls.forEach((l, i) => { if (CJK.test(l)) hit.push([i + 1, l]); });
  if (hit.length) { const r = rows.find(x => x.f === f); if (r) { r.n = hit.length; r.lines = hit; } else rows.push({ f, n: hit.length, lines: hit }); }
}
for (const r of rows.sort((a, b) => b.n - a.n)) {
  bad++; badLines += r.n;
  console.log(`${String(r.n).padStart(6)}  ${r.f}${r.name ? '   (file name)' : ''}`);
  if (showLines) for (const [i, l] of r.lines.slice(0, 5)) console.log(`          ${i}: ${l.trim().slice(0, 140)}`);
}
console.log(bad ? `\n${bad} files, ${badLines} lines with non-English script (Chinese, Japanese, Korean or Cyrillic)` : 'No Chinese (or other non-English script) found.');
process.exit(bad ? 1 : 0);
