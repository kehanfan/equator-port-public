#!/usr/bin/env node
// Every entry goes through the same brief first (12-04 user: "what even is the sample thing? Isn't it the same as the brief flow?" "Factory visits too: get the brief clear first").
// The rules tested:
//   coming in from "Sample tender" or "Factory visit" = opening a project with an entry marker; the old endpoints without a project are refused;
//   nothing goes out before sign-off; what goes out is the signed version, without budget / target price;
//   results come back to the same project: a system message with a button, progress in the project view, the picked factory added and ticked as a candidate on the main factory line;
//   the visit question list includes the items the brief leaves to the factory; before a pick the agent cannot match or send RFQs by itself (trackBlock).
// No model calls (AGENT_NO_LLM=1), its own data folder, port 4393.
//   node --no-warnings tools/brief-first-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'eq-brief-first-'));
const PORT = 4393, BASE = `http://127.0.0.1:${PORT}`;
process.env.AGENT_DATA = DATA; process.env.AGENT_NO_LLM = '1'; process.env.AGENT_NETWORK_EXTRA = 'off';
const env = { ...process.env, PORT: String(PORT), AGENT_TICK_MS: '600000' };
const srv = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server', 'main.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 100; i++) { try { await fetch(BASE + '/'); break; } catch { await sleep(200); } }

function client() {
  const jar = {};
  const call = async (method, p, body) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let payload; if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = 'application/json'; }
    let r; try { r = await fetch(BASE + p, { method, headers: h, body: payload }); } catch { r = await fetch(BASE + p, { method, headers: h, body: payload }); }
    for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const [k, v] = kv.split('='); jar[k] = v; }
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { status: r.status, body: j };
  };
  return { get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b), jar };
}
let n = 0, failed = 0;
async function step(name, fn) { n++; try { await fn(); console.log(`  ✓ ${String(n).padStart(2)} ${name}`); } catch (e) { failed++; console.log(`  ✗ ${String(n).padStart(2)} ${name}\n       ${e.message}`); } }
const ok = (c, m) => { if (!c) throw new Error(m); };
const J = (x) => JSON.stringify(x).slice(0, 300);

// Platform internals (same data folder)
const { one } = await import(path.join(ROOT, 'server', 'db.js'));
const { project, saveProject } = await import(path.join(ROOT, 'server', 'store.js'));
const { trackBlock } = await import(path.join(ROOT, 'server', 'brains', 'buyer.js'));

// A fully confirmed brief: with one private item (target price) and one left to the factory
const F = (key, label, value, extra = {}) => ({ key, label, value, state: 'known', src: 'user', confirmed: true, ...extra });
function fillBrief(pid, { category, title, product, material, hand, handLabel }) {
  saveProject(pid, {
    category, title,
    fields: {
      product: F('product', 'What it is', product),
      material: F('material', 'Material', material),
      quantity: F('quantity', 'Quantity', '3000 pcs'),
      market: F('market', 'Market', 'Germany'),
      target_price: F('target_price', 'Target unit price / budget', 'USD 3.85'),
      [hand]: F(hand, handLabel, '', { state: 'handoff', to: 'factory', src: 'agent' }),
    },
    lines: [{ id: 'l1', title, qty: 3000, unit: 'pcs', kind: 'goods', status: 'confirmed' }],
  });
}

const A = client();
let pS, pV, sr, vt, pickI, pickParty;
console.log(`Brief-first test (${BASE}, data ${DATA})`);

await step('Sample tender entry: the project carries the entry marker and the view has empty progress', async () => {
  ok((await A.get('/api/me')).status === 200, 'No account');
  const r = await A.post('/api/projects', { track: 'samples' });
  ok(r.status === 200 && r.body.id, J(r));
  pS = r.body.id;
  const v = await A.get('/api/projects/' + pS);
  ok(v.body.project?.track === 'samples', 'Entry not recorded: ' + v.body.project?.track);
  ok(Array.isArray(v.body.links?.samples) && v.body.links.samples.length === 0, 'No links in the view: ' + J(v.body.links));
  ok((await A.post('/api/projects', { track: 'hack' })).status === 200 && project((await A.get('/api/me')).body.projects[0].id).track === '', 'An unknown entry was recorded');
});

await step('The old endpoints without a project are refused: POST /api/samples and /api/visits both return brief_first', async () => {
  const a = await A.post('/api/samples', { title: 'Vacuum flask', detail: '304 stainless steel 500ml vacuum flask, printed logo, colour box, selling in Germany' });
  ok(a.status === 400 && a.body.error === 'brief_first', J(a));
  const b = await A.post('/api/visits', { city: 'Shenzhen', start: '2026-12-08', end: '2026-12-10', need: 'Bluetooth speaker', picks: [] });
  ok(b.status === 400 && b.body.error === 'brief_first', J(b));
});

