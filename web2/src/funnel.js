// Status and numbers for each cell of the road (idea → standard brief → find makers → negotiate → decide → escrow → delivery),
// and the six steps of sourcing: ① how many were checked in the network ② screening ③ your decision ④ who we asked ⑤ compare ⑥ negotiate (one line per purchase item / service).
// Data comes from the back end's funnel view (server/sourcing.js funnelOf); if missing, one line is pieced together from threads.
import { esc, S, I, M, hm, usd, heldStr } from './core.js';
import { apvCard, sentOf, MODE_NAME } from './apv.js';

export const TH_ST = { open: ['Awaiting reply', 'dash'], replied: ['Replied', 'ac'], quoted: ['Quoted', 'ac'], negotiating: ['Negotiating', 'warn'], agreed: ['Agreed', 'ok'], declined: ['Declined', 'bad'], ordered: ['Ordered', 'ink'], closed: ['Closed', 'dash'] };

export function funnels(d) {
  const f = d.funnel || d.project?.funnel;
  if (Array.isArray(f) && f.length) return f;
  // Older back end: pieced together from chats (no screening step)
  const map = new Map();
  for (const t of d.threads || []) {
    const key = t.service ? 'svc:' + t.service : t.line_id || 'main';
    if (!map.has(key)) map.set(key, { key, title: (d.project.lines || []).find(l => l.id === t.line_id)?.title || d.project.title || '', kind: t.service ? 'service' : 'line', search: null, screen: null, decide: null, asked: [], replies: { waiting: 0, quoted: 0, declined: 0, negotiating: 0, agreed: 0 }, offers: [], orders: [] });
    const x = map.get(key);
    x.asked.push({ thread_id: t.id, party: t.party?.short || t.party?.name || '', status: t.status, mode: '', at: t.created_at, updated_at: t.updated_at });
    if (t.offer && t.status !== 'declined') { x.replies.quoted++; const it = t.offer.items?.[0] || {}; x.offers.push({ thread_id: t.id, party: t.party?.short || t.party?.name || '', currency: t.offer.currency || 'USD', unit_price: it.unit_price ?? t.offer.price ?? null, moq: it.moq ?? null, lead_days: it.lead_days ?? t.offer.days ?? null, note: '' }); }
    else if (t.status === 'declined') x.replies.declined++; else x.replies.waiting++;
    if (t.status === 'negotiating') x.replies.negotiating++;
    if (['agreed', 'ordered'].includes(t.status)) x.replies.agreed++;
  }
  for (const x of map.values()) x.now = x.replies.negotiating || x.replies.agreed ? 'negotiate' : x.replies.quoted >= 2 ? 'compare' : x.replies.quoted || x.replies.declined ? 'replies' : 'asked';
  return [...map.values()];
}

// ───── The road ─────
export const STAGES = [['idea', 'Idea'], ['brief', 'Standard brief'], ['find', 'Matching'], ['talk', 'RFQ · Negotiation'], ['decide', 'Decide'], ['escrow', 'Escrow'], ['deliver', 'Delivered']];   // As in the video: matching → inquiry → negotiation (Deal Room) → signing
export const ALIAS = { deal: 'find', money: 'escrow', chat: 'idea' };
export function stages(d) {
  const p = d.project, th = d.threads || [], od = d.orders || [], es = d.escrow || [], ap = d.approvals || [];
  const F = funnels(d);
  const open = ap.filter(a => a.status === 'open' && !sentOf(a.id));
  const srcOpen = open.filter(a => a.kind === 'source').length;
  const sending = ap.some(a => a.status === 'open' && sentOf(a.id));
  const waiting = F.reduce((n, f) => n + (f.replies?.waiting || 0), 0);
  const priceOff = (t) => (d.deal?.rooms || []).find(r => r.id === t.id)?.checklist?.find(x => x.key === 'unit_price')?.state === 'conflict';   // A quote for something other than what was asked (development / trial fee) does not count as a quote
  const quoted = th.filter(t => t.offer && t.status !== 'declined' && !priceOff(t)).length;
  const nego = th.filter(t => ['negotiating', 'agreed'].includes(t.status)).length;
  const mats = (d.items || []).filter(i => i.author !== 'party' && !['draft', 'rejected', 'replaced'].includes(i.status)).length;   // Same count of materials as the Idea section
  const going = od.filter(o => ['in_progress', 'waiting', 'delivered'].includes(o.status)).length;
  const so = p.brief?.signoff;
  const active = [true, (d.chat || []).length > 0 || mats > 0, F.some(f => f.decide || f.asked?.length) || th.length > 0 || srcOpen > 0 || sending, quoted > 0 || nego > 0,
    open.some(a => a.kind !== 'source') || od.length > 0, es.length > 0, going > 0 || od.some(o => o.status === 'done')];
  let now = active.lastIndexOf(true);
  const allDone = od.length > 0 && od.every(o => ['done', 'cancelled'].includes(o.status)) && od.some(o => o.status === 'done');
  if (allDone) now = 7;
  const sub = [
    mats ? `${mats} materials` : '',
    so && !so.stale ? `Sign-off v${so.v}` : p.score ? `Ready ${p.score.score}` : '',
    srcOpen ? 'Your call' : sending ? 'Sending' : waiting ? `${waiting} asking` : th.length ? `${th.length} asked` : '',
    nego ? `${nego} negotiating` : quoted ? `${quoted} quoted` : '',
    open.length ? `${open.length} waiting for you` : '',
    es.some(e => e.status === 'held') ? heldStr(es) : '',
    going ? `${going} in progress` : allDone ? 'Arrived' : '',
  ];
  return STAGES.map(([k, t], i) => ({ k, t, sub: sub[i], st: i < now ? (k === 'brief' && !(so && !so.stale) ? 'part' : 'done') : i === now ? 'now' : 'todo' })).concat([{ now }]);
}

