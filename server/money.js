// Money and decisions: the platform's rules live here, not in the model.
//   - Your agent can only ask you to decide (decision card); it cannot pay, order or sign on its own.
//   - Booking a supplier: the platform computes the amount from the other side's quote; numbers written by the model are not trusted.
//   - Money goes into escrow first; on delivery (or at a milestone) the platform shows a "confirm release" card and pays only when you tap it; cancelling refunds it.
//   - Identity check before the first payment: passes in one click in the demo (decided 2026-11-30: no sign-in / verification forms).
import { one, all, run, now, rid, J, S, nextNumber, Fail, need } from './db.js';
import { project, thread, post, say, trace, bump, party, addItem, saveFile, itemsOf } from './store.js';
import { SERVICE_NAME } from './network.js';
import { t as say_ } from './i18n.js';
import { money, convert } from './fx.js';

const PREFIX = { goods: 'PO', sample: 'SMP', vvisit: 'VID', visit: 'VIS', audit: 'AUD', inspection: 'INS', lab: 'LAB', design: 'DES', engineering: 'ENG', freight: 'FRT', consol: 'CSL', fulfil: 'FUL', expert: 'EXP' };
const SHIP_SAMPLE = 35;   // Sample courier: fixed price in the demo

export function approval(id) { const a = one('SELECT * FROM approvals WHERE id=?', id); return a ? { ...a, options: J(a.options, []), action: J(a.action, null), meta: J(a.meta, {}) } : null; }
export const approvalsOf = (pid) => all('SELECT * FROM approvals WHERE project_id=? ORDER BY created_at', pid).map(a => ({ ...a, options: J(a.options, []), action: J(a.action, null), meta: J(a.meta, {}) }));
export const ordersOf = (pid) => all('SELECT * FROM orders WHERE project_id=? ORDER BY created_at', pid).map(o => ({ ...o, terms: J(o.terms, {}), milestones: J(o.milestones, []), pay: J(o.pay, null) }));
export function order(id) { const o = one('SELECT * FROM orders WHERE id=?', id); return o ? { ...o, terms: J(o.terms, {}), milestones: J(o.milestones, []), pay: J(o.pay, null) } : null; }
export const escrowOf = (pid) => all('SELECT * FROM escrow WHERE project_id=? ORDER BY created_at', pid);

// Compute the amount from the other side's quote (numbers written by the model are not trusted)
export function priceBooking(b, pj) {
  const t = thread(b.thread_id);
  need(t && t.project_id === pj.id, 'no_thread', 'No such conversation');
  const o = t.offer;
  need(o, 'no_offer', `${party(t.party_id).short} has not quoted yet; wait for the quote`);
  const what = b.what || (t.topic === 'service' ? 'service' : 'goods');
  if (what === 'service') {
    need(o.price != null || o.total != null, 'no_price', 'The other side\'s quote has no price');
    // 2026-12-01 second round: an inspection was quoted at "USD 248 / man-day" with an all-in USD 771 in the notes, but escrow took only 248. Now the all-in total is charged; without a total, unit price x quantity
    const amount = o.total != null ? Number(o.total) : Number(o.price) * (Number(b.qty) || Number(o.qty) || 1);
    return { kind: t.service || 'service', title: SERVICE_NAME[t.service] || 'Service', amount: +amount.toFixed(2), currency: o.currency || 'USD', terms: { ...o }, thread: t };
  }
  if (what === 'sample') {
    const models = Math.max(1, Number(b.models) || 1);
    const fee = Number(o.sample_fee ?? 0), cur = o.currency || 'USD';
    const ship = cur === 'USD' ? SHIP_SAMPLE : Math.round(convert(SHIP_SAMPLE, 'USD', cur) || SHIP_SAMPLE);   // CNY orders: courier also in CNY
    return { kind: 'sample', title: 'Sampling', amount: +(fee * models + ship).toFixed(2), currency: cur, terms: { models, sample_fee: fee, shipping: ship, sample_days: o.sample_days, notes: o.notes, currency: cur }, thread: t };
  }
  // Bulk order: unit price x quantity
  need(o.items?.length, 'no_items', 'The other side\'s quote has no unit price');
  const qtyDefault = Number(String(pj.fields.quantity?.value || '').replace(/[,]/g, '').match(/\d+/)?.[0]) || 0;
  const items = o.items.map(it => ({ ...it, qty: Number(b.qty) || Number(it.qty) || qtyDefault || Number(it.moq) || 0 }));
  need(items.every(i => i.qty > 0), 'no_qty', 'The quantity is not set yet');
  const amount = +items.reduce((s, i) => s + i.unit_price * i.qty, 0).toFixed(2);
  return { kind: 'goods', title: 'Bulk order', amount, currency: o.currency || 'USD', terms: { items, payment: o.payment, incoterm: o.incoterm, lead_days: items[0]?.lead_days, notes: o.notes, currency: o.currency || 'USD', tax_included: !!o.tax_included }, thread: t };
}

