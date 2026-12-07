// Order file (/o/:id), my to-do (/todo), documents (/docs)
// 12-02 user decided on page structure one: "my to-do" + one order file per order + documents; after double signing, the Deal Room hands the order to the order file.
// Payments follow the plan signed in the PO / PI (server/pay.js): each payment is written as "who is waiting on what", marking after which step it cannot be undone;
// Every money step (pay, hold, withdraw objection, release now) is clicked by the owner; no browser dialogs (the built-in browser does not support them): everything expands in place and takes two taps.
import { $, $$, esc, S, I, api, toast, fail, go, LG } from './core.js';
import { topbar, bindTop, footer, bindFooter, bindGo } from './shell.js';

const dt = (t) => t ? new Date(t).toLocaleString(LG(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
let DAY = 864e5;   // Demo clock: the server tells us how long one working day is
function left(ms) {
  if (ms == null) return '';
  if (ms <= 0) return 'due now';
  if (DAY < 864e5) { const d = ms / DAY; if (d >= 1) return `${d.toFixed(1)} business days left`; const s = Math.ceil(ms / 1000); return `${s}s left (demo clock)`; }
  const d = Math.floor(ms / 864e5), h = Math.ceil((ms % 864e5) / 36e5);
  return d ? `${d}d ${h}h left` : `${h}h left`;
}
const leftAt = (end) => end ? left(end - Date.now()) : '';
// Each payment's name and "who is waiting on what" (written by the server)
const nameOf = (a, s) => { const b = { deposit: 'Deposit', full: 'Full payment', inspection: 'Inspection payment', shipment: 'Balance', retention: 'Retention', confirm: 'Full payment' }[s.type] || s.name; return a.pay.steps.length === 1 ? b : `${b} ${s.pct}%`; };
function stateOf(a, s) {
  const p = a.pay, ev = p.ev || {}, M = fmt(s.amount, s.currency), who = a.party.short;
  const miss = s.release.filter(k => !(k === 'inspection' ? ev.inspection : k === 'bl' ? ev.bl : ev.arrived)).map(k => ({ inspection: 'inspection report', bl: 'B/L check', arrived: 'arrival' }[k]));
  return { wait: s.fund === 'inspection' ? 'pay after inspection passes' : 'not due yet', due: `waiting for your ${M}`, sent: 'sent — waiting for funds',
    held: s.release.includes('owner') ? (s.ready ? 'confirm receipt' : `in escrow, waiting for ${who}`) : `in escrow, waiting for ${miss.join(', ') || 'conditions'}`,
    window: p.auto ? 'objection period — auto-release unless you stop it' : 'ready — release it yourself',
    paused: s.hold?.result === 'fail' ? 're-check failed: agree a remedy' : s.hold?.result ? 're-check done' : 'stopped by you — re-check under way',
    released: s.type === 'deposit' ? `paid to ${who}` : `released to ${who}`, refunded: 'refunded to you' }[s.status] || s.state;
}

let timer = null, poll = null, cur = null, pending = null;
const stop = () => { clearInterval(timer); clearInterval(poll); timer = poll = null; };

export async function orderPage(app, id, which) {
  stop();
  document.body.className = 'pg-page pg-orders';
  try { S.me = await api('/api/me'); } catch { }
  const shell = (html) => { app.innerHTML = `${topbar(false)}<main class="pgm" id="pgm"><div class="pg-w od-w">${navTabs(which || 'order')}${html}</div></main>${footer()}`; bindTop(); bindFooter(app); bindGo($('#pgm')); };
  if (which === 'todo') return todoPage(shell);
  if (which === 'docs') return docsPage(shell);
  return archivePage(shell, id);
}
const navTabs = (on) => `<nav class="od-nav">${[['todo', '/todo', 'My to-do'], ['docs', '/docs', 'Documents']].map(([k, p, t]) => `<a href="${p}" data-go="${p}" class="${on === k ? 'on' : ''}">${t}</a>`).join('')}${on === 'order' ? `<span class="on">${'Order file'}</span>` : ''}</nav>`;

// ───────── Order file ─────────
async function archivePage(shell, id) {
  let a;
  try { a = await api('/api/orders/' + id); } catch (e) { shell(`<div class="empty">${esc(e.message || 'Order not found')}</div>`); return; }
  cur = a; DAY = a.pay?.day_ms || DAY;
  shell(`<div id="odv">${archiveHTML(a)}</div>`);
  bindArchive();
  timer = setInterval(() => { $$('[data-left]').forEach(el => { el.textContent = leftAt(Number(el.dataset.left)); }); }, 1000);
  poll = setInterval(async () => {
    if (!document.body.contains($('#odv'))) return stop();
    if (pending || document.activeElement?.closest?.('.od-form')) return;   // Writing a hold reason / reading payment instructions: do not redraw
    try { const b = await api('/api/orders/' + id); if (JSON.stringify(b) !== JSON.stringify(cur)) { cur = b; $('#odv').innerHTML = archiveHTML(b); bindArchive(); } } catch { }
  }, 3000);
}
const ST_CHIP = { wait: 'dash', due: 'warn', sent: 'ac', held: 'ac', window: 'warn', paused: 'bad', released: 'ok', refunded: 'dash' };   // paused (hold / failed re-inspection) in red
function headline(a) {
  const p = a.pay; if (!p) return { t: 'Legacy order: see Escrow / Delivery in the project', who: '' };
  const s = p.steps, by = (st) => s.find(x => x.status === st);
  const nm = (x) => nameOf(a, x);
  if (by('due')) { const x = by('due'); return { t: `Waiting for your payment: ${nm(x)}`, who: 'You', end: x.due_at, amt: x }; }
  if (by('paused')) { const x = by('paused'); return { t: `You stopped ${nm(x)}; re-check under way`, who: 'Inspector', end: x.hold?.recheck_due }; }
  if (by('window')) { const x = by('window'); return { t: p.auto ? `${nm(x)} in objection period — released unless you stop it` : `${nm(x)} ready — release it yourself`, who: 'You (or let it run)', end: x.window_ends }; }
  if (by('sent')) return { t: 'Your transfer is on its way', who: 'Bank' };
  if (s.every(x => ['released', 'refunded'].includes(x.status))) return { t: p.ev?.telex || !s.some(x => x.release.includes('bl')) ? 'Settled' : 'Balance released — waiting for telex release', who: p.ev?.telex ? '' : a.party.short, end: p.ev?.telex ? null : p.ev?.telex_due };
  const h = s.find(x => x.status === 'held');
  if (h && !p.ev?.shipped && p.ev?.inspection) return { t: 'Balance in escrow — factory is shipping', who: a.party.short };
  if (p.ev?.shipped && !p.ev?.bl) return { t: 'Shipped — verifying the B/L', who: 'Platform' };
  return { t: 'The factory is producing', who: a.party.short };
}
function archiveHTML(a) {
  const o = a.order, p = a.pay, hl = headline(a), lg = LG();
  const head = `<header class="od-h card">
    <div class="od-ht"><span class="eb">${'Order file'} · <span data-raw>${esc(o.number)}</span></span>
      <h1><span data-raw>${esc(o.title)}</span> · <span data-raw>${esc(a.party.name)}</span>${a.party.sim ? `<span class="c dash">${'test seller'}</span>` : ''}</h1>
      <div class="od-now"><b>${esc(hl.t)}</b>${hl.end ? ` <span class="c warn" data-left="${hl.end}">${leftAt(hl.end)}</span>` : ''}${hl.who ? `<span class="od-who">Next: ${esc(hl.who)}</span>` : ''}</div></div>
    <dl class="od-meta">
      <div><dt>${'Total'}</dt><dd class="mono" data-raw>${esc(fmt(o.amount, o.currency))}</dd></div>
      <div class="wide"><dt>PO / PI</dt><dd class="mono" data-raw>${esc(o.terms.po || '')}${o.terms.pi ? ' / ' + esc(o.terms.pi) : ''}</dd></div>
      <div><dt>${'Terms'}</dt><dd>${`v${o.terms.terms_version || '—'}`}</dd></div>
      ${p ? `<div class="wide"><dt>${'Seller account'}</dt><dd>${'Corporate · ending'} <span class="mono" data-raw>${esc(p.payee.acct)}</span> · ${'locked at signing'}</dd></div>
      <div><dt>${'Auto-release'}</dt><dd>${p.auto ? `<span class="c ok">${'on'}</span>` : `<span class="c warn">${'off: account changed, you release each one'}</span>`}</dd></div>` : ''}
    </dl>
    <div class="od-acts"><button class="b sm gh" data-path="/p/${esc(a.project.id)}?room=${esc(a.room)}">${'Deal Room chat'} ${I.chev}</button><button class="b sm gh" data-path="/p/${esc(a.project.id)}">${'Back to project'}</button></div>
    ${p?.clock ? `<p class="small muted od-clock">${`Demo clock: 1 business day = ${Math.round(DAY / 1000)}s`}${'; in production these are real business days. Real payments are not connected yet — the escrow is a simulated ledger.'}</p>` : ''}
  </header>`;
  if (!p) return head + `<div class="empty">${'This order predates the new payment flow; see Escrow / Delivery in the project.'}</div>`;
  const steps = `<section class="od-sec"><div class="od-sh"><h2>${'Payments'}</h2><span class="small muted">${'Follows the plan both sides signed; each line says who is up'}</span></div>
    <ol class="od-steps">${p.steps.map(s => stepHTML(a, s)).join('')}</ol></section>`;
  const open_ = !['done', 'cancelled'].includes(o.status);
  const chs = p.changes || [];
  const CST = { proposed: ['warn', 'awaiting reply'], effective: ['ok', 'agreed · carried out'], rejected: ['dash', 'declined'] };
  const chg = `<section class="od-sec"><div class="od-sh"><h2>${'Changes & remedies'}</h2><span class="small muted">${'After signing: one side proposes, both owners agree, then it applies as an addendum to the PO / PI'}</span>${open_ && !chs.some(c => c.status === 'proposed' && c.kind === 'change') ? `<button class="lk" data-chg>${'Propose a change'} ${I.chev}</button>` : ''}</div>
    <div data-chgslot></div>
    ${chs.length ? `<ul class="dc-l">${chs.slice().reverse().map(c => { const mine = c.by === 'buyer', waitMe = c.status === 'proposed' && !mine; const [cc, cl] = waitMe ? ['warn', 'your reply'] : CST[c.status] || ['', c.status];
      return `<li class="dc-r"><span class="c">${c.kind === 'remedy' ? 'Remedy' : 'Change' + ' ' + esc(c.id)}</span><span class="dc-t"><b data-raw>${esc(c.effect)}</b><span class="small muted">${mine ? 'proposed by you' : `proposed by ${esc(a.party.short)}`} · ${dt(c.at)}${c.note ? ` · <span data-raw>${esc(c.note)}</span>` : ''}${c.reason ? ` · reason: <span data-raw>${esc(c.reason)}</span>` : ''}</span></span><span class="c ${cc}">${cl}</span>${waitMe ? `<button class="b ac sm" data-cok="${esc(c.id)}">${'Agree'}</button><button class="b gh sm" data-cno="${esc(c.id)}">${'Decline'}</button>` : ''}</li>`; }).join('')}</ul>` : `<p class="small muted">${'No changes yet. To change quantity, price or lead time, use “Propose a change”; remedies after a failed re-check are recorded here too.'}</p>`}</section>`;
  const prog = `<section class="od-sec"><div class="od-sh"><h2>${'Progress'}</h2></div>${trackHTML(a)}</section>`;
  const docs = `<section class="od-sec"><div class="od-sh"><h2>${'Documents'}</h2><button class="lk" data-go="/docs">${'All documents'} ${I.chev}</button></div>${docsHTML(a)}</section>`;
  const auth = `<section class="od-sec od-auth"><div class="od-sh"><h2>${'Release terms you signed'}</h2></div>
    <p class="small">${`You signed PO ${esc(p.auth.po)}${p.auth.buyer ? ` (${esc(p.auth.buyer.name)} · ${dt(p.auth.buyer.at)})` : ''}, which pre-authorises the terms below. They can’t be withdrawn unilaterally; you can stop any payment during its objection period.`}</p>
    <table class="od-plan"><tbody>${p.lines.map(l => `<tr><th data-raw>${esc(l.name)} <span class="mono">${esc(l.amount)}</span></th><td>${esc(l.fund)}<br><span class="muted">${esc(l.release)}</span></td></tr>`).join('')}</tbody></table>
    <ul class="od-cl">${p.clauses.map(c => `<li>${esc(c)}</li>`).join('')}</ul></section>`;
  const hist = `<section class="od-sec"><div class="od-sh"><h2>${'History'}</h2><span class="small muted">${'Who did what, when'}</span></div>
    <ul class="od-log">${(p.log || []).slice().reverse().map(x => `<li class="w-${esc(x.who)}"><span class="mono small">${dt(x.at)}</span><b>${esc({ owner: 'You', platform: 'Platform', seller: a.party.short, agency: 'Inspector' }[x.who] || x.who)}</b><span data-raw>${esc(x.text)}</span></li>`).join('')}</ul></section>`;
  return `${head}<div class="od-g"><div class="od-main">${steps}${chg}${prog}${docs}${hist}</div><aside class="od-side">${auth}</aside></div>`;
}
const fmt = (a, c) => { const sym = { USD: '$', CNY: '¥', EUR: '€', GBP: '£', GEL: '₾' }[c || 'USD'] ?? (c + ' '); return sym + Number(a || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); };
const COND_SHORT = { arrival: () => 'received', inspection: () => 'inspection passed (direct)', bl: () => 'B/L verified', arrived: () => 'arrived', owner: () => 'you confirm receipt' };
function stepHTML(a, s) {
  const p = a.pay, M = fmt(s.amount, s.currency);
  const fund = s.fund === 'signing' ? 'pay after signing' : 'into escrow after inspection';
  const conds = s.type === 'deposit' ? '' : `<div class="od-conds">${s.conds.map(c => `<span class="${c.ok ? 'ok' : ''}">${c.ok ? I.check : '<i>○</i>'}${esc(COND_SHORT[c.k]?.() || c.name)}</span>`).join('')}${s.release.includes('owner') ? '' : `<span class="${['window', 'released'].includes(s.status) && s.by !== 'owner' ? 'ok' : ''}">${s.status === 'released' && s.by === 'auto' ? I.check : '<i>○</i>'}${`${p.window_days || 5} business days, no objection`}</span>`}</div>`;
  let act = '';
  if (s.status === 'due') act = `<button class="b ac sm" data-pay="${s.i}">${'Pay'}</button>`;
  if (s.status === 'window') act = `<button class="b sm" data-hold="${s.i}">${'Stop release'}</button><button class="b sm gh" data-relnow="${s.i}">${'Release now'}</button>`;
  if (s.status === 'held' && !s.release.includes('owner')) act = `<button class="b sm gh" data-hold="${s.i}">${'Stop release'}</button>`;
  if (s.status === 'held' && s.release.includes('owner')) act = `<button class="b ${s.ready ? 'ac' : 'gh'} sm" data-relnow="${s.i}">${'Received — release'}</button>`;
  if (s.status === 'paused' && !s.hold?.result) act = `<button class="b sm gh" data-unhold="${s.i}">${'Withdraw objection'}</button>`;
  const pendR = (p.changes || []).find(c => c.status === 'proposed' && c.kind === 'remedy' && c.step === s.i);
  if (s.status === 'paused' && s.hold?.result === 'fail') act = pendR ? `<span class="small muted">${'Your remedy is waiting for the seller'}</span>` : `<button class="b ac sm" data-remedy="${s.i}">${'Propose a remedy'}</button><button class="b sm gh" data-relnow="${s.i}">${'Accept as is and release'}</button>`;
  const end = s.status === 'due' ? s.due_at : s.status === 'window' ? s.window_ends : s.status === 'paused' && !s.hold?.result ? s.hold?.recheck_due : null;   // Once the re-inspection has a result, stop the countdown
  const note = s.status === 'paused' && s.hold?.result === 'fail' ? `<p class="small od-hn">${'The re-check failed — your objection stands (the seller pays the fee). This payment stays frozen: propose a remedy — discount, rework / replacement, or refund — and it is carried out once the seller agrees.'}</p>` : s.status === 'paused' && s.hold ? `<p class="small od-hn">Your objection: <b>${esc(p.reasons?.[s.hold.reason] || s.hold.reason)}</b>${s.hold.note ? ` · <span data-raw>${esc(s.hold.note)}</span>` : ''}. ${'The agreed inspector is re-checking; both sides accept the result. Fee: seller if it fails, you if it passes.'}</p>` : '';
  const done = s.status === 'released' ? `<p class="small muted">${s.type === 'deposit' ? `${dt(s.released_at)} received and paid to the factory` : s.by === 'auto' ? `${dt(s.released_at)} released automatically under the terms you signed` : s.by === 'remedy' && s.adjusted ? `${dt(s.released_at)} ${s.adjusted.pct}% discount agreed: ${fmt(s.adjusted.release, s.currency)} to the factory, ${fmt(s.adjusted.refund, s.currency)} back to you` : s.by === 'recheck' ? `${dt(s.released_at)} released after a passing re-check` : `${dt(s.released_at)} released by you`}${' · cannot be undone'}</p>` : '';
  const refunded = s.status === 'refunded' ? `<p class="small muted">${`${dt(s.refunded_at)} refund agreed: ${M} back to you; goods go back to the seller`}</p>` : '';
  return `<li class="od-st st-${s.status}" id="st-${s.i}"><div class="od-sn mono">${s.i + 1}</div><div class="od-sb">
    <div class="od-s1"><b data-raw>${esc(nameOf(a, s))}</b><span class="mono od-amt" data-raw>${esc(M)}</span><span class="c ${ST_CHIP[s.status] || ''}" data-raw>${esc(stateOf(a, s))}</span>${end && !['released', 'refunded'].includes(s.status) ? `<span class="small muted" data-left="${end}">${leftAt(end)}</span>` : ''}</div>
    ${refunded}<div class="small muted">${s.type === 'deposit' ? 'Paid after signing; forwarded to the factory the day it arrives (no escrow)' : `${fund} · released when: `}</div>${conds}${note}${done}
    ${act ? `<div class="od-sa">${act}</div>` : ''}<div class="od-slot" data-slot="${s.i}"></div></div></li>`;
}
function trackHTML(a) {
  const p = a.pay, ev = p.ev || {}, dep = p.steps.find(s => s.type === 'deposit'), sample = a.order.kind === 'sample';
  const items = sample ? [
    ['Payment received', p.steps.every(s => s.fund !== 'signing' || s.in_at)],
    ['Sampling', p.prod >= 1], ['Sample photos', p.prod >= 2], ['Shipped', !!ev.shipped],
  ] : [
    [dep ? 'Deposit received and paid' : 'Payment received', p.steps.every(s => s.fund !== 'signing' || s.in_at)],
    ['Scheduled', p.prod >= 1], ['Pre-production sample', p.prod >= 2], ['Mass production', p.prod >= 3], ['Production done', p.prod >= 4],
    ['Inspection (direct report)', ev.inspection?.result === 'pass'],
    ['Balance in escrow', p.steps.filter(s => s.fund === 'inspection').every(s => s.in_at)],
    ['Shipped', !!ev.shipped], ['B/L verified', !!ev.bl],
    ['Released', p.steps.filter(s => s.release.includes('bl')).every(s => s.status === 'released')],
    ['Telex release', !!ev.telex],
    ...(p.steps.some(s => s.release.includes('arrived')) ? [['Arrived', !!ev.arrived]] : []),
  ];
  const at = items.findIndex(x => !x[1]);
  return `<ol class="od-trk">${items.map(([t, d], i) => `<li class="${d ? 'on' : ''} ${i === at ? 'now' : ''}"><i></i><span>${esc(t)}</span></li>`).join('')}</ol>
    ${ev.bl?.checks ? `<details class="od-bl"><summary class="small">${'What the B/L check covered'}</summary><ul>${ev.bl.checks.map(c => `<li data-raw>${esc(c)}</li>`).join('')}</ul></details>` : ''}`;
}
const GROUP_ORDER = ['Contract', 'Quality', 'Logistics', 'Funds', 'Other'];
const GROUP_L = { Contract: () => 'Contract', Quality: () => 'Quality', Logistics: () => 'Shipping', Funds: () => 'Money', Other: () => 'Other' };
function docRowHTML(r, { showOrder = false } = {}) {
  const st = r.src === 'doc' ? (r.superseded ? ['dash', 'superseded'] : r.effective ? ['ok', 'signed by both'] : r.waiting_me ? ['warn', 'needs your signature'] : ['ac', 'awaiting other side']) : r.src === 'pay' ? ['ok', 'receipt'] : r.direct ? ['ok', 'sent directly'] : ['', 'from seller'];
  const open = r.url ? `<a class="lk" href="${esc(r.url)}" target="_blank" rel="noopener">${r.src === 'doc' ? 'PDF' : 'Open'} ${I.chev}</a>` : '';
  const go_ = r.waiting_me ? `<button class="b ac sm" data-path="/p/${esc(r.project)}?room=${esc(r.room)}">${'Sign'}</button>` : '';
  return `<li class="dc-r ${r.superseded ? 'old' : ''}"><span class="c">${esc(r.type)}</span><span class="dc-t"><b data-raw>${esc(r.title)}</b>${r.version > 1 ? `<span class="mono small"> v${r.version}</span>` : ''}${r.demo ? `<span class="c dash">${'demo'}</span>` : ''}
    <span class="small muted">${r.amount ? `<span class="mono" data-raw>${esc(r.amount)}</span> · ` : ''}${dt(r.at)}${showOrder && r.order_number ? ` · <button class="lk" data-path="/o/${esc(r.order)}"><span data-raw>${esc(r.order_number)}</span></button>` : ''}${showOrder && r.project_title ? ` · <span data-raw>${esc(r.project_title)}</span>` : ''}</span></span>
    <span class="c ${st[0]}">${st[1]}</span>${go_}${open}</li>`;
}
function docsHTML(a) {
  const rows = [...a.docs, ...a.files, ...a.money];
  const by = {}; for (const r of rows) (by[r.group] ||= []).push(r);
  const terms = a.terms.length ? `<details class="od-tv"><summary class="small">${`${a.terms.length} terms version(s)`}</summary><ul>${a.terms.map(t => `<li><b>${`v${t.version}`}</b> <span class="c ${t.state === 'effective' ? 'ok' : 'dash'}">${t.state === 'effective' ? 'in effect' : t.state === 'superseded' ? 'superseded' : esc(t.state)}</span> <span class="small muted">${t.items.map(i => esc(i.value)).join(' · ')}</span></li>`).join('')}</ul></details>` : '';
  return GROUP_ORDER.filter(g => by[g]?.length).map(g => `<div class="dc-g"><span class="eb">${GROUP_L[g]()}</span><ul class="dc-l">${by[g].sort((x, y) => (x.superseded ? 1 : 0) - (y.superseded ? 1 : 0) || (y.at || 0) - (x.at || 0)).map(r => docRowHTML(r)).join('')}</ul>${g === 'Contract' ? terms : ''}</div>`).join('') || `<div class="empty">${'No documents yet'}</div>`;
}
const P_ = (id, act, body) => api(`/api/orders/${id}/${act}`, { method: 'POST', body });
function bindArchive() {
  const a = cur, root = $('#odv'); if (!root) return;
  bindGo(root);
  const slot = (i) => $(`[data-slot="${i}"]`, root);
  const done = (b) => { pending = null; cur = b; root.innerHTML = archiveHTML(b); bindArchive(); };
  // Pay: expand the payment instructions in place (money goes to the licensed escrow provider's virtual account; reference code required)
  $$('[data-pay]', root).forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.pay), s = a.pay.steps[i]; pending = 'pay';
    const usd = (s.currency || 'USD') !== 'CNY';   // USD, EUR, GEL and GBP go by bank wire; CNY by corporate transfer
    slot(i).innerHTML = `<div class="od-form card"><span class="eb">${'Payment instructions'}</span>
      <dl class="od-pi"><div><dt>${'Payee'}</dt><dd>${'Licensed escrow institution (demo: simulated ledger)'}</dd></div>
      <div><dt>${'Account'}</dt><dd class="mono">EQ-VA-${esc(a.order.number.replace(/\D/g, '').slice(-6))} (demo)</dd></div>
      <div><dt>${'Reference (required)'}</dt><dd class="mono" data-raw>${esc(a.order.number)}-${i + 1}</dd></div>
      <div><dt>${'Amount'}</dt><dd class="mono" data-raw>${esc(fmt(s.amount, s.currency))}</dd></div>
      <div><dt>${'Method'}</dt><dd>${usd ? `Bank wire in ${esc(s.currency || 'USD')} (settled through Georgian banks); choose OUR charges so the factory receives the full amount. USDT is enabled market by market; until then, use a bank wire.` : 'CNY corporate transfer'}</dd></div>
      <div><dt>${'After it arrives'}</dt><dd>${s.type === 'deposit' ? `paid the same day to ${esc(a.party.short)}’s corporate account (…${esc(a.pay.payee.acct)}), not held` : 'held in escrow until the conditions are met and the objection period passes'}</dd></div></dl>
      <p class="small muted">${'Demo: real payments aren’t connected. Clicking below simulates your transfer.'}</p>
      <div class="row"><button class="b ac sm" data-sent>${'I’ve sent it (demo)'}</button><button class="b gh sm" data-x>${'Not now'}</button></div></div>`;
    $('[data-x]', slot(i)).addEventListener('click', () => { pending = null; slot(i).innerHTML = ''; });
    $('[data-sent]', slot(i)).addEventListener('click', async (e) => { const btn = e.currentTarget; btn.disabled = true; try { done(await P_(a.order.id, 'pay', { step: i })); toast('Noted — waiting for funds'); } catch (er) { fail(er); btn.disabled = false; } });
  }));
  // Hold: must say which item is wrong
  $$('[data-hold]', root).forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.hold); pending = 'hold';
    slot(i).innerHTML = `<div class="od-form card"><span class="eb">${'Stop release: what’s wrong?'}</span>
      <div class="od-rs">${Object.entries(a.pay.reasons).map(([k, v], j) => `<label><input type="radio" name="rs${i}" value="${k}" ${j === 0 ? 'checked' : ''}>${esc({ quality: 'Quality', quantity: 'Quantity', docs: 'Documents don’t match', other: 'Other' }[k])}</label>`).join('')}</div>
      <textarea class="od-note" rows="2" placeholder="${'Say what exactly (e.g. colour differs from the approved sample)'}"></textarea>
      <p class="small muted">${'The timer stops; the agreed inspector re-checks within 3 business days and both sides accept the result. Fee: seller if it fails, you if it passes.'}</p>
      <div class="row"><button class="b sm" data-hok>${'Stop it'}</button><button class="b gh sm" data-x>${'Cancel'}</button></div></div>`;
    $('.od-note', slot(i)).focus();
    $('[data-x]', slot(i)).addEventListener('click', () => { pending = null; slot(i).innerHTML = ''; });
    $('[data-hok]', slot(i)).addEventListener('click', async (e) => { const btn = e.currentTarget; btn.disabled = true; const reason = $(`input[name="rs${i}"]:checked`, slot(i))?.value; try { done(await P_(a.order.id, 'hold', { step: i, reason, note: $('.od-note', slot(i)).value })); toast('Stopped — re-check being arranged'); } catch (er) { fail(er); btn.disabled = false; } });
  }));
  // Release now / received, release: two taps (cannot be undone once released)
  $$('[data-relnow]', root).forEach(b => b.addEventListener('click', async () => {
    const i = Number(b.dataset.relnow);
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.classList.add('arm'); b.textContent = 'Tap again to release (can’t be undone)'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.classList.remove('arm'); b.textContent = a.pay.steps[i].release.includes('owner') ? 'Received — release' : 'Release now'; } }, 4000); return; }
    b.disabled = true; try { done(await P_(a.order.id, 'release-now', { step: i })); toast('Released'); } catch (er) { fail(er); b.disabled = false; }
  }));
  $$('[data-remedy]', root).forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.remedy); pending = 'remedy';
    slot(i).innerHTML = `<div class="od-form card"><span class="eb">${'Remedy'}</span>
      <div class="od-rs"><label><input type="radio" name="rm${i}" value="discount" checked>${'Discount'} <input class="od-pct" type="number" min="1" max="99" value="10" aria-label="%"> %</label><label><input type="radio" name="rm${i}" value="rework">${'Rework / replace'}</label><label><input type="radio" name="rm${i}" value="refund">${'Refund & return'}</label></div>
      <textarea class="od-note" rows="2" placeholder="${'Add a note (optional)'}"></textarea>
      <p class="small muted">${'Discount: release less, the difference comes back to you. Rework: stays frozen until a re-inspection passes, then a new objection period. Refund: this payment comes back, goods return at the seller’s cost. Carried out once the seller agrees.'}</p>
      <div class="row"><button class="b ac sm" data-rok>${'Send to seller'}</button><button class="b gh sm" data-x>${'Cancel'}</button></div></div>`;
    $('[data-x]', slot(i)).addEventListener('click', () => { pending = null; slot(i).innerHTML = ''; });
    $('[data-rok]', slot(i)).addEventListener('click', async (e) => { const btn = e.currentTarget; btn.disabled = true; const remedy = $(`input[name="rm${i}"]:checked`, slot(i))?.value; try { done(await P_(a.order.id, 'remedy', { step: i, remedy, pct: Number($('.od-pct', slot(i)).value), note: $('.od-note', slot(i)).value })); toast('Sent — waiting for the seller'); } catch (er) { fail(er); btn.disabled = false; } });
  }));
  $('[data-chg]', root)?.addEventListener('click', () => {
    const sl = $('[data-chgslot]', root); pending = 'change';
    sl.innerHTML = `<div class="od-form card"><span class="eb">${'Propose a change'}</span>
      <dl class="od-pi"><div><dt>${'Quantity'}</dt><dd><input class="od-in" data-ck="quantity" inputmode="decimal" placeholder="${'leave blank to keep'}"></dd></div>
      <div><dt>${'Unit price'}</dt><dd><input class="od-in" data-ck="unit_price" inputmode="decimal" placeholder="${'leave blank to keep'}"></dd></div>
      <div><dt>${'Lead time'}</dt><dd><input class="od-in" data-ck="lead_time" placeholder="${'e.g. 10 days later'}"></dd></div></dl>
      <textarea class="od-note" rows="2" placeholder="${'Anything else, and why'}"></textarea>
      <p class="small muted">${'If quantity or price changes, unpaid payments are recalculated; money already paid or in escrow stays as is. Takes effect once the other side agrees.'}</p>
      <div class="row"><button class="b ac sm" data-cgo>${'Send'}</button><button class="b gh sm" data-x>${'Cancel'}</button></div></div>`;
    $('[data-x]', sl).addEventListener('click', () => { pending = null; sl.innerHTML = ''; });
    $('[data-cgo]', sl).addEventListener('click', async (e) => { const btn = e.currentTarget; btn.disabled = true; const items = $$('[data-ck]', sl).map(x => ({ key: x.dataset.ck, to: x.value.trim() })).filter(x => x.to); try { done(await P_(a.order.id, 'change', { items, note: $('.od-note', sl).value })); toast('Change sent'); } catch (er) { fail(er); btn.disabled = false; } });
  });
  $$('[data-cok]', root).forEach(b => b.addEventListener('click', async () => {
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.classList.add('arm'); b.textContent = 'Tap again to agree (applies now)'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.classList.remove('arm'); b.textContent = 'Agree'; } }, 4000); return; }
    b.disabled = true; try { done(await api(`/api/orders/${a.order.id}/changes/${b.dataset.cok}/accept`, { method: 'POST', body: {} })); toast('Agreed and applied'); } catch (er) { fail(er); b.disabled = false; }
  }));
  $$('[data-cno]', root).forEach(b => b.addEventListener('click', async () => { b.disabled = true; try { done(await api(`/api/orders/${a.order.id}/changes/${b.dataset.cno}/reject`, { method: 'POST', body: {} })); toast('Declined'); } catch (er) { fail(er); b.disabled = false; } }));
  $$('[data-unhold]', root).forEach(b => b.addEventListener('click', async () => { b.disabled = true; try { done(await P_(a.order.id, 'unhold', { step: Number(b.dataset.unhold) })); toast('Withdrawn — the period resumes'); } catch (er) { fail(er); b.disabled = false; } }));
}

