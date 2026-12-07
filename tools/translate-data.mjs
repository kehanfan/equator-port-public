#!/usr/bin/env node
// Translate the Chinese strings inside the project's JSON data (simulation data, test network, component brands) into English.
// Every JSON string value and key that contains Chinese is collected, de-duplicated, sent to the model in batches,
// and stored in a translation memory (sim/.tm.json, git-ignored) so runs can resume. Nothing is written to the data
// files until --apply.
//   node tools/translate-data.mjs --stats              count what is left to translate
//   node tools/translate-data.mjs --trial 0.01         translate a random 1% sample and print the real token use
//   node tools/translate-data.mjs --run [--cap 50]     translate everything left; stops when the estimated spend passes the cap (CNY)
//   node tools/translate-data.mjs --left               list the strings still without a translation (JSON)
//   node tools/translate-data.mjs --apply              rewrite the data files from the translation memory
// Prices are passed in as --in / --out (CNY per million tokens) so the estimate matches the price list you checked.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TM_FILE = path.join(ROOT, 'sim', '.tm.json');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const has = (k) => process.argv.includes(k);
const CJK = /[\u2e80-\u2fdf\u3000-\u303f\u3040-\u30ff\u3100-\u312f\u31a0-\u31bf\u31f0-\u31ff\u3200-\u33ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\u0400-\u052f\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7af\ud7b0-\ud7ff]/;   // Chinese, Japanese, Korean, Cyrillic
const PRICE_IN = Number(arg('--in', '0.3')), PRICE_OUT = Number(arg('--out', '0.6'));   // CNY per 1M tokens
const MODEL = arg('--model', 'doubao-seed-2-1-lite-260915');
const BASE = 'https://ark.cn-beijing.volces.com/api/v3';

function key() {
  for (const f of ['/.config/equator-agent/ark.env', '/.config/qnps/key-20261114-unidentified.env']) {
    try { const line = fs.readFileSync(os.homedir() + f, 'utf8').split('\n').find(l => /^[A-Z_]*API_KEY=/.test(l)); if (line) return line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, ''); } catch { }
  }
  throw new Error('No Ark key file found');
}

// The data files: every tracked JSON under sim/, plus the two network files
const FILES = execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files', 'sim', 'server/network.json', 'server/network-hqchip.json', 'server/plans.json'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter(f => f.endsWith('.json'));

function walk(v, fn) {
  if (typeof v === 'string') return fn(v);
  if (Array.isArray(v)) return v.map(x => walk(x, fn));
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[fn(k)] = walk(x, fn); return o; }
  return v;
}
const BAD = [];
function load(f) { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch { if (!BAD.includes(f)) BAD.push(f); return undefined; } }
function collect() {
  const seen = new Set();
  for (const f of FILES) { const j = load(f); if (j === undefined) continue; walk(j, s => { if (CJK.test(s)) seen.add(s); return s; }); }
  return [...seen];
}
const tm = fs.existsSync(TM_FILE) ? JSON.parse(fs.readFileSync(TM_FILE, 'utf8')) : {};
const saveTm = () => { fs.writeFileSync(TM_FILE + '.tmp', JSON.stringify(tm)); fs.renameSync(TM_FILE + '.tmp', TM_FILE); };
const cjkChars = (s) => (s.match(new RegExp(CJK.source, 'g')) || []).length;

