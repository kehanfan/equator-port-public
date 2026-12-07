// The plain pages: sign in, sign up, forgot password, my projects, account & plans, pricing, help, supplier guide, terms, privacy, 404.
// One-click entry stays: the site works without signing up. Signing up adds an email and password to this device's account, and the projects come along.
// Auth endpoints live in server/: /api/auth/signup, /login, /logout, /password. If they are missing, the page says sign-in is still being connected.
import { $, $$, esc, S, I, api, toast, fail, go, A, LG } from './core.js';
import { topbar, bindTop, footer, bindFooter, bindGo, registered, logout, refreshMe } from './shell.js';
import { OBJECTS, img } from './objects.js';
import { TYPES, GROUPS, ROWS } from './suppliers.js';
import { MorphView } from './gl/morph.js';
import { hasGL, reduced } from './gl/gl.js';

const L = (o) => (typeof o === 'string' ? o : o?.en ?? '');
const qs = (k) => new URLSearchParams(location.search).get(k) || '';
const nextPath = () => { const n = qs('next'); return /^\/[\w/-]*$/.test(n) ? n : ''; };
const when = (t) => { if (!t) return ''; const d = Date.now() - t; if (d < 6e4) return 'just now'; if (d < 36e5) return Math.round(d / 6e4) + ' min ago'; if (d < 864e5) return Math.round(d / 36e5) + ' h ago'; return new Date(t).toLocaleDateString(LG() === 'zh' ? 'zh-CN' : LG(), { month: 'short', day: 'numeric' }); };

const DEF = { login, signup, forgot, projects, account, pricing, help, guide, terms, privacy, '404': notFound };
export async function page(app, name) {
  document.body.className = 'pg-page pg-' + name;
  try { S.me = await api('/api/me'); } catch { }
  const v = (DEF[name] || notFound)();
  app.innerHTML = `${topbar(false)}<main class="pgm" id="pgm">${v.html}</main>${v.foot === false ? '' : footer()}`;
  bindTop(); bindFooter(app); bindGo($('#pgm'));
  document.title = v.title + ' · Equator Port';
  scrollTo(0, 0);
  v.bind?.($('#pgm'));
}
const head = (eb, h1, sub = '') => `<header class="pg-hd"><div class="eb">${eb}</div><h1>${h1}</h1>${sub ? `<p>${sub}</p>` : ''}</header>`;

// ───────── Sign in / sign up / forgot password ─────────
// On the right an object morphs from sketch to real (same WebGL as the home page); on phones it shrinks to a strip above the form
const ART = ['pendant', 'aiplush', 'tumbler', 'drone', 'charm', 'headset'];
function art() { return `<figure class="auth-art"><div class="gl-box" id="authgl"></div><figcaption id="authcap"></figcaption></figure>`; }
function bindArt(root) {
  const el = $('#authgl', root), cap = $('#authcap', root); if (!el) return;
  const picks = ART.map(k => OBJECTS.find(o => o.k === k)).filter(Boolean);
  const label = (o) => { cap.innerHTML = `<b>${esc(L(o.name))}</b><span>Imagined → <em>Real</em></span>`; };
  if (!hasGL()) { el.innerHTML = `<img src="${img(picks[0].k, 'real')}" alt="">`; label(picks[0]); return; }
  const mv = new MorphView(el, { lens: false, tilt: true, pad: .05, breathe: true });
  let i = 0, alive = true, busy = false;
  const show = async (first) => {
    busy = true; const o = picks[i % picks.length]; label(o);
    await mv.show(img(o.k, 'sketch'), { dur: first ? 0 : .7 });
    await new Promise(r => setTimeout(r, reduced ? 0 : 350));
    if (alive) await mv.show(img(o.k, 'real'), { dur: reduced ? 0 : 1.3 });
    busy = false;
  };
  show(true);
  const t = setInterval(() => { if (!alive || busy || document.hidden || !mv.visible) return; i++; show(false); }, 5600);
  S.leavePage = () => { alive = false; clearInterval(t); mv.dispose(); };
}
const field = (name, label, type = 'text', extra = '') => `<label class="fld"><span>${label}</span>${type === 'password'
  ? `<span class="pw"><input name="${name}" type="password" ${extra}><button type="button" class="eye" data-eye aria-label="Show password">Show</button></span>`
  : `<input name="${name}" type="${type}" ${extra}>`}<em class="fe" data-fe="${name}"></em></label>`;
