// Seller (factory, service provider) sign-up and seller workspace (2026-12-02: "carry on with the seller side").
//   Sign-up in seven steps: 1. Company (upload the business license, pre-filled by on-device OCR, checked by the owner) 2. Verification (legal representative, beneficial owners -> review, passes in one click in the demo)
//            3. How the agent runs (platform-hosted / hosted with your own AI / your own agent via the API, with no platform replies)
//            4. Listing (factories: products, tiered prices, MOQ, lead time, sampling, visits; service providers: services and rates) 5. Negotiation limits (floor price, maximum discount, payment, Incoterms, shortest lead time)
//            6. Plan (free 3% / Pro 2% / bring your own agent 2% / private deployment) 7. Receiving account (company account, demo check) -> live
//   Once live it is an ordinary factory / service provider in the network: written into the parties table in the same profile format as network.json (plus seller_uid in profile);
//   buyers' agents find it and send RFQs as usual; its agent answers within the floor price as usual. The free plan auto-answers 30 RFQs a month; beyond that they go to the owner (party.js calls sellerHold).
//   Workspace: RFQs (the agent's replies, the owner taking over to reply and quote) · orders and payouts (escrow releases, transaction fee, net received).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { currentQP } from './pay.js';
import { db, one, all, run, now, rid, J, S, DATA, ROOT, need, nextNumber, Fail } from './db.js';
import { party, post, thread, msgsOf, project } from './store.js';
import { account } from './accounts.js';
import { readLicense } from './license.js';
import { TEMPLATES } from './templates.js';
import { SERVICE_NAME } from './network.js';
import { toUSD, VAT_CN } from './fx.js';

db.exec(`CREATE TABLE IF NOT EXISTS sellers (user_id TEXT PRIMARY KEY, party_id TEXT DEFAULT '', kind TEXT DEFAULT 'factory', status TEXT DEFAULT 'draft',
  license TEXT DEFAULT '{}', kyb TEXT DEFAULT '{}', profile TEXT DEFAULT '{}', bounds TEXT DEFAULT '{}', agent_mode TEXT DEFAULT '', api_key_hash TEXT DEFAULT '', api_key_tail TEXT DEFAULT '',
  plan TEXT DEFAULT '', payout TEXT DEFAULT '{}', live INTEGER DEFAULT 0, live_at INTEGER, created_at INTEGER, updated_at INTEGER);`);

const PLANS = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/plans.json'), 'utf8'));
const SP = PLANS.seller;
const FREE_INQ = SP.tiers.find(t => t.id === 's_free')?.inquiries || 30;
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
const clean = (s, n = 200) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const numOr = (v, d = null) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : d; };
const PAYMENTS = ['30% deposit, 70% before shipment', '30% deposit, 70% against B/L copy', '100% before shipment', 'Platform escrow: 30% deposit released after the pre-production sample is approved, 70% balance after inspection and B/L'];
const INCOTERMS = ['EXW', 'FOB', 'CIF', 'DDP'];
const CATEGORIES = Object.entries(TEMPLATES).filter(([k]) => k !== 'general').map(([id, t]) => ({ id, name: t.name }));
const SERVICES = Object.entries(SERVICE_NAME).filter(([k]) => k !== 'expert').map(([id, name]) => ({ id, name }));

const row = (uid) => one('SELECT * FROM sellers WHERE user_id=?', uid);
function sellerOf(uid) {
  const s = row(uid); if (!s) return null;
  return { ...s, license: J(s.license, {}), kyb: J(s.kyb, {}), profile: J(s.profile, {}), bounds: J(s.bounds, {}), payout: J(s.payout, {}) };
}
function ensure(uid) {
  if (!row(uid)) run('INSERT INTO sellers(user_id,created_at,updated_at) VALUES(?,?,?)', uid, now(), now());
  return sellerOf(uid);
}
function save(uid, patch) {
  const sets = Object.keys(patch).map(k => `${k}=?`).join(', ');
  run(`UPDATE sellers SET ${sets}, updated_at=? WHERE user_id=?`, ...Object.values(patch).map(v => typeof v === 'object' && v !== null ? S(v) : v), now(), uid);
  return sellerOf(uid);
}

