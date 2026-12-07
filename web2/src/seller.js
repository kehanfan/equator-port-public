// Sellers (factories and service providers): seven onboarding steps -> go live -> seller desk (inquiries · orders and payouts · profile and settings). Route /seller, backend server/sellers.js.
// Styles are in web2/seller.css (this file adds the <link> itself).
import { $, $$, esc, S, api, toast, fail, go, A, modal, closeModal } from './core.js';
import { topbar, bindTop, footer, bindFooter } from './shell.js';

let V = null, app = null;
const U = { tab: 'inbox', step: '', key: '', co: null, kind: 'factory', ubo: null, cat: null, rows: null, rates: null };
const STEP_NAME = { license: 'Company', kyb: 'Certification', agent: 'Your agent', listing: 'Listing', bounds: 'Authority limits', plan: 'Plan', payout: 'Payout account' };
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// Category label from the server's category list (English name, falling back to the id)
const catName = (id) => { const x = (V?.categories || []).find(y => y.id === id); return x?.en || x?.name || x?.label || id; };
const money = (a, c = 'USD') => (c === 'CNY' ? '¥' : '$') + Number(a || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const when = (t) => t ? new Date(t).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const TH = { open: ['Awaiting reply', 'dash'], replied: ['Replied', 'ac'], quoted: ['Quoted', 'ac'], negotiating: ['Negotiating', 'warn'], agreed: ['Agreed', 'ok'], declined: ['Declined', 'bad'], ordered: ['Ordered', 'ink'], closed: ['Closed', 'dash'] };
const OD = { booked: ['PO / PI signed', 'ok'], in_progress: ['In production', 'ac'], waiting: ['Awaiting buyer', 'warn'], delivered: ['Delivered, awaiting buyer', 'warn'], done: ['Settled', 'ink'], cancelled: ['Cancelled', 'dash'] };

function ensureCss() { if (!document.querySelector('link[data-seller-css]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = A('/seller.css'); l.dataset.sellerCss = '1'; document.head.appendChild(l); } }

export async function sellerPage(root) {
  app = root; ensureCss();
  document.body.classList.remove('ws');
  app.innerHTML = `${topbar(false)}<main class="sl" id="sl"><div class="sl-wrap"><div class="empty">Loading your seller profile…</div></div></main>${footer()}`;
  bindTop(); bindFooter(app);
  await load();
}
async function load() { try { V = await api('/api/seller'); } catch (e) { fail(e); return; } render(); }
async function post(path, body, msg) {
  try { const r = await api(path, { method: 'POST', body }); V = r.seller || (r.steps || r.exists !== undefined ? r : V); if (msg) toast(msg); render(); return r; }
  catch (e) { fail(e); return null; }
}

function render() {
  const el = $('#sl'); if (!el || !V) return;
  const y = scrollY;
  el.innerHTML = `<div class="sl-wrap">${!V.exists ? start() : V.live || V.status === 'paused' ? workspace() : onboarding()}</div>`;
  bind(el);
  scrollTo(0, y);
}

// ───── Not signed up yet: explain what this is, then upload the business licence ─────
function hero() {
  const fr = V.plans.tiers.find(t => t.id === 's_free');
  return `<section class="sl-hero"><span class="eb">Sellers · factories and service providers</span><h1>Bring your factory onto Equator</h1>
    <p>Buyers’ agents arrive with a complete brief and ask for quotes; your agent answers from your price list and floor prices. The deposit reaches you the day it lands; the balance goes into escrow once the buyer’s inspection passes and is released to you automatically when the conditions are met.</p>
    <ul class="sl-facts"><li><b>Free to join</b><span>Auto-replies to ${fr?.inquiries || 30} RFQs a month</span></li><li><b>Pay only on deals</b><span>3% on Free, 2% on paid plans</span></li><li><b>No paid ranking</b><span>Matching is on fit only</span></li></ul></section>`;
}
function start() {
  return `${hero()}<section class="card sl-card"><div class="sl-sh"><span class="sl-n">1</span><div><h3>Start with your business licence</h3><p class="small muted">A photo or screenshot is fine. We read the company name, registration number, address and legal representative on this machine; you just check them.</p></div></div>
    <div class="sl-kind">${[['factory', 'I’m a factory', 'Production, samples, factory visits'], ['service', 'I’m a service provider', 'Inspection, testing, freight, design, visit escort']].map(([k, n, d]) => `<button class="sl-opt ${U.kind === k ? 'on' : ''}" data-kind="${k}"><b>${n}</b><span>${d}</span></button>`).join('')}</div>
    <label class="sl-drop"><input type="file" accept="image/*" data-lic hidden><b>Choose licence photo</b><span>PNG / JPG, up to 15 MB</span></label></section>`;
}

// ───── Seven onboarding steps ─────
function rail() {
  return `<ol class="sl-rail">${V.steps.map((s, i) => `<li class="${s.done ? 'done' : ''} ${cur() === s.id ? 'on' : ''}"><button data-step="${s.id}"><i>${s.done ? '✓' : i + 1}</i><span>${STEP_NAME[s.id]}</span></button></li>`).join('')}</ol>`;
}
const cur = () => U.step || (V.live || V.status === 'paused' ? '' : V.steps.find(s => !s.done)?.id || '');
function onboarding() {
  const st = V.steps, miss = st.filter(s => !s.done);
  return `${V.live ? '' : `<div class="sl-top"><div><span class="eb">Seller onboarding · ${esc(V.license.fields?.legal_name || '')}</span><h2>${miss.length ? `Missing ${miss.length} steps to go live` : 'All seven steps done'}</h2></div>${rail()}</div>`}
    ${st.map((s, i) => section(s, i)).join('')}
    ${V.live ? '' : `<div class="card sl-go ${V.ready ? 'ready' : ''}"><div><b>${V.ready ? 'Ready to go live' : 'Still missing: ' + miss.map(s => STEP_NAME[s.id]).join(', ')}</b><span class="small muted">Once live, buyers’ agents find you by category and need; ${V.agent_mode === 'own_agent' ? 'your own agent answers RFQs via the API' : 'your agent answers from your price list and floors'}.</span></div>
      <button class="b ac" data-live ${V.ready ? '' : 'disabled'}>Go live and take RFQs</button></div>`}`;
}
function summary(id) {
  const L = V.license.fields || {}, p = V.profile || {}, b = V.bounds || {};
  switch (id) {
    case 'license': return `${esc(L.legal_name || '')} · ${esc(L.license_no || '')}`;
    case 'kyb': return V.kyb.status === 'approved' ? `Approved (demo) · legal rep ID ends in ${esc(V.kyb.rep_id_tail)} · beneficial owners ${(V.kyb.ubo || []).map(x => esc(x.name) + ' ' + x.pct + '%').join(', ')}` : '';
    case 'agent': return { hosted: 'Hosted by the platform', hosted_byo: 'Hosted, on your own AI', own_agent: `Your own agent (key ends in ${esc(V.api_key_tail)})` }[V.agent_mode] || '';
    case 'listing': return V.kind === 'factory' ? `${(p.catalog || []).length} products · ${(p.categories || []).map(c => catName(c)).filter(Boolean).join(', ')}` : `${Object.keys(p.rates || {}).length} services`;
    case 'bounds': return V.kind === 'factory' ? `Floor ${Object.keys(b.floor || {}).length} · max discount ${b.discount_max_pct ?? 5}% · ${(b.payment || []).length} payment terms` : `Max discount ${b.discount_max_pct ?? 5}%`;
    case 'plan': { const t = V.plans.tiers.find(x => x.id === V.plan); return t ? `${esc(t.name)} · deal fee ${t.fee_pct}%` : ''; }
    case 'payout': return V.payout.verified ? `${esc(V.payout.bank)} · ends in ${esc(V.payout.tail)} · verified (demo)` : '';
  }
  return '';
}
function section(s, i) {
  const open = cur() === s.id;
  return `<section class="card sl-card ${open ? 'open' : ''} ${s.done ? 'done' : ''}" id="st-${s.id}"><div class="sl-sh" data-step="${s.id}"><span class="sl-n">${s.done ? '✓' : i + 1}</span><div><h3>${STEP_NAME[s.id]}</h3>${!open && s.done ? `<p class="small muted">${summary(s.id)}</p>` : ''}</div>${!open ? `<button class="b sm gh" data-step="${s.id}">${s.done ? 'Edit' : 'Fill in'}</button>` : ''}</div>
    ${open ? `<div class="sl-bd">${BODY[s.id]()}</div>` : ''}</section>`;
}
const fld = (k, label, v, { ph = '', ocr = false, full = false, type = 'text' } = {}) => `<label class="sl-f ${full ? 'full' : ''} ${ocr ? 'ocr' : ''}"><span>${label}</span><input data-k="${k}" type="${type}" value="${esc(v ?? '')}" placeholder="${esc(ph)}" autocomplete="off"></label>`;

const BODY = {
  license() {
    const L = V.license.fields || {}, O = V.license.ocr || {};
    return `<p class="small muted">${Object.keys(O).length ? 'Fields in light blue were read from the licence — check each one.' : V.license.read_error ? 'No text was read from this image (' + esc(V.license.read_error) + '), please fill in by hand.' : 'Check the details on your licence.'}</p>
      <div class="sl-grid">${fld('legal_name', 'Full company name', L.legal_name, { ocr: O.legal_name && O.legal_name === L.legal_name, full: true })}${fld('license_no', 'Registration no.', L.license_no, { ocr: O.license_no && O.license_no === L.license_no })}${fld('legal_rep', 'Legal representative', L.legal_rep, { ocr: O.legal_rep && O.legal_rep === L.legal_rep })}
        ${fld('reg_address', 'Registered address', L.reg_address, { ocr: O.reg_address && O.reg_address === L.reg_address, full: true })}${fld('main_business', 'Business scope', L.main_business, { ocr: !!O.main_business, full: true })}
        ${fld('city', 'City', V.profile.city, { ph: 'e.g. Yongkang' })}${fld('country', 'Country', V.profile.country || 'China')}</div>
      <div class="sl-kind sm">${[['factory', 'Factory'], ['service', 'Service provider']].map(([k, n]) => `<button class="sl-opt ${(V.kind || U.kind) === k ? 'on' : ''}" data-kind="${k}"><b>${n}</b></button>`).join('')}</div>
      <div class="sl-row"><label class="b gh sm sl-re"><input type="file" accept="image/*" data-lic hidden>Use another licence</label><button class="b ac" data-save="license">Confirm and continue</button></div>`;
  },
  kyb() {
    const ubo = U.ubo || (V.kyb.ubo?.length ? V.kyb.ubo : [{ name: V.license.fields?.legal_rep || '', pct: '' }]);
    U.ubo = ubo;
    return `<p class="small muted">Money is held in escrow by a licensed institution, so we need to know who runs the company. Only the last 4 digits of the representative’s ID are stored; list anyone owning 25% or more.</p>
      <div class="sl-grid">${fld('rep_id', 'Legal representative ID', '', { ph: V.kyb.rep_id_tail ? 'Saved, ends in ' + V.kyb.rep_id_tail + ' — type again to change' : 'ID card or passport no.' })}</div>
      <div class="sl-list"><span class="eb">Beneficial owners</span>${ubo.map((x, i) => `<div class="sl-ubo"><input data-ubo="${i}" data-f="name" value="${esc(x.name)}" placeholder="Name"><input data-ubo="${i}" data-f="pct" value="${esc(x.pct)}" placeholder="Share %" inputmode="decimal"><button class="lk" data-ubo-del="${i}">Delete</button></div>`).join('')}
        <button class="lk" data-ubo-add>+ Add another</button></div>
      <div class="sl-row"><span class="small muted">Demo: approved on submit. After launch Equator compliance reviews it, usually within one business day.</span><button class="b ac" data-save="kyb">Submit for review</button></div>`;
  },
  agent() {
    const m = V.agent_mode, origin = location.origin;
    const opt = (k, t, d) => `<button class="sl-opt ${m === k ? 'on' : ''}" data-mode="${k}"><b>${t}${m === k ? ' <span class="c ac">Current</span>' : ''}</b><span>${d}</span></button>`;
    return `<p class="small muted">Who answers RFQs? All three follow the floors and discounts you set under “Authority limits”; anything beyond that, you can take over any time.</p>
      <div class="sl-opts">${opt('hosted', 'Hosted by the platform (recommended)', 'Equator’s AI answers, quotes and negotiates for you from your price list and floors; nothing to install.')}
        ${opt('hosted_byo', 'Hosted, but on your own AI', 'AI costs go to your own account. Connect your own AI under “Account & plan” first.')}
        ${opt('own_agent', 'Your own agent', 'Already have an export ERP, CRM or your own AI? Connect it through the API; the platform won’t reply for you.')}</div>
      ${m === 'hosted_byo' && !V.byo_ok ? `<div class="sl-note warn">Your own AI isn’t connected yet.<button class="b sm gh" data-account="byo">Connect my AI</button></div>` : ''}
      ${m === 'own_agent' ? `<div class="sl-api">${U.key ? `<div class="sl-key"><span class="eb">Your API key (shown once — save it)</span><code data-raw>${esc(U.key)}</code><button class="b sm" data-copy="${esc(U.key)}">Copy</button></div>` : `<p class="small">Key ends in <code>${esc(V.api_key_tail)}</code>. Lost it? Generate a new one; the old one stops working at once.<button class="lk" data-newkey>Generate new key</button></p>`}
        <pre data-raw>Fetch inquiries waiting for you
GET  ${origin}/api/seller-agent/inbox

Reply / quote / agree / decline
POST ${origin}/api/seller-agent/threads/&lt;inquiry-id&gt;/reply
{"action": "reply", "text": "3,000 pcs at $3.70, FOB Ningbo", "offer": {"items": [{"sku": "CC-500", "name": "500 ml tumbler", "qty": 3000, "unit_price": 3.7}]}}

Every request carries: Authorization: Bearer eqs_…</pre>
        <p class="small muted">The API blocks quotes below your floor price. To go below it, quote it yourself under Inquiries here.</p></div>` : ''}`;
  },
  listing() { return V.kind === 'factory' ? factoryForm() : serviceForm(); },
  bounds() {
    const b = V.bounds || {}, p = V.profile || {};
    if (V.kind !== 'factory') return `<div class="sl-grid">${fld('discount_max_pct', 'Your agent’s max discount (%)', b.discount_max_pct ?? 5, { type: 'number' })}</div><div class="sl-row"><span></span><button class="b ac" data-save="bounds">Save</button></div>`;
    return `<p class="small muted">Only your agent and the platform know your floor — buyers never see it. Quotes below it can’t be sent (except by you in person).</p>
      <div class="sl-floor">${(p.catalog || []).map(c => { const low = Math.min(...c.tiers.map(t => t[1])); return `<label class="sl-f"><span>${esc(c.name)} <em>lowest list price ${money(low)}</em></span><input data-floor="${esc(c.sku)}" type="number" step="0.01" min="0" value="${esc(b.floor?.[c.sku] ?? '')}" placeholder="Floor (USD)"></label>`; }).join('') || '<div class="empty">Add products under “Listing” first.</div>'}</div>
      <div class="sl-grid">${fld('discount_max_pct', 'Extra discount on tier prices, max (%)', b.discount_max_pct ?? 5, { type: 'number' })}${fld('lead_min_days', 'Shortest lead time (days)', b.lead_min_days ?? '', { type: 'number', ph: 'Empty = product lead time' })}</div>
      <div class="sl-list"><span class="eb">Accepted payment terms</span><div class="sl-chips">${V.presets.payment.map(x => `<label class="sl-chk"><input type="checkbox" data-pay value="${esc(x)}" ${(b.payment || []).includes(x) ? 'checked' : ''}>${esc(x)}</label>`).join('')}</div></div>
      <div class="sl-list"><span class="eb">Incoterm</span><div class="sl-chips">${V.presets.incoterms.map(x => `<label class="sl-chk"><input type="checkbox" data-inc value="${x}" ${(b.incoterms || []).some(y => y.startsWith(x)) ? 'checked' : ''}>${x}</label>`).join('')}</div></div>
      <div class="sl-row"><span class="small muted">Your agent won’t agree to anything beyond these (e.g. a shorter lead time) — it passes it to you.</span><button class="b ac" data-save="bounds">Save</button></div>`;
  },
  plan() {
    if (U.co) return checkout();
    return `<div class="sl-plans">${V.plans.tiers.map(t => `<button class="sl-plan ${V.plan === t.id ? 'on' : ''}" data-plan="${t.id}"><b>${esc(t.name)}${V.plan === t.id ? ' <span class="c ac">Current</span>' : ''}</b>
        <span class="pr">${t.price.CNY ? '¥' + Number(t.price.CNY).toLocaleString('en-US') + (t.from ? '<i class="from"> +</i>' : '') + `<small> / ${t.unit} · $${Number(t.price.USD).toLocaleString('en-US')}</small>` : 'Free'}</span>
        <span>${t.inquiries ? `Auto-replies to ${t.inquiries} RFQs a month` : 'Unlimited RFQs'}${t.seats ? ` · Seats ${t.seats}` : ''}</span><span class="fee">Deal fee ${t.fee_pct}%</span><span class="small muted">${esc(t.note)}</span></button>`).join('')}</div>
      <p class="small muted">${esc(V.plans.fee)} ${esc(V.plans.ranking)}</p>`;
  },
  payout() {
    return `<p class="small muted">Escrow payouts go to this company account. The account name must match the company name on the licence. Only the bank and the last digits are stored.</p>
      <div class="sl-grid">${fld('bank', 'Bank', V.payout.bank, { ph: 'e.g. Yongkang Rural Commercial Bank' })}${fld('account', 'Company account no.', '', { ph: V.payout.tail ? 'Saved, ends in ' + V.payout.tail + ' — type again to change' : '8–30 digits' })}${fld('name', 'Account name', V.payout.name || V.license.fields?.legal_name, { full: true })}</div>
      <div class="sl-row"><span class="small muted">Demo: verified in one tap. After launch we send a small test transfer.</span><button class="b ac" data-save="payout">Verify (demo)</button></div>`;
  },
};

function factoryForm() {
  const p = V.profile || {};
  U.cat ||= [...(p.categories || [])];
  U.rows ||= (p.catalog?.length ? p.catalog : [{ sku: '', name: '', spec: {}, moq: '', tiers: [], lead_days: 30 }]).map(c => ({ ...c, spec: typeof c.spec === 'object' ? Object.values(c.spec || {}).join('; ') : c.spec }));
  const sm = p.samples, vs = p.visits;
  return `<div class="sl-grid">${fld('short', 'Short name (what buyers see)', p.short)}${fld('type', 'Type', p.type || 'Factory', { ph: 'Factory / trading company / studio' })}${fld('business', 'Main business', p.business, { full: true, ph: 'e.g. 304 stainless vacuum flasks and bottles, OEM laser logo' })}
      <label class="sl-f full"><span>Intro (capacity, main markets, strengths)</span><textarea data-k="intro" rows="2">${esc(p.intro || '')}</textarea></label>${fld('certs', 'Certifications (comma-separated)', (p.certs || []).join(', '), { full: true, ph: 'e.g. LFGB, FDA, BSCI' })}</div>
    <div class="sl-list"><span class="eb">Categories (how buyers’ agents find you)</span><div class="sl-chips">${V.categories.map(c => `<button class="sl-tag ${U.cat.includes(c.id) ? 'on' : ''}" data-cat="${c.id}">${esc(catName(c.id))}</button>`).join('')}</div></div>
    <div class="sl-list"><span class="eb">Products and tier prices (USD)</span>
      ${U.rows.map((r, i) => `<div class="sl-prod" data-row="${i}">
        <input data-r="sku" value="${esc(r.sku)}" placeholder="SKU"><input data-r="name" value="${esc(r.name)}" placeholder="Product" class="w2"><input data-r="spec" value="${esc(r.spec || '')}" placeholder="Spec" class="w3">
 <input data-r="moq" value="${esc(r.moq || '')}" placeholder="MOQ" inputmode="numeric"><input data-r="lead_days" value="${esc(r.lead_days || '')}" placeholder="Lead days" inputmode="numeric">
 ${[0, 1, 2].map(j => `<span class="tier"><input data-r="q${j}" value="${esc(r.tiers?.[j]?.[0] ?? '')}" placeholder="${j ? 'More' : 'Quantity'}" inputmode="numeric"><b>→</b><input data-r="p${j}" value="${esc(r.tiers?.[j]?.[1] ?? '')}" placeholder="Unit price" inputmode="decimal"></span>`).join('')}
        <button class="lk" data-row-del="${i}">Delete</button></div>`).join('')}
      <button class="lk" data-row-add>+ Add another product</button></div>
    <div class="sl-two">
      <div class="sl-list"><span class="eb">Sample</span><div class="sl-grid">${fld('s_free', 'Free samples per model', sm?.free_per_model ?? '', { type: 'number' })}${fld('s_fee', 'Or sample fee (USD per model)', sm?.fee_per_model ?? '', { type: 'number' })}${fld('s_days', 'Ships in (days)', sm?.days ?? 7, { type: 'number' })}</div>
        <label class="sl-chk"><input type="checkbox" data-k="s_logo" ${sm?.logo_ok ? 'checked' : ''}>Samples can carry the buyer’s logo</label></div>
      <div class="sl-list"><span class="eb">Factory visits</span><div class="sl-chips">${WEEK.map((w, i) => `<label class="sl-chk"><input type="checkbox" data-wd value="${i + 1}" ${vs?.weekdays?.includes(i + 1) ? 'checked' : ''}>${w}</label>`).join('')}</div>
        <div class="sl-grid">${fld('v_start', 'From', vs?.slots?.[0]?.start || '10:00', { type: 'time' })}${fld('v_end', 'To', vs?.slots?.[0]?.end || '12:00', { type: 'time' })}${fld('v_host', 'Host', vs?.host || '', { full: true })}</div>
        <p class="small muted">No days ticked = no on-site visits for now (video visits are fine).</p></div>
    </div>
    <div class="sl-row"><span class="small muted">${V.live ? 'Live: changes sync to the network as soon as you save.' : ''}</span><button class="b ac" data-save="listing">Save listing</button></div>`;
}
function serviceForm() {
  const p = V.profile || {};
  U.rates ||= { ...(p.rates || {}) };
  return `<div class="sl-grid">${fld('short', 'Short name (what buyers see)', p.short)}${fld('type', 'Type', p.type || 'Service provider', { ph: 'Inspection / lab / freight forwarder / design studio' })}${fld('cities', 'Cities served (comma-separated)', (p.cities || []).join(', '), { full: true, ph: 'e.g. Shenzhen, Dongguan, online' })}${fld('cancel', 'Cancellation policy', p.cancel || '', { full: true, ph: 'e.g. full refund if cancelled a day before work starts' })}</div>
    <div class="sl-list"><span class="eb">Services and rates (USD)</span>${V.services.map(s => { const r = U.rates[s.id]; return `<div class="sl-svc ${r ? 'on' : ''}"><label class="sl-chk"><input type="checkbox" data-svc="${s.id}" ${r ? 'checked' : ''}>${esc(s.name)}</label>${r ? `<input data-rate="${s.id}" data-f="price" value="${esc(r.price ?? '')}" placeholder="Unit price" inputmode="decimal"><input data-rate="${s.id}" data-f="per" value="${esc(r.per || '')}" placeholder="Per (man-day / job / shipment)"><input data-rate="${s.id}" data-f="days" value="${esc(r.days || '')}" placeholder="Delivery (business days)" inputmode="numeric"><input data-rate="${s.id}" data-f="note" value="${esc(r.note || '')}" placeholder="Notes" class="w3">` : ''}</div>`; }).join('')}</div>
    <div class="sl-row"><span></span><button class="b ac" data-save="listing">Save</button></div>`;
}
function checkout() {
  const t = V.plans.tiers.find(x => x.id === U.co.plan), c = U.co, usd = c.method === 'intl_card';
  const M = [['alipay', 'Alipay'], ['wechat', 'WeChat Pay'], ['card', 'Bank card'], ['intl_card', 'International card (USD)'], ['transfer', 'Bank transfer (company)']];
  return `<div class="sl-co"><button class="lk" data-co-back>← Back to plans</button><div class="sl-cos"><span class="eb">Activate</span><b>${esc(t.name)}</b><span class="pr">¥${t.price.CNY}<small> / month · $${t.price.USD}</small></span><span class="small">Unlimited RFQs · deal fee ${t.fee_pct}%</span></div>
    <span class="eb">How to pay</span><div class="sl-chips">${M.map(([k, n]) => `<button class="sl-tag ${c.method === k ? 'on' : ''}" data-pm="${k}">${n}</button>`).join('')}</div>
    <span class="eb">Invoice</span><div class="sl-chips">${(usd ? [['none', 'No invoice'], ['intl', 'Invoice (English)']] : [['none', 'No invoice'], ['normal', 'Standard e-invoice'], ['special', 'VAT special invoice']]).map(([k, n]) => `<button class="sl-tag ${c.inv === k ? 'on' : ''}" data-inv="${k}">${n}</button>`).join('')}</div>
    ${c.inv === 'special' ? `<div class="sl-grid">${fld('tax_id', 'Tax ID', c.tax_id || V.license.fields?.license_no || '')}</div>` : ''}
    <div class="sl-row"><span class="small muted">This is a demo: nothing is charged, bills are recorded.</span><button class="b ac" data-pay ${c.method ? '' : 'disabled'}>${c.method ? `Confirm payment ${usd ? '$' + t.price.USD : '¥' + t.price.CNY}` : 'Choose a payment method first'}</button></div></div>`;
}

// ───── After going live: the seller desk ─────
function workspace() {
  const ib = V.inbox, mn = V.money, live = V.live;
  const nw = (mn.orders || []).reduce((a, o) => a + (o.changes || []).filter(c => c.waiting_me).length, 0);
  const tabs = [['inbox', `RFQ${ib.needs_me ? ` <em>${ib.needs_me}</em>` : ''}`], ['money', `Orders & payouts${nw ? ` <em>${nw}</em>` : ''}`], ['profile', 'Settings']];
  return `<div class="sl-top ws"><div><span class="eb">Seller workspace</span><h2>${esc(V.profile.short || V.license.fields?.legal_name || '')}</h2>
      <p class="small muted"><span class="c ${live ? 'ok' : 'warn'}">${live ? 'Live' : 'Paused'}</span> ${ib.month} RFQs this month${ib.free_left != null ? ` (${ib.free_left} free auto-replies left)` : ''} · ${ib.needs_me} need you · deal fee ${V.fee_pct}%</p></div>
      <div class="sl-acts"><button class="b sm gh" data-reload>Refresh</button>${live ? '<button class="b sm gh" data-pause>Pause RFQs</button>' : '<button class="b sm ac" data-live>Go live again</button>'}</div></div>
    <div class="sl-tabs">${tabs.map(([k, n]) => `<button class="${U.tab === k ? 'on' : ''}" data-tab="${k}">${n}</button>`).join('')}</div>
    ${U.tab === 'inbox' ? inboxView() : U.tab === 'money' ? moneyView() : onboarding()}`;
}
function inboxView() {
  const ts = V.inbox.threads;
  if (!ts.length) return `<div class="empty">No RFQs yet. When buyers’ agents find you by category and need, RFQs show up here; ${V.agent_mode === 'own_agent' ? 'your own agent answers through the API.' : 'your agent replies first and you can take over any time.'}</div>`;
  return `<ul class="sl-inbox">${ts.map(t => { const s = TH[t.status] || [t.status, 'dash']; const who = t.last ? (t.last.sender === 'buyer' ? 'Buyer’s agent' : t.last.by === 'owner' ? 'You' : 'Your agent') : '';
    return `<li class="${t.needs_me ? 'me' : ''}"><button data-th="${t.id}"><div class="h"><b data-raw>${esc(t.title)}</b><span class="c ${s[1]}">${s[0]}</span>${t.needs_me ? '<span class="c warn">Needs you</span>' : ''}${t.busy ? '<span class="c ac">Your agent is replying</span>' : ''}</div>
      <span class="q" data-raw>${esc(t.rfq)}</span>${t.last ? `<span class="l"><em>${who}: </em><span data-raw>${esc(t.last.text)}</span></span>` : ''}
      <span class="t">${[t.offer?.items?.[0] ? `Quote ${money(t.offer.items[0].unit_price, t.offer.currency)} × ${t.offer.items[0].qty || ''}` : t.offer?.total ? `Quote ${money(t.offer.total, t.offer.currency)}` : '', when(t.updated_at)].filter(Boolean).join(' · ')}</span></button></li>`; }).join('')}</ul>`;
}
function moneyView() {
  const mn = V.money, tot = Object.entries(mn.totals || {});
  return `<div class="sl-sum">${tot.length ? tot.map(([c, t]) => `<div class="card"><span class="eb">${c}</span><div><span>In escrow</span><b>${money(t.held, c)}</b></div><div><span>Released</span><b>${money(t.released, c)}</b></div><div><span>Deal fee ${mn.fee_pct}%</span><b>−${money(t.fee, c)}</b></div><div class="net"><span>You receive</span><b>${money(t.net, c)}</b></div></div>`).join('') : '<div class="empty">No orders yet. Once a buyer picks you on a decision card and pays into escrow, the order shows here.</div>'}</div>
    ${mn.orders.length ? `<div class="sl-tbl"><table><thead><tr><th>Order</th><th>Project</th><th>Status</th><th>Amount</th><th>Released</th><th>You receive</th></tr></thead><tbody>${mn.orders.map(o => { const s = OD[o.status] || [o.status, 'dash']; return `<tr><td><code>${esc(o.number)}</code><br><span class="small muted">${esc(o.title)}</span>${o.status === 'cancelled' || o.status === 'done' ? '' : `<span class="sl-oacts"><button class="tl sm" data-chg="${o.id}">Propose a change</button><button class="tl sm" data-payee="${o.id}" data-no="${esc(o.number)}">Change payout account</button></span>`}</td><td data-raw>${esc(o.project)}</td><td><span class="c ${s[1]}">${s[0]}</span>${(o.changes || []).some(c => c.waiting_me) ? ' <span class="c warn">Your reply needed</span>' : ''}</td><td>${money(o.amount, o.currency)}${o.refunded ? `<br><span class="small muted">Refunded to buyer</span> <span class="small muted">${money(o.refunded, o.currency)}</span>` : ''}</td><td>${money(o.released, o.currency)}</td><td><b>${money(o.net, o.currency)}</b></td></tr>`; }).join('')}</tbody></table></div>${changesView(mn.orders)}
    <p class="small muted"><span>The deposit reaches you the day it lands; the balance sits in a licensed institution’s escrow account and is released to you under the contract once the inspection report and B/L check are in and the 5-business-day objection period has passed — please telex-release within 2 business days after that. The deal fee for your plan is deducted from each payout (demo: deducted at settlement, shown here in advance). Withdrawals to</span> <span data-raw>${esc(V.payout.bank)}</span> <span>ending</span> <span data-raw>${esc(V.payout.tail)}</span><span> (not built yet).</span></p>` : ''}`;
}

// ───── Changes and remedies: remedies proposed by the buyer and change orders from either side; one side proposes, both owners approve, and an approved one amends the PO / PI ─────
// Backend: orders[].changes in GET /api/seller; POST /api/seller/orders/:id/changes/:cid/accept|reject and /api/seller/orders/:id/change
const REMEDY = { discount: 'Discount', rework: 'Rework / replace', refund: 'Refund & return' };
// A change order lists each item ("Quantity 10,000 -> 12,000") with the total on its own line
const KEYL = { quantity: 'Quantity', unit_price: 'Unit price', lead_time: 'Lead time', note: 'Other' };
const price = (n, c) => (c === 'CNY' ? '¥' : '$') + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const fmtv = (k, v, o) => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return k === 'unit_price' && n > 0 ? price(n, o.currency) : k === 'quantity' && n > 0 ? n.toLocaleString('en-US') : String(v ?? ''); };
function changeEf(c, o) {
  if (!(c.items || []).length && c.total_to == null) return `<span data-raw>${esc(c.effect || '')}</span>`;
  const its = (c.items || []).map(x => `<span class="it"><span>${KEYL[x.key] || ''}</span> ${x.from != null && x.from !== '' ? `<span data-raw>${esc(fmtv(x.key, x.from, o))}</span> → ` : ''}<b data-raw>${esc(fmtv(x.key, x.to, o))}</b></span>`).join('');
  const tot = c.total_to != null ? `<span class="it tot"><span>Total</span> <span data-raw>${money(c.total_from, o.currency)}</span> → <b data-raw>${money(c.total_to, o.currency)}</b> <span class="small muted">unpaid instalments are recalculated on the new total</span></span>` : '';
  return its + tot;
}
// Remedies are worded for the seller (the server's effect text is written for the buyer: "refunded to you")
const remedyEf = (c) => c.remedy === 'discount' ? `<span class="it"><span>This payout is reduced by</span> <span data-raw>${c.pct}%</span><span>; the difference goes back to the buyer.</span></span>`
  : c.remedy === 'rework' ? '<span>This payout stays frozen; you rework or replace, and once the re-inspection passes a new 5-business-day objection period starts.</span>'
  : c.remedy === 'refund' ? '<span>This payout goes back to the buyer; the goods are returned under the contract at your shipping cost.</span>' : esc(c.effect || '');
function changesView(orders) {
  const all = [];
  for (const o of orders || []) for (const c of o.changes || []) all.push({ o, c });
  if (!all.length) return '';
  const rank = ({ c }) => c.waiting_me ? 0 : c.status === 'proposed' ? 1 : 2;
  all.sort((a, b) => rank(a) - rank(b) || (b.c.at || 0) - (a.c.at || 0));
  const st = (c) => c.waiting_me ? ['Your reply needed', 'warn'] : c.status === 'proposed' ? ['Waiting for the buyer', 'dash'] : c.status === 'effective' ? ['In effect', 'ok'] : ['Declined', 'bad'];
  return `<section class="sl-chgs"><h3>Changes & remedies</h3><p class="small muted">One side proposes; it takes effect only when both owners approve. Once in effect it amends the PO / PI and appears under “Contract” in Documents.</p>
    <ul>${all.map(({ o, c }) => { const [t, k] = st(c);
      const what = c.kind === 'remedy' ? `<span>Remedy</span> · <span>${REMEDY[c.remedy] || ''}</span>${c.pct != null ? ` <span data-raw>${c.pct}%</span>` : ''}` : `<span>Change order</span> <span data-raw>${esc(c.id)}</span>`;
      return `<li class="${c.waiting_me ? 'me' : ''}" data-cid="${o.id}:${c.id}"><div class="h"><code data-raw>${esc(o.number)}</code><b>${what}</b><span class="c ${k}">${t}</span><span class="small muted">${c.by === 'seller' ? 'Proposed by you' : 'Proposed by the buyer'} · ${when(c.at)}</span></div>
        <p class="ef">${c.kind === 'remedy' ? remedyEf(c) : changeEf(c, o)}</p>${c.note ? `<p class="small"><span>Notes: </span><span data-raw>${esc(c.note)}</span></p>` : ''}${c.status === 'rejected' && c.reason ? `<p class="small muted"><span>Reason: </span><span data-raw>${esc(c.reason)}</span></p>` : ''}
        ${c.waiting_me ? `<div class="sl-row"><span class="small muted">Approving applies it right away; declining needs a reason.</span><span class="sp"></span><button class="b sm gh" data-cno>Decline</button><button class="b sm ac" data-cok>Approve & apply</button></div>
        <div class="sl-rj" hidden><input data-rsn autocomplete="off" placeholder="Why decline? (the buyer will see this)"><button class="b sm gh" data-rx>Cancel</button><button class="b sm" data-rgo>Send</button></div>` : ''}</li>`; }).join('')}</ul></section>`;
}
function bindChanges(el) {
  $$('.sl-chgs li[data-cid]', el).forEach(li => {
    const [oid, cid] = li.dataset.cid.split(':');
    const ok = $('[data-cok]', li), no = $('[data-cno]', li), rj = $('.sl-rj', li);
    let armed = 0;
    ok?.addEventListener('click', async () => {
      if (Date.now() > armed) { armed = Date.now() + 4000; ok.textContent = 'Click again to apply now'; setTimeout(() => { if (Date.now() > armed && ok.isConnected) ok.textContent = 'Approve & apply'; }, 4100); return; }
      ok.disabled = true;
      try { await api(`/api/seller/orders/${oid}/changes/${cid}/accept`, { method: 'POST', body: {} }); toast('Approved and applied'); await load(); }
      catch (e) { ok.disabled = false; fail(e); }
    });
    no?.addEventListener('click', () => { rj.hidden = false; $('[data-rsn]', rj).focus(); });
    $('[data-rx]', li)?.addEventListener('click', () => { rj.hidden = true; });
    $('[data-rgo]', li)?.addEventListener('click', async (e) => {
      const reason = $('[data-rsn]', rj).value.trim();
      if (!reason) return toast('Say why, so the buyer knows what to change', true);
      e.currentTarget.disabled = true;
      try { await api(`/api/seller/orders/${oid}/changes/${cid}/reject`, { method: 'POST', body: { reason } }); toast('Declined; the buyer will see your reason'); await load(); }
      catch (err) { e.currentTarget.disabled = false; fail(err); }
    });
  });
}
// The seller proposes a change order: quantity / unit price / lead time / other
function changeModal(id) {
  const o = (V.money.orders || []).find(x => x.id === id); if (!o) return;
  const mb = modal(`<div class="mh"><div><div class="eb">Propose a change</div><h3><code data-raw>${esc(o.number)}</code></h3></div><button class="x" data-x aria-label="Close">×</button></div>
    <div class="mc sl-payee"><p class="small">It takes effect only when the buyer approves, and amends the PO / PI. If quantity or unit price changes, unpaid instalments are recalculated on the new total; anything already paid or in escrow stays as it is, and the new total can’t be lower than what has already been paid.</p>
      <p class="small muted">${o.qty && o.unit_price && o.lines === 1 ? `<span>Current quantity × price</span> <b data-raw>${Number(o.qty).toLocaleString('en-US')} × ${price(o.unit_price, o.currency)}</b> · ` : ''}<span>Current total</span> <b data-raw>${money(o.amount, o.currency)}</b></p>
      ${o.lines > 1 ? '<p class="small warn-t">This PO has several lines, so quantity and price are negotiated in the Deal Room as a new version of the terms; here you can only change lead time and other items.</p>' : ''}
      <div class="sl-grid">${o.lines > 1 ? '' : `${fld('quantity', 'Quantity', '', { ph: o.qty ? Number(o.qty).toLocaleString('en-US') : 'new quantity, e.g. 12000', type: 'number' })}${fld('unit_price', 'Unit price', '', { ph: o.unit_price ? Number(o.unit_price).toFixed(2) : 'new unit price, e.g. 7.45', type: 'number' })}`}${fld('lead_time', 'Lead time', '', { ph: 'e.g. 2027-01-30, or 5 more days' })}${fld('note', 'Other', '', { ph: 'anything else, in one line' })}</div>
      <label class="sl-f full"><span>Why change</span><textarea data-k="why" rows="2" placeholder="to the buyer, e.g. aluminium shells went up, unit price to 7.75"></textarea></label>
      <div class="sl-row"><span class="sp"></span><button class="b gh" data-x>Cancel</button><button class="b ac" data-cgo>Send to buyer</button></div></div>`, { cls: 'sl-mod' });
  $('[data-cgo]', mb).addEventListener('click', async (e) => {
    const v = (k) => ($(`[data-k="${k}"]`, mb)?.value || '').trim();
    const items = ['quantity', 'unit_price', 'lead_time', 'note'].filter(k => v(k)).map(k => ({ key: k, to: v(k) }));
    if (!items.length && !v('why')) return toast('Change at least one item, or say what to change', true);
    e.currentTarget.disabled = true;
    try { await api(`/api/seller/orders/${id}/change`, { method: 'POST', body: { items, note: v('why') } }); closeModal(); toast('Change order sent; waiting for the buyer'); await load(); }
    catch (err) { e.currentTarget.disabled = false; fail(err); }
  });
}

// Changing the payout account: the account locked at signing changes only with both signatures and independent verification; once requested, automatic payouts stop for this order. Backend POST /api/seller/orders/:id/payee
function payeeChange(id, no) {
  const mb = modal(`<div class="mh"><div><div class="eb">Change payout account</div><h3><code data-raw>${esc(no || '')}</code></h3></div><button class="x" data-x aria-label="Close">×</button></div>
    <div class="mc sl-payee"><p class="small">The account locked at signing can only change with both signatures and independent verification; until then money keeps going to the original account.<b> Once you submit, this order stops releasing automatically: </b>the buyer has to approve every payout.</p>
      <div class="sl-grid">${fld('acct', 'New account number', '', { ph: 'at least the last 4 digits' })}${fld('bank', 'Bank', '')}</div>
      <div class="sl-row"><span class="sp"></span><button class="b gh" data-x>Cancel</button><button class="b ac" data-pgo>Submit request</button></div></div>`, { cls: 'sl-mod' });
  $('[data-pgo]', mb).addEventListener('click', async (e) => {
    const v = (k) => $(`[data-k="${k}"]`, mb).value.trim();
    if (!/\d{4}/.test(v('acct'))) return toast('Write at least the last 4 digits of the new account', true);
    e.currentTarget.disabled = true;
    try { await api(`/api/seller/orders/${id}/payee`, { method: 'POST', body: { acct: v('acct'), bank: v('bank') } }); closeModal(); toast('Request submitted: payouts keep going to the original account until verified, and this order no longer releases automatically'); await load(); }
    catch (err) { e.currentTarget.disabled = false; if (err.code === 'no_plan') toast('This order uses the old flow with no locked account; nothing to change', true); else fail(err); }
  });
}

// One inquiry: the exchange, plus replying or quoting yourself
async function openThread(id) {
  let d; try { d = await api('/api/seller/threads/' + id); } catch (e) { return fail(e); }
  const fac = V.kind === 'factory', cat = V.profile.catalog || [], fl = V.bounds.floor || {};
  const who = (m) => m.sender === 'buyer' ? 'Buyer’s agent' : m.sender === 'platform' ? 'Platform' : m.by === 'owner' ? 'You' : m.by === 'agent' ? 'Your agent (API)' : 'Your agent';
  const offerHtml = (o) => !o ? '' : o.items ? `<div class="sl-offer">${o.items.map(it => `<span>${esc(it.name)} × ${it.qty ?? ''}: <b>${money(it.unit_price, o.currency)}</b></span>`).join('')}${o.incoterm ? `<span>${esc(o.incoterm)}</span>` : ''}${o.payment ? `<span>${esc(o.payment)}</span>` : ''}${o.sample_fee != null ? `<span>Sample fee ${money(o.sample_fee, o.currency)}</span>` : ''}</div>` : `<div class="sl-offer"><span>${money(o.price, o.currency)} / ${esc(o.unit || '')} × ${o.qty || 1} = <b>${money(o.total, o.currency)}</b></span></div>`;
  const mb = modal(`<div class="mh"><div><div class="eb">RFQ</div><h3 data-raw>${esc(d.title)}</h3></div><button class="x" data-x aria-label="Close">×</button></div>
    <div class="mc sl-th"><ul class="sl-msgs">${d.msgs.map(m => `<li class="${m.sender === 'party' ? 'me' : m.sender}"><span class="w">${who(m)} · ${when(m.at)}</span><div data-raw>${esc(m.text)}</div>${offerHtml(m.offer)}</li>`).join('')}</ul>
      <div class="sl-reply"><span class="eb">Reply in person</span><textarea data-rt rows="3" placeholder="To the buyer’s agent, e.g. 3,000 pcs at $3.60, 28 days lead time"></textarea>
        <label class="sl-chk"><input type="checkbox" data-ro>Attach a quote</label>
        <div class="sl-ro" hidden>${fac ? `<label class="sl-f"><span>Product</span><select data-o="sku">${cat.map(c => `<option value="${esc(c.sku)}">${esc(c.name)}</option>`).join('')}</select></label>${fld('qty', 'Quantity', '', { type: 'number' })}${fld('unit_price', 'Unit price (USD)', '', { type: 'number' })}${fld('lead_days', 'Lead time (days)', '', { type: 'number' })}${fld('incoterm', 'Incoterm', V.bounds.incoterms?.[0] || 'FOB')}<p class="small muted" data-floorhint></p>`
          : `${fld('price', 'Unit price (USD)', '', { type: 'number' })}${fld('unit', 'Per', 'man-day')}${fld('qty', 'Quantity', 1, { type: 'number' })}${fld('days', 'Delivery (business days)', '', { type: 'number' })}`}</div>
        <div class="sl-row"><button class="b gh sm" data-act="decline">Decline</button><span class="sp"></span><button class="b gh" data-act="accept">Agreed</button><button class="b ac" data-act="reply">Send</button></div></div></div>`, { wide: true, cls: 'sl-mod' });
  const ro = $('.sl-ro', mb), hint = $('[data-floorhint]', mb);
  $('[data-ro]', mb).addEventListener('change', (e) => { ro.hidden = !e.target.checked; });
  const sel = $('[data-o="sku"]', mb);
  const showHint = () => { if (!hint || !sel) return; const f = fl[sel.value]; hint.textContent = f ? `Your floor is ${money(f)}. You can send below it in person; your agent can’t.` : ''; };
  sel?.addEventListener('change', showHint); showHint();
  $$('[data-act]', mb).forEach(b => b.addEventListener('click', async () => {
    const action = b.dataset.act, text = $('[data-rt]', mb).value.trim();
    if (!text) return toast('Write a line to the buyer', true);
    let offer;
    if (!ro.hidden) {
      const v = (k) => $(`[data-k="${k}"]`, ro)?.value;
      offer = fac ? { items: [{ sku: sel.value, name: cat.find(c => c.sku === sel.value)?.name, qty: Number(v('qty')) || null, unit_price: Number(v('unit_price')), lead_days: Number(v('lead_days')) || null }], incoterm: v('incoterm'), currency: 'USD' }
        : { price: Number(v('price')), unit: v('unit'), qty: Number(v('qty')) || 1, days: Number(v('days')) || null, currency: 'USD' };
    }
    b.disabled = true;
    try { await api(`/api/seller/threads/${id}/reply`, { method: 'POST', body: { action, text, offer } }); toast(action === 'decline' ? 'Declined' : action === 'accept' ? 'Agreed — waiting for the buyer to decide' : 'Sent'); closeModal(); await load(); }
    catch (e) { fail(e); b.disabled = false; }
  }));
}

// ───── Events ─────
function val(el, k) { return $(`[data-k="${k}"]`, el)?.value?.trim() ?? ''; }
function readRows(el) {
  $$('[data-row]', el).forEach(rw => { const r = U.rows[+rw.dataset.row]; $$('[data-r]', rw).forEach(i => { r['_' + i.dataset.r] = i.value; }); });
  U.rows = U.rows.map(r => r._name === undefined ? r : { sku: r._sku, name: r._name, spec: r._spec, moq: r._moq, lead_days: r._lead_days, tiers: [0, 1, 2].map(j => [Number(r['_q' + j]), Number(r['_p' + j])]).filter(([q, p]) => q > 0 && p > 0) });
}
function readRates(el) {
  $$('[data-rate]', el).forEach(i => { (U.rates[i.dataset.rate] ||= {})[i.dataset.f] = i.value; });
}
function bind(el) {
  $$('[data-kind]', el).forEach(b => b.addEventListener('click', () => { U.kind = b.dataset.kind; if (V.exists) V.kind = U.kind; render(); }));
  $$('[data-lic]', el).forEach(inp => inp.addEventListener('change', async () => {
    const f = inp.files[0]; if (!f) return;
    toast('Reading your licence on this machine…');
    try { const r = await api('/api/seller/license', { method: 'POST', raw: f, name: f.name }); V = r.seller; V.kind = V.kind || U.kind; U.step = 'license'; toast(Object.keys(r.read || {}).length ? 'Read — please check' : 'Nothing read — please fill in by hand', !Object.keys(r.read || {}).length); render(); }
    catch (e) { fail(e); }
  }));
  $$('[data-step]', el).forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); U.step = b.dataset.step; U.co = null; render(); $('#st-' + U.step)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }));
  $('[data-live]', el)?.addEventListener('click', async () => { const r = await post('/api/seller/live', { on: true }); if (r) { U.tab = 'inbox'; U.step = ''; render(); toast('Live: buyers’ agents can now find you'); } });
  $('[data-pause]', el)?.addEventListener('click', () => post('/api/seller/live', { on: false }, 'Paused: no new RFQs; existing chats and orders carry on'));
  $('[data-reload]', el)?.addEventListener('click', load);
  $$('[data-tab]', el).forEach(b => b.addEventListener('click', () => { U.tab = b.dataset.tab; render(); }));
  $$('[data-th]', el).forEach(b => b.addEventListener('click', () => openThread(b.dataset.th)));
  $$('[data-payee]', el).forEach(b => b.addEventListener('click', () => payeeChange(b.dataset.payee, b.dataset.no)));
  $$('[data-chg]', el).forEach(b => b.addEventListener('click', () => changeModal(b.dataset.chg)));
  bindChanges(el);
  // save each step
  $$('[data-save]', el).forEach(b => b.addEventListener('click', async () => {
    const k = b.dataset.save, sec = b.closest('.sl-card');
    const next = () => { U.step = ''; render(); };
    if (k === 'license') { const body = Object.fromEntries(['legal_name', 'license_no', 'legal_rep', 'reg_address', 'main_business', 'city', 'country'].map(x => [x, val(sec, x)])); body.kind = V.kind || U.kind; if (await post('/api/seller/license/confirm', body, 'Company details confirmed')) next(); }
    if (k === 'kyb') { $$('[data-ubo]', sec).forEach(i => { U.ubo[+i.dataset.ubo][i.dataset.f] = i.value; }); if (await post('/api/seller/kyb', { rep_id: val(sec, 'rep_id'), ubo: U.ubo.map(x => ({ name: x.name, pct: Number(x.pct) || 0 })) }, 'Verification approved (demo)')) { U.ubo = null; next(); } }
    if (k === 'listing') {
      if (V.kind === 'factory') {
        readRows(sec);
        const wd = $$('[data-wd]:checked', sec).map(i => Number(i.value));
        const body = { short: val(sec, 'short'), type: val(sec, 'type'), business: val(sec, 'business'), intro: $('[data-k="intro"]', sec).value, certs: val(sec, 'certs').split(/[,\s]+/).filter(Boolean), categories: U.cat,
          catalog: U.rows.filter(r => r.name).map(r => ({ ...r, spec: r.spec ? { note: r.spec } : {} })),
          samples: { free_per_model: Number(val(sec, 's_free')) || 0, fee_per_model: Number(val(sec, 's_fee')) || 0, days: Number(val(sec, 's_days')) || 7, logo_ok: $('[data-k="s_logo"]', sec).checked },
          visits: wd.length ? { weekdays: wd, slots: [{ start: val(sec, 'v_start'), end: val(sec, 'v_end') }], host: val(sec, 'v_host') } : null };
        if (!body.categories.length) return toast('Pick at least one category — buyers’ agents search by category', true);
        if (await post('/api/seller/profile', body, 'Listing saved')) { U.rows = null; U.cat = null; next(); }
      } else {
        readRates(sec);
        const rates = Object.fromEntries(Object.entries(U.rates).filter(([, r]) => r).map(([k2, r]) => [k2, { price: Number(r.price) || null, per: r.per, days: Number(r.days) || null, note: r.note || '' }]));
        if (await post('/api/seller/profile', { short: val(sec, 'short'), type: val(sec, 'type'), cities: val(sec, 'cities').split(/[,\s]+/).filter(Boolean), cancel: val(sec, 'cancel'), rates }, 'Services saved')) { U.rates = null; next(); }
      }
    }
    if (k === 'bounds') {
      const floor = Object.fromEntries($$('[data-floor]', sec).map(i => [i.dataset.floor, Number(i.value) || null]));
      if (await post('/api/seller/bounds', { floor, discount_max_pct: Number(val(sec, 'discount_max_pct')), lead_min_days: Number(val(sec, 'lead_min_days')) || null, payment: $$('[data-pay]:checked', sec).map(i => i.value), incoterms: $$('[data-inc]:checked', sec).map(i => i.value) }, 'Authority limits saved')) next();
    }
    if (k === 'payout') { if (await post('/api/seller/payout', { bank: val(sec, 'bank'), account: val(sec, 'account'), name: val(sec, 'name') }, 'Payout account verified (demo)')) next(); }
  }));
  // verification: add or remove beneficial owners
  $('[data-ubo-add]', el)?.addEventListener('click', () => { $$('[data-ubo]', el).forEach(i => { U.ubo[+i.dataset.ubo][i.dataset.f] = i.value; }); U.ubo.push({ name: '', pct: '' }); render(); });
  $$('[data-ubo-del]', el).forEach(b => b.addEventListener('click', () => { $$('[data-ubo]', el).forEach(i => { U.ubo[+i.dataset.ubo][i.dataset.f] = i.value; }); U.ubo.splice(+b.dataset.uboDel, 1); if (!U.ubo.length) U.ubo.push({ name: '', pct: '' }); render(); }));
  // agent
  $$('[data-mode]', el).forEach(b => b.addEventListener('click', async () => { const r = await post('/api/seller/agent', { mode: b.dataset.mode }); if (r?.key) U.key = r.key; if (r) render(); }));
  $('[data-newkey]', el)?.addEventListener('click', async () => { const r = await post('/api/seller/agent', { mode: 'own_agent', new_key: true }, 'New key generated; the old one no longer works'); if (r?.key) { U.key = r.key; render(); } });
  $$('[data-copy]', el).forEach(b => b.addEventListener('click', () => { navigator.clipboard?.writeText(b.dataset.copy).then(() => toast('Copied'), () => toast('Couldn’t copy — select and copy it by hand', true)); }));
  // listing: categories, product rows, services
  $$('[data-cat]', el).forEach(b => b.addEventListener('click', () => { const c = b.dataset.cat; U.cat = U.cat.includes(c) ? U.cat.filter(x => x !== c) : [...U.cat, c]; b.classList.toggle('on'); }));
  $('[data-row-add]', el)?.addEventListener('click', () => { readRows(el); U.rows.push({ sku: '', name: '', spec: '', moq: '', tiers: [], lead_days: 30 }); render(); });
  $$('[data-row-del]', el).forEach(b => b.addEventListener('click', () => { readRows(el); U.rows.splice(+b.dataset.rowDel, 1); if (!U.rows.length) U.rows.push({ sku: '', name: '', spec: '', moq: '', tiers: [], lead_days: 30 }); render(); }));
  $$('[data-svc]', el).forEach(c => c.addEventListener('change', () => { readRates(el); if (c.checked) U.rates[c.dataset.svc] ||= { price: '', per: '', days: '', note: '' }; else delete U.rates[c.dataset.svc]; render(); }));
  // plan and activation
  $$('[data-plan]', el).forEach(b => b.addEventListener('click', async () => {
    const t = V.plans.tiers.find(x => x.id === b.dataset.plan);
    if (t.id === 's_local') return toast('Private deployment needs a contract and on-site setup — please contact us');
    if (t.price.CNY > 0 && V.plan !== t.id) { U.co = { plan: t.id, method: '', inv: 'none' }; render(); return; }
    if (await post('/api/seller/plan', { plan: t.id }, `Plan: ${t.name}`)) { U.step = ''; render(); }
  }));
  $('[data-co-back]', el)?.addEventListener('click', () => { U.co = null; render(); });
  $$('[data-pm]', el).forEach(b => b.addEventListener('click', () => { U.co.method = b.dataset.pm; if (U.co.method === 'intl_card' && U.co.inv !== 'none') U.co.inv = 'intl'; if (U.co.method !== 'intl_card' && U.co.inv === 'intl') U.co.inv = 'normal'; render(); }));
  $$('[data-inv]', el).forEach(b => b.addEventListener('click', () => { U.co.inv = b.dataset.inv; render(); }));
  $('[data-pay]', el)?.addEventListener('click', async () => {
    const sec = $('#st-plan', el), c = U.co;
    const r = await post('/api/seller/plan', { plan: c.plan, method: c.method, invoice: { type: c.inv, title: V.license.fields?.legal_name, tax_id: c.inv === 'special' ? val(sec, 'tax_id') : '' } });
    if (r?.bill) { toast(`Started, bill no. ${r.bill.number}`); U.co = null; U.step = ''; render(); }
  });
}