// Already signed in: no form
function signedIn() {
  return `<div class="auth-card"><div class="eb">Account</div><h1>You’re signed in</h1>
    <p class="sub" data-raw>${esc(S.me?.user?.email || '')}</p>
    <div class="row"><button class="b" data-go="/projects">My projects</button><button class="b gh" data-logout>Sign out</button></div></div>`;
}
// Friendly wording for the common server error codes
const ERR = () => ({ bad_login: 'Wrong email or password', email_taken: 'This email is already registered — sign in instead', bad_email: 'That doesn’t look like an email', weak_password: 'Password needs at least 8 characters', too_many: 'Too many attempts — try again in a minute', no_org: 'Enter the company name', not_registered: 'Not signed up yet — sign up first' });
const notReady = (e) => ERR()[e?.code] ? ERR()[e.code] : e?.status === 404 || e?.status === 405
  ? 'Sign-in is still being connected on the server — use “Continue without an account” for now.'
  : (e?.message || String(e));
function bindForm(root, submit) {
  const f = $('form', root); if (!f) return;
  $$('[data-eye]', f).forEach(b => b.addEventListener('click', () => { const i = b.previousElementSibling; const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.textContent = show ? 'Hide' : 'Show'; }));
  const err = $('#ferr', f), btn = $('button[type=submit]', f);
  const setErr = (k, msg) => { const el = $(`[data-fe="${k}"]`, f); if (el) { el.textContent = msg || ''; el.closest('.fld')?.classList.toggle('bad', !!msg); } };
  f.addEventListener('input', (e) => { if (e.target.name) setErr(e.target.name, ''); err.hidden = true; });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f)); err.hidden = true;
    const bad = submit.check(v, setErr); if (bad) { $(`[name="${bad}"]`, f)?.focus(); return; }
    btn.disabled = true; btn.classList.add('going'); const was = btn.innerHTML; btn.innerHTML = `<span class="spin"></span>${submit.busy}`;
    try { await submit.run(v); }
    catch (er) { err.textContent = notReady(er); err.hidden = false; if (er.code === 'email_taken' || er.code === 'bad_email') setErr('email', notReady(er)); if (er.code === 'no_org') setErr('org', notReady(er)); if (er.code === 'weak_password') setErr('password', notReady(er)); }
    finally { btn.disabled = false; btn.classList.remove('going'); btn.innerHTML = was; }
  });
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const guestNote = () => 'One click on this device: your projects live on this device. Sign up and you can open them anywhere.';
async function afterAuth(r, msg) {
  S.me = r?.user ? r : await api('/api/me').catch(() => S.me);
  if (r?.merged) toast(`Moved ${r.merged} project(s) from this device into your account`);
  else toast(msg);
  const plan = qs('plan');
  go(nextPath() || (plan ? '/account?focus=plans' : '/projects'));
}

function login() {
  const reg = registered();
  return { title: 'Sign in', foot: false, html: `<section class="auth">${reg ? signedIn() : `<div class="auth-card">
      <div class="eb">Sign in</div><h1>Welcome back</h1>
      <p class="sub">Use the email and password you signed up with.</p>
      <form novalidate>${field('email', 'Email', 'email', 'autocomplete="email" inputmode="email" required')}${field('password', 'Password', 'password', 'autocomplete="current-password" required')}
        <p class="ferr" id="ferr" role="alert" hidden></p>
        <button class="b lg full" type="submit">Sign in</button></form>
      <div class="alt"><a href="${A('/forgot')}" data-go="/forgot">Forgot password?</a><a href="${A('/signup')}" data-go="/signup${location.search}">No account? Sign up</a></div>
      <div class="or"><span>or</span></div>
      <button class="b gh full" data-guest>Continue without an account</button>
      <p class="fine">${guestNote()}</p></div>`}${art()}</section>`,
    bind: (root) => {
      bindArt(root); $('[data-logout]', root)?.addEventListener('click', logout);
      $('[data-guest]', root)?.addEventListener('click', () => go(nextPath() || '/'));
      bindForm(root, {
        busy: 'Signing in…',
        check: (v, err) => { if (!EMAIL.test(v.email || '')) { err('email', 'That doesn’t look like an email'); return 'email'; } if (!v.password) { err('password', 'Enter your password'); return 'password'; } },
        run: async (v) => afterAuth(await api('/api/auth/login', { method: 'POST', body: { email: v.email.trim().toLowerCase(), password: v.password } }), 'Signed in'),
      });
    } };
}

