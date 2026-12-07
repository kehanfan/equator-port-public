#!/usr/bin/env node
// Translate the Chinese left in the project's non-JSON text files (docs, simulation scripts, logs, deploy scripts) into English.
// Each line is cut into segments: a run of Chinese plus the plain prose around it (letters, digits, spaces and . , : ! ? ( ) - + % & etc.).
// Code characters (quotes, brackets, = / ; # * | and the like) end a segment, so code is never sent to the model, only the words.
// Segments are de-duplicated, translated in batches and kept in sim/.tm-text.json (git-ignored) so runs can resume.
//   node tools/translate-text.mjs --stats                   files, segments and Chinese characters left
//   node tools/translate-text.mjs --run [--cap 5]           translate what is left (stops past the cap, CNY)
//   node tools/translate-text.mjs --apply                   rewrite the files from the translation memory; prints what it could not place
//   node tools/translate-text.mjs --left                    list segments still without a translation
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TM_FILE = path.join(ROOT, 'sim', '.tm-text.json');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const has = (k) => process.argv.includes(k);
const CJK = /[\u2e80-\u2fdf\u3000-\u303f\u3040-\u30ff\u3100-\u312f\u31a0-\u31bf\u31f0-\u31ff\u3200-\u33ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\u0400-\u052f\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7af\ud7b0-\ud7ff]/;   // Chinese, Japanese, Korean, Cyrillic
const PRICE_IN = Number(arg('--in', '0.8')), PRICE_OUT = Number(arg('--out', '8'));   // CNY per 1M tokens (conservative)
const MODEL = arg('--model', 'doubao-seed-2-1-lite-260915');
const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const BIN = /\.(png|jpe?g|gif|webp|pdf|m4a|mp3|mp4|wav|webm|mov|woff2?|ttf|otf|gz|zip|glb|gltf|bin|ico|db|sqlite|heic|psd|tiff?|json)$/i;
function key() {
  for (const f of ['/.config/equator-agent/ark.env', '/.config/qnps/key-20261114-unidentified.env']) {
    try { const line = fs.readFileSync(os.homedir() + f, 'utf8').split('\n').find(l => /^[A-Z_]*API_KEY=/.test(l)); if (line) return line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, ''); } catch { }
  }
  throw new Error('No Ark key file found');
}
const SKIP = new Set(['tools/translate-text.mjs', 'tools/translate-data.mjs']);
const FILES = execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 })
  .split('\n').filter(f => f && !BIN.test(f) && !SKIP.has(f) && fs.existsSync(path.join(ROOT, f)) && fs.statSync(path.join(ROOT, f)).isFile())
  .filter(f => { try { return CJK.test(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch { return false; } });

// One line -> segments [start, end). A segment holds Chinese and may stretch over plain prose; code characters stop it.
const PROSE = /[A-Za-z0-9 \t.,:!?()\-+%&@~·—–…×°$_^ -ɏ‐-‧‰-⁞]/;
const isCjk = (c) => CJK.test(c);
function segments(line, csv) {
  const out = []; let i = 0;
  const ok = (c) => isCjk(c) || (PROSE.test(c) && !(csv && c === ','));
  while (i < line.length) {
    if (!isCjk(line[i])) { i++; continue; }
    let a = i, b = i + 1;
    while (a > 0 && ok(line[a - 1])) a--;
    while (b < line.length && ok(line[b])) b++;
    while (a < b && !/[A-Za-z0-9(]/.test(line[a]) && !isCjk(line[a])) a++;   // leave list markers, spaces and leading punctuation outside
    while (b > a && /\s/.test(line[b - 1])) b--;
    if (b > a && CJK.test(line.slice(a, b).replace(/[\s\u3000]/g, ''))) out.push([a, b]);
    i = Math.max(b, i + 1);
  }
  return out;
}
function collect() {
  const seen = new Map();   // segment -> count
  for (const f of FILES) {
    const csv = f.endsWith('.csv');
    for (const line of fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n')) for (const [a, b] of segments(line, csv)) { const s = line.slice(a, b); seen.set(s, (seen.get(s) || 0) + 1); }
  }
  return [...seen.keys()];
}
const tm = fs.existsSync(TM_FILE) ? JSON.parse(fs.readFileSync(TM_FILE, 'utf8')) : {};
const saveTm = () => { fs.writeFileSync(TM_FILE + '.tmp', JSON.stringify(tm)); fs.renameSync(TM_FILE + '.tmp', TM_FILE); };
const cjkChars = (s) => (s.match(new RegExp(CJK.source, 'g')) || []).length;

const SYSTEM = `You translate short pieces of text from the source code, notes and test logs of a B2B sourcing app (overseas buyers ordering from Chinese factories; the product is called Equator Port) from Chinese (a few pieces are Russian or Korean) into natural, concise English.
Rules:
- Reply with JSON only: {"t": [...]} with exactly one translation per input piece, in the same order.
- Each piece may be a fragment of a sentence or a comment; translate just that fragment. Keep any English, numbers, codes, file names, paths, URLs and dates (such as 12-04) exactly as they are.
- Keep the piece's leading or trailing punctuation role: a piece ending in \uff1a ends in ":", one in \uff08 ends in " (", one starting with \uff09 starts with ")".
- Fixed terms: \u9700\u6c42\u5355 -> brief; \u5b9a\u7a3f -> sign off / signed-off; \u8be2\u4ef7 -> RFQ or inquiry; \u62cd\u677f -> decide / decision; \u6258\u7ba1 -> escrow; \u603b\u53f0 -> Hub; \u5f85\u6211\u5904\u7406 -> My to-do; \u6837\u54c1\u7ade\u6807 -> sample tender; \u9884\u7ea6\u770b\u5382 -> factory visit; \u91c7\u8d2d\u9879 -> purchase item; \u627e\u771f\u4eba -> ask a human; \u4f1a\u8bdd -> session; \u6a21\u62df -> simulated.
- Do not use the characters ' " \` < > { } in the output (use typographic quotes ‘ ’ “ ” instead). Do not add notes.
- The output must not contain any Chinese, Korean or Cyrillic characters or full-width punctuation.`;

let spentIn = 0, spentOut = 0;
const cost = () => (spentIn * PRICE_IN + spentOut * PRICE_OUT) / 1e6;
async function ask(strings, attempt = 0) {
  const r = await fetch(BASE + '/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key() },
    body: JSON.stringify({ model: MODEL, temperature: 0.1, response_format: { type: 'json_object' }, thinking: { type: 'disabled' },
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify({ s: strings }) }] }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (attempt < 3 && (r.status >= 500 || r.status === 429)) { await new Promise(s => setTimeout(s, 3000 * (attempt + 1))); return ask(strings, attempt + 1); } throw new Error(`HTTP ${r.status}: ${JSON.stringify(j).slice(0, 200)}`); }
  spentIn += j.usage?.prompt_tokens || 0; spentOut += j.usage?.completion_tokens || 0;
  let out; try { out = JSON.parse(j.choices[0].message.content).t; } catch { out = null; }
  if (!Array.isArray(out) || out.length !== strings.length) {
    if (strings.length > 1 && attempt < 2) { const h = Math.ceil(strings.length / 2); return [...await ask(strings.slice(0, h), attempt + 1), ...await ask(strings.slice(h), attempt + 1)]; }
    throw new Error('Bad reply shape for ' + strings.length + ' strings');
  }
  return out.map(x => String(x ?? ''));
}
function batches(list, maxChars = 1500, maxN = 30) {
  const out = []; let cur = [], n = 0;
  for (const s of list) { const c = s.length; if (cur.length && (n + c > maxChars || cur.length >= maxN)) { out.push(cur); cur = []; n = 0; } cur.push(s); n += c; }
  if (cur.length) out.push(cur); return out;
}
const clean = (s) => s.replace(/'/g, '’').replace(/"([^"]*)"/g, '“$1”').replace(/"/g, '”').replace(/`/g, '’');
const good = (src, t) => t.trim() && !CJK.test(t) && !/[<>{}]/.test(t.replace(/[<>{}]/g, (c) => src.includes(c) ? '' : c));

const all = collect(), todo = all.filter(s => !(s in tm));
if (has('--stats')) { console.log(`${FILES.length} files, ${all.length} unique segments; ${todo.length} left (${todo.reduce((n, s) => n + cjkChars(s), 0)} Chinese characters).`); process.exit(0); }
if (has('--left')) { for (const s of todo) console.log(s); process.exit(0); }
if (has('--run')) {
  const cap = Number(arg('--cap', '5')), conc = Number(arg('--conc', '8'));
  const bs = batches(todo, 1500, Number(arg("--n", "30"))); let i = 0, done = 0; const t0 = Date.now(); const left = [];
  async function worker() {
    while (i < bs.length) {
      if (cost() > cap) return;
      const b = bs[i++];
      try { const out = await ask(b); b.forEach((s, k) => { const t = clean(out[k]); if (good(s, t)) tm[s] = t; else left.push(s); }); }
      catch (e) { console.error('  batch failed:', e.message); left.push(...b); }
      done++; if (done % 10 === 0) { saveTm(); console.log(`  ${done}/${bs.length} batches · ${cost().toFixed(3)} CNY · ${Math.round((Date.now() - t0) / 1000)}s`); }
    }
  }
  await Promise.all(Array.from({ length: conc }, worker)); saveTm();
  console.log(`Done: ${bs.length} batches, ${left.length} segments not translated, spend about ${cost().toFixed(3)} CNY (${spentIn} in / ${spentOut} out tokens).`);
  process.exit(0);
}
if (has('--apply')) {
  let n = 0, miss = 0;
  for (const f of FILES) {
    const csv = f.endsWith('.csv');
    const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n');
    const out = lines.map(line => {
      const segs = segments(line, csv); if (!segs.length) return line;
      let s = '', last = 0;
      for (const [a, b] of segs) { const src = line.slice(a, b); const t = tm[src]; s += line.slice(last, a) + (t ?? src); if (t == null) miss++; else n++; last = b; }
      return s + line.slice(last);
    });
    fs.writeFileSync(path.join(ROOT, f), out.join('\n'));
  }
  console.log(`Replaced ${n} segments in ${FILES.length} files; ${miss} had no translation.`);
}
