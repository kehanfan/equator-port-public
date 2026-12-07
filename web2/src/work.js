// Workspace: on the left, you and your agent (chat, questions, drafts, decision cards, what it is doing, input box); on the right, the board (the thing + the road + four pages).
import { $, $$, esc, S, I, api, toast, fail, sleep, go, A, M, loc, hm, LG } from './core.js';
import { composer, bindComposer } from './compose.js';
import { topbar, bindTop } from './shell.js';
// (English only: no language switching)
import { renderPanel, mountBoard, leaveBoard, boardBadge } from './board.js';
import { itemModal, view3d, humanModal as hm2 } from './forms.js';
import { glossary } from './terms.js';
import { apvCard, bindApv } from './apv.js';
import { isSourcingMsg, sourcingCard } from './funnel.js';
import { decisionRow } from './flow.js';
import { initUX, ux } from './ux.js';
import { openRoom, closeRoom, renderRoom } from './room.js';

let app = null;
export const humanModal = hm2;
export function leaveWork() { if (S.room) closeRoom({ push: false }); leaveBoard(); S.polling = null; document.body.classList.remove('pg-ws'); }

// ───── Project ─────
// opts.track: arrived from the "Sample tender" or "Factory visit" entry (12-04: every entry writes the same brief first, then launches from the project after sign-off)
export async function startProject(text, files, appEl, opts = {}) {
  app = appEl || app || document.getElementById('app');
  try {
    const { id } = await api('/api/projects', { method: 'POST', body: opts.track ? { track: opts.track } : undefined });
    history.pushState(null, '', A('/p/' + id));
    S.pid = id; S.version = 0; S.tab = ''; S.m = 'chat'; S.sent = {}; S.askSeen = {};
    S.d = placeholder(id, text, files.length, opts.track);
    workspace();
    await send(text, files, true);
    poll(id);
    S.me = await api('/api/me').catch(() => S.me);
  } catch (e) { fail(e); }
}
function placeholder(id, text, n, track = '') {
  return { project: { id, track, title: '', fields: {}, lines: [], plan: [], asks: [], estimate: {}, risks: [], conflicts: [], groups: [], labels: {}, ready: {}, busy: 'think', version: 0 },
    items: [], chat: text ? [{ seq: 0, role: 'owner', text, meta: {} }] : [], trace: [], threads: [], approvals: [], orders: [], escrow: [], _n: n };
}
export async function send(text, files = [], first = false, answered = '', extra = {}) {
  const id = S.pid; if (!id) return;
  if (!answered && S.ansDraft && text.startsWith(S.ansDraft.q + ' →')) { answered = S.ansDraft.q; extra = { options: S.ansDraft.options }; }   // Typed after tapping "None of these, I'll write it"
  S.ansDraft = null;
  try {
    const urls = (text.match(/https?:\/\/[^\s]+/g) || []).slice(0, 5);
    if (files.length) ux('upload', { label: files.map(f => f.name).join(' | ').slice(0, 200), n: files.length });
    if (files.length) { S.uploading += files.length; S.upList = [...(S.upList || []), ...files.map(f => ({ f, name: f.name, url: f.type?.startsWith('image/') ? (f._url || URL.createObjectURL(f)) : '' }))]; renderChat(); }
    for (const f of files) { try { await api(`/api/projects/${id}/files`, { method: 'POST', raw: f, name: f.name }); } catch (e) { toast(`${f.name} Upload failed: ${e.message}`, true); } S.uploading--; S.upList = (S.upList || []).filter(u => u.f !== f); renderChat(); }
    for (const u of urls) await api(`/api/projects/${id}/link`, { method: 'POST', body: { url: u } }).catch(() => {});
    if (!first && text) { S.d.chat.push({ seq: 1e12, role: 'owner', text, meta: answered ? { ans: { q: answered, options: extra.options || [] } } : {} }); S.d.project.busy = 'think'; renderChat(); }
    await api(`/api/projects/${id}/say`, { method: 'POST', body: { text, answered, options: extra.options || undefined, redo: extra.redo ? 1 : undefined } });
  } catch (e) { fail(e); }
}
export async function openProject(appEl, id) {
  initUX(); ux('open', { label: id });
  app = appEl; if (S.pid !== id) { S.tab = ''; S.sent = {}; S.askSeen = {}; } S.pid = id; S.version = 0; S.d = null;
  { const sq = new URLSearchParams(location.search).get('s'); if (sq) S.tab = sq; }
  app.innerHTML = `${topbar(true)}<div class="loading"><span class="spin"></span></div>`; bindTop();
  try { const d = await api(`/api/projects/${id}`); apply(d, true); poll(id); setTimeout(guide, 1200); const rq = new URLSearchParams(location.search).get('room'); if (rq) openRoom(rq, { push: false }); }
  catch (e) {
    // Friction report: opening another account's project popped "no such project" three times. Explain it once on the page instead
    S.pid = null;
    if (e.status === 404) { app.innerHTML = `${topbar(true)}<div class="nf"><b>This project isn’t under the account you’re signed in with</b><p class="muted">It may have been opened with another account, on another computer or browser. Go home to see this account’s projects, or switch back to that account.</p><button class="b ac" data-nf-home>Go home</button></div>`; bindTop(); $('[data-nf-home]')?.addEventListener('click', () => go('/')); return; }
    toast(e.message, true); go('/');
  }
}
async function poll(id) {
  if (S.polling === id) return;
  S.polling = id;
  while (S.pid === id && S.polling === id) {
    try { const d = await api(`/api/projects/${id}?v=${S.version}`); if (S.pid !== id) break; if (d.project.version !== S.version) apply(d); }
    catch (e) { if (e.status === 404) break; await sleep(2500); }
  }
  if (S.polling === id) S.polling = null;
}
function apply(d, full = false) {
  const first = !S.d || !$('.wsp') || full;
  S.d = d; S.version = d.project.version;
  if (first) workspace();
  else { if (S.pressing) S.redraw = true; else renderAll(); const t = $('.top .ttl'); if (t) t.innerHTML = `<b>${esc(d.project.title || 'New project')}</b>`; }
}
export function renderAll() { renderChat(); renderPanel(); mtab(); if (S.room) renderRoom(); }