// ───── Sourcing: six steps ─────
const AT = { search: 0, screen: 1, decide: 2, asked: 3, replies: 3, compare: 4, negotiate: 5, order: 6 };
const CK = { fit: 'Category', moq: 'MOQ', lead: 'Lead time', gate: 'Threshold', sample: 'Samples', certs: 'Certification', price: 'Rates' };
const step = (i, k, title, sub, body, st) => `<li class="fs ${st}" data-step="${k}"><span class="fn">${st === 'done' ? I.check : i}</span><div class="fb"><div class="ft"><b>${title}</b>${sub ? `<span class="fsub">${sub}</span>` : ''}</div>${body || ''}</div></li>`;
const n = (x) => `<b class="mono">${x}</b>`;

function screenRow(r) {
  return `<div class="sr ${r.pass ? 'pass' : 'fail'} ${r.picked ? 'pk' : ''}"><div class="srh"><b data-raw>${esc(r.name)}</b>${r.city ? `<span class="small muted" data-raw>${esc(r.city)}</span>` : ''}${r.kind === 'service' ? '<span class="c">Service provider</span>' : ''}<span class="sp"></span>${r.picked ? '<span class="c ac">Your agent’s pick</span>' : ''}<span class="c ${r.pass ? 'ok' : 'bad'}">${r.pass ? 'Pass' : 'Out'}</span></div>
    <ul class="chk">${(r.checks || []).map(c => `<li class="${c.info ? 'info' : c.ok ? 'ok' : 'no'}"><i>${c.info ? '·' : c.ok ? '✓' : '✗'}</i><em>${CK[c.k] || ''}</em><span data-raw>${esc(c.text)}</span></li>`).join('')}</ul></div>`;
}

