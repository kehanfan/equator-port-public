// Room / Deal Room (the core page, per the 11-09 demo video): one room per supplier on the left, the chat in the middle, and on the right "where this deal stands", the living contract.
let sentAt = 0;   // Just spoke: for one minute, new messages scroll into view
// 2026-12-02 user: "the deal room is the core feature; UI/UX design should focus on this page most", "generate a dynamic contract from the chat context", "human in the loop: wait for people to reply before generating the real dynamic contract"
// Rules: each contract item says what the buyer / seller said, whether the owner or the agent said it, which message it quotes, and who it waits for; items on your turn have one-click "Agree / Change to ..." (becoming your own words);
// "Update progress" writes only what both owners settled into a new version; it takes effect only when both owners approve; send and sign the PO → they sign and send the PI → you sign → follow the signed payment plan (order file, orders.js).
import { $, $$, esc, S, I, api, toast, fail, M, hm, LG } from './core.js';

const ST = { open: ['Open', 'dash'], agreed: ['Agreed', 'ok'], owners: ['For owners', 'warn'], conflict: ['Mismatch', 'bad'] };
const stc = (s) => ST[s] || ST.open;
const nm = (c) => c.en || c.key;
let el = null, lastH = '', draft = '';

export function openRoom(tid, { push = true } = {}) {
  if (!S.pid || !tid) return;
  S.room = tid; S.roomTab = S.roomTab || 'chat';
  if (push) history.pushState(null, '', `${location.pathname}?room=${encodeURIComponent(tid)}`);
  lastH = ''; renderRoom(true);
  setTimeout(() => { const box = $('#rmmsgs'); if (box) box.scrollTop = box.scrollHeight; }, 30);
}
export function closeRoom({ push = true } = {}) {
  S.room = null; if (el) { el.hidden = true; el.innerHTML = ''; } lastH = '';
  document.body.classList.remove('in-room');
  if (push) history.pushState(null, '', location.pathname);
}
addEventListener('popstate', () => { const r = new URLSearchParams(location.search).get('room'); if (r && S.pid) openRoom(r, { push: false }); else if (S.room) closeRoom({ push: false }); });

const roomOf = (tid) => (S.d?.deal?.rooms || []).find(r => r.id === tid);
const thOf = (tid) => (S.d?.threads || []).find(t => t.id === tid);
const who = (m, party) => m.sender === 'platform' ? ['pf', 'Platform']
  : m.sender === 'buyer' ? (m.author === 'owner' ? ['me', 'You'] : ['mya', 'Your agent'])
  : (m.author === 'owner' ? ['po', `${party} ${'owner'}${roomOf(S.room)?.sim ? ' (sim)' : ''}`] : ['pa', `${party} ${'’s agent'}`]);