const SYSTEM = `You translate strings from the test data of a B2B sourcing app (overseas buyers ordering from Chinese factories) from Chinese (some strings are Japanese, Korean, Russian or Kazakh, or English with words in those languages) into natural, concise English.
Rules:
- Reply with JSON only: {"t": [...]} with exactly one translation per input string, in the same order.
- Keep numbers, prices, currency codes, model numbers, part numbers, codes, URLs, emails, file names, markdown and placeholders such as {x}, \${x}, %s, \\n exactly as they are.
- Units: \u4e2a/\u4ef6/\u53ea/\u5957 -> pcs or sets, \u53f0 -> units, \u7c73 -> m, \u5143/\u4eba\u6c11\u5e01 -> CNY, \u5929 -> days; keep the number.
- Chinese company names: Hanyu Pinyin for the name, English for the generic part (\u6df1\u5733\u6052\u8d1d\u7535\u5b50\u6709\u9650\u516c\u53f8 -> Shenzhen Hengbei Electronics Co., Ltd.). People: \u5f20\u7ecf\u7406 -> Manager Zhang. Places in Pinyin (\u4e1c\u839e -> Dongguan).
- Brands: the brand's official English name if it has one, otherwise Pinyin.
- If a string mixes English with Chinese, Japanese, Korean or Russian words, keep the English and translate those words too. Quoted foreign phrases become English (the meaning, not the original wording). Names of people, companies, brands, shops and places written in Cyrillic, Korean or Japanese are transliterated into Latin letters (\u0422\u041e\u041e \u00ab\u0410\u043a\u041d\u0443\u0440 \u0420\u0438\u0442\u0435\u0439\u043b\u00bb -> AkNur Retail LLP, \u0410\u043b\u043c\u0430\u0442\u044b -> Almaty). Use \u00d8 for a diameter sign.
- Fixed terms in this data: \u534e\u79cb / \u534e\u79cb\u5546\u57ce -> HQChip; \u6a21\u62df marks simulated test data -> "simulated" (never "analog", except in electronics specs such as \u6a21\u62df\u4fe1\u53f7 -> analog signal); \uff08\u534e\u79cb\u00b7\u6a21\u62df\uff09 -> (HQChip \u00b7 simulated); \uff08\u6d4b\u8bd5\uff09 -> (test); \u672c\u4eba\uff08\u6a21\u62df\uff09 -> (simulated owner); \u9700\u6c42\u5355 -> brief; \u91c7\u8d2d\u9879 -> purchase item; \u6253\u6837 -> sampling; \u8ddf\u5355 -> order follow-up; \u9a8c\u8d27 -> inspection; \u5b9a\u91d1 -> deposit; \u5c3e\u6b3e -> balance payment; \u6258\u7ba1 -> escrow; \u8be2\u4ef7 -> request for quote; \u62a5\u4ef7 -> quote.
- The output must contain only Latin-script text: no Chinese, Japanese, Korean or Cyrillic characters and no full-width punctuation. Do not add notes.`;

let spentIn = 0, spentOut = 0;
const cost = () => (spentIn * PRICE_IN + spentOut * PRICE_OUT) / 1e6;
async function ask(strings, attempt = 0) {
  const r = await fetch(BASE + '/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key() },
    body: JSON.stringify({ model: MODEL, temperature: 0.1, response_format: { type: 'json_object' }, thinking: { type: 'disabled' },
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify({ s: strings }) }] }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (attempt < 3 && (r.status >= 500 || r.status === 429)) { await new Promise(s => setTimeout(s, 3000 * (attempt + 1))); return ask(strings, attempt + 1); } throw new Error(`HTTP ${r.status}: ${JSON.stringify(j).slice(0, 300)}`); }
  spentIn += j.usage?.prompt_tokens || 0; spentOut += j.usage?.completion_tokens || 0;
  let out; try { out = JSON.parse(j.choices[0].message.content).t; } catch { out = null; }
  if (!Array.isArray(out) || out.length !== strings.length) {
    if (strings.length > 1 && attempt < 2) { const h = Math.ceil(strings.length / 2); return [...await ask(strings.slice(0, h), attempt + 1), ...await ask(strings.slice(h), attempt + 1)]; }
    throw new Error('Bad reply shape for ' + strings.length + ' strings');
  }
  return out.map(x => String(x ?? ''));
}
function batches(list, maxChars = 1800, maxN = 40) {
  const out = []; let cur = [], n = 0;
  for (const s of list) { const c = s.length; if (cur.length && (n + c > maxChars || cur.length >= maxN)) { out.push(cur); cur = []; n = 0; } cur.push(s); n += c; }
  if (cur.length) out.push(cur); return out;
}
async function translate(list, cap = Infinity, conc = Number(arg("--conc", "6"))) {
  const bs = batches(list); let i = 0, done = 0, left = [];
  const t0 = Date.now();
  async function worker() {
    while (i < bs.length) {
      if (cost() > cap) return;
      const b = bs[i++];
      try {
        const out = await ask(b);
        b.forEach((s, k) => { if (!CJK.test(out[k]) && out[k].trim()) tm[s] = out[k]; else left.push(s); });
      } catch (e) { console.error('  batch failed:', e.message); left.push(...b); }
      done++; if (done % 20 === 0) { saveTm(); process.stdout.write(`  ${done}/${bs.length} batches · ${(cost()).toFixed(2)} CNY · ${Math.round((Date.now() - t0) / 1000)}s\n`); }
    }
  }
  await Promise.all(Array.from({ length: conc }, worker));
  saveTm();
  return left;
}

