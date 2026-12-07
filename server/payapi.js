// APIs for payments, the order file, My to-do and the document center (12-02 page structure one: "My to-do" + one order file per order + document center)
// Every money step (pay, hold, withdraw an objection, release now) can only be tapped by the owner; the agent has none of these tools.
import { one, all, J, need, now } from './db.js';
import { project, party, itemsOf, msgsOf, say } from './store.js';
import { order, ordersOf, approvalsOf } from './money.js';
import { payOf, payView, markSent, holdStep, unholdStep, releaseNow, requestPayeeChange, DAY_MS, proposeRemedy, proposeChange, decideChange, REMEDY } from './pay.js';
import { docGet, docsOf } from './deal.js';
import { money } from './fx.js';

const DOC_KIND = { inspection: ['Quality', 'Inspection report'], recheck: ['Quality', 'Re-inspection report'], pp: ['Quality', 'Pre-production sample'], ship: ['Logistics', 'Shipping documents'], telex: ['Logistics', 'Telex release / original B/L'] };
const fileKind = (i) => {
  if (i.meta.doc && DOC_KIND[i.meta.doc]) return DOC_KIND[i.meta.doc];
  const n = String(i.name || '');
  if (/bill of lading|B\/L/i.test(n)) return ['Logistics', 'B/L copy'];
  if (/Commercial Invoice|\bCI\b/i.test(n)) return ['Logistics', 'Commercial invoice'];
  if (/Packing|\bPL\b/i.test(n)) return ['Logistics', 'Packing list'];
  if (/telex|original B\/L/i.test(n)) return ['Logistics', 'Telex release / original B/L'];
  if (/inspection|AQL/i.test(n)) return ['Quality', 'Inspection report'];
  if (/pre-production|sample/i.test(n)) return ['Quality', 'Pre-production sample'];
  return DOC_KIND[i.meta.milestone] || ['Other', 'Delivery file'];
};
const docRow = (d, pj) => ({ id: d.id, src: 'doc', group: 'Contract', type: d.type, title: `${d.type === 'PO' ? 'Purchase order' : 'Proforma invoice'} ${d.number}`, number: d.number, version: d.version, status: d.status,
  dir: d.type === 'PO' ? 'out' : 'in', effective: d.status === 'signed', superseded: d.status === 'superseded', amount: money(d.body.total, d.body.currency), signs: Object.keys(d.signs || {}),
  waiting_me: (d.type === 'PO' && d.status === 'draft') || (d.type === 'PI' && ['sent', 'partially_signed'].includes(d.status) && !d.signs?.buyer),
  url: d.pdf ? `/api/docs/${d.id}/pdf` : '', room: d.thread_id, project: pj.id, project_title: pj.title || '', at: d.updated_at || d.created_at });
const fileRow = (i, o, pj) => { const [group, type] = fileKind(i); return { id: i.id, src: 'file', group, type, title: i.name, dir: 'in', effective: true, direct: !!i.meta.direct, demo: !!i.meta.demo, from: i.meta.party || '', order: o?.id, order_number: o?.number, url: `/api/file/${i.id}`, project: pj.id, project_title: pj.title || '', at: i.created_at }; };
const changeRows = (o, pay, pj) => (pay.changes || []).filter(c => c.status === 'effective').map(c => ({ id: `${o.id}-${c.id}`, src: 'change', group: 'Contract', type: c.kind === 'remedy' ? 'Remedy' : 'Change request', title: `${c.kind === 'remedy' ? 'Remedy · ' + REMEDY[c.remedy] + (c.pct ? ' ' + c.pct + '%' : '') : 'Change request ' + c.id}: ${c.effect}`, dir: c.by === 'buyer' ? 'out' : 'in', effective: true, order: o.id, order_number: o.number, project: pj.id, project_title: pj.title || '', at: c.decided_at || c.at }));
const moneyRows = (o, pay, pj) => pay.steps.flatMap(s => [
  s.sent_at ? { id: `${o.id}-${s.i}-sent`, src: 'pay', group: 'Funds', type: 'Payment', title: `${s.name} · you sent it (reference ${o.number}-${s.i + 1})`, dir: 'out', effective: true, amount: money(s.amount, s.currency), order: o.id, order_number: o.number, project: pj.id, project_title: pj.title || '', at: s.sent_at } : null,
  s.released_at ? { id: `${o.id}-${s.i}-rel`, src: 'pay', group: 'Funds', type: s.type === 'deposit' ? 'Paid to seller' : 'Release', title: `${s.name} · ${s.type === 'deposit' ? 'received and paid to' : 'released to'} ${party(o.party_id).short} (company account ending ${pay.payee.acct})`, dir: 'out', effective: true, amount: money(s.amount, s.currency), order: o.id, order_number: o.number, project: pj.id, project_title: pj.title || '', at: s.released_at } : null,
]).filter(Boolean);