function roomList(d, cur) {
  const rooms = (d.deal?.rooms || []).filter(r => r.key === cur.key).sort((a, b) => (a.phase === 'deal' ? 0 : 1) - (b.phase === 'deal' ? 0 : 1) || (a.rank || 99) - (b.rank || 99));
  return rooms.map(r => { const c = r.count; const you = r.checklist.filter(x => x.waiting === 'buyer').length; const th = thOf(r.id);
    return `<button class="dr-rl ${r.id === cur.id ? 'on' : ''}" data-rm="${r.id}"><span class="dr-rt"><b data-raw>${esc(r.party)}</b>${r.rank ? `<em class="mono">#${r.rank}</em>` : ''}<span class="c ${r.phase === 'deal' ? 'ink' : ''}">${r.phase === 'deal' ? 'Deal Room' : 'Inquiry'}</span>${r.rstate === 'held' ? `<span class="c dash">${'held'}</span>` : r.rstate === 'signed' ? `<span class="c ok">${'signed'}</span>` : ''}</span>
      <span class="dr-rb"><i style="--p:${Math.round(c.agreed / c.total * 100)}%"></i></span>
      <span class="dr-rs small"><span>${`${c.agreed}/${c.total} agreed`}</span>${you ? `<span class="dr-yw">${`you ${you}`}</span>` : ''}${c.conflict ? `<span class="dr-cf2">${`${c.conflict} mismatch`}</span>` : ''}${th?.busy ? `<span class="dr-ty">${'typing…'}</span>` : ''}</span></button>`; }).join('');
}

function chatCol(d, r) {
  const t = thOf(r.id); const msgs = t?.msgs || [];
  const rows = msgs.map(m => { const [k, w] = who(m, r.party); const o = m.payload?.offer; const doc = m.payload?.kind === 'doc' ? r.docs.find(x => x.id === m.payload.id) : null;
    if (k === 'pf') { const tx = String(m.tr || m.text); const parts = /→/.test(tx) ? tx.split(/;\s*/).filter(Boolean) : [tx]; return `<div class="rmx pf" data-seq="${m.seq}"><span>${parts.map(esc).join('<br>')}</span></div>`; }   // Change history, one line per item
    return `<div class="rmx ${k}" data-seq="${m.seq}"><div class="w"><b>${esc(w)}</b><span class="mono">#${m.seq} · ${hm(m.created_at)}</span></div><div class="tx"><span data-raw>${esc(m.tr || m.text)}</span>${m.tr ? `<details class="og"><summary>${'Original'}</summary><div data-raw>${esc(m.text)}</div></details>` : ''}${o?.items ? `<div class="offerchip">${o.items.slice(0, 4).map(i => `<span class="c ac" data-raw>${esc(i.name || i.sku || '')} ${M(i.unit_price, o.currency)}</span>`).join('')}</div>` : ''}${doc ? `<a class="dr-docl" href="/api/docs/${doc.id}/pdf" target="_blank" rel="noopener">${I.doc}${esc(doc.type)} ${esc(doc.number)} v${doc.version} · PDF</a>` : ''}</div></div>`; }).join('');
  const typing = t?.busy ? `<div class="typing"><span class="dots"><i></i><i></i><i></i></span><span data-raw>${esc(r.party)}</span> ${'is typing…'}</div>` : '';
  const input = r.phase === 'deal' && !['signed', 'closed'].includes(r.rstate)
    ? `<div class="rmin"><textarea id="rmta" rows="2" placeholder="${esc(`Speak to ${r.party} as yourself`)}">${esc(draft)}</textarea><button class="b ac" data-rmsay>${I.send}<span>${'Send'}</span></button></div>`
    : r.phase === 'inquiry' && !['held', 'closed'].includes(r.rstate) ? `<div class="rmin note"><span>${'In the inquiry stage the two agents align the checklist. Enter the Deal Room to talk owner-to-owner.'}</span><button class="b ac sm" data-rmenter>${`Enter Deal Room with ${r.party}`}</button></div>`
    : r.rstate === 'held' ? `<div class="rmin note"><span>${'On hold — you can still enter later.'}</span><button class="b gh sm" data-rmreopen>${'Enter Deal Room'}</button></div>`
    : r.rstate === 'signed' && r.order ? `<div class="rmin note"><span>${'Deal signed. Payments, progress and documents are in the order file.'}</span><button class="b ac sm" data-path="/o/${esc(r.order)}">${'Open order file'}</button></div>` : '';
  return `<div class="rmmsgs" id="rmmsgs">${rows || `<div class="empty">${'No messages yet'}</div>`}${typing}</div>${input}`;
}

function contractCol(d, r) {
  const c = r.count, cl = r.checklist;
  const last = r.terms[r.terms.length - 1], eff = [...r.terms].reverse().find(x => x.state === 'effective');
  const ap = last?.approvals || {};
  const verBar = last ? `<div class="dr-ver ${last.state}"><span class="eb">${`Terms v${last.version}`}</span>
      <b>${last.state === 'effective' ? 'Accepted by both — in effect' : last.state === 'proposed' ? 'Waiting for both owners' : last.state === 'rejected' ? 'Not accepted' : 'Superseded'}</b>
      <span class="dr-aps"><span class="${ap.buyer ? 'ok' : ''}">${ap.buyer ? I.check : '○'} ${'You'}</span><span class="${ap.seller ? 'ok' : ''}">${ap.seller ? I.check : '○'} <span data-raw>${esc(r.party)}</span></span></span>
      ${last.state === 'proposed' && !ap.buyer ? `<span class="dr-va"><button class="b ac sm" data-terms="${last.id}" data-dec="accept">${I.check}${'I accept'}</button><button class="b gh sm" data-terms="${last.id}" data-dec="reject">${'Reject'}</button></span>` : ''}
      ${last.state === 'rejected' && last.note ? `<span class="small muted" data-raw>${esc(last.note)}</span>` : ''}
      ${last.state !== 'rejected' ? `<details class="dr-vd"><summary class="small">${`${last.items.length} items in this version`}</summary><ul>${last.items.map(i => `<li><b>${esc(r.checklist.find(c => c.key === i.key)?.en || i.key)}</b> <span data-raw>${esc(i.value)}</span></li>`).join('')}</ul></details>` : ''}</div>` : '';
  const inTerms = (k) => (last || {}).items?.find(i => i.key === k);
  const rows = cl.map(x => { const [sz, sc] = stc(x.state); const ti = inTerms(x.key);
    const col = (side) => { const v = x[side], by = x[side + '_by'], src = x[side + '_src'];
      return `<div class="dr-cv ${side} ${v ? '' : 'dr-nil'}"><span class="dr-cs">${side === 'buyer' ? 'You' : esc(r.party)}${v ? ` · <em class="${by === 'owner' ? 'dr-own' : ''}">${by === 'owner' ? 'owner' : 'agent'}</em>` : ''}${src ? ` <button class="dr-src mono" data-src="${src}">#${src}</button>` : ''}</span><span class="dr-vv" data-raw>${v ? esc(v) : x.state === 'agreed' ? `<span class="muted">${'same as theirs'}</span>` : '—'}</span></div>`; };
    const wait = x.waiting === 'buyer' ? `<span class="dr-wt you">${'Your turn'}</span>` : x.waiting === 'seller' ? `<span class="dr-wt">${'Their turn'}</span>` : x.waiting === 'both' ? `<span class="dr-wt">${'For both owners'}</span>` : '';
    const acts = r.phase === 'deal' && x.state !== 'agreed' && !['signed', 'closed'].includes(r.rstate) ? `<div class="dr-ca">${x.seller ? `<button class="b sm ac" data-cagree="${x.key}">${I.check}${'Accept theirs'}</button>` : ''}<button class="b sm gh" data-ccounter="${x.key}">${'Counter…'}</button></div><div class="dr-cc" data-ccbox="${x.key}" hidden><input data-ccin="${x.key}" placeholder="${esc('What you want')}"><button class="b sm ac" data-ccsend="${x.key}">${'Send'}</button></div>` : '';
    const hist = (x.history || []).length > 1 ? `<details class="dr-hs"><summary>${`changed ${x.changes}×`}</summary>${x.history.map(h => `<div class="small"><span class="mono">${hm(h.at)}</span> ${h.side === 'buyer' ? 'You' : esc(r.party)}${h.by === 'owner' ? ' owner' : ' agent'}: <span data-raw>${esc(h.value)}</span>${h.seq ? ` <button class="dr-src mono" data-src="${h.seq}">#${h.seq}</button>` : ''}</div>`).join('')}</details>` : '';
    return `<div class="dr-cr st-${x.state} ${x.waiting === 'buyer' ? 'dr-yours' : ''}" data-ck="${x.key}"><div class="dr-ch"><b>${esc(nm(x))}</b>${x.owner ? `<span class="dr-ok2" title="${esc('Owners decide this')}">★</span>` : ''}<span class="c ${sc}">${sz}</span>${wait}${ti && last?.state === 'effective' ? `<span class="c ok">${'in terms'}</span>` : ''}</div>
      <div class="dr-cvs">${col('buyer')}${col('seller')}</div>${x.note ? `<div class="dr-cn small" data-raw>${esc(x.note)}</div>` : ''}${acts}${hist}</div>`; }).join('');
  const docs = r.docs.filter(x => x.status !== 'superseded');
  const docBox = eff || docs.length ? `<div class="dr-docs"><span class="eb">${'Signing'}</span>${docs.length ? docs.map(x => { const s = x.signs || {}; return `<div class="dr-doc"><a class="dr-dl" href="/api/docs/${x.id}/pdf" target="_blank" rel="noopener" title="${esc('Open the full document (PDF)')}"><b>${esc(x.type)} ${esc(x.number)}</b><span class="mono small">v${x.version} · ${M(x.body.total, x.body.currency)}</span></a><span class="c ${x.status === 'signed' ? 'ok' : x.status === 'draft' ? 'dash' : 'warn'}">${{ draft: 'draft', sent: 'sent', partially_signed: 'one signed', signed: 'both signed' }[x.status] || x.status}</span>
      <span class="dr-sg">${s.buyer ? I.check : '○'} ${'You'} · ${s.seller ? I.check : '○'} <span data-raw>${esc(r.party)}</span></span>
      ${x.pdf ? `<a class="lk" href="/api/docs/${x.id}/pdf" target="_blank" rel="noopener">PDF ${I.chev}</a>` : ''}
      ${x.auth && ((x.type === 'PO' && x.status === 'draft') || (x.type === 'PI' && ['sent', 'partially_signed'].includes(x.status) && !s.buyer)) ? authBox(x.auth) : ''}
      ${x.type === 'PO' && x.status === 'draft' ? `<button class="b ac sm" data-dsend="${x.id}">${'Send & sign'}</button>` : ''}${x.type === 'PI' && ['sent', 'partially_signed'].includes(x.status) && !s.buyer ? `<button class="b ac sm" data-dsign="${x.id}">${'Sign'}</button>` : ''}</div>`; }).join('') : `<span class="small muted">${'Terms in effect — your agent is drafting the PO.'}</span>`}</div>` : '';
  const prog = r.phase === 'deal' && !['signed', 'closed'].includes(r.rstate) ? `<button class="b gh sm" data-rmprog title="${esc('Ask your agent to draft new terms from what both owners agreed')}">${'Update progress'}</button>` : '';
  const bulk = r.phase === 'deal' && !['signed', 'closed'].includes(r.rstate) ? cl.filter(x => x.waiting === 'buyer' && x.seller && x.state !== 'conflict' && x.state !== 'agreed') : [];
  const bulkBox = bulk.length >= 2 ? `<div class="dr-bulk"><span class="eb">${`${bulk.length} items from their owner await you`}</span>${bulk.map(x => `<label><input type="checkbox" data-bk="${x.key}" checked><b>${esc(nm(x))}</b><span data-raw>${esc(x.seller)}</span></label>`).join('')}<div class="dr-bka"><button class="b ac sm" data-bulk>${I.check}${'Confirm the ticked ones'}</button><span class="small muted">${'Untick what you disagree with'}</span></div></div>` : '';
  const handoff = r.rstate === 'signed' && r.order ? `<div class="dr-done"><span>${I.check}${'Deal signed — payments, progress and documents live in the order file'}</span><button class="b ac sm" data-path="/o/${esc(r.order)}">${'Open order file'} ${I.chev}</button></div>` : '';
  return `${handoff}<div class="ct-h"><div><span class="eb">${'Where this deal stands'}</span><div class="dr-cnt"><span class="ok">${`${c.agreed} agreed`}</span><span class="warn">${`${c.owners} for owners`}</span><span class="bad">${`${c.conflict} mismatch`}</span><span>${`${c.open} open`}</span></div></div>${prog}</div>
    ${verBar}${docBox}${bulkBox}<div class="dr-cl">${rows}</div>
    <p class="small muted ct-f">${'Every item comes from the conversation — tap # to see the message. Only owners’ words count; a version takes effect when both owners accept.'}</p>`;
}

export function renderRoom(force = false) {
  if (!S.room || !S.d) return;
  el = el && document.body.contains(el) ? el : $('#rmv');
  if (!el) return;
  const r = roomOf(S.room);
  if (!r) { if (S.d.deal) { closeRoom(); toast('Room not found', true); } return; }
  const d = S.d;
  document.body.classList.add('in-room');
  const h = `<div class="rmh"><button class="b gh sm" data-rmback>${'← Back to project'}</button><div class="rmt"><span class="eb">${r.phase === 'deal' ? 'Deal Room' : 'Inquiry room'}</span><b data-raw>${esc(r.party)}</b><span class="small muted" data-raw>${esc(r.city || '')}${r.sim ? ' · test seller, owner simulated' : ''}</span></div>
      <div class="rmtabs"><button data-rmtab="chat" class="${S.roomTab === 'chat' ? 'on' : ''}">${'Chat'}</button><button data-rmtab="contract" class="${S.roomTab === 'contract' ? 'on' : ''}">${'Contract'} <span class="pill" title="${esc('Agreed items / total')}">${'agreed'} ${r.count.agreed}/${r.count.total}</span></button></div></div>
    <div class="rmg" data-tab="${S.roomTab}"><aside class="rml">${roomList(d, r)}</aside><section class="rmc">${chatCol(d, r)}</section><section class="rmk">${contractCol(d, r)}</section></div>`;
  if (h === lastH && !force) return;
  const ta = $('#rmta'); if (ta) draft = ta.value;
  const focused = document.activeElement?.id === 'rmta' || document.activeElement?.matches?.('[data-ccin]');
  if (focused && !force && (ta?.value || '').trim()) return;   // Typing: do not redraw (redraw as usual once the box is empty; 12-02: new messages did not appear after speaking)
  if (!force && $('.dr-signbox', el)) return;   // Signing (name box open): do not redraw, so the box is not wiped (12-02 payment flow test)
  const box = $('#rmmsgs'), near = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 140, ktop = $('.rmk', el)?.scrollTop || 0;
  const open = new Set($$('details[open]', el).map(x => x.closest('[data-ck]')?.dataset.ck + (x.className || '')));
  lastH = h; el.innerHTML = h; el.hidden = false;
  $$('details', el).forEach(x => { if (open.has(x.closest('[data-ck]')?.dataset.ck + (x.className || ''))) x.open = true; });
  const nb = $('#rmmsgs'); if (nb && (near || force || Date.now() - sentAt < 60000)) nb.scrollTop = nb.scrollHeight;
  if (focused && document.activeElement?.id !== 'rmta') $('#rmta')?.focus();
  const k = $('.rmk', el); if (k) k.scrollTop = ktop;
  bind(r);
}

const P = (path, body) => api(`/api/projects/${S.pid}/${path}`, { method: 'POST', body });
function busy(b, txt) { b.disabled = true; b.dataset.t = b.innerHTML; b.innerHTML = `<span class="spin sm"></span>${txt ? `<span>${esc(txt)}</span>` : ''}`; }
function unbusy(b) { if (!b) return; b.disabled = false; if (b.dataset.t) b.innerHTML = b.dataset.t; }
function bind(r) {
  $('[data-rmback]', el)?.addEventListener('click', () => closeRoom());
  $$('[data-rm]', el).forEach(b => b.addEventListener('click', () => openRoom(b.dataset.rm)));
  $$('[data-rmtab]', el).forEach(b => b.addEventListener('click', () => { S.roomTab = b.dataset.rmtab; lastH = ''; renderRoom(true); }));
  $$('[data-src]', el).forEach(b => b.addEventListener('click', () => {
    S.roomTab = 'chat'; const g = $('.rmg', el); if (g) g.dataset.tab = 'chat';
    const m = $(`.rmx[data-seq="${b.dataset.src}"]`, el); if (m) { m.scrollIntoView({ block: 'center', behavior: 'smooth' }); m.classList.remove('dr-hit'); void m.offsetWidth; m.classList.add('dr-hit'); }
  }));
  const ta = $('#rmta'), sayB = $('[data-rmsay]', el);
  const say = async () => { const t = ta.value.trim(); if (!t) { ta.focus(); return; } busy(sayB); try { await P(`rooms/${r.id}/say`, { text: t }); draft = ''; ta.value = ''; sentAt = Date.now(); const bx = $('#rmmsgs'); if (bx) bx.scrollTop = bx.scrollHeight; toast('Sent — the contract will update'); } catch (e) { fail(e); } unbusy(sayB); };
  sayB?.addEventListener('click', say);
  ta?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); say(); } });
  ta?.addEventListener('input', () => { draft = ta.value; });
  $('[data-rmenter]', el)?.addEventListener('click', async (e) => { const eb = e.currentTarget; busy(eb, 'Entering…'); try { await P('deal/enter', { key: r.key, thread_ids: [r.id, ...(S.d.deal.rooms.filter(x => x.key === r.key && x.phase === 'deal').map(x => x.id))] }); toast('In the Deal Room now'); } catch (er) { fail(er); unbusy(eb); } });
  $('[data-rmreopen]', el)?.addEventListener('click', async (e) => { const eb = e.currentTarget; busy(eb); try { await P(`rooms/${r.id}/reopen`, {}); } catch (er) { fail(er); unbusy(eb); } });
  $('[data-rmprog]', el)?.addEventListener('click', async (e) => { const pb = e.currentTarget; busy(pb, 'Drafting…'); try { const x = await P(`rooms/${r.id}/progress`, {}); toast(`Terms v${x.version} drafted from the contract`); } catch (er) { if (/same|nothing new/i.test(er.message || '')) toast('Same as the effective version — nothing new.'); else fail(er); unbusy(pb); } });
  $$('[data-terms]', el).forEach(b => b.addEventListener('click', async () => { busy(b); try { await P(`terms/${b.dataset.terms}`, { decision: b.dataset.dec }); toast(b.dataset.dec === 'accept' ? 'Accepted — in effect once they accept too' : 'Rejected'); } catch (e) { fail(e); unbusy(b); } }));
  $('[data-bulk]', el)?.addEventListener('click', async (e) => { const eb = e.currentTarget; const ks = $$('[data-bk]:checked', el).map(i => i.dataset.bk); if (!ks.length) { toast('Nothing ticked', true); return; } busy(eb); try { const x = await P(`rooms/${r.id}/clauses`, { keys: ks }); toast(`Confirmed ${x.n}`); } catch (er) { fail(er); unbusy(eb); } });
  $$('[data-cagree]', el).forEach(b => b.addEventListener('click', async () => { busy(b); try { await P(`rooms/${r.id}/clause`, { key: b.dataset.cagree, action: 'agree' }); toast('Recorded as your words'); } catch (e) { fail(e); unbusy(b); } }));
  $$('[data-ccounter]', el).forEach(b => b.addEventListener('click', () => { const bx = $(`[data-ccbox="${b.dataset.ccounter}"]`, el); bx.hidden = !bx.hidden; if (!bx.hidden) $('input', bx).focus(); }));
  $$('[data-ccsend]', el).forEach(b => b.addEventListener('click', async () => { const k = b.dataset.ccsend, v = $(`[data-ccin="${k}"]`, el).value.trim(); if (!v) return; busy(b); try { await P(`rooms/${r.id}/clause`, { key: k, action: 'counter', value: v }); toast('Sent — waiting for their reply'); } catch (e) { fail(e); unbusy(b); } }));
  $$('[data-ccin]', el).forEach(i => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') $(`[data-ccsend="${i.dataset.ccin}"]`, el)?.click(); }));
  // Signing: type the name in place (the built-in browser does not support prompt(); on 12-02 their "Send and sign" click did nothing)
  $$('[data-dsend]', el).forEach(b => b.addEventListener('click', () => signInline(b, async (n) => { await P(`docs/${b.dataset.dsend}/send`, { name: n }); toast('PO sent and signed'); })));
  $$('[data-dsign]', el).forEach(b => b.addEventListener('click', () => signInline(b, async (n) => { await P(`docs/${b.dataset.dsign}/sign`, { name: n }); toast('Signed. Once both sign, payments follow the signed plan'); })));
}