function signup() {
  const reg = registered(), co = qs('kind') === 'enterprise';
  return { title: 'Sign up', foot: false, html: `<section class="auth">${reg ? signedIn() : `<div class="auth-card">
      <div class="eb">Sign up</div><h1>Pick up on any device</h1>
      <p class="sub">Signing up is free. Projects already on this device come with you.</p>
      <form novalidate>
        <div class="seg2" role="radiogroup" aria-label="Who it’s for">
          <label><input type="radio" name="kind" value="personal" ${co ? '' : 'checked'}><span><b>Personal</b><em>Source, order and pay in your own name</em></span></label>
          <label><input type="radio" name="kind" value="enterprise" ${co ? 'checked' : ''}><span><b>Company</b><em>Sign, pay and invoice as a company, with colleagues</em></span></label>
        </div>
        ${field('name', 'Your name', 'text', 'autocomplete="name" maxlength="30"')}
        <div class="org" ${co ? '' : 'hidden'}>${field('org', 'Company name', 'text', 'autocomplete="organization" maxlength="60"')}</div>
        ${field('email', 'Email', 'email', 'autocomplete="email" inputmode="email" required')}
        ${field('password', 'Password (8+ characters)', 'password', 'autocomplete="new-password" minlength="8" required')}
        <label class="chk"><input type="checkbox" name="agree" value="1"><span>I agree to the <a href="${A('/terms')}" target="_blank" rel="noopener">Terms</a> and <a href="${A('/privacy')}" target="_blank" rel="noopener">Privacy notice</a></span><em class="fe" data-fe="agree"></em></label>
        <p class="ferr" id="ferr" role="alert" hidden></p>
        <button class="b lg full" type="submit">Create account</button></form>
      <div class="alt"><span></span><a href="${A('/login')}" data-go="/login${location.search}">Have an account? Sign in</a></div>
      <div class="or"><span>or</span></div>
      <button class="b gh full" data-guest>Continue without an account</button>
      <p class="fine">Identity is checked only before your first payment (personal ID or company verification).</p></div>`}${art()}</section>`,
    bind: (root) => {
      bindArt(root); $('[data-logout]', root)?.addEventListener('click', logout);
      $('[data-guest]', root)?.addEventListener('click', () => go(nextPath() || '/'));
      $$('[name=kind]', root).forEach(r => r.addEventListener('change', () => { $('.org', root).hidden = r.value !== 'enterprise' || !r.checked; }));
      bindForm(root, {
        busy: 'Creating…',
        check: (v, err) => {
          if (v.kind === 'enterprise' && !String(v.org || '').trim()) { err('org', 'Enter the company name'); return 'org'; }
          if (!EMAIL.test(v.email || '')) { err('email', 'That doesn’t look like an email'); return 'email'; }
          if (String(v.password || '').length < 8) { err('password', 'At least 8 characters'); return 'password'; }
          if (!v.agree) { err('agree', 'Please accept the terms'); return 'agree'; }
        },
        run: async (v) => afterAuth(await api('/api/auth/signup', { method: 'POST', body: { email: v.email.trim().toLowerCase(), password: v.password, name: String(v.name || '').trim() || undefined, kind: v.kind, org: v.kind === 'enterprise' ? String(v.org).trim() : undefined } }), 'Account created — your projects are all here'),
      });
    } };
}

function forgot() {
  return { title: 'Forgot password', foot: false, html: `<section class="auth"><div class="auth-card">
      <div class="eb">Forgot password</div><h1>Reset your password</h1>
      <p class="sub">This local demo has no email service yet, so it can’t send a reset email.</p>
      <ul class="ul">${['Ask the Equator colleague who set you up; they’ll verify your email and reset it.',
        'Projects on this device aren’t affected — you can keep using them without signing in.'].map(x => `<li>${x}</li>`).join('')}</ul>
      <div class="row"><button class="b" data-go="/login">Back to sign in</button><button class="b gh" data-go="/">Continue without an account</button></div></div>${art()}</section>`,
    bind: bindArt };
}

