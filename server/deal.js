// The deal flow, following the 11-09 demo video, with logic ported from equator-port (server/domain/trade.js, docs.js, web/shared.js) rather than reinvented:
//   matching (the whole category, the agent writes reasons) -> the owner ticks -> parallel RFQs (one inquiry room per supplier; both agents work through the 14-item checklist; the platform enforces the seller's negotiation limits)
//   -> price comparison, recommended ranking -> the owner picks who enters the Deal Room (several allowed, the rest held) -> both owners talk (when an owner is away, the agent talks within its limits)
//   -> the owner taps "Update progress" -> the agent compiles a terms version (each item quotes the source; the unit price must have been said by both owners) -> it takes effect only when both owners approve
//   -> the buyer issues a PO, the seller a PI (unit prices must come from the effective terms; the platform computes totals) -> both sign -> deal; 4350 then handles escrow and delivery.
// Differences from Port: sellers are factories in the network (for simulated ones the platform answers for their agent and "owner", marked "simulated"); escrow and release belong to 4350.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { one, all, run, now, rid, S, J, Fail, need, DATA, ROOT, nextNumber } from './db.js';
import { project, party, thread, threadsOf, msgsOf, post, say, trace, bump } from './store.js';
import { screen, buildPackage, keyOf } from './sourcing.js';
import { money, toUSD } from './fx.js';
import { complete, offline, FAST_MODEL, BRAIN_MODEL } from './llm.js';
import { runAs } from './accounts.js';
import { briefState, briefLeft, leftText, LABEL_I18N } from './fields.js';
import { planFromTerms, planLines, planClauses, parsePcts, startPay } from './pay.js';
import { printPdf } from './sys.js';

// Is the brief signed off (a brief changed after sign-off does not count)? Goods RFQs and entering the Deal Room both need the signed-off version
export function briefGate(pj) {
  const st = briefState(pj);
  if (st.signoff && !st.signoff.stale) return { ok: true, v: st.signoff.v };
  const lf = briefLeft(pj, st), left = lf.length;
  const label = (k) => pj.fields?.[k]?.label || k;
  const msg = st.signoff?.stale
    ? `The brief has changed in ${st.signoff.changed.length} items since sign-off (v${st.signoff.v}) (${st.signoff.changed.slice(0, 5).map(label).join(', ')}); confirm them again and tap "Sign off" so factories get the right version`
    : `The brief is not signed off yet: ${left ? `${left} items still open (${leftText(lf)})` : 'every item is ticked; just tap "Sign off"'}. Sign it off before sending requests for quotes or negotiating`;
  return { ok: false, msg, left, stale: !!st.signoff?.stale };
}

for (const sql of [
  `CREATE TABLE IF NOT EXISTS matches (project_id TEXT, mkey TEXT, party_id TEXT, rank INTEGER, score REAL, reasons TEXT DEFAULT '{}', agent_note TEXT DEFAULT '', recommended INTEGER DEFAULT 0, selected INTEGER DEFAULT 0, state TEXT DEFAULT 'candidate', thread_id TEXT DEFAULT '', created_at INTEGER, PRIMARY KEY(project_id, mkey, party_id))`,
  `CREATE TABLE IF NOT EXISTS match_meta (project_id TEXT, mkey TEXT, text TEXT DEFAULT '', why TEXT DEFAULT '', deal_rec TEXT DEFAULT '[]', deal_why TEXT DEFAULT '', scanned INTEGER DEFAULT 0, relevant INTEGER DEFAULT 0, updated_at INTEGER, PRIMARY KEY(project_id, mkey))`,
  `CREATE TABLE IF NOT EXISTS checklist (thread_id TEXT, key TEXT, buyer TEXT DEFAULT '', seller TEXT DEFAULT '', buyer_src INTEGER, seller_src INTEGER, state TEXT DEFAULT 'open', note TEXT DEFAULT '', updated_at INTEGER, PRIMARY KEY(thread_id, key))`,
  `CREATE TABLE IF NOT EXISTS terms (id TEXT PRIMARY KEY, thread_id TEXT, version INTEGER, items TEXT, proposed_by TEXT, state TEXT, approvals TEXT DEFAULT '{}', note TEXT DEFAULT '', created_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, thread_id TEXT, project_id TEXT, type TEXT, number TEXT, version INTEGER, terms_id TEXT, body TEXT, status TEXT, signs TEXT DEFAULT '{}', pdf TEXT DEFAULT '', created_by TEXT, created_at INTEGER, updated_at INTEGER)`,
  `ALTER TABLE threads ADD COLUMN phase TEXT DEFAULT ''`, `ALTER TABLE threads ADD COLUMN rstate TEXT DEFAULT ''`, `ALTER TABLE threads ADD COLUMN rank INTEGER`,
  `ALTER TABLE msgs ADD COLUMN author TEXT DEFAULT 'agent'`,
  `ALTER TABLE checklist ADD COLUMN buyer_by TEXT DEFAULT ''`, `ALTER TABLE checklist ADD COLUMN seller_by TEXT DEFAULT ''`, `ALTER TABLE checklist ADD COLUMN waiting TEXT DEFAULT ''`, `ALTER TABLE checklist ADD COLUMN changes INTEGER DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS clause_log (id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id TEXT, key TEXT, side TEXT, value TEXT, by TEXT, seq INTEGER, at INTEGER)`,
]) { try { run(sql); } catch { /* already there */ } }

// Engine hooks are registered here (wake the other side / your agent) to avoid circular imports
let H = { wakeParty: () => {}, wakeBuyer: () => {} };
export const setDealHooks = (h) => { H = { ...H, ...h }; };

