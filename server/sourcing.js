// The owner decides when sourcing starts (2026-12-01: "starting sourcing is something the user starts and decides").
//   - Your agent cannot send requests for quotes itself: once ready (brief filled in, a few matching suppliers picked, RFQ written) it calls propose_sourcing to show a "Start sourcing?" card;
//   - The card shows readiness, who it goes to and what is sent. Two ways to send: formal RFQ (past the quote gate, with the RFQ pack, factories quote accurately in one round) / rough ask (price range only); below the gate the first option is "Fill in first";
//   - When the owner taps, the platform sends it itself (engine.startSourcing), without the model.
//   - Factories can set a "minimum completeness" (like an MOQ): formal RFQs below it are not sent to them; some factories take no rough asks.
// RFQ pack: factories get one structured document (specs, items to quote, items left to the factory, approved drafts and spec sheet), not the whole conversation: in round two each counterpart read about 17,000 tokens per conversation.
import { one, all, run, now, rid, S, J, Fail, need } from './db.js';
import { project, itemsOf, party, threadsOf } from './store.js';
import { score } from './score.js';
import { fieldDefs, CAT_FAMILY } from './templates.js';
import { SERVICE_NAME, COMP } from './network.js';
import { briefState } from './fields.js';

const settled = (i) => i.author !== 'party' && !['draft', 'rejected', 'replaced'].includes(i.status);
export const scoreOf = (pj) => score(pj.category, pj.fields, itemsOf(pj.id).filter(settled), pj.mode);

// A factory's threshold (inferred from size if the profile says nothing: big factories with MOQ over 1,000 take only formal RFQs scoring 70+)
export function gateOf(p) {
  const pr = p.profile || {};
  const bigMoq = Math.max(0, ...((pr.catalog || []).map(c => Number(c.moq) || 0)));
  return { min_score: pr.min_score ?? (p.kind === 'factory' && bigMoq >= 1000 ? 70 : 0), rough: pr.accept_rough ?? true };
}

const T = {
  title: { en: (what, n) => `Start sourcing: ${what} — send to ${n}?` },
  title_svc: { en: (what, n) => `Find a provider: ${what} — ask ${n}?` },
  score: { en: (s, ok, min) => `RFQ readiness ${s}/100${ok ? ' — ready for a formal RFQ' : ` — a formal RFQ needs ${min} and all must-haves`}.` },
  formal: { en: (n) => `Send formal RFQ (${n})` },
  formal_d: { en: (pk) => `With the RFQ pack: ${pk}. Every factory quotes from the same pack, so quotes are accurate and comparable` },
  rough: { en: (n) => `Just a rough price check (${n})` },
  rough_d: { en: () => 'Asks only for a price range, not a formal quote — fast, but wide' },
  fill: { en: (m) => `Complete it first (missing: ${m})` },
  fill_d: { en: (ai) => ai ? `${ai} of these I can draft right away for you to approve` : 'These need your decision' },
  none: { en: () => 'Not now' },
  skip: { en: (names, why) => `Not sending to ${names}: ${why}.` },
  why_min: { en: (m) => `they only take formal RFQs scoring ${m}+` },
  why_rough: { en: () => 'they do not answer rough price checks' },
};
const t = (lang, k, ...a) => T[k].en(...a);