function workspace() {
  document.body.className = 'pg-ws';
  app.innerHTML = `${topbar(true)}
    <nav class="mtabs"><button data-m="chat">My agent</button><button data-m="board">Board</button></nav>
    <div class="wsp" data-m="${S.m}">
      <section class="chat"><div class="msgs" id="msgs" aria-live="polite"></div><div class="apvs" id="apvs" hidden></div><div class="live" id="live"></div>${composer('ws')}<div class="wsp-drag" role="separator" aria-orientation="vertical" aria-label="Drag to resize, double-click to reset" tabindex="0"></div></section>
      <section class="pnl" id="pnl"></section>
    </div>
    <div class="rmv" id="rmv" hidden></div>`;
  bindTop(); bindComposer('ws'); bindDrag();
  $$('.mtabs button').forEach(b => b.addEventListener('click', () => setM(b.dataset.m)));
  S.lastChat = ''; S.seenSeq = 0; S.seenQs = ''; S.lastMsgCount = 0;
  mountBoard($('#pnl'), { send, setM });
  S.rerender = renderAll; S.goRoom = openRoom;
  renderAll();
}
export function setM(m) { S.m = m; const w = $('.wsp'); if (w) w.dataset.m = m; mtab(); }
function mtab() { $$('.mtabs button').forEach(x => x.classList.toggle('on', x.dataset.m === S.m)); const b = $('.mtabs [data-m="board"]'); if (b && S.d) { const n = boardBadge(); b.innerHTML = `Board${n ? ` <span class="pill">${esc(n)}</span>` : ''}`; } }

// Do not redraw while the mouse is down (otherwise the button is replaced and the click is lost)
addEventListener('pointerdown', (e) => { if (e.target.closest?.('#pnl, .apvs, .msgs')) S.pressing = true; }, true);
addEventListener('pointerup', () => { if (!S.pressing) return; setTimeout(() => { S.pressing = false; if (S.redraw) { S.redraw = false; renderAll(); } }, 120); }, true);

// Drag between chat and board to resize (12-04 feedback: "make the width draggable"); the width is remembered, double-click resets; not on phones
function bindDrag() {
  const wsp = $('.wsp'), h = $('.wsp-drag'); if (!wsp || !h) return;
  const KEY = 'eqa-chatw', clamp = (w) => Math.max(300, Math.min(w, Math.max(320, innerWidth - 440)));
  const set = (w) => { if (w) wsp.style.setProperty('--chatw', clamp(w) + 'px'); else wsp.style.removeProperty('--chatw'); };
  try { set(Number(localStorage.getItem(KEY)) || 0); } catch { }
  const save = () => { try { const v = parseInt(wsp.style.getPropertyValue('--chatw')); if (v) localStorage.setItem(KEY, String(v)); else localStorage.removeItem(KEY); } catch { } };
  h.addEventListener('pointerdown', (e) => {
    e.preventDefault(); h.setPointerCapture(e.pointerId); document.body.classList.add('dragging-w');
    const x0 = wsp.getBoundingClientRect().left;
    const mv = (ev) => set(ev.clientX - x0);
    const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); document.body.classList.remove('dragging-w'); save(); };
    h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  });
  h.addEventListener('dblclick', () => { set(0); save(); });
  h.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const cur = $('.chat', wsp).getBoundingClientRect().width; set(cur + (e.key === 'ArrowRight' ? 24 : -24)); save(); });
}

