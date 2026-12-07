#!/usr/bin/env node
// Drafting test: pick real cases with reference images from the eight brief types, actually run the design studio (renderings, → three-view drawings → 3D → spec sheets), and keep the results for people to review and score.
//   AGENT_LLM=ark node --no-warnings sim/studio-test.mjs [--only b017,b022] [--no3d]
// output: sim/studio-runs/<Case>/result.json (drafts, time spent, cost, and errors for each step), files in sim/.studio-data/files/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.env.AGENT_DATA ||= path.join(HERE, '.studio-data');
fs.mkdirSync(process.env.AGENT_DATA, { recursive: true });
const S = path.join(HERE, '..', 'server');
const { run, rid, now } = await import(path.join(S, 'db.js'));
const store = await import(path.join(S, 'store.js'));
const { readItem } = await import(path.join(S, 'materials.js'));
const studio = await import(path.join(S, 'studio.js'));
const { complete } = await import(path.join(S, 'llm.js'));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const ONLY = (arg('only', '') || '').split(',').filter(Boolean), NO3D = process.argv.includes('--no3d');

const packs = JSON.parse(fs.readFileSync(path.join(HERE, 'packs.json'), 'utf8'));
const buyers = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(HERE, 'buyers.json'), 'utf8')).map(b => [b.id, b]));
// For each case: what needs to be produced (at least one of each of the eight types; 3D only for physical products)
const CASES = [
  { id: 'b017', steps: ['render', 'turnaround', '3d', 'spec'] },          // Soft goods: plush cloud (competitor images only)
  { id: 'b003', steps: ['render', 'packaging', 'spec'] },                  // Molded item: character thermos (character image + brief PDF)
  { id: 'b022', steps: ['render', 'exploded', '3d', 'spec'] },            // Hardware: milk frother (breadboard photo)
  { id: 'b024', steps: ['render', 'turnaround', '3d', 'spec'] },          // Hardware: magnetic power bank
  { id: 'b055', steps: ['colorways', 'spec'] },                            // Furniture: with specs and STEP
  { id: 'b097', steps: ['turnaround', '3d', 'spec'] },                    // Crafts: jewelry made from physical samples
  { id: 'b052', steps: ['packaging', 'spec'] },                            // Formulation: skincare OEM
  { id: 'b002', steps: ['flat', 'spec'] },                                 // Apparel: three capsule collections (ideas only)
].filter(c => !ONLY.length || ONLY.includes(c.id));

const OUT = path.join(HERE, 'studio-runs');
const user = rid('u'); run('INSERT INTO users(id,name,created_at) VALUES(?,?,?)', user, 'Drafting test run', now());

async function promptFor(pj, kind, readings) {
  // Same as the agent: write draft prompts based on the image reading results and the brief (clearly state what the item is, do not substitute something else)
  const m = await complete({ who: 'studio-test', temperature: 0.2, maxTokens: 800, messages: [
    { role: 'system', content: 'You are writing a prompt (in Chinese, within 120 characters) for the image generation model: clearly state what the item is, its shape, material, color, key details, and sense of scale; write exactly what is in the reference image, do not substitute something else; output only the prompt.' },
    { role: 'user', content: `Total: ${kind}\nProject: ${pj.title}\nBrief: ${pj.summary}\nRead from the reference image: ${readings.slice(0, 1600)}` }] });
  return String(m.content || '').trim();
}

for (const c of CASES) {
  const b = buyers[c.id], pk = packs[c.id];
  const dir = path.join(OUT, c.id); fs.mkdirSync(dir, { recursive: true });
  const res = { id: c.id, form: pk?.form, stage: pk?.stage, product: b.need?.product || '', steps: [] };
  const pj = store.newProject(user);
  store.saveProject(pj.id, { title: (b.need?.product || b.id).slice(0, 40), summary: [b.need?.product, ...(pk?.complete || []).flatMap(s => s.items.filter(i => ['Bring', 'open'].includes(i.src)).map(i => `${i.k}: ${i.v}`))].join(';').slice(0, 1800), category: b.category || 'general', lang: 'zh' });
  // Images and files the buyer brought
  const adir = path.join(HERE, 'assets', c.id);
  const its = [];
  for (const f of fs.existsSync(adir) ? fs.readdirSync(adir).filter(x => /\.(jpe?g|png|pdf|csv|txt)$/i.test(x)).slice(0, 6) : []) {
    const sf = store.saveFile(pj.id, f, fs.readFileSync(path.join(adir, f)));
    const it = store.addItem(pj.id, { kind: store.kindOf(f), author: 'owner', name: sf.name, path: sf.path, mime: sf.mime, size: sf.size });
    await readItem(it, sf.path); its.push(store.item(it.id));
  }
  const readings = its.map(i => `[${i.name}]${i.reading}`).join('\n');
  const imgs = its.filter(i => i.kind === 'image').map(i => i.id);
  let render = null;
  for (const st of c.steps) {
    const t0 = Date.now(), row = { step: st };
    try {
      if (st === '3d') {
        if (NO3D) { row.skip = true; res.steps.push(row); continue; }
        const from = render || store.itemsOf(pj.id).filter(i => i.kind === 'generated').slice(-1)[0];
        if (!from) throw new Error('No image? We can generate a 3D model');
        const it = await studio.make3d(pj.id, { from_item_id: from.id, size_mm: 200 });
        row.item = it.id; row.file = it.path; row.stl = it.meta.stl; row.bbox = it.meta.bbox; row.tris = it.meta.tris; row.price = 2.4;
      } else if (st === 'spec') {
        for (const i of store.itemsOf(pj.id).filter(i => i.status === 'draft')) studio.review(pj.id, i.id, 'accept');   // In the live test, assume they have clicked Use this one for everything
        const it = await studio.makeSpec(pj.id, {});
        row.item = it.id; row.file = it.path; row.pages = it.meta.pages;
        row.gaps = JSON.parse(fs.readFileSync(it.meta.json, 'utf8')).gaps;
      } else {
        const prompt = await promptFor(store.project(pj.id), st, readings);
        const refs = st === 'turnaround' || st === 'exploded' || st === 'colorways' || st === 'packaging' ? (render ? [render.id] : imgs.slice(0, 2)) : imgs.slice(0, 2);
        const it = await studio.design(pj.id, { kind: st, prompt, ref_item_ids: refs });
        row.item = it.id; row.file = it.path; row.prompt = prompt; row.refs = refs.length; row.price = it.meta.price;
        if (st === 'render') render = it;
      }
    } catch (e) { row.error = String(e.message).slice(0, 200); }
    row.secs = Math.round((Date.now() - t0) / 1000);
    res.steps.push(row);
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(res, null, 1));
    console.log(c.id, st, row.error ? '✗ ' + row.error : '✓', row.secs + 's');
  }
}
console.log('Done');
process.exit(0);
