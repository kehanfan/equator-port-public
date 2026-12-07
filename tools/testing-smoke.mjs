#!/usr/bin/env node
// The three things for colleagues testing (12-02): feedback (text + attachments, each sees only their own), generate test merchants, and each person's test record in the back office. No model calls, port 4374.
//   node --no-warnings tools/testing-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'eq-agent-testing-'));
const PORT = 4374, BASE = `http://127.0.0.1:${PORT}`;
Object.assign(process.env, { AGENT_DATA: DATA, AGENT_NO_LLM: '1', AGENT_NO_FX: '1', AGENT_NO_PDF: '1' });
const srv = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server', 'main.js')], { env: { ...process.env, PORT: String(PORT), AGENT_TICK_MS: '600000' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 80; i++) { try { await fetch(BASE + '/'); break; } catch { await sleep(200); } }
function client(extra = {}) {
  const jar = { ...extra };
  const call = async (method, p, body, headers = {}) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers };
    let payload; if (Buffer.isBuffer(body)) payload = body; else if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = 'application/json'; }
    const r = await fetch(BASE + p, { method, headers: h, body: payload });
    for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const [k, v] = kv.split('='); jar[k] = v; }
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { status: r.status, body: j, type: r.headers.get('content-type') };
  };
  return { get: (p) => call('GET', p), post: (p, b = {}, h) => call('POST', p, b, h), jar };
}
let n = 0, failed = 0;
async function step(name, fn) { n++; try { await fn(); console.log(`  ✓ ${n} ${name}`); } catch (e) { failed++; console.log(`  ✗ ${n} ${name}\n       ${e.message}`); } }
const ok = (c, m) => { if (!c) throw new Error(m); };
const A = client(), B = client();
await A.get('/api/me'); await B.get('/api/me');
const desk = fs.readFileSync(path.join(DATA, 'desk.token'), 'utf8').trim();
const D = client({ eqd: encodeURIComponent(desk) });
let pid, fid;
console.log(`Colleague testing tools (${BASE})`);

