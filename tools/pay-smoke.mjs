#!/usr/bin/env node
// Payment flow test (decided by the user 12-02: plan A + signing the PO/PI is the authorization + a 5-business-day objection window): no model calls, no PDFs, its own data folder, port 4366.
// The demo clock is compressed to 1 business day = 80 ms. It tests the platform's rules:
//   no PO without a clear payment term; the PO/PI states the plan and the release authorization; signing by both no longer puts everything into escrow at once; you pay the deposit and it goes to the factory the day it arrives;
//   the inspection report comes directly from the inspector, the balance goes into escrow only after it passes, and goods ship only after that; B/L check; both in -> objection window; released automatically unless held; a hold must name the problem and goes to re-inspection;
//   no hold after release; changing the receiving account turns off automatic release; telex release deadline; only the owner pays / holds / releases; the agent has no money tools; My to-do, document centre, order file.
//   node --no-warnings tools/pay-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'eq-agent-pay-'));
const PORT = 4366, BASE = `http://127.0.0.1:${PORT}`, DAY = 80;
Object.assign(process.env, { AGENT_DATA: DATA, AGENT_NO_LLM: '1', AGENT_NO_FX: '1', AGENT_NO_PDF: '1', PAY_DAY_MS: String(DAY) });
fs.writeFileSync(path.join(DATA, 'fx.json'), JSON.stringify({ at: Date.now(), date: '2026-12-02', rates: { CNY: 7 } }));
const srv = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server', 'main.js')], { env: { ...process.env, PORT: String(PORT), AGENT_TICK_MS: '600000' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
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
  return { get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b) };
}
let n = 0, failed = 0;
async function step(name, fn) { n++; try { await fn(); console.log(`  ✓ ${String(n).padStart(2)} ${name}`); } catch (e) { failed++; console.log(`  ✗ ${String(n).padStart(2)} ${name}\n       ${e.message}`); } }
const ok = (c, m) => { if (!c) throw new Error(m); };

const { one, run, now, rid, S } = await import(path.join(ROOT, 'server', 'db.js'));
const M = await import(path.join(ROOT, 'server', 'money.js'));
const D = await import(path.join(ROOT, 'server', 'deal.js'));
const P = await import(path.join(ROOT, 'server', 'pay.js'));
const B = await import(path.join(ROOT, 'server', 'brains', 'buyer.js'));
const progress = async (o, needs, again, over) => ({ text: over.stage, stage: over.stage, deliverables: [] });
const tick = (oid) => P.payTick(M.order(oid), { progress, attach: M.attachDeliverables, wake: () => {} });
const stepOf = (oid, i) => M.order(oid).pay.steps[i];

const A = client(), X = client();
await A.get('/api/me'); await X.get('/api/me');
const factory = one(`SELECT id FROM parties WHERE kind='factory' LIMIT 1`).id;
async function signedOrder(payment, { qty = 1000, price = 5 } = {}) {
  const pid = (await A.post('/api/projects')).body.id;
  const tid = rid('th');
  run(`INSERT INTO threads(id,project_id,party_id,topic,status,phase,rstate,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`, tid, pid, factory, 'rfq', 'open', 'deal', 'deal', now(), now());
  run(`INSERT INTO terms(id,thread_id,version,items,proposed_by,state,approvals,created_at) VALUES(?,?,?,?,?,?,?,?)`, rid('tm'), tid, 1, S([
    { key: 'unit_price', value: `US$${price} / pc` }, { key: 'quantity', value: `${qty} pcs` }, { key: 'lead_time', value: '30 days' }, { key: 'payment', value: payment }, { key: 'incoterm', value: 'FOB Ningbo' }]), 'buyer', 'effective', S({ buyer: 1, seller: 1 }), now());
  return { pid, tid };
}
async function doubleSign(tid) {
  const po = await D.makeDoc(tid, 'PO', { lines: [{ desc: 'Test part', qty: 1000, unit_price: 5 }] });
  await D.sendDoc(po.id, 'buyer', 'Test buyer');
  for (let i = 0; i < 40 && !one(`SELECT id FROM docs WHERE thread_id=? AND type='PI' AND status IN ('sent','partially_signed')`, tid); i++) await sleep(150);   // The simulated seller in person: signs the PO and sends the PI
  const pi = one(`SELECT id FROM docs WHERE thread_id=? AND type='PI'`, tid);
  await D.signDoc(pi.id, 'buyer', 'Test buyer');
  return M.ordersOf(one('SELECT project_id FROM threads WHERE id=?', tid).project_id)[0];
}
async function until(fn, ms, what) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(30); } throw new Error('Timed out waiting for: ' + what); }