// ───────── My projects ─────────
function projects() {
  const list = S.me?.projects || [], reg = registered();
  const st = (p) => p.status === 'active' ? ['ok', 'Active'] : ['dash', 'Draft'];
  const card = (p) => { const [c, t] = st(p); return `<div class="pj-w" data-st="${esc(p.status || '')}" data-t="${esc((p.title || '').toLowerCase())}"><button class="pj" data-go="/p/${esc(p.id)}">
      <span class="pj-top"><span class="c ${c}">${t}</span><span class="pj-cat">${esc(p.category_name || '')}</span></span>
      <b data-raw>${esc(p.title || 'Untitled project')}</b>
      <span class="pj-t">Updated ${when(p.updated_at)}</span>${I.chev}</button>
      <button class="pj-b" data-go="/p/${esc(p.id)}/bench" title="Open this project’s workbench: one picture + one parts table">${I.cube}<span>Workbench</span></button></div>`; };
  return { title: 'My projects', html: `<div class="pg-w">
    ${head('My projects', 'Your projects', list.length ? `${list.length} in total. Open one to pick up where you left off.` : '')}
    ${reg ? '' : `<div class="nudge"><div><b>These projects live on this device</b><span>Sign up and you can open them on any computer or phone — they all come with you.</span></div><button class="b sm" data-go="/signup?next=/projects">Sign up</button></div>`}
    <div class="pj-bar"><input class="pj-q" type="search" placeholder="Search projects" ${list.length ? '' : 'hidden'}>
      <div class="seg" role="tablist" ${list.length ? '' : 'hidden'}>${[['', 'All'], ['active', 'Active'], ['draft', 'Draft']].map(([k, t], i) => `<button data-f="${k}" class="${i ? '' : 'on'}">${t}</button>`).join('')}</div>
      <span class="sp"></span><button class="b" data-go="/">${I.plus}<span>New project</span></button></div>
    ${list.length ? `<div class="pj-grid">${list.map(card).join('')}</div><p class="empty" id="pjnone" hidden>No projects match.</p>`
      : `<div class="pj-empty"><b>No projects yet</b><p>Say a sentence, sketch, or drop a drawing — your agent gets to work.</p><button class="b" data-go="/">Start your first project</button></div>`}
    </div>`,
    bind: (root) => {
      let f = '', q = '';
      const apply = () => { let n = 0; $$('.pj-w', root).forEach(c => { const ok = (!f || c.dataset.st === f) && (!q || c.dataset.t.includes(q)); c.hidden = !ok; n += ok; }); const none = $('#pjnone', root); if (none) none.hidden = n > 0; };
      $('.pj-q', root)?.addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); apply(); });
      $$('.seg [data-f]', root).forEach(b => b.addEventListener('click', () => { f = b.dataset.f; $$('.seg [data-f]', root).forEach(x => x.classList.toggle('on', x === b)); apply(); }));
    } };
}