await step('Send feedback: text + page, project and screen attached automatically', async () => {
  pid = (await A.post('/api/projects')).body.id;
  await A.post(`/api/projects/${pid}/say`, { text: 'I want to make 300 canvas bags with a printed logo to sell in Australia' });
  const r = await A.post('/api/feedback', { text: 'Tapping "Start" does nothing', url: `/p/${pid}`, project_id: pid, stage: 'brief', viewport: '820×1000', lang: 'zh' });
  ok(r.status === 200 && r.body.id && r.body.ctx.viewport === '820×1000', JSON.stringify(r.body).slice(0, 200)); fid = r.body.id;
});
await step('Attach an image / a recording: stored as-is and visible to yourself; others cannot see it or attach to it', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  const r = await A.post(`/api/feedback/${fid}/file`, png, { 'x-name': encodeURIComponent('screenshot.png'), 'content-type': 'image/png' });
  ok(r.status === 200 && r.body.files[0].kind === 'image', JSON.stringify(r.body).slice(0, 200));
  const a = await A.post(`/api/feedback/${fid}/file`, Buffer.from('fake-audio'), { 'x-name': encodeURIComponent('recording.webm'), 'content-type': 'audio/webm' });
  ok(a.body.files[1].kind === 'audio', 'The recording was not recognised as audio');
  const mine = (await A.get('/api/feedback/mine')).body.items;
  ok(mine.length === 1 && mine[0].files.length === 2 && mine[0].status === 'new', 'Wrong list for yourself');
  const f = await A.get(mine[0].files[0].url); ok(f.status === 200 && /image\/png/.test(f.type), 'The image cannot be fetched back');
  ok((await B.get('/api/feedback/mine')).body.items.length === 0, 'Someone else\'s list has mine');
  ok((await B.get(mine[0].files[0].url)).status === 404, 'Someone else can see my attachment');
  ok((await B.post(`/api/feedback/${fid}/file`, png, { 'x-name': 'x.png', 'content-type': 'image/png' })).status === 404, 'Someone else can attach files to my feedback');
});
await step('Back office: no entry without the token; with it, all feedback is visible, one reply and "Handled" are visible to the sender', async () => {
  ok((await A.get('/api/desk/feedback')).status === 403, 'The back office opens without the token');
  const all = (await D.get('/api/desk/feedback')).body.items;
  ok(all.length === 1 && all[0].files.length === 2, 'The back office does not show the feedback');
  ok((await D.get(all[0].files[0].url)).status === 200, 'The back office cannot fetch the attachment');
  await D.post(`/api/desk/feedback/${fid}`, { status: 'done', note: 'Fixed, please refresh and try again' });
  const mine = (await A.get('/api/feedback/mine')).body.items[0];
  ok(mine.status === 'done' && mine.note === 'Fixed, please refresh and try again', 'The sender did not see the reply');
});
await step('Back office by person: how many sessions, how long, what they asked', async () => {
  await A.post('/api/ux', { events: [{ t: Date.now() - 120000, type: 'click', stage: 'brief', label: 'Start' }, { t: Date.now() - 60000, type: 'click', stage: 'brief', label: 'Confirm' }] });
  const list = (await D.get('/api/desk/testers')).body.items;
  const me = list.find(x => x.projects === 1);
  ok(me && me.questions >= 1 && me.feedback === 1, 'Wrong list: ' + JSON.stringify(list).slice(0, 300));
  const d = (await D.get('/api/desk/testers/' + me.id)).body;
  ok(d.projects[0].asked.some(q => /canvas bags/.test(q.text)), 'What they asked is not listed');
  ok(d.feedback.length === 1, 'Their feedback is not listed');
});
await step('Generate test merchants (from templates when no model is connected): names carry "(test)" and join the network; inside a project the chat says so', async () => {
  const r = await A.post('/api/test/mock-sellers', { type: 'factory', category: 'packaging', count: 2, traits: ['tough', 'small'], city: 'Dongguan', project_id: pid });
  ok(r.status === 200 && r.body.made.length === 2 && r.body.made.every(x => /\(test\)/.test(x.name)), JSON.stringify(r.body).slice(0, 300));
  const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(path.join(DATA, 'agent.db'), { readOnly: true });
  const p = db.prepare('SELECT profile FROM parties WHERE id=?').get(r.body.made[0].id); const pr = JSON.parse(p.profile);
  ok(pr.authority.discount_max_pct === 1 && pr.catalog[0].moq <= 100, 'Temperament not reflected in the numbers: ' + JSON.stringify(pr.authority) + pr.catalog[0].moq);
  ok(db.prepare(`SELECT COUNT(*) n FROM chat WHERE project_id=? AND text LIKE '%test merchants%'`).get(pid).n === 1, 'Not mentioned in the chat');
  const s = await A.post('/api/test/mock-sellers', { type: 'service', service: 'freight', count: 1 });
  ok(s.body.made[0].kind === 'service' && s.body.made[0].service === 'freight', 'Wrong service provider');
  ok((await A.get('/api/test/mock-sellers')).body.items.length >= 3, 'Wrong list');
  ok((await B.post('/api/test/mock-sellers', { project_id: pid })).status === 404, 'Someone else can add to my project');
});
await step('Back office page: 403 without the token, opens with it', async () => {
  ok((await A.get('/desk/admin')).status === 403, 'Opens without the token');
  const r = await D.get('/desk/admin'); ok(r.status === 200 && /Test console/.test(r.body), 'Does not open');
});

srv.kill();
fs.rmSync(DATA, { recursive: true, force: true });
console.log(failed ? `\n${failed} steps failed (of ${n})` : `\n${n} steps all passed`);
if (failed) console.log(log.split('\n').filter(l => /rror|✗/.test(l)).slice(-10).join('\n'));
process.exit(failed ? 1 : 0);