// Your agent shows the "Start sourcing?" card (replaces the old open card for the same purchase item)
export function proposeSourcing(pj, { line_id = '', service = '', party_ids = [], text = '', why = '' }, createApproval) {
  need(String(text).length >= 40, 'short', 'The RFQ must ask everything in one go (product, specs, quantity, what to reply with)');
  const ps = [...new Set(party_ids)].slice(0, 5).map(party).filter(Boolean);
  need(ps.length, 'no_party', 'Pick at least one supplier');
  const ln = (pj.lines || []).find(l => l.id === line_id);
  need(!(ln && ln.deal === 'specified'), 'specified', `"${ln?.title}" is a specified part bought by the main factory: name the model in the main factory's RFQ instead of sourcing it separately`);
  const sc = scoreOf(pj), st = briefState(pj);
  // Formal RFQ: past the quote gate + the brief is signed off (and not changed since)
  const rfq = { ...sc.gates.rfq, ok: sc.gates.rfq.ok && !!st.signoff && !st.signoff.stale };
  const L_ = pj.lang;
  const formalTo = ps.filter(p => gateOf(p).min_score <= sc.score), roughTo = ps.filter(p => gateOf(p).rough);
  const skipF = ps.filter(p => !formalTo.includes(p)), skipR = ps.filter(p => !roughTo.includes(p));
  const pack = [sc.spec && 'Spec sheet', itemsOf(pj.id).some(i => settled(i) && ['generated', 'image'].includes(i.kind)) && 'Look images', sc.model3d && '3D', 'Brief'].filter(Boolean).join(' + ');
  const what = service ? (SERVICE_NAME[service] || service) : (pj.lines.find(l => l.id === line_id)?.title || pj.title || 'This order');
  const base = { line_id, service, text: String(text).slice(0, 4000) };
  const options = [];
  const missing = rfq.missing.length ? rfq.missing : sc.gates.rfq.unconfirmed?.length ? sc.gates.rfq.unconfirmed.map(x => ({ ...x, who: 'owner' })) : (!st.signoff || st.signoff.stale) && sc.gates.rfq.ok ? [{ key: 'signoff', label: 'sign off the brief', who: 'owner' }] : sc.todo.slice(0, 4);
  if (!rfq.ok && !service) options.push({ label: t(L_, 'fill', missing.slice(0, 3).map(m => m.label).join(', ')), detail: t(L_, 'fill_d', missing.filter(m => m.who === 'ai').length), fill: { keys: missing.map(m => m.key) } });
  if ((rfq.ok || service) && formalTo.length) options.push({ label: t(L_, 'formal', formalTo.length), detail: t(L_, 'formal_d', pack) + (skipF.length ? ' · ' + t(L_, 'skip', skipF.map(p => p.short).join(', '), t(L_, 'why_min', gateOf(skipF[0]).min_score)) : ''), source: { ...base, mode: 'formal', party_ids: formalTo.map(p => p.id) } });
  if (roughTo.length && !service) options.push({ label: t(L_, 'rough', roughTo.length), detail: t(L_, 'rough_d') + (skipR.length ? ' · ' + t(L_, 'skip', skipR.map(p => p.short).join(', '), t(L_, 'why_rough')) : ''), source: { ...base, mode: 'rough', party_ids: roughTo.map(p => p.id) } });
  options.push({ label: t(L_, 'none') });
  const title = t(L_, service ? 'title_svc' : 'title', what, ps.length);
  const sr = screen(pj, { line_id, service }, ps.map(p => p.id));
  const body = [t(L_, 'score', sc.score, rfq.ok, rfq.min), sumLine(pj, sr), why].filter(Boolean).join(' ');
  const a = createApproval(pj, { kind: 'source', title, body, options, recommended: 0 });
  run('UPDATE approvals SET meta=? WHERE id=?', S({ key: keyOf(line_id, service), line_id, service, screen: sr, picked: ps.map(p => p.id), why: String(why || '').slice(0, 300) }), a.id);
  return { ...a, meta: { key: keyOf(line_id, service), screen: sr } };
}