// Three-step guide on first entering a project (12-04 feedback: "how do new users get started"): shown once, each step points at the real thing; waits until the "new" announcement is closed
const GUIDE = 'eqa-guide-v1';
function guide(step = 0) {
  try { if (localStorage.getItem(GUIDE)) return; } catch { return; }
  if (!S.pid || !$('.wsp')) return;
  if ($('#fbk-ann')) { setTimeout(() => guide(step), 1500); return; }
  const L = LG(), mob = innerWidth <= 900;
  const T = (zh, en, ru) => en;
  const steps = [
    { el: () => $('#cp-ws'), m: 'chat', h: '① Say what you want made', p: 'One sentence is enough; drop in photos, PDFs or sketches. Your agent fills in the brief.' },
    { el: () => $('#msgs'), m: 'chat', h: '② Tap answers, confirm in one go', p: 'Its questions come as cards — tap one; you can change an answer. When the brief is filled, “Confirm all & sign off” appears here.' },
    { el: () => mob ? $('.mtabs [data-m="board"]') : ($('.tdo') || $('#road')), m: mob ? 'chat' : '', h: '③ Everything that needs your OK is here', p: 'Which factory, signing, paying — nothing moves until you tap. Everything else it handles.' },
  ];
  const st = steps[step]; if (!st) { try { localStorage.setItem(GUIDE, '1'); } catch { } return; }
  $('#guide')?.remove(); $$('.guide-hi').forEach(x => x.classList.remove('guide-hi'));
  const t = st.el(); if (!t) { guide(step + 1); return; }
  t.classList.add('guide-hi');
  const g = document.createElement('div'); g.id = 'guide'; g.setAttribute('role', 'dialog'); g.setAttribute('aria-label', st.h);
  g.innerHTML = `<div class="gd-n">${step + 1} / ${steps.length}</div><b>${esc(st.h)}</b><p>${esc(st.p)}</p><div class="gd-a"><button class="b sm" data-gnext>${step < steps.length - 1 ? 'Next' : 'Got it'}</button><button class="lk" data-gskip>${'Skip'}</button></div>`;
  document.body.appendChild(g);
  const r = t.getBoundingClientRect(), gw = Math.min(320, innerWidth - 24), gh = g.offsetHeight;
  let top = r.bottom + 10; if (top + gh > innerHeight - 8) top = Math.max(8, r.top - gh - 10);
  if (r.height > innerHeight * 0.5) top = Math.max(8, r.top + 16);   // Tall target (the whole chat area): place it inside, near the top
  g.style.width = gw + 'px'; g.style.top = top + 'px'; g.style.left = Math.max(12, Math.min(r.left, innerWidth - gw - 12)) + 'px';
  const end = () => { g.remove(); t.classList.remove('guide-hi'); };
  $('[data-gnext]', g).addEventListener('click', () => { end(); guide(step + 1); });
  $('[data-gskip]', g).addEventListener('click', () => { end(); try { localStorage.setItem(GUIDE, '1'); } catch { } });
}

