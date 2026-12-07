// Top bar, account menu and footer: every page uses this one set.
// Top bar: logo, project name, whether the model is online, My to-do (with a count) and the account menu.
// Not signed up: a quiet "Sign up" link. The avatar opens the menu (projects, account, seller, pricing, help, sign out).
// One-click entry: opening the site gives this device an account. Signing up just adds an email and password to it, so it works on other devices.
import { $, $$, esc, S, I, go, modal, closeModal, A, api, toast, fail } from './core.js';

export const registered = () => !!(S.me?.user?.registered || S.me?.user?.email);

export function topbar(ws) {
  const me = S.me || {};
  const off = me.models?.offline;
  const down = (me.models?.down || []).map(d => d.provider + ': ' + d.reason).join('; ');
  const reg = registered();
  const here = location.pathname.replace(/\/+$/, '');
  const at = (p) => here.endsWith(p) ? 'on' : '';
  // Inside a project: only what the work needs (model status, workbench, new project, account menu). Other pages: a row of links. Everything else lives in the account menu.
  return `<header class="top ${ws ? 'top-ws' : ''}">
    <a class="brand" href="${A('/')}" data-home aria-label="Equator Port"><img class="lu" src="port-lockup.svg" alt="Equator Port"></a>
    <div class="ttl">${ws && S.d ? `<b>${esc(S.d.project.title || 'New project')}</b>` : ''}</div>
    <span class="sp"></span>
    ${ws || off ? `<span class="brain ${off ? 'off' : 'on'}" title="${esc(off ? down || 'Model temporarily unavailable' : me.models?.name || '')}"><i></i><span>${off ? 'Brain offline' : 'Agent online'}</span></span>` : ''}
    ${ws ? `${S.d?.project?.id ? `<button class="tb bn" data-go="/p/${S.d.project.id}/bench" title="Workbench" aria-label="Workbench">${I.cube}<span>Workbench</span></button>` : ''}<button class="tb" data-new>${I.plus}<span>New project</span></button>` : `<nav class="tnav">${me.projects?.length ? `<a href="${A('/projects')}" data-go="/projects" class="${at('/projects')}">My projects</a>` : ''}<a href="${A('/samples')}" data-go="/samples" class="${at('/samples')}">Sample tender</a><a href="${A('/visit')}" data-go="/visit" class="${at('/visit')}">Factory visits</a><a href="${A('/pricing')}" data-go="/pricing" class="${at('/pricing')}">Pricing</a><a href="${A('/factory')}" data-go="/factory" class="${at('/factory') || at('/seller')}">I’m a factory</a><a href="${A('/help')}" data-go="/help" class="${at('/help')}">Help</a></nav>`}
    ${me.projects?.length ? `<button class="tdo hub ${at('/hub')}" data-go="/hub" aria-label="Hub" title="Hub: everything happening across your projects in one place — answer once, and it reaches several factories">${HUB}<span class="tdo-t">Hub</span></button>` : ''}
    ${me.projects?.length || S.todoN ? `<button class="tdo ${at('/todo')}" data-go="/todo" aria-label="My to-do">${INBOX}<span class="tdo-t">My to-do</span><em class="tdo-n" data-todo-n data-raw ${S.todoN ? '' : 'hidden'}>${S.todoN || ''}</em></button>` : ''}
    ${reg || ws ? '' : `${at('/login') ? '' : '<button class="tl" data-go="/login">Sign in</button>'}${at('/signup') ? '' : '<button class="tb dark hide-s" data-go="/signup">Sign up</button>'}`}
    <span class="who-w"><button class="who" data-menu aria-haspopup="menu" aria-expanded="false" aria-label="Account menu" title="${reg ? esc(me.user?.email || '') : 'This device’s account (not signed up yet)'}"><i data-raw>${esc((me.user?.name || 'Me').replace(/^(?:Boss|Owner)\s+/i, '').slice(0, 1) || 'Me')}</i>${ws ? '' : accChip(me.account)}</button></span>
  </header>`;
}
// Inbox icon (My to-do)
const INBOX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 13.5l2.2-7.1A2 2 0 0 1 8.1 5h7.8a2 2 0 0 1 1.9 1.4l2.2 7.1V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z"/><path d="M4 13.5h4.5l1.2 2h4.6l1.2-2H20"/></svg>';
// Hub icon (two speech bubbles: everything across projects, seen and answered in one place)
const HUB = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/></svg>';
// To-do count: fetched once after the top bar draws, then every 30 s while the page is visible; skipped for people with no projects
async function todoCount() {
  if (!$('[data-todo-n]')) return;
  try { const r = await api('/api/todo'); S.todoN = r.items?.length || 0; } catch { return; }
  $$('[data-todo-n]').forEach(e => { e.textContent = S.todoN || ''; e.hidden = !S.todoN; });
  $$('[data-todo-menu]').forEach(e => { e.textContent = S.todoN || ''; e.hidden = !S.todoN; });
}
setInterval(() => { if (!document.hidden) todoCount(); }, 30000);
// Small account tag: personal / company · plan · self-hosted; a red dot when the AI is stopped
function accChip(a) {
  if (!a) return '';
  const tier = a.model.mode === 'byo' ? 'Own AI' : (a.model.tiers.find(t => t.id === a.model.tier)?.name || '').replace(/\s*\(.*\)/, '');
  const bad = ['quota', 'unset', 'byo_err'].includes(a.model.status);
  return `<span class="acc-chip">${a.identity.kind === 'enterprise' ? 'Company' : 'Personal'} · ${esc(tier)}${a.edition === 'local' ? ' · self-hosted' : ''}</span>${bad ? '<span class="acc-dot" title="AI stopped — open to check"></span>' : ''}`;
}
// Account menu
function menuHtml() {
  const me = S.me || {}, reg = registered(), n = me.projects?.length || 0;
  return `<div class="umenu" role="menu">
    <div class="um-h"><b data-raw>${esc((me.user?.name || '').replace(/^(?:Boss|Owner)\s+/i, '') || 'Me')}</b><span ${reg ? 'data-raw' : ''}>${reg ? esc(me.user.email || '') : 'This device’s account · not signed up'}</span></div>
    ${reg ? '' : `<div class="um-cta"><button class="b sm" data-go="/signup">Sign up</button><button class="b sm gh" data-go="/login">Sign in</button></div><p class="um-note">Sign up to open your projects on any computer or phone.</p>`}
    <button role="menuitem" data-go="/projects">${I.list}<span>My projects</span>${n ? `<em class="mono">${n}</em>` : ''}</button>
    ${n ? `<button role="menuitem" data-go="/hub">${HUB}<span>Hub</span></button>` : ''}
    ${n || S.todoN ? `<button role="menuitem" data-go="/todo">${INBOX}<span>My to-do</span><em class="mono hot" data-todo-menu ${S.todoN ? '' : 'hidden'}>${S.todoN || ''}</em></button>
    <button role="menuitem" data-go="/docs">${I.doc}<span>Documents</span></button>` : ''}
    <button role="menuitem" data-go="/samples">${I.cube}<span>Sample tender</span></button>
    <button role="menuitem" data-go="/visit">${I.globe}<span>Factory visit</span></button>
    <button role="menuitem" data-go="/account">${I.human}<span>Account & plan</span></button>
    <button role="menuitem" data-go="/seller">${I.globe}<span>I’m a seller</span></button>
    <hr>
    <button role="menuitem" data-go="/pricing"><span>Pricing</span></button>
    <button role="menuitem" data-go="/guide"><span>Supplier guide</span></button>
    <button role="menuitem" data-go="/help"><span>Help</span></button>
    ${reg ? `<hr><button role="menuitem" data-logout><span>Sign out</span></button>` : ''}
  </div>`;
}
function toggleMenu(btn, open) {
  const w = btn.closest('.who-w'); const cur = $('.umenu', w);
  if (cur && open !== true) { cur.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
  if (cur) return;
  w.insertAdjacentHTML('beforeend', menuHtml());
  btn.setAttribute('aria-expanded', 'true');
  const m = $('.umenu', w);
  bindGo(m, () => toggleMenu(btn, false));
  $('[data-logout]', m)?.addEventListener('click', logout);
  $('button', m)?.focus({ preventScroll: true });
}
document.addEventListener('click', (e) => { if (!e.target.closest?.('.who-w')) $$('.umenu').forEach(m => { m.remove(); $$('[data-menu]').forEach(b => b.setAttribute('aria-expanded', 'false')); }); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $$('.umenu').forEach(m => m.remove()); });

export async function logout() {
  try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch (e) { if (e.status !== 404) return fail(e); }
  location.href = A('/');
}
// In-page links: data-go="/path" (in-app navigation, no reload)
export function bindGo(root = document, after) {
  $$('[data-go]', root).forEach(x => x.addEventListener('click', (e) => { e.preventDefault(); after?.(); go(x.dataset.go); }));
}

export function bindTop() {
  const h = $('header.top'); if (!h) return;
  $('[data-home]', h)?.addEventListener('click', (e) => { e.preventDefault(); go('/'); });
  $('[data-new]', h)?.addEventListener('click', () => go('/'));
  bindGo(h);
  $('[data-menu]', h)?.addEventListener('click', (e) => toggleMenu(e.currentTarget));
  todoCount();
}
// The old "My projects" dialog (may still be called from elsewhere): now just goes to /projects
export function listModal() { go('/projects'); }

// Footer: shared by the home page and the other pages (not inside a project)
export function footer() {
  const fac = (S.net || []).filter(x => x.kind === 'factory').length, svc = (S.net || []).filter(x => x.kind === 'service').length;
  const col = (h, items) => `<div class="sft-c"><b>${h}</b>${items.map(([t, p]) => `<a href="${A(p)}" data-go="${p}">${t}</a>`).join('')}</div>`;
  return `<footer class="sft">
    <div class="sft-in">
      <div class="sft-b"><a class="brand" href="${A('/')}" data-go="/"><img class="lu" src="port-lockup.svg" alt="Equator Port"></a><p>Your agent for the physical world. Software: AI writes it from one sentence. Things: your agent talks to the factories’ agents, and you approve.</p></div>
      ${col('Product', [['Home', '/'], ['Pricing', '/pricing'], ['Supplier guide', '/guide'], ['Help', '/help']])}
      ${col('Account', registered() ? [['My projects', '/projects'], ['Account & plan', '/account']] : [['Sign in', '/login'], ['Sign up', '/signup'], ['My projects', '/projects'], ['Account & plan', '/account']])}
      ${col('Sellers', [['For factories & providers', '/factory'], ['Factories & providers: join', '/seller']])}
      ${col('Legal', [['Terms of service', '/terms'], ['Privacy', '/privacy']])}
    </div>
    <div class="sft-n"><span><span>In the network now:</span> <b>${fac}</b> <span>factories</span> · <b>${svc}</b> <span>service providers</span></span><span>Local demo: factories and providers are test data, each with its own agent; escrow is a simulated ledger.</span></div>
  </footer>`;
}
export const bindFooter = (root = document) => { const f = $('footer.sft', root); if (f) bindGo(f); };

// Account & plans (web2/account.js, loaded on demand): anything with data-account opens it in a dialog; the top bar refreshes afterwards.
// data-account="byo" jumps to "Use your own AI", ="plans" to the plans. The full-page version is /account.
export async function refreshMe() {
  try { S.me = await api('/api/me'); const h = document.querySelector('header.top'); if (h) { const t = document.createElement('div'); t.innerHTML = topbar(h.classList.contains('top-ws')); h.replaceWith(t.firstElementChild); bindTop(); } } catch { }
}
document.addEventListener('click', (e) => { const el = e.target.closest?.('[data-account]'); if (el) import('../account.js').then(m => m.openAccount({ api, toast, onChange: refreshMe, focus: el.dataset.account })).catch(fail); });
