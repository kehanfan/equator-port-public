// Account & plans: three separate choices: (1) whose name you use it under (personal / company), (2) whose AI (an Equator plan / your own), (3) where the system and data live (Equator Cloud / self-hosted).
// The top offers "which of these is you": five common situations, each a preset combination. Text, prices and plans come from server/plans.json.
// Backend: server/accounts.js. Loaded on demand (imported when a [data-account] is clicked).

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Numbers: K / M with thousands separators
const tok = (n) => { n = Number(n || 0); return n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n); };
const num = (n) => Number(n).toLocaleString('en-US');
const when = (t) => t ? new Date(t).toLocaleString('en-GB', { hour12: false, month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const KIND = { rfq: 'RFQ', message: 'Message', model: 'AI call', image: 'Images' };
const DEPLOY = { cloud: 'Equator Cloud', local: 'Self-hosted' };

// Prices in USD; 0 = free
function money(p, unit, { from = false, annual = false } = {}) {
  if (!p) return 'Price TBD';
  if (!p.CNY && !p.USD) return 'Free';
  return `$${num(p.USD)}${from ? '<i class="from"> +</i>' : ''}<small> / ${unit}${annual ? ', billed yearly' : ''}</small>`;
}
const tierName = (id) => [...(A.catalog.personal.tiers), ...(A.catalog.enterprise.tiers), ...(A.model.tiers)].find(t => t.id === id)?.name || '';

let A = null, EG = [], deps = null, U = {};
// Full-page version (/account): d.page is the container; without it this is a dialog (#modal)
let HOST = null;
const root = () => HOST || $('#modal');
// co: the plan being activated (payment method, invoice); done: the bill just created
const fresh = () => ({ orgEdit: false, showLocal: false, form: null, test: null, busy: '', pick: '', after: '', prices: false, co: null, done: null });

export async function openAccount(d) {
  deps = d; U = fresh(); HOST = d.page || null;
  [A, EG] = await Promise.all([deps.api('/api/account'), deps.api('/api/account/egress').then(r => r.rows).catch(() => [])]);
  // Coming from elsewhere jumps straight there: data-account="byo" (your own AI) / "plans"
  if (d.focus === 'byo' && A.model.mode !== 'byo') U.pick = 'byo';
  render();
  if (d.focus === 'byo') goto('[data-f="key"]'); else if (d.focus === 'plans') goto('#acc-ai');
}
function close() { if (HOST) { deps?.onChange?.(); return; } $('#modal').innerHTML = ''; deps?.onChange?.(); }
async function call(path, body, busy) {
  U.busy = busy; render();
  try {
    const r = await deps.api(path, { method: 'POST', body });
    if (r.account) { A = r.account; U.test = r.test || null; } else A = r;
    EG = await deps.api('/api/account/egress').then(r => r.rows).catch(() => EG);
    return r;
  } catch (e) { deps.toast(e.message || String(e), true); return null; }
  finally { U.busy = ''; render(); }
}
const goto = (sel) => setTimeout(() => $(sel, root())?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 30);

// ───── 0 Which of these is you ─────
const isNow = (p) => A.identity.kind === p.kind && A.model.mode === p.mode && (!p.tier || A.model.tier === p.tier) && A.data.residency === p.deploy;
function comboText(p) {
  const ai = p.mode === 'byo' ? 'Use your own AI' : `Equator AI · ${tierName(p.tier)}`;
  return [A.kinds[p.kind].label, ai, DEPLOY[p.deploy]];
}
function secPresets() {
  const c = A.catalog;
  return `<section class="acc-sec acc-guide"><div class="acc-h"><span class="n">?</span><div><h4>Not sure? Start with which case you are</h4><span class="tiny muted">Tap “Use this” and all three below are set; you can change each later</span></div></div>
    <ul class="acc-pre">${c.presets.map(p => { const now = isNow(p), local = p.deploy === 'local' && A.edition !== 'local';
      return `<li class="${now ? 'on' : ''}"><div class="acc-pq"><b>${esc(p.situation)}</b>
          <span class="acc-chips">${comboText(p).map(x => `<span>${esc(x)}</span>`).join('<i>·</i>')}</span>
          <span class="tiny muted">${esc(p.why)}</span></div>
        ${now ? '<span class="c ac">Current</span>' : `<button class="b sm ${local ? 'gh' : ''}" data-preset="${p.id}" ${U.busy ? 'disabled' : ''}>${local ? 'How to deploy' : 'Use this'}</button>`}</li>`; }).join('')}</ul>
    <p class="tiny muted acc-no">${c.not_offered.map(esc).join('<br>')}</p></section>`;
}

// ───── 1 Whose name ─────
function secWho() {
  const id = A.identity, local = A.edition === 'local';
  const card = (k) => {
    const on = id.kind === k, t = A.kinds[k], dis = local && k === 'personal';
    const org = k === 'enterprise' && (U.orgEdit || (on && !id.org))
      ? `<div class="acc-org"><input data-org placeholder="Company name" value="${esc(id.org)}" maxlength="60"><button class="b sm ac" data-org-ok ${U.busy ? 'disabled' : ''}>OK</button></div>`
      : k === 'enterprise' && on ? `<div class="acc-org-v"><b>${esc(id.org)}</b><button class="lk" data-org-edit>Change company name</button></div>` : '';
    return `<div class="acc-opt ${on ? 'on' : ''} ${dis ? 'dis' : ''}" ${dis ? '' : `data-kind="${k}"`} role="button" tabindex="${dis ? -1 : 0}" aria-pressed="${on}">
      <div class="acc-ot"><i class="rd"></i><b>${esc(t.label)}</b>${on ? '<span class="c ac">Current</span>' : ''}</div>
      <p>${esc(t.desc)}</p>
      <dl class="acc-dl"><dt>For</dt><dd>${esc(t.fit)}</dd><dt>Sign in</dt><dd>${esc(t.login)}</dd><dt>Payment</dt><dd>${esc(t.pay)}${on && A.verify?.status === 'verified' ? ` <span class="c ok">${A.verify.kind === 'company' ? 'Company verified' : 'ID verified'}(demo)</span>` : ''}</dd></dl>
      ${on && k === 'personal' && !local && A.model.tier !== 'p_trial' && A.model.tiers.some(x => x.id === A.model.tier && paidOf(x)) ? '<p class="tiny muted">After switching to a company, the plan must be reactivated for the company.</p>' : ''}
      ${dis ? '<p class="tiny muted">Self-hosting is for companies only</p>' : ''}${org}</div>`;
  };
  return `<section class="acc-sec" id="acc-who"><div class="acc-h"><span class="n">1</span><div><h4>In whose name</h4><span class="tiny muted">Decides who signs, who pays and how many people use it; nothing to do with which AI</span></div></div>
    <div class="acc-opts two">${card('personal')}${card('enterprise')}</div>
    <p class="tiny muted acc-seller">A factory or service provider who wants buyers’ RFQs?<a class="lk" href="/seller">Join as a seller →</a></p></section>`;
}

// ───── 2 Whose AI ─────
const STATUS = {
  quota: ['bad', 'This month’s AI allowance is used up, so your agent has paused. Upgrade the plan or connect your own AI and it carries on at once.'],
  unset: ['warn', ''],
  byo_err: ['bad', 'Your AI didn’t connect last time, so your agent has paused (it did not switch to Equator AI). Check the address and API key, then test again.'],
  untested: ['warn', 'Your AI hasn’t been tested — tap “Test again”.'],
};
function secModel() {
  const m = A.model, mode = U.pick || m.mode, st = STATUS[m.status];
  const banner = st ? `<div class="acc-banner ${st[0]}">${esc(st[1] || m.why + '. Connect your AI below.')}</div>`
    : U.pick === 'byo' && m.mode === 'platform' ? '<div class="acc-banner warn">Fill in the address and API key below; it switches over only once the test passes. Until then your agent keeps using Equator AI.</div>' : '';
  const opt = (k, title, body, dis) => `<div class="acc-opt ${mode === k ? 'on' : ''} ${dis ? 'dis' : ''}" ${dis ? '' : `data-mode="${k}"`} role="button" tabindex="${dis ? -1 : 0}" aria-pressed="${mode === k}">
    <div class="acc-ot"><i class="rd"></i><b>${title}</b>${m.mode === k ? '<span class="c ac">Current</span>' : ''}</div><p>${body}</p>${dis ? `<p class="tiny muted">${dis}</p>` : ''}</div>`;
  return `<section class="acc-sec" id="acc-ai"><div class="acc-h"><span class="n">2</span><div><h4>Whose AI</h4><span class="tiny muted">Decides how AI costs are paid; nothing to do with whose name</span></div></div>
    ${banner}
    <div class="acc-opts two">
      ${opt('platform', 'Use Equator AI', 'Nothing to set up. Monthly plan with some AI usage included; upgrade when it runs out, or switch to your own AI.', A.platform_allowed ? '' : 'Off by default when self-hosted: data would leave the company')}
      ${opt('byo', 'Connect your own AI', `Use your own AI account or your company’s internal model. AI costs go on your own account; we only charge a platform fee, unlimited projects. If your AI can’t be reached the system stops and tells you — it never falls back to Equator AI.`)}
    </div>
    ${mode === 'platform' ? platformBlock() : byoBlock()}</section>`;
}
function platformBlock() {
  const u = A.usage, m = A.model, used = (u.platform.tokens / u.per_project);
  return `<div class="acc-meter">
      <div class="acc-mt"><span>AI usage this month: about <b>${!used ? 0 : used < 10 ? used.toFixed(1) : Math.round(used)}</b> projects${u.unlimited ? ' · unlimited' : ` / plan includes about ${Math.round(u.allowance / u.per_project)} `}</span><span class="tiny muted">${tok(u.platform.tokens)} token · ${u.platform.calls} </span></div>
      ${u.unlimited ? '<div class="tiny muted">This account predates the account feature and counts as an internal demo — unlimited. New accounts start on Free.</div>'
        : `<div class="acc-bar ${u.pct >= 100 ? 'full' : u.pct >= 80 ? 'hi' : ''}"><i style="width:${Math.max(u.pct, u.platform.tokens ? 1 : 0)}%"></i></div>
      <div class="tiny muted">“One project” is measured at about ${tok(u.per_project)} tokens; complex hardware projects use more.${A.quota_on ? '' : 'This is a test server; limits are not enforced.'}</div>`}
    </div>
    <div class="acc-tiers">${m.tiers.map(t => `<button class="acc-tier ${m.tier === t.id ? 'on' : ''}" data-tier="${t.id}" ${U.busy ? 'disabled' : ''}>
      <span class="tn">${esc(t.name)}${m.tier === t.id ? ' <span class="c ac">Current</span>' : ''}</span>
      <span class="pr">${money(t.price, t.unit, { annual: t.annual })}</span>
      <span>${t.unlimited ? 'Unlimited AI usage' : `About <b>${t.projects}</b> projects of AI per month`}</span>
      <span>${t.seats ? `Seats ${t.seats}${t.seat_price ? `, each extra person $${t.seat_price.USD} / month` : ''}` : ''}</span>
      ${t.overage ? `<span>Top-up when used up: $${A.catalog.overage.USD} / 1M tokens</span>` : ''}
      <span class="tiny muted">${esc(t.note)}</span></button>`).join('')}</div>
    <p class="tiny muted acc-foot">Paid plans first confirm payment method and invoice. This is a demo: nothing is charged, but bills are recorded.</p>
    ${billsBlock()}`;
}
function formOf() {
  if (U.form) return U.form;
  const b = A.model.byo, P = A.model.providers;
  const first = b?.provider || (A.edition === 'local' ? 'local' : 'qwen');
  const p = P[first] || {};
  return (U.form = { provider: first, base: b?.base || p.base || '', model: b?.model || p.model || '', vision: b ? b.vision : p.vision || '', key: '' });
}
function byoBlock() {
  const b = A.model.byo, P = A.model.providers, f = formOf(), pv = P[f.provider] || {}, u = A.usage, bp = A.model.byo_plan;
  const t = U.test, ok = b?.ok;
  const chk = (yes, label, no) => `<li class="${yes === true ? 'ok' : yes === false ? 'bad' : 'dash'}"><i>${yes === true ? '✓' : yes === false ? '✕' : '–'}</i>${yes === false && no ? no : label}</li>`;
  const tested = b?.tested_at ? `<ul class="acc-chk">
      ${chk(t ? t.chat : !!(b.ok || b.tools_ok || /^(?:Can chat|Chat OK)/i.test(b.note || '')), 'Connected, API key OK', 'Can’t connect, or wrong API key')}
      ${chk(b.tools_ok, 'Can call tools (needed to send RFQs and decision cards)', 'Can’t call tools: the agent can’t use this model')}
      ${chk(b.vision ? b.vision_ok : null, b.vision ? 'Can read images' : 'No vision model: images are read with on-device OCR only', 'Vision model unavailable: images use on-device OCR only')}
    </ul>${b.note ? `<p class="tiny acc-note">${esc(b.note)}</p>` : ''}<p class="tiny muted">Last test:${when(b.tested_at)}${t?.secs ? ` · took ${t.secs.toFixed(1)} s` : ''}</p>` : '';
  return `${bp ? `<div class="acc-meter slim"><div class="acc-mt"><span>${esc(bp.name)}: <b class="pr">${money(bp.price, bp.unit)}</b></span><span class="tiny muted">${bp.seats ? `Seats ${bp.seats}${bp.seat_price ? `, each extra person $${bp.seat_price.USD} / month` : ''} · ` : ''}${esc(bp.note)}</span></div></div>` : ''}
    <div class="acc-form">
      <label><span>AI provider</span><select data-f="provider">${Object.entries(P).map(([k, v]) => `<option value="${k}" ${f.provider === k ? 'selected' : ''} ${v.usable ? '' : 'disabled'}>${esc(v.name)}${v.usable ? '' : '(self-hosted only)'}</option>`).join('')}</select></label>
      <label><span>API base URL</span><input data-f="base" value="${esc(f.base)}" placeholder="https://…/v1" spellcheck="false" autocomplete="off"></label>
      <label><span>Model name</span><input data-f="model" value="${esc(f.model)}" placeholder="${f.provider === 'local' ? 'e.g. qwen3:32b' : 'The model name in your account'}" spellcheck="false" autocomplete="off"></label>
      <label><span>Vision model <em>optional</em></span><input data-f="vision" value="${esc(f.vision)}" placeholder="Leave empty: images in files use on-device OCR only" spellcheck="false" autocomplete="off"></label>
      <label class="full"><span>API Key${pv.nokey ? ' <em>Internal models may leave this empty</em>' : ''}</span><input type="password" data-f="key" value="${esc(f.key)}" autocomplete="new-password" spellcheck="false"
        placeholder="${b?.has_key && b.provider === f.provider ? `Saved (ending ${esc(b.key_tail)}); leave empty to keep it` : pv.nokey ? '' : 'Paste your API key'}"></label>
      <div class="acc-row full"><button class="b ac" data-save ${U.busy ? 'disabled' : ''}>${U.busy === 'save' ? 'Testing…' : 'Save & test'}</button>
        ${b ? `<button class="b gh" data-test ${U.busy ? 'disabled' : ''}>${U.busy === 'test' ? 'Testing…' : 'Test again'}</button><button class="b gh" data-del ${U.busy ? 'disabled' : ''}>Delete</button>` : ''}
        ${b ? `<span class="c ${ok ? 'ok' : b.tested_at ? 'bad' : 'warn'}">${ok ? 'Connected' : b.tested_at ? 'Not connected' : 'Not tested'}</span>` : ''}</div>
    </div>
    ${tested}
    ${b?.ok && A.model.mode !== 'byo' && needByoCheckout() ? `<div class="acc-banner ok">Your AI passed the test. Activate “${esc(bp.name)}” (${money(bp.price, bp.unit)}) and the agent switches to it.<button class="b sm ac" data-co-byo ${U.busy ? 'disabled' : ''}>Activate</button></div>` : ''}
    <div class="acc-meter slim"><div class="acc-mt"><span>Your AI this month:<b>${u.byo.calls}</b> calls · ${tok(u.byo.tokens)} token</span><span class="tiny muted">Billed on your own AI account</span></div></div>
    <p class="tiny muted acc-foot">The API key is stored encrypted on${A.edition === 'local' ? 'your own servers' : ' Equator’s servers'}; only the ending is shown. Saving runs a test first: it switches over only if it connects and can call tools.${A.allow_private ? '' : 'The cloud edition can’t reach internal addresses; for internal models choose self-hosting.'}</p>
    ${billsBlock()}`;
}

// ───── 3 Where the system and data live ─────
function secData() {
  const d = A.data, local = A.edition === 'local', lp = A.catalog.enterprise.local, personal = A.identity.kind === 'personal';
  const list = (xs) => `<ul class="acc-li">${xs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  const where = `<div class="acc-where"><div><span class="eb">Stays in the company</span>${list(d.stays)}</div><div><span class="eb">Leaves the company (every item logged)</span>${list(d.leaves)}</div></div>`;
  const priceBox = `<div class="acc-lp"><div><span class="eb">Pricing</span><b class="pr">${money(lp.price, lp.unit, { from: lp.from })}</b><span class="tiny muted">includes ${esc(lp.includes)}; each extra person $${num(lp.seat_price.USD)} / year</span></div>
      <div><span class="eb">Optional</span>${lp.addons.map(a => `<span class="tiny">${esc(a.name)}: <b>${money(a.price, a.unit, { from: a.from })}</b></span>`).join('')}</div></div>`;
  const opts = local ? `<div class="acc-banner ok">You are on<b>Self-hosted</b>: the system, database, files and API keys are all on your own servers (<code>${esc(d.dir)}</code>).</div>${where}`
    : `<div class="acc-opts two">
        <div class="acc-opt ${!U.showLocal ? 'on' : ''}" data-res="cloud" role="button" tabindex="0"><div class="acc-ot"><i class="rd"></i><b>Equator Cloud</b><span class="c ac">Current</span></div>
          <p>Open the web page and go, on phone or computer. Data is stored on Equator’s servers, separately per account.</p><p class="tiny muted">For people and companies; no extra charge.</p></div>
        <div class="acc-opt ${U.showLocal ? 'on' : ''}" data-res="local" role="button" tabindex="0"><div class="acc-ot"><i class="rd"></i><b>Self-hosted</b><span class="c">Companies only</span></div>
          <p>The whole system runs on your own servers or intranet. Drawings, formulas, chats and API keys stay in the company; only RFQs and messages to factories, orders and payment instructions leave.</p></div>
      </div>
      ${U.showLocal ? `<div class="acc-local">${personal ? '<div class="acc-banner warn">Self-hosting is for companies. To use it, choose “Company” in step 1 above.</div>' : ''}${where}${priceBox}
        <div class="acc-steps"><span class="eb">How to deploy (for your engineers)</span>
          <ol><li>Put the system on your server (Node 22, no third-party packages).</li>
            <li>Start:<code>AGENT_EDITION=local AGENT_ORG="Company name" npm start</code></li>
            <li>Open it and connect your model under “Whose AI” (internal Ollama or vLLM work). Equator AI and image generation are off by default.</li></ol>
          <p class="tiny muted">Not done yet: moving cloud projects to self-hosting, a proper installer, and the gateway to the Equator factory network (factory agents are simulated on the same machine for now).</p></div></div>` : ''}`;
  const byKind = d.egress.by_kind || {};
  const eg = `<div class="acc-eg"><div class="acc-egh"><div><b>Outbound log</b><span class="tiny muted"> Everything that left your side: where to, how big, a summary</span></div>
      <a class="b sm gh" href="/api/account/egress?csv=1" download>Export CSV</a></div>
    <div class="acc-egk">${Object.keys(KIND).map(k => `<span><b>${byKind[k] || 0}</b> ${KIND[k]}</span>`).join('')}<span><b>${(d.egress.bytes / 1024).toFixed(1)}</b> KB</span></div>
    ${EG.length ? `<div class="acc-egt"><table><thead><tr><th>Date & time</th><th>Type</th><th>Destination</th><th>Content</th></tr></thead><tbody>${EG.slice(0, 14).map(r => `<tr><td class="nw">${when(r.created_at)}</td><td class="nw">${KIND[r.kind] || esc(r.kind)}</td><td>${esc(r.dest)}</td><td class="sm">${esc(r.summary)}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="tiny muted">Nothing has left yet. Each RFQ and AI call will be logged here.</p>'}</div>`;
  return `<section class="acc-sec" id="acc-data"><div class="acc-h"><span class="n">3</span><div><h4>Where the system and data live</h4><span class="tiny muted">Same features either way; the only difference is whose servers hold the data</span></div></div>${opts}${eg}</section>`;
}

// ───── All prices ─────
function secPrices() {
  const c = A.catalog, o = c.overage;
  const row = (name, price, inc, extra) => `<tr><td><b>${esc(name)}</b></td><td class="pr">${price}</td><td>${inc}</td><td>${extra}</td></tr>`;
  const tierRows = (tiers) => tiers.map(t => row(t.name, money(t.price, t.unit, { annual: t.annual }), `About ${Math.round(t.tokens / c.per_project)} projects · seats ${t.seats}`, t.overage ? `¥${o.CNY} / 1M tokens${t.seat_price ? `; each extra person $${t.seat_price.USD} / month` : ''}` : '—')).join('');
  const byoRow = (bp) => row(bp.name, money(bp.price, bp.unit), `Unlimited projects · seats ${bp.seats}`, bp.seat_price ? `Each extra person $${bp.seat_price.USD} / month` : '—');
  const lp = c.enterprise.local;
  return `<section class="acc-sec"><details class="acc-pt" ${U.prices ? 'open' : ''}><summary data-prices><h4>All prices</h4><span class="tiny muted">Prices in USD; you pay no platform fee on deals — the seller pays the deal fee</span></summary>
    <div class="acc-egt"><table><thead><tr><th>Plan</th><th>Pricing</th><th>includes</th><th>Top-up / extra seats</th></tr></thead><tbody>
      <tr class="g"><td colspan="4">Personal · Equator AI</td></tr>${tierRows(c.personal.tiers)}
      <tr class="g"><td colspan="4">Personal · own AI</td></tr>${byoRow(c.personal.byo)}
      <tr class="g"><td colspan="4">Company · Equator AI</td></tr>${tierRows(c.enterprise.tiers)}
      <tr class="g"><td colspan="4">Company · own AI</td></tr>${byoRow(c.enterprise.byo)}
      <tr class="g"><td colspan="4">Company · self-hosted</td></tr>${row(lp.name, money(lp.price, lp.unit, { from: lp.from }), esc(lp.includes), `Each extra person $${num(lp.seat_price.USD)} / year`)}
      ${lp.addons.map(a => row('\u00a0\u00a0' + a.name, money(a.price, a.unit, { from: a.from }), 'Add-on', '—')).join('')}
    </tbody></table></div></details></section>`;
}

// ───── Activating a plan: confirm plan -> payment method -> invoice -> confirm payment (demo: no real charge) ─────
const paidOf = (t) => (t?.price?.CNY || 0) > 0;
const needByoCheckout = () => A.edition !== 'local' && A.model.mode !== 'byo' && paidOf(A.model.byo_plan);
async function choosePlan(id) {
  if (id !== 'byo' && id === A.model.tier) { if (A.model.mode !== 'platform') { U.pick = ''; await call('/api/account/model', { mode: 'platform', tier: id }, 'mode'); } return; }
  const t = id === 'byo' ? A.model.byo_plan : A.model.tiers.find(x => x.id === id);
  if (!t) return;
  if (paidOf(t) && !A.billing) { await call('/api/account/model', id === 'byo' ? { mode: 'byo' } : { mode: 'platform', tier: id }, 'tier'); return; }   // older server without the checkout endpoint: switch directly as before
  if (paidOf(t)) { U.co = { plan: id, method: '', inv: { type: 'none', title: '', tax_id: '' } }; U.done = null; render(); $('.mod .mb')?.scrollTo?.(0, 0); return; }
  const r = await call('/api/account/subscribe', { plan: id }, 'tier');
  if (r?.pending) deps.toast(`Done: from the 1st of next month it switches to “${t.name}”; the rest of this month’s allowance stays usable`);
}
const METHODS = [['alipay', 'Alipay'], ['wechat', 'WeChat Pay'], ['card', 'Bank card'], ['intl_card', 'International card (USD)'], ['transfer', 'Bank transfer (company)']];
function checkoutView() {
  const c = U.co, isByo = c.plan === 'byo', t = isByo ? A.model.byo_plan : A.model.tiers.find(x => x.id === c.plan), co = A.identity.kind === 'enterprise';
  const months = !isByo && t.annual ? 12 : 1, usd = c.method === 'intl_card', cur = usd ? '$' : '¥';
  const total = (usd ? t.price.USD : t.price.CNY) * months;
  const invTypes = usd ? [['none', 'No invoice'], ['intl', 'Invoice (English)']] : co ? [['none', 'No invoice'], ['normal', 'Standard e-invoice'], ['special', 'VAT special invoice']] : [['none', 'No invoice'], ['normal', 'Standard e-invoice']];
  const kyb = A.verify?.kind === 'company';
  return `<div class="acc-co">
    <button class="lk" data-co-back>← Back to account & plan</button>
    <div class="acc-cos"><span class="eb">Activate · ${esc(A.identity.kind === 'enterprise' && A.identity.org ? A.identity.org : A.identity.label)}</span><h4>${esc(t.name)}</h4>
      <div class="pr">${money(t.price, t.unit, { annual: t.annual })}</div>
      <ul class="acc-li">
        ${isByo ? '<li>Unlimited projects; AI costs on your own AI account</li>' : `<li>About ${t.projects} projects of AI per month</li>`}
        ${t.seats ? `<li>Seats ${t.seats}${t.seat_price ? `, each extra person $${t.seat_price.USD} / month` : ''}</li>` : ''}
        ${t.overage ? `<li>Top-up when used up: $${A.catalog.overage.USD} / 1M tokens</li>` : ''}
        <li>Takes effect right after payment;${months === 12 ? 'paid once a year' : 'renews monthly; switch back to Free any time (from the 1st of next month)'}</li>
      </ul></div>
    <div class="acc-step"><span class="n">1</span><b>How to pay</b></div>
    <div class="acc-pay">${METHODS.filter(([k]) => k !== 'transfer' || co).map(([k, n]) => `<button class="acc-pm ${c.method === k ? 'on' : ''}" data-pm="${k}">${n}</button>`).join('')}</div>
    ${c.method === 'transfer' ? '<p class="tiny muted">Bank transfer: after confirming you get the account and a payment reference; it activates when the money arrives (activates immediately in the demo).</p>' : ''}
    <div class="acc-step"><span class="n">2</span><b>Invoice</b></div>
    <div class="acc-pay">${invTypes.map(([k, n]) => `<button class="acc-pm ${c.inv.type === k ? 'on' : ''}" data-inv="${k}">${n}</button>`).join('')}</div>
    ${c.inv.type !== 'none' ? `<div class="acc-form">
        <label class="${c.inv.type === 'special' ? '' : 'full'}"><span>Bill to</span><input data-iv="title" value="${esc(c.inv.title)}" placeholder="${co ? 'Full company name' : 'Your full name'}"></label>
        ${c.inv.type === 'special' ? `<label><span>Tax ID</span><input data-iv="tax_id" value="${esc(c.inv.tax_id)}" placeholder="Unified social credit code (18 chars)" spellcheck="false"></label>` : ''}
      </div>` : ''}
    ${c.inv.type === 'special' && !kyb ? `<div class="acc-banner warn">A VAT special invoice requires company verification first.<button class="b sm" data-kyb ${U.busy ? 'disabled' : ''}>Verify company (one click, demo)</button></div>` : ''}
    <div class="acc-step"><span class="n">3</span><b>Confirm payment</b></div>
    <div class="acc-total"><span>${months === 12 ? 'Year total (billed yearly)' : 'This month'}</span><b>${cur}${Number(total).toLocaleString()}</b></div>
    <div class="acc-row"><button class="b ac" data-pay ${!c.method || U.busy ? 'disabled' : ''}>${U.busy === 'pay' ? 'Paying…' : c.method ? `Confirm payment ${cur}${Number(total).toLocaleString()}` : 'Choose a payment method first'}</button><span class="tiny muted">This is a demo: nothing is charged, bills are recorded.</span></div>
  </div>`;
}
function doneView() {
  const b = U.done, inv = b.invoice?.type && b.invoice.type !== 'none';
  return `<div class="acc-co"><div class="acc-done"><span class="okc">✓</span><h4>Activated “${esc(b.plan_name)}”</h4>
    <p>Bill <code>${esc(b.number)}</code> · ${b.currency === 'USD' ? '$' : 'CNY '}${Number(b.amount).toLocaleString()} · ${esc(b.method)} · ${esc(b.period)}</p>
    <p class="tiny muted">${inv ? `Invoice (${esc(b.invoice.title)}) is being invoiced (demo); it will be emailed to you.` : 'No invoice this time.'}Projects that paused for quota will carry on by themselves.</p>
    <button class="b" data-co-back>Back to account & plan</button></div></div>`;
}
function billsBlock() {
  const bl = A.billing; if (!bl) return '';
  const p = bl.pending ? `<div class="acc-banner warn">From the 1st of next month it switches to “${esc(bl.pending.name)}”; the rest of this month’s allowance stays usable.<button class="lk" data-undo-pending ${U.busy ? 'disabled' : ''}>Keep current</button></div>` : '';
  const INV = { none: 'None', normal: 'Standard invoice', special: 'VAT invoice', intl: 'Invoice' };
  const rows = (bl.bills || []).map(x => `<tr><td class="nw">${when(x.created_at)}</td><td>${esc(x.plan_name)}${x.kind === 'annual' ? '(yearly)' : ''}</td><td class="nw">${x.currency === 'USD' ? '$' : '¥'}${Number(x.amount).toLocaleString()}</td><td class="nw">${esc(x.method)}</td><td class="nw">${INV[x.invoice?.type] || '—'}</td><td class="nw"><code>${esc(x.number)}</code></td></tr>`).join('');
  return `${p}${rows ? `<div class="acc-bills"><div class="acc-egh"><b>Bills</b><span class="tiny muted">Demo bills — nothing was charged</span></div><div class="acc-egt"><table><thead><tr><th>Date & time</th><th>Plan</th><th>Amount</th><th>Paid via</th><th>Invoice</th><th>Bill no.</th></tr></thead><tbody>${rows}</tbody></table></div></div>` : ''}`;
}

// ───── Identity check before the first payment: personal ID / company verification (demo: passes in one click). Shown when a decision card option with an amount is chosen before verification ─────
export function ensureVerified(d) {
  return new Promise(async (resolve) => {
    let a; try { a = await d.api('/api/account'); } catch { return resolve(true); }   // if this fails, leave it to the server (it verifies at order time too)
    // older server without the verify endpoint or field: don't block; the server verifies at order time
    if (!('verify' in a) || a.verify?.status === 'verified') return resolve(true);
    const co = a.identity.kind === 'enterprise', m = $('#modal');
    m.innerHTML = `<div class="mod acc" role="dialog" aria-modal="true" aria-label="Verify identity before paying"><div class="mb"><div class="mh"><div><div class="eb">Before your first payment</div><h3>${co ? 'verify the company once' : 'verify yourself once'}</h3></div><button class="x" data-x aria-label="Close">×</button></div>
      <div class="mc acc-verify"><p>Money goes into a licensed escrow account, so before the first payment we confirm who is paying. Once only — never asked again.</p>
      <ul class="acc-li">${co ? `<li>Paying as company:${esc(a.identity.org || 'No company name yet')}</li><li>In production: business licence, legal representative, beneficial owner</li>` : '<li>Paying as an individual</li><li>In production: name, ID number, face check</li>'}</ul>
      ${co && !a.identity.org ? '<p class="tiny muted">First add the company name under “Account & plan” at the top right.</p>' : ''}
      <div class="acc-row"><button class="b ac" data-v ${co && !a.identity.org ? 'disabled' : ''}>${co ? 'Company verification' : 'ID verification'}(one click, demo)</button><button class="b gh" data-x>Not now</button></div></div></div></div>`;
    const done = (ok) => { m.innerHTML = ''; resolve(ok); };
    $$('[data-x]', m).forEach(x => x.addEventListener('click', () => done(false)));
    $('.mod', m).addEventListener('click', (e) => { if (e.target.classList.contains('mod')) done(false); });
    $('[data-v]', m)?.addEventListener('click', async () => {
      try { await d.api('/api/account/verify', { method: 'POST', body: { kind: co ? 'company' : 'person' } }); d.toast(co ? 'Company verified (demo) — continuing to payment' : 'ID verified (demo) — continuing to payment'); done(true); }
      catch (e) { d.toast(e.message || String(e), true); }
    });
  });
}

function render() {
  const m = root(), prev = $('.mb', m)?.scrollTop || 0;
  const id = A.identity, md = A.model;
  const now = [id.kind === 'enterprise' && id.org ? `<span data-raw>${esc(id.org)}</span>` : `<span>${esc(id.label)}</span>`, md.mode === 'byo' ? `<span>Use your own AI</span>${md.byo?.model ? ` <span data-raw>(${esc(md.byo.model)})</span>` : '<span>(not connected yet)</span>'}` : `<span>Equator AI</span> · <span>${esc(tierName(md.tier))}</span>`, `<span>${DEPLOY[A.data.residency] || ''}</span>`].join(' · ');
  const inner = `<div class="mh"><div><div class="eb">Account & plan</div><h3>Three choices, made separately</h3><p class="acc-sub">In whose name, whose AI, where the system and data live — each chosen on its own; changing one leaves the others alone.<br><span class="acc-now"><span>Now: </span>${now}</span></p></div>${HOST ? '' : '<button class="x" data-x aria-label="Close">×</button>'}</div>
    <div class="mc">${U.co ? (U.done ? doneView() : checkoutView()) : secPresets() + secWho() + secModel() + secData() + secPrices()}</div>`;
  m.innerHTML = HOST ? `<div class="acc acc-page">${inner}</div>` : `<div class="mod acc" role="dialog" aria-modal="true" aria-label="Account & plan"><div class="mb wide">${inner}</div></div>`;
  if (!HOST) $('.mb', m).scrollTop = prev;
  bind(m);
}
function readForm(m) { for (const el of $$('[data-f]', m)) U.form[el.dataset.f] = el.value; }

async function applyPreset(p) {
  if (p.deploy === 'local' && A.edition !== 'local') { U.showLocal = true; render(); return goto('#acc-data'); }
  if (p.kind !== A.identity.kind) {
    if (p.kind === 'enterprise' && !A.identity.org) { U.orgEdit = true; U.after = p.id; render(); goto('#acc-who'); setTimeout(() => $('[data-org]', root())?.focus(), 350); return; }
    if (!await call('/api/account/identity', { kind: p.kind, org: A.identity.org }, 'who')) return;
  }
  if (p.mode === 'platform') {
    U.pick = '';
    const t = A.model.tiers.find(x => x.id === p.tier);
    if (t && paidOf(t) && A.model.tier !== p.tier) { deps.toast('Name set; next, activate “' + t.name + '”'); return choosePlan(p.tier); }
    if (A.model.mode !== 'platform' || (p.tier && A.model.tier !== p.tier)) await call('/api/account/model', { mode: 'platform', tier: p.tier }, 'tier');
  } else if (A.model.byo?.ok) {
    if (A.model.mode !== 'byo') await call('/api/account/model', { mode: 'byo' }, 'mode');
  } else { U.pick = 'byo'; render(); goto('[data-f="key"]'); return; }
  deps.toast('Set:' + comboText(p).join(' · '));
}

function bind(m) {
  $('.mod', m)?.addEventListener('click', (e) => { if (e.target.classList.contains('mod')) close(); });
  $('[data-x]', m)?.addEventListener('click', close);
  const act = (el, fn) => { el.addEventListener('click', fn); el.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === el) { e.preventDefault(); fn(e); } }); };
  // 0 which of these is you
  $$('[data-preset]', m).forEach(el => el.addEventListener('click', () => applyPreset(A.catalog.presets.find(p => p.id === el.dataset.preset))));
  // 1 whose name
  $$('[data-kind]', m).forEach(el => act(el, (e) => {
    if (e.target.closest('input,button')) return;
    const k = el.dataset.kind;
    if (k === A.identity.kind) return;
    if (k === 'enterprise' && !A.identity.org) { U.orgEdit = true; render(); $('[data-org]', root())?.focus(); return; }
    call('/api/account/identity', { kind: k, org: A.identity.org }, 'who');
  }));
  const org = $('[data-org]', m);
  const saveOrg = async () => {
    const v = org.value.trim(); if (!v) return deps.toast('Enter the company name', true);
    U.orgEdit = false;
    const r = await call('/api/account/identity', { kind: 'enterprise', org: v }, 'who');
    const p = U.after && A.catalog.presets.find(x => x.id === U.after); U.after = '';
    if (r && p) applyPreset(p);
  };
  $('[data-org-ok]', m)?.addEventListener('click', saveOrg);
  org?.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveOrg(); });
  $('[data-org-edit]', m)?.addEventListener('click', () => { U.orgEdit = true; render(); $('[data-org]', root())?.focus(); });
  // 2 whose AI
  $$('[data-mode]', m).forEach(el => act(el, () => {
    const k = el.dataset.mode;
    if (k === 'byo' && A.model.mode !== 'byo' && !A.model.byo?.ok) { U.pick = 'byo'; render(); goto('[data-f="key"]'); return; }
    U.pick = '';
    if (k !== A.model.mode) call('/api/account/model', { mode: k }, 'mode'); else render();
  }));
  $$('[data-tier]', m).forEach(el => el.addEventListener('click', () => choosePlan(el.dataset.tier)));
  const sel = $('[data-f="provider"]', m);
  sel?.addEventListener('change', () => {
    readForm(m);
    // switching provider: fields still on the old preset (or empty) take the new preset; edited fields stay
    const P = A.model.providers, nw = P[sel.value];
    U.form.provider = sel.value;
    if (!U.form.base || Object.values(P).some(p => p.base === U.form.base)) U.form.base = nw.base;
    if (!U.form.model || Object.values(P).some(p => p.model && p.model === U.form.model)) U.form.model = nw.model;
    if (!U.form.vision || Object.values(P).some(p => p.vision && p.vision === U.form.vision)) U.form.vision = nw.vision;
    render();
  });
  $$('[data-f]', m).forEach(el => el.addEventListener('input', () => readForm(m)));
  $('[data-save]', m)?.addEventListener('click', async () => {
    readForm(m);
    const f = U.form;
    const activate = !needByoCheckout();
    const r = await call('/api/account/byo', { provider: f.provider, base: f.base, model: f.model, vision: f.vision, key: f.key || undefined, activate }, 'save');
    if (!r) return;
    U.form.key = '';
    if (r.test.ok && !activate) { deps.toast('Test passed: activate “' + A.model.byo_plan.name + '” to switch over'); return choosePlan('byo'); }
    if (r.test.ok) U.pick = '';
    deps.toast(r.test.ok ? 'Connected: the agent uses your AI from the next step' : 'Not connected: ' + (r.test.note || 'See the checks below'), !r.test.ok); render();
  });
  $('[data-test]', m)?.addEventListener('click', async () => { const r = await call('/api/account/byo/test', {}, 'test'); if (r) deps.toast(r.test.ok ? 'Tested, works' : 'Failed:' + (r.test.note || ''), !r.test.ok); });
  $('[data-del]', m)?.addEventListener('click', async () => {
    if (!confirm('Delete your AI settings and API key?' + (A.platform_allowed ? 'It will switch back to Equator AI.' : 'When self-hosted, the agent will stop until an AI is connected again.'))) return;
    U.form = null; U.test = null; U.pick = ''; await call('/api/account/byo/delete', {}, 'del');
  });
  // 3 where it lives (choosing self-hosted in the cloud shows the details and price; it cannot be switched in one click, the system has to be installed on your servers)
  $$('[data-res]', m).forEach(el => act(el, () => { U.showLocal = el.dataset.res === 'local'; render(); }));
  // activate a plan
  $('[data-co-byo]', m)?.addEventListener('click', () => choosePlan('byo'));
  $$('[data-co-back]', m).forEach(b => b.addEventListener('click', () => { U.co = null; U.done = null; render(); }));
  $$('[data-pm]', m).forEach(b => b.addEventListener('click', () => { U.co.method = b.dataset.pm; if (b.dataset.pm === 'intl_card' && ['normal', 'special'].includes(U.co.inv.type)) U.co.inv.type = 'intl'; if (b.dataset.pm !== 'intl_card' && U.co.inv.type === 'intl') U.co.inv.type = 'normal'; render(); }));
  $$('[data-inv]', m).forEach(b => b.addEventListener('click', () => { U.co.inv.type = b.dataset.inv; if (b.dataset.inv !== 'none' && !U.co.inv.title) U.co.inv.title = A.identity.kind === 'enterprise' ? A.identity.org : ''; render(); }));
  $$('[data-iv]', m).forEach(el => el.addEventListener('input', () => { U.co.inv[el.dataset.iv] = el.value; }));
  $('[data-kyb]', m)?.addEventListener('click', () => call('/api/account/verify', { kind: 'company' }, 'kyb').then(r => r && deps.toast('Company verified (demo)')));
  $('[data-pay]', m)?.addEventListener('click', async () => {
    const c = U.co;
    const r = await call('/api/account/subscribe', { plan: c.plan, method: c.method, invoice: c.inv }, 'pay');
    if (r?.bill) { U.done = r.bill; U.pick = ''; render(); deps.onChange?.(); }
  });
  $('[data-undo-pending]', m)?.addEventListener('click', () => call('/api/account/model', { mode: 'platform', tier: A.model.tier }, 'tier').then(r => r && deps.toast('Kept: you stay on the current plan')));
  // all prices: remember whether it is open
  $('details.acc-pt', m)?.addEventListener('toggle', (e) => { U.prices = e.target.open; });
}