// ───────── How far the seven steps are ─────────
function byoOk(uid) { return !!one('SELECT ok FROM byo_models WHERE user_id=? AND ok=1', uid); }
function steps(s) {
  const p = s.profile, b = s.bounds, fac = s.kind === 'factory';
  const listing = fac ? (p.catalog || []).length > 0 && (p.catalog || []).every(c => c.name && c.tiers?.length) && (p.categories || []).length > 0
    : Object.keys(p.rates || {}).length > 0;
  const bounds = fac ? (p.catalog || []).length > 0 && (p.catalog || []).every(c => b.floor?.[c.sku] > 0) && (b.payment || []).length > 0 : b.discount_max_pct != null;
  const paidPlan = (SP.tiers.find(t => t.id === s.plan)?.price?.CNY || 0) > 0;
  return [
    { id: 'license', name: 'Company', done: !!s.license.confirmed },
    { id: 'kyb', name: 'Verification', done: s.kyb.status === 'approved' },
    { id: 'agent', name: 'Your agent', done: s.agent_mode === 'hosted' || (s.agent_mode === 'hosted_byo' && byoOk(s.user_id)) || (s.agent_mode === 'own_agent' && !!s.api_key_hash) },
    { id: 'listing', name: fac ? 'Listing' : 'Services and rates', done: listing },
    { id: 'bounds', name: 'Negotiation limits', done: bounds },
    { id: 'plan', name: 'Plan', done: !!s.plan && (!paidPlan || !!one(`SELECT 1 FROM bills WHERE user_id=? AND plan=? AND status='paid_demo'`, s.user_id, s.plan)) },
    { id: 'payout', name: 'Receiving account', done: !!s.payout.verified },
  ];
}
const feeOf = (s) => SP.tiers.find(t => t.id === (s.plan || 's_free'))?.fee_pct ?? 3;

// Orders and payouts: money escrow released to this seller, minus the transaction fee for the plan (demo: deducted at settlement; shown proportionally for now)
function money(s) {
  if (!s.party_id) return { orders: [], totals: {} };
  const fee = feeOf(s);
  const orders = all('SELECT * FROM orders WHERE party_id=? ORDER BY created_at DESC LIMIT 50', s.party_id).map(o => {
    const es = all('SELECT amount, currency, status, milestone, released_at FROM escrow WHERE order_id=?', o.id);
    const rel = es.filter(e => e.status === 'released').reduce((a, e) => a + e.amount, 0), held = es.filter(e => e.status === 'held').reduce((a, e) => a + e.amount, 0);
    return { id: o.id, number: o.number, title: o.title, kind: o.kind, status: o.status, amount: o.amount, currency: o.currency, created_at: o.created_at, project: project(o.project_id)?.title || '',
      milestones: J(o.milestones, []), released: rel, held, fee: +(rel * fee / 100).toFixed(2), net: +(rel * (1 - fee / 100)).toFixed(2),
      // Change requests and remedies (12-02): those from the buyer wait for the seller's own acceptance or refusal; refunded = returned to the buyer (discounts, refunds)
      // Requested by the UI session: change details (key / from / to) and total before and after, worded on the seller side; current quantity and unit price (including changes in effect)
      changes: (J(o.pay, null)?.changes || []).map(c => ({ id: c.id, kind: c.kind, remedy: c.remedy || '', pct: c.pct ?? null, step: c.step ?? null, effect: c.effect, items: c.items || [], total_from: c.total_from ?? null, total_to: c.total_to ?? null, note: c.note || '', by: c.by, status: c.status, reason: c.reason || '', at: c.at, waiting_me: c.status === 'proposed' && c.by === 'buyer' })),
      ...(J(o.pay, null)?.v === 2 ? (() => { const qp = currentQP(J(o.pay, null)); return { qty: qp.qty, unit_price: qp.unit_price, lines: qp.lines }; })() : {}), refunded: es.filter(e => e.status === 'refunded').reduce((a, e) => a + e.amount, 0) };
  });
  const totals = {};
  for (const o of orders) { const t = totals[o.currency] ||= { held: 0, released: 0, fee: 0, net: 0 }; t.held += o.held; t.released += o.released; t.fee += o.fee; t.net += o.net; }
  return { orders, totals, fee_pct: fee };
}

