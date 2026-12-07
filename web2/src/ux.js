// Watch how you use it (2026-12-02 user: "watch how I use this product, see where I hesitate and where things go wrong, then analyse and fix it yourself")
// Records actions only (what was clicked, whether it reacted, where they paused, which section, which errors), never what you type. Sent to the local server (POST /api/ux); tools/ux-watch.mjs picks out friction.
import { S } from './core.js';

const Q = []; let tm = null, muts = 0, started = false;
const flush = () => {
  if (!Q.length) return;
  const body = JSON.stringify(Q.splice(0));
  try { if (!navigator.sendBeacon?.('/api/ux', new Blob([body], { type: 'application/json' }))) fetch('/api/ux', { method: 'POST', body, headers: { 'content-type': 'application/json' }, credentials: 'same-origin', keepalive: true }).catch(() => {}); } catch { }
};
export function ux(type, data = {}) {
  Q.push({ t: Date.now(), type, pid: S.pid || '', stage: S.tab || '', m: S.m || '', w: innerWidth, ...data });
  clearTimeout(tm); tm = setTimeout(flush, Q.length > 30 ? 0 : 2500);
}
// How to describe an element: the text on the button and which block it is in
function label(el) {
  if (!el) return '';
  // Inputs and dialogs record only their name (aria-label / placeholder / name), never the text typed into them (pointed out by the friction-sensing session on 12-02)
  if (el.matches?.('input, textarea, select, [contenteditable], [contenteditable] *') || el.closest?.('[contenteditable="true"], textarea')) return (el.getAttribute?.('aria-label') || el.getAttribute?.('placeholder') || el.getAttribute?.('name') || el.tagName?.toLowerCase() || '').slice(0, 50);
  const t = (el.getAttribute?.('aria-label') || el.innerText || el.alt || '').replace(/\s+/g, ' ').trim();
  return t.slice(0, 50) || el.tagName?.toLowerCase() || '';
}
function where(el) {
  const area = el?.closest?.('#msgs, #apvs, #live, #waitu, #road, #pst, #pbody, .cmp, .top, .mtabs, #modal, .thing');
  const cls = el?.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
  return `${area ? (area.id ? '#' + area.id : '.' + String(area.className).split(/\s+/)[0]) : ''} ${el?.tagName?.toLowerCase() || ''}${cls}`.trim();
}
const CLICKABLE = 'button, a, summary, input, select, textarea, label, abbr.gl, [role=button], [data-road], [data-go], [data-item], [data-apv], [data-thread], [data-thr], [data-doc], [contenteditable=true]';

export function initUX() {
  if (started) return; started = true; initUX._act = Date.now();
  new MutationObserver((l) => { muts += l.length; }).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
  let last = { sel: '', t: 0, n: 0 };
  document.addEventListener('click', (e) => {
    const hit = e.target.closest?.(CLICKABLE);
    const el = hit || e.target;
    const lb = label(el), sel = where(el);
    const before = muts, href = location.href, sy = document.scrollingElement.scrollTop;
    // Repeated clicks: the same thing clicked 3 times within 1.5 s
    const now = Date.now();
    if (last.sel === sel + lb && now - last.t < 1500) last.n++; else last = { sel: sel + lb, t: now, n: 1 };
    last.t = now;
    if (last.n === 3) ux('rage', { label: lb, sel });
    // Whether the page changed within 0.9 s of a click (no change = the click did nothing)
    setTimeout(() => ux('click', { label: lb, sel, interactive: !!hit, changed: muts > before || location.href !== href || document.scrollingElement.scrollTop !== sy }), 900);
  }, true);
  // Resting on a button without clicking (hesitation)
  let hov = null, ht = null;
  document.addEventListener('pointerover', (e) => {
    const b = e.target.closest?.('button, [data-road], [data-go], [data-apv]');
    if (b === hov) return; hov = b; clearTimeout(ht);
    if (b && e.pointerType === 'mouse') { const t0 = Date.now(); ht = setTimeout(() => { if (hov === b) ux('hover', { label: label(b), sel: where(b), ms: Date.now() - t0 }); }, 3000); }
  });
  document.addEventListener('pointerdown', () => { clearTimeout(ht); hov = null; });
  // Errors: red messages on the page, script errors
  const toastEl = () => document.getElementById('toast');
  new MutationObserver(() => { const el = toastEl(); if (el?.classList.contains('show') && el.classList.contains('bad')) ux('error', { label: el.textContent.slice(0, 120) }); })
    .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('error', (e) => ux('jserror', { label: String(e.message || '').slice(0, 160), sel: `${e.filename || ''}:${e.lineno || ''}` }));
  addEventListener('unhandledrejection', (e) => ux('jserror', { label: String(e.reason?.message || e.reason || '').slice(0, 160) }));
  // Which section, and how long they stayed there
  let stage = S.tab, since = Date.now();
  setInterval(() => {
    if (S.tab !== stage || S.m !== (initUX._m || S.m)) { ux('stage', { label: `${stage || '-'} → ${S.tab || '-'}`, ms: Date.now() - since, from: stage }); stage = S.tab; since = Date.now(); }
    initUX._m = S.m;
    // Something is waiting for you (the "waiting for you" area has items), the page is open, and nothing has moved for 60 s
    const wait = document.querySelectorAll('#waitu .wi').length;
    if (wait && document.visibilityState === 'visible' && Date.now() - (initUX._act || 0) > 60000 && !initUX._idleSent) { initUX._idleSent = true; ux('idle_wait', { label: [...document.querySelectorAll('#waitu .wi .t')].map(x => x.textContent).join(' | ').slice(0, 200), n: wait }); }
  }, 1000);
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, () => { initUX._act = Date.now(); initUX._idleSent = false; }, { passive: true, capture: true });
  // States judged by the friction model (friction.js, built by another session) are recorded too, so ux-watch sees them together
  addEventListener('friction:state', (e) => ux('friction', { label: (e.detail?.to || '') + ' ' + (e.detail?.el || ''), sel: e.detail?.region || '', from: e.detail?.from, ms: e.detail?.dur, why: e.detail?.why }));
  addEventListener('visibilitychange', () => { ux('vis', { label: document.visibilityState }); if (document.visibilityState === 'hidden') flush(); });
  addEventListener('pagehide', flush);
}