// ───── Chat ─────
const clean = (t) => String(t ?? '').replace(/\*\*/g, '');
// Wrong taps can be changed (12-03 internal test: a slip could not be undone): answers given by tapping an option get a "Change" link that opens the question's other options; the pick is sent to the agent as a change
const ansOf = (t) => String(t || '').split(' → ').slice(1).join(' → ').replace(/ \(changed: .*\)$/, '');
function ansEdit(m) {
  const a = m.role === 'owner' && m.seq < 1e12 && m.meta?.ans; if (!a?.q) return '';
  const later = (S.d.chat || []).some(x => x.seq > m.seq && x.role === 'owner' && x.meta?.ans?.q === a.q); if (later) return '';
  const L = LG(), cur = ansOf(m.text);
  const open = S.ansOpen === m.seq;
  const opts = (a.options || []).filter(o => o !== cur);
  return `<div class="ans-ed"><button class="lk" data-ansre="${m.seq}">${open ? ('Cancel') : ('Change answer')}</button>${open ? `<div class="ans-op">${opts.map(o => `<button data-ansto="${esc(o)}">${esc(o)}</button>`).join('')}<button data-ansto="__own" class="own">${'Type my own'}</button></div>` : ''}</div>`;
}
// One-tap confirm: items and purchase lines that have values but no tick are listed in the chat and confirmed at once; if sign-off is then possible, sign off too. Items with no value that truly need the owner still go through question cards
function confirmCard(p) {
  const b = p.brief || {}; if (!b.left?.length || p.busy || p.asks?.length) return '';   // While it is busy or a question card is waiting: hold off, to avoid crowding
  const F = p.fields || {}, L = LG();
  const rows = b.left.filter(x => x.kind === 'line' || (x.kind === 'field' && F[x.key] && (String(F[x.key].value || '').trim() || F[x.key].state === 'handoff')));
  if (!rows.length) return '';
  const rest = b.left.length - rows.length;
  const v = (x) => x.kind === 'line' ? ('purchase item') : F[x.key].state === 'handoff' ? ('factory proposes') : String(F[x.key].value);
  const src = (x) => { const f = F[x.key]; if (!f || x.kind === 'line') return ''; const by = f.by || f.src || ''; return /infer|ai/.test(by) || f.state === 'infer' ? `<i class="cfc-ai" title="AI guess">AI</i>` : ''; };
  const can = !b.no_lines && !(b.proposals || []).length && rest === 0;
  const head = `${rows.length} item(s) are filled in — check and confirm in one go`;
  const go = can ? ('Confirm all & sign off') : ('Confirm all');
  return `<div class="cfc" id="cfc"><div class="qh"><span class="eb">${'Brief'}</span><span>${esc(head)}</span></div>
    <div class="cfc-l">${rows.slice(0, 10).map(x => `<div class="cfc-r"><span class="k" data-raw>${esc(x.name)}</span><span class="v" data-raw>${esc(v(x).slice(0, 80))}</span>${src(x)}</div>`).join('')}${rows.length > 10 ? `<div class="cfc-r more">${`and ${rows.length - 10} more`}</div>` : ''}</div>
    ${rest > 0 ? `<p class="cfc-n">${`${rest} more need your answer — see the question card or the brief`}</p>` : ''}
    <div class="cfc-a"><button class="b ac sm" data-cfall data-sign="${can ? 1 : 0}" data-keys="${esc(rows.filter(x => x.kind === 'field').map(x => x.key).join(','))}" data-lines="${esc(rows.filter(x => x.kind === 'line').map(x => x.key).join(','))}">${esc(go)}</button><button class="lk" data-cfedit>${'Change some'}</button></div></div>`;
}
// "None of these, I'll write it": put the question in the input box; what they type and send answers it
function writeOwn(q, options) {
  const ta = $('#ta-ws'); if (!ta) return;
  S.ansDraft = { q, options: options || [] };
  ta.value = `${q} → `; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.dispatchEvent(new Event('input', { bubbles: true }));
}
function renderChat() {
  const box = $('#msgs'); if (!box || !S.d) return;
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 160;
  const p = S.d.project, chat = S.d.chat || [];
  const seen = S.seenSeq || 0;
  let h = !chat.length && !p.busy ? `<div class="hello"><img src="mark.svg" alt=""><b>Tell it what you want made</b><span>A sentence, a sketch or a drawing is enough</span></div>` : '';
  let prevAt = 0;
  const lastOrd = {}; for (const m of chat) if (m.role === 'system' && m.meta?.order) lastOrd[m.meta.order] = m.seq;   // "Open the order file" only on the latest message for each order
  for (const m of chat) {
    const nw = m.seq > seen ? 'new' : '';
    const at = m.created_at || Date.now();
    if (m.role === 'agent') { const st = steps(prevAt, at); if (st.length) h += runDone(st, prevAt, at, m.seq); }
    prevAt = at;
    // Allowance used up / own AI unreachable: add a button straight after (opens Account & plan at that section)
    if (isSourcingMsg(m)) { h += sourcingCard(m, S.d, nw); continue; }   // "Rough price check sent to ..." → a small card with live status per supplier that opens sourcing
    if (m.role === 'system') { const ac = m.meta?.account; h += `<div class="sys ${nw}"><span>${esc(m.text)}</span>${m.meta?.order && lastOrd[m.meta.order] === m.seq ? `<span class="sys-acts"><button class="b sm gh" data-path="/o/${esc(m.meta.order)}">${'Open order file'}</button></span>` : ''}${m.meta?.link?.path ? `<span class="sys-acts"><button class="b sm ac" data-path="${esc(m.meta.link.path)}">${esc(m.meta.link.en || '')}</button></span>` : ''}${m.meta?.goto ? `<span class="sys-acts"><button class="b sm ac" data-path="/p/${esc(m.meta.goto)}">${`Open “${esc(m.meta.goto_title || '')}”`}</button></span>` : ''}${ac ? `<span class="sys-acts">${ac === 'quota' ? '<button class="b sm" data-account="plans">Upgrade plan</button><button class="b sm gh" data-account="byo">Use your own AI</button>' : '<button class="b sm gh" data-account="byo">Check my AI</button>'}</span>` : ''}</div>`; continue; }
    if (m.role === 'staff') { h += `<div class="m staff ${nw}"><div class="av">${I.human}</div><div class="bd"><span class="sw">Equator human · ${esc(m.meta?.role_name || '')}${m.meta?.staff ? ' · <span data-raw>' + esc(m.meta.staff) + '</span>' : ''}</span>${esc(clean(m.text))}${m.meta?.drafts ? draftCards(m.meta.drafts) : ''}</div></div>`; continue; }
    if (m.role === 'owner' && m.meta?.approval) { const a = (S.d.approvals || []).find(x => x.id === m.meta.approval); if (a) { h += decisionRow({ ...a, answered_at: a.answered_at || m.created_at }); continue; } }   // FLOW.md item 5: decisions you made stay in the chat
    const me = m.role === 'owner';
    const files = m.meta?.files?.length ? `<div class="files">${m.meta.files.map(fileCard).join('')}</div>` : '';
    const txt = m.meta?.upload ? '' : esc(clean(m.text));
    h += `<div class="m ${nw} ${me ? 'me' : 'ai'} ${m.meta?.error ? 'err' : ''} ${files && !txt ? 'only-files' : ''}">${me ? '' : '<div class="av"><img src="mark.svg" alt=""></div>'}<div class="bd">${m.meta?.from_project ? `<button class="fromp" data-path="/p/${esc(m.meta.from_project.id)}">${'Moved here from'} <span data-raw>${esc(m.meta.from_project.title || '')}</span></button>` : ''}${txt}${files}${m.meta?.drafts ? draftCards(m.meta.drafts) : ''}${ansEdit(m)}</div></div>`;
  }
  if ((S.upList || []).length) h += `<div class="m me only-files"><div class="bd"><div class="files">${S.upList.map(u => `<div class="fa up"><span class="fp">${u.url ? `<img src="${u.url}" alt="">` : `<span class="ext">${esc(ext(u.name))}</span>`}</span><span class="fn" data-raw>${esc(u.name)}</span><span class="fs"><span class="spin"></span>Uploading…</span></div>`).join('')}</div></div></div>`;
  h += '<div id="runbox"></div>';
  S.runFrom = prevAt;
  h += confirmCard(p);
  if (p.asks?.length) {   // Its questions can be answered even while it is busy
    const key = p.asks.map(q => q.q).join('|');
    h += `<div class="qs ${key !== S.seenQs ? 'new' : ''}"><div class="qh"><span class="eb">It needs to ask</span><span>Tap one; each answer closes its question</span></div>${p.asks.map((q, i) => `<div class="q"><div class="qt">${esc(q.q)}</div><div class="op">${q.options.map((o, j) => `<button data-q="${i}" data-o="${j}" class="${/decide for me/i.test(o) ? 'help' : ''}">${esc(o)}</button>`).join('')}<button data-qw="${i}" class="own">${'None of these — I’ll type'}</button></div></div>`).join('')}</div>`;
    S.seenQs = key;
  }
  S.seenSeq = Math.max(seen, ...chat.filter(m => m.seq < 1e12).map(m => m.seq), 0);
  if (h !== S.lastChat && box.contains(document.activeElement) && document.activeElement.matches('.rvt')) { S.redraw = true; }   // Writing revision notes: do not redraw yet
  else if (h !== S.lastChat) {
    S.lastChat = h;
    box.innerHTML = h;
    $$('[data-q]', box).forEach(b => b.addEventListener('click', () => {
      const q = p.asks[+b.dataset.q];
      p.asks = p.asks.filter(x => x !== q);
      S.lastChat = ''; renderChat();
      send(`${q.q} → ${q.options[+b.dataset.o]}`, [], false, q.q, { options: q.options });
    }));
    $$('[data-qw]', box).forEach(b => b.addEventListener('click', () => { const q = p.asks[+b.dataset.qw]; writeOwn(q.q, q.options); }));
    $$('[data-cfall]', box).forEach(b => b.addEventListener('click', async () => {
      b.disabled = true; b.innerHTML = '<span class="spin sm"></span>';
      const keys = b.dataset.keys ? b.dataset.keys.split(',') : [], lines = b.dataset.lines ? b.dataset.lines.split(',') : [];
      try {
        const r = await api(`/api/projects/${S.pid}/confirm`, { method: 'POST', body: { keys, lines } });
        if (b.dataset.sign === '1') { const so = await api(`/api/projects/${S.pid}/signoff`, { method: 'POST', body: {} }).catch(() => null); toast(so ? `Confirmed ${r.confirmed} item(s), signed off v${so.v}` : `Confirmed ${r.confirmed} item(s)`); if (so) send('I’ve confirmed and signed off the brief. Start sourcing.'); }
        else toast(`Confirmed ${r.confirmed} item(s)`);
      } catch (e) { b.disabled = false; fail(e); }
    }));
    $$('[data-cfedit]', box).forEach(b => b.addEventListener('click', () => S.goStage?.('brief')));
    $$('[data-ansre]', box).forEach(b => b.addEventListener('click', () => { S.ansOpen = S.ansOpen === +b.dataset.ansre ? 0 : +b.dataset.ansre; S.lastChat = ''; renderChat(); }));
    $$('[data-ansto]', box).forEach(b => b.addEventListener('click', () => {
      const m = (S.d.chat || []).find(x => x.seq === S.ansOpen); if (!m) return; const a = m.meta.ans, old = ansOf(m.text);
      S.ansOpen = 0;
      if (b.dataset.ansto === '__own') { writeOwn(a.q, a.options); S.lastChat = ''; renderChat(); return; }
      send(`${a.q} → ${b.dataset.ansto} (changed: I had tapped “${old}”)`, [], false, a.q, { options: a.options, redo: 1 });
    }));
    bindDrafts(box);
    $$('.srcd[data-go-find]', box).forEach(b => { const go = () => S.goStage?.('find', b.dataset.goFind, 'asked'); b.addEventListener('click', go); b.addEventListener('keydown', e => e.key === 'Enter' && go()); });
    $$('.files [data-item]', box).forEach(b => b.addEventListener('click', () => itemModal(b.dataset.item)));
    $$('details.run', box).forEach(d => d.addEventListener('toggle', () => { if (d.open) S.openRuns.add(d.dataset.k); else S.openRuns.delete(d.dataset.k); }));
    if (!S.streamed) typeIn(box);
    S.streamed = false; S.lastRun = '';
    if (near || chat.length !== S.lastMsgCount) box.scrollTop = box.scrollHeight;
  }
  renderRun(near);
  S.lastMsgCount = chat.length;
  renderApprovals(); renderLive();
}