const all = collect(), todo = all.filter(s => !(s in tm));
const totalChars = todo.reduce((n, s) => n + cjkChars(s), 0);
if (BAD.length) console.log('Not plain JSON (handle by hand):', BAD.join(', '));
if (has('--stats')) { console.log(`${all.length} unique Chinese strings in ${FILES.length} files; ${todo.length} not translated yet (${totalChars} Chinese characters).`); process.exit(0); }
if (has('--left')) { console.log(JSON.stringify(todo, null, 1)); process.exit(0); }   // strings still without a translation, as a JSON list
if (has('--trial')) {
  const frac = Number(arg('--trial', '0.01')), sample = todo.filter(() => Math.random() < frac);
  const sc = sample.reduce((n, s) => n + cjkChars(s), 0);
  const t0 = Date.now();
  const left = await translate(sample);
  const secs = (Date.now() - t0) / 1000, k = totalChars / Math.max(1, sc);
  console.log(`Trial: ${sample.length} strings, ${sc} Chinese characters, ${left.length} came back with Chinese left in.`);
  console.log(`Tokens: ${spentIn} in, ${spentOut} out -> ${cost().toFixed(3)} CNY at ${PRICE_IN}/${PRICE_OUT} CNY per 1M.`);
  console.log(`Whole job estimate: ${(spentIn * k / 1e6).toFixed(1)}M in, ${(spentOut * k / 1e6).toFixed(1)}M out -> ${(cost() * k).toFixed(1)} CNY, about ${Math.round(secs * k / 60)} min at this speed.`);
  for (const s of sample.slice(0, 8)) console.log('  ', s.slice(0, 60).replace(/\n/g, ' '), '=>', String(tm[s] || '(missing)').slice(0, 80).replace(/\n/g, ' '));
  process.exit(0);
}
if (has('--run')) {
  const cap = Number(arg('--cap', '50'));
  console.log(`Translating ${todo.length} strings (${totalChars} Chinese characters), cap ${cap} CNY…`);
  let left = await translate(todo, cap);
  if (left.length && cost() <= cap) { console.log(`Retrying ${left.length} one by one…`); left = await translate([...new Set(left)].filter(s => !(s in tm)), cap, 4); }
  console.log(`Done. Spent about ${cost().toFixed(2)} CNY (${spentIn} in / ${spentOut} out tokens). ${all.filter(s => !(s in tm)).length} strings still untranslated.`);
  process.exit(0);
}
if (has('--apply')) {
  const miss = all.filter(s => !(s in tm));
  if (miss.length && !has('--force')) { console.log(`${miss.length} strings have no translation yet; run --run first (or --force to leave them).`); process.exit(1); }
  for (const f of FILES) {
    if (BAD.includes(f)) continue;
    const p = path.join(ROOT, f), raw = fs.readFileSync(p, 'utf8'), j = JSON.parse(raw);
    const out = walk(j, s => (CJK.test(s) && tm[s] ? tm[s] : s));
    const indent = /^\{\n( +)/.exec(raw)?.[1]?.length ?? (raw.includes('\n  "') ? 2 : 0);
    fs.writeFileSync(p, JSON.stringify(out, null, indent || undefined) + (raw.endsWith('\n') ? '\n' : ''));
  }
  console.log(`Rewrote ${FILES.length} files.`);
}
