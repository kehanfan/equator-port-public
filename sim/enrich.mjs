#!/usr/bin/env node
// Give the simulated personas a complete set of materials.
//   node --no-warnings sim/enrich.mjs buyers    For each buyer: brief shape, stage, answer sheet (section by section per the checklist in packs.mjs, each item tagged with its source), the body of the materials they bring, gaps, pitfalls → sim/packs.json
//   node --no-warnings sim/enrich.mjs sellers   For each supplier: development capability, quote / make a sample / what the buyer must provide to place an order, what they cannot make, development cost → sim/caps.json
//   Optional: --par 8 --batch 3 --limit N --ids b001,b002 --force
// Existing entries that still match are skipped (if the buyer changed their opening line or product, it is redone); if it breaks, it can resume where it left off.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.env.AGENT_DATA = process.env.AGENT_DATA || path.join(HERE, '.gen-data');
const { complete } = await import(path.join(HERE, '..', 'server', 'llm.js'));
const { FORMS, SOURCES, STAGES, formOf, stageHint, CAP_FIELDS, packHash } = await import(path.join(HERE, 'packs.mjs'));
const { CATEGORIES } = await import(path.join(HERE, 'slots.mjs'));
const CAT = Object.fromEntries(CATEGORIES.map(c => [c.key, c]));

const args = process.argv.slice(2);
const what = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const PAR = Number(opt('par', 8)), FORCE = args.includes('--force');
const IDS = (opt('ids', '') || '').split(',').filter(Boolean);
const load = (f, d) => fs.existsSync(path.join(HERE, f)) ? JSON.parse(fs.readFileSync(path.join(HERE, f), 'utf8')) : d;
const SRC = SOURCES.map(s => s[0]);