// ───── What it is doing (like Claude): one line per step; steps before the reply collapse, the current round stays open with a live timer ─────
// Data comes from trace: one line per tool call by your agent (pushed to the front end at once). If the back end later sends project.live (streamed reply / thinking), this handles it too.
const SI = {
  read_material: I.doc, update_brief: I.list, ask_owner: I.ask, set_plan: I.list, draw_image: I.image, design: I.image, make_3d: I.cube, make_spec: I.doc, make_barcode: I.doc,
  search_network: I.globe, send_inquiry: I.send, propose_sourcing: I.globe, message_party: I.send, compare_offers: I.scale, request_approval: I.check, remember: I.mark, suggest_human: I.human,
};
const mineStep = (x) => x.actor === 'Your agent' && ['tool', 'note', 'error', 'result'].includes(x.kind);
function steps(t0, t1) {
  const out = [];
  for (const x of (S.d.trace || [])) {
    if (!mineStep(x) || x.created_at <= t0 || x.created_at > t1) continue;
    if (x.kind === 'result') { const t = [...out].reverse().find(y => y.kind === 'tool' && y.name === x.name && !y.res); if (t) { t.res = x.text; continue; } }
    out.push({ ...x });
  }
  return out;
}
const dur = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function stepRow(x, next) {
  const ic = x.kind === 'error' ? I.x : SI[x.name] || I.dot;
  const sx = x.res || (x.kind === 'result' ? x.text : '') || x.text || '';
  const fresh = !S.seenSteps.has(x.seq); S.seenSteps.add(x.seq);
  return `<li class="${x.kind === 'error' ? 'bad' : x.kind === 'note' ? 'note' : ''} ${x.res ? 'has-res' : ''} ${fresh ? 'new' : ''}" title="${esc([x.text, x.res].filter(Boolean).join(' → '))}"><i>${ic}</i><b>${esc(x.title || x.name)}</b>${sx ? `<span class="sx">${x.res ? '→ ' : ''}${esc(sx)}</span>` : ''}${next ? `<em>${dur(next - x.created_at)}</em>` : ''}</li>`;
}
function runDone(st, t0, t1, key) {
  const k = 'run-' + key;
  return `<details class="run" data-k="${k}" ${S.openRuns.has(k) ? 'open' : ''}><summary><span class="ri">${I.check}</span><b>Did <span>${st.length}</span> steps</b><span class="rt2">${dur(t1 - (t0 || st[0].created_at))}</span><span class="rl">${st.slice(-3).map(x => esc(x.title || x.name)).join(' · ')}</span>${I.chev}</summary>
    <ol class="steps">${st.map((x, i) => stepRow(x, (st[i + 1] || {}).created_at || t1)).join('')}</ol></details>`;
}
const NOW_LABEL = { read: 'Reading your files', think: 'Thinking about the next step', draw: 'Rendering', model: 'Building 3D (6–9 min)', spec: 'Writing the spec' };
function runLive(t0) {
  const p = S.d.project, live = p.live || null;
  const typing = (S.d.threads || []).filter(t => t.busy);
  const st = steps(t0, Infinity);
  if (!p.busy && !typing.length && !live) return '';
  const start = t0 || st[0]?.created_at || Date.now(), last = st.length ? st[st.length - 1].created_at : start;
  const rows = st.map((x, i) => stepRow(x, (st[i + 1] || {}).created_at)).join('');
  // live.title from the back end is the tool's display name and live.detail is already written for the owner; without a title fall back to live.tool as is
  const nowTitle = live?.title ? `<b class="shim"><span>${esc(live.title)}</span>${live.detail ? ` · <span data-raw>${esc(live.detail)}</span>` : ''}</b>` : live?.tool ? `<b class="shim" data-raw>${esc(live.tool)}</b>` : `<b class="shim">${NOW_LABEL[p.busy] || 'Thinking about the next step'}</b>`;
  const now = (p.busy || live?.tool || live?.title) && !live?.text ? `<li class="now"><i><span class="spin"></span></i>${nowTitle}${st.length ? `<em class="el" data-since="${last}"></em>` : ''}</li>` : '';
  const think = live?.think ? `<li class="think2"><i>${I.dot}</i><span class="sx" data-raw>${esc(String(live.think).slice(-400))}</span></li>` : '';
  const party = typing.map(t => `<li class="now party"><i><span class="dots"><i></i><i></i><i></i></span></i><b><span data-raw>${esc(t.party.name)}</span>’s agent is replying</b><em class="el" data-since="${t.updated_at || last}"></em></li>`).join('');
  if (live?.text) S.streamed = true;
  const stream = live?.text ? `<div class="m ai streaming"><div class="av"><img src="mark.svg" alt=""></div><div class="bd" data-raw>${esc(clean(live.text))}<span class="caret"></span></div></div>` : '';
  return `<div class="run live"><div class="rh"><span class="pulse"></span><b>Your agent is working</b><em class="el" data-since="${start}"></em></div><ol class="steps">${rows}${think}${now}${party}</ol></div>${stream}`;
}
// The block in progress updates itself (the 300 ms streaming pushes do not redraw the whole chat)
function renderRun(near) {
  const box = $('#msgs'); const rb = $('#runbox', box); if (!rb || !S.d) return;
  const h = runLive(S.runFrom || 0);
  if (h === S.lastRun) return;
  const stick = near ?? (box.scrollHeight - box.scrollTop - box.clientHeight < 160);
  S.lastRun = h; rb.innerHTML = h;
  tickRuns();
  if (stick) box.scrollTop = box.scrollHeight;
}
// Timer: change the number only, no redraw
let runTimer = null;
function tickRuns() {
  const upd = () => { for (const el of document.querySelectorAll('#msgs .el[data-since]')) { const s = Math.max(0, Math.round((Date.now() - +el.dataset.since) / 1000)); el.textContent = s < 60 ? s + 's' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; } };
  upd(); if (!runTimer) runTimer = setInterval(() => { if (!document.querySelector('#msgs')) { clearInterval(runTimer); runTimer = null; return; } upd(); }, 1000);
}
// A newly arrived reply types itself out (within a second)
function typeIn(box) {
  for (const bd of box.querySelectorAll('.m.ai.new > .bd')) {
    const tn = [...bd.childNodes].find(n => n.nodeType === 3 && n.nodeValue.trim()); if (!tn) continue;
    const full = tn.nodeValue; if (full.length < 8) continue;
    const per = Math.max(2, Math.ceil(full.length / 45)); let n = 0;
    tn.nodeValue = ''; bd.classList.add('typing');
    const step = () => { if (!tn.isConnected) return; n = Math.min(full.length, n + per); tn.nodeValue = full.slice(0, n); if (n < full.length) requestAnimationFrame(step); else bd.classList.remove('typing'); };
    requestAnimationFrame(step);
  }
}

