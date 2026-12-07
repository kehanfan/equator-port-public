// Shared: state, API, money, dialogs, toasts, routing.
import { getLang } from '../i18n.js';

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));
export const ROOT = window.__ROOT || '';
export const A = (p) => (ROOT ? ROOT : '') + p;                    // Page addresses (under /v2)
export const asset = (p) => new URL('../' + p, import.meta.url).href; // Files in web2
export const LG = () => 'en';   // English only; kept so callers that pass a language still work
export const hm = (t) => new Date(t).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' });
export const num = (n) => Number(n || 0).toLocaleString('en-US');

export const S = { openRuns: new Set(), seenSteps: new Set(), upList: [], me: null, net: [], pid: null, d: null, version: 0, tab: '', m: 'chat', pend: [], uploading: 0, polling: null, editing: null, pressing: false, redraw: false };

export async function api(path, { method = 'GET', body, raw, name } = {}) {
  const opt = { method, credentials: 'same-origin', headers: { 'x-ui-lang': getLang() } };
  if (raw) { opt.body = raw; opt.headers['x-name'] = encodeURIComponent(name || 'file'); opt.headers['content-type'] = 'application/octet-stream'; }
  else if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers['content-type'] = 'application/json'; }
  const r = await fetch(path, opt);
  newBuild(r.headers.get('x-build'));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || ('Something went wrong ' + r.status)), { code: j.error, status: r.status });
  return j;
}

// Money: written in the quote's own currency; if they chose their own currency, add "≈ local" beside it
const NOFRAC = ['KRW', 'JPY', 'KZT', 'VND', 'IDR'];
export function M(a, cur) { const c = cur || 'USD'; const sym = S.d?.fx?.symbols?.[c] ?? (c === 'USD' ? '$' : c + ' '); return sym + Number(a || 0).toLocaleString('en-US', { maximumFractionDigits: NOFRAC.includes(c) ? 0 : 2 }); }
const rateOf = (c) => (!c || c === 'USD') ? 1 : S.d?.fx?.rates?.[c] || null;
export const usd = (a, cur) => { const r = rateOf(cur); return r ? a / r : a; };
export function loc(a, cur) { const to = S.d?.fx?.cur; if (!to || (cur || 'USD') === to) return ''; const r1 = rateOf(cur), r2 = rateOf(to); if (!r1 || !r2) return ''; return ` <span class="loc">≈ ${M(a / r1 * r2, to)}</span>`; }
export function heldStr(es, st = 'held') { const by = {}; for (const x of es || []) if (x.status === st) by[x.currency || 'USD'] = (by[x.currency || 'USD'] || 0) + x.amount; return Object.entries(by).map(([c, v]) => M(v, c)).join(' + '); }
export function locSum(es, st) { const to = S.d?.fx?.cur; if (!to) return ''; let t = 0, ok = false; for (const x of es || []) if (x.status === st) { const r1 = rateOf(x.currency), r2 = rateOf(to); if (r1 && r2) { t += x.amount / r1 * r2; ok = true; } } return ok && (es || []).some(x => x.status === st && (x.currency || 'USD') !== to) ? `<span class="loc">≈ ${M(t, to)}</span>` : ''; }

