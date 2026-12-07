// Payment plan (decided 2026-12-02: option A + signing the PO/PI is authorization + a 5-working-day objection window)
//   Money sits with a licensed escrow institution; the platform only sends instructions and keeps evidence (demo: simulated ledger).
//   Deposit: you pay after both sign; the licensed institution pays it to the factory the day it arrives (not escrowed).
//   Balance: you pay it into escrow after inspection passes; the inspection report comes directly from the inspection company and the B/L copy is checked with the shipping line (matching the commercial invoice and packing list);
//         once both are in -> a 5-working-day objection window -> unless you hold it, it is released to the factory automatically under the PO/PI you signed.
//   Signing the PO/PI = authorizing these release conditions in advance. You cannot withdraw the rules, but you can hold any payment during its objection window; a hold must say which item is wrong and goes to re-inspection, whose result both sides accept.
//   The receiving account is locked at signing; changing it needs both signatures and an independent check, and after a change this order no longer releases automatically: you tap each release yourself.
//   Within 2 working days of the balance release the factory does a telex release or sends the original B/L; the platform follows up.
//   Demo clock: 1 working day runs at PAY_DAY_MS (60 seconds by default); at 86400000 or more it uses real working days (weekends skipped, holidays not counted).
import { one, all, run, now, rid, J, S, Fail, need } from './db.js';
import { project, thread, post, say, trace, bump, party, addItem, saveFile, itemsOf } from './store.js';
import { money } from './fx.js';

export const DAY_MS = Number(process.env.PAY_DAY_MS || 60000);
const REAL = DAY_MS >= 864e5;
export const WINDOW_DAYS = 5, PAY_DAYS = 5, TELEX_DAYS = 2, RECHECK_DAYS = 3;
export function addB(t, n) {
  if (!REAL) return t + n * DAY_MS;
  let d = new Date(t), k = 0;
  while (k < n) { d = new Date(d.getTime() + 864e5); const w = d.getDay(); if (w !== 0 && w !== 6) k++; }
  return d.getTime();
}
export const clockNote = () => REAL ? '' : `Demo clock: 1 working day runs as ${Math.round(DAY_MS / 1000)} seconds`;

// ───────── Building the payment plan from "payment" in the effective terms ─────────
const ARR = /arrival|arrive|deliver|receipt|retention|holdback|warranty|retain/i;
const ADV = /advance|upfront|prepa|in full (?:on|at|before) (?:order|signing)|on order|at signing/i;
export const COND = {
  arrival: { en: 'funds received' },
  inspection: { en: 'inspection passed (report sent directly by the inspection company)' },
  bl: { en: 'B/L copy verified with the carrier and matching the invoice and packing list' },
  arrived: { en: 'goods arrived at destination' },
  owner: { en: 'you confirm receipt' },
};
const TYPE = {
  deposit: { name: 'Deposit', fund: 'signing', release: ['arrival'] },
  full: { name: 'Full payment', fund: 'signing', release: ['inspection', 'bl'] },
  inspection: { name: 'Inspection payment', fund: 'inspection', release: ['inspection'] },
  shipment: { name: 'Balance', fund: 'inspection', release: ['inspection', 'bl'] },
  retention: { name: 'Retention', fund: 'inspection', release: ['arrived'] },
  confirm: { name: 'Full payment', fund: 'signing', release: ['owner'] },
};
export function parsePcts(payment) {
  const txt = String(payment || '');
  const ms = [...txt.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)];
  let ps = ms.map(m => Number(m[1])).filter(x => x > 0 && x <= 100);
  if (ps.length && Math.abs(ps.reduce((a, b) => a + b, 0) - 100) < 1) return { ps, segs: ms.map((m, i) => txt.slice(m.index, ms[i + 1]?.index ?? txt.length)) };
  const sl = txt.match(/\b(\d{1,3})\s*\/\s*(\d{1,3})(?:\s*\/\s*(\d{1,3}))?\b/);   // "30/70", "30/40/30"
  if (sl) { ps = sl.slice(1).filter(Boolean).map(Number); if (Math.abs(ps.reduce((a, b) => a + b, 0) - 100) < 1) return { ps, segs: ps.map(() => txt) }; }
  if (/100\s*%|in full|full payment/i.test(txt)) return { ps: [100], segs: [txt] };
  return null;
}
export function planFromTerms({ payment = '', total, currency = 'USD', kind = 'goods' }) {
  const pp = parsePcts(payment); if (!pp) return null;
  const { ps, segs } = pp, n = ps.length;
  let types;
  if (kind === 'sample') types = ps.map((_, i) => (i === 0 && (n > 1 || ADV.test(payment))) ? 'deposit' : 'confirm');
  else if (n === 1) types = [ADV.test(payment) ? 'deposit' : 'full'];
  else {
    types = ps.map((_, i) => i === 0 ? 'deposit' : 'inspection');
    if (n >= 3 && ARR.test(segs[n - 1])) { types[n - 1] = 'retention'; types[n - 2] = 'shipment'; } else types[n - 1] = 'shipment';
  }
  let left = Math.round(total * 100);
  const steps = ps.map((pct, i) => {
    const amt = i === n - 1 ? left : Math.round(total * pct);   // Cents: the last installment takes the remainder
    left -= amt;
    const ty = TYPE[types[i]];
    return { i, type: types[i], name: n === 1 ? ty.name : `${ty.name} ${pct}%`, pct, amount: amt / 100, currency, fund: ty.fund, release: ty.release, status: 'wait' };
  });
  return { steps, payment: String(payment).slice(0, 200), window_days: WINDOW_DAYS, pay_days: PAY_DAYS, telex_days: TELEX_DAYS, recheck_days: RECHECK_DAYS };
}
// Written into the PO / PI and the authorization above the signature box
export function planLines(plan) {
  if (!plan) return [];
  return plan.steps.map(s => {
    const M = money(s.amount, s.currency);
    const fund = s.fund === 'signing' ? (`pay within ${PAY_DAYS} business days of signing`) : (`pay into escrow within ${PAY_DAYS} business days after inspection passes`);
    const rel = s.type === 'deposit' ? ('paid to the seller the day it arrives')
      : s.release.includes('owner') ? ('released when you confirm receipt')
      : (`${s.release.map(k => COND[k].en).join(' + ')}; then released automatically unless you object within ${WINDOW_DAYS} business days`);
    return { name: s.name.replace('Inspection payment', 'Inspection').replace('Full payment', 'Full'), amount: M, fund, release: rel };
  });
}
export function planClauses(plan) {
  if (!plan) return [];
  const auto = plan.steps.some(s => s.type !== 'deposit' && !s.release.includes('owner')), ship = plan.steps.some(s => s.release.includes('bl'));
  return [
    'Seller account: the corporate account locked at signing. Changing it needs both signatures and independent verification, and turns off automatic release for this order.',
    auto ? (`During the ${WINDOW_DAYS}-business-day objection period the buyer can stop a release by naming what is wrong. The agreed inspection company re-checks within ${RECHECK_DAYS} business days; both sides accept the result. Re-check fee: seller pays if it fails, buyer pays if it passes.`) : '',
    ship ? (`Within ${TELEX_DAYS} business days after the balance is released, the seller telex-releases or couriers the original B/L.`) : '',
    'Funds are held and paid out by a licensed escrow institution (demo: simulated ledger).',
    'Signing this document is the buyer’s advance authorization of the release conditions above.',
  ].filter(Boolean);
}