await step('Nothing goes out before sign-off: starting a sample tender is blocked with brief_not_signed', async () => {
  const r = await A.post(`/api/projects/${pS}/samples`, { samples_per: 2 });
  ok(r.status === 400 && r.body.error === 'brief_not_signed', J(r));
  ok(/ask factories for sample quotes/.test(r.body.message || ''), 'The hint does not say what becomes possible after sign-off: ' + r.body.message);
  ok(trackBlock(project(pS)), 'Before sign-off the agent should be blocked from sending RFQs by itself');
});

await step('Write a fully confirmed brief and sign it off through the API; the sign-off message says the next step is "Start a sample tender"', async () => {
  fillBrief(pS, { category: 'vacuum_flask', title: '500ml stainless steel vacuum flask', product: '500ml stainless steel vacuum flask, straight body, laser logo', material: '304 stainless steel', hand: 'packaging', handLabel: 'Retail packaging' });
  const r = await A.post(`/api/projects/${pS}/signoff`, {});
  ok(r.status === 200 && r.body.v === 1, 'Sign-off failed: ' + J(r));
  const v = await A.get('/api/projects/' + pS);
  ok(v.body.chat.some(m => m.role === 'system' && /Start a sample tender/.test(m.text)), 'The sign-off message does not give the next step for the entry');
});

await step('Start a sample tender: sent from the signed version, no target price, items left to the factory written as "Please quote these too"', async () => {
  const r = await A.post(`/api/projects/${pS}/samples`, { samples_per: 2, budget: '80' });
  ok(r.status === 200 && r.body.id, J(r));
  sr = r.body;
  ok(sr.bids.length >= 1, 'No factory invited: ' + J(sr.bids));
  ok(sr.req.project_id === pS && sr.req.brief_v === 1, 'Which project and version is not recorded: ' + J(sr.req));
  ok(!/3\.85/.test(sr.req.detail) && !sr.req.brief.some(x => x.key === 'target_price'), 'The target price went out: ' + sr.req.detail);
  ok(/Please quote these too: Retail packaging/.test(sr.req.detail), 'Items left to the factory are missing: ' + sr.req.detail);
  ok(sr.req.category === 'vacuum_flask', 'The project\'s category was not used for matching: ' + sr.req.category);
});

await step('Results come back to the same project: a system message with a button, the tender in the view; tapping again does not open a second one', async () => {
  const v = await A.get('/api/projects/' + pS);
  ok(v.body.chat.some(m => m.role === 'system' && m.meta?.link?.path === '/samples/' + sr.id), 'No system message with a button in the chat');
  ok(v.body.links.samples.length === 1 && v.body.links.samples[0].id === sr.id, 'The tender is not in the view: ' + J(v.body.links));
  const again = await A.post(`/api/projects/${pS}/samples`, {});
  ok(again.status === 200 && again.body.existed && again.body.id === sr.id, 'Opened another one: ' + J(again.body).slice(0, 120));
  const me = await A.get('/api/me');
  ok(me.body.projects.find(p => p.id === pS)?.signed === 1 && me.body.projects.find(p => p.id === pS)?.track === 'samples', 'My project list lacks the entry and signed version: ' + J(me.body.projects[0]));
});

await step('Pay the sample fee -> review samples -> pick this one: back to the same project, the picked factory added and ticked as a candidate on the main factory line', async () => {
  const b = sr.bids.find(x => x.status === 'bid' && x.party_id);
  ok(b, 'No network factory with a quote: ' + J(sr.bids));
  pickI = b.i; pickParty = b.party_id;
  const p = await A.post(`/api/samples/${sr.id}/pick`, { bids: [pickI] });
  ok(p.status === 200 && p.body.bids[pickI].status === 'shipped', 'Paid but not shipped: ' + J(p.body.bids?.[pickI]));
  const e = await A.post(`/api/samples/${sr.id}/bids/${pickI}/eval`, { scores: { quality: 5, workmanship: 4, match: 4, packaging: 3 }, notes: 'Good workmanship, clear logo' });
  ok(e.status === 200, J(e));
  ok(trackBlock(project(pS)), 'The agent can send RFQs before a pick');
  const w = await A.post(`/api/samples/${sr.id}/bids/${pickI}/award`, {});
  ok(w.status === 200 && w.body.project_id === pS, 'Did not come back to the same project: ' + J(w.body));
  const v = await A.get('/api/projects/' + pS);
  ok(v.body.chat.some(m => m.role === 'owner' && m.meta?.from_samples?.id === sr.id && /brief v1/.test(m.text)), 'The pick sentence is not in the chat');
  const m = one('SELECT * FROM matches WHERE project_id=? AND mkey=? AND party_id=?', pS, 'l1', pickParty);
  ok(m && m.selected === 1 && m.recommended === 1 && m.state === 'candidate', 'The picked factory is not a candidate: ' + J(m));
  ok(v.body.links.samples[0].status === 'awarded' && v.body.links.samples[0].won, 'Progress does not say who was picked: ' + J(v.body.links.samples[0]));
  ok(trackBlock(project(pS)) === '', 'The agent is still blocked after the pick');
  ok(one('SELECT COUNT(*) n FROM projects WHERE user_id=(SELECT user_id FROM projects WHERE id=?)', pS).n === 2, 'Opened another project');
});