// ───────── Account & plans (full page; the sections below come from account.js) ─────────
function account() {
  const me = S.me || {}, u = me.user || {}, reg = registered();
  return { title: 'Account & plan', html: `<div class="pg-w">
    ${head('Account', 'Account & plan')}
    <section class="me-card">
      <div class="me-av" data-raw>${esc((u.name || 'Me').replace(/^(?:Boss|Owner)\s+/i, '').slice(0, 1) || 'Me')}</div>
      <div class="me-main">
        <label class="me-name"><span>Name</span><input data-name value="${esc((u.name || '').replace(/^(?:Boss|Owner)\s+/i, ''))}" maxlength="30" data-raw><button class="b sm gh" data-savename hidden>Save</button></label>
        <div class="me-row"><span>Sign-in email</span>${reg ? `<b data-raw>${esc(u.email || '')}</b>` : `<b class="muted">Not signed up: projects live only on this device</b><button class="b sm" data-go="/signup?next=/account">Sign up</button>`}</div>
        <div class="me-row"><span>Identity check</span><b class="${me.kyc === 'verified' ? 'ok' : 'muted'}">${me.kyc === 'verified' ? 'Verified' : 'Done once before your first payment'}</b></div>
        ${reg ? `<div class="me-acts"><button class="b sm gh" data-pw>Change password</button><button class="b sm gh" data-logout>Sign out</button></div>
        <form class="pwf" hidden novalidate>${field('old', 'Current password', 'password', 'autocomplete="current-password"')}${field('new', 'New password (8+ characters)', 'password', 'autocomplete="new-password"')}<p class="ferr" id="pwerr" role="alert" hidden></p><button class="b sm" type="submit">Save new password</button></form>` : ''}
      </div>
      <div class="me-links"><button class="lk" data-go="/projects">My projects ${I.chev}</button><button class="lk" data-go="/seller">I’m also a factory / provider ${I.chev}</button><button class="lk" data-go="/pricing">See pricing ${I.chev}</button></div>
    </section>
    <div id="accpage" class="acc-host"><div class="empty"><span class="spin"></span></div></div></div>`,
    bind: (root) => {
      $('[data-logout]', root)?.addEventListener('click', logout);
      const ni = $('[data-name]', root), sv = $('[data-savename]', root);
      ni.addEventListener('input', () => { sv.hidden = !ni.value.trim(); });
      const saveName = async () => { const v = ni.value.trim(); if (!v) return; sv.disabled = true; try { await api('/api/me/name', { method: 'POST', body: { name: v } }); toast('Saved'); sv.hidden = true; await refreshMe(); } catch (e) { fail(e); } finally { sv.disabled = false; } };
      sv.addEventListener('click', saveName); ni.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveName(); });
      const pwf = $('.pwf', root);
      $('[data-pw]', root)?.addEventListener('click', () => { pwf.hidden = !pwf.hidden; if (!pwf.hidden) $('input', pwf).focus(); });
      pwf?.addEventListener('submit', async (e) => {
        e.preventDefault(); const v = Object.fromEntries(new FormData(pwf)), er = $('#pwerr', pwf);
        if (String(v.new || '').length < 8) { er.textContent = 'New password needs 8+ characters'; er.hidden = false; return; }
        try { await api('/api/auth/password', { method: 'POST', body: { old: v.old, new: v.new } }); toast('Password changed'); pwf.reset(); pwf.hidden = true; er.hidden = true; }
        catch (x) { er.textContent = x.code === 'bad_login' ? 'Current password is wrong' : notReady(x); er.hidden = false; }
      });
      $$('[data-eye]', root).forEach(b => b.addEventListener('click', () => { const i = b.previousElementSibling; const s = i.type === 'password'; i.type = s ? 'text' : 'password'; b.textContent = s ? 'Hide' : 'Show'; }));
      import('../account.js').then(m => m.openAccount({ api, toast, onChange: refreshMe, focus: qs('focus'), page: $('#accpage', root) })).catch(e => { $('#accpage', root).innerHTML = `<div class="empty">${esc(e.message || e)}</div>`; });
    } };
}

// ───────── Pricing ─────────
function pricing() {
  return { title: 'Pricing', html: `<div class="pg-w">
    ${head('Pricing', 'Start free, upgrade when you use it a lot',
      'Signing up is free; AI usage resets every month. Buyers pay no platform fee when a deal closes.')}
    <div class="seg big" role="tablist"><button data-k="personal" class="on">Personal</button><button data-k="enterprise">Company</button></div>
    <div id="tiers" class="tiers"><div class="empty"><span class="spin"></span></div></div>
    <section class="pr-more">
      <div class="card"><div class="eb">Sellers (factories, providers)</div><p>Joining is free. A 2–3% transaction fee on the goods value (escrow settlement included) is taken from each release. No paid ranking: matching depends only on the brief and your profile.</p><button class="lk" data-go="/seller">Join as a seller ${I.chev}</button></div>
      <div class="card"><div class="eb">If you run out</div><p id="overage"></p></div>
      <div class="card"><div class="eb">Payment</div><p>Alipay, WeChat Pay, bank card, international card, bank transfer. The local demo charges nothing.</p></div>
    </section></div>`,
    bind: async (root) => {
      let A_ = null; try { A_ = await api('/api/account'); } catch (e) { $('#tiers', root).innerHTML = `<div class="empty">${esc(e.message || e)}</div>`; return; }
      const cat = A_.catalog, per = cat.per_project || 700000;
      const UN = { 'month': 'mo', 'year': 'yr', 'once': 'one-off' };
      const money = (p, unit_, { from, annual } = {}) => { const unit = UN[unit_] || unit_; if (!p || (!p.CNY && !p.USD)) return `<b class="pz">$0</b><span class="pu">/ ${unit}</span>`; const main = `$${Number(p.USD).toLocaleString('en-US')}`; return `<b class="pz">${main}${from ? `<i>+</i>` : ''}</b><span class="pu">/ ${unit}${annual ? ', billed yearly' : ''}</span>`; };
      const tier = (t, kind) => { const paid = !!(t.price?.CNY || t.price?.USD);
        return `<div class="tier ${paid ? '' : 'free'}"><div class="tn">${esc(t.name)}</div><div class="tp">${money(t.price, t.unit, t)}</div>
          <ul>${t.tokens ? `<li>Monthly <b class="mono">${(t.tokens / 1e6) + 'M'}</b> token — about <b class="mono">${Math.round(t.tokens / per)}</b> simple projects</li>` : ''}${t.seats ? `<li><b class="mono">${t.seats}</b> ${t.seats > 1 ? 'seats' : 'seat'}${t.seat_price ? ` · extra seat ${'$' + t.seat_price.USD}` : ''}</li>` : ''}${t.includes ? `<li>${esc(t.includes)}</li>` : ''}${t.note ? `<li>${esc(t.note)}</li>` : ''}</ul>
          <button class="b ${paid ? '' : 'gh'} full" data-plan="${esc(t.id || '')}" data-kind="${kind}" data-paid="${paid ? 1 : ''}">${paid ? 'Choose plan' : 'Start free'}</button></div>`; };
      const draw = (kind) => {
        const c = cat[kind];
        const extra = [c.byo && { ...c.byo, id: kind + '_byo' }, c.local && { ...c.local, id: 'local' }].filter(Boolean);
        $('#tiers', root).innerHTML = c.tiers.map(t => tier(t, kind)).join('') + extra.map(t => tier(t, kind)).join('');
        $$('[data-plan]', root).forEach(b => b.addEventListener('click', () => {
          if (!b.dataset.paid) return go('/');
          if (b.dataset.plan === 'local') return go('/help#private');
          if (!registered()) return go(`/signup?plan=${b.dataset.plan}${b.dataset.kind === 'enterprise' ? '&kind=enterprise' : ''}`);
          go('/account?focus=' + (/_byo$/.test(b.dataset.plan) ? 'byo' : 'plans'));
        }));
      };
      $('#overage', root).textContent = 'Usage depends on complexity: in a 2 Dec test, one plush blind-box order took about 2M tokens from first sentence to the deal room. ' + `Pay as you go: ¥${cat.overage.CNY} ($${cat.overage.USD}) per million tokens — or connect your own AI and pay only the platform fee, with unlimited projects.`;
      draw('personal');
      $$('.seg.big [data-k]', root).forEach(b => b.addEventListener('click', () => { $$('.seg.big [data-k]', root).forEach(x => x.classList.toggle('on', x === b)); draw(b.dataset.k); }));
    } };
}