// ───────── Payment status on the order (orders.pay) ─────────
export const payOf = (o) => (o && typeof o.pay === 'string' ? J(o.pay, null) : o?.pay) || null;
const savePay = (oid, pay, status) => { run(`UPDATE orders SET pay=?, ${status ? 'status=?, ' : ''}updated_at=? WHERE id=?`, ...[S(pay), ...(status ? [status] : []), now(), oid]); };
const log = (pay, who, text) => { (pay.log ||= []).push({ at: now(), who, text }); if (pay.log.length > 80) pay.log = pay.log.slice(-80); };
function platformSay(tid, text, payload = { kind: 'pay' }) {
  post(tid, 'platform', text, payload);
  const m = one('SELECT seq FROM msgs WHERE thread_id=? ORDER BY seq DESC LIMIT 1', tid);
  run(`UPDATE msgs SET author='platform' WHERE seq=?`, m.seq);
}
const acctOf = (p) => { const h = [...String(p.id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7); return String(1000 + h % 9000); };

// After both sign: open the plan from the PO (called by deal.js checkDealDone)
export function startPay(o, plan, { po, pi }) {
  const p = party(o.party_id), pj = project(o.project_id), t = now();
  const steps = plan.steps.map(s => ({ ...s, status: s.fund === 'signing' ? 'due' : 'wait', due_at: s.fund === 'signing' ? addB(t, PAY_DAYS) : null }));
  const pay = {
    v: 2, plan: { ...plan, steps: undefined }, steps, prod: 0, ev: {}, auto: true,
    payee: { name: p.name, acct: acctOf(p), ccy: 'CNY', bank: '(Demo) licensed bank in China', locked_at: t, verified: true },
    auth: { po: po.number, po_v: po.version, pi: pi?.number || '', buyer: po.signs?.buyer || null, terms_version: po.body.terms_version },
    log: [],
  };
  log(pay, 'platform', `PO ${po.number} / PI ${pi?.number || ''} signed by both: payments follow the signed plan; the receiving account is locked to ${p.name}'s company account (ending ${pay.payee.acct})`);
  savePay(o.id, pay, 'booked');
  const first = steps.filter(s => s.status === 'due');
  say(pj.id, 'system', `${o.number} payment plan started: ${first.map(s => `${s.name} ${money(s.amount, s.currency)}, due within ${PAY_DAYS} working days`).join('; ')}. Tap "Pay" in the order file.`, { order: o.id, pay: true });
  return pay;
}

// You tap "Pay" -> "I have sent it" (demo: simulated transfer; real money movement is not wired into this version)
export function markSent(o, i, user_id) {
  const pay = payOf(o); need(pay?.v === 2, 'no_plan', 'This order has no payment plan');
  need(project(o.project_id).user_id === user_id, 'forbidden', null, 403);
  const s = pay.steps[i]; need(s, 'no_step', 'No such installment');
  need(s.status === 'due', 'not_due', s.status === 'wait' ? 'This installment is not due yet' : 'This installment is already paid');
  s.status = 'sent'; s.sent_at = now();
  log(pay, 'owner', `You confirmed sending ${s.name} ${money(s.amount, s.currency)} (reference ${o.number}-${i + 1})`);
  savePay(o.id, pay);
  trace(o.project_id, 'Platform', 'money', 'pay', `${o.number} ${s.name} sent`);
  return pay;
}

// You put it on hold: say which item is wrong -> the clock stops and it goes to re-inspection
export const HOLD_REASONS = { quality: 'Quality is wrong', quantity: 'Quantity is wrong', docs: 'Documents do not match', other: 'Other' };
export function holdStep(o, i, user_id, { reason = 'other', note = '' } = {}) {
  const pay = payOf(o); need(pay?.v === 2, 'no_plan');
  need(project(o.project_id).user_id === user_id, 'forbidden', null, 403);
  const s = pay.steps[i]; need(s, 'no_step');
  need(['held', 'window'].includes(s.status), 'not_holdable', s.status === 'released' ? 'This installment has already been released; it cannot be held' : 'This installment is not in escrow right now');
  need(HOLD_REASONS[reason], 'bad_reason', 'Pick which item is wrong');
  const t = now();
  s.hold = { reason, note: String(note || '').slice(0, 300), at: t, from: s.status, left: s.status === 'window' ? Math.max(0, s.window_ends - t) : null, recheck_due: addB(t, RECHECK_DAYS) };
  s.status = 'paused';
  log(pay, 'owner', `You put ${s.name} on hold: ${HOLD_REASONS[reason]}${s.hold.note ? ' (' + s.hold.note + ')' : ''}. The clock stopped; the agreed inspection company re-inspects within ${RECHECK_DAYS} working days`);
  savePay(o.id, pay, 'waiting');
  platformSay(o.thread_id, `Platform: the buyer in person objected to ${s.name} on ${o.number} (${HOLD_REASONS[reason]}${s.hold.note ? ': ' + s.hold.note : ''}). This installment is held; the agreed inspection company re-inspects within ${RECHECK_DAYS} working days and both sides accept the result; the re-inspection fee is paid by the seller if it fails and by the buyer if it passes.`, { kind: 'pay_hold' });
  return pay;
}
// You withdraw the objection: the clock continues (with the time left)
export function unholdStep(o, i, user_id) {
  const pay = payOf(o); need(pay?.v === 2, 'no_plan');
  need(project(o.project_id).user_id === user_id, 'forbidden', null, 403);
  const s = pay.steps[i]; need(s?.status === 'paused', 'not_paused', 'This installment is not on hold');
  s.status = s.hold.from;
  if (s.status === 'window') s.window_ends = now() + (s.hold.left ?? 0);
  s.hold = { ...s.hold, withdrawn_at: now() };
  log(pay, 'owner', `You withdrew the objection to ${s.name}; the clock continues`);
  savePay(o.id, pay, 'in_progress');
  platformSay(o.thread_id, `Platform: the buyer in person withdrew the objection to ${s.name}; the objection window continues.`, { kind: 'pay_hold' });
  return pay;
}
// Release now (without waiting for the window to end; it is your money, you can release early)
export function releaseNow(o, i, user_id) {
  const pay = payOf(o); need(pay?.v === 2, 'no_plan');
  need(project(o.project_id).user_id === user_id, 'forbidden', null, 403);
  const s = pay.steps[i]; need(s && ['held', 'window', 'paused'].includes(s.status), 'not_releasable', 'This installment is not in escrow right now');
  doRelease(o, pay, s, 'owner');
  return pay;
}
// The seller wants to change the receiving account: both signatures + an independent check; once changed, this order no longer releases automatically
export function requestPayeeChange(o, { acct = '', bank = '' } = {}) {
  const pay = payOf(o); need(pay?.v === 2, 'no_plan');
  pay.payee.change = { acct: String(acct).slice(-4), bank: String(bank).slice(0, 60), at: now(), status: 'pending' };
  pay.auto = false;
  log(pay, 'seller', `The seller asked to change the receiving account (new account ending ${pay.payee.change.acct}): it needs both signatures and an independent check; from now on this order no longer releases automatically and you tap each payment yourself`);
  savePay(o.id, pay);
  platformSay(o.thread_id, `Platform: the seller asked to change the receiving account. A change needs both signatures and an independent check; until checked, payments go to the original account; from now on this order no longer releases automatically.`, { kind: 'pay_payee' });
  say(o.project_id, 'system', `${o.number}: ${party(o.party_id).short} asked to change the receiving account. From now on this order no longer releases automatically and you tap each payment yourself; nothing goes to the new account before it is checked.`, { order: o.id, pay: true });
  return pay;
}

function doRelease(o, pay, s, by) {
  const t = now(), p = party(o.party_id);
  run(`UPDATE escrow SET status='released', released_at=? WHERE order_id=? AND milestone=? AND status='held'`, t, o.id, s.i);
  s.status = 'released'; s.released_at = t; s.by = by;
  const M = money(s.amount, s.currency);
  const why = by === 'auto' ? `Per the release conditions of the PO ${pay.auth.po} you signed (${s.release.map(k => COND[k].en).join(', ')}; no objection within ${WINDOW_DAYS} working days)` : by === 'recheck' ? 'Re-inspection passed; released per the contract' : 'You tapped release yourself';
  log(pay, by === 'owner' ? 'owner' : 'platform', `${s.name} ${M} released to ${p.short} (company account ending ${pay.payee.acct}): ${why}`);
  if (s.release.includes('bl')) pay.ev.telex_due = addB(t, TELEX_DAYS);
  const done = pay.steps.every(x => ['released', 'refunded'].includes(x.status));
  savePay(o.id, pay, done ? 'done' : 'in_progress');
  platformSay(o.thread_id, `Platform: ${s.name} ${M} has been paid to your company account (ending ${pay.payee.acct}): ${by === 'auto' ? `every release condition in PO ${pay.auth.po}, signed by the buyer, was met and the buyer did not object during the window` : by === 'recheck' ? 're-inspection passed' : 'the buyer confirmed the release in person'}.${s.release.includes('bl') ? ` Please do the telex release or send the original B/L within ${TELEX_DAYS} working days.` : ''}`, { kind: 'release' });
  say(o.project_id, 'system', `${o.number}: ${s.name} ${M} released to ${p.short}${by === 'auto' ? `. The objection window ended without a hold, so it was released on the conditions you signed` : ''}${s.release.includes('bl') ? `. They must do the telex release within ${TELEX_DAYS} working days; the platform follows up` : ''}${done ? '. This order is fully paid' : ''}.`, { order: o.id, pay: true });
  trace(o.project_id, 'Platform', 'money', 'release', `${o.number} ${s.name} released ${M} (${by})`);
}
function arrive(o, pay, s) {
  const t = now(), p = party(o.party_id), M = money(s.amount, s.currency);
  s.in_at = t;
  if (s.type === 'deposit') {
    run('INSERT INTO escrow(id,project_id,order_id,milestone,payee,amount,currency,status,release_on,created_at,released_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', rid('es'), o.project_id, o.id, s.i, p.short, s.amount, s.currency, 'released', 'Paid to the seller the day it arrives', t, t);
    s.status = 'released'; s.released_at = t; s.by = 'arrival';
    log(pay, 'platform', `${s.name} ${M} arrived; the licensed institution paid it to ${p.short} the same day (company account ending ${pay.payee.acct}, CNY)`);
    platformSay(o.thread_id, `Platform: ${s.name} ${M} arrived and has been paid to your company account (ending ${pay.payee.acct}). Please start.`, { kind: 'pay_in' });
    say(o.project_id, 'system', `${o.number}: ${s.name} ${M} arrived and was paid to ${p.short}; they start work.`, { order: o.id, pay: true });
  } else {
    run('INSERT INTO escrow(id,project_id,order_id,milestone,payee,amount,currency,status,release_on,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', rid('es'), o.project_id, o.id, s.i, p.short, s.amount, s.currency, 'held', s.release.map(k => COND[k].zh).join(', '), t);
    s.status = 'held';
    log(pay, 'platform', `${s.name} ${M} arrived and is in the licensed institution's escrow account`);
    platformSay(o.thread_id, `Platform: ${s.name} ${M} is in escrow.${s.release.includes('bl') ? ' You can arrange shipment; after shipping, send the B/L copy, commercial invoice and packing list.' : ''}`, { kind: 'pay_in' });
    say(o.project_id, 'system', `${o.number}: ${s.name} ${M} arrived and is in escrow.`, { order: o.id, pay: true });
  }
}
const condsMet = (pay, s) => s.release.every(k => k === 'inspection' ? pay.ev.inspection?.result === 'pass' : k === 'bl' ? !!pay.ev.bl?.verified_at : k === 'arrived' ? !!pay.ev.arrived : k === 'arrival' ? !!s.in_at : false);

// ───────── Documents: inspection reports sent directly by the inspection company, B/L checks (demo: simulated by the platform) ─────────
const AQL = [[50, 8], [90, 13], [150, 20], [280, 32], [500, 50], [1200, 80], [3200, 125], [10000, 200], [35000, 315], [150000, 500], [Infinity, 800]];
function inspectionReport(o, pay) {
  const lines = J(one('SELECT body FROM docs WHERE number=? AND type=? ORDER BY version DESC LIMIT 1', pay.auth.po, 'PO')?.body, {})?.lines || [];
  const qty = lines.reduce((a, l) => a + (Number(l.qty) || 0), 0) || 0;
  const n = (AQL.find(([max]) => qty <= max) || [0, 0])[1];
  const svc = all(`SELECT party_id FROM orders WHERE project_id=? AND kind='inspection' AND status!='cancelled'`, o.project_id)[0];
  const who = svc ? party(svc.party_id).short : 'The agreed third-party inspection company';
  const no = 'QC-' + o.number.replace(/\D/g, '').slice(-6) + '-' + String(Date.now()).slice(-4);
  const body = `(Demo: an inspection report simulated by the platform. Real reports come to the platform directly from the inspection company, never through the factory)\n\nInspection company: ${who}\nReport number: ${no}\nOrder: ${o.number} (PO ${pay.auth.po})\nSampling standard: ISO 2859-1 general inspection level II; AQL critical 0 / major 2.5 / minor 4.0\nLot size: ${qty || '—'}; sample size: ${n || '—'}\n\n${lines.map(l => `· ${l.desc}: ${l.qty} ${l.unit || ''}`).join('\n')}\n\nCritical defects 0 (accept 0)\nMajor defects 1 (accept ${n >= 200 ? 10 : n >= 125 ? 7 : n >= 80 ? 5 : 3})\nMinor defects 2 (accept ${n >= 200 ? 14 : n >= 125 ? 10 : n >= 80 ? 7 : 5})\nQuantity, shipping marks, carton drop: conforming\n\nResult: PASS`;
  const f = saveFile(o.project_id, `${o.number}-inspection-report-${no}.md`, Buffer.from(`# Inspection report ${no}\n\n${body}\n`, 'utf8'));
  const it = addItem(o.project_id, { kind: 'doc', author: 'party', name: `Inspection report ${no}`, text: body, path: f.path, mime: f.mime, size: f.size, status: 'read', reading: body.slice(0, 600), meta: { order_id: o.id, milestone: 'inspection', deliverable: true, party: who, direct: true, demo: true, doc: 'inspection' } });
  return { result: 'pass', item: it.id, no, by: who, at: now() };
}
function blCheck(o, pay) {
  const files = itemsOf(o.project_id).filter(i => i.meta.order_id === o.id && i.meta.milestone === 'ship');
  const txt = files.map(f => f.text || '').join('\n');
  const no = (txt.match(/\b([A-Z]{4}\d{6,12})\b/) || [])[1] || 'COSU' + String(Date.now()).slice(-10);
  const p = party(o.party_id), po = J(one('SELECT body FROM docs WHERE number=? AND type=? ORDER BY version DESC LIMIT 1', pay.auth.po, 'PO')?.body, {}) || {};
  const term = (po.terms || []).find(x => ['incoterm', 'port'].includes(x.key))?.value || '';
  return { no, verified_at: now(), demo: true, files: files.map(f => f.id), checks: [
    `B/L ${no} checked with the shipping line: found, status "on board" (demo: simulated check)`,
    `Shipper = the contract seller ${p.name}`,
    `Goods and quantity: B/L = commercial invoice = packing list = PO (${(po.lines || []).map(l => `${l.desc} ${l.qty}`).join('; ') || '—'})`,
    term ? `Port of loading and Incoterm = contract (${term})` : 'Port of loading = contract',
  ] };
}

// ───────── Each tick (engine calls this every AGENT_TICK_MS; progress = the other side's agent reports progress) ─────────
const PROD = {
  goods: [
    { stage: 'Deposit received, production confirmed' },
    { stage: 'Pre-production sample made; photos and sign-off sheet delivered', needs: ['Pre-production sample photos and sign-off sheet (size, color, workmanship item by item)'], key: 'pp' },
    { stage: 'Bulk production under way' },
    { stage: 'Bulk production finished, waiting for the inspection company' },
  ],
  sample: [{ stage: 'Payment received, sampling started' }, { stage: 'Samples made and photographed', needs: ['Sample photo list and inspection sheet (size, color, workmanship)'], key: 'pp' }, { stage: 'Samples shipped', needs: ['Courier tracking number'], key: 'ship', last: true }],
};
const SHIP = { stage: 'Shipped; B/L copy, commercial invoice and packing list delivered', needs: ['B/L copy (B/L number, vessel, port of loading, port of discharge, shipper, goods, packages)', 'Commercial invoice (CI)', 'Packing list (PL)'], key: 'ship' };
const TELEX = { stage: 'Balance received; telex release done (or original B/L sent, with tracking number)', key: 'telex' };

export async function payTick(o, { progress, attach, wake }) {
  const pay = payOf(o); if (pay?.v !== 2 || o.status === 'cancelled') return;
  if (o.status === 'done' && (pay.ev.telex || !pay.steps.some(s => s.release.includes('bl'))) && (pay.ev.arrived || !pay.steps.some(s => s.release.includes('arrived')))) return;
  const t = now(), p = party(o.party_id), steps = pay.steps;
  const factory = async (st, which) => {
    const r = await progress(o, st.needs || [], false, { stage: st.stage, last: !!st.last });
    post(o.thread_id, 'party', r.text, { kind: 'progress', stage: st.stage });
    trace(o.project_id, p.short, 'progress', o.number, r.text);
    let files = [];
    if (st.needs?.length) {
      const docs = r.deliverables?.length ? r.deliverables : st.needs.map(n => ({ title: n.replace(/ \(.*$/, ''), body: `(Demo document) ${o.number} · ${st.stage}\n${n}: completed under the PO / PI both sides signed.`, demo: true }));
      files = attach(o, which, docs);
    }
    log(pay, 'seller', `${p.short}: ${st.stage}${files.length ? ` (delivered ${files.map(f => f.name).join(', ')})` : ''}`);
    return files;
  };
  // 1) Money you sent: arrives on the next tick
  const sent = steps.find(s => s.status === 'sent');
  if (sent) { arrive(o, pay, sent); return savePay(o.id, pay, 'in_progress'); }
  // 2) Payment deadline: one reminder when passed
  for (const s of steps.filter(s => s.status === 'due' && s.due_at && t > s.due_at && !s.overdue)) {
    s.overdue = true; log(pay, 'platform', `${s.name} is past its payment deadline; the platform reminded the buyer`);
    say(o.project_id, 'system', `${o.number}: ${s.name} ${money(s.amount, s.currency)} is past its payment deadline. Tap "Pay" in the order file.`, { order: o.id, pay: true });
    platformSay(o.thread_id, `Platform: the buyer's ${s.name} is past its payment deadline; the platform has reminded the buyer.`, { kind: 'pay_due' });
    return savePay(o.id, pay, 'waiting');
  }
  // 3) Re-inspection (after a hold): in the demo a simulated result arrives when due
  const ps = steps.find(s => s.status === 'paused' && t >= s.hold.recheck_due && !s.hold.result);
  if (ps) {
    const bad = ['quality', 'quantity'].includes(ps.hold.reason);   // Demo: quality and quantity objections come out "upheld", documents and other come out "not upheld", so both paths can be walked
    const body = `(Demo: a simulated re-inspection result. Real re-inspections are done by the agreed inspection company and the result comes to the platform directly)\n\nObjection: ${HOLD_REASONS[ps.hold.reason]}${ps.hold.note ? ': ' + ps.hold.note : ''}\nRe-inspection: re-sampled to the original standard, documents checked\nResult: ${bad ? 'FAIL (objection upheld)' : 'PASS'}`;
    const f = saveFile(o.project_id, `${o.number}-re-inspection-report.md`, Buffer.from(`# Re-inspection report\n\n${body}\n`, 'utf8'));
    addItem(o.project_id, { kind: 'doc', author: 'party', name: 'Re-inspection report', text: body, path: f.path, mime: f.mime, size: f.size, status: 'read', reading: body.slice(0, 400), meta: { order_id: o.id, milestone: 'recheck', deliverable: true, direct: true, demo: true, doc: 'recheck' } });
    if (bad) {
      ps.hold.result = 'fail';
      log(pay, 'agency', `Re-inspection failed (demo: simulated result): the objection is upheld and the seller pays the re-inspection fee. This installment stays frozen until both owners agree a remedy: discount, rework / replacement, or refund`);
      savePay(o.id, pay, 'waiting');
      platformSay(o.thread_id, `Platform: re-inspection failed; the buyer's objection is upheld (the seller pays the re-inspection fee). ${ps.name} stays frozen in escrow; the remedy (discount / rework or replacement / refund and return) is proposed by the buyer and carried out once both owners agree.`, { kind: 'pay_hold' });
      say(o.project_id, 'system', `${o.number}: re-inspection failed; your objection is upheld. ${ps.name} is still frozen; pick a remedy in the order file (discount, rework or replacement, refund), and once the other side agrees it is carried out.`, { order: o.id, pay: true });
      wake?.(o.project_id, { type: 'recheck_failed', number: o.number, step: ps.name, text: 'Re-inspection failed; the objection is upheld. The remedy is proposed by them in the order file (discount / rework or replacement / refund) and carried out only once the other side agrees; help them compare what each path costs, but do not propose it for them.' });
      return;
    }
    ps.hold.result = 'pass';
    log(pay, 'platform', `Re-inspection passed (demo: simulated result): the objection is not upheld; released per the contract; the buyer pays the re-inspection fee`);
    doRelease(o, pay, ps, 'recheck');
    return;
  }
  // 3b) Change requests / remedies: the simulated seller in person answers; rework / replacement progress and re-check
  const pend = (pay.changes || []).find(c => c.status === 'proposed' && !c.approvals.seller && c.by === 'buyer');
  if (pend && !party(o.party_id).profile?.seller_uid) { simSellerDecide(o, pay, pend); return; }
  const rw = pay.ev.rework;
  if (rw && !rw.done) {
    if (!rw.reported) { await factory({ stage: 'Rework / replacement done, waiting for re-check', key: 'rework' }, 'rework'); rw.reported = now(); return savePay(o.id, pay); }
    const s = steps[rw.step];
    pay.ev.inspection = inspectionReport(o, pay); rw.done = now();
    s.status = 'window'; s.window_ends = addB(now(), WINDOW_DAYS); s.hold = { ...s.hold, closed: now() };
    log(pay, 'agency', `Re-check passed after rework / replacement (${pay.ev.inspection.no}, demo: simulated result). ${s.name} starts a new ${WINDOW_DAYS}-working-day objection window`);
    savePay(o.id, pay, 'waiting');
    say(o.project_id, 'system', `${o.number}: re-check passed after rework / replacement. ${s.name} starts a new ${WINDOW_DAYS}-working-day objection window and is released on the conditions you signed unless you hold it.`, { order: o.id, pay: true });
    return;
  }
  // 4) Objection window: one reminder near the end; automatic release when it ends
  for (const s of steps.filter(s => s.status === 'window')) {
    if (t >= s.window_ends) { if (!pay.auto) continue; doRelease(o, pay, s, 'auto'); return; }
    if (!s.reminded && s.window_ends - t <= (REAL ? 864e5 : DAY_MS)) {
      s.reminded = true;
      say(o.project_id, 'system', `${o.number}: less than 1 working day left in the objection window for ${s.name} ${money(s.amount, s.currency)}. If all is fine, do nothing and it is released on the conditions you signed; if not, tap "Hold for now" in the order file.`, { order: o.id, pay: true });
      return savePay(o.id, pay);
    }
  }
  // 5) Escrowed money whose conditions are all met: open the objection window (no automatic release: wait for your tap)
  for (const s of steps.filter(s => s.status === 'held' && condsMet(pay, s))) {
    if (s.release.includes('owner')) continue;
    s.status = 'window'; s.window_ends = addB(t, WINDOW_DAYS);
    log(pay, 'platform', `All release conditions for ${s.name} are met: ${s.release.map(k => COND[k].en).join(', ')}. Objection window ${WINDOW_DAYS} working days${pay.auto ? '; released automatically unless you hold it' : ' (this order changed its receiving account, so you must tap the release yourself even at the end)'}`);
    savePay(o.id, pay, 'waiting');
    say(o.project_id, 'system', `${o.number}: all release conditions for ${s.name} ${money(s.amount, s.currency)} are met (${s.release.map(k => COND[k].en).join('; ')}). Unless you hold it within ${WINDOW_DAYS} working days, it is released to ${p.short} under the PO you signed; if anything is wrong, tap "Hold for now" in the order file.${clockNote() ? ' (' + clockNote() + ')' : ''}`, { order: o.id, pay: true });
    platformSay(o.thread_id, `Platform: all release conditions for ${s.name} are met; objection window ${WINDOW_DAYS} working days; unless the buyer objects it is released per PO ${pay.auth.po}.`, { kind: 'pay_window' });
    wake?.(o.project_id, { type: 'pay_window', number: o.number, step: s.name, text: `All release conditions for ${s.name} are met and the objection window has started. The inspection report and B/L check are in the order file: read them and say whether they match the brief and the contract; if they match, tell them there is nothing to do; if not, say which point and suggest they tap "Hold for now". You cannot hold or release for them.` });
    return;
  }
  // 6) Production (no work before the deposit arrives)
  const prod = PROD[o.kind] || PROD.goods;
  if (steps.some(s => s.fund === 'signing' && !s.in_at)) return;   // What is due at signing (deposit / full payment) has not arrived: no work starts
  if (pay.prod < prod.length) {
    const st = prod[pay.prod];
    const files = await factory(st, st.key || 'prod');
    pay.prod++;
    if (st.key === 'ship' && o.kind === 'sample') { pay.ev.shipped = { at: t, files: files.map(f => f.id) }; for (const s of steps.filter(s => s.release.includes('owner') && s.status === 'held')) s.ready = true; say(o.project_id, 'system', `${o.number}: the samples have shipped. Once you receive them and they look right, tap "Received, release payment" in the order file.`, { order: o.id, pay: true }); }
    return savePay(o.id, pay, 'in_progress');
  }
  if (o.kind === 'sample') return savePay(o.id, pay);
  // 7) Inspection: the inspection company sends the report directly (demo: simulated by the platform)
  if (!pay.ev.inspection) {
    pay.ev.inspection = inspectionReport(o, pay);
    log(pay, 'agency', `${pay.ev.inspection.by} sent inspection report ${pay.ev.inspection.no} directly: PASS`);
    platformSay(o.thread_id, `Platform: the inspection company sent inspection report ${pay.ev.inspection.no} directly: PASS.`, { kind: 'inspection' });
    const fundNow = steps.filter(s => s.fund === 'inspection' && s.status === 'wait');
    for (const s of fundNow) { s.status = 'due'; s.due_at = addB(t, PAY_DAYS); }
    say(o.project_id, 'system', `${o.number}: the inspection company sent report ${pay.ev.inspection.no} directly; PASS.${fundNow.length ? ` Next: pay ${fundNow.map(s => `${s.name} ${money(s.amount, s.currency)}`).join(', ')} into escrow within ${PAY_DAYS} working days (not straight to the factory); the factory ships once it sees the money in escrow.` : ''}`, { order: o.id, pay: true });
    return savePay(o.id, pay, fundNow.length ? 'waiting' : 'in_progress');
  }
  // 8) Shipment: everything due into escrow before shipping is in
  const needShip = steps.some(s => s.release.includes('bl'));
  if (needShip && !pay.ev.shipped) {
    if (steps.some(s => s.fund === 'inspection' && ['wait', 'due', 'sent'].includes(s.status))) return;
    const files = await factory(SHIP, 'ship');
    pay.ev.shipped = { at: t, files: files.map(f => f.id) };
    return savePay(o.id, pay, 'in_progress');
  }
  // 9) B/L check (with the shipping line + cross-check of documents; demo: simulated)
  if (needShip && !pay.ev.bl) {
    pay.ev.bl = blCheck(o, pay);
    log(pay, 'platform', `B/L copy check passed: ${pay.ev.bl.checks.join('; ')}`);
    platformSay(o.thread_id, `Platform: the B/L copy has been checked (${pay.ev.bl.no}) and matches the commercial invoice, packing list and PO.`, { kind: 'bl' });
    return savePay(o.id, pay);
  }
  // 10) Telex release: within 2 working days after the balance is released; the platform steps in if late
  const shipStep = steps.find(s => s.release.includes('bl'));
  if (shipStep?.status === 'released' && !pay.ev.telex) {
    if (pay.ev.telex_due && t > pay.ev.telex_due && !pay.ev.telex_late) {
      pay.ev.telex_late = true; log(pay, 'platform', 'The factory is past the telex release deadline; the platform is chasing them');
      platformSay(o.thread_id, `Platform: the balance has been released and the telex release deadline (${TELEX_DAYS} working days) has passed. Please do the telex release or send the original B/L now.`, { kind: 'telex_due' });
    }
    const files = await factory(TELEX, 'telex');
    pay.ev.telex = { at: now(), files: files.map(f => f.id) };
    say(o.project_id, 'system', `${o.number}: ${p.short} has done the telex release; the goods can be collected with ID on arrival.`, { order: o.id, pay: true });
    return savePay(o.id, pay);
  }
  // 11) Arrival (orders with retention): in the demo the goods arrive on the tick after the telex release
  if (steps.some(s => s.release.includes('arrived')) && pay.ev.telex && !pay.ev.arrived) {
    pay.ev.arrived = { at: t, demo: true };
    log(pay, 'platform', 'Goods arrived at the destination port (demo: simulated arrival notice)');
    say(o.project_id, 'system', `${o.number}: the goods have arrived at the destination port. The retention's objection window starts now; if anything is wrong on inspection at arrival, tap "Hold for now" in the order file.`, { order: o.id, pay: true });
    return savePay(o.id, pay);
  }
  if (steps.every(s => ['released', 'refunded'].includes(s.status)) && o.status !== 'done') savePay(o.id, pay, 'done');
}

// ───────── For the page: each installment's "who is waiting for what" ─────────
export function stepView(o, pay, s) {
  const t = now(), M = money(s.amount, s.currency), p = party(o.party_id);
  const st = {
    wait: s.fund === 'inspection' ? 'Pay after inspection passes' : 'Not due yet',
    due: `Waiting for your payment of ${M}`,
    sent: 'You sent it; waiting for it to arrive',
    held: s.release.includes('owner') ? (s.ready ? 'Waiting for you to confirm receipt' : `In escrow, waiting for ${p.short} to deliver`) : `In escrow, waiting for ${s.release.filter(k => !(k === 'inspection' ? pay.ev.inspection : k === 'bl' ? pay.ev.bl?.verified_at : pay.ev.arrived)).map(k => ({ inspection: 'inspection report', bl: 'B/L copy check', arrived: 'arrival' }[k])).join(', ') || 'the conditions'}`,
    window: pay.auto ? 'Objection window: released automatically unless you hold it' : 'Conditions met; waiting for you to tap release (receiving account was changed)',
    paused: s.hold?.result === 'fail' ? 'Re-inspection failed: waiting for both sides to agree a remedy' : s.hold?.result ? 'Re-inspection done' : 'You put it on hold; re-inspection under way',
    released: s.type === 'deposit' ? `Paid to ${p.short}` : `Released to ${p.short}`,
    refunded: 'Refunded to you',
  }[s.status] || s.status;
  return { ...s, state: st,   // Time left is computed by the page from due_at / window_ends (including it here would make every poll look changed and redraw constantly)
    conds: s.release.map(k => ({ k, name: COND[k].en, ok: k === 'inspection' ? pay.ev.inspection?.result === 'pass' : k === 'bl' ? !!pay.ev.bl?.verified_at : k === 'arrived' ? !!pay.ev.arrived : k === 'arrival' ? !!s.in_at : k === 'owner' ? s.status === 'released' : false })),
    irreversible: s.status === 'released' };
}
export function payView(o) {
  const pay = payOf(o); if (pay?.v !== 2) return null;
  return { ...pay, remedies: REMEDY, steps: pay.steps.map(s => stepView(o, pay, s)), lines: planLines({ steps: pay.steps }), clauses: planClauses({ steps: pay.steps }), clock: clockNote(), day_ms: DAY_MS, reasons: HOLD_REASONS };
}

// ───────── Change requests (post-signing changes, B-38) and remedies (failed re-inspection): one side proposes, effective only when both owners agree ─────────
// Three remedies: discount (release (1-x%) of this installment, x% refunded to you) / rework or replacement (this installment stays frozen; after a passing re-check a new objection window opens) / refund and return (this installment is refunded to you; goods returned per the contract)
// Change requests: quantity, unit price, lead time, other notes; when quantity or unit price changes -> unpaid installments are recomputed from the new total (paid and escrowed ones stay)
export const REMEDY = { discount: 'Discount', rework: 'Rework / replacement', refund: 'Refund and return' };
const CHANGE_KEYS = { quantity: 'Quantity', unit_price: 'Unit price', lead_time: 'Lead time', note: 'Other' };
const nextCid = (pay) => 'c' + ((pay.changes || []).length + 1);
function poLines(pay) { return J(one('SELECT body FROM docs WHERE number=? AND type=? ORDER BY version DESC LIMIT 1', pay.auth.po, 'PO')?.body, {})?.lines || []; }
const numOf = (v) => Number(String(v ?? '').replace(/[^\d.]/g, ''));
// Current quantity and unit price: the original PO's, changed by each change request that took effect (only single-line POs can change quantity and unit price)
export function currentQP(pay) {
  const lines = poLines(pay); let qty = lines.reduce((a, l) => a + l.qty, 0), unit_price = lines[0]?.unit_price ?? null;
  for (const c of (pay.changes || []).filter(c => c.status === 'effective' && c.kind === 'change')) {
    const q = c.items.find(x => x.key === 'quantity'), u = c.items.find(x => x.key === 'unit_price');
    if (q && numOf(q.to) > 0) qty = numOf(q.to); if (u && numOf(u.to) > 0) unit_price = numOf(u.to);
  }
  return { qty, unit_price, lines: lines.length };
}
export function proposeRemedy(o, i, user_id, { remedy, pct, note = '' } = {}) {
  const pay = payOf(o); need(pay?.v === 2, 'no_plan');
  need(project(o.project_id).user_id === user_id, 'forbidden', null, 403);
  const s = pay.steps[i]; need(s && s.status === 'paused' && s.hold?.result === 'fail', 'not_failed', 'Only an installment that failed re-inspection can get a remedy');
  need(REMEDY[remedy], 'bad_remedy', 'Pick one: discount, rework / replacement, refund and return');
  need(!(pay.changes || []).some(c => c.status === 'proposed' && c.step === i), 'pending', 'This installment already has a remedy waiting for the other side');
  const x = Number(pct);
  if (remedy === 'discount') need(x > 0 && x < 100, 'bad_pct', 'Write a discount percentage from 1 to 99');
  const c = { id: nextCid(pay), kind: 'remedy', step: i, remedy, pct: remedy === 'discount' ? x : null, note: String(note).slice(0, 300), by: 'buyer', at: now(), status: 'proposed', approvals: { buyer: { at: now() } } };
  c.effect = remedy === 'discount' ? `${s.name}: ${money(+(s.amount * (1 - x / 100)).toFixed(2), s.currency)} released to the seller, ${money(+(s.amount * x / 100).toFixed(2), s.currency)} (${x}%) refunded to you` : remedy === 'rework' ? `${s.name} stays frozen; the seller reworks / replaces, and after a passing re-check a new ${WINDOW_DAYS}-working-day objection window opens` : `${s.name} ${money(s.amount, s.currency)} refunded to you; the goods go back to the seller per the contract at the seller's freight cost`;
  (pay.changes ||= []).push(c);
  log(pay, 'owner', `You proposed a remedy: ${REMEDY[remedy]}${c.pct ? ' ' + c.pct + '%' : ''}: ${c.effect}. Waiting for the other side's owner to agree`);
  savePay(o.id, pay);
  platformSay(o.thread_id, `Platform: the buyer in person proposed a remedy for ${s.name}, which failed re-inspection: ${REMEDY[remedy]}${c.pct ? ' ' + c.pct + '%' : ''} (${c.effect})${c.note ? '. Note: ' + c.note : ''}. The seller in person should agree or decline.`, { kind: 'pay_change' });
  return pay;
}
export function proposeChange(o, side, user_id, { items = [], note = '' } = {}) {
  const pay = payOf(o); need(pay?.v === 2, 'no_plan', 'This order has no payment plan');
  if (side === 'buyer') need(project(o.project_id).user_id === user_id, 'forbidden', null, 403);
  else need(party(o.party_id)?.profile?.seller_uid === user_id, 'forbidden', null, 403);
  need(!['done', 'cancelled'].includes(o.status), 'closed', 'This order is already closed');
  need(!(pay.changes || []).some(c => c.status === 'proposed' && c.kind === 'change'), 'pending', 'A change request is already waiting for an answer; deal with that one first');
  const its = (items || []).filter(x => CHANGE_KEYS[x.key] && String(x.to ?? '').trim()).map(x => ({ key: x.key, to: String(x.to).trim().slice(0, 120) }));
  need(its.length || String(note).trim(), 'empty', 'Say what to change');
  const qp = currentQP(pay), cur = { quantity: qp.qty, unit_price: qp.unit_price };
  const qty = its.find(x => x.key === 'quantity'), up = its.find(x => x.key === 'unit_price');
  let total_to = null;
  if (qty || up) {
    need(qp.lines === 1, 'multi_line', 'This PO has several lines; quantity and unit price must be negotiated in the Deal Room with a new terms version');
    const q = qty ? numOf(qty.to) : cur.quantity, u = up ? numOf(up.to) : cur.unit_price;
    need(q > 0 && u > 0, 'bad_number', 'Write quantity and unit price as single numbers');
    total_to = +(q * u).toFixed(2);
    const locked = pay.steps.filter(x => !['wait', 'due'].includes(x.status)).reduce((a, x) => a + x.amount, 0);
    need(total_to >= locked, 'below_paid', `The new total ${money(total_to, o.currency)} is less than the ${money(locked, o.currency)} already paid or in escrow: that needs a refund, not a change request`);
    if (qty) qty.from = String(cur.quantity); if (up) up.from = String(cur.unit_price);
  }
  const c = { id: nextCid(pay), kind: 'change', items: its, note: String(note).slice(0, 300), by: side, at: now(), status: 'proposed', approvals: { [side]: { at: now() } }, total_from: o.amount, total_to };
  c.effect = [its.map(x => `${CHANGE_KEYS[x.key]}${x.from ? ' ' + x.from + ' →' : ''} ${x.to}`).join('; '), total_to != null ? `Total ${money(o.amount, o.currency)} -> ${money(total_to, o.currency)}; unpaid installments recomputed from the new total` : ''].filter(Boolean).join('; ');
  (pay.changes ||= []).push(c);
  log(pay, side === 'buyer' ? 'owner' : 'seller', `${side === 'buyer' ? 'You' : party(o.party_id).short} sent change request ${c.id}: ${c.effect}. Waiting for the other side's owner to agree`);
  savePay(o.id, pay);
  platformSay(o.thread_id, `Platform: the ${side === 'buyer' ? 'buyer' : 'seller'} in person sent change request ${c.id}: ${c.effect}${c.note ? '. Note: ' + c.note : ''}. It takes effect once the other side's owner agrees, as an addendum to the PO / PI.`, { kind: 'pay_change' });
  if (side === 'seller') say(o.project_id, 'system', `${o.number}: ${party(o.party_id).short} sent a change request: ${c.effect}. Agree or disagree in the order file.`, { order: o.id, pay: true });
  return pay;
}
// The other side's owner agrees / declines (the buyer in the order file, the seller in the seller workspace; simulated sellers answer by simple rules)
export function decideChange(o, cid, side, user_id, ok, reason = '') {
  const pay = payOf(o); need(pay?.v === 2, 'no_plan');
  if (side === 'buyer') need(project(o.project_id).user_id === user_id, 'forbidden', null, 403);
  else if (user_id !== 'sim') need(party(o.party_id)?.profile?.seller_uid === user_id, 'forbidden', null, 403);
  const c = (pay.changes || []).find(x => x.id === cid); need(c && c.status === 'proposed', 'closed', 'This one has already been handled');
  need(!c.approvals[side], 'yours', 'You sent this yourself; waiting for the other side');
  if (!ok) {
    c.status = 'rejected'; c.reason = String(reason).slice(0, 200); c.decided_at = now();
    log(pay, side === 'buyer' ? 'owner' : 'seller', `${side === 'buyer' ? 'You' : party(o.party_id).short} did not agree to ${c.kind === 'remedy' ? 'the remedy' : 'change request ' + c.id}${c.reason ? ': ' + c.reason : ''}`);
    savePay(o.id, pay);
    platformSay(o.thread_id, `Platform: the ${side === 'buyer' ? 'buyer' : 'seller'} in person did not agree to ${c.kind === 'remedy' ? 'the remedy' : 'change request ' + c.id}${c.reason ? ' (' + c.reason + ')' : ''}. You can keep talking in the Deal Room and propose another.`, { kind: 'pay_change' });
    if (side === 'seller') say(o.project_id, 'system', `${o.number}: ${party(o.party_id).short} did not agree to ${c.kind === 'remedy' ? 'your remedy' : 'the change request'}${c.reason ? ': ' + c.reason : ''}. You can talk in the Deal Room and propose another.`, { order: o.id, pay: true });
    return pay;
  }
  c.approvals[side] = { at: now() }; c.status = 'effective'; c.decided_at = now();
  applyChange(o, pay, c);
  return payOf(one('SELECT * FROM orders WHERE id=?', o.id)) && pay;
}
function applyChange(o, pay, c) {
  const p = party(o.party_id), t = now();
  if (c.kind === 'remedy') {
    const s = pay.steps[c.step];
    if (c.remedy === 'discount') {
      const rel = +(s.amount * (1 - c.pct / 100)).toFixed(2), back = +(s.amount - rel).toFixed(2);
      run(`UPDATE escrow SET amount=?, status='released', released_at=? WHERE order_id=? AND milestone=? AND status='held'`, rel, t, o.id, s.i);
      run('INSERT INTO escrow(id,project_id,order_id,milestone,payee,amount,currency,status,release_on,created_at,released_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', rid('es'), o.project_id, o.id, s.i, p.short, back, s.currency, 'refunded', `${c.pct}% discount refunded to the buyer`, t, t);
      s.status = 'released'; s.released_at = t; s.by = 'remedy'; s.adjusted = { release: rel, refund: back, pct: c.pct };
      if (s.release.includes('bl')) pay.ev.telex_due = addB(t, TELEX_DAYS);
      log(pay, 'platform', `Both owners agreed a ${c.pct}% discount: ${money(rel, s.currency)} released to ${p.short}, ${money(back, s.currency)} refunded to you`);
    } else if (c.remedy === 'rework') {
      s.status = 'held'; pay.ev.rework = { step: s.i, at: t };
      log(pay, 'platform', `Both owners agreed rework / replacement: ${s.name} stays frozen; once the seller finishes and the re-check passes, a new objection window opens`);
    } else {
      run(`UPDATE escrow SET status='refunded', released_at=? WHERE order_id=? AND milestone=? AND status='held'`, t, o.id, s.i);
      s.status = 'refunded'; s.refunded_at = t;
      log(pay, 'platform', `Both owners agreed refund and return: ${s.name} ${money(s.amount, s.currency)} refunded to you; the goods go back to the seller per the contract at the seller's freight cost (return logistics are not simulated in the demo)`);
    }
  } else if (c.total_to != null) {
    // Unpaid installments recomputed from the new total: new total - paid / escrowed, split in the original proportions
    const locked = pay.steps.filter(x => !['wait', 'due'].includes(x.status)), open_ = pay.steps.filter(x => ['wait', 'due'].includes(x.status));
    const left = +(c.total_to - locked.reduce((a, x) => a + x.amount, 0)).toFixed(2), pctSum = open_.reduce((a, x) => a + x.pct, 0) || 1;
    let rest = Math.round(left * 100);
    open_.forEach((x, k) => { const amt = k === open_.length - 1 ? rest : Math.round(left * 100 * x.pct / pctSum); rest -= amt; x.amount_before = x.amount; x.amount = amt / 100; });
    run('UPDATE orders SET amount=? WHERE id=?', c.total_to, o.id);
    log(pay, 'platform', `Change request ${c.id} agreed by both owners and in effect: ${c.effect}. ${open_.map(x => `${x.name} ${money(x.amount_before, x.currency)} -> ${money(x.amount, x.currency)}`).join('; ')}`);
  } else log(pay, 'platform', `Change request ${c.id} agreed by both owners and in effect: ${c.effect}`);
  const done = pay.steps.every(x => ['released', 'refunded'].includes(x.status));
  savePay(o.id, pay, done ? 'done' : pay.steps.some(x => x.status === 'window') ? 'waiting' : 'in_progress');
  platformSay(o.thread_id, `Platform: both owners agreed ${c.kind === 'remedy' ? 'the remedy' : 'change request ' + c.id}; carrying it out: ${c.effect}.`, { kind: 'pay_change' });
  say(o.project_id, 'system', `${o.number}: both sides agreed ${c.kind === 'remedy' ? 'the remedy' : 'the change request'}; it has been carried out: ${c.effect}.`, { order: o.id, pay: true });
  trace(o.project_id, 'Platform', 'money', 'change', `${o.number} ${c.kind} ${c.id} in effect`);
}
// The simulated seller in person: remedies: accept a discount of at most 30%, accept rework / replacement, accept refunds; change requests: refuse price cuts over 5%, accept the rest
function simSellerDecide(o, pay, c) {
  let ok = true, why = '';
  if (c.kind === 'remedy' && c.remedy === 'discount' && c.pct > 30) { ok = false; why = `A ${c.pct}% discount is too much: at most 30%, or we rework / replace`; }
  const up = c.kind === 'change' && c.items.find(x => x.key === 'unit_price');
  if (up && Number(up.from) > 0 && Number(String(up.to).replace(/[^\d.]/g, '')) < Number(up.from) * 0.95) { ok = false; why = 'We cannot cut the unit price by more than 5%; with a bigger quantity we can talk again'; }
  decideChange(o, c.id, 'seller', 'sim', ok, why);
}
