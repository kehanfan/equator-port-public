#!/usr/bin/env node
// Hub (/hub) test: no model calls (AGENT_NO_LLM=1), its own data folder, port 4392.
// It tests: all projects in one place; the same item waiting for you across rooms' checklists is grouped; one reply goes to the ticked suppliers
// (Deal Rooms get it directly in your name, inquiry rooms get it relayed by the project's agent, and both leave a line in the project chat); others' conversations cannot be replied to; a plain-text summary.
//   node --no-warnings tools/hub-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'eq-hub-smoke-'));
const PORT = 4392, BASE = `http://127.0.0.1:${PORT}`;
process.env.AGENT_DATA = DATA; process.env.AGENT_NO_LLM = '1';
const srv = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server', 'main.js')], { env: { ...process.env, PORT: String(PORT), AGENT_TICK_MS: '600000', AGENT_NETWORK_EXTRA: 'off' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 100; i++) { try { await fetch(BASE + '/'); break; } catch { await sleep(200); } }

function client() {
  const jar = {};
  const call = async (method, p, body, headers = {}) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers };
    let payload; if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = 'application/json'; }
    const r = await fetch(BASE + p, { method, headers: h, body: payload });
    for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const [k, v] = kv.split('='); jar[k] = v; }
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { status: r.status, body: j };
  };
  return { get: (p, h) => call('GET', p, undefined, h), post: (p, b = {}, h) => call('POST', p, b, h), jar };
}
let n = 0, failed = 0;
async function step(name, fn) { n++; try { await fn(); console.log(`  ✓ ${String(n).padStart(2)} ${name}`); } catch (e) { failed++; console.log(`  ✗ ${String(n).padStart(2)} ${name}\n       ${e.message}`); } }
const ok = (c, m) => { if (!c) throw new Error(m); };

const { all, run, now } = await import(path.join(ROOT, 'server', 'db.js'));
const { saveProject, post, chatOf, msgsOf } = await import(path.join(ROOT, 'server', 'store.js'));