console.log(`Payment flow test (${BASE}, 1 business day = ${DAY} ms)`);

await step('Payment wording -> how many installments and how each is released; cents go to the last installment', async () => {
  const a = P.planFromTerms({ payment: '30% deposit, 70% against B/L copy', total: 1000.01, currency: 'USD' });
  ok(a.steps.map(s => s.type).join() === 'deposit,shipment' && a.steps[0].amount === 300 && a.steps[1].amount === 700.01, JSON.stringify(a.steps));
  const b = P.planFromTerms({ payment: '30% deposit, 60% against B/L copy, 10% after arrival', total: 1000, currency: 'USD' });
  ok(b.steps.map(s => s.type).join() === 'deposit,shipment,retention', 'Retention not recognised: ' + b.steps.map(s => s.type));
  ok(P.planFromTerms({ payment: '100% prepaid', total: 100 }).steps[0].type === 'deposit', 'Full prepayment');
  ok(P.planFromTerms({ payment: 'T/T 30/70', total: 100 }).steps.length === 2, '30/70 not recognised');
  ok(P.planFromTerms({ payment: 'T/T wire transfer', total: 100 }) === null, 'A plan was made with no percentages written');
});
let o1, pid1, tid1;
await step('The payment term does not say how many installments and how much each: no PO', async () => {
  const { tid } = await signedOrder('T/T wire transfer');
  let err = ''; try { await D.makeDoc(tid, 'PO', { lines: [{ desc: 'Test part', qty: 1000, unit_price: 5 }] }); } catch (e) { err = e.code || e.message; }
  ok(err === 'payment_unclear', 'Not blocked: ' + err);
});
await step('The PO / PI states the payment plan and the release authorization (signing is the advance authorization)', async () => {
  ({ pid: pid1, tid: tid1 } = await signedOrder('30% deposit, 70% against B/L copy'));
  const po = await D.makeDoc(tid1, 'PO', { lines: [{ desc: 'Test part', qty: 1000, unit_price: 5 }] });
  ok(po.body.plan?.steps?.length === 2, 'No plan in the PO');
  const html = D.docHtml(po);
  ok(/Payment plan and release conditions/.test(html) && /released automatically unless the buyer objects within 5 business days/.test(html) && /advance authorization of the release conditions/.test(html) && /turns off automatic release for this order/.test(html), 'The PO body does not state the authorization');
  run(`UPDATE docs SET status='superseded' WHERE id=?`, po.id);
});
await step('Signed by both: not everything goes into escrow at once; the deposit waits for you to pay (5 business days); the receiving account is locked', async () => {
  o1 = await doubleSign(tid1);
  ok(o1?.pay?.v === 2, 'Installments not opened per the plan');
  ok(M.escrowOf(pid1).length === 0, 'Signing put money into escrow');
  const s0 = o1.pay.steps[0], s1 = o1.pay.steps[1];
  ok(s0.status === 'due' && s0.amount === 1500 && s0.due_at - now() <= 5 * DAY + 50 && s1.status === 'wait', JSON.stringify([s0, s1]));
  ok(o1.pay.payee.locked_at && /^\d{4}$/.test(o1.pay.payee.acct) && o1.pay.auto === true, 'Receiving account not locked');
});
await step('Only the owner can pay; the agent has no tools to pay, hold or release', async () => {
  ok((await X.post(`/api/orders/${o1.id}/pay`, { step: 0 })).status === 404, 'Someone else can pay');
  const names = JSON.stringify(B.TOOLS || []);
  ok(!/"(pay|hold|unhold|release|release_now|pay_step)"/.test(names), 'The agent has money tools');
  ok((await A.post(`/api/orders/${o1.id}/pay`, { step: 1 })).body.error === 'not_due', 'The balance can be paid before it is due');
});
await step('You tap "Pay" -> it arrives on the next tick and is paid to the factory the same day (not escrowed) -> the factory starts', async () => {
  await tick(o1.id); ok(M.order(o1.id).pay.prod === 0, 'Production started before the deposit was paid');
  const r = await A.post(`/api/orders/${o1.id}/pay`, { step: 0 });
  ok(r.status === 200 && r.body.pay.steps[0].status === 'sent', JSON.stringify(r.body).slice(0, 200));
  await tick(o1.id);
  const s0 = stepOf(o1.id, 0);
  ok(s0.status === 'released' && M.escrowOf(pid1).some(e => e.milestone === 0 && e.status === 'released'), 'The deposit was not paid to the factory');
  await tick(o1.id); ok(M.order(o1.id).pay.prod === 1, 'Arrived but production did not start');
});
await step('Production done -> the inspection company uploads its report directly (pass) -> the balance waits for you to pay into escrow; the factory does not ship before it is in escrow', async () => {
  for (let i = 0; i < 4; i++) await tick(o1.id);
  const o = M.order(o1.id);
  ok(o.pay.ev.inspection?.result === 'pass', 'No inspection report');
  const rep = one(`SELECT meta FROM items WHERE id=?`, o.pay.ev.inspection.item);
  ok(/"direct":true/.test(rep.meta), 'The report was not uploaded directly');
  ok(o.pay.steps[1].status === 'due', 'The balance did not become due');
  await tick(o1.id); await tick(o1.id);
  ok(!M.order(o1.id).pay.ev.shipped, 'Shipped before the balance was in escrow');
});
await step('Balance in escrow -> shipped -> B/L checked -> 5-business-day objection window', async () => {
  await A.post(`/api/orders/${o1.id}/pay`, { step: 1 });
  await tick(o1.id);
  ok(stepOf(o1.id, 1).status === 'held' && M.escrowOf(pid1).some(e => e.milestone === 1 && e.status === 'held'), 'The balance is not in escrow');
  await tick(o1.id); ok(M.order(o1.id).pay.ev.shipped, 'Not shipped');
  await tick(o1.id); ok(M.order(o1.id).pay.ev.bl?.checks?.length >= 3, 'B/L not checked');
  await tick(o1.id);
  const s1 = stepOf(o1.id, 1);
  ok(s1.status === 'window' && Math.abs(s1.window_ends - now() - 5 * DAY) < 60, 'Objection window not open: ' + s1.status);
});
await step('A hold must name what is wrong; the clock stops; withdrawing it carries on', async () => {
  ok((await A.post(`/api/orders/${o1.id}/hold`, { step: 1, reason: '' })).body.error === 'bad_reason', 'A hold went through without naming the problem');
  ok((await X.post(`/api/orders/${o1.id}/hold`, { step: 1, reason: 'quality' })).status === 404, 'Someone else can hold');
  await sleep(3.5 * DAY);   // Hold just before the window ends
  const r = await A.post(`/api/orders/${o1.id}/hold`, { step: 1, reason: 'quality', note: 'Colour is off' });
  ok(r.body.pay.steps[1].status === 'paused', 'Not on hold');
  await sleep(2.2 * DAY); await tick(o1.id);   // The original window has passed and the re-inspection (3 business days) is not back yet
  ok(stepOf(o1.id, 1).status === 'paused', 'Released while on hold');
  await A.post(`/api/orders/${o1.id}/unhold`, { step: 1 });
  ok(stepOf(o1.id, 1).status === 'window', 'Did not carry on after the hold was withdrawn');
});
await step('Window over with no hold -> released automatically on the terms you signed; no hold after release; settled after telex release', async () => {
  await until(async () => { await tick(o1.id); return stepOf(o1.id, 1).status === 'released'; }, 20 * DAY, 'auto release');
  const s1 = stepOf(o1.id, 1);
  ok(s1.by === 'auto' && M.escrowOf(pid1).every(e => e.status === 'released'), 'Not released per the conditions');
  ok((await A.post(`/api/orders/${o1.id}/hold`, { step: 1, reason: 'quality' })).body.error === 'not_holdable', 'Can still hold after release');
  ok(/signed by the buyer/.test(one(`SELECT text FROM msgs WHERE thread_id=? AND text LIKE '%has been paid to your company account%' ORDER BY seq DESC`, tid1)?.text || ''), 'The factory was not told what the release was based on');
  ok(M.order(o1.id).pay.ev.telex_due > now() - 5 * DAY, 'No telex release deadline');
  await tick(o1.id);
  ok(M.order(o1.id).pay.ev.telex && M.order(o1.id).status === 'done', 'No telex release / not settled');
});
await step('Hold -> re-inspection (demo: simulated pass) -> released per the contract as usual', async () => {
  const { pid, tid } = await signedOrder('100% against B/L copy');
  const o = await doubleSign(tid);
  ok(o.pay.steps.length === 1 && o.pay.steps[0].type === 'full' && o.pay.steps[0].status === 'due', 'Wrong full-payment plan');
  await A.post(`/api/orders/${o.id}/pay`, { step: 0 });
  for (let i = 0; i < 12 && stepOf(o.id, 0).status !== 'window'; i++) await tick(o.id);
  ok(stepOf(o.id, 0).status === 'window', 'Objection window not reached');
  await A.post(`/api/orders/${o.id}/hold`, { step: 0, reason: 'docs', note: 'Piece counts do not match' });
  await until(async () => { await tick(o.id); return stepOf(o.id, 0).status === 'released'; }, 20 * DAY, 'released after re-inspection');
  ok(stepOf(o.id, 0).by === 'recheck' && stepOf(o.id, 0).hold.result === 'pass', 'Not released based on the re-inspection');
  ok(M.escrowOf(pid).every(e => e.status === 'released'), 'Escrow not released');
});
await step('The seller changes the receiving account: this order no longer releases automatically and the owner must tap when due', async () => {
  const { tid } = await signedOrder('100% against B/L copy');
  const o = await doubleSign(tid);
  P.requestPayeeChange(M.order(o.id), { acct: '6222000011112222', bank: 'Test Bank' });
  ok(M.order(o.id).pay.auto === false, 'Still releasing automatically');
  await A.post(`/api/orders/${o.id}/pay`, { step: 0 });
  for (let i = 0; i < 12 && stepOf(o.id, 0).status !== 'window'; i++) await tick(o.id);
  await sleep(7 * DAY); await tick(o.id); await tick(o.id);
  ok(stepOf(o.id, 0).status === 'window', 'Released automatically after the account changed: ' + stepOf(o.id, 0).status);
  const r = await A.post(`/api/orders/${o.id}/release-now`, { step: 0 });
  ok(r.body.pay.steps[0].status === 'released' && r.body.pay.steps[0].by === 'owner', 'The owner tapped but nothing was released');
});
await step('My to-do, document centre, order file: each sees only their own', async () => {
  const { tid } = await signedOrder('30% deposit, 70% against B/L copy');
  const o = await doubleSign(tid);
  const td = (await A.get('/api/todo')).body.items;
  ok(td.some(x => x.kind === 'pay' && x.order === o.id && x.step === 0), 'No "waiting for you to pay" in My to-do');
  ok((await X.get('/api/todo')).body.items.length === 0, 'Someone else\'s to-do has mine');
  const dc = (await A.get('/api/docs')).body.rows;
  ok(dc.some(r => r.type === 'PO' && r.effective && r.dir === 'out') && dc.some(r => r.type === 'PI' && r.dir === 'in') && dc.some(r => r.group === 'Quality' && r.direct) && dc.some(r => r.group === 'Funds'), 'Document centre is missing: ' + [...new Set(dc.map(r => r.group + r.type))].join(','));
  ok((await X.get('/api/docs')).body.rows.length === 0, 'Someone else can see my documents');
  const ar = (await A.get('/api/orders/' + o1.id)).body;
  ok(ar.pay?.steps?.length === 2 && ar.docs.some(d => d.type === 'PO') && ar.files.some(f => f.group === 'Quality') && ar.money.length >= 3 && ar.pay.clauses.some(c => /advance authorization/.test(c)), 'Order file incomplete');
  ok((await X.get('/api/orders/' + o1.id)).status === 404, 'Someone else can see the order file');
});