// Your agent asks you to decide
export function createApproval(pj, { kind = 'choose', title, body = '', options = [], recommended = 0 }) {
  need(title && options.length >= 1, 'bad_approval', 'A decision card needs a title and options');
  const opts = options.slice(0, 5).map((o, i) => {
    const out = { label: String(o.label || '').slice(0, 60), detail: String(o.detail || '').slice(0, 420) };
    if (o.book) {
      // Amounts are computed only by the platform from the other side's quote; numbers written into the options would clash with the platform's (01:48 a card said CNY 19,700-22,000 while the platform computed CNY 233)
      const txt = `${o.label || ''} ${o.detail || ''}`;
      need(!/\d[\d,.]*\s*(?:yuan|USD|CNY|RMB|EUR|\$)|[¥$€]\s*\d/i.test(txt), 'price_in_text', 'Do not write amounts into order card options: the platform computes them from the other side\'s quote and adds "Total ..." itself. To compare options, make one card per option, each tied to that supplier\'s quote; a total across several suppliers (factory + freight + insurance) goes in the body as an explanation, not as an order amount');
      if (o.book.what === 'sample') { const t0 = one('SELECT offer, project_id FROM threads WHERE id=?', o.book.thread_id); const of0 = J(t0?.offer, {}) || {}; need(Number(of0.sample_fee) > 0, 'no_sample_fee', 'The other side did not quote a sample fee (it is 0 or missing), so this cannot be booked as sampling. If the prototype / sample itself is what is being bought, book it at their unit price x quantity (what = goods)'); }
      const pr = priceBooking(o.book, pj);
      out.book = { thread_id: o.book.thread_id, what: o.book.what || (pr.kind === 'goods' ? 'goods' : pr.kind === 'sample' ? 'sample' : 'service'), qty: o.book.qty, models: o.book.models };
      out.amount = pr.amount; out.currency = pr.currency; out.party = party(pr.thread.party_id).short;
      const M = (a) => money(a, pr.currency);
      const how = pr.kind === 'sample' ? say_(pj.lang, 'how_sample', M(pr.terms.sample_fee), pr.terms.models, M(pr.terms.shipping)) : pr.kind === 'goods' ? say_(pj.lang, 'how_goods', pr.terms.items.map(i => `${i.qty} × ${M(i.unit_price)}`).join(' + ')) : say_(pj.lang, 'how_service', M(pr.amount));
      out.detail = [out.detail, say_(pj.lang, 'total', M(pr.amount), how) + (pr.terms.tax_included ? say_(pj.lang, 'vat_in') : '')].filter(Boolean).join(' · ');
    }
    if (o.source) out.source = o.source;   // Start sourcing: the platform sends only when the owner taps
    if (o.human) out.human = o.human;     // Ask a person: a ticket opens only when the owner taps
    if (o.fill) out.fill = o.fill;
    return out;
  });
  // One open card per matter: same title, or ordering the same set of conversations, replaces the old card
  const threadsOfNew = new Set(opts.filter(o => o.book).map(o => o.book.thread_id));
  for (const old of approvalsOf(pj.id).filter(a => a.status === 'open' && a.kind !== 'release')) {
    // 12-02 UI test: "What next?" and "How do we relax this?" were open at the same time; only the newest card of a kind (choose / source) is kept
    if (old.title === title || old.options.some(o => o.book && threadsOfNew.has(o.book.thread_id)) || (old.kind === kind && ['choose', 'source'].includes(kind))) run(`UPDATE approvals SET status='replaced' WHERE id=?`, old.id);
  }
  const id = rid('ap');
  run('INSERT INTO approvals(id,project_id,kind,title,body,options,recommended,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)', id, pj.id, kind, String(title).slice(0, 80), String(body).slice(0, 800), S(opts), Math.max(0, Math.min(opts.length - 1, Number(recommended) || 0)), 'open', now());
  bump(pj.id);
  return approval(id);
}

// The owner tapped a decision card: the platform acts (book, release, cancel) and then wakes your agent
export function answerApproval(user_id, id, index, note = '') {
  const a = approval(id);
  need(a && a.status === 'open', 'closed', 'This card has already been handled');
  const pj = project(a.project_id);
  need(pj.user_id === user_id, 'forbidden', null, 403);
  const opt = a.options[index];
  need(opt, 'bad_option', 'No such option');
  let result = '';
  if (opt.book) result = book(pj, opt.book, user_id);
  if (opt.release) result = release(opt.release.order_id, opt.release.milestone, user_id);
  if (opt.cancel) result = cancel(opt.cancel.order_id, user_id);
  if (opt.source && pj.status !== 'active') saveStatus(pj.id);
  run('UPDATE approvals SET status=?, answer=?, note=?, answered_at=? WHERE id=?', 'answered', opt.label, String(note || '').slice(0, 300), now(), id);
  say(pj.id, 'owner', say_(pj.lang, 'decided', a.title, opt.label, note), { approval: id });
  if (result) say(pj.id, 'system', result);
  return { approval: approval(id), result, source: opt.source || null, fill: opt.fill || null, human: opt.human || null };
}