// ───────── Help ─────────
const FLOW = [
  ['Say it', 'A sentence, a sketch or a drawing.'],
  ['Complete the brief', 'Your agent turns it into a brief factories understand; every line has a source, and you tick it.'],
  ['Source', 'The network is screened, with a reason for every pass or fail; nothing is sent until you decide.'],
  ['Compare & negotiate', 'Quotes side by side; your agent talks directly to theirs, with translations.'],
  ['Sign, pay, deliver', 'Nothing is booked until you and the factory both sign the PO / PI. The deposit goes to the factory the day it lands; the balance goes into escrow after inspection and is released 5 business days after the B/L check unless you object.'],
];
const FAQ = [
  ['demo', 'Is this a demo or the real thing?', 'This is a local demo: the factories and providers in the network are test data, each answered by its own agent; escrow is a simulated ledger and no real money moves. The brief, sourcing, decision and escrow flow is the same as the real version.'],
  ['money', 'How does the money move?', 'Funds sit with a licensed escrow institution; the platform only sends instructions under the PO / PI you signed, and the AI cannot move money. Deposit: you pay once both sides sign, and it goes to the factory the day it lands — no escrow. Balance: you pay it into escrow once inspection passes. The inspection report comes straight from the inspection company and the B/L copy is checked with the carrier; once both are in, a 5-business-day objection period starts. If you don’t stop it, the balance is released to the factory under the PO, and the factory telex-releases within 2 business days. To stop a payout, say which item is wrong; it goes to a re-check. If the factory changes its bank account, automatic release is switched off for that order and every payout needs your click. The local demo uses a simulated ledger; one business day runs as 60 seconds.'],
  ['ai', 'Can the agent order or pay without me?', 'No. Sending RFQs, ordering, signing the PO / PI and paying all need your own click; payouts follow only the conditions you signed, and you can stop one at any time during the objection period. The agent can only prepare, ask, compare and negotiate.'],
  ['budget', 'Will factories see my budget or target price?', 'No. Lines marked “platform only” in the brief (budget, target price, who decides) never go into the RFQ pack, and those numbers are masked in anything sent to factories.'],
  ['pick', 'How are factories chosen?', 'The network is screened by category, MOQ, lead time and thresholds, with a reason for each; the agent picks a few and asks you, and nothing is sent until you decide. The Sourcing section of a project shows the whole process.'],
  ['what', 'What can I make?', 'Hardware, toys, apparel, jewellery, housewares — anything that can be broken down into who to sign with. Complex products (robots, laptops) mean an ODM plus key parts; simple ones (plush, jackets) mean one factory doing everything.'],
  ['guest', 'Can I use it without signing up?', 'Yes. Opening the site gives this device an account you can use right away. Signing up just adds an email and password so you can open your projects on any device.'],
  ['price', 'Does it cost anything?', 'The free plan includes a monthly AI allowance for a few projects; upgrade when you use it a lot, or connect your own AI and pay only the platform fee. Buyers pay no platform fee on deals.'],
  ['private', 'Where is my data kept?', 'By default in the Equator cloud. If drawings, formulas or BOMs can’t leave your company, deploy privately: the whole system runs on your servers with your internal models, and only RFQs, orders and payment instructions to factories leave — each one logged.'],
  ['seller', 'I’m a factory or provider — how do I get orders?', 'Go to “I’m a seller”: upload your business licence, set what your agent may quote and your floor price, and buyers’ agents can find you.'],
  ['human', 'Stuck — who can help?', 'Inside a project, tap “Find a human” and an Equator sourcing advisor takes over — factory visits, inspection, negotiation, logistics.'],
];
function help() {
  return { title: 'Help', html: `<div class="pg-w">
    ${head('Help', 'How Equator Port works', 'Five steps from one sentence to the thing in your hands. You see every step, and anything that moves money or goes out needs your click.')}
    <ol class="flow5">${FLOW.map(([h, p], i) => `<li><span class="n mono">${String(i + 1).padStart(2, '0')}</span><b>${h}</b><p>${p}</p></li>`).join('')}</ol>
    <section class="faq"><h2>Questions</h2>${FAQ.map(([id, q, a]) => `<details id="${id}"><summary>${q}${I.chev}</summary><p>${a}</p></details>`).join('')}</section>
    <section class="help-more"><div class="card"><b>Unfamiliar terms</b><p>Terms with a dotted underline explain themselves on hover or tap.</p><button class="b sm gh" data-gloss>Open the glossary</button></div>
      <div class="card"><b>What to look for in each kind of factory</b><p>Processes, certifications, MOQ and lead times, clusters, and what we check for you.</p><button class="b sm gh" data-go="/guide">Supplier guide</button></div></section></div>`,
    bind: (root) => {
      const h = location.hash.slice(1); if (h) { const d = $('#' + CSS.escape(h), root); if (d) { d.open = true; setTimeout(() => d.scrollIntoView({ block: 'center' }), 60); } }
      $('[data-gloss]', root)?.addEventListener('click', () => import('./terms.js').then(m => m.glossary?.()).catch(fail));
    } };
}