// The three remedies after a failed re-inspection, and changing an order after signing (12-02 user: "carry on and do everything")
async function toWindow() {
  const { pid, tid } = await signedOrder('100% against B/L copy');
  const o = await doubleSign(tid);
  await A.post(`/api/orders/${o.id}/pay`, { step: 0 });
  for (let i = 0; i < 12 && stepOf(o.id, 0).status !== 'window'; i++) await tick(o.id);
  ok(stepOf(o.id, 0).status === 'window', 'Objection window not reached');
  return { o, pid };
}
async function toFailed(reason = 'quality') {
  const r = await toWindow();
  await A.post(`/api/orders/${r.o.id}/hold`, { step: 0, reason, note: 'Colour differs from the approved sample' });
  await until(async () => { await tick(r.o.id); return stepOf(r.o.id, 0).hold?.result; }, 20 * DAY, 're-inspection result');
  ok(stepOf(r.o.id, 0).hold.result === 'fail' && stepOf(r.o.id, 0).status === 'paused', 'A quality hold should be simulated as a fail and stay frozen');
  return r;
}
await step('Re-inspection failed -> discount: the seller (simulated) rejects 40% and accepts 10%; 90% released, 10% refunded', async () => {
  const { o, pid } = await toFailed('quality');
  ok((await A.get('/api/todo')).body.items.some(x => x.kind === 'remedy' && x.order === o.id), 'No "re-inspection failed, propose a remedy" in My to-do');
  ok((await X.post(`/api/orders/${o.id}/remedy`, { step: 0, remedy: 'discount', pct: 10 })).status === 404, 'Someone else can propose');
  await A.post(`/api/orders/${o.id}/remedy`, { step: 0, remedy: 'discount', pct: 40 });
  await tick(o.id);
  ok(M.order(o.id).pay.changes[0].status === 'rejected', 'A 40% discount should be rejected by the seller (simulated)');
  await A.post(`/api/orders/${o.id}/remedy`, { step: 0, remedy: 'discount', pct: 10 });
  await tick(o.id);
  const s = stepOf(o.id, 0);
  ok(s.status === 'released' && s.by === 'remedy' && s.adjusted.pct === 10, 'Discount not carried out: ' + s.status);
  const es = M.escrowOf(pid);
  ok(es.some(e => e.status === 'released' && e.amount === 4500) && es.some(e => e.status === 'refunded' && e.amount === 500), 'Escrow not split 90 / 10: ' + JSON.stringify(es.map(e => [e.status, e.amount])));
});
await step('Re-inspection failed -> rework and replace: stays frozen; after re-inspection passes the objection window reopens and it is released at the end', async () => {
  const { o } = await toFailed('quantity');
  await A.post(`/api/orders/${o.id}/remedy`, { step: 0, remedy: 'rework' });
  await tick(o.id);
  ok(stepOf(o.id, 0).status === 'held' && M.order(o.id).pay.ev.rework, 'Rework did not start');
  await tick(o.id); await tick(o.id);
  ok(stepOf(o.id, 0).status === 'window' && M.order(o.id).pay.ev.rework.done, 'Objection window did not reopen after re-inspection');
  await until(async () => { await tick(o.id); return stepOf(o.id, 0).status === 'released'; }, 20 * DAY, 'released after rework');
  ok(stepOf(o.id, 0).by === 'auto', 'Not released per the conditions');
});
await step('Re-inspection failed -> refund and return: this installment is refunded and the order is settled', async () => {
  const { o, pid } = await toFailed('quality');
  await A.post(`/api/orders/${o.id}/remedy`, { step: 0, remedy: 'refund' });
  await tick(o.id);
  ok(stepOf(o.id, 0).status === 'refunded' && M.escrowOf(pid).every(e => e.status === 'refunded') && M.order(o.id).status === 'done', 'Not refunded');
});
await step('Change after signing: when the quantity changes, unpaid installments are recalculated on the new total; a price cut over 5% is rejected by the seller (simulated); what the seller proposes waits for the buyer to accept', async () => {
  const { tid } = await signedOrder('30% deposit, 70% against B/L copy');
  const o = await doubleSign(tid);
  await A.post(`/api/orders/${o.id}/change`, { items: [{ key: 'quantity', to: '2000' }], note: 'Double the quantity' });
  await tick(o.id);
  const p = M.order(o.id).pay;
  ok(p.changes[0].status === 'effective' && M.order(o.id).amount === 10000 && p.steps[0].amount === 3000 && p.steps[1].amount === 7000, 'Not recalculated on the new total: ' + JSON.stringify([M.order(o.id).amount, p.steps.map(s => s.amount)]));
  await A.post(`/api/orders/${o.id}/change`, { items: [{ key: 'unit_price', to: '4' }] });
  ok(M.order(o.id).pay.changes[1].total_to === 8000, 'The second change request did not use the changed quantity (2000): ' + M.order(o.id).pay.changes[1].total_to);   // Reported by the UI session: it once used the original PO's 1000
  await tick(o.id);
  ok(M.order(o.id).pay.changes[1].status === 'rejected', 'A 20% price cut should be rejected by the seller (simulated)');
  // Proposed by the seller in person: waits for the buyer to accept in the order file
  const xid = (await X.get('/api/me')).body.user.id;
  const pr = one('SELECT profile FROM parties WHERE id=?', factory).profile;
  run('UPDATE parties SET profile=? WHERE id=?', S({ ...JSON.parse(pr), seller_uid: xid }), factory);
  ok((await X.post(`/api/seller/orders/${o.id}/change`, { items: [{ key: 'lead_time', to: '7 days later' }], note: 'Fabric arriving late' })).status === 200, 'The seller cannot propose');
  ok((await A.get('/api/todo')).body.items.some(x => x.kind === 'change' && x.order === o.id), 'No change request from the other side in My to-do');
  ok((await X.post(`/api/seller/orders/${o.id}/changes/c3/accept`, {})).body.error === 'yours', 'You can accept your own proposal');
  const r = await A.post(`/api/orders/${o.id}/changes/c3/accept`, {});
  ok(r.body.pay.changes[2].status === 'effective' && r.body.docs.some(d => d.type === 'Change request'), 'Not effective after the buyer accepted / not in the documents: ' + JSON.stringify(r.body.pay?.changes?.[2]));
  run('UPDATE parties SET profile=? WHERE id=?', pr, factory);
});

srv.kill();
console.log(failed ? `\n${failed} steps failed (of ${n})` : `\n${n} steps all passed`);
if (failed) console.log(log.split('\n').filter(l => /error|Error|✗/.test(l)).slice(-10).join('\n'));
process.exit(failed ? 1 : 0);
