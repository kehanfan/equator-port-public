// Usage: node web2/tools/seller-fixture.mjs, then shot.mjs --base http://127.0.0.1:4373 --token <printed seller_token> --to /seller
// Test data for the seller desk's "Changes and remedies": starts its own server (4373, temporary data dir, no model calls), creates two orders with PO / PI signed by both,
// makes one account the factory's own seller, and has the buyer propose a change order on each (waiting for the seller). Prints the seller cookie and keeps running until Ctrl-C.
// Same approach as tools/pay-smoke.mjs.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const ROOT = '~/work/equator-agent';
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'eq-sellerfix-'));
const PORT = 4373, BASE = `http://127.0.0.1:${PORT}`;
Object.assign(process.env, { AGENT_DATA: DATA, AGENT_NO_LLM: '1', AGENT_NO_FX: '1', AGENT_NO_PDF: '1', PAY_DAY_MS: '60000' });
fs.writeFileSync(path.join(DATA, 'fx.json'), JSON.stringify({ at: Date.now(), date: '2026-12-02', rates: { CNY: 7 } }));
const srv = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server', 'main.js')], { env: { ...process.env, PORT: String(PORT), AGENT_DEV: '1', AGENT_TICK_MS: '600000' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
const bye = () => { try { srv.kill(); } catch { } try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { } process.exit(0); };
process.on('SIGTERM', bye); process.on('SIGINT', bye);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 80; i++) { try { await fetch(BASE + '/'); break; } catch { await sleep(200); } }
function client() {
  const jar = {};
  const call = async (method, p, body) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    if (body !== undefined) h['content-type'] = 'application/json';
    const r = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const [k, v] = kv.split('='); jar[k] = v; }
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { status: r.status, body: j };
  };
  return { jar, get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b) };
}
const { one, run, now, rid, S, J } = await import(path.join(ROOT, 'server', 'db.js'));
const M = await import(path.join(ROOT, 'server', 'money.js'));
const D = await import(path.join(ROOT, 'server', 'deal.js'));
const A = client(), X = client();
await A.get('/api/me'); const me = (await X.get('/api/me')).body;
const factory = one(`SELECT id, name, short FROM parties WHERE kind='factory' LIMIT 1`);
async function signedOrder(payment, qty, price) {
  const pid = (await A.post('/api/projects')).body.id;
  const tid = rid('th');
  run(`INSERT INTO threads(id,project_id,party_id,topic,status,phase,rstate,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`, tid, pid, factory.id, 'rfq', 'open', 'deal', 'deal', now(), now());
  run(`INSERT INTO terms(id,thread_id,version,items,proposed_by,state,approvals,created_at) VALUES(?,?,?,?,?,?,?,?)`, rid('tm'), tid, 1, S([
    { key: 'unit_price', value: `US$${price} / pc` }, { key: 'quantity', value: `${qty} pcs` }, { key: 'lead_time', value: '30 days' }, { key: 'payment', value: payment }, { key: 'incoterm', value: 'FOB Ningbo' }]), 'buyer', 'effective', S({ buyer: 1, seller: 1 }), now());
  const po = await D.makeDoc(tid, 'PO', { lines: [{ desc: 'Magnetic AI recorder card', qty, unit_price: price }] });
  await D.sendDoc(po.id, 'buyer', 'Test buyer');
  for (let i = 0; i < 60 && !one(`SELECT id FROM docs WHERE thread_id=? AND type='PI' AND status IN ('sent','partially_signed')`, tid); i++) await sleep(150);
  const pi = one(`SELECT id FROM docs WHERE thread_id=? AND type='PI'`, tid);
  await D.signDoc(pi.id, 'buyer', 'Test buyer');
  return M.ordersOf(pid)[0];
}
const o1 = await signedOrder('30% deposit, 70% against copy B/L', 10000, 7.6);
const o2 = await signedOrder('30% deposit, 70% against copy B/L', 3000, 3.7);
// One more that failed re-inspection, where the buyer proposes a 10% discount (edits the payment record directly, only to see how the seller side shows and approves it)
{ const o3 = await signedOrder('30% deposit, 70% against copy B/L', 2000, 9.5);
  const row = one('SELECT pay FROM orders WHERE id=?', o3.id); const pay = J(row.pay, {});
  const s1 = pay.steps[1]; s1.status = 'paused'; s1.hold = { reason: 'quality', note: '4% defects in the sample check', result: 'fail', at: now() };
  (pay.changes ||= []).push({ id: 'c1', kind: 'remedy', step: 1, remedy: 'discount', pct: 10, note: '4% defective; accept with a 10% discount', by: 'buyer', at: now(), status: 'proposed', approvals: { buyer: { at: now() } }, effect: 'Balance released to the seller, 10% refunded to you' });
  run('UPDATE orders SET pay=? WHERE id=?', S(pay), o3.id); }
// Only after the orders exist is the factory handed to its own seller (before that it is a simulated seller and the platform signs the PO / PI for it)
const pr = one('SELECT profile FROM parties WHERE id=?', factory.id);
run('UPDATE parties SET profile=? WHERE id=?', S({ ...J(pr.profile, {}), seller_uid: me.user.id }), factory.id);
run(`INSERT OR REPLACE INTO sellers(user_id,party_id,kind,status,license,profile,agent_mode,plan,payout,live,live_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  me.user.id, factory.id, 'factory', 'live', S({ fields: { legal_name: factory.name } }), S({ short: factory.short }), 'hosted', 's_free', S({ bank: '(demo) licensed bank in China', tail: '6688', verified: true }), 1, now(), now(), now());
const c1 = await A.post(`/api/orders/${o1.id}/change`, { items: [{ key: 'quantity', to: '12000' }], note: 'More orders from the US; raise quantity to 12,000' });
const c2 = await A.post(`/api/orders/${o2.id}/change`, { items: [{ key: 'unit_price', to: '3.40' }], note: 'Another factory quoted 3.40 for the same item' });
const sv = (await X.get('/api/seller')).body;
const tok = Object.entries(X.jar).find(([k]) => k.startsWith('eqa'))?.[1];
console.log(JSON.stringify({ port: PORT, seller_token: tok, orders: [o1.number, o2.number], change1: c1.status, change2: c2.status, seller_orders: sv.money?.orders?.map(o => ({ n: o.number, ch: o.changes.map(c => c.id + ':' + c.status + (c.waiting_me ? '*' : '')) })) }));
setInterval(() => { }, 1 << 30);