// ───────── Screening and the whole find-a-factory flow (2026-12-02 "there seems to be no screening before entering the deal room" "the logic flow must be shown completely and clearly") ─────────
const LX = (pj, a, en) => en ?? a;
export const keyOf = (line_id, service) => service ? 'svc:' + service : line_id || 'main';
const num = (x) => { const n = Number(String(x ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };
// Every supplier in the network for the same category (or service) is checked against hard conditions: category, MOQ, lead time, RFQ threshold; sampling, certifications and prices are noted for reference
export function screen(pj, { line_id = '', service = '' }, picked = []) {
  const sc = scoreOf(pj);
  const line = (pj.lines || []).find(l => l.id === line_id);
  const qty = num(line?.qty) ?? pj.fields?.quantity?.v?.n ?? null;
  const dl = pj.fields?.deadline?.v?.date ? Math.floor((Date.parse(pj.fields.deadline.v.date) - Date.now()) / 864e5) : null;
  const fam = [pj.category, ...(CAT_FAMILY[pj.category] || [])];
  const comp = fam.includes('components') || picked.some(id => String(id).startsWith('pt_hq'));
  const all_ = all(`SELECT id FROM parties${comp ? '' : ` WHERE NOT ${COMP}`}`).map(r => party(r.id)).filter(Boolean);
  const rows = [];
  for (const p of all_) {
    const pr = p.profile || {}, mine = picked.includes(p.id);
    const checks = [];
    if (!service && p.kind === 'service' && !mine) continue;   // Screening for goods looks only at factories (service providers the agent picked along the way are listed too)
    if (service && p.kind !== 'service') continue;
    if (service || p.kind === 'service') {
      const svc = service || (p.services || [])[0];
      const fit = (p.services || []).includes(svc);
      if (!fit && !mine) continue;
      const r = pr.rates?.[svc];
      checks.push({ k: 'fit', ok: fit, text: `offers ${svc}` + ((pr.cities || []).length ? ' · ' + pr.cities.join(', ') : '') });
      if (r) checks.push({ k: 'price', info: true, text: `${r.price ? '$' + r.price + ' / ' + r.per : 'quoted per job'}${r.days ? ', ' + r.days + ' working days' : ''}` });
    } else {
      const fit = (p.categories || []).some(c => fam.includes(c));
      if (!fit && !mine) continue;
      checks.push({ k: 'fit', ok: fit, text: fit ? String(pr.business || '').slice(0, 60) : 'different category' });
      const cat = pr.catalog || [];
      const moq = cat.length ? Math.min(...cat.map(c => Number(c.moq) || 1)) : null;
      if (moq != null && qty != null) checks.push({ k: 'moq', ok: moq <= qty, text: moq <= qty ? `MOQ ${moq}, you need ${qty} — OK` : `MOQ ${moq.toLocaleString('en-US')}, you need only ${qty}` });
      const lead = Number(cat[0]?.lead_days) || null;   // Based on the main item (first in the price list), not the shortest supporting step
      if (lead && dl != null) checks.push({ k: 'lead', ok: lead <= dl, text: lead <= dl ? `lead time ~${lead} days, fits (${dl} days left)` : `lead time ~${lead} days, too slow (${dl} days left)` });
      else if (lead) checks.push({ k: 'lead', info: true, text: `lead time ~${lead} days` });
      const g = gateOf(p);
      if (g.min_score) checks.push({ k: 'gate', ok: sc.score >= g.min_score, text: `formal RFQs only, ${g.min_score}+ (you are at ${sc.score})` });
      if (pr.samples) checks.push({ k: 'sample', info: true, text: pr.samples.free_per_model ? `${pr.samples.free_per_model} free sample(s), ${pr.samples.days} days` : pr.samples.fee_per_model ? `sample $${pr.samples.fee_per_model}/model, ${pr.samples.days} days` : `the prototype is the sample, ${pr.samples.days} days` });
      if ((pr.certs || []).length) checks.push({ k: 'certs', info: true, text: (pr.certs || []).join(' · ') });
    }
    const pass = checks.every(c => c.ok !== false);
    rows.push({ party_id: p.id, name: p.short, city: p.city, kind: p.kind, pass, picked: mine, checks });
  }
  rows.sort((a, b) => (b.picked - a.picked) || (b.pass - a.pass));
  return { scanned: all_.length, relevant: rows.length, passed: rows.filter(r => r.pass).length, rows: rows.slice(0, 14), at: now() };
}
function sumLine(pj, sr) {
  const out = sr.rows.filter(r => !r.pass && !r.picked).slice(0, 3).map(r => `${r.name} (${r.checks.find(c => c.ok === false)?.text || ''})`);
  return `Screening: ${sr.scanned} in the network, ${sr.relevant} relevant, ${sr.passed} passed${out.length ? '; out: ' + out.join(', ') : ''}.`;
}
export const screenSummary = sumLine;
// The whole find-a-factory flow (one per purchase item / per service): used by the board's Find factories tile and the small cards in the chat
export function funnelOf(pj, { approvals = [], threads = [], orders = [] } = {}) {
  const keys = new Map();
  const add = (key, title, kind) => { if (!keys.has(key)) keys.set(key, { key, title, kind }); return keys.get(key); };
  for (const l of pj.lines || []) if ((l.deal || 'sign') !== 'specified') add(l.id, l.title, l.kind === 'service' ? 'service' : 'line');
  const srcCards = approvals.filter(a => a.kind === 'source');
  for (const a of srcCards) { const m = a.meta || {}; const k = m.key || keyOf(a.options?.find(o => o.source)?.source?.line_id, a.options?.find(o => o.source)?.source?.service); add(k, k.startsWith('svc:') ? (SERVICE_NAME[k.slice(4)] || k.slice(4)) : (pj.lines || []).find(l => l.id === k)?.title || pj.title, k.startsWith('svc:') ? 'service' : 'line'); }
  for (const t of threads) add(keyOf(t.line_id, t.service), t.service ? (SERVICE_NAME[t.service] || t.service) : (pj.lines || []).find(l => l.id === t.line_id)?.title || pj.title, t.service ? 'service' : 'line');
  const out = [];
  for (const f of keys.values()) {
    const cards = srcCards.filter(a => (a.meta?.key || keyOf(a.options?.find(o => o.source)?.source?.line_id, a.options?.find(o => o.source)?.source?.service)) === f.key);
    const card = cards[cards.length - 1] || null;
    const ths = threads.filter(t => keyOf(t.line_id, t.service) === f.key);
    const pickedOpt = card?.status === 'answered' ? card.options?.find(o => o.label === card.answer) : null;
    const asked = ths.map(t => ({ thread_id: t.id, party: t.party?.short || t.party?.name || '', party_id: t.party_id, status: t.status, mode: t.msgs?.find(m => m.sender === 'buyer' && m.payload?.mode)?.payload.mode || '', at: t.created_at, updated_at: t.updated_at }));
    const st = (s) => ths.filter(t => t.status === s).length;
    // Quoting something other than what was asked (12-02: a development pilot fee of US$18/unit was counted as "quoted"): rooms whose unit price item does not match do not count
    const priceOff = (t) => one(`SELECT state FROM checklist WHERE thread_id=? AND key='unit_price'`, t.id)?.state === 'conflict';
    const replies = { waiting: ths.filter(t => ['open', 'replied'].includes(t.status) && !t.offer).length, quoted: ths.filter(t => t.offer && !['declined'].includes(t.status) && !priceOff(t)).length, off: ths.filter(t => t.offer && t.status !== 'declined' && priceOff(t)).length, declined: st('declined'), negotiating: st('negotiating'), agreed: st('agreed') + st('ordered') };
    const offers = ths.filter(t => t.offer && t.status !== 'declined').map(t => { const o = t.offer || {}; const it = (o.items || [])[0] || {}; return { thread_id: t.id, party: t.party?.short || '', currency: o.currency || 'USD', unit_price: it.unit_price ?? o.price ?? null, qty: it.qty ?? null, moq: it.moq ?? null, lead_days: it.lead_days ?? o.days ?? null, sample_fee: o.sample_fee ?? null, incoterm: o.incoterm || '', payment: o.payment || '', note: String(o.notes || o.note || '').slice(0, 160) }; });
    const ords = orders.filter(o => ths.some(t => t.id === o.thread_id)).map(o => ({ number: o.number, status: o.status, amount: o.amount }));
    const now_ = ords.length ? 'order' : replies.negotiating || replies.agreed ? 'negotiate' : replies.quoted >= 2 ? 'compare' : replies.quoted || replies.declined ? 'replies' : ths.length ? 'asked' : card && card.status !== 'answered' ? 'decide' : card ? 'decide' : 'search';
    // Use the screening stored on the card if there is one; old cards and purchase items with no card yet are computed on the spot (no card yet = preview: who in the network could take it)
    const src_ = card?.options?.find(o => o.source)?.source;
    let sr = card?.meta?.screen || null;
    if (!sr) { try { sr = screen(pj, { line_id: f.kind === 'service' ? '' : f.key, service: f.kind === 'service' ? f.key.slice(4) : '' }, src_?.party_ids || ths.map(t => t.party_id)); } catch { sr = null; } }
    out.push({ ...f, now: now_,
      search: sr ? { scanned: sr.scanned, relevant: sr.relevant } : null,
      screen: sr ? { passed: sr.passed, rows: sr.rows, why: card?.meta?.why || '', preview: !card } : null,
      decide: card ? { approval_id: card.id, status: card.status, answer: card.answer || '', mode: pickedOpt?.source?.mode || null, at: card.answered_at || card.created_at } : null,
      asked, replies, offers, orders: ords });
  }
  return out;
}

// RFQ pack: one structured document for the factory (without budget, target price or who decides, which stay on the platform)
export function buildPackage(pj, mode) {
  const sc = scoreOf(pj);
  const defs = fieldDefs(pj.category);
  const spec = {}, ask = [];
  for (const f of Object.values(pj.fields)) {
    if (f.private || defs[f.key]?.private) continue;
    if (f.state === 'handoff') { ask.push(f.label); continue; }
    if (f.state === 'na' || !String(f.value || '').trim()) continue;
    spec[f.label] = String(f.value).slice(0, 240) + (f.details?.length ? '; ' + f.details.map(d => `${d.label} ${d.value}`).join('; ') : '') + (!(f.confirmed || f.locked) ? ' (not confirmed by the buyer; suggestions welcome)' : '');
  }
  const its = itemsOf(pj.id).filter(settled);
  // Recordings and the owner's own free text stay out of the RFQ pack (they often contain budgets and bottom lines); in other material summaries any platform-only number is masked
  const files = its.filter(i => i.author !== 'party' && !['audio', 'note'].includes(i.kind)).slice(-8).map(i => ({ name: i.name || i.url, kind: i.kind, about: maskPrivate(pj, String(i.reading || i.text || '').slice(0, mode === 'rough' ? 160 : i.meta?.style === 'pack' ? 2400 : 360)) }));   // The drawing pack's parts list goes to the factory in full (12-04 UI session)
  return {
    mode, score: sc.score, version: pj.signoff?.v ? 'v' + pj.signoff.v : 'draft', title: pj.title, summary: pj.summary, lines: pj.lines.map(l => ({ title: l.title, qty: `${l.qty ?? ''} ${l.unit || ''}`.trim(), kind: l.kind })),
    spec, please_propose: ask,
    please_quote: mode === 'rough' ? ['Unit price range (by quantity)', 'MOQ', 'Rough lead time'] : ['Tiered unit prices (by quantity)', 'MOQ', 'Sample fee and days', 'Lead time', 'Tooling / one-time costs (if any)', 'Payment terms', 'Incoterm'],
    files,
  };
}

// Platform-only numbers (budget, target price...) are masked in text sent to factories; thousands separators and k notation are recognized
export function maskPrivate(pj, text) {
  let out = String(text || '');
  const norm = (x) => String(x).replace(/(\d)[,\s'’](?=\d{3}(?!\d))/g, '$1');
  for (const f of Object.values(pj.fields || {})) {
    if (!f.private || !f.value) continue;
    for (const n of norm(f.value).match(/\d+(?:\.\d+)?/g) || []) {
      const v = Number(n); if (!n.includes('.') && v < 100) continue;
      const forms = [n, v >= 1000 ? v.toLocaleString('en-US') : null, v >= 1000 && v % 1000 === 0 ? v / 1000 + 'k' : null, v >= 1000 && v % 1000 === 0 ? v / 1000 + ' 000' : null].filter(Boolean);
      for (const x of forms) out = out.replace(new RegExp(`(?<![\\d.])${x.replace(/[.,]/g, m => '\\' + m)}(?![\\d]|\\.\\d)`, 'gi'), '**');
    }
  }
  return out;
}
