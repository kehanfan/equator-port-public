// Sample tenders (/samples, /samples/:id). 12-04 user: "users describe the product they want and a rough quantity in as much detail as they can, factories bid with samples, samples are paid for too; an entry on the home page".
// 12-04 user: sample tenders also start with the brief ("what is this sample thing anyway? isn't it the same as the brief flow?"). So there is no separate small form here:
// /samples is the start: say what you want made → open a project (entry recorded as samples) → the same agent completes the brief, you confirm, sign off → in the project tap "Start a sample tender".
// The server side is server/samples.js. /samples/:id does one thing per page: see each factory's sample price → pick a few and pay sample fees (two taps to confirm; the demo uses simulated payment) →
// see shipping progress → review samples once received → pick one and open a project for bulk. Sample fees are held by the platform and released to the factory only after it ships with a tracking number. No browser dialogs.
import { $, $$, esc, S, api, toast, fail, go, LG } from './core.js';
import { topbar, bindTop, footer, bindFooter, bindGo } from './shell.js';

const tx = (o) => !o ? '' : typeof o === 'string' ? o : o.en || '';
const usd = (n) => n == null ? '—' : n === 0 ? 'free' : `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const RS = () => ({ open: ['Collecting bids', 'warn'], sampling: ['Samples in progress', 'ac'], awarded: ['Awarded', 'ok'], closed: ['Closed', 'dash'], cancelled: ['Cancelled', 'dash'] });
const BS = () => ({ invited: ['Waiting for quote', 'dash'], bid: ['Quoted', ''], paid: ['Paid · waiting to ship', 'warn'], shipped: ['Shipped', 'ac'], received: ['Received', 'ok'], won: ['Winner', 'ok'] });
const EVAL = () => [['quality', 'Quality'], ['workmanship', 'Workmanship'], ['match', 'Matches my brief'], ['packaging', 'Packaging']];

let poll = null;
const stop = () => { clearInterval(poll); poll = null; };

export async function samplesPage(app, id, startFn) {
  stop();
  document.body.className = 'pg-page pg-samples';
  try { S.me = await api('/api/me'); } catch { }
  const shell = (html) => { app.innerHTML = `${topbar(false)}<main class="pgm" id="pgm"><div class="pg-w vt-w">${html}</div></main>${footer()}`; bindTop(); bindFooter(app); bindGo($('#pgm')); };
  return id ? detail(shell, id) : start(shell, startFn);
}

// ───────── Start: write the brief first ─────────
export function briefFirst({ eb, h1, lede, steps, ph, go: goLabel, readyH, readyBtn, mineH, mineHTML, files: allowFiles = true }) {
  return `<header class="vt-hd"><span class="eb">${eb}</span><h1>${h1}</h1><p class="muted">${lede}</p></header>
    <ol class="bf-steps">${steps.map((x, i) => `<li><b class="mono">${i + 1}</b><span>${x}</span></li>`).join('')}</ol>
    <section class="card vt-form bf-start">
      <label class="vt-f"><span>${'Tell us what you want to make (the more detail the better; images and files welcome)'}</span><textarea id="bf-text" rows="4" placeholder="${esc(ph)}"></textarea></label>
      ${allowFiles ? `<div class="vt-ph" id="bf-files"><label class="vt-add">${'+ Image / file'}<input type="file" multiple id="bf-file" hidden></label></div>` : ''}
      <button class="b ac" id="bf-go">${goLabel}</button>
      <p class="small muted">${'Your agent asks item by item for this kind of product; you confirm and sign off. Nothing goes out before sign-off.'}</p>
    </section>
    ${readyH || ''}${mineH || ''}`;
}
export function bindBriefFirst(startFn) {
  const files = [];
  $('#bf-file')?.addEventListener('change', (e) => { for (const f of [...e.target.files].slice(0, 10 - files.length)) { files.push(f); const u = f.type.startsWith('image/') ? URL.createObjectURL(f) : ''; $('#bf-files').insertAdjacentHTML('afterbegin', u ? `<img src="${u}" alt="">` : `<span class="vt-add" data-raw>${esc(f.name.slice(-14))}</span>`); } e.target.value = ''; });
  $('#bf-go').addEventListener('click', (e) => {
    const t = $('#bf-text').value.trim();
    if (!t && !files.length) { $('#bf-text').focus(); toast('Say what you want to make first', true); return; }
    e.currentTarget.disabled = true; startFn(t, files);
  });
}
async function start(shell, startFn) {
  let mine = []; try { mine = (await api('/api/samples')).items; } catch (e) { fail(e); }
  const projs = (S.me?.projects || []).filter(p => p.signed && !mine.some(r => r.project_id === p.id && ['open', 'sampling'].includes(r.status)));
  shell(briefFirst({
    eb: 'Sample tender',
    h1: 'Get the brief right, then let factories compete with real samples',
    lede: 'What a factory samples depends on how clear your brief is. So the brief comes first — the same one you would order from.',
    steps: [
      '<b>Write the brief</b>: your agent asks item by item; you confirm and sign off.',
      '<b>Matching factories quote</b> against the signed brief: sample fee, lead time, indicative bulk price. Your budget stays private.',
      '<b>Pay, receive, score</b>: fees are held until the factory ships. The winner continues in the same project for the production order.',
    ],
    ph: 'e.g. 500 ml stainless bottle with my logo, 3,000 first order, selling in Germany; want samples from 3 factories',
    go: 'Start the brief →',
    readyH: projs.length ? `<section class="vt-mine"><h3>${'Briefs already signed off'}</h3><p class="small muted">${'Open the project and tap “Start a sample tender”.'}</p><div class="vt-list">${projs.slice(0, 6).map(p => `<button class="vt-li card" data-path="/p/${esc(p.id)}"><b data-raw>${esc(p.title || 'Untitled')}</b><span class="mono">v${p.signed}</span><span class="muted">${esc(p.category_name || '')}</span><span class="c ok">${'Open →'}</span></button>`).join('')}</div></section>` : '',
    mineH: mine.length ? `<section class="vt-mine"><h3>${'My tenders'}</h3><div class="vt-list">${mine.map(r => `<button class="vt-li card" data-path="/samples/${esc(r.id)}"><b data-raw>${esc(r.title)}</b><span class="mono">${r.brief_v ? 'v' + r.brief_v : esc(r.qty || '')}</span><span class="muted">${`${r.bids}/${r.invited} quoted`}</span><span class="c ${RS()[r.status]?.[1] || ''}">${RS()[r.status]?.[0] || r.status}</span></button>`).join('')}</div></section>` : '',
  }));
  bindBriefFirst(startFn);
}

// ───────── One sample request: compare quotes, pay sample fees, review, choose ─────────
async function detail(shell, id) {
  let r; try { r = await api('/api/samples/' + id); } catch { shell(`<p class="muted">${'Tender not found'}</p>`); return; }
  const picked = new Set(), open = new Set();
  const draw = () => {
    const st = RS()[r.status] || ['', ''], can = ['open', 'sampling'].includes(r.status);
    const quoted = r.bids.filter(b => b.status === 'bid'), active = r.bids.filter(b => ['paid', 'shipped', 'received', 'won'].includes(b.status));
    const total = [...picked].reduce((s, i) => s + (r.bids[i]?.sample_fee || 0), 0);
    shell(`<nav class="od-nav"><a href="/samples" data-path="/samples">← ${'Sample tenders'}</a></nav>
      <header class="card vt-hd2"><div class="vt-t"><h1 data-raw>${esc(r.req.title)}</h1><span class="c ${st[1]}">${st[0]}</span></div>
        <p class="muted">${[r.req.qty && `about ${r.req.qty}`, r.req.target_price && `target ${r.req.target_price}`, r.req.due && `samples by ${r.req.due}`].filter(Boolean).map(esc).join(' · ')}</p>
        ${r.req.project_id ? `<p class="small">${`Sent from signed brief v${r.req.brief_v}`} · <a href="/p/${esc(r.req.project_id)}" data-path="/p/${esc(r.req.project_id)}">${'Back to the project'}</a></p>` : ''}
        <details><summary class="small">${r.req.project_id ? 'Brief sent to factories' : 'My description'}</summary><p class="small" data-raw>${esc(r.req.detail).replace(/\n/g, '<br>')}</p>${r.files.length ? `<div class="vt-ph">${r.files.map(f => `<a href="${esc(f.url)}" target="_blank" rel="noopener"><img src="${esc(f.url)}" alt=""></a>`).join('')}</div>` : ''}</details>
        ${r.bids.some(b => b.demo) ? `<p class="small muted">${'Bids marked “demo” come from test-network factories, quoted automatically from their own sample terms and price lists.'}</p>` : ''}</header>
      ${active.length ? `<section class="vt-day"><h3>${'Samples in progress'}</h3>${active.map(b => bidCard(b, r, { active: true, open: open.has(b.i) })).join('')}</section>` : ''}
      <section class="vt-day"><h3>${`${quoted.length} quotes`}${quoted.length && can ? ` <span class="small muted">${'tick the ones you want samples from'}</span>` : ''}</h3>
        ${quoted.length ? quoted.map(b => bidCard(b, r, { pick: can, on: picked.has(b.i) })).join('') : `<p class="muted">${'No quotes yet.'}</p>`}
        ${r.bids.filter(b => b.status === 'invited').map(b => bidCard(b, r, {})).join('')}</section>
      ${picked.size && can ? `<section class="card vt-pay" id="sp-pay"><p><b>${`${picked.size} ${picked.size === 1 ? 'factory' : 'factories'}, sample fees ${usd(total)} in total`}</b></p>
        <p class="small muted">${'Fees are held by the platform and released to each factory only after it ships and gives a tracking number. This demo simulates the payment; nothing is charged.'}</p>
        <button class="b ac" id="sp-pick">${'Pay sample fees and request samples'}</button></section>` : ''}
      ${can ? `<div class="vt-end"><button class="lk" id="sp-cancel">${'Cancel this tender'}</button></div>` : ''}`);
    bind();
  };
  const arm = (b, label, fn) => { if (b.dataset.armed !== '1') { b.dataset.armed = '1'; const was = b.textContent; b.textContent = label; setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = was; } }, 4000); return; } fn(); };
  const bind = () => {
    $$('[data-pickb]').forEach(c => c.addEventListener('change', () => { const i = +c.dataset.pickb; c.checked ? picked.add(i) : picked.delete(i); draw(); }));
    $('#sp-pick')?.addEventListener('click', (e) => arm(e.currentTarget, 'Tap again to confirm payment', async () => { try { r = await api(`/api/samples/${id}/pick`, { method: 'POST', body: { bids: [...picked] } }); picked.clear(); toast('Paid — waiting for factories to ship'); draw(); } catch (er) { fail(er); } }));
    $$('[data-recv]').forEach(b => b.addEventListener('click', async () => { try { r = await api(`/api/samples/${id}/bids/${b.dataset.recv}/received`, { method: 'POST', body: {} }); open.add(+b.dataset.recv); draw(); } catch (e) { fail(e); } }));
    $$('[data-evo]').forEach(b => b.addEventListener('click', () => { const i = +b.dataset.evo; open.has(i) ? open.delete(i) : open.add(i); draw(); }));
    $$('[data-score]').forEach(b => b.addEventListener('click', () => { const [i, k, n] = b.dataset.score.split(':'); const box = b.closest('.vt-rec'); box.dataset[k] = n; $$(`[data-score^="${i}:${k}:"]`, box).forEach(x => x.classList.toggle('on', +x.dataset.score.split(':')[2] <= +n)); }));
    $$('[data-evsave]').forEach(b => b.addEventListener('click', async () => { const i = +b.dataset.evsave, box = b.closest('.vt-rec'); const scores = Object.fromEntries(EVAL().map(([k]) => [k, Number(box.dataset[k] || 0)])); b.disabled = true; try { r = await api(`/api/samples/${id}/bids/${i}/eval`, { method: 'POST', body: { scores, notes: $('textarea', box).value } }); toast('Saved — also added to the factory’s profile'); open.delete(i); draw(); } catch (e) { b.disabled = false; fail(e); } }));
    $$('[data-sphoto]').forEach(inp => inp.addEventListener('change', async () => { for (const f of [...inp.files].slice(0, 6)) { try { r = await api(`/api/samples/${id}/bids/${inp.dataset.sphoto}/photo`, { method: 'POST', raw: f, name: f.name }); } catch (e) { fail(e); } } open.add(+inp.dataset.sphoto); draw(); }));
    $$('[data-award]').forEach(b => b.addEventListener('click', () => arm(b, 'Tap again to pick this factory', async () => { try { const x = await api(`/api/samples/${id}/bids/${b.dataset.award}/award`, { method: 'POST', body: {} }); go('/p/' + x.project_id); } catch (e) { fail(e); } })));
    $('#sp-cancel')?.addEventListener('click', (e) => arm(e.currentTarget, 'Tap again to cancel', async () => { try { r = await api(`/api/samples/${id}/cancel`, { method: 'POST', body: {} }); draw(); } catch (er) { fail(er); } }));
  };
  draw();
  poll = setInterval(async () => {
    if (!location.pathname.includes('/samples/')) return stop();
    if (!['open', 'sampling'].includes(r.status) || picked.size || document.activeElement?.closest?.('.vt-rec, .vt-pay')) return;
    try { const n = await api('/api/samples/' + id); if (n.updated_at !== r.updated_at) { r = n; draw(); } } catch { }
  }, 6000);
}

function bidCard(b, r, o) {
  const st = BS()[b.status] || ['', ''];
  const head = `<div class="vt-sh">${o.pick ? `<input type="checkbox" data-pickb="${b.i}" ${o.on ? 'checked' : ''} aria-label="${esc(b.name)}">` : ''}<b data-raw>${esc(b.name)}</b><span class="c ${st[1]}">${st[0]}${b.demo ? ' · ' + 'demo' : ''}</span></div>
    <div class="vt-meta muted">${[b.city, ...(b.why || []).map(tx)].filter(Boolean).map(x => `<span data-raw>${esc(x)}</span>`).join(' · ')}</div>`;
  if (b.status === 'invited') return `<div class="card vt-stop">${head}<div class="vt-meta small muted">${'Our coordinator is getting a quote from this factory.'}</div></div>`;
  const terms = `<div class="sp-terms"><span><em>${'Sample fee'}</em><b>${usd(b.sample_fee)}</b></span><span><em>${'Ready in'}</em><b>${b.sample_days ?? '—'} ${'days'}</b></span><span><em>${'Bulk price (indicative)'}</em><b>${usd(b.unit_price)}</b></span><span><em>${'MOQ'}</em><b>${b.moq ? Number(b.moq).toLocaleString() : '—'}</b></span></div>
    ${tx(b.note) ? `<div class="vt-meta small" data-raw>${esc(tx(b.note))}</div>` : ''}${b.over_budget ? `<div class="vt-meta small" style="color:var(--bad)">${'Above your sample-fee limit'}</div>` : ''}`;
  if (!o.active) return `<label class="card vt-stop">${head}${terms}</label>`;
  const e = b.eval || {};
  const track = b.tracking ? `<div class="vt-meta small">${'Tracking: '}<span class="mono" data-raw>${esc(b.tracking)}</span>${b.pay ? ' · ' + (b.pay.held ? 'fee held until shipped' : 'fee released to factory') : ''}</div>` : b.pay ? `<div class="vt-meta small muted">${'Fee held by the platform until the factory ships with a tracking number'}</div>` : '';
  const sum = e.at ? `<div class="vt-sum">${EVAL().filter(([k]) => e.scores?.[k]).map(([k, l]) => `<span>${l} <b>${e.scores[k]}</b>/5</span>`).join('')}</div>` : '';
  const acts = `<div class="vt-acts">${b.status === 'shipped' ? `<button class="b gh sm" data-recv="${b.i}">${'Received'}</button>` : ''}${['shipped', 'received'].includes(b.status) ? `<button class="lk" data-evo="${b.i}">${o.open ? 'Close' : e.at ? 'Edit review' : 'Review the sample'}</button>` : ''}${b.status === 'received' && r.status !== 'awarded' ? `<button class="b ac sm" data-award="${b.i}">${r.req.project_id ? 'Pick this factory — back to the project →' : 'Pick this factory for production →'}</button>` : ''}${b.project_id ? `<button class="b gh sm" data-path="/p/${esc(b.project_id)}">${'See the production talks →'}</button>` : ''}</div>`;
  const form = o.open ? `<div class="vt-rec" ${EVAL().map(([k]) => `data-${k}="${e.scores?.[k] || 0}"`).join(' ')}>${EVAL().map(([k, l]) => `<div class="vt-sc"><span>${l}</span><span class="vt-stars">${[1, 2, 3, 4, 5].map(n => `<button data-score="${b.i}:${k}:${n}" class="${n <= (e.scores?.[k] || 0) ? 'on' : ''}" aria-label="${l} ${n}">${n}</button>`).join('')}</span></div>`).join('')}
      <textarea rows="3" placeholder="${'How is it: workmanship, feel, where it differs from your brief…'}">${esc(e.notes || '')}</textarea>
      <div class="vt-ph">${(b.photos || []).map(p => `<a href="${esc(p.url)}" target="_blank" rel="noopener"><img src="${esc(p.url)}" alt=""></a>`).join('')}<label class="vt-add">${'+ Photo'}<input type="file" accept="image/*" multiple data-sphoto="${b.i}" hidden></label></div>
      <button class="b ac sm" data-evsave="${b.i}">${'Save review'}</button></div>` : '';
  return `<div class="card vt-stop">${head}${terms}${track}${sum}${acts}${form}</div>`;
}