// RFQs: every conversation this seller received; "needs you" = the last message is the buyer's and the platform did not let the agent answer (own agent / free quota used up) or the agent could not
function inbox(s) {
  if (!s.party_id) return { threads: [], month: 0 };
  const month = one('SELECT COUNT(*) n FROM threads WHERE party_id=? AND created_at>=?', s.party_id, monthStart()).n;
  const threads = all('SELECT * FROM threads WHERE party_id=? ORDER BY updated_at DESC LIMIT 60', s.party_id).map(t => {
    const ms = msgsOf(t.id), first = ms.find(m => m.sender === 'buyer'), lastReal = [...ms].reverse().find(m => m.sender !== 'platform'), held = ms.some(m => m.payload?.kind === 'held');
    const pj = project(t.project_id);
    return { id: t.id, status: t.status, topic: t.topic, service: t.service, created_at: t.created_at, updated_at: t.updated_at, offer: J(t.offer, null), busy: !!t.busy,
      title: pj?.title || 'RFQ', rfq: clean(first?.text, 160), last: lastReal ? { sender: lastReal.sender, text: clean(lastReal.text, 140), by: lastReal.payload?.by || '' } : null,
      needs_me: !!(lastReal?.sender === 'buyer' && !t.busy && (held || s.agent_mode === 'own_agent')), held };
  });
  return { threads, month, free_left: s.plan === 's_free' || !s.plan ? Math.max(0, FREE_INQ - month) : null, needs_me: threads.filter(t => t.needs_me).length };
}

export function sellerView(uid) {
  const s = sellerOf(uid);
  const base = { plans: SP, categories: CATEGORIES, services: SERVICES, presets: { payment: PAYMENTS, incoterms: INCOTERMS }, free_inquiries: FREE_INQ };
  if (!s) return { exists: false, ...base };
  const st = steps(s), a = account(uid);
  return { exists: true, ...base, kind: s.kind, status: s.status, live: !!s.live, live_at: s.live_at, party_id: s.party_id,
    license: { ...s.license, file: s.license.file ? true : false }, kyb: s.kyb, profile: s.profile, bounds: s.bounds, agent_mode: s.agent_mode, api_key_tail: s.api_key_tail,
    plan: s.plan, fee_pct: feeOf(s), payout: { bank: s.payout.bank || '', name: s.payout.name || '', tail: s.payout.tail || '', verified: !!s.payout.verified },
    steps: st, ready: st.every(x => x.done), byo_ok: byoOk(uid), account: { kind: a.kind, org: a.org },
    inbox: inbox(s), money: money(s) };
}

// ───────── Can the other side's agent answer (called at the start of party.js partyRespond) ─────────
// Only real sellers who signed up (profile.seller_uid); the simulated network is always false. Returns false = answer as usual; true = do not answer (already said); a string = do not answer, and post this line in the conversation
export function sellerHold(t, p) {
  const uid = p?.profile?.seller_uid; if (!uid) return false;
  const s = row(uid); if (!s) return false;
  let note = '';
  if (s.agent_mode === 'own_agent') note = `Platform: ${p.short} answers RFQs with its own agent, so the platform does not reply; waiting for them.`;
  else if (!s.plan || s.plan === 's_free') {
    const rank = one('SELECT COUNT(*) n FROM threads WHERE party_id=? AND created_at>=? AND created_at<=?', p.id, monthStart(), t.created_at).n;
    if (rank > FREE_INQ) note = `Platform: ${p.short} has used this month's automatic replies (${FREE_INQ} a month on the free plan); passed to them in person, waiting for a reply.`;
  }
  if (!note) return false;
  return msgsOf(t.id).some(m => m.payload?.kind === 'held') ? true : note;
}