function ensureKyc(user_id, lang) {
  if (one('SELECT 1 FROM kyc WHERE user_id=?', user_id)) return '';
  const u = one('SELECT name FROM users WHERE id=?', user_id);
  run('INSERT INTO kyc(user_id,name,status,created_at) VALUES(?,?,?,?)', user_id, u?.name || '', 'verified', now());
  return say_(lang, 'kyc');
}

function book(pj, b, user_id) {
  const pr = priceBooking(b, pj);
  const kyc = ensureKyc(user_id, pj.lang);
  const kind = pr.kind;
  const milestones = kind === 'goods'
    ? [{ name: 'Deposit 30%', pct: 30, release_on: 'After you approve the pre-production sample', status: 'held' }, { name: 'Balance 70%', pct: 70, release_on: 'After inspection passes and the B/L is uploaded', status: 'held' }]
    : [{ name: 'Full payment', pct: 100, release_on: kind === 'sample' ? 'After you receive and approve the samples' : 'After you confirm delivery', status: 'held' }];
  const id = rid('od');
  const number = nextNumber(PREFIX[kind] || 'SRV');
  const cur = pr.currency || 'USD';
  run('INSERT INTO orders(id,project_id,thread_id,party_id,kind,title,terms,amount,currency,status,milestones,number,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, pj.id, pr.thread.id, pr.thread.party_id, kind, pr.title, S(pr.terms), pr.amount, cur, 'booked', S(milestones), number, now(), now());
  milestones.forEach((m, i) => {
    const amt = +(pr.amount * m.pct / 100).toFixed(2);
    if (amt > 0) run('INSERT INTO escrow(id,project_id,order_id,milestone,payee,amount,currency,status,release_on,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', rid('es'), pj.id, id, i, party(pr.thread.party_id).short, amt, cur, 'held', m.release_on, now());
  });
  run('UPDATE threads SET status=?, updated_at=? WHERE id=?', 'ordered', now(), pr.thread.id);
  post(pr.thread.id, 'platform', `Platform: the buyer confirmed the order (${number}); ${money(pr.amount, cur)} is in escrow${pr.terms.tax_included ? ' (tax included; invoice as agreed)' : ''} and is released by milestone: ${milestones.map(m => `${m.name} (${m.release_on})`).join('; ')}. Please start.`, { kind: 'order', order: id });
  saveStatus(pj.id);
  trace(pj.id, 'Platform', 'money', 'escrow', `${number}: ${money(pr.amount, cur)} in escrow`);
  return kyc + say_(pj.lang, 'booked', party(pr.thread.party_id).short, pr.title, number, money(pr.amount, cur));
}

export function release(order_id, milestone, user_id) {
  const o = order(order_id);
  need(o, 'no_order');
  need(project(o.project_id).user_id === user_id, 'forbidden', null, 403);
  const rows = all(`SELECT * FROM escrow WHERE order_id=? AND status='held'` + (milestone != null ? ' AND milestone=?' : ''), ...(milestone != null ? [order_id, milestone] : [order_id]));
  for (const e of rows) run(`UPDATE escrow SET status='released', released_at=? WHERE id=?`, now(), e.id);
  const ms = o.milestones.map((m, i) => (milestone == null || i === milestone) ? { ...m, status: 'released' } : m);
  const done = ms.every(m => m.status === 'released');
  run('UPDATE orders SET milestones=?, status=?, updated_at=? WHERE id=?', S(ms), done ? 'done' : 'in_progress', now(), order_id);
  const sum = money(rows.reduce((s, e) => s + e.amount, 0), o.currency);
  post(o.thread_id, 'platform', `Platform: the buyer confirmed; released ${sum} from escrow (${o.number}${milestone != null ? ' · ' + o.milestones[milestone].name : ''}).`, { kind: 'release' });
  trace(o.project_id, 'Platform', 'money', 'release', `${o.number}: released ${sum}`);
  return say_(project(o.project_id).lang, 'released', sum, party(o.party_id).short, o.number, done);
}

export function cancel(order_id, user_id) {
  const o = order(order_id);
  need(o && project(o.project_id).user_id === user_id, 'forbidden', null, 403);
  need(!['done', 'cancelled'].includes(o.status), 'locked', 'This order is already closed');
  const rows = all(`SELECT * FROM escrow WHERE order_id=? AND status='held'`, order_id);
  for (const e of rows) run(`UPDATE escrow SET status='refunded', released_at=? WHERE id=?`, now(), e.id);
  run('UPDATE orders SET status=?, updated_at=? WHERE id=?', 'cancelled', now(), order_id);
  const back = money(rows.reduce((s, e) => s + e.amount, 0), o.currency);
  post(o.thread_id, 'platform', `Platform: the buyer cancelled ${o.number}; ${back} in escrow is refunded.`, { kind: 'cancel' });
  return say_(project(o.project_id).lang, 'cancelled', o.number, back);
}

// What the other side must deliver at each release step (2026-12-01 second-round report N9: "delivered, awaiting confirmation" with no inspection report in sight). Without it the platform shows no release card
const NEEDS = {
  goods: [['Pre-production sample photos and sign-off sheet (size, color, workmanship item by item)'], ['Third-party inspection report (AQL sampling result)', 'Bill of lading (B/L)']],
  sample: [['Sample photo list and inspection sheet (size, color, workmanship)', 'Courier tracking number']],
  vvisit: [['Visit recording and key notes']], visit: [['Itinerary (times, places, car and interpreter each day)']], audit: [['Factory audit report']], inspection: [['Inspection report (AQL sampling result, issues found)']],
  lab: [['Test report (standard, items, conclusion)']], design: [['First design draft and notes']], engineering: [['Engineering review report']], freight: [['B/L or waybill']], consol: [['Consolidation list and courier tracking number']],
  fulfil: [['Warehouse receipt']], expert: [['Meeting notes']],
};
export const deliverNeeds = (kind, which) => (NEEDS[kind] || [['Delivery note']])[which] || [];
export const deliverablesOf = (o, which) => itemsOf(o.project_id).filter(i => i.author === 'party' && i.meta.order_id === o.id && (which == null || i.meta.milestone === which));
// Files the other side delivers: stored as they are in the project (not in your materials; attached to the order and the release card)
export function attachDeliverables(o, which, docs) {
  const p = party(o.party_id);
  return (docs || []).filter(d => String(d.body || '').trim()).slice(0, 4).map(d => {
    const title = String(d.title || 'Deliverable').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 60);
    const body = String(d.body).slice(0, 12000);
    const f = saveFile(o.project_id, `${o.number}-${title}.md`, Buffer.from(`# ${title}\n\n${p.name} · ${o.number}\n\n${body}\n`, 'utf8'));
    return addItem(o.project_id, { kind: 'doc', author: 'party', name: title, text: body, path: f.path, mime: f.mime, size: f.size, status: 'read', reading: body.slice(0, 600),
      meta: { order_id: o.id, milestone: which, deliverable: true, party: p.short, demo: !!d.demo } });
  });
}