// ───────── My to-do ─────────
const KIND = { remedy: ['bad', () => 'Re-check failed'], change: ['warn', () => 'Change to review'], pay: ['warn', () => 'Pay'], sign: ['warn', () => 'Sign'], confirm: ['warn', () => 'Confirm receipt'], window: ['ac', () => 'Objection period'], decide: ['ac', () => 'Decide'], answer: ['', () => 'Question'], paused: ['bad', () => 'Re-check'] };
// To-do titles: built from structured fields; decision cards and questions written by the agent are shown as written
const STEP_N = { deposit: () => 'Deposit', full: () => 'Full payment', inspection: () => 'Inspection payment', shipment: () => 'Balance', retention: () => 'Retention', confirm: () => 'Full payment' };
function todoTitle(x) {
  if (['pay', 'window', 'confirm', 'paused', 'remedy'].includes(x.kind) && !x.step_type) return x.title;   // Server not restarted yet (no structured fields): use the server's title
  const st = x.step_type ? (STEP_N[x.step_type]?.() || '') + (x.steps_n > 1 ? ` ${x.step_pct}%` : '') : '';
  if (x.kind === 'pay') return `${x.order_number} · ${st}: waiting for your payment`;
  if (x.kind === 'window') return x.auto ? `${x.order_number} · ${st}: objection period — auto-release unless you stop it` : `${x.order_number} · ${st}: ready — release it yourself`;
  if (x.kind === 'confirm') return `${x.order_number} · ${st}: release once received`;
  if (x.kind === 'remedy') return `${x.order_number} · ${st}: re-check failed — propose a remedy`;
  if (x.kind === 'paused') return `${x.order_number} · ${st}: stopped by you, re-check under way`;
  if (x.kind === 'sign' && x.doc_type) return x.doc_type === 'PO' ? `PO ${x.doc_number} v${x.doc_version}: send and sign` : `PI ${x.doc_number} v${x.doc_version}: signed by ${x.party}, waiting for you`;
  if (x.kind === 'decide' && x.tpl && x.order_number) return x.tpl === 'pp' ? `${x.order_number} pre-production sample: approve?` : `${x.order_number} delivered: confirm?`;
  return x.title;
}
async function todoPage(shell) {
  const draw = (items) => `<div class="od-ph"><h1>${'My to-do'}</h1><span class="small muted">${'Everything waiting on you across projects, soonest first'}</span></div>
    ${items.length ? `<ul class="td-l">${items.map(x => `<li class="td-r card"><span class="c ${KIND[x.kind]?.[0] || ''}">${KIND[x.kind]?.[1]() || esc(x.kind)}</span><span class="td-t"><b data-raw>${esc(todoTitle(x))}</b><span class="small muted"><span data-raw>${esc(x.project_title || '')}</span>${x.amount ? ` · <span class="mono" data-raw>${esc(x.amount)}</span>` : ''}${x.due ? ` · <span data-left="${x.due}">${leftAt(x.due)}</span>` : ''}${x.overdue ? ` · <span class="c bad">${'overdue'}</span>` : ''}</span></span><button class="b sm ${['pay', 'sign', 'confirm'].includes(x.kind) ? 'ac' : 'gh'}" data-path="${esc(x.go)}">${{ pay: 'Pay', sign: 'Sign', confirm: 'Confirm', window: 'View', decide: 'Decide', answer: 'Answer', paused: 'View' }[x.kind] || 'View'} ${I.chev}</button></li>`).join('')}</ul>` : `<div class="empty">${'Nothing is waiting on you.'}</div>`}`;
  let items = []; try { const r = await api('/api/todo'); items = r.items; DAY = r.day_ms || DAY; } catch (e) { fail(e); }
  shell(`<div id="tdv">${draw(items)}</div>`);
  timer = setInterval(() => { $$('[data-left]').forEach(el => { el.textContent = leftAt(Number(el.dataset.left)); }); }, 1000);
  poll = setInterval(async () => { const el = $('#tdv'); if (!el) return stop(); try { const n = (await api('/api/todo')).items; if (JSON.stringify(n) !== JSON.stringify(items)) { items = n; el.innerHTML = draw(n); } } catch { } }, 5000);
}

