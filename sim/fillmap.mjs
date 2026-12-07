#!/usr/bin/env node
// fill map: in the answer sheets of 200 simulated buyers, for every item marked ‘they don’t know’ (and every item still missing at each gate), decide one by one who should fill it.
//   who = ai (model outputs it directly; the boss can decide on seeing it)/ ai_expert (model drafts it; a specialist must verify)/ factory (provided when the factory quotes or proposes a solution)/
//         service (needs a person or service provider: physical item, on-site, signature, inspection, etc.)/ source (needs sourcing: factory, material, part, testing lab, designer)/ owner (only the boss can decide)
//   AGENT_LLM=ark node --no-warnings sim/fillmap.mjs [--par 3] [--limit 0]
// output: sim/fillmap.json (the judgment for each item), sim/fillmap.sum.json (summary by form × section × who fills it). Resume: already judged items are skipped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.env.AGENT_DATA ||= path.join(HERE, '.fillmap-data');
fs.mkdirSync(process.env.AGENT_DATA, { recursive: true });
const { complete } = await import(path.join(HERE, '..', 'server', 'llm.js'));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const PAR = Number(arg('par', 3)), LIMIT = Number(arg('limit', 0));

const packs = JSON.parse(fs.readFileSync(path.join(HERE, 'packs.json'), 'utf8'));
const OUT = path.join(HERE, 'fillmap.json');
const done = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};

// items to judge
const rows = [];
for (const [bid, p] of Object.entries(packs)) {
  for (const s of p.complete || []) for (const it of s.items || []) if (it.src === 'He doesn’t know') rows.push({ id: `${bid}|${s.sec}|${it.k}`, bid, form: p.form, stage: p.stage, sec: s.sec, k: it.k, v: String(it.v || '').slice(0, 220), gate: '' });
  for (const [g, list] of Object.entries(p.gaps || {})) (list || []).forEach((x, i) => rows.push({ id: `${bid}|gate:${g}|${i}`, bid, form: p.form, stage: p.stage, sec: 'gate:' + ({ quote: 'ask for a price', sample: 'make a sample', order: 'Place the order' }[g] || g), k: String(x).split('——')[0].slice(0, 80), v: String(x).slice(0, 220), gate: g }));
}
const todo = rows.filter(r => !done[r.id]).slice(0, LIMIT || undefined);
console.log(`total ${rows.length} items, judged ${Object.keys(done).length}this run judges ${todo.length}`);

const SYS = `you are building a ‘fill map’ for a sourcing platform: a buyer wants to make or buy something, and their answer sheet has an item they don’t know themselves, but it is information or a document required to close the order. Decide who is best suited to fill this item right now.

what the model can do directly now (end of 2026, already tested):
- image generation (Seedream): renderings, multiple angles / Three-view drawing, color scheme, packaging mockup, lifestyle scene, flat garment sketch, exploded view, e-commerce main image.
- 3D (Seed3D): generate an appearance 3D model from a single image (GLB / STL, illustrative level: proportions are right, but not engineering precision, cannot be used for mold making directly).
- Video (Seedance): around 15-second product showcase / ad short film.
- Text model: spec sheet / draft tech pack, draft size chart, draft BOM structure (unit price per part must be provided by the factory), certification checklist and regulatory key points, RFQ, price comparison table, contract / draft NDA, packaging copy and user manual, translation, HS code suggestion, rough cost estimate, risk list, initial DFM checklist.
What models cannot do: physical items (samples, prototypes, coloring, testing, inspection, on-site factory visits), engineering-precision structural design (STEP, wall thickness and draft angle, mold parting and tooling), circuits / PCB / firmware / App development, legal signatures and certification issuance, factory’s real quotes / capacity / Delivery time / tooling fees, physical color comparison.

who can only be:
- ai: model outputs directly, boss can decide after reviewing (no professional verification needed)
- ai_expert: model can output a draft, but it only counts after professional verification (engineer, lawyer, colorist, compliance consultant)
- factory: naturally provided when the factory quotes or proposes a solution (unit price per part, tooling fee, lead time, process feasibility, packaging solution)
- service: requires a person or service provider (testing and certification, factory audit and inspection, sampling and coloring, structural / electronic engineering, photography, freight forwarding and customs clearance, legal)
- source: needs to be sourced externally (suppliers, materials, parts, testing institutions, designers, channels)
- owner: only the boss can decide (budget, quantity, trade-offs, launch time, brand)
tool: ai / write which one when ai_expert: image / 3d / video / text / calc; otherwise write "".
service: service / write the specific party when source (e.g. ‘third-party testing lab’, ‘structural engineer’, ‘3D printing shop’, ‘battery cell supplier’); otherwise write "".
output: what this item finally becomes (e.g. ‘three-view PNG’, ‘size chart in spec sheet PDF’, ‘IPX7 test report’, ‘battery cell spec sheet’, ‘one-sentence decision from the boss’).
note: one-sentence reason, within 20 characters.
Output only JSON:{"r":[{"id":"…","who":"…","tool":"…","service":"…","output":"…","note":"…"}]}, each entry must have all fields.`;

let n = 0, fails = 0;
const save = () => fs.writeFileSync(OUT, JSON.stringify(done, null, 0));
async function batch(list) {
  const user = JSON.stringify(list.map(r => ({ id: r.id, form: r.form, stage: r.stage, section: r.sec, item: r.k, content: r.v })));
  for (let t = 0; t < 3; t++) {
    try {
      const m = await complete({ who: 'fillmap', model: 'brain', json: true, maxTokens: 9000, temperature: 0.1, timeout: 240000, messages: [{ role: 'system', content: SYS }, { role: 'user', content: user }] });
      const raw = String(m.content || ''); let j; try { j = JSON.parse(raw); } catch { j = JSON.parse((raw.match(/\{[\s\S]*\}/) || ['{}'])[0]); }
      let got = 0;
      for (const x of j.r || []) { const r = list.find(y => y.id === x.id); if (!r) continue; done[r.id] = { ...r, who: x.who, tool: x.tool || '', service: x.service || '', output: x.output || '', note: x.note || '' }; got++; }
      n += got; save();
      if (got >= list.length * 0.8) return;
    } catch (e) { fails++; console.error('  batch failed', String(e.message).slice(0, 120)); await new Promise(r => setTimeout(r, 5000)); }
  }
}
const SIZE = 40;
const chunks = []; for (let i = 0; i < todo.length; i += SIZE) chunks.push(todo.slice(i, i + SIZE));
let next = 0;
await Promise.all(Array.from({ length: PAR }, async () => { while (next < chunks.length) { const c = chunks[next++]; await batch(c); process.stdout.write(`\r judged ${n} / ${todo.length}(error ${fails})`); } }));
console.log('');

// summary
const all = Object.values(done);
const sum = { total: all.length, by_who: {}, by_form: {}, by_sec: {}, examples: {} };
for (const r of all) {
  sum.by_who[r.who] = (sum.by_who[r.who] || 0) + 1;
  const f = (sum.by_form[r.form] ||= {}); f[r.who] = (f[r.who] || 0) + 1;
  const s = (sum.by_sec[`${r.form}|${r.sec}`] ||= {}); s[r.who] = (s[r.who] || 0) + 1;
  const e = (sum.examples[r.who] ||= {}); const key = r.tool || r.service || r.output; (e[key] ||= []).length < 6 && e[key].push(`${r.form}·${r.k}`);
}
fs.writeFileSync(path.join(HERE, 'fillmap.sum.json'), JSON.stringify(sum, null, 1));
console.log('who fills it:', sum.by_who);