export function funnelBlock(f, d) {
  const ap = f.decide ? (d.approvals || []).find(a => a.id === f.decide.approval_id) : null;
  const sent = ap && ap.status === 'open' ? sentOf(ap.id) : null;
  let at = AT[f.now] ?? 0;
  if (sent) at = Math.max(at, 3);
  const st = (i) => i < at ? 'done' : i === at ? 'now' : 'todo';
  const rp = f.replies || {};
  const out = [];
  // ① Search the network
  out.push(step(1, 'search', 'Search the network', f.search ? `<span>Scanned</span> ${n(f.search.scanned)} <span>suppliers</span> · <span>relevant</span> ${n(f.search.relevant)} <span>suppliers</span>` : 'Not yet', '', st(0)));
  // ② Screening
  const sc = f.screen, rows = sc?.rows || [];
  const top = rows.filter(r => r.picked || r.pass), rest = rows.filter(r => !r.picked && !r.pass);
  const shown = top.length ? top : rows.slice(0, 4), hidden = rows.filter(r => !shown.includes(r));
  out.push(step(2, 'screen', 'Screening', sc ? `<span>Passed</span> ${n(sc.passed)} / ${rows.length} <span>suppliers</span>` : '', sc ? `${sc.preview ? '<p class="fnote">Preview: your agent hasn’t picked yet — these could take it</p>' : ''}${sc.why ? `<p class="why"><span class="eb">Why these</span><span data-raw>${esc(sc.why)}</span></p>` : ''}
    <div class="scr">${shown.map(screenRow).join('')}</div>${hidden.length ? `<details class="more" data-k="scr-${esc(f.key)}"><summary><b class="mono">${hidden.length}</b> <span>${rest.length === hidden.length ? 'didn’t pass' : 'suppliers'}</span> · <span>see why</span></summary><div class="scr">${hidden.map(screenRow).join('')}</div></details>` : ''}` : '', st(1)));
  // ③ You decide
  let dsub = '', dbody = '';
  if (!f.decide) { dsub = 'No card yet'; dbody = `<p class="fnote">Once your agent has picked a few and written the RFQ, a “Start sourcing?” card appears here; nothing is sent until you click.</p>${at <= 2 ? `<button class="b sm ac" data-startsrc>${I.globe}Have it prepare</button>` : ''}`; }
  else if (sent) dsub = `<span class="c ok">Sent</span> <span>${MODE_NAME[sent.mode] || ''}</span> · ${n(sent.n)} <span>suppliers</span> · <span class="spin"></span>`;
  else if (ap && ap.status === 'open') { dsub = '<span class="c warn">Your click</span>'; dbody = apvCard(ap); }
  else if (f.decide.mode) dsub = `<span class="c ok">Sent</span> <span>${MODE_NAME[f.decide.mode] || ''}</span> · ${n((f.asked || []).length)} <span>suppliers</span> · <span class="mono">${hm(f.decide.at)}</span>`;
  else dsub = `<span>You chose: </span><b data-raw>${esc(f.decide.answer || '')}</b>`;
  out.push(step(3, 'decide', 'You decide', dsub, dbody, st(2)));
  // ④ Who we asked (status updates by itself)
  const seen = S.askSeen || (S.askSeen = {});
  let asked = f.asked || [];
  if (sent && !asked.length) asked = sent.ids.map(id => ({ thread_id: '', party: rows.find(r => r.party_id === id)?.name || id, status: 'sending', mode: sent.mode }));
  const parts = [['Awaiting reply', rp.waiting], ['Quoted', rp.quoted], ['Negotiating', rp.negotiating], ['Declined', rp.declined]].filter(x => x[1]).map(([t, v]) => `<span>${t}</span> ${n(v)}`).join(' · ');
  out.push(step(4, 'asked', 'Who we asked', asked.length ? (parts || `${n(asked.length)} <span>suppliers</span>`) : '', asked.length ? `<div class="ask">${asked.map(a => {
    const [sz, scl] = a.status === 'sending' ? ['Sending', 'ac'] : TH_ST[a.status] || [a.status, 'dash'];
    const flash = a.thread_id && seen[a.thread_id] && seen[a.thread_id] !== a.status ? 'flash' : '';
    if (a.thread_id) seen[a.thread_id] = a.status;
    return `<button class="ar ${flash}" ${a.thread_id ? `data-thr="${esc(a.thread_id)}"` : 'disabled'}><b data-raw>${esc(a.party)}</b>${a.mode ? `<span class="c md">${MODE_NAME[a.mode] || ''}</span>` : ''}<span class="sp"></span>${['open', 'sending'].includes(a.status) ? '<span class="dots"><i></i><i></i><i></i></span>' : ''}<span class="c ${scl}">${sz}</span>${a.at ? `<span class="tm mono">${hm(a.updated_at || a.at)}</span>` : ''}${a.thread_id ? I.chev : ''}</button>`; }).join('')}</div>` : '', st(3)));
  // ⑤ Compare
  const offers = (f.offers || []).slice().sort((a, b) => usd(a.unit_price ?? Infinity, a.currency) - usd(b.unit_price ?? Infinity, b.currency));
  const rough = (f.asked || []).some(a => a.mode === 'rough') || f.decide?.mode === 'rough';
  out.push(step(5, 'compare', 'Compare', offers.length ? `${n(offers.length)} <span>quoted</span>` : '', offers.length ? `<div class="cmpw"><table class="cmpt fcmp"><thead><tr><th>Who</th><th>Unit price</th><th>MOQ</th><th>Lead time</th><th>Notes</th></tr></thead><tbody>${offers.map((o, i) => `<tr class="${i === 0 && offers.length > 1 ? 'best' : ''}" data-thr="${esc(o.thread_id)}"><td><b data-raw>${esc(o.party)}</b></td><td class="n">${o.unit_price != null ? M(o.unit_price, o.currency) : '—'}${o.qty ? `<br><span class="small muted">${o.qty} </span>` : ''}</td><td class="n">${o.moq ?? '—'}</td><td class="n">${o.lead_days ? o.lead_days + ' days' : '—'}</td><td class="small" data-raw>${esc(o.note || '')}</td></tr>`).join('')}</tbody></table></div>
    <p class="fnote">${rough ? '<span>Rough checks return the low end of a range; only a formal RFQ counts.</span>' : ''}${offers.length > 1 ? '<span> Green is the lowest unit price.</span>' : ''}<span> Click a row to open that chat.</span></p>` : '', st(4)));
  // ⑥ Negotiate (deal room)
  const live = (f.asked || []).filter(a => a.thread_id && !['declined', 'closed'].includes(a.status));
  out.push(step(6, 'negotiate', 'Negotiate', rp.negotiating ? `${n(rp.negotiating)} <span>negotiating</span>` : rp.agreed ? `${n(rp.agreed)} <span>agreed</span>` : '', live.length ? `<div class="rooms">${live.map(a => `<button class="b sm ${['negotiating', 'agreed'].includes(a.status) ? 'ac' : 'gh'}" data-thr="${esc(a.thread_id)}"><span>Open</span> <span data-raw>${esc(a.party)}</span> <span>chat</span>${I.chev}</button>`).join('')}</div>
    ${(f.orders || []).length ? `<p class="fnote">${f.orders.map(o => `<span class="c ink mono">${esc(o.number)}</span>`).join(' ')} <span>ordered — see Delivery for progress</span></p>` : '<p class="fnote">Your agent talks directly to theirs; once agreed you get a card, and nothing is booked until you click.</p>'}` : '', st(5)));
  return `<ol class="fun" data-fk="${esc(f.key)}" data-now="${esc(f.now || '')}">${out.join('')}</ol>`;
}