// Uploaded files: thumbnail (the server makes JPEG previews of PSD / TIFF / HEIC) + name + reading / read; open to see the original and what was read
const ext = (n) => (String(n || '').split('.').pop() || 'FILE').toUpperCase().slice(0, 5);
function fileCard(id) {
  const i = (S.d.items || []).find(x => x.id === id);
  if (!i) return `<div class="fa"><span class="fp"><span class="ext">${I.doc}</span></span><span class="fs"><span class="spin"></span>Reading…</span></div>`;
  const reading = ['new', 'reading'].includes(i.status);
  const v = `v=${i.status}`;
  let pv = '';
  if (['image', 'generated'].includes(i.kind)) pv = `<img src="/api/file/${i.id}?${v}" alt="" loading="lazy" onerror="this.remove()">`;
  else if (i.kind === 'pdf' && i.meta.previews) pv = `<img class="paper" src="/api/view/${i.id}/0" alt="" loading="lazy" onerror="this.remove()">`;
  else if (i.kind === 'video' && i.meta.frames) pv = `<img src="/api/view/${i.id}/0" alt="" loading="lazy" onerror="this.remove()"><span class="play"></span>`;
  else if (i.kind === 'cad' && i.meta.poster) pv = `<img src="/api/file/${i.meta.poster}" alt="" loading="lazy" onerror="this.remove()">`;
  return `<button class="fa ${reading ? 'reading' : 'read'}" data-item="${i.id}"><span class="fp"><span class="ext">${i.kind === 'link' ? I.link : esc(ext(i.name))}</span>${pv}</span><span class="fn" data-raw>${esc(i.meta?.title || i.name || i.url || '')}</span><span class="fs">${reading ? '<span class="spin"></span>Reading…' : `${I.check}Read`}</span></button>`;
}