// At a step that needs your confirmation (pre-production sample, delivery) the platform shows a card automatically, only once the deliverables are complete; they open right on the card
export function milestoneCard(o, which) {
  const m = o.milestones[which];
  const needs = deliverNeeds(o.kind, o.kind === 'goods' ? which : 0);
  const files = deliverablesOf(o, which);
  if (needs.length && !files.length) return { missing: needs };
  const held = all(`SELECT SUM(amount) s FROM escrow WHERE order_id=? AND milestone=? AND status='held'`, o.id, which)[0]?.s || 0;
  const pj = project(o.project_id);
  const title = o.kind === 'goods' && which === 0 ? say_(pj.lang, 'card_pp', o.number) : say_(pj.lang, 'card_done', o.number, o.title);
  if (one(`SELECT 1 FROM approvals WHERE project_id=? AND title=? AND status='open'`, pj.id, title)) return;
  const id = rid('ap');
  const options = [
    { label: say_(pj.lang, 'card_yes', money(held, o.currency)), detail: `${m.name} · ${m.release_on}`, release: { order_id: o.id, milestone: which } },
    { label: say_(pj.lang, 'card_no'), detail: say_(pj.lang, 'card_no_d') },
  ];
  // The platform does not recommend on release cards (your agent says what it thinks in the chat); after "Hold for now" you can release any time under Orders and money
  run('INSERT INTO approvals(id,project_id,kind,title,body,options,recommended,action,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', id, pj.id, 'release', title,
    say_(pj.lang, 'card_body', party(o.party_id).short, m.release_on) + (files.length ? ' ' + say_(pj.lang, 'card_files', files.map(f => f.name)) : ''), S(options), -1, S({ files: files.map(f => ({ id: f.id, name: f.name })) }), 'open', now());
  bump(pj.id);
  return { card: id, files };
}

function saveStatus(pid) { run(`UPDATE projects SET status='active', version=version+1 WHERE id=?`, pid); }