// ───────── Documents ─────────
const TABS = [['me', () => 'Needs me', (r) => r.waiting_me], ['out', () => 'Sent by me', (r) => r.dir === 'out'], ['in', () => 'Received', (r) => r.dir === 'in'], ['eff', () => 'In effect', (r) => r.effective && !r.superseded], ['all', () => 'All', () => true]];
async function docsPage(shell) {
  let rows = []; try { rows = (await api('/api/docs')).rows; } catch (e) { fail(e); }
  let tab = rows.some(r => r.waiting_me) ? 'me' : 'all', grp = '', q = '';
  const list = () => {
    const f = TABS.find(t => t[0] === tab)[2], ql = q.trim().toLowerCase();
    const rs = rows.filter(r => f(r) && (!grp || r.group === grp) && (!ql || JSON.stringify([r.title, r.type, r.order_number, r.project_title]).toLowerCase().includes(ql)));
    return rs.length ? `<ul class="dc-l big">${rs.map(r => docRowHTML(r, { showOrder: true })).join('')}</ul>` : `<div class="empty">${'No documents here.'}</div>`;
  };
  shell(`<div class="od-ph"><h1>${'Documents'}</h1><span class="small muted">${'Contracts, quality, shipping and money documents for every order; each links back to its order file'}</span></div>
    <div class="dc-tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l()} <span class="mono">${rows.filter(TABS.find(t => t[0] === k)[2]).length}</span></button>`).join('')}</div>
    <div class="dc-f"><span class="dc-gs">${['', ...GROUP_ORDER].map(g => `<button data-grp="${g}" class="c ${g === grp ? 'ink' : ''}">${g ? GROUP_L[g]() : 'All kinds'}</button>`).join('')}</span><input class="dc-q" type="search" placeholder="${'Search number, order, project'}"></div>
    <div id="dcl">${list()}</div>`);
  const root = $('#pgm'), redraw = () => { $('#dcl', root).innerHTML = list(); };
  $$('[data-tab]', root).forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; $$('[data-tab]', root).forEach(x => x.classList.toggle('on', x === b)); redraw(); }));
  $$('[data-grp]', root).forEach(b => b.addEventListener('click', () => { grp = b.dataset.grp; $$('[data-grp]', root).forEach(x => x.classList.toggle('ink', x === b)); redraw(); }));
  $('.dc-q', root).addEventListener('input', (e) => { q = e.target.value; redraw(); });
}