const A = client(), B = client();
console.log(`Hub test (${BASE}, data ${DATA})`);
let pa, pb, th = [];
await step('Set up data: two projects, four factories; three are waiting for your "payment terms", one for "samples", one asked a separate question', async () => {
  await A.get('/api/me'); await B.get('/api/me');
  pa = (await A.post('/api/projects', {})).body.id; pb = (await A.post('/api/projects', {})).body.id;
  ok(pa && pb, 'Projects not created');
  saveProject(pa, { title: 'Vacuum flask' }); saveProject(pb, { title: 'Bluetooth speaker' });
  const fs4 = all(`SELECT id FROM parties WHERE kind='factory' AND categories NOT LIKE '%"components"%' LIMIT 4`).map(r => r.id);
  ok(fs4.length === 4, 'Not enough factories in the network');
  const mk = (pid, party, phase) => { const id = 'th_t' + Math.random().toString(36).slice(2, 8); run('INSERT INTO threads(id,project_id,party_id,line_id,topic,service,status,phase,rstate,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, pid, party, 'l1', '', '', 'open', phase, 'open', now(), now()); return id; };
  th = [mk(pa, fs4[0], 'inquiry'), mk(pa, fs4[1], 'inquiry'), mk(pb, fs4[2], 'deal'), mk(pb, fs4[3], 'inquiry')];
  const ck = (tid, key, seller, waiting) => run('INSERT INTO checklist(thread_id,key,buyer,seller,state,waiting,updated_at) VALUES(?,?,?,?,?,?,?)', tid, key, '', seller, 'open', waiting, now());
  ck(th[0], 'payment', '30% deposit, 70% before shipment', 'buyer'); ck(th[1], 'payment', '50% deposit', 'buyer'); ck(th[2], 'payment', 'T/T 30/70', 'both'); ck(th[1], 'samples', 'Sample fee USD 50, refunded on the bulk order', 'buyer');
  ck(th[0], 'currency', 'USD', ''); // Not waiting for you: should not appear
  post(th[3], 'party', 'Do you want colour boxes or white boxes for the packaging?');
});
await step('Hub overview: both projects are there; payment terms from 3 suppliers grouped and first; samples from 1; 1 separate question', async () => {
  const r = await A.get('/api/hub');
  ok(r.status === 200, JSON.stringify(r.body).slice(0, 200));
  const h = r.body;
  ok(h.counts.projects === 2, 'Wrong number of projects: ' + h.counts.projects);
  ok(h.asks[0]?.key === 'payment' && h.asks[0].rows.length === 3, 'Payment terms not grouped: ' + JSON.stringify(h.asks.map(g => [g.key, g.rows.length])));
  ok(h.asks.some(g => g.key === 'samples' && g.rows.length === 1), 'The samples item is missing');
  ok(!h.asks.some(g => g.key === 'currency'), 'An item not waiting for you was listed');
  ok(h.asks[0].rows.some(r => r.phase === 'deal') && h.asks[0].rows.filter(r => r.phase === 'inquiry').length === 2, 'Cannot tell Deal Room from inquiry');
  ok(h.loose.length === 1 && /colour boxes/.test(h.loose[0].text), 'The separate question is not listed: ' + JSON.stringify(h.loose));
  ok(/Payment terms/.test(h.text) && /3 on/.test(h.text), 'The summary does not mention it: ' + h.text);
});
await step('Plain-text summary (phone, WhatsApp and Claude will read this later); the labels are English', async () => {
  const r = await A.get('/api/hub/digest');
  ok(r.status === 200 && r.body.text.length > 10, JSON.stringify(r.body));
  const e = await A.get('/api/hub?lang=en');
  ok(e.body.asks[0].label === 'Payment terms' && /waiting/.test(e.body.text), 'Wrong English: ' + e.body.asks[0]?.label + ' / ' + e.body.text);
});
await step('One reply to three: the Deal Room one goes in directly in your name; the two inquiries are relayed by the project agents; both project chats keep a line', async () => {
  const g = (await A.get('/api/hub')).body.asks[0];
  const text = 'Payment can be 30% deposit, 70% against B/L copy';
  const r = await A.post('/api/hub/reply', { tids: g.rows.map(x => x.tid), text });
  ok(r.status === 200, JSON.stringify(r.body).slice(0, 300));
  ok(r.body.sent.length === 1 && r.body.sent[0].tid === th[2], 'Direct send is wrong: ' + JSON.stringify(r.body.sent));
  ok(r.body.relayed.length === 2 && r.body.relayed.every(x => [th[0], th[1]].includes(x.tid)), 'Relay is wrong: ' + JSON.stringify(r.body.relayed));
  const dm = msgsOf(th[2]).filter(m => m.sender === 'buyer');
  ok(dm.length && dm[dm.length - 1].text.includes('30% deposit'), 'The Deal Room did not receive it');
  ok(!msgsOf(th[0]).some(m => m.sender === 'buyer'), 'The inquiry room should not bypass the agent and send directly');
  const ca = chatOf(pa).filter(m => m.role === 'owner' && m.meta?.hub);
  ok(ca.length === 1 && ca[0].text.includes(text) && ca[0].meta.hub.threads.length === 2, 'The vacuum flask project chat did not keep the owner\'s words: ' + JSON.stringify(chatOf(pa).slice(-2)));
  ok(chatOf(pb).some(m => m.role === 'system' && m.meta?.hub?.direct), 'The Bluetooth speaker project chat kept no record');
});
await step('Cannot reply to others\' conversations; empty text, nothing ticked, or closed rooms are refused', async () => {
  ok((await B.post('/api/hub/reply', { tids: [th[0]], text: 'Hello' })).status === 404, 'Someone else\'s conversation can be replied to');
  ok((await A.post('/api/hub/reply', { tids: [th[0]], text: '  ' })).status === 400, 'Empty text can be sent');
  ok((await A.post('/api/hub/reply', { tids: [], text: 'Hello' })).status === 400, 'Sent with nothing ticked');
  run(`UPDATE threads SET rstate='closed' WHERE id=?`, th[3]);
  ok((await A.post('/api/hub/reply', { tids: [th[3]], text: 'white boxes' })).status === 400, 'A closed room can still be sent to');
  ok(!(await A.get('/api/hub')).body.loose.length, 'A closed room is still under "asked you separately"');
});
await step('Someone else\'s hub is empty; the /hub page opens', async () => {
  const r = await B.get('/api/hub');
  ok(r.status === 200 && r.body.counts.projects === 0 && !r.body.asks.length, 'Saw someone else\'s things');
  const pg = await fetch(BASE + '/hub');
  ok(pg.status === 200 && /<div id="app"/.test(await pg.text()), 'The page does not open');
});

srv.kill('SIGTERM');
if (failed) console.log(log.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
console.log(failed ? `${failed} steps failed (of ${n})` : `${n} steps all passed`);
process.exit(failed ? 1 : 0);