// ───────── Supplier guide (full page): each kind of supplier and what it is used for ─────────
function guide() {
  const uses = {}; for (const o of OBJECTS) for (const d of o.deals) (uses[d.t] ||= new Set()).add(o);
  const body = (q) => { const ql = q.trim().toLowerCase();
    return GROUPS.map(([g, keys]) => { const ks = keys.filter(k => !ql || (JSON.stringify(TYPES[k]) + [...(uses[k] || [])].map(o => JSON.stringify(o.name)).join('')).toLowerCase().includes(ql)); if (!ks.length) return '';
      return `<section class="gg"><h2>${esc(L(g))}</h2><div class="gcards">${ks.map(k => { const t = TYPES[k], us = [...(uses[k] || [])];
        return `<article class="gcard" id="t-${k}"><h3>${esc(L(t.n))}</h3><p class="gp">${esc(L(t.p))}</p><dl class="sup">${ROWS.filter(([f]) => f !== 'p').map(([f, lab]) => `<div><dt>${esc(L(lab))}</dt><dd>${esc(L(t[f]))}</dd></div>`).join('')}</dl>
          ${us.length ? `<div class="guse"><span>Products that use it</span>${us.map(o => `<i>${esc(L(o.name))}</i>`).join('')}</div>` : ''}</article>`; }).join('')}</div></section>`; }).join('') || `<div class="empty">Nothing matches</div>`; };
  return { title: 'Supplier guide', html: `<div class="pg-w">
    ${head('Supplier guide', 'For each part, what kind of factory', `${Object.keys(TYPES).length} kinds of factories and providers: processes, certifications, MOQ and lead time, clusters, and what we check for you. MOQs and lead times are typical industry ranges; quotes decide.`)}
    <input class="pj-q gq2" type="search" placeholder="Search: PCBA, moulding, battery, fabric, tumbler…">
    <div id="glist">${body('')}</div></div>`,
    bind: (root) => {
      const i = $('.gq2', root); i.addEventListener('input', () => { $('#glist', root).innerHTML = body(i.value); });
      const h = location.hash.slice(1); if (h) setTimeout(() => $('#t-' + CSS.escape(h), root)?.scrollIntoView({ block: 'start' }), 60);
    } };
}