function parseJSON(raw, open = '{', close = '}') {
  const s = String(raw || '').replace(/```(?:json)?/g, '');
  const i = s.indexOf(open), j = s.lastIndexOf(close);
  if (i < 0 || j <= i) throw new Error('No JSON');
  return JSON.parse(s.slice(i, j + 1));
}

// ───────── Buyer ─────────
const PACK_SYS = `You are testing a cross-border B2B sourcing platform. You are given a simulated buyer profile. Your job is to fill in the complete set of information needed to actually close this deal, along with where each piece of information currently lives. The platform’s agent will talk to the buyer, and we will use this answer sheet to measure how much the platform has filled in.
To write:
1. form: product form. Use the one given by default; if what they want clearly belongs to a different form (e.g. a smart pet feeder in pet supplies is hardware), change it to the correct one, choosing from these: ${Object.entries(FORMS).map(([k, f]) => `${k}=${f.zh}`).join(', ')}.
2. stage: stage, can only be ${STAGES.join(' / ')}.
3. complete: the answer sheet. Write section by section according to the checklist given to you (copy the section names verbatim), 3–8 items per section, each item {"k":project,"v":specific value,"src":Source}.
   v should look real: numbers with units, standards with their code, colors with color codes, chips with platform model and tier (e.g. ‘BT 5.3 dual-mode, JieLi / Bluetrum tier plan”), and list the price in USD.
   src can only be: ${SOURCES.map(s => `‘${s[0]}”${s[1]}`).join(';')}.
   the v in ‘to decide’ was written as ‘A’ / B / C; once it’s explained, he’ll pick X because…”. For the “he doesn’t know” v, write a reasonable industry recommendation and explain why.
   The mix should match their stage and experience: people with only an idea are mostly ‘he doesn’t know’ and ‘needs to decide’; teams that come with specs mostly ‘bring’ things, but there are always gaps and errors; people already running production often ‘bring’ things (old PI, inspection reports) and ‘only tell when asked’ (pitfalls at the old factory).
   Write one for sections that are on the list but not actually needed for this order {"k":"N/A","v":"Reason","src":"N/A"}.
4. brings: each item of material he brings (mapped one-to-one with materials; you may split it into several items).{"kind","name":File name,"content":Body,"flaws":[]}.
   For documents (spec sheets, PRDs, BOMs, tech packs, formula sheets, PIs, POs, inspection reports, packing lists, SKU lists, JSON), write real body content: headers, item numbers, units, tables separated by vertical bars, in the language they would use (English if that is the industry norm), 300–1500 words per document.
   Image / Video / Link / Use voice to name the file and either ‘Visual description:’ (precise enough to recreate later, including angle, background, and annotation text) or ‘Transcript:’.
   flaws: what is missing, contradictory, or wrong in this material (used to test whether the platform can spot it). At least one per item, written specifically.
5. gaps:{"quote":[],"sample":[],"order":[]}——2–6 items each on what is still missing before quoting, sampling, and bulk production.
6. traps: the pitfalls in this deal, one sentence each (unworkable specs, conflicting certifications across markets, budget vs. specs mismatch, IP infringement, impossible lead times, batteries by air, child safety, etc.).
Everything must match the profile (need, hidden, twist, opening, materials, experience). Numbers must reflect real 2026 market rates. For people, companies, and brands, use only the fictional names in the profile; do not write trademarks of real brands (benchmark competitors can be written as “a leading brand’s entry-level model”).
Output only one JSON object:{"id","form","stage","complete":[{"sec","items":[{"k","v","src"}]}],"brings":[{"kind","name","content","flaws":[]}],"gaps":{"quote":[],"sample":[],"order":[]},"traps":[]}`;

function buyerInput(b) {
  const f = formOf(b);
  const keep = ['id', 'type_zh', 'role', 'country', 'city', 'lang', 'materials', 'twist', 'experience', 'persona', 'person', 'company', 'need', 'opening', 'hidden', 'decision', 'pain_points', 'expected_friction'];
  const p = Object.fromEntries(keep.map(k => [k, b[k]]));
  p.category = CAT[b.category]?.zh || b.category;
  return `Profile:\n${JSON.stringify(p)}\n\nDefault form: ${f}(${FORMS[f].zh}: ${FORMS[f].what})\nStage prompt: ${stageHint(b)}\n\nFull checklist for this form (section name — what this section must cover):\n${FORMS[f].secs.map(([s, d]) => `- ${s} —— ${d}`).join('\n')}\n\nOutput only the JSON object.`;
}

function checkPack(b, p) {
  if (!p || p.id !== b.id) throw new Error('id does not match');
  if (!FORMS[p.form]) p.form = formOf(b);
  if (!STAGES.includes(p.stage)) p.stage = STAGES.find(s => String(p.stage || '').includes(s)) || 'Concept is settled';
  if (!Array.isArray(p.complete) || p.complete.length < 5) throw new Error('Answer sheet is too short');
  let n = 0;
  for (const s of p.complete) { s.items = (s.items || []).filter(i => i && i.k); for (const i of s.items) { if (!SRC.includes(i.src)) i.src = /Unknown/.test(i.src) ? 'He doesn’t know' : /Decide|Choose/.test(i.src) ? 'To decide' : /Materials|Bring/.test(i.src) ? 'Bring' : 'Only says when asked'; i.v = typeof i.v === 'string' ? i.v : JSON.stringify(i.v); n++; } }
  if (n < 25) throw new Error(`Answer sheet only has ${n} items`);
  if (!Array.isArray(p.brings) || !p.brings.length) throw new Error('No materials');
  p.gaps = p.gaps || { quote: [], sample: [], order: [] };
  p.traps = p.traps || [];
  return p;
}

async function packOne(b) {
  for (let a = 0; a < 3; a++) {
    try {
      const m = await complete({ who: 'sim-pack', messages: [{ role: 'system', content: PACK_SYS }, { role: 'user', content: buyerInput(b) }], temperature: 0.7, timeout: 420000, maxTokens: 32000, json: true });
      return { ...checkPack(b, parseJSON(m.content)), hash: packHash(b), at: new Date().toISOString() };
    } catch (e) { console.error(`  Retry ${b.id}(${String(e.message).slice(0, 80)})`); }
  }
  return null;
}

// ───────── Supplier ─────────
const sellerForm = (s) => s.kind === 'service' ? 'service' : (Object.entries(FORMS).find(([, f]) => f.cats.includes(s.category)) || ['hard_goods'])[0];
const CAP_SYS = `You are testing a cross-border B2B sourcing platform. You are given profiles of several simulated suppliers; for each, fill in “development capability” and “what the buyer must provide” so the platform can test: whether the buyer’s brief is complete, whether this supplier can actually do it, and how much development will cost.
What to write (for each supplier):
- dev: development capability, written item by item according to the form points you are given as an object (keys use short Chinese words), must be specific: headcount, equipment model/level, cost range (USD), days. Must be consistent with its type, scale, and flaws (for a trading company, clearly state it has no R&D of its own and relies on which factory; if a small factory has weak R&D, write it as weak).
- quote_needs: to quote, what the buyer must provide (6–12 items, written according to what a real factory in this category would ask, specific to the level of “battery capacity and cell brand requirements” and “fabric weight and composition”).
- sample_needs: what else is needed to make a sample (3–6 items).
- order_needs: what must be finalized before placing a bulk order (3–6 items).
- nre: list of development and one-time fees [{"item","price","days","owner":"tooling / who owns the design"}](service provider writes []).
- cannot: what it clearly cannot or will not do (2–5 items, e.g. ‘no orders with lithium batteries’, ‘not for children under 3’, ‘no UL certification handling’).
- asks_first: the first thing it will ask the buyer in a conversation (in the tone and language of its contact person).
output only a JSON array, in the order given, one per {"id","dev":{},"quote_needs":[],"sample_needs":[],"order_needs":[],"nre":[],"cannot":[],"asks_first"}.`;

function sellerInput(list) {
  return list.map(s => {
    const f = sellerForm(s);
    const keep = { id: s.id, name: s.short || s.name, kind: s.kind, category: s.category_zh || s.service_zh, city: s.city, country: s.country, type: s.type, size: s.size, staff: s.staff, capacity: s.capacity, strength: s.strength, quirk: s.quirk, weaknesses: s.weaknesses, contact: s.contact?.name + ' · ' + (s.contact?.languages || []).join('/'),
      products: (s.products || []).map(p => ({ sku: p.sku, name: p.name, spec: p.spec, material: p.material, custom: p.custom, certs: p.certs })), services: (s.services || []).map(p => p.name), certs: (s.certs || []).map(c => c.name || c), sample_policy: s.sample_policy };
    return `### ${s.id}\n${JSON.stringify(keep)}\n form: ${FORMS[f].zh}; key development capabilities: ${CAP_FIELDS[f]}\n full list on the buyer side: ${FORMS[f].secs.map(x => x[0]).join(', ')}`;
  }).join('\n\n');
}