// ───────── The 14-item alignment checklist (same as Port) ─────────
export const CHECKLIST = [
  { key: 'unit_price', owner: true, en: 'Unit price' },
  { key: 'currency', en: 'Currency' },
  { key: 'product', en: 'Product & model' },
  { key: 'spec', en: 'Specification' },
  { key: 'quantity', en: 'Quantity' },
  { key: 'lead_time', owner: true, en: 'Lead time' },
  { key: 'incoterm', owner: true, en: 'Incoterm' },
  { key: 'port', en: 'Port / delivery' },
  { key: 'payment', owner: true, en: 'Payment terms' },
  { key: 'packaging', en: 'Packaging' },
  { key: 'logo', en: 'Logo & printing' },
  { key: 'certs', en: 'Certifications' },
  { key: 'samples', en: 'Samples' },
  { key: 'inspection', en: 'Inspection & shipment check' },
];
export const CHECK_KEYS = CHECKLIST.map(c => c.key);
export const OWNER_KEYS = CHECKLIST.filter(c => c.owner).map(c => c.key);
export const CHECK_STATE = {
  open: { en: 'Open' }, agreed: { en: 'Agreed' },
  owners: { en: 'For both owners' }, conflict: { en: 'Mismatch' },
};
export function numbersIn(text) {
  const out = new Set();
  for (const m of String(text || '').replace(/,(?=\d{3}\b)/g, '').matchAll(/(\d+(?:\.\d+)?)/g)) out.add(Number(m[1]));
  return out;
}
// Whether two statements are the same term: the same numbers (for example "CNY 13563.5 incl. VAT, ordinary invoice" and "blank + detailed paint CNY 13,563.5"), or one contains the other once punctuation is removed
const flat = (s) => String(s || '').toLowerCase().replace(/[\s,.;:()"'·\-—/]+/g, '');
export function sameTerm(a, b) {
  if (!a || !b) return false;
  if (flat(a) === flat(b) || flat(a).includes(flat(b)) || flat(b).includes(flat(a))) return true;
  const na = [...numbersIn(a)].filter(x => x > 0).sort((x, y) => x - y), nb = [...numbersIn(b)].filter(x => x > 0).sort((x, y) => x - y);
  return na.length > 0 && na.length === nb.length && na.every((x, i) => x === nb[i]);
}
const clean = (s, n = 400) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const LX = (pj, a, en) => en ?? a;
const num = (x) => { const n = Number(String(x ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };
const isSim = (p) => !p?.profile?.seller_uid;   // Not signed up (test data in the network): the platform answers for its agent and its "owner"
const sellerName = (p) => `${p.short} owner${isSim(p) ? ' (simulated)' : ''}`;

// Messages carry an author: agent / owner (in person) / platform
export function postAs(tid, sender, author, text, payload = null) {
  post(tid, sender, text, payload);
  const m = one('SELECT seq FROM msgs WHERE thread_id=? ORDER BY seq DESC LIMIT 1', tid);
  if (author !== 'agent') run('UPDATE msgs SET author=? WHERE seq=?', author, m.seq);
  return m.seq;
}

// ───────── Matching: go through the whole category, rank, write reasons (Port's runMatch) ─────────
function priceAt(cat, qty) { const t = (cat?.tiers || []).slice().sort((a, b) => a[0] - b[0]); let p = t[0]?.[1] ?? null; for (const [q, v] of t) if (qty >= q) p = v; return p; }
export function runMatch(pj, key) {
  const service = key.startsWith('svc:') ? key.slice(4) : '';
  const line = (pj.lines || []).find(l => l.id === key);
  const qty = num(line?.qty) ?? pj.fields?.quantity?.v?.n ?? 1;
  const sr = screen(pj, { line_id: service ? '' : key, service }, []);
  const rows = sr.rows.map(r => {
    const p = party(r.party_id), pr = p?.profile || {};
    const cat0 = (pr.catalog || [])[0];
    const price = cat0 ? priceAt(cat0, Math.max(qty, Number(cat0.moq) || 1)) : (pr.rates?.[service]?.price ?? null);
    const fit = r.checks.find(c => c.k === 'fit');
    const pros = [fit?.ok ? 'Makes: ' + clean(fit.text, 46) : null, ...r.checks.filter(c => c.ok === true && c.k !== 'fit').map(c => c.text)].filter(Boolean);
    const doubts = r.checks.filter(c => c.ok === false).map(c => c.text);
    if (/trad(?:ing|er)/.test(pr.type || '')) doubts.push('Trading company, not a factory');
    const info = r.checks.filter(c => c.info).map(c => c.text);
    return { party_id: r.party_id, score: (r.pass ? 20 : 0) + pros.length * 2 - doubts.length * 8, price, currency: cat0?.currency || 'USD', pros, doubts, info, pass: r.pass };
  });
  const prices = rows.map(x => x.price).filter(Boolean).sort((a, b) => a - b), med = prices.length ? prices[Math.floor(prices.length / 2)] : null;
  for (const x of rows) if (med && x.price) { const d = Math.round((x.price - med) / med * 100); if (d <= -8) { x.score += 1.5; x.pros.push(`ref. price ${-d}% below median`); } }
  rows.sort((a, b) => b.score - a.score);
  const top = rows.slice(0, 8);
  run(`DELETE FROM matches WHERE project_id=? AND mkey=? AND state='candidate'`, pj.id, key);
  top.forEach((x, i) => run(`INSERT INTO matches(project_id,mkey,party_id,rank,score,reasons,state,created_at) VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(project_id,mkey,party_id) DO UPDATE SET rank=excluded.rank, score=excluded.score, reasons=excluded.reasons`,
    pj.id, key, x.party_id, i + 1, x.score, S({ pros: x.pros, doubts: x.doubts, info: x.info, price: x.price, currency: x.currency, pass: x.pass }), 'candidate', now()));
  run(`INSERT INTO match_meta(project_id,mkey,scanned,relevant,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(project_id,mkey) DO UPDATE SET scanned=excluded.scanned, relevant=excluded.relevant, updated_at=excluded.updated_at`, pj.id, key, sr.scanned, sr.relevant, now());
  bump(pj.id);
  return matchView(pj, key);
}
export function matchView(pj, key) {
  const meta = one('SELECT * FROM match_meta WHERE project_id=? AND mkey=?', pj.id, key) || {};
  const cands = all('SELECT * FROM matches WHERE project_id=? AND mkey=? ORDER BY rank', pj.id, key).map(m => {
    const p = party(m.party_id) || {};
    return { party_id: m.party_id, name: p.short, full: p.name, city: p.city, kind: p.kind, type: p.profile?.type || '', rank: m.rank, reasons: J(m.reasons, {}), agent_note: m.agent_note, recommended: !!m.recommended, selected: !!m.selected, state: m.state, thread_id: m.thread_id };
  });
  return { key, scanned: meta.scanned || 0, relevant: meta.relevant || 0, text: meta.text || '', why: meta.why || '', deal_rec: J(meta.deal_rec, []), deal_why: meta.deal_why || '', candidates: cands };
}

// Your agent: writes one line per candidate, recommends a few (ticked by default), writes the RFQ (everything in one message, no budget)
export function proposeSellers(pj, { key, notes = [], text = '', why = '' }) {
  need(key, 'missing', 'Say which purchase item (line_id) or which service (svc:xxx)');
  if (!one('SELECT 1 FROM matches WHERE project_id=? AND mkey=? LIMIT 1', pj.id, key)) runMatch(pj, key);
  need(String(text).trim().length >= 40, 'short', 'The RFQ must ask everything in one message: specs, quantity, lead time, Incoterm, port, payment, packaging, logo, certifications, samples, inspection (no budget or target price)');
  const ids = new Set(all('SELECT party_id FROM matches WHERE project_id=? AND mkey=?', pj.id, key).map(r => r.party_id));
  const bad = (notes || []).filter(n => !ids.has(n.party_id)).map(n => n.party_id);
  need(!bad.length, 'not_matched', `These are not in the platform's match results: ${bad.join(', ')} (pick only from the matches)`);
  for (const n of notes || []) run(`UPDATE matches SET agent_note=?, recommended=?, selected=CASE WHEN state='candidate' THEN ? ELSE selected END WHERE project_id=? AND mkey=? AND party_id=?`, clean(n.note, 200), n.recommend ? 1 : 0, n.recommend ? 1 : 0, pj.id, key, n.party_id);
  run(`INSERT INTO match_meta(project_id,mkey,text,why,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(project_id,mkey) DO UPDATE SET text=excluded.text, why=excluded.why, updated_at=excluded.updated_at`, pj.id, key, String(text).slice(0, 4000), clean(why, 300), now());
  bump(pj.id);
  return matchView(pj, key);
}

// Factories picked in a sample tender / liked on a factory visit: added straight to this purchase item's candidates, recommended and ticked by default (your agent still writes the RFQ and nothing goes out until the owner taps Send)
export function addCandidate(pj, key, party_id, { pros = [], note = '' } = {}) {
  if (!key || !party_id || !party(party_id)) return null;
  run(`INSERT INTO matches(project_id,mkey,party_id,rank,score,reasons,agent_note,recommended,selected,state,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(project_id,mkey,party_id) DO UPDATE SET rank=0, recommended=1, selected=CASE WHEN state='candidate' THEN 1 ELSE selected END, agent_note=excluded.agent_note, reasons=excluded.reasons`,
    pj.id, key, party_id, 0, 99, S({ pros, doubts: [], info: [], pass: true }), clean(note, 200), 1, 1, 'candidate', now());
  bump(pj.id);
  return matchView(pj, key);
}
// The line of this project that needs a factory (the main factory): sample tender and visit results go into its candidates
export const mainLine = (pj) => (pj.lines || []).find(l => l.kind !== 'service' && (l.deal || 'sign') !== 'specified') || (pj.lines || [])[0] || null;

// The owner ticks on the page (only ticked suppliers receive the RFQ)
export function setSelection(pj, key, ids = []) {
  run(`UPDATE matches SET selected=0 WHERE project_id=? AND mkey=? AND state='candidate'`, pj.id, key);
  for (const id of ids) run(`UPDATE matches SET selected=1 WHERE project_id=? AND mkey=? AND party_id=? AND state='candidate'`, pj.id, key, id);
  bump(pj.id);
  return matchView(pj, key);
}

// The buyer's column: filled from the brief (the agent can add to it later)
function buyerColumn(pj, key) {
  const F = pj.fields || {}, v = (k) => (F[k] && !F[k].private && F[k].state !== 'na' && F[k].value) ? String(F[k].value) : '';
  const line = (pj.lines || []).find(l => l.id === key);
  return {
    product: [line?.title, v('product')].filter(Boolean).join(' · '),
    spec: ['size', 'material', 'capacity', 'color', 'finish', 'craft', 'function'].map(v).filter(Boolean).join('; '),
    quantity: line?.qty ? `${line.qty} ${line.unit || ''}`.trim() : v('quantity'),
    lead_time: v('deadline') ? `Arrive by ${v('deadline')}` : v('sample_by') ? `Samples by ${v('sample_by')}` : '',
    incoterm: v('incoterm'), port: v('ship_to'), payment: v('payment'), packaging: v('packaging'), logo: v('logo') || v('print'),
    certs: v('certs'), samples: v('samples'), inspection: v('qc'), currency: pj.currency || 'USD',
  };
}
// Sending RFQs: only to suppliers the owner ticked; one inquiry room each, one message with everything
export function sendInquiries(pj, key) {
  if (!String(key).startsWith('svc:')) { const g = briefGate(pj); need(g.ok, 'brief_not_signed', g.msg); }
  const meta = one('SELECT * FROM match_meta WHERE project_id=? AND mkey=?', pj.id, key);
  need(meta?.text, 'no_text', 'Your agent has not written the RFQ yet');
  const sel = all(`SELECT * FROM matches WHERE project_id=? AND mkey=? AND selected=1 AND state='candidate'`, pj.id, key);
  need(sel.length, 'no_selection', 'Tick the suppliers to ask first');
  const service = key.startsWith('svc:') ? key.slice(4) : '';
  const pkg = buildPackage(pj, 'formal'), pre = buyerColumn(pj, key);
  const opened = [];
  for (const m of sel) {
    const p = party(m.party_id); if (!p) continue;
    const tid = rid('th');
    run('INSERT INTO threads(id,project_id,party_id,line_id,topic,service,status,phase,rstate,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', tid, pj.id, p.id, service ? '' : key, service ? 'service' : 'rfq', service, 'open', 'inquiry', 'open', now(), now());
    for (const k of CHECK_KEYS) run('INSERT INTO checklist(thread_id,key,updated_at) VALUES(?,?,?)', tid, k, now());
    const seq = postAs(tid, 'buyer', 'agent', meta.text, { kind: 'rfq', mode: 'formal', package: pkg });
    for (const [k, val] of Object.entries(pre)) if (val) run('UPDATE checklist SET buyer=?, buyer_src=?, updated_at=? WHERE thread_id=? AND key=?', clean(val, 200), seq, now(), tid, k);
    run('UPDATE threads SET buyer_turns=buyer_turns+1 WHERE id=?', tid);
    run(`UPDATE matches SET state='inquired', thread_id=? WHERE project_id=? AND mkey=? AND party_id=?`, tid, pj.id, key, p.id);
    H.wakeParty(tid);
    opened.push({ thread_id: tid, party: p.short });
  }
  run(`UPDATE projects SET status='active' WHERE id=?`, pj.id);
  say(pj.id, 'system', `Inquiries sent to ${opened.map(o => o.party).join(', ')} — one inquiry room each; both agents align the 14-item checklist.`, { sourcing: { key, mode: 'inquiry', thread_ids: opened.map(o => o.thread_id) } });
  trace(pj.id, 'Platform', 'note', 'rfq', `RFQ sent to ${opened.map(o => o.party).join(', ')} (one room each, 14-item checklist)`);
  return { opened };
}

// ───────── Alignment checklist (the seller's negotiation limits are enforced here; Port's updateChecklist) ─────────
export function checklistOf(tid) {
  const by = Object.fromEntries(all('SELECT * FROM checklist WHERE thread_id=?', tid).map(r => [r.key, r]));
  return CHECKLIST.map(c => ({ key: c.key, owner: !!c.owner, en: c.en, ...(by[c.key] || { buyer: '', seller: '', state: 'open', note: '' }) }));
}
export function checklistCount(tid) {
  const rows = checklistOf(tid);
  return { total: rows.length, agreed: rows.filter(r => r.state === 'agreed').length, owners: rows.filter(r => r.state === 'owners').length, conflict: rows.filter(r => r.state === 'conflict').length, open: rows.filter(r => r.state === 'open').length };
}
function combineState(verdict, row, prev) {
  if (verdict === 'conflict') return 'conflict';
  if (verdict === 'owners') return 'owners';
  if (verdict === 'agree' && (row.buyer || row.seller)) return 'agreed';
  if (prev === 'agreed' && row.buyer && row.seller) return 'agreed';
  if (prev === 'owners' || prev === 'conflict') return prev;
  return 'open';
}
function checkAuthority(p, it) {
  const pr = p.profile || {}, au = pr.authority || {};
  const n = it.num != null ? Number(it.num) : [...numbersIn(it.value)][0];
  if (it.key === 'unit_price' && n) {
    const floors = Object.values(pr.floor || {}).map(Number).filter(Boolean);
    const cur = /CNY|RMB|yuan|¥/.test(String(it.value)) ? 'CNY' : 'USD';
    const usd = cur === 'USD' ? n : (toUSD(n, cur) ?? n) / (/tax incl|including tax|incl\.? (?:13% )?VAT/.test(String(it.value)) ? 1.13 : 1);
    if (floors.length && usd < Math.min(...floors) - 1e-9) return { reject: `This price is below the floor price your owner set, so you cannot quote it; give the lowest price you can do, or hand it to the owner` };
  }
  if (it.key === 'lead_time' && au.lead_min_days && n && /day/i.test(String(it.value)) && n < au.lead_min_days) return { reject: `Lead time cannot be shorter than ${au.lead_min_days} days (negotiation limit)` };
  if (it.key === 'payment' && it.verdict === 'agree' && (au.payment || []).length && !(au.payment || []).some(x => String(it.value).includes(String(x).slice(0, 4)))) return { owners: 'Not among the authorized payment terms; the owner must decide' };
  if (it.key === 'incoterm' && it.verdict === 'agree' && (au.incoterms || []).length && !(au.incoterms || []).some(x => String(it.value).toUpperCase().includes(String(x).slice(0, 3).toUpperCase()))) return { owners: 'Not among the authorized Incoterms; the owner must decide' };
  return {};
}
export function updateChecklist(tid, side, items, { by = 'agent' } = {}) {
  const t = thread(tid); need(t && t.phase, 'no_room', 'This is not an inquiry / negotiation room');
  const p = party(t.party_id), other = side === 'buyer' ? 'seller' : 'buyer';
  const eff = effectiveTerms(tid); const settled = new Set((eff?.items || []).map(i => i.key));
  const who = by === 'owner' ? 'owner' : 'agent';
  const results = [];
  for (const it of items || []) {
    if (!CHECK_KEYS.includes(it.key)) { results.push({ key: it.key, error: 'The checklist has no such item (only: ' + CHECK_KEYS.join(', ') + ')' }); continue; }
    let row = one('SELECT * FROM checklist WHERE thread_id=? AND key=?', tid, it.key);
    if (!row) { run('INSERT INTO checklist(thread_id,key,updated_at) VALUES(?,?,?)', tid, it.key, now()); row = one('SELECT * FROM checklist WHERE thread_id=? AND key=?', tid, it.key); }
    // Items already in the effective terms: reopened only when an owner changes their word (needs a new version); the agent cannot change them
    if (settled.has(it.key) && who !== 'owner') { results.push({ key: it.key, state: 'agreed', note: `Already in the effective terms v${eff.version}; changing it takes the owner saying so and a new version` }); continue; }
    let verdict = ['agree', 'conflict', 'owners', 'info'].includes(it.verdict) ? it.verdict : 'info';
    let note = clean(it.note || '', 200);
    if (side === 'seller' && who === 'agent') { const chk = checkAuthority(p, { ...it, verdict }); if (chk.reject) throw new Fail('outside_authority', `${CHECKLIST.find(c => c.key === it.key).en}: ${chk.reject}`); if (chk.owners) { verdict = 'owners'; note = note || chk.owners; } }
    if (verdict === 'info' && /to be confirmed|\bTBC\b|pending|to be decided|\bTBD\b/i.test(String(it.value || '') + ' ' + note)) verdict = 'owners';
    const val = it.value != null ? clean(String(it.value), 200) : row[side];
    // The agent's words cannot overwrite what the owner already said (only the owner's word counts)
    if (who === 'agent' && row[side + '_by'] === 'owner' && row[side] && val !== row[side]) { results.push({ key: it.key, state: row.state, note: 'Your owner already said this item in person; the agent cannot change it. Ask the owner to say so' }); continue; }
    const changed = val !== row[side] && !sameTerm(val, row[side]);
    if (!changed && row[side] && who !== 'owner' && row[side + '_by'] === 'owner') { results.push({ key: it.key, state: row.state }); continue; }   // What an owner said, rewritten by the agent / recorder in other words: left alone
    run(`UPDATE checklist SET ${side}=?, ${side}_src=?, ${side}_by=?, note=?, changes=changes+?, updated_at=? WHERE thread_id=? AND key=?`, val, Number(it.src_seq) || row[side + '_src'], who === 'owner' ? 'owner' : (row[side + '_by'] === 'owner' && !changed ? 'owner' : 'agent'), note || row.note, changed && row[side] ? 1 : 0, now(), tid, it.key);
    if (changed) run('INSERT INTO clause_log(thread_id,key,side,value,by,seq,at) VALUES(?,?,?,?,?,?,?)', tid, it.key, side, val, who, Number(it.src_seq) || null, now());
    const cur = one('SELECT * FROM checklist WHERE thread_id=? AND key=?', tid, it.key);
    let state, waiting = '';
    const same = cur.buyer && cur.seller && (sameTerm(cur.buyer, cur.seller) || verdict === 'agree');
    if (t.phase === 'deal') {
      // Deal Room: settled only when both owners said it and it matches; otherwise wait for the other side of whoever spoke last
      if (verdict === 'conflict') { state = 'conflict'; waiting = other; }
      else if (same && cur.buyer_by === 'owner' && cur.seller_by === 'owner') state = 'agreed';
      else if (same && (cur.buyer_by === 'owner') !== (cur.seller_by === 'owner')) { state = 'owners'; waiting = cur.buyer_by === 'owner' ? 'seller' : 'buyer'; }
      else { state = OWNER_KEYS.includes(it.key) || cur.state === 'owners' ? 'owners' : (same ? 'agreed' : 'open'); waiting = state === 'agreed' ? '' : other; }
      if (settled.has(it.key) && changed) { state = 'owners'; waiting = other; }   // An owner changed an item in the effective terms: reopened
    } else {
      state = combineState(verdict, cur, row.state);
      if (OWNER_KEYS.includes(it.key) && state === 'agreed') state = 'owners';   // Inquiry stage: these four items go at most as far as "for both owners"
      // An item the other side already matched, later changed by this side -> reopened
      if (changed && row.state === 'agreed' && !same) state = 'open';
      // In the inquiry stage the two agents align: never "waiting for you"; if the unwritten side is the seller, wait for them
      waiting = state === 'agreed' ? '' : state === 'owners' ? 'both' : !cur.seller ? 'seller' : '';
    }
    run('UPDATE checklist SET state=?, waiting=? WHERE thread_id=? AND key=?', state, waiting, tid, it.key);
    results.push({ key: it.key, state, waiting });
  }
  afterChecklist(thread(tid));
  bump(t.project_id);
  return { items: results, count: checklistCount(tid) };
}
export const clauseLog = (tid, key) => all('SELECT * FROM clause_log WHERE thread_id=? AND key=? ORDER BY id', tid, key);

// One tap by the owner on the contract: agree with the other side's column / change to... (both become their own words in the room, as evidence)
export function ownerClause(pj, tid, key, { action = 'agree', value = '' } = {}) {
  const t = thread(tid); need(t?.project_id === pj.id && t.phase, 'no_room', null, 404);
  need(t.phase === 'deal', 'not_deal', 'Terms are settled by the owners only inside the Deal Room (in the inquiry stage the two agents align first)');
  need(CHECK_KEYS.includes(key), 'bad_key', 'No such item');
  const row = one('SELECT * FROM checklist WHERE thread_id=? AND key=?', tid, key);
  const name = CHECKLIST.find(c => c.key === key);
  const val = action === 'agree' ? row?.seller : clean(value, 200);
  need(val, 'missing', action === 'agree' ? 'The other side\'s column is empty, so there is nothing to agree with' : 'Write what you want to change it to');
  const text = action === 'agree' ? `${name.en}: agreed to your "${val}".` : `${name.en}: on my side I want "${val}".`;
  const seq = postAs(tid, 'buyer', 'owner', text, { kind: 'clause', key, action });
  updateChecklist(tid, 'buyer', [{ key, value: val, verdict: action === 'agree' ? 'agree' : 'info', src_seq: seq }], { by: 'owner' });
  H.wakeParty(tid);
  return { ok: true, seq, row: checklistOf(tid).find(c => c.key === key) };
}

// The owner confirms several items at once (said by the other owner and matching this side; ticked by default on the page, they untick what they disagree with), with one line of their own words as evidence
export function ownerClauses(pj, tid, keys = []) {
  const t = thread(tid); need(t?.project_id === pj.id && t.phase === 'deal', 'not_deal', 'Terms are settled by the owners only inside the Deal Room');
  const rows = checklistOf(tid).filter(c => keys.includes(c.key) && c.seller && c.state !== 'agreed');
  need(rows.length, 'missing', 'No items to confirm');
  const text = `I confirm these, as you said: ${rows.map(c => `${c.en} "${c.seller}"`).join('; ')}.`;
  const seq = postAs(tid, 'buyer', 'owner', text, { kind: 'clause', keys: rows.map(c => c.key), action: 'agree' });
  updateChecklist(tid, 'buyer', rows.map(c => ({ key: c.key, value: c.seller, verdict: 'agree', src_seq: seq })), { by: 'owner' });
  H.wakeParty(tid);
  return { ok: true, seq, n: rows.length };
}

// The brief changed: in every room still negotiating, the buyer's column follows (items they said themselves in the room stay), that item reopens, and the platform tells the other side
export function syncBrief(pj) {
  for (const t of threadsOf(pj.id).filter(x => x.phase && !['signed', 'closed'].includes(x.rstate))) {
    const pre = buyerColumn(pj, keyOf(t.line_id, t.service)), changes = [];
    for (const [k, val] of Object.entries(pre)) {
      if (!val || !CHECK_KEYS.includes(k)) continue;
      const row = one('SELECT * FROM checklist WHERE thread_id=? AND key=?', t.id, k); if (!row || row.buyer === clean(val, 200) || row.buyer_by === 'owner') continue;
      changes.push([k, clean(val, 200), row.buyer]);
    }
    if (!changes.length) continue;
    const seq = postAs(t.id, 'platform', 'platform', `The buyer changed the requirements: ${changes.map(([k, v, old]) => `${CHECKLIST.find(c => c.key === k).en}${old ? ` "${old}" ->` : ''} "${v}"`).join('; ')}. These items need aligning again.`, { kind: 'brief_change', keys: changes.map(c => c[0]) });
    updateChecklist(t.id, 'buyer', changes.map(([k, v]) => ({ key: k, value: v, verdict: 'info', src_seq: seq })), { by: 'agent' });
    H.wakeParty(t.id);
  }
}

// Inquiry stage: all 14 items have a verdict -> this supplier is done; all ticked suppliers for this item are done -> recommended ranking, wake your agent
function afterChecklist(t) {
  if (t.phase !== 'inquiry' || t.rstate !== 'open') return;
  if (checklistCount(t.id).open > 0) return;
  run(`UPDATE threads SET rstate='answered', updated_at=? WHERE id=?`, now(), t.id);
  maybeFinishInquiry(project(t.project_id), keyOf(t.line_id, t.service));
}
export function maybeFinishInquiry(pj, key, force = false) {
  const rooms = threadsOf(pj.id).filter(t => t.phase === 'inquiry' && keyOf(t.line_id, t.service) === key && t.rstate !== 'closed');
  if (!rooms.length || (!force && rooms.some(t => t.rstate === 'open'))) return null;
  const ranked = rooms.map(t => { const c = checklistCount(t.id); return { id: t.id, score: c.agreed * 10 + c.owners * 4 - c.conflict * 15, c, party: party(t.party_id).short }; }).sort((a, b) => b.score - a.score);
  ranked.forEach((x, i) => run('UPDATE threads SET rank=? WHERE id=?', i + 1, x.id));
  say(pj.id, 'system', `Inquiry done: ${ranked.map((x, i) => `#${i + 1} ${x.party} (${x.c.agreed} agreed, ${x.c.owners} for owners${x.c.conflict ? `, ${x.c.conflict} mismatched` : ''})`).join('; ')}. Compare and pick who enters the Deal Room.`, { inquiry_done: key });
  H.wakeBuyer(pj.id, { type: 'inquiry_finished', key, ranked: ranked.map(x => ({ thread_id: x.id, party: x.party, ...x.c })) }, { delay: 800 });
  return ranked;
}

// Price comparison (where each supplier is stuck, at a glance)
export function comparison(pj, key) {
  return threadsOf(pj.id).filter(t => t.phase && keyOf(t.line_id, t.service) === key).sort((a, b) => (a.rank || 99) - (b.rank || 99)).map(t => {
    const rows = checklistOf(t.id);
    return { thread_id: t.id, rank: t.rank, phase: t.phase, rstate: t.rstate, party: party(t.party_id).short, count: checklistCount(t.id), key: Object.fromEntries(['unit_price', 'lead_time', 'payment', 'incoterm', 'samples'].map(k => [k, rows.find(r => r.key === k)])) };
  });
}
// The agent suggests who enters the Deal Room (ticked by default; they enter only when the owner taps)
export function recommendDeal(pj, { key, thread_ids = [], why = '' }) {
  run(`INSERT INTO match_meta(project_id,mkey,deal_rec,deal_why,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(project_id,mkey) DO UPDATE SET deal_rec=excluded.deal_rec, deal_why=excluded.deal_why, updated_at=excluded.updated_at`, pj.id, key, S(thread_ids), clean(why, 300), now());
  bump(pj.id);
  return { ok: true };
}

// ───────── Entering the Deal Room (several allowed; the rest are held and can enter later) ─────────
export function enterDeal(pj, key, ids = []) {
  if (!String(key).startsWith('svc:')) { const g = briefGate(pj); need(g.ok, 'brief_not_signed', g.msg); }
  need(ids.length, 'missing', 'Pick at least one');
  const rooms = threadsOf(pj.id).filter(t => t.phase && keyOf(t.line_id, t.service) === key);
  const want = new Set(ids); const entered = [], held = [];
  for (const t of rooms) {
    if (want.has(t.id)) { if (t.phase === 'deal') continue; run(`UPDATE threads SET phase='deal', rstate='open', status='negotiating', updated_at=? WHERE id=?`, now(), t.id); entered.push(t); }
    else if (t.phase === 'inquiry' && ['open', 'answered'].includes(t.rstate)) { run(`UPDATE threads SET rstate='held', updated_at=? WHERE id=?`, now(), t.id); held.push(t); }
  }
  for (const t of entered) postAs(t.id, 'platform', 'platform', 'The buyer chose to enter the Deal Room. Factory visits, samples and terms are all discussed here from now on, and both owners can speak directly at any time; when an owner is away the agent talks only within its limits and stops to ask the owner on price and payment.', { kind: 'phase', phase: 'deal' });
  if (entered.length) say(pj.id, 'system', `Entered the Deal Room: ${entered.map(t => party(t.party_id).short).join(', ')}.`, { deal_entered: entered.map(t => t.id) });
  H.wakeBuyer(pj.id, { type: 'deal_entered', thread_ids: entered.map(t => t.id) }, { delay: 800 });
  bump(pj.id);
  return { entered: entered.map(t => t.id), held: held.map(t => t.id) };
}
export function reopenHeld(pj, tid) {
  const t = thread(tid); need(t?.project_id === pj.id && t.rstate === 'held', 'not_held', 'This supplier is not on hold');
  run(`UPDATE threads SET phase='deal', rstate='open', status='negotiating', updated_at=? WHERE id=?`, now(), tid);
  postAs(tid, 'platform', 'platform', 'The buyer took this room off hold and entered the Deal Room.', { kind: 'phase', phase: 'deal' });
  bump(pj.id); return { ok: true };
}
export function closeRoom(pj, tid, reason = '') {
  const t = thread(tid); need(t?.project_id === pj.id, 'no_room', null, 404);
  postAs(tid, 'platform', 'platform', `The buyer will not continue this time; thank you for your careful replies.${reason ? ' (' + clean(reason, 120) + ')' : ''} We will be in touch when a suitable need comes up.`, { kind: 'closed' });
  run(`UPDATE threads SET rstate='closed', status='closed', updated_at=? WHERE id=?`, now(), tid);
  bump(pj.id); return { ok: true };
}
// The owner speaks in the Deal Room
export function ownerSay(pj, tid, text) {
  const t = thread(tid); need(t?.project_id === pj.id, 'no_room', null, 404);
  need(t.phase === 'deal', 'not_deal', 'Owners can only speak directly inside the Deal Room (in the inquiry stage the agent asks)');
  need(String(text || '').trim(), 'empty', 'Write something');
  const seq = postAs(tid, 'buyer', 'owner', clean(text, 1200));
  H.wakeParty(tid);
  return { ok: true, seq };
}

// ───────── Terms versions: the agent compiles them from the chat, each item quoting its source; effective only when both owners approve (Port's proposeTerms / decideTerms) ─────────
export function termsGet(id) { const t = one('SELECT * FROM terms WHERE id=?', id); return t ? { ...t, items: J(t.items, []), approvals: J(t.approvals, {}) } : null; }
export const termsOf = (tid) => all('SELECT id FROM terms WHERE thread_id=? ORDER BY version', tid).map(x => termsGet(x.id));
export function effectiveTerms(tid) { const t = one(`SELECT id FROM terms WHERE thread_id=? AND state='effective' ORDER BY version DESC LIMIT 1`, tid); return t ? termsGet(t.id) : null; }
export function proposeTerms(tid, items, by = 'buyer') {
  const t = thread(tid); need(t, 'no_room', null, 404);
  need(t.phase === 'deal', 'not_deal', 'Terms are compiled in the Deal Room');
  need(Array.isArray(items) && items.length, 'missing', 'At least one item');
  const prev = effectiveTerms(tid);
  const base = new Map((prev ? prev.items : checklistOf(tid).filter(c => c.state === 'agreed').map(c => ({ key: c.key, value: c.seller || c.buyer, basis: 'checklist', evidence: [] }))).map(x => [x.key, x]));
  const problems = [];
  for (const it of items) {
    if (!CHECK_KEYS.includes(it.key)) { problems.push(`No such item: ${it.key}`); continue; }
    const ev = (it.evidence || []).map(Number).filter(Boolean);
    const msgs = ev.map(seq => one('SELECT * FROM msgs WHERE seq=? AND thread_id=?', seq, tid)).filter(Boolean);
    if (msgs.length !== ev.length) problems.push(`${it.key}: the quoted message is not in this room`);
    const ownerMsgs = msgs.filter(m => m.author === 'owner');
    const isOwnerKey = OWNER_KEYS.includes(it.key) || one('SELECT state FROM checklist WHERE thread_id=? AND key=?', tid, it.key)?.state === 'owners';
    if (isOwnerKey && !ownerMsgs.length) problems.push(`${it.key}: this item must quote both owners' own words (what they said in person in the Deal Room)`);
    if (it.key === 'unit_price') {
      const nums = [...numbersIn(it.value)].filter(x => x > 0);
      const said = (sender) => ownerMsgs.filter(m => m.sender === sender).some(m => nums.some(n => numbersIn(m.text).has(n)));
      if (!nums.length) problems.push('unit_price: write the number');
      else if (!said('buyer') || !said('party')) problems.push(`unit_price: ${nums.join('/')} must have been said in the Deal Room by both the buyer and the seller in person before the platform accepts it`);
    }
    base.set(it.key, { key: it.key, value: clean(String(it.value), 240), basis: msgs.length ? 'chat' : 'checklist', evidence: msgs.map(m => ({ seq: m.seq, sender: m.sender, author: m.author, quote: clean(m.text, 160) })) });
  }
  if (problems.length) throw new Fail('bad_evidence', 'The platform did not accept this version: ' + problems.join('; '));
  for (const c of checklistOf(tid)) if (c.state === 'agreed' && !base.has(c.key) && c.buyer) base.set(c.key, { key: c.key, value: c.buyer, basis: 'checklist', evidence: [c.buyer_src, c.seller_src].filter(Boolean).map(seq => { const m = one('SELECT * FROM msgs WHERE seq=?', seq); return m ? { seq, sender: m.sender, author: m.author, quote: clean(m.text, 160) } : null; }).filter(Boolean) });
  const version = (one('SELECT MAX(version) v FROM terms WHERE thread_id=?', tid).v || 0) + 1;
  const id = rid('tm');
  run(`UPDATE terms SET state='superseded' WHERE thread_id=? AND state='proposed'`, tid);
  run('INSERT INTO terms(id,thread_id,version,items,proposed_by,state,created_at) VALUES(?,?,?,?,?,?,?)', id, tid, version, S([...base.values()]), by, 'proposed', now());
  postAs(tid, 'platform', 'platform', `New terms version (v${version}) waiting for both owners' approval. Every item shows its source; this table is a record, not a contract.`, { kind: 'terms', id, version });
  const pj = project(t.project_id);
  say(pj.id, 'system', `Terms v${version} await your approval (${party(t.party_id).short}).`, { terms: id, thread_id: tid });
  setTimeout(() => { try { autoSellerTerms(id); } catch (e) { console.error('[deal] seller terms', e.message); } }, 2500);
  bump(t.project_id);
  return termsGet(id);
}
// "Update progress": the platform makes a new version straight from the living contract, taking only items both owners settled (said in person and matching), each with its source; what is not settled is listed as "still under negotiation"
// (2026-12-02 real-model test: the agent had to piece together message numbers it could not see, and two versions in a row were rejected; the contract already has every item's source, so the platform makes it more accurately itself)
export function compileTerms(tid) {
  const t = thread(tid); need(t?.phase === 'deal', 'not_deal', 'Terms are compiled only inside the Deal Room');
  const cl = checklistOf(tid), items = [], pending = [], prevEff = effectiveTerms(tid);
  const ev = (seqs) => seqs.filter(Boolean).map(seq => { const m = one('SELECT * FROM msgs WHERE seq=? AND thread_id=?', seq, tid); return m ? { seq, sender: m.sender, author: m.author, quote: clean(m.text, 160) } : null; }).filter(Boolean);
  for (const c of cl) {
    const val = c.seller || c.buyer; if (!val) { pending.push(c.en); continue; }
    const ownersOK = c.buyer_by === 'owner' && c.seller_by === 'owner';
    if (c.state !== 'agreed' || ((OWNER_KEYS.includes(c.key)) && !ownersOK)) {
      const was = prevEff?.items.find(i => i.key === c.key);
      if (was && c.state !== 'conflict' && (sameTerm(was.value, c.seller) || !c.seller) && (sameTerm(was.value, c.buyer) || !c.buyer)) { items.push(was); continue; }   // The previous version is effective and nothing really changed since
      pending.push(c.en); continue;
    }
    items.push({ key: c.key, value: val, basis: ownersOK ? 'owners' : 'checklist', evidence: ev([c.buyer_src, c.seller_src]) });
  }
  need(items.length, 'nothing', `No items are settled by both owners yet (still under negotiation: ${pending.join(', ')}). Align on the contract first: agree with the other side, or change to...`);
  const prev = effectiveTerms(tid), same = prev && prev.items.length === items.length && prev.items.every(i => items.find(x => x.key === i.key)?.value === i.value);
  need(!same, 'same', 'Same as the effective version; nothing new');
  // They tapped "Update progress" twice (12-02 speaker order: versions 1 and 2 two seconds apart): same as the version still awaiting approval, so no new version
  const openTm = one(`SELECT * FROM terms WHERE thread_id=? AND state='proposed' ORDER BY version DESC LIMIT 1`, tid);
  if (openTm) { const oi = JSON.parse(openTm.items || '[]'); if (oi.length === items.length && oi.every(i => items.find(x => x.key === i.key)?.value === i.value)) return { ...termsGet(openTm.id), pending, same_as_open: true }; }
  const version = (one('SELECT MAX(version) v FROM terms WHERE thread_id=?', tid).v || 0) + 1;
  const id = rid('tm');
  run(`UPDATE terms SET state='superseded' WHERE thread_id=? AND state='proposed'`, tid);
  run('INSERT INTO terms(id,thread_id,version,items,proposed_by,state,note,created_at) VALUES(?,?,?,?,?,?,?,?)', id, tid, version, S(items), 'platform', 'proposed', pending.length ? 'Still under negotiation: ' + pending.join(', ') : '', now());
  postAs(tid, 'platform', 'platform', `New terms version (v${version}): ${items.length} items settled by both owners, each with its source${pending.length ? `; still under negotiation: ${pending.join(', ')}` : ''}. Waiting for both owners' approval; this table is a record, not a contract.`, { kind: 'terms', id, version });
  const pj = project(t.project_id);
  say(pj.id, 'system', `Terms v${version} with ${party(t.party_id).short} are ready for your approval.`, { terms: id, thread_id: tid });
  setTimeout(() => { try { autoSellerTerms(id); } catch (e) { console.error('[deal] seller terms', e.message); } }, 2500);
  bump(t.project_id);
  return { ...termsGet(id), pending };
}

// The simulated seller in person: judges by its negotiation limits (floor price, shortest lead time, acceptable payment); real sellers who signed up tap it themselves in the seller workspace
function autoSellerTerms(id) {
  const tm = termsGet(id); if (!tm || tm.state !== 'proposed') return;
  const t = thread(tm.thread_id), p = party(t.party_id); if (!isSim(p)) return;
  const bad = [];
  for (const it of tm.items) { try { const c = checkAuthority(p, { ...it, verdict: 'agree' }); if (c.reject) bad.push(c.reject); } catch { } }
  decideTerms(id, 'seller', bad.length ? 'reject' : 'accept', { name: sellerName(p), note: bad.join('; ') });
}
export function decideTerms(id, side, decision, { name = '', note = '' } = {}) {
  const tm = termsGet(id); need(tm, 'no_terms', null, 404);
  need(tm.state === 'proposed', 'not_open', 'This version can no longer be changed');
  const t = thread(tm.thread_id), pj = project(t.project_id), p = party(t.party_id);
  const who = side === 'buyer' ? `Buyer in person${name ? ' (' + name + ')' : ''}` : sellerName(p);
  if (decision === 'reject') {
    run(`UPDATE terms SET state='rejected', note=? WHERE id=?`, clean(note, 300), id);
    postAs(t.id, 'platform', 'platform', `${who} did not approve terms v${tm.version}${note ? ': ' + clean(note, 200) : ''}.`, { kind: 'terms', id, version: tm.version });
    if (side === 'seller') H.wakeBuyer(pj.id, { type: 'terms_rejected', thread_id: t.id, version: tm.version, note }, { delay: 800 });
    bump(pj.id); return termsGet(id);
  }
  const approvals = { ...tm.approvals, [side]: { at: now(), name: who } };
  run('UPDATE terms SET approvals=? WHERE id=?', S(approvals), id);
  postAs(t.id, 'platform', 'platform', `${who} approved terms v${tm.version}.`, { kind: 'terms', id, version: tm.version });
  if (approvals.buyer && approvals.seller) {
    run(`UPDATE terms SET state='superseded' WHERE thread_id=? AND state='effective'`, t.id);
    run(`UPDATE terms SET state='effective' WHERE id=?`, id);
    for (const it of tm.items) run(`UPDATE checklist SET state='agreed', buyer=?, seller=?, updated_at=? WHERE thread_id=? AND key=?`, it.value, it.value, now(), t.id, it.key);
    postAs(t.id, 'platform', 'platform', `Both owners approved; terms v${tm.version} are in effect. Next: the buyer issues the PO, the seller the PI.`, { kind: 'terms', id, version: tm.version, effective: true });
    say(pj.id, 'system', `Terms v${tm.version} with ${p.short} are in effect. Next: the PO.`, { terms: id, thread_id: t.id });
    autoPO(t.id).then((d) => H.wakeBuyer(pj.id, { type: 'terms_effective', thread_id: t.id, version: tm.version, ...(d ? { po_drafted: d.number, text: `The platform already made PO draft ${d.number} from terms v${tm.version} (total ${d.body.total} ${d.body.currency}); no need to make one. Tell them to tap "Send and sign" on the right of the Deal Room` } : {}) }, { delay: 800 }))
      .catch((e) => { console.error('[autoPO]', e.message); H.wakeBuyer(pj.id, { type: 'terms_effective', thread_id: t.id, version: tm.version, text: `The platform could not make the PO directly (${String(e.message).slice(0, 160)})` }, { delay: 800 }); });
  }
  bump(pj.id);
  return termsGet(id);
}

// ───────── PO / PI (Port's docs.js): unit prices must come from the effective terms, the platform computes totals; only the owners can send and sign ─────────
export function docGet(id) { const d = one('SELECT * FROM docs WHERE id=?', id); return d ? { ...d, body: J(d.body, {}), signs: J(d.signs, {}) } : null; }
export const docsOf = (tid) => all('SELECT id FROM docs WHERE thread_id=? ORDER BY created_at', tid).map(x => docGet(x.id));
const DOC = { PO: { by: 'buyer', en: 'Purchase Order' }, PI: { by: 'seller', en: 'Proforma Invoice' } };
export async function makeDoc(tid, type, { lines = [], notes = [] } = {}, by = DOC[type]?.by) {
  type = String(type || '').toUpperCase(); need(DOC[type], 'bad_type', 'Only a PO or a PI can be issued');
  need(DOC[type].by === by, 'wrong_side', type === 'PO' ? 'The purchase order is issued by the buyer' : 'The proforma invoice is issued by the seller');
  const t = thread(tid); need(t, 'no_room', null, 404);
  const tm = effectiveTerms(tid); need(tm, 'no_terms', 'No terms approved by both owners yet: compile the terms and have both approve them before issuing documents');
  if (type === 'PO') {
    // 12-02 UI test: the price was still "9,050-9,950 estimated" and lead time, delivery place and certifications were not settled, yet the PO was issued and both signed
    const have = new Set(tm.items.map(i => i.key)), nameOf = (k) => CHECKLIST.find(c => c.key === k)?.en || k;
    const miss = ['unit_price', 'quantity', 'lead_time', 'payment'].filter(k => !have.has(k));
    if (!have.has('incoterm') && !have.has('port')) miss.push('incoterm');
    need(!miss.length, 'terms_incomplete', `Not settled yet in the effective terms v${tm.version}: ${miss.map(nameOf).join(', ')}. Have both owners settle these and make a new terms version, then issue the PO`);
    const loose = tm.items.filter(i => ['unit_price', 'quantity'].includes(i.key) && (/estimat|approx|about|around|to be decided|TBD|range|pending lock/i.test(i.value) || /\d\s*[–—~-]\s*[$¥€]?\s*\d/.test(i.value)));
    need(!loose.length, 'price_not_locked', `The price is not locked yet: ${loose.map(i => `${nameOf(i.key)} "${i.value}"`).join('; ')}. Have both owners fix it to one number and make a new terms version, then issue the PO`);
    // Decided 12-02: signing the PO/PI authorizes the release conditions in advance, so payment must state how many installments and each share
    need(parsePcts(tm.items.find(i => i.key === 'payment')?.value), 'payment_unclear', `In the effective terms v${tm.version}, payment "${tm.items.find(i => i.key === 'payment')?.value}" does not say how many installments or each share (for example "30% deposit, 70% against B/L copy"). Have both owners make it clear and make a new terms version, then issue the PO`);
  }
  need(Array.isArray(lines) && lines.length, 'missing', 'At least one line');
  const termNums = new Set(); for (const it of tm.items) for (const n of numbersIn(it.value)) termNums.add(n);
  // Several lines are fine: each line's unit price must have been said in this room (or be in the effective terms); the agent may not invent prices
  const roomNums = new Set([...termNums]); for (const m of msgsOf(tid)) for (const n of numbersIn(m.text)) roomNums.add(n);
  const bad = lines.filter(l => !roomNums.has(Number(l.unit_price)));
  need(!bad.length, 'price_not_in_room', `Nobody in this room said these unit prices and they are not in the effective terms v${tm.version}: ${bad.map(b => b.unit_price).join(', ')}`);
  const cl = lines.map(l => { const qty = Number(l.qty), price = Number(l.unit_price); need(qty > 0 && price > 0, 'bad_line', 'Quantity and unit price must be above 0'); return { desc: clean(l.desc, 160), qty, unit: clean(l.unit || 'pcs', 12), unit_price: price, amount: Math.round(qty * price * 100) / 100 }; });
  const total = Math.round(cl.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  // The total must match the effective terms: equal to a number in the unit price item (a total price), or unit price × quantity
  const up = tm.items.find(i => i.key === 'unit_price'), qtyN = [...numbersIn(tm.items.find(i => i.key === 'quantity')?.value || '')][0] || 1;
  const upNums = [...numbersIn(up?.value || '')];
  need(!up || upNums.some(n => Math.abs(n - total) < 0.01 || Math.abs(n * qtyN - total) < 0.01), 'total_mismatch', `Total ${total} does not match the effective terms v${tm.version} (the unit price item says "${up?.value}", quantity ${qtyN})`);
  const prev = one('SELECT * FROM docs WHERE thread_id=? AND type=? ORDER BY version DESC LIMIT 1', tid, type);
  const number = prev?.number || nextNumber(type);
  const version = (prev?.version || 0) + 1;
  // Currency: from the effective terms -> from both columns of the contract -> the project's currency -> "yuan / ¥" in the unit price (12-02 test: the currency was not in the terms and a PO for a CNY order came out in USD)
  const cRow = checklistOf(tid).find(c => c.key === 'currency') || {};
  const curTxt = [tm.items.find(i => i.key === 'currency')?.value, cRow.seller, cRow.buyer].filter(Boolean).join(' ');
  const upTxt = tm.items.find(i => i.key === 'unit_price')?.value || '';
  const zhCur = /lari|GEL|₾/.test(curTxt + upTxt) ? 'GEL' : /euro|EUR|€/.test(curTxt + upTxt) ? 'EUR' : /pound|GBP|£/.test(curTxt + upTxt) ? 'GBP' : '';   // Currency names written in words in the contract (12-02 added lari, euro, pound)
  const ccy = (String(curTxt).toUpperCase().match(/\b(USD|CNY|RMB|EUR|GBP|GEL|KZT|RUB|AED|JPY|KRW|AUD)\b/) || [])[1]?.replace('RMB', 'CNY') || zhCur || (/yuan|CNY|RMB|¥/.test(curTxt + upTxt) ? 'CNY' : project(t.project_id).currency || 'USD');
  const pj = project(t.project_id), p = party(t.party_id);
  const line_ = (pj.lines || []).find(l => l.id === t.line_id);
  const plan = planFromTerms({ payment: tm.items.find(i => i.key === 'payment')?.value || '', total, currency: ccy, kind: line_?.kind === 'sample' ? 'sample' : 'goods' });
  const body = { plan, type, number, version, date: new Date().toLocaleDateString('sv-SE'), currency: ccy, lines: cl, total, buyer: { name: pj.title ? `Buyer of ${pj.title}` : 'Buyer' }, seller: { name: p.name, city: p.city }, terms_version: tm.version, terms: tm.items.filter(i => !['unit_price', 'quantity', 'currency', 'product'].includes(i.key)).map(i => ({ key: i.key, label: CHECKLIST.find(c => c.key === i.key)?.en || i.key, value: i.value })), notes: (notes || []).map(x => clean(x, 200)) };
  const id = rid('doc');
  run(`UPDATE docs SET status='superseded' WHERE thread_id=? AND type=? AND status IN ('draft','sent')`, tid, type);
  run('INSERT INTO docs(id,thread_id,project_id,type,number,version,terms_id,body,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', id, tid, pj.id, type, number, version, tm.id, S(body), 'draft', by, now(), now());
  await renderDoc(id).catch(e => console.error('[deal] pdf', e.message));
  bump(pj.id);
  return docGet(id);
}
const sh = (cmd, args, timeout = 90000) => new Promise((res, rej) => execFile(cmd, args, { timeout }, (e, o) => e ? rej(e) : res(o)));
async function renderDoc(id) {
  if (process.env.AGENT_NO_PDF === '1') return;   // Tests: make the PDF without starting Chrome
  const d = docGet(id);
  const dir = path.resolve(DATA, 'docs'); fs.mkdirSync(dir, { recursive: true });
  const html = path.join(dir, `${d.number}-v${d.version}.html`), pdf = path.join(dir, `${d.number}-v${d.version}.pdf`);
  fs.writeFileSync(html, docHtml(d));
  await printPdf(html, pdf, { timeout: 90000 }).catch(() => {});   // Chrome on the Mac, chromium on the server (sys.js)
  if (fs.existsSync(pdf)) run('UPDATE docs SET pdf=? WHERE id=?', pdf, id);
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let LOCKUP = null;
const lockup = () => { if (LOCKUP == null) { try { LOCKUP = fs.readFileSync(path.join(ROOT, 'web2', 'port-lockup.svg'), 'utf8').replace(/<\?xml[^>]*>/, '').replace('<svg ', '<svg class="lk" '); } catch { LOCKUP = ''; } } return LOCKUP; };
export function docHtml(d) {
  const b = d.body, sg = d.signs || {};
  const M = (a) => money(a, b.currency);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  body{font:12px/1.55 -apple-system,'Helvetica Neue',Arial,sans-serif;color:#0B0B0C;margin:36px 40px}h1{font:400 26px/1.2 Georgia,serif;margin:0 0 4px}.eb{font:500 10px/1.4 Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#7A7973}
  table{width:100%;border-collapse:collapse;margin:14px 0}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #ddd;vertical-align:top}th{font-weight:500;color:#7A7973;font-size:11px}td.n,th.n{text-align:right;font-family:Menlo,monospace}
  .two{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:14px 0}.box{border:1px solid #ddd;border-radius:6px;padding:10px 12px}.sig{height:46px;border-bottom:1px solid #0B0B0C;font:italic 18px Georgia,serif;padding-top:16px}.tot{font:600 15px Menlo,monospace;text-align:right}
  .lkw{margin:0 0 14px}.lkw svg.lk{height:22px;width:auto;display:block}
  </style></head><body>${lockup() ? `<div class="lkw">${lockup()}</div>` : ''}<div class="eb">Equator Port · ${esc(DOC[b.type].en)}</div><h1>${esc(DOC[b.type].en)} ${esc(b.number)}</h1><div class="eb">Version ${b.version} · ${esc(b.date)} · per terms v${b.terms_version} · ${esc(b.currency)}</div>
  <div class="two"><div class="box"><div class="eb">Buyer</div>${esc(b.buyer.name)}</div><div class="box"><div class="eb">Seller</div>${esc(b.seller.name)}<br>${esc(b.seller.city || '')}</div></div>
  <table><thead><tr><th>Item</th><th class="n">Qty</th><th class="n">Unit price</th><th class="n">Amount</th></tr></thead><tbody>${b.lines.map(l => `<tr><td>${esc(l.desc)}</td><td class="n">${l.qty} ${esc(l.unit)}</td><td class="n">${M(l.unit_price)}</td><td class="n">${M(l.amount)}</td></tr>`).join('')}</tbody></table>
  <div class="tot">Total ${M(b.total)}</div>
  <table><tbody>${b.terms.map(x => `<tr><th style="width:26%">${esc(x.label)}</th><td>${esc(x.value)}</td></tr>`).join('')}</tbody></table>
  ${b.notes.length ? `<p>${b.notes.map(esc).join('<br>')}</p>` : ''}
  ${b.plan ? `<div class="eb" style="margin-top:16px">Payment plan and release conditions</div><table><thead><tr><th>Installment</th><th class="n">Amount</th><th>When paid</th><th>When released to the seller</th></tr></thead><tbody>${planLines(b.plan).map(l => `<tr><td>${esc(l.name)}</td><td class="n">${esc(l.amount)}</td><td>${esc(l.fund.replace(/\byou\b/gi, 'the buyer'))}</td><td>${esc(l.release.replace(/\byou (object|confirm)\b/gi, 'the buyer $1s').replace(/\byou\b/gi, 'the buyer'))}</td></tr>`).join('')}</tbody></table><ol style="margin:6px 0 0;padding-left:18px">${planClauses(b.plan).map(c => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}
  <div class="two"><div><div class="eb">Signed by the buyer</div><div class="sig">${esc(sg.buyer?.name || '')}</div><div class="eb">${sg.buyer ? new Date(sg.buyer.at).toLocaleString('en-GB', { hour12: false }) : ''}</div></div><div><div class="eb">Signed by the seller</div><div class="sig">${esc(sg.seller?.name || '')}</div><div class="eb">${sg.seller ? new Date(sg.seller.at).toLocaleString('en-GB', { hour12: false }) : ''}</div></div></div>
  </body></html>`;
}
// The owner taps "Send and sign" / "Sign"
export async function sendDoc(id, side, name) {
  const d = docGet(id); need(d, 'no_doc', null, 404);
  need(DOC[d.type].by === side, 'not_yours', 'Only the issuing side can send it');
  need(d.status === 'draft', 'not_draft', 'This one has already been sent');
  run(`UPDATE docs SET status='sent', updated_at=? WHERE id=?`, now(), id);
  postAs(d.thread_id, side === 'buyer' ? 'buyer' : 'party', 'owner', `${DOC[d.type].en} ${d.number} v${d.version} (PDF)`, { kind: 'doc', id });
  return signDoc(id, side, name);
}
export async function signDoc(id, side, name) {
  const d = docGet(id); need(d, 'no_doc', null, 404);
  need(['sent', 'partially_signed'].includes(d.status), 'not_signable', 'Only the latest sent version can be signed');
  need(!d.signs[side], 'signed', 'Your side has already signed');
  need(String(name || '').trim().length >= 2, 'missing', 'Write the signer\'s name');
  const signs = { ...d.signs, [side]: { name: clean(name, 40), at: now() } };
  const status = signs.buyer && signs.seller ? 'signed' : 'partially_signed';
  run('UPDATE docs SET signs=?, status=?, updated_at=? WHERE id=?', S(signs), status, now(), id);
  await renderDoc(id).catch(() => {});
  postAs(d.thread_id, 'platform', 'platform', `${side === 'buyer' ? 'The buyer in person' : sellerName(party(thread(d.thread_id).party_id))} signed ${DOC[d.type].en} ${d.number} v${d.version}${status === 'signed' ? '; both sides have signed' : ''}.`, { kind: 'doc', id });
  bump(d.project_id);
  if (side === 'buyer' && d.type === 'PO') setTimeout(() => autoSellerOnPO(id).catch(e => console.error('[deal] seller PO', e.message)), 2500);
  await checkDealDone(d.thread_id);
  return docGet(id);
}
// The simulated seller in person: receives the signed PO -> signs the PO, issues a PI with the same lines, signs it and sends it back
async function autoSellerOnPO(po_id) {
  const po = docGet(po_id), t = thread(po.thread_id), p = party(t.party_id); if (!isSim(p)) return;
  if (!po.signs.seller) await signDoc(po_id, 'seller', sellerName(p));
  if (!docsOf(t.id).some(x => x.type === 'PI' && ['sent', 'partially_signed', 'signed'].includes(x.status))) {
    const pi = await makeDoc(t.id, 'PI', { lines: po.body.lines.map(l => ({ desc: l.desc, qty: l.qty, unit: l.unit, unit_price: l.unit_price })), notes: po.body.notes }, 'seller');
    await sendDoc(pi.id, 'seller', sellerName(p));
    const pj = project(t.project_id);
    say(pj.id, 'system', `${p.short} signed the PO and sent PI ${pi.number} for your signature.`, { doc: pi.id, thread_id: t.id });
  }
}
// PO and PI both signed in the same version by both sides -> deal -> into escrow (the second half handled by 4350)
async function checkDealDone(tid) {
  const signed = (ty) => one(`SELECT id FROM docs WHERE thread_id=? AND type=? AND status='signed' ORDER BY version DESC LIMIT 1`, tid, ty);
  const t = thread(tid);
  if (!signed('PO') || !signed('PI') || t.rstate === 'signed') return;
  const po = docGet(signed('PO').id), pj = project(t.project_id), p = party(t.party_id);
  run(`UPDATE threads SET rstate='signed', status='ordered', updated_at=? WHERE id=?`, now(), tid);
  postAs(tid, 'platform', 'platform', 'Both sides signed the same version of the PO and PI; the deal is done.', { kind: 'deal_done' });
  // Payment milestones follow the payment terms in the effective terms ("30% deposit, 70% before shipment" -> 30 / 70)
  const pay = effectiveTerms(tid)?.items.find(i => i.key === 'payment')?.value || '';
  if (po.body.plan) return dealDoneV2(t, po, pay);   // From 12-02: follow the payment plan signed in the PO / PI (pay.js)
  const pcts = [...String(pay).matchAll(/(\d{1,3})\s*%/g)].map(m => Number(m[1])).filter(x => x > 0 && x <= 100);
  const ms = pcts.length >= 2 && Math.abs(pcts.reduce((a, b) => a + b, 0) - 100) < 1
    ? pcts.map((x, i) => ({ name: i === 0 ? `Deposit ${x}%` : i === pcts.length - 1 ? `Balance ${x}%` : `Installment ${i + 1}: ${x}%`, pct: x, release_on: i === 0 ? 'After work starts / you approve the pre-production sample' : 'After inspection passes and you confirm delivery', status: 'held' }))
    : [{ name: 'Full payment', pct: 100, release_on: 'After you confirm delivery', status: 'held' }];
  const line = (pj.lines || []).find(l => l.id === t.line_id);
  const kind = line?.kind === 'sample' ? 'sample' : 'goods';
  const oid = rid('od');
  run('INSERT INTO orders(id,project_id,thread_id,party_id,kind,title,terms,amount,currency,status,milestones,number,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    oid, pj.id, tid, p.id, kind, line?.title || (kind === 'sample' ? 'Samples' : 'Bulk order'), S({ po: po.number, pi: signed('PI') && docGet(signed('PI').id).number, terms_version: po.body.terms_version, payment: pay, currency: po.body.currency }), po.body.total, po.body.currency, 'booked', S(ms), po.number, now(), now());
  ms.forEach((m, i) => { const amt = +(po.body.total * m.pct / 100).toFixed(2); if (amt > 0) run('INSERT INTO escrow(id,project_id,order_id,milestone,payee,amount,currency,status,release_on,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', rid('es'), pj.id, oid, i, p.short, amt, po.body.currency, 'held', m.release_on, now()); });
  say(pj.id, 'system', `Deal with ${p.short} is done: PO ${po.number} and PI signed by both; ${money(po.body.total, po.body.currency)} into escrow.`, { deal_done: tid, order: oid });
  trace(pj.id, 'Platform', 'money', 'escrow', `${po.number}: ${money(po.body.total, po.body.currency)} into escrow (PO/PI signed by both)`);
  H.wakeBuyer(pj.id, { type: 'deal_signed', thread_id: tid, order: po.number }, { delay: 800 });
  bump(pj.id);
}

// ───────── The living contract: the platform reads every message in a room and writes what it says about the 14 items into the contract, quoting it ─────────
// 2026-12-02: "this process is the most important: a dynamic contract generated from the chat context"
const CONTRACT_SYS = `The "Unit price" item holds only the price per unit ("US$5.90 / pc"); totals, all-in prices, ranges and estimates go into note, never into the unit price.
Write amounts as short terms: "US$18 / pc", "1000 pcs · US$18,000", "CNY 13,000 incl. VAT"; never a formula like "USD18/pc×1000, total USD18,000", and never a whole sentence.
You are Equator's contract recorder. In an inquiry / negotiation room, a buyer and a seller (their agents, or the owners in person) are negotiating an order.
You get: the 14 terms (key, name, the buyer's column, the seller's column, status), the last few messages, and the message that just arrived (and who sent it).
Look only at the message that just arrived: which items does it state a position on, ask for, accept from the other side, or say it cannot do? Output one entry per item:
- side: the side that said it (buyer / seller)
- value: that side's current position on the item, **one term phrase of at most 12 words**, with numbers and units (for example "USD 3.80 / pc", "30% deposit + 70% against B/L", "blank 21 days + paint 10 days", "EXW Dongguan"); no requests, reasons or explanations (those go into note, at most 15 words)
- note: optional, one line (conditions, points to verify)
- verdict: agree (clearly accepts the other side's column / both sides match) | conflict (clearly cannot / disagrees with the other side) | info (only a proposal or explanation, not matched yet)
Do not output items it does not address; invent nothing; small talk and questions are not positions. Output JSON only: {"updates":[{"key":"...","side":"...","value":"...","verdict":"...","note":"..."}]}`;
const busyC = new Map();
export function onRoomMessage(tid, seq) {
  const t = thread(tid); if (!t?.phase || offline()) return;
  const m = one('SELECT * FROM msgs WHERE seq=?', seq); if (!m || m.sender === 'platform' || !String(m.text || '').trim()) return;
  // 12-02 UI test: after both signed the checklist rolled back (10 matched -> 3). Once the deal is done the contract no longer changes from the chat; once terms are effective, only the owners speaking changes the contract
  if (['signed', 'closed'].includes(t.rstate)) return;
  if (effectiveTerms(tid) && m.author !== 'owner') return;
  const prev = busyC.get(tid) || Promise.resolve();
  const job = prev.then(() => extractContract(tid, m)).catch(e => console.error('[contract]', e.message)).finally(() => { if (busyC.get(tid) === job) busyC.delete(tid); });
  busyC.set(tid, job);
}
async function extractContract(tid, m) {
  const t = thread(tid), pj = project(t.project_id), p = party(t.party_id);
  const side = m.sender === 'buyer' ? 'buyer' : 'seller';
  const recent = msgsOf(tid).filter(x => x.seq < m.seq && x.sender !== 'platform').slice(-6).map(x => ({ from: x.sender === 'buyer' ? (x.author === 'owner' ? 'Buyer in person' : 'Buyer\'s agent') : (x.author === 'owner' ? 'Seller in person' : 'Seller\'s agent'), text: String(x.text).slice(0, 500) }));
  const list = checklistOf(tid).map(c => ({ key: c.key, name: c.en, buyer: c.buyer || '', seller: c.seller || '', state: c.state }));
  const offer = m.payload?.offer ? { offer: m.payload.offer } : {};
  const user = JSON.stringify({ terms: list, recent, new_message: { from: side === 'buyer' ? (m.author === 'owner' ? 'Buyer in person' : 'Buyer\'s agent') : (m.author === 'owner' ? `Seller in person (${p.short})` : `Seller's agent (${p.short})`), text: String(m.text).slice(0, 1500), ...offer } });
  const r = await runAs(pj.user_id, () => complete({ who: 'contract', model: m.author === 'owner' ? BRAIN_MODEL : FAST_MODEL, json: true, temperature: 0, maxTokens: 900, timeout: 60000, messages: [{ role: 'system', content: CONTRACT_SYS }, { role: 'user', content: user }] }), pj.id);
  let ups = []; try { ups = JSON.parse(String(r.content || '').replace(/^```json|```$/g, '')).updates || []; } catch { return; }
  ups = ups.filter(u => CHECK_KEYS.includes(u.key) && u.value && (u.side || side) === side).slice(0, 14);
  if (!ups.length) return;
  try { updateChecklist(tid, side, ups.map(u => ({ key: u.key, value: clean(u.value, 40), verdict: u.verdict, note: clean(u.note || '', 60), src_seq: m.seq })), { by: m.author === 'owner' ? 'owner' : 'contract' }); }
  catch (e) {   // The seller's agent went beyond its limits (for example quoted below the floor): this item is not accepted and a note is logged
    trace(t.project_id, 'Platform', 'note', 'contract', `Not accepted into the contract: ${e.message}`);
  }
}

// Conversations opened before the redesign (no room): moved in as inquiry rooms, the buyer's column from the brief, the contract read message by message from the old chat
export async function adoptOld(pj, { readHistory = true } = {}) {
  const olds = threadsOf(pj.id).filter(t => !t.phase && !['declined', 'closed'].includes(t.status));
  for (const t of olds) {
    const key = keyOf(t.line_id, t.service);
    run(`UPDATE threads SET phase='inquiry', rstate='open' WHERE id=?`, t.id);
    for (const k of CHECK_KEYS) run('INSERT OR IGNORE INTO checklist(thread_id,key,updated_at) VALUES(?,?,?)', t.id, k, now());
    const first = msgsOf(t.id).find(m => m.sender === 'buyer');
    for (const [k, val] of Object.entries(buyerColumn(pj, key))) if (val) run('UPDATE checklist SET buyer=?, buyer_src=?, buyer_by=?, updated_at=? WHERE thread_id=? AND key=? AND buyer=?', clean(val, 200), first?.seq || null, 'agent', now(), t.id, k, '');
    run(`INSERT INTO matches(project_id,mkey,party_id,rank,score,reasons,state,thread_id,selected,created_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(project_id,mkey,party_id) DO UPDATE SET state='inquired', thread_id=excluded.thread_id, selected=1`, pj.id, key, t.party_id, 99, 0, '{}', 'inquired', t.id, 1, now());
    if (first) run(`INSERT INTO match_meta(project_id,mkey,text,updated_at) VALUES(?,?,?,?) ON CONFLICT(project_id,mkey) DO UPDATE SET text=CASE WHEN match_meta.text='' THEN excluded.text ELSE match_meta.text END`, pj.id, key, first.text.slice(0, 4000), now());
    if (readHistory && !offline()) for (const m of msgsOf(t.id).filter(x => x.sender !== 'platform')) { try { await extractContract(t.id, m); } catch (e) { console.error('[adopt]', t.id, e.message); } }
  }
  bump(pj.id);
  return olds.map(t => t.id);
}

// ───────── For the page (matching, each room's checklist / terms / documents) ─────────
export function dealView(pj) {
  const keys = [...new Set([...all('SELECT DISTINCT mkey FROM matches WHERE project_id=?', pj.id).map(r => r.mkey), ...all('SELECT mkey FROM match_meta WHERE project_id=?', pj.id).map(r => r.mkey)])];
  const rooms = threadsOf(pj.id).filter(t => t.phase).map(t => {
    const p = party(t.party_id) || {};
    return { id: t.id, key: keyOf(t.line_id, t.service), party: p.short, party_id: p.id, city: p.city, sim: isSim(p), phase: t.phase, rstate: t.rstate, rank: t.rank, status: t.status, busy: !!t.busy, count: checklistCount(t.id), checklist: checklistOf(t.id).map(c => ({ ...c, history: c.changes ? clauseLog(t.id, c.key).slice(-6).map(h => ({ side: h.side, value: h.value, by: h.by, seq: h.seq, at: h.at })) : [] })), terms: termsOf(t.id), docs: docsOf(t.id).map(d => ({ ...d, pdf: !!d.pdf, auth: d.body.plan ? { lines: planLines(d.body.plan), clauses: planClauses(d.body.plan) } : null })), order: one('SELECT id FROM orders WHERE thread_id=? ORDER BY created_at DESC LIMIT 1', t.id)?.id || null };
  });
  return { matches: keys.map(k => matchView(pj, k)), rooms, states: CHECK_STATE };
}
// For your agent (compact)
export function dealForAgent(pj) {
  const v = dealView(pj);
  return {
    matches: v.matches.map(m => ({ key: m.key, scanned: m.scanned, inquiry_text_ready: !!m.text, candidates: m.candidates.map(c => ({ party_id: c.party_id, name: c.name, rank: c.rank, pros: c.reasons.pros, doubts: c.reasons.doubts, ref_price: c.reasons.price, note: c.agent_note || undefined, recommended: c.recommended, owner_ticked: c.selected, state: c.state })) })),
    rooms: v.rooms.map(r => ({ thread_id: r.id, key: r.key, party: r.party, phase: r.phase, state: r.rstate, rank: r.rank, count: r.count,
      checklist: r.checklist.map(c => ({ key: c.key, buyer: c.buyer || undefined, buyer_by: c.buyer ? c.buyer_by || 'agent' : undefined, buyer_seq: c.buyer_src || undefined, seller: c.seller || undefined, seller_by: c.seller ? c.seller_by || 'agent' : undefined, seller_seq: c.seller_src || undefined, state: c.state, waiting: c.waiting || undefined, note: c.note || undefined })),
      recent: msgsOf(r.id).slice(-10).map(m => ({ seq: m.seq, from: m.sender === 'buyer' ? (m.author === 'owner' ? 'Owner in person' : 'You') : m.sender === 'party' ? (m.author === 'owner' ? 'Other side in person' : 'Other side\'s agent') : 'Platform', text: String(m.text).slice(0, 240) })),
      terms: r.terms.slice(-2).map(x => ({ id: x.id, version: x.version, state: x.state, approved: Object.keys(x.approvals) })), docs: r.docs.map(d => ({ id: d.id, type: d.type, number: d.number, version: d.version, status: d.status, total: d.body.total, signed: Object.keys(d.signs) })) })),
  };
}

// Terms in effect: with a single unit price and quantity, make the PO draft from the terms on the spot (no waiting 4 minutes for the agent); multiple lines / models go to the agent
async function autoPO(tid) {
  const tm = effectiveTerms(tid); if (!tm) return null;
  if (docsOf(tid).some(d => d.type === 'PO' && (d.terms_id === tm.id || d.body?.terms_version === tm.version))) return null;
  const v = (k) => tm.items.find(i => i.key === k)?.value || '';
  const ups = [...numbersIn(v('unit_price'))], qs = [...numbersIn(v('quantity'))];
  if (ups.length !== 1 || qs.length !== 1) return null;
  const desc = v('product') || project(thread(tid).project_id).title || 'Goods';
  return makeDoc(tid, 'PO', { lines: [{ desc, qty: qs[0], unit_price: ups[0] }] }, 'buyer');
}

// After both signed (the payment flow decided 12-02): you pay the deposit and it goes to the factory the day it arrives; the balance goes into escrow after inspection passes, with the inspection report sent directly + B/L check + a 5-working-day objection window, released automatically as you signed unless you hold it
function dealDoneV2(t, po, paytxt) {
  const pj = project(t.project_id), p = party(t.party_id);
  const piRow = one(`SELECT id FROM docs WHERE thread_id=? AND type='PI' AND status='signed' ORDER BY version DESC LIMIT 1`, t.id), pi = piRow ? docGet(piRow.id) : null;
  const line = (pj.lines || []).find(l => l.id === t.line_id);
  const kind = line?.kind === 'sample' ? 'sample' : 'goods';
  const plan = po.body.plan;
  const ms = plan.steps.map(s => ({ name: s.name, pct: s.pct, release_on: s.type === 'deposit' ? 'Paid to the seller the day it arrives' : s.release.map(k => ({ inspection: 'Inspection passed', bl: 'B/L checked', arrived: 'Arrived at port', owner: 'You confirm receipt' }[k] || k)).join(' + '), status: 'held' }));
  const oid = rid('od');
  run('INSERT INTO orders(id,project_id,thread_id,party_id,kind,title,terms,amount,currency,status,milestones,number,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    oid, pj.id, t.id, p.id, kind, line?.title || (kind === 'sample' ? 'Samples' : 'Bulk order'), S({ po: po.number, pi: pi?.number, terms_version: po.body.terms_version, payment: paytxt, currency: po.body.currency }), po.body.total, po.body.currency, 'booked', S(ms), po.number, now(), now());
  const o = one('SELECT * FROM orders WHERE id=?', oid);
  postAs(t.id, 'platform', 'platform', `Payments follow the plan both sides signed: ${plan.steps.map(s => `${s.name} ${money(s.amount, s.currency)}`).join('; ')}. The receiving account is the company account locked at signing.`, { kind: 'pay_plan', order: oid });
  startPay({ ...o, terms: J(o.terms, {}) }, plan, { po, pi });
  trace(pj.id, 'Platform', 'money', 'plan', `${po.number} payment plan: ${plan.steps.map(s => s.name).join(' / ')}`);
  H.wakeBuyer(pj.id, { type: 'deal_signed', thread_id: t.id, order: po.number, text: `Both sides signed. Payments follow the signed plan; the first is ${plan.steps[0].name} ${money(plan.steps[0].amount, plan.steps[0].currency)}, which they must tap "Pay" for themselves in the order file. You cannot pay for them, and never say it "has been paid".` }, { delay: 800 });
  bump(pj.id);
}