// ───────── Terms / privacy (draft) ─────────
const DRAFT = () => `<div class="draft">Demo draft: lawyers will finalise this before launch, and it is not a contract yet. It describes how the system works today; items marked “to be decided” are not settled.</div>`;
const legal = (title, sec) => `<div class="pg-w narrow">${head('Legal', title)}${DRAFT()}<div class="legal">${sec.map(([h, p], i) => `<section><h2><span class="mono">${i + 1}</span>${h}</h2><p>${p}</p></section>`).join('')}</div></div>`;
function terms() {
  return { title: 'Terms of service', html: legal('Terms of service', [
    ['What the service is', 'Equator Port helps you turn what you want into a brief, find factories, compare, negotiate, order and pay through escrow. Factories and providers are independent third parties; the sales contract is between you and them.'],
    ['Your account', 'Opening the site gives this device an account; after signing up you sign in with email and password. You’re responsible for actions under your account; don’t share it.'],
    ['What the agent can and cannot do', 'Your agent can prepare the brief, ask for quotes, compare and negotiate. Sending RFQs, ordering, signing and paying need your own click; it cannot do them itself, and payouts follow only the conditions you signed.'],
    ['Money and escrow', 'Funds sit with a licensed escrow institution; the platform only issues collection, payment and release instructions under the PO / PI you signed. Signing the PO / PI authorises its payout conditions in advance: the deposit goes to the seller the day it lands; the balance goes into escrow after inspection and is released automatically once the inspection report and B/L check are in and a 5-business-day objection period has passed. During that period you can stop a payout and send it to a re-check. A seller changing its bank account needs both signatures and independent verification, and automatic release stops for that order. In this local demo escrow is a simulated ledger and no real money moves.'],
    ['AI-generated content', 'Renders, 3D models, spec sheets and inferred brief lines are marked “AI” and count only once you confirm them; factories produce from what you confirmed.'],
    ['Your designs and files', 'Drawings and designs you upload remain yours. We use them to run your order; factories receive only the RFQ pack you approved. Any other use, such as model training, is to be decided before launch.'],
    ['What we don’t handle', 'Illegal, infringing (counterfeits, unlicensed IP) and restricted goods are not accepted.'],
    ['Responsibility', 'The platform checks factory credentials and helps with inspection but does not guarantee product quality on a factory’s behalf; disputes follow the escrow rules and your contract. Exact terms to be decided before launch.'],
    ['Fees', 'As on the pricing page. Buyers pay no platform fee on a deal; sellers pay a transaction fee on the goods value.'],
  ]) };
}
function privacy() {
  return { title: 'Privacy notice', html: legal('Privacy notice', [
    ['What we keep', 'Your account (name, email, a hashed password), your conversations and files, briefs, orders and escrow records, and one sign-in cookie on this device.'],
    ['Who sees what', 'Only the RFQ pack (the shareable part of the brief and drafts you confirmed) goes to factories you approved. Budget, target price and who decides stay on the platform and are masked in anything sent to factories.'],
    ['AI models', 'Your conversation is sent to the model you use (Equator’s plan or your own AI) to run your order. A private deployment uses only your own models.'],
    ['Cookies', 'We use a single sign-in cookie to remember your account; no advertising trackers.'],
    ['How long', 'As long as your account exists. How soon data is cleared after you delete it, and what must be kept by law (such as orders and payment records), is to be decided before launch.'],
    ['Your rights', 'You can view, export, correct and delete your data; for now ask through “Find a human” in a project — a self-service option is planned before launch.'],
  ]) };
}

function notFound() {
  return { title: 'Page not found', html: `<div class="pg-w nf">
    <div class="nf-n mono">404</div><h1>This page doesn’t exist</h1><p>The link may be wrong, or the page has moved.</p>
    <div class="row"><button class="b" data-go="/">Home</button><button class="b gh" data-go="/projects">My projects</button><button class="b gh" data-go="/help">Help</button></div></div>` };
}