const myProjects = (user) => all('SELECT id FROM projects WHERE user_id=? ORDER BY updated_at DESC', user.id).map(r => project(r.id)).filter(Boolean);

// Order file
export function archive(o, pj) {
  const pay = payView(o);
  const docs = docsOf(o.thread_id).map(d => docRow(d, pj));
  const files = itemsOf(pj.id).filter(i => i.meta.order_id === o.id).map(i => fileRow(i, o, pj));
  const terms = all('SELECT id, version, state, items, approvals, created_at FROM terms WHERE thread_id=? ORDER BY version', o.thread_id).map(t => ({ ...t, items: J(t.items, []), approvals: Object.keys(J(t.approvals, {})) }));
  const p = party(o.party_id);
  const msgs = msgsOf(o.thread_id).filter(m => m.created_at >= o.created_at && ['progress', 'pay', 'pay_in', 'pay_hold', 'pay_window', 'pay_due', 'release', 'inspection', 'bl', 'telex_due', 'pay_plan', 'pay_payee'].includes(m.payload?.kind)).slice(-40).map(m => ({ seq: m.seq, sender: m.sender, text: m.text, at: m.created_at }));
  return { order: { id: o.id, number: o.number, kind: o.kind, title: o.title, amount: o.amount, currency: o.currency, status: o.status, created_at: o.created_at, terms: o.terms }, pay,
    party: { id: p.id, name: p.name, short: p.short, city: p.city, sim: !p.profile?.seller_uid }, project: { id: pj.id, title: pj.title || '', lang: 'en' }, room: o.thread_id,
    docs: [...docs, ...(pay ? changeRows(o, payOf(o), pj) : [])], files, money: pay ? moneyRows(o, payOf(o), pj) : [], terms, msgs };
}