// Sign in place: one name box + confirm / cancel (no browser dialogs)
let SIGN_NAME = '';
function signInline(b, go) {
  const box = document.createElement('span'); box.className = 'dr-signbox';
  box.innerHTML = `<input class="dr-signin" value="${esc(SIGN_NAME || S.me?.name || '')}" placeholder="${esc('Signer name')}" aria-label="${esc('Signer name')}"><button class="b ac sm">${'Sign'}</button><button class="b gh sm">${'Cancel'}</button>`;
  b.replaceWith(box);
  const inp = box.querySelector('input'), [ok, no] = box.querySelectorAll('button');
  inp.focus(); inp.select();
  const fire = async () => { const n = inp.value.trim(); if (!n) { inp.focus(); inp.classList.add('bad'); return; } SIGN_NAME = n; ok.disabled = true; ok.textContent = 'Signing…'; try { await go(n); box.remove(); renderRoom(true); } catch (e) { fail(e); ok.disabled = false; ok.textContent = 'Sign'; } };
  ok.addEventListener('click', fire);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') fire(); if (e.key === 'Escape') box.replaceWith(b); });
  no.addEventListener('click', () => box.replaceWith(b));
}

// Above the signature box: signing means agreeing in advance to this order's release terms (12-02 user decided: signing the PO/PI is the authorisation; not buried in small print)
function authBox(a) {
  return `<div class="dr-auth"><span class="eb">${'Signing approves these release terms'}</span>
    <ul>${a.lines.map(l => `<li><b>${esc(l.name)} <span class="mono">${esc(l.amount)}</span></b><span>${esc(l.fund)}; ${esc(l.release)}</span></li>`).join('')}</ul>
    <details><summary class="small">${'Other terms'}</summary><ul class="small">${a.clauses.map(c => `<li>${esc(c)}</li>`).join('')}</ul></details></div>`;
}