// Drafts: the agent's renderings, three views, 3D and spec sheets go to the chat first; you say "Use this / Change it / Discard", and only approved ones join the materials
const ST = { draft: ['Your review', 'warn'], read: ['Approved', 'ok'], replaced: ['Old draft', 'dash'], rejected: ['Discard', 'dash'] };
function draftCards(ids) {
  return `<div class="drafts">${ids.map(id => {
    const i = (S.d.items || []).find(x => x.id === id); if (!i) return '';
    const st = i.status;
    let pv = '';
    if (i.kind === 'generated' || i.kind === 'image') pv = `<button class="dp" data-item="${i.id}"><img src="/api/file/${i.id}" alt="" loading="lazy"><span class="ai-tag">AI draft</span></button>`;
    else if (i.kind === 'cad') pv = `<button class="dp m3d" data-3d="${i.id}">${i.meta.poster ? `<img src="/api/file/${i.meta.poster}" alt="" loading="lazy">` : ''}<span class="b3">3D · tap to spin</span></button>`;
    else if (i.kind === 'pdf') pv = `<button class="dp pg" data-item="${i.id}"><img src="/api/view/${i.id}/0" alt="" loading="lazy">${i.meta.pages ? `<span class="dur">${i.meta.pages} pages</span>` : ''}</button>`;
    const dl = i.kind === 'cad' ? `<div class="dl">${i.meta.stl ? `<a href="/api/file/${i.id}?f=stl" download>Download STL (for 3D printing)</a>` : ''}<a href="/api/file/${i.id}?dl=1" download>Download GLB</a>${i.meta.size_mm ? `<span class="mono">${esc(i.meta.size_mm)} mm</span>` : ''}<button class="lk" data-gl="STL">What are STL / GLB?</button></div>`
      : i.kind === 'pdf' ? `<div class="dl"><a href="/api/file/${i.id}" target="_blank" rel="noopener">Open PDF ↗</a>${i.meta.spec || i.meta.style === 'pack' ? `<button class="b sm ac go-bench" data-path="/p/${esc(S.pid)}/bench">${'Edit parts in the workbench →'}</button>` : ''}</div>` : '';   // 12-04: users could not find the workbench, so spec sheets / drawing packs link to it directly
    const acts = st === 'draft'
      ? `<div class="rv" data-rvbox="${i.id}"><button class="b ac sm" data-rv="accept" data-id="${i.id}">${I.check}Use this</button><button class="b gh sm" data-rv="revise" data-id="${i.id}">Change it</button><button class="b gh sm" data-rv="reject" data-id="${i.id}">Discard</button></div>`
      : `<div class="rvs ${st}">${{ read: '✓ Approved and added to your files', replaced: 'Revised — see the next draft', rejected: 'Discarded' }[st] || ''}${i.meta.note ? `<span data-raw>: ${esc(i.meta.note)}</span>` : ''}</div>`;
    return `<div class="dc ${st}"><div class="dh"><b data-raw>${esc(i.name)}</b><span class="c ${ST[st]?.[1] || 'dash'}">${ST[st]?.[0] || ''}</span></div>${pv}${dl}${acts}</div>`;
  }).join('')}</div>`;
}
function bindDrafts(box) {
  $$('[data-3d]', box).forEach(b => b.addEventListener('click', () => view3d(b.dataset['3d'])));
  $$('.drafts [data-item]', box).forEach(b => b.addEventListener('click', () => itemModal(b.dataset.item)));
  $$('[data-gl]', box).forEach(b => b.addEventListener('click', () => glossary(b.dataset.gl)));
  $$('[data-rv]', box).forEach(b => b.addEventListener('click', async () => {
    const id = b.dataset.id, act = b.dataset.rv;
    if (act === 'revise') {
      const rv = $(`[data-rvbox="${id}"]`, box);
      rv.innerHTML = `<textarea class="rvt" rows="2" placeholder="What should change? e.g. a chubbier body, drop the boxes on its back, a dune base"></textarea><div class="rva"><button class="b ac sm" data-rvsend>Send to my agent</button><button class="b gh sm" data-rvx>Cancel</button></div>`;
      const ta = $('textarea', rv); ta.focus();
      const go2 = async () => { const note = ta.value.trim(); if (!note) { ta.focus(); return; } rv.innerHTML = '<span class="muted small">Sent — your agent is revising…</span>'; try { await api(`/api/projects/${S.pid}/items/${id}/review`, { method: 'POST', body: { action: 'revise', note } }); } catch (e) { fail(e); } S.lastChat = ''; };
      $('[data-rvsend]', rv).addEventListener('click', go2);
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go2(); } });
      $('[data-rvx]', rv).addEventListener('click', () => { S.lastChat = ''; renderChat(); });
      return;
    }
    b.disabled = true;
    try { await api(`/api/projects/${S.pid}/items/${id}/review`, { method: 'POST', body: { action: act } }); toast(act === 'accept' ? 'Approved — added to your files' : 'OK, draft discarded'); }
    catch (e) { fail(e); b.disabled = false; }
  }));
}