// My to-do: waiting for me to sign, pay, objection window, confirm receipt, decide, answer
export function todoOf(user) {
  const out = [];
  for (const pj of myProjects(user)) {
    const base = { project: pj.id, project_title: pj.title || '' };
    // Titles are sent as structured fields; agent-written decision cards and questions keep their original text
    for (const a of approvalsOf(pj.id).filter(a => a.status === 'open')) out.push({ ...base, kind: 'decide', title: a.title, tpl: a.kind === 'release' ? (/pre-production/i.test(a.title) ? 'pp' : 'done') : '', order_number: (a.title.match(/EQ-[A-Z]+-\d+-\d+/) || [])[0] || '', go: `/p/${pj.id}`, at: a.created_at });
    if ((pj.asks || []).length) out.push({ ...base, kind: 'answer', title: pj.asks[0].q + (pj.asks.length > 1 ? ` (${pj.asks.length - 1} more)` : ''), go: `/p/${pj.id}`, at: pj.updated_at });
    for (const d of all(`SELECT id FROM docs WHERE project_id=? AND status IN ('draft','sent','partially_signed')`, pj.id).map(r => docGet(r.id))) {
      const r = docRow(d, pj); if (!r.waiting_me) continue;
      out.push({ ...base, kind: 'sign', doc_type: d.type, doc_number: d.number, doc_version: d.version, party: party(one('SELECT party_id FROM threads WHERE id=?', d.thread_id)?.party_id)?.short || '', title: d.type === 'PO' ? `PO ${d.number} v${d.version}: send and sign` : `PI ${d.number} v${d.version}: ${party(one('SELECT party_id FROM threads WHERE id=?', d.thread_id)?.party_id)?.short || 'the other side'} signed; your signature next`, amount: r.amount, go: `/p/${pj.id}?room=${d.thread_id}`, at: d.updated_at || d.created_at });
    }
    for (const o of ordersOf(pj.id)) {
      const pv = payView(o); if (!pv) continue;
      for (const c of (pv.changes || []).filter(c => c.status === 'proposed' && c.by === 'seller')) out.push({ ...base, kind: 'change', order: o.id, order_number: o.number, title: `${o.number} · ${party(o.party_id).short} sent a change request: ${c.effect}`, go: `/o/${o.id}` });
      for (const s of pv.steps) {
        const row = { ...base, order: o.id, order_number: o.number, step: s.i, step_type: s.type, step_pct: s.pct, steps_n: pv.steps.length, auto: pv.auto, amount: money(s.amount, s.currency), go: `/o/${o.id}` };
        if (s.status === 'due') out.push({ ...row, kind: 'pay', title: `${o.number} · ${s.name}: waiting for your payment`, due: s.due_at, overdue: !!s.overdue });
        if (s.status === 'window') out.push({ ...row, kind: 'window', title: `${o.number} · ${s.name}: objection window, ${pv.auto ? 'released automatically unless you hold it' : 'waiting for you to release it'}`, due: s.window_ends });
        if (s.status === 'held' && s.ready) out.push({ ...row, kind: 'confirm', title: `${o.number} · ${s.name}: release once you have received it` });
        if (s.status === 'paused' && s.hold?.result === 'fail' && !(pv.changes || []).some(c => c.status === 'proposed' && c.step === s.i)) out.push({ ...row, kind: 'remedy', title: `${o.number} · ${s.name}: re-inspection failed; propose a remedy` });
        else if (s.status === 'paused') out.push({ ...row, kind: 'paused', title: `${o.number} · ${s.name}: you put it on hold; re-inspection under way`, due: s.hold?.recheck_due });
      }
    }
  }
  const W = { pay: 0, sign: 1, remedy: 2, change: 2, confirm: 3, window: 4, decide: 5, answer: 6, paused: 7 };
  return out.sort((a, b) => (a.due || 9e15) - (b.due || 9e15) || W[a.kind] - W[b.kind] || (b.at || 0) - (a.at || 0));
}

// Document center: contracts (PO / PI), quality, logistics, funds
export function docCenter(user) {
  const rows = [];
  for (const pj of myProjects(user)) {
    for (const d of all('SELECT id FROM docs WHERE project_id=?', pj.id).map(r => docGet(r.id))) rows.push(docRow(d, pj));
    const os = ordersOf(pj.id);
    for (const i of itemsOf(pj.id).filter(i => i.meta.order_id)) rows.push(fileRow(i, os.find(o => o.id === i.meta.order_id), pj));
    for (const o of os) { const pay = payOf(o); if (pay?.v === 2) rows.push(...moneyRows(o, pay, pj), ...changeRows(o, pay, pj)); }
  }
  for (const r of rows.filter(r => r.src === 'doc')) { const o = one('SELECT id, number FROM orders WHERE thread_id=? ORDER BY created_at DESC LIMIT 1', r.room); if (o) { r.order = o.id; r.order_number = o.number; } }
  return rows.sort((a, b) => (b.at || 0) - (a.at || 0));
}