// Toasts
let tt;
export function toast(t, bad = false) { const el = $('#toast'); el.textContent = t; el.classList.toggle('bad', bad); el.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show'), 3200); }
export const fail = (e) => toast(e.message || String(e), true);

// Dialogs (bottom sheet: slides up on phones, centred on desktop)
let onClose = null;
export function modal(html, { wide = false, cls = '', closed } = {}) {
  const m = $('#modal');
  onClose?.(); onClose = closed || null;
  m.innerHTML = `<div class="mod ${cls}" role="dialog" aria-modal="true"><div class="mb ${wide ? 'wide' : ''}">${html}</div></div>`;
  requestAnimationFrame(() => m.firstElementChild?.classList.add('in'));
  $('.mod', m).addEventListener('click', (e) => { if (e.target.classList.contains('mod')) closeModal(); });
  $$('[data-x]', m).forEach(x => x.addEventListener('click', closeModal));
  return $('.mb', m);
}
export function closeModal() { const m = $('#modal'); onClose?.(); onClose = null; m.innerHTML = ''; }
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#modal')?.innerHTML) closeModal(); });

// Routing
const routes = { landing: null, project: null, seller: null, page: null, order: null, factory: null, bench: null };
// Pages (pages.js): sign in, sign up, forgot password, my projects, account, pricing, help, supplier guide, terms, privacy; anything else is a 404 page
export const PAGES = ['login', 'signup', 'forgot', 'projects', 'account', 'pricing', 'help', 'guide', 'terms', 'privacy'];
export function onRoute(name, fn) { routes[name] = fn; }
export function route() {
  const p = (location.pathname.slice(ROOT.length) || '/').replace(/\/+$/, '') || '/';
  const bm = p.match(/^\/p\/(\w+)\/bench$/);   // Workbench (bench.js): one image + one parts list, produces the drawing pack
  if (bm) return routes.bench?.(bm[1]);
  const m = p.match(/^\/p\/(\w+)/);
  if (p === '/factory') return routes.factory?.();   // Factory page (factory.js): the page for factories and service providers
  if (p === '/seller') return routes.seller?.();   // Seller onboarding and seller workspace (seller.js)
  const om = p.match(/^\/o\/(\w+)$/);   // Order file, my to-do, documents (orders.js)
  if (om) return routes.order?.(om[1], 'order');
  if (p === '/todo' || p === '/docs') return routes.order?.(null, p.slice(1));
  const vm = p.match(/^\/visit(?:\/(\w+))?$/);   // Factory visits (visit.js)
  if (vm) return routes.visit?.(vm[1] || null);
  if (p === '/hub') return routes.hub?.();   // Hub (hub.js): all projects in one view, answered together
  const sm = p.match(/^\/samples(?:\/(\w+))?$/);   // Sample tenders (samples.js)
  if (sm) return routes.samples?.(sm[1] || null);
  if (m) return routes.project?.(m[1]);
  if (p === '/') return routes.landing?.();
  const n = p.slice(1);
  return routes.page ? routes.page(PAGES.includes(n) ? n : '404') : routes.landing?.();
}
export function go(path) { const [pa, q = ''] = String(path).split('?'); history.pushState(null, '', A(pa) + (q ? '?' + q : '')); route(); }
addEventListener('popstate', route);

// Icons (line icons: small marks in the interface, not pictures)
export const I = {
  clip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l4.2-1 10.6-10.6a2.1 2.1 0 0 0-3-3L5.2 16 4 20z"/><path d="M14.5 6.5l3 3"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  human: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c1.2-3.6 4-5.4 7.5-5.4s6.3 1.8 7.5 5.4"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" stroke-width="2.6"/></svg>',
  ask: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17.2h.01"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5"/></svg>',
  cube: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M4 12l16-8-6 17-3-7z"/><path d="M11 14l9-10"/></svg>',
  scale: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 4v16M6 20h12M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0zM19 8l-2.5 6a3 3 0 0 0 5 0z"/></svg>',
  mark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M7 4h10v16l-5-3.5L7 20z"/></svg>',
  dot: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>',
  globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/></svg>',
};

export const speech = window.SpeechRecognition || window.webkitSpeechRecognition;
export const fmtSize = (n) => n > 1e6 ? (n / 1e6).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1e3)) + 'KB';

// The page code was updated (the front end on the server changed): show a bar at the top; tap to reload. No auto-reload, so it never interrupts what they are filling in
let BUILD0 = '';
function newBuild(b) {
  if (!b) return; if (!BUILD0) { BUILD0 = b; return; }
  if (b === BUILD0 || document.getElementById('newbuild')) return;
  const bar = document.createElement('button'); bar.id = 'newbuild'; bar.type = 'button';
  bar.textContent = 'Updated · tap to refresh';
  bar.addEventListener('click', (e) => { if (e.target.closest('.nbx')) { bar.remove(); return; } location.reload(); });
  const x = document.createElement('span'); x.className = 'nbx'; x.textContent = '×'; x.setAttribute('aria-label', 'Dismiss'); bar.appendChild(x);
  document.body.appendChild(bar);
}