// ───── Decision cards (look and clicks in apv.js; the board's Decide and sourcing step ③ use the same) ─────
function renderApprovals() {
  const box = $('#apvs'); if (!box) return;
  const open = (S.d.approvals || []).filter(a => a.status === 'open');
  box.hidden = !open.length;
  if (S.pressing && open.length) { S.redraw = true; return; }
  const h = open.map(apvCard).join('');
  if (h === box._h) return; box._h = h; box.innerHTML = h;
  bindApv(box);
}

// ───── What it is doing ─────
const LIVE = { read: 'Reading your files', think: 'Thinking', draw: 'Rendering', model: 'Building 3D (6–9 min)', spec: 'Writing the spec' };
function renderLive() {
  const el = $('#live'); if (!el) return;
  const p = S.d.project, last = (S.d.trace || []).slice(-1)[0];
  const typing = (S.d.threads || []).filter(t => t.busy).map(t => t.party.name);
  let h, cls;
  if (p.busy || typing.length) {
    cls = 'live busy quiet';
    const what = p.busy ? `<b>Your agent ${LIVE[p.busy] || 'Thinking'}</b>` : `<b><span data-raw>${esc(typing.join(', '))}</span>’s agent is replying</b>`;
    h = `<span class="dots"><i></i><i></i><i></i></span>${what}<span class="t">${last ? esc(`${last.title}${last.text ? ': ' + last.text : ''}`) : ''}</span>`;
  } else {
    cls = 'live';
    const nOpen = (S.d.approvals || []).filter(a => a.status === 'open').length;
    const wait = (p.plan || []).find(s => s.status === 'waiting');
    const tk = (S.d.tickets || []).filter(t => ['open', 'claimed'].includes(t.status));
    h = `<span class="idle"></span><span class="t">${nOpen ? `${nOpen} decision(s) waiting for you` : tk.length ? 'Waiting for a human: ' + esc(tk.map(t => t.role_name).join(', ')) : wait ? 'Waiting for: ' + esc(wait.text) : 'Your agent is standing by'}</span>`;
  }
  if (S.me?.models?.offline) h += `<span class="off">Brain offline · it resumes automatically</span>`;
  if (el._h !== h) { el._h = h; el.innerHTML = h; }
  el.className = cls;
}
export { renderChat };