// ───────── Replies / quotes from the seller in person or the seller's own agent ─────────
function floorCheck(p, offer) {
  if (p.kind !== 'factory' || !offer?.items) return;
  const floors = p.profile.floor || {}, cur = offer.currency || 'USD';
  const usd = (v) => cur === 'USD' ? v : (toUSD(v, cur) ?? v) / (offer.tax_included ? 1 + VAT_CN : 1);
  for (const it of offer.items) { const f = floors[it.sku]; if (f != null && usd(Number(it.unit_price)) < f - 1e-9) throw new Fail('below_floor', `Unit price ${it.unit_price} ${cur} is below your floor price of USD ${f}. To go below the floor, quote it yourself on the web page`, 400); }
}
function normOffer(p, o) {
  if (!o || typeof o !== 'object') return null;
  if (p.kind === 'factory') {
    const items = (o.items || []).slice(0, 10).map(it => ({ sku: clean(it.sku, 40), name: clean(it.name, 80), qty: numOr(it.qty), unit_price: numOr(it.unit_price), moq: numOr(it.moq), lead_days: numOr(it.lead_days) })).filter(it => it.name && it.unit_price != null);
    need(items.length, 'bad_offer', 'A quote needs at least one item: product name and unit price');
    return { items, currency: ['USD', 'CNY'].includes(o.currency) ? o.currency : 'USD', sample_fee: numOr(o.sample_fee), sample_days: numOr(o.sample_days), payment: clean(o.payment, 80), incoterm: clean(o.incoterm, 40), valid_days: numOr(o.valid_days), tax_included: !!o.tax_included, notes: clean(o.notes, 300) };
  }
  const price = numOr(o.price), qty = numOr(o.qty, 1);
  need(price != null, 'bad_offer', 'Add a unit price');
  return { service: clean(o.service, 40), price, unit: clean(o.unit, 20), qty, total: numOr(o.total, +(price * qty).toFixed(2)), currency: ['USD', 'CNY'].includes(o.currency) ? o.currency : 'USD', days: numOr(o.days), notes: clean(o.notes, 300) };
}
function reply(s, tid, body, by, wakeBuyer) {
  need(s?.party_id && s.live, 'not_live', 'Not live yet');
  const t = thread(tid); need(t && t.party_id === s.party_id, 'no_thread', 'No such RFQ', 404);
  const action = ['reply', 'accept', 'decline'].includes(body.action) ? body.action : 'reply';
  const text = String(body.text ?? '').trim().slice(0, 2000); need(text, 'empty', 'Write something');
  const p = party(s.party_id);
  let offer = action === 'decline' ? null : normOffer(p, body.offer);
  if (action === 'accept') need(offer || t.offer, 'no_offer', 'Quote before agreeing');
  if (offer && by === 'agent') floorCheck(p, offer);   // Your own agent cannot go below the floor price; you can (you are the owner)
  const prev = t.offer || {};
  if (offer) offer = { ...prev, ...offer, items: offer.items?.length ? offer.items : prev.items, at: now() };
  post(tid, 'party', text, { offer, kind: action, by });
  const status = action === 'decline' ? 'declined' : action === 'accept' ? 'agreed' : offer ? 'quoted' : t.status === 'open' ? 'replied' : t.status;
  run('UPDATE threads SET offer=COALESCE(?,offer), status=?, updated_at=? WHERE id=?', offer ? S(offer) : null, status, now(), tid);
  wakeBuyer(t.project_id, { type: 'party_reply', thread_id: tid }, { delay: 1500 });
  return { ok: true, status };
}