const ownOrder = (user, id) => { const o = order(id); need(o, 'no_order', 'No such order', 404); const pj = project(o.project_id); need(pj?.user_id === user.id, 'no_order', 'No such order', 404); return [o, pj]; };
export const PAY_ROUTES = (json, hooks = {}) => [
  ['GET', /^\/api\/orders\/(\w+)$/, async (req, u, user, [id]) => { const [o, pj] = ownOrder(user, id); return archive(o, pj); }],
  ['GET', /^\/api\/todo$/, async (req, u, user) => ({ items: todoOf(user), day_ms: DAY_MS })],
  ['GET', /^\/api\/docs$/, async (req, u, user) => ({ rows: docCenter(user) })],
  // Owner taps: pay (demo: simulated transfer), hold, withdraw the objection, release now / release on receipt
  ['POST', /^\/api\/orders\/(\w+)\/(pay|hold|unhold|release-now)$/, async (req, u, user, [id, act]) => {
    const [o, pj] = ownOrder(user, id); const b = await json(req); const i = Number(b.step);
    need(Number.isInteger(i), 'bad_step', 'Which payment?');
    if (act === 'pay') markSent(o, i, user.id);
    if (act === 'hold') holdStep(o, i, user.id, { reason: b.reason, note: b.note });
    if (act === 'unhold') unholdStep(o, i, user.id);
    if (act === 'release-now') releaseNow(o, i, user.id);
    if (act === 'hold') hooks.wake?.(pj.id, { type: 'pay_hold', number: o.number, text: `The owner put a payment on ${o.number} on hold (${b.reason}${b.note ? ': ' + b.note : ''}). Re-inspection is being arranged; go through the evidence with them (inspection report, B/L, contract terms) and tell them which points hold up. Do not withdraw the hold or release money for them.` });
    return archive(order(id), pj);
  }],
  ['POST', /^\/api\/orders\/(\w+)\/(remedy|change)$/, async (req, u, user, [id, act]) => {
    const [o, pj] = ownOrder(user, id); const b = await json(req);
    if (act === 'remedy') proposeRemedy(o, Number(b.step), user.id, b); else proposeChange(o, 'buyer', user.id, b);
    return archive(order(id), pj);
  }],
  ['POST', /^\/api\/orders\/(\w+)\/changes\/(\w+)\/(accept|reject)$/, async (req, u, user, [id, cid, act]) => {
    const [o, pj] = ownOrder(user, id); const b = await json(req);
    decideChange(o, cid, 'buyer', user.id, act === 'accept', b.reason);
    return archive(order(id), pj);
  }],
  // Seller workspace: send change requests, answer the buyer's remedies / change requests (only this order's seller)
  ['POST', /^\/api\/seller\/orders\/(\w+)\/change$/, async (req, u, user, [id]) => { const o = order(id); need(o, 'no_order', null, 404); proposeChange(o, 'seller', user.id, await json(req)); return { ok: true, changes: payOf(order(id))?.changes || [] }; }],
  ['POST', /^\/api\/seller\/orders\/(\w+)\/changes\/(\w+)\/(accept|reject)$/, async (req, u, user, [id, cid, act]) => { const o = order(id); need(o, 'no_order', null, 404); const b = await json(req); decideChange(o, cid, 'seller', user.id, act === 'accept', b.reason); return { ok: true, changes: payOf(order(id))?.changes || [] }; }],
  // Seller asks to change the receiving account (seller workspace): needs both signatures and an independent check; once changed, this order no longer releases automatically
  ['POST', /^\/api\/seller\/orders\/(\w+)\/payee$/, async (req, u, user, [id]) => {
    const o = order(id); need(o, 'no_order', null, 404);
    need(party(o.party_id)?.profile?.seller_uid === user.id, 'forbidden', 'Only this order\'s seller can ask for this', 403);
    const b = await json(req); need(/\d{4}/.test(String(b.acct || '')), 'bad_acct', 'Write at least the last 4 digits of the new account number');
    requestPayeeChange(o, b); return { ok: true };
  }],
];