await step('Factory visit entry: cannot plan before sign-off; after sign-off, factories on the way are suggested from the brief', async () => {
  pV = (await A.post('/api/projects', { track: 'visit' })).body.id;
  ok(project(pV).track === 'visit', 'Entry not recorded');
  const r0 = await A.post(`/api/projects/${pV}/visit/recommend`, { city: 'Shenzhen', start: '2026-12-08', end: '2026-12-10' });
  ok(r0.status === 400 && r0.body.error === 'brief_not_signed', 'Could plan without sign-off: ' + J(r0));
  fillBrief(pV, { category: 'electronics', title: 'Bluetooth speaker', product: 'Portable Bluetooth speaker, 10W, waterproof IPX5', material: 'ABS housing + silicone', hand: 'certs', handLabel: 'Certifications and testing' });
  ok((await A.post(`/api/projects/${pV}/signoff`, {})).status === 200, 'Sign-off failed');
  const r = await A.post(`/api/projects/${pV}/visit/recommend`, { city: 'Shenzhen', start: '2026-12-08', end: '2026-12-10' });
  ok(r.status === 200 && r.body.items.length >= 1 && r.body.brief_v === 1, 'No factory suggested: ' + J(r.body));
  const v = await A.post(`/api/projects/${pV}/visit`, { city: 'Shenzhen', start: '2026-12-08', end: '2026-12-10', people: 2, lang: 'zh', translator: true, car: true, picks: r.body.items.map(x => x.id) });
  ok(v.status === 200 && v.body.req.project_id === pV && v.body.req.brief_v === 1, 'The trip does not record its project: ' + J(v.body.req));
  vt = v.body;
});

await step('Visit question list: first the items the brief leaves to the factory, then checks against the brief', async () => {
  ok(/Left to the factory in your brief: Certifications/.test(vt.questions[0]?.en || ''), 'The first item is not the one left to the factory: ' + J(vt.questions[0]));
  ok(vt.questions.some(q => /Check against your brief: Product/.test(q.en)), 'No check-against-the-brief question');
  ok(!vt.questions.some(q => /3\.85/.test(q.en)), 'The target price got into the question list');
  const pj = await A.get('/api/projects/' + pV);
  ok(pj.body.chat.some(m => m.meta?.link?.path === '/visit/' + vt.id), 'The project chat has no trip button');
  ok(pj.body.links.visits.length === 1, 'The visit is not in the view');
});

await step('Liked on site -> back to the same project to ask them to quote; only then can the agent send RFQs', async () => {
  const s = vt.stops.find(x => x.status === 'confirmed' && x.party_id);
  ok(s, 'No booked network factory: ' + J(vt.stops));
  const rec = await A.post(`/api/visits/${vt.id}/stops/${s.i}/record`, { scores: { capacity: 4, quality: 4, fit: 5, communication: 4 }, notes: 'Clean workshop, making speakers for European clients', decision: 'interested' });
  ok(rec.status === 200, J(rec));
  ok(trackBlock(project(pV)), 'The agent can send RFQs before "liked" is tapped');
  const q = await A.post(`/api/visits/${vt.id}/stops/${s.i}/inquire`, {});
  ok(q.status === 200 && q.body.project_id === pV, 'Did not come back to the same project: ' + J(q.body));
  const v = await A.get('/api/projects/' + pV);
  ok(v.body.chat.some(m => m.role === 'owner' && m.meta?.from_visit?.id === vt.id), 'The liked sentence is not in the chat');
  const m = one('SELECT * FROM matches WHERE project_id=? AND mkey=? AND party_id=?', pV, 'l1', s.party_id);
  ok(m && m.selected === 1, 'The liked factory is not a candidate: ' + J(m));
  ok(trackBlock(project(pV)) === '', 'The agent is still blocked after the like');
});

await step('Switch to direct quotes: entry cleared, the agent no longer blocked', async () => {
  const p2 = (await A.post('/api/projects', { track: 'samples' })).body.id;
  ok(trackBlock(project(p2)), 'Should be blocked first');
  const r = await A.post(`/api/projects/${p2}/track`, { track: '' });
  ok(r.status === 200 && project(p2).track === '' && trackBlock(project(p2)) === '', J(r));
  ok((await A.post(`/api/projects/${p2}/track`, { track: 'x' })).status === 400, 'An unknown entry was accepted');
});

srv.kill('SIGTERM');
if (failed) console.log('\nLast lines of the server log:\n' + log.split('\n').slice(-15).join('\n'));
console.log(failed ? `\n${failed} / ${n} checks failed` : `\nAll passed (${n} checks)`);
try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { }
process.exit(failed ? 1 : 0);