// Go live / pause: written into the network (parties table). Pause = categories and services cleared so nobody finds it; existing conversations and orders carry on
function golive(s) {
  const p = s.profile, b = s.bounds, fac = s.kind === 'factory';
  const id = s.party_id || 'pt_s' + crypto.randomBytes(4).toString('hex');
  const prof = fac
    ? { type: p.type || 'Factory', business: p.business || '', intro: p.intro || '', certs: p.certs || [], address: s.license.fields?.reg_address || '', catalog: p.catalog || [],
        floor: b.floor || {}, authority: { discount_max_pct: b.discount_max_pct ?? 5, payment: b.payment || [], incoterms: b.incoterms || [], lead_min_days: b.lead_min_days ?? null, notes: b.notes || [] },
        samples: p.samples || null, visits: p.visits || null, seller_uid: s.user_id }
    : { type: p.type || 'Service provider', cities: p.cities || [], rates: p.rates || {}, cancel: p.cancel || 'Full refund if cancelled before work starts', seller_uid: s.user_id, authority: { discount_max_pct: b.discount_max_pct ?? 5 } };
  const name = s.license.fields?.legal_name || p.short, short = p.short || name;
  const cats = fac ? p.categories || [] : [], svcs = fac ? ['sample', ...(p.visits ? ['vvisit', 'visit_slot'] : [])] : Object.keys(p.rates || {});
  if (one('SELECT id FROM parties WHERE id=?', id)) run('UPDATE parties SET kind=?, name=?, short=?, city=?, country=?, lang=?, categories=?, services=?, profile=? WHERE id=?', fac ? 'factory' : 'service', name, short, p.city || '', p.country || 'China', 'en', S(cats), S(svcs), S(prof), id);
  else run('INSERT INTO parties(id,kind,name,short,city,country,lang,categories,services,profile,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, fac ? 'factory' : 'service', name, short, p.city || '', p.country || 'China', 'en', S(cats), S(svcs), S(prof), now());
  return id;
}

// ───────── Routes ─────────
async function raw(req, max = 15 << 20) { const ch = []; let n = 0; for await (const c of req) { n += c.length; need(n <= max, 'too_big', 'File too large (up to 15 MB)'); ch.push(c); } return Buffer.concat(ch); }
const keyHash = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
function byKey(req) {
  const k = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  need(k.startsWith('eqs_'), 'no_key', 'A seller API key is required (Authorization: Bearer eqs_...)', 401);
  const s = one('SELECT user_id FROM sellers WHERE api_key_hash=?', keyHash(k)); need(s, 'bad_key', 'Wrong API key', 401);
  const v = sellerOf(s.user_id); need(v.agent_mode === 'own_agent', 'not_own_agent', 'This seller did not choose "your own agent"', 403);
  return v;
}

export const SELLER_ROUTES = (json, { wakeBuyer }) => [
  ['GET', /^\/api\/seller$/, async (req, u, user) => sellerView(user.id)],
  // 1. Company: upload the business license -> on-device OCR pre-fills it; the owner checks and confirms (sellers can only be companies: the account's name becomes the company too)
  ['POST', /^\/api\/seller\/license$/, async (req, u, user) => {
    const s = ensure(user.id);
    const name = decodeURIComponent(String(req.headers['x-name'] || 'license.png')), ext = (path.extname(name) || '.png').toLowerCase();
    need(['.png', '.jpg', '.jpeg', '.heic', '.webp'].includes(ext), 'bad_file', 'Upload a photo or screenshot of the business license (PNG / JPG)');
    const buf = await raw(req); need(buf.length, 'empty', 'The file is empty');
    const dir = path.join(DATA, 'sellers', user.id); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'license' + ext); fs.writeFileSync(f, buf);
    const r = await readLicense(f);
    save(user.id, { license: { ...s.license, file: f, fields: { ...(s.license.fields || {}), ...r.fields }, ocr: r.fields, confirmed: false, read_error: r.error || '' } });
    return { read: r.fields, error: r.error || '', seller: sellerView(user.id) };
  }],
  ['POST', /^\/api\/seller\/license\/confirm$/, async (req, u, user) => {
    const b = await json(req); ensure(user.id);
    const fields = { legal_name: clean(b.legal_name, 80), license_no: clean(b.license_no, 40), reg_address: clean(b.reg_address, 160), legal_rep: clean(b.legal_rep, 40), main_business: clean(b.main_business, 160) };
    need(fields.legal_name && fields.license_no, 'need_fields', 'The full company name and license number are required');
    const kind = b.kind === 'service' ? 'service' : 'factory';
    const s = sellerOf(user.id);
    save(user.id, { kind, license: { ...s.license, fields, confirmed: true, at: now() }, profile: { ...s.profile, short: s.profile.short || clean(fields.legal_name.replace(/\(.*?\)|Co\.,? Ltd\.?|Limited|Inc\.?/g, ''), 12), city: s.profile.city || clean(b.city, 20), country: s.profile.country || clean(b.country, 20) || 'China' } });
    const a = account(user.id);
    if (a.kind !== 'enterprise' || !a.org) run(`UPDATE accounts SET kind='enterprise', org=?, tier=CASE WHEN tier='internal' THEN tier ELSE 'e_trial' END, updated_at=? WHERE user_id=?`, fields.legal_name.slice(0, 60), now(), user.id);
    run('UPDATE users SET name=? WHERE id=? AND name LIKE ?', fields.legal_name.slice(0, 30), user.id, 'Owner %');
    return sellerView(user.id);
  }],
  // 2. Verification: legal representative's ID (only the last digits stored), beneficial owners -> submitted for review (demo: passes in one click; in production Equator compliance reviews it)
  ['POST', /^\/api\/seller\/kyb$/, async (req, u, user) => {
    const b = await json(req); const s = sellerOf(user.id);
    need(s?.license?.confirmed, 'need_license', 'Confirm the business license first');
    const ubo = (b.ubo || []).slice(0, 6).map(x => ({ name: clean(x.name, 40), pct: numOr(x.pct, 0) })).filter(x => x.name);
    need(ubo.length, 'need_ubo', 'Name at least one beneficial owner (25% or more)');
    need(ubo.reduce((a, x) => a + x.pct, 0) <= 100, 'bad_pct', 'Shareholdings cannot add up to more than 100%');
    const idTail = clean(b.rep_id, 30).slice(-4);
    need(idTail.length === 4, 'need_rep_id', 'Add the legal representative\'s ID number (only the last 4 digits are stored)');
    save(user.id, { kyb: { rep_id_tail: idTail, ubo, status: 'approved', submitted_at: now(), approved_at: now(), demo: true }, status: s.live ? 'live' : 'approved' });
    run(`INSERT INTO kyc(user_id,name,status,created_at,kind) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name, status=excluded.status, kind=excluded.kind`, user.id, s.license.fields.legal_name, 'verified', now(), 'company');
    return sellerView(user.id);
  }],
  // 3. How the agent runs
  ['POST', /^\/api\/seller\/agent$/, async (req, u, user) => {
    const b = await json(req); ensure(user.id);
    need(['hosted', 'hosted_byo', 'own_agent'].includes(b.mode), 'bad_mode', 'Pick one');
    if (b.mode === 'hosted_byo') need(byoOk(user.id), 'byo_not_ready', 'Connect your own AI under Account & plan first (and test it), then choose this');
    let key = null;
    if (b.mode === 'own_agent' && (!row(user.id).api_key_hash || b.new_key)) { key = 'eqs_' + crypto.randomBytes(18).toString('base64url'); run('UPDATE sellers SET api_key_hash=?, api_key_tail=? WHERE user_id=?', keyHash(key), key.slice(-4), user.id); }
    save(user.id, { agent_mode: b.mode });
    return { key, seller: sellerView(user.id) };
  }],
  // 4. Listing: factories (products, tiered prices, MOQ, lead time, sampling, visits) / service providers (services and rates)
  ['POST', /^\/api\/seller\/profile$/, async (req, u, user) => {
    const b = await json(req); const s = ensure(user.id), fac = s.kind === 'factory';
    const p = { ...s.profile, short: clean(b.short ?? s.profile.short, 16), city: clean(b.city ?? s.profile.city, 20), country: clean(b.country ?? s.profile.country, 20) || 'China', lang: 'en',
      type: clean(b.type ?? s.profile.type, 10), business: clean(b.business ?? s.profile.business, 120), intro: clean(b.intro ?? s.profile.intro, 400), certs: (b.certs ?? s.profile.certs ?? []).map(c => clean(c, 20)).filter(Boolean).slice(0, 10) };
    need(p.short, 'need_short', 'Add a short name (what buyers see)');
    if (fac) {
      p.categories = (b.categories ?? p.categories ?? []).filter(c => TEMPLATES[c]).slice(0, 4);
      if (b.catalog) p.catalog = b.catalog.slice(0, 20).map((c, i) => {
        const tiers = (c.tiers || []).map(([q, v]) => [Math.round(numOr(q, 0)), numOr(v, 0)]).filter(([q, v]) => q > 0 && v > 0).sort((a, b2) => a[0] - b2[0]);
        return { sku: clean(c.sku, 30) || `P${i + 1}`, name: clean(c.name, 60), spec: c.spec && typeof c.spec === 'object' ? c.spec : { note: clean(c.spec, 200) }, moq: Math.round(numOr(c.moq, tiers[0]?.[0] || 0)), tiers, lead_days: Math.round(numOr(c.lead_days, 30)), currency: 'USD', certs: (c.certs || []).map(x => clean(x, 20)).slice(0, 6) };
      }).filter(c => c.name);
      if (b.samples !== undefined) p.samples = b.samples ? { free_per_model: Math.round(numOr(b.samples.free_per_model, 0)), fee_per_model: numOr(b.samples.fee_per_model, 0), days: Math.round(numOr(b.samples.days, 7)), logo_ok: !!b.samples.logo_ok, notes: [] } : null;
      if (b.visits !== undefined) p.visits = b.visits ? { weekdays: (b.visits.weekdays || []).map(Number).filter(w => w >= 1 && w <= 7), slots: (b.visits.slots || []).slice(0, 3).map(x => ({ start: clean(x.start, 5), end: clean(x.end, 5) })), host: clean(b.visits.host, 30), languages: ['English'], fee: 'free', rules: [] } : null;
      const skus = p.catalog?.map(c => c.sku) || []; const sku = new Set(skus); need(sku.size === skus.length, 'dup_sku', 'Duplicate product number');
    } else {
      p.cities = (b.cities ?? p.cities ?? []).map(c => clean(c, 12)).filter(Boolean).slice(0, 8);
      if (b.rates) p.rates = Object.fromEntries(Object.entries(b.rates).filter(([k]) => SERVICE_NAME[k]).map(([k, r]) => [k, { price: numOr(r.price), per: clean(r.per, 10) || 'job', days: Math.round(numOr(r.days, 0)) || undefined, note: clean(r.note, 120) }]));
      p.cancel = clean(b.cancel ?? p.cancel, 80);
    }
    const s2 = save(user.id, { profile: p });
    if (s2.live) save(user.id, { party_id: golive(s2) });   // Already live: profile changes sync to the network at once
    return sellerView(user.id);
  }],
  // 5. Negotiation limits: floor price (per product), maximum discount, acceptable payment terms and Incoterms, shortest lead time
  ['POST', /^\/api\/seller\/bounds$/, async (req, u, user) => {
    const b = await json(req); const s = ensure(user.id), fac = s.kind === 'factory';
    const bounds = { discount_max_pct: Math.min(30, numOr(b.discount_max_pct, 5)) };
    if (fac) {
      bounds.floor = {};
      for (const c of s.profile.catalog || []) {
        const f = numOr(b.floor?.[c.sku]); if (f == null || !f) continue;
        const low = Math.min(...(c.tiers || []).map(t => t[1]));
        need(f <= low, 'floor_high', `The floor price ${f} for ${c.name} is higher than the lowest price tier ${low}`);
        bounds.floor[c.sku] = f;
      }
      bounds.payment = (b.payment || []).map(x => clean(x, 80)).filter(Boolean).slice(0, 6);
      bounds.incoterms = (b.incoterms || []).map(x => clean(x, 20)).filter(Boolean).slice(0, 6);
      bounds.lead_min_days = b.lead_min_days ? Math.round(numOr(b.lead_min_days, 0)) : null;
      bounds.notes = (b.notes || []).map(x => clean(x, 120)).filter(Boolean).slice(0, 6);
    }
    const s2 = save(user.id, { bounds });
    if (s2.live) save(user.id, { party_id: golive(s2) });
    return sellerView(user.id);
  }],
  // 6. Plan: the free plan works at once; paid plans go through activation (payment method -> invoice -> confirm; the demo charges nothing and the bill goes into bills)
  ['POST', /^\/api\/seller\/plan$/, async (req, u, user) => {
    const b = await json(req); ensure(user.id);
    const t = SP.tiers.find(x => x.id === b.plan); need(t, 'bad_plan', 'No such plan');
    need(t.id !== 's_local', 'contact', 'Private deployment needs a contract and on-site setup; please contact us');
    let bill = null;
    if ((t.price?.CNY || 0) > 0) {
      const M = { alipay: 'Alipay', wechat: 'WeChat Pay', card: 'Bank card', intl_card: 'International credit card (USD)', transfer: 'Bank transfer' };
      need(M[b.method], 'bad_method', 'Pick a payment method');
      const inv = { type: ['none', 'normal', 'special', 'intl'].includes(b.invoice?.type) ? b.invoice.type : 'none', title: clean(b.invoice?.title, 80), tax_id: clean(b.invoice?.tax_id, 30).toUpperCase() };
      if (inv.type === 'special') need(/^[0-9A-Z]{15,20}$/.test(inv.tax_id), 'bad_tax_id', 'Write a 15-20 character tax ID');
      const usd = b.method === 'intl_card', amount = usd ? t.price.USD : t.price.CNY, number = nextNumber('SUB');
      run('INSERT INTO bills(id,user_id,number,plan,plan_name,kind,amount,currency,method,invoice,status,period,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', rid('bill'), user.id, number, t.id, 'Seller · ' + t.name, 'monthly', amount, usd ? 'USD' : 'CNY', M[b.method], S(inv), 'paid_demo', 'one month', now());
      bill = { number, amount, currency: usd ? 'USD' : 'CNY', plan_name: 'Seller · ' + t.name, method: M[b.method] };
    }
    save(user.id, { plan: t.id });
    return { bill, seller: sellerView(user.id) };
  }],
  // 7. Receiving account (company): only the bank, account name and last digits are stored; the demo check passes in one click (in production a one-cent test transfer)
  ['POST', /^\/api\/seller\/payout$/, async (req, u, user) => {
    const b = await json(req); const s = ensure(user.id);
    const acct = String(b.account || '').replace(/\s+/g, '');
    need(clean(b.bank, 40) && /^\d{8,30}$/.test(acct), 'bad_account', 'Add the bank and the company account number (8-30 digits)');
    const nm = clean(b.name, 80) || s.license.fields?.legal_name || '';
    need(!s.license.fields?.legal_name || nm === s.license.fields.legal_name, 'name_mismatch', 'The account name must match the full company name on the business license');
    save(user.id, { payout: { bank: clean(b.bank, 40), name: nm, tail: acct.slice(-4), verified: true, demo: true, at: now() } });
    return sellerView(user.id);
  }],
  // Go live / pause
  ['POST', /^\/api\/seller\/live$/, async (req, u, user) => {
    const b = await json(req); const s = sellerOf(user.id); need(s, 'no_seller', 'Sign up first');
    if (b.on === false) {
      if (s.party_id) run(`UPDATE parties SET categories='[]', services='[]' WHERE id=?`, s.party_id);
      save(user.id, { live: 0, status: 'paused' });
      return sellerView(user.id);
    }
    const st = steps(s); const miss = st.filter(x => !x.done).map(x => x.name);
    need(!miss.length, 'not_ready', 'Still missing: ' + miss.join(', '));
    const id = golive(s);
    save(user.id, { party_id: id, live: 1, status: 'live', live_at: s.live_at || now() });
    return sellerView(user.id);
  }],
  // Workspace: everything in one RFQ
  ['GET', /^\/api\/seller\/threads\/(\w+)$/, async (req, u, user, [tid]) => {
    const s = sellerOf(user.id); need(s?.party_id, 'not_live', 'Not live yet'); const t = thread(tid); need(t && t.party_id === s.party_id, 'no_thread', 'No such RFQ', 404);
    const pj = project(t.project_id);
    return { id: t.id, status: t.status, title: pj?.title || '', offer: t.offer, topic: t.topic, service: t.service,
      msgs: msgsOf(tid).map(m => ({ seq: m.seq, sender: m.sender, text: m.text, offer: m.payload?.offer || null, kind: m.payload?.kind || '', by: m.payload?.by || '', package: m.payload?.package ? { ...m.payload.package, budget: undefined } : undefined, at: m.created_at })) };
  }],
  // The owner takes over: reply, quote, agree, decline (the owner can go below their own floor price; their own agent cannot)
  ['POST', /^\/api\/seller\/threads\/(\w+)\/reply$/, async (req, u, user, [tid]) => reply(sellerOf(user.id), tid, await json(req), 'owner', wakeBuyer)],
  // Your own agent via the API (Authorization: Bearer eqs_...): fetch RFQs to answer, reply / quote
  ['GET', /^\/api\/seller-agent\/inbox$/, async (req) => {
    const s = byKey(req), ib = inbox(s);
    return { seller: s.profile.short, threads: ib.threads.filter(t => t.needs_me || t.status === 'open').map(t => ({ ...t, msgs: msgsOf(t.id).slice(-12).map(m => ({ sender: m.sender, text: m.text, offer: m.payload?.offer || null, package: m.payload?.package ? { ...m.payload.package, budget: undefined } : undefined })) })) };
  }],
  ['POST', /^\/api\/seller-agent\/threads\/(\w+)\/reply$/, async (req, u, user, [tid]) => reply(byKey(req), tid, await json(req), 'agent', wakeBuyer)],
];