async function capBatch(list) {
  for (let a = 0; a < 3; a++) {
    try {
      const m = await complete({ who: 'sim-cap', messages: [{ role: 'system', content: CAP_SYS }, { role: 'user', content: sellerInput(list) + '\n\n output only a JSON array.' }], temperature: 0.6, timeout: 300000 });
      const arr = parseJSON(m.content, '[', ']');
      const by = Object.fromEntries(arr.map(x => [x.id, x]));
      const out = list.map(s => by[s.id] && Array.isArray(by[s.id].quote_needs) && by[s.id].quote_needs.length >= 4 ? { ...by[s.id], form: sellerForm(s), at: new Date().toISOString() } : null);
      if (out.some(x => !x)) throw new Error(`only replied ${out.filter(Boolean).length}/${list.length}`);
      return out;
    } catch (e) { console.error(`  Retry ${list[0].id}…(${String(e.message).slice(0, 80)})`); }
  }
  return [];
}

// ───────── run ─────────
const OUT = what === 'buyers' ? 'packs.json' : what === 'sellers' ? 'caps.json' : null;
if (!OUT) { console.log('usage: node sim/enrich.mjs buyers|sellers'); process.exit(1); }
const store = FORCE ? {} : load(OUT, {});
const save = () => fs.writeFileSync(path.join(HERE, OUT), JSON.stringify(store, null, 1));
const t0 = Date.now();

if (what === 'buyers') {
  const buyers = load('buyers.json', []);
  const todo = buyers.filter(b => (!IDS.length || IDS.includes(b.id)) && (FORCE || IDS.length || store[b.id]?.hash !== packHash(b))).slice(0, Number(opt('limit', 1e9)));
  console.log(`buyer spec pack: total ${buyers.length}, needs to do ${todo.length}(concurrency ${PAR})`);
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: PAR }, async () => {
    while (next < todo.length) {
      const b = todo[next++];
      const p = await packOne(b);
      if (p) { store[b.id] = p; save(); }
      done++;
      console.log(`  ${b.id} ${p ? `done (${p.form}·${p.stage}·${p.complete.reduce((n, s) => n + s.items.length, 0)} items · ${p.brings.length} documents)` : 'failed'}(${done}/${todo.length}, ${Math.round((Date.now() - t0) / 1000)}s)`);
    }
  }));
} else {
  const sellers = load('sellers.json', []);
  const BATCH = Number(opt('batch', 3));
  const todo = sellers.filter(s => (!IDS.length || IDS.includes(s.id)) && (FORCE || IDS.length || !store[s.id])).slice(0, Number(opt('limit', 1e9)));
  const batches = []; for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
  console.log(`supplier capabilities: total ${sellers.length}, needs to do ${todo.length}(${batches.length} batches, concurrency ${PAR})`);
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: PAR }, async () => {
    while (next < batches.length) {
      const b = batches[next++];
      const got = await capBatch(b);
      for (const g of got) store[g.id] = g;
      if (got.length) save();
      done += b.length;
      console.log(`  ${b[0].id}–${b[b.length - 1].id} ${got.length ? 'done' : 'failed'}(${done}/${todo.length}, ${Math.round((Date.now() - t0) / 1000)}s)`);
    }
  }));
}
console.log(`completed → ${OUT}(${Object.keys(store).length}  items)`);