// ───── The "Rough price check sent to ..." line in the chat: replaced by a small card with live status that opens sourcing ─────
export const isSourcingMsg = (m) => m.role === 'system' && (m.meta?.sourcing || /^(Rough price check|Formal RFQ) sent to/.test(m.text || ''));
export function sourcingCard(m, d, nw = '') {
  const s = m.meta?.sourcing || {};
 const mode = s.mode || (/^Rough/.test(m.text) ? 'rough' : 'formal');
  const th = d.threads || [];
  const nm = (t) => t.party?.short || t.party?.name || '';
  let rows;
  if (s.thread_ids?.length) rows = s.thread_ids.map(id => th.find(t => t.id === id)).filter(Boolean).map(t => ({ id: t.id, name: nm(t), status: t.status }));
  else {
    const names = String(m.text).replace(/^(Rough price check|Formal RFQ) sent to\s*/, '').replace(/\.\s*$/, '').split(/,\s*/).filter(Boolean);
    rows = names.map(x => { const base = x.replace(/\(.*?\)/g, '').trim(); const t = th.find(t => [t.party?.short, t.party?.name].some(y => y && (y === x || y === base || y.startsWith(base) || base.startsWith(y)))); return { id: t?.id || '', name: t ? nm(t) : x, status: t?.status || 'open' }; });
  }
  const F = funnels(d);
  const key = s.key || F.find(f => (f.asked || []).some(a => rows.some(r => r.id && r.id === a.thread_id)))?.key || '';
  return `<div class="srcd ${nw}" role="button" tabindex="0" data-go-find="${esc(key)}" data-step="asked"><div class="sch"><span class="ic">${I.send}</span><b>${mode === 'rough' ? 'Rough price check sent' : 'Formal RFQ sent'}</b><span class="small muted">${n(rows.length)} <span>suppliers</span> · <span class="mono">${hm(m.created_at)}</span></span><span class="sp"></span><span class="go"><span>See Sourcing</span>${I.chev}</span></div>
    <ul>${rows.map(r => { const [sz, scl] = TH_ST[r.status] || [r.status, 'dash']; return `<li><b data-raw>${esc(r.name)}</b><span class="sp"></span>${r.status === 'open' ? '<span class="dots"><i></i><i></i><i></i></span>' : ''}<span class="c ${scl}">${sz}</span></li>`; }).join('')}</ul></div>`;
}
