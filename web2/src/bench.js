// Workbench (/p/:id/bench): one picture + one table + one button.
// Goal: show what the buyer wants to make in a form a factory can read directly. Simpler and faster than the usual
// "chat left, canvas middle, versions and specs right" tools, with no mood boards or photo shoots. Only the core:
//   · The table is the editor: click a cell and type, Tab to the next cell, Enter to the next row. Nothing to open, nothing to confirm cell by cell.
//   · A cell is either filled (by you, or pre-filled by AI) or empty (= the factory decides; the drawing pack prints "Factory to fill").
//   · Tap a part's number, then the picture, and the number lands on the picture.
//   · After issuing the drawing pack you see it at once and approve it with "Use this one".
// Backend: server/bench.js (the record is the single source of truth; the drawing pack is its printout).
import { $, $$, esc, S, I, A, api, toast, fail, LG } from './core.js';
import { topbar, bindTop, bindGo } from './shell.js';

const LAB = () => ({ material: 'Material', finish: 'Colour & finish', dims: 'Size',
  process: 'Process', join: 'How it joins', spec: 'Must achieve' });
const K3 = ['material', 'finish', 'dims'], MORE = ['process', 'join', 'spec'];
const FAC = () => 'Factory decides';

let D = null, pid = '', app = null;
const U = { view: '', arm: '', more: false, timer: 0, saving: false, again: false, packing: false, pack: null };
const keys = () => (U.more ? [...K3, ...MORE] : K3);
const part = (id) => D.parts.find(p => p.id === id);
const isSet = (c) => c?.mode === 'set' && !!c.v;
// A factory asked about this cell and the buyer has not answered (the cell is unchanged since): k='' means the whole part
const asked = (p, k) => (p.asks || []).filter(a => (a.k || '') === k && a.at > (k ? (p.cells[k]?.t || 0) : 0));
const askLine = (qs) => qs.length ? qs.map(a => `Factory asks${a.party ? ` (${a.party})` : ''}: ${a.text}`).join(' ') + ' ' : '';
// One change as one sentence (the server sends structure: add / remove / rename / quantity / a cell)
function chg(c) {
  if (typeof c === 'string') return c;
  const f = (x) => x || FAC(), n = c.name || '';
  if (c.op === 'add') return `Added part “${n}”`;
  if (c.op === 'del') return `Removed part “${n}”`;
  if (c.op === 'rename') return `“${c.from}” renamed “${n}”`;
  if (c.op === 'qty') return `“${n}” qty ${c.from} → ${c.to}`;
  return `“${n}” ${LAB()[c.k] || ''}: ${f(c.from)} → ${f(c.to)}`;
}

function ensureCss() { if (!document.querySelector('link[data-bench-css]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = A('/bench.css'); l.dataset.benchCss = '1'; document.head.appendChild(l); } }

export async function benchPage(root, id) {
  app = root; pid = id; D = null; Object.assign(U, { view: '', arm: '', more: false, pack: null, packing: false });
  ensureCss();
  document.body.className = 'pg-page pg-bench';
  document.title = 'Workbench · Equator Port';
  try { S.me = await api('/api/me'); } catch { }
  app.innerHTML = `${topbar(false)}<main class="bk" id="bk" data-raw><p class="bk-load">Opening…</p></main>`;
  bindTop();
  try { D = await api(`/api/projects/${pid}/bench`); }
  catch (e) { $('#bk').innerHTML = `<div class="bk-none"><h1>Can’t open this workbench</h1><p>This project isn’t under this account, or no longer exists.</p><button class="b" data-go="/projects">My projects</button></div>`; bindGo($('#bk')); return; }
  U.view = (D.views.find(v => D.parts.some(p => p.pin?.view === v.id)) || [...D.views].reverse().find(v => !v.draft) || D.views.at(-1))?.id || '';
  draw();
}

// ───────── Draw ─────────
function draw() {
  const L = LAB(), view = D.views.find(v => v.id === U.view), last = D.history.at(-1), ks = keys();
  $('#bk').innerHTML = `
    <header class="bk-hd">
      <button class="lk" data-go="/p/${pid}">← ${esc(D.title || 'Back to project')}</button>
      <h1>Workbench</h1>
      <p>Click a cell and type. Empty cells are left to the factory. When you’re done, issue the drawing pack — factories quote from it.</p>
    </header>
    ${D.seeded_from === 'brief' && !D.spec ? `<div class="bk-note">No spec sheet yet, so this first table comes from your brief. It gets more detailed once the spec sheet is written.</div>` : ''}
    ${D.spec?.newer ? `<div class="bk-note">${D.seeded_from === 'brief' ? 'The spec sheet is ready.' : 'There’s a newer spec sheet.'} <button class="lk" data-reseed>Rebuild from it (cells you edited stay)</button></div>` : ''}
    <div class="bk-2 ${U.more ? 'more' : ''}">
      <section class="bk-see">
        ${view ? `<div class="bk-stage ${U.arm ? 'arm' : ''}" id="bkstage"><div class="bk-im"><img src="${view.url}" alt="" draggable="false">${D.parts.map((p, i) => p.pin?.view === view.id ? `<i class="bk-pin" data-pin="${p.id}" style="left:${p.pin.x * 100}%;top:${p.pin.y * 100}%" title="${esc(p.name)}"><b>${i + 1}</b></i>` : '').join('')}</div></div>
          <p class="bk-hint" id="bkhint">${hint(view)}</p>
          ${D.views.length > 1 ? `<div class="bk-views">${D.views.map(v => `<button class="${v.id === U.view ? 'on' : ''}" data-view="${v.id}" title="${esc(v.name)}"><img src="${v.url}" alt="" loading="lazy"><span>${esc(v.name)}</span></button>`).join('')}</div>` : ''}`
        : `<div class="bk-noimg"><b>No picture yet</b><p>Go back to the project and have your agent make a render, or upload your own picture. You can still fill in the table and issue a pack without one.</p><button class="b gh sm" data-go="/p/${pid}">Back to project</button></div>`}
      </section>
      <section class="bk-set">
        <div class="bk-bar"><span id="bkcnt">${count()}</span><button class="lk" data-more>${U.more ? 'Three columns' : 'More columns: process, joins, requirements'}</button></div>
        <div class="bk-tb ${U.more ? 'more' : ''}">
          ${D.parts.length ? `<div class="bk-th"><span></span><span>Part</span><span>Qty</span>${ks.map(k => `<span>${L[k]}</span>`).join('')}<span></span></div>` : ''}
          <ol class="bk-parts" id="bkparts">${D.parts.map(rowHtml).join('')}</ol>
        </div>
        ${D.parts.length ? '' : `<div class="bk-empty"><b>The parts table is empty</b><p>Add parts yourself, or go back and have your agent write a spec sheet — it will be split into parts here automatically.</p></div>`}
        <button class="bk-add" data-add>${I.plus}<span>Add a part</span></button>
        <div class="bk-go">
          <button class="b" data-pack ${D.parts.length && !U.packing ? '' : 'disabled'}>${U.packing ? 'Issuing, a few seconds…' : `Issue drawing pack v${D.v + 1}`}</button>
          <span class="bk-ver">${last ? `Last v${last.v}${last.changes?.length ? ` · ${last.changes.length} changes` : ''} · <a href="/api/file/${last.item}" target="_blank" rel="noopener">Open PDF</a>` : 'You see it first. It reaches factories only after you approve it.'}</span>
        </div>
        ${U.pack ? packHtml() : ''}
      </section>
    </div>`;
  bind();
}
function packHtml() {
  const k = U.pack;
  return `<div class="bk-done ${k.ok ? 'ok' : ''}" id="bkdone">
    <a class="bk-pv" href="/api/file/${k.item}" target="_blank" rel="noopener" title="Open PDF"><img src="/api/view/${k.item}/0" alt=""></a>
    <div><b>${I.check}<span>${k.ok ? `Drawing pack v${k.v} approved — it goes out with your inquiry` : `Drawing pack v${k.v} is ready — take a look`}</span></b>
      ${k.changes?.length ? `<ul>${k.changes.slice(0, 5).map(c => `<li>${esc(chg(c))}</li>`).join('')}${k.changes.length > 5 ? `<li>${k.changes.length - 5} more</li>` : ''}</ul>` : ''}
      <div class="bk-row">${k.ok ? `<button class="b sm" data-go="/p/${pid}">Back to the project to send inquiries ${I.chev}</button>` : `<button class="b sm" data-use>Use this one</button>`}<a class="b sm gh" href="/api/file/${k.item}" target="_blank" rel="noopener">Open PDF</a></div>
      ${k.ok ? '' : `<p>Not right? Keep editing the table and issue another version.</p>`}</div></div>`;
}
function hint(view) {
  const p = part(U.arm), i = D.parts.indexOf(p);
  if (p) return `<b>Tap the picture to place no. ${i + 1} “${esc(p.name)}”</b> <button class="lk" data-disarm>Cancel</button>`;
  if (view?.stale) return `<span class="warn">This picture was drawn before you changed: ${view.stale_what.map(w => esc(typeof w === 'string' ? w : `${w.name} · ${LAB()[w.k] || ''}`)).join(', ')}${view.stale > 3 ? '……' : ''}. The table is what counts.</span>`;
  return 'Tap a part’s number, then tap the picture to place it. Not to scale — the numbers in the table are what count.';
}
function count() {
  let mine = 0, ai = 0, fac = 0;
  for (const p of D.parts) for (const k of K3) { const c = p.cells[k]; if (!isSet(c)) fac++; else if (c.ai) ai++; else mine++; }
  if (!D.parts.length) return `<b>No parts yet</b>`;
  return `<b>${D.parts.length} parts</b><i>${mine} set by you · ${ai} pre-filled by AI · ${fac} empty, left to the factory</i>`;
}
function rowHtml(p, i) {
  const L = LAB();
  return `<li data-p="${p.id}">
    <button class="bk-n ${p.pin ? 'pin' : ''} ${U.arm === p.id ? 'arm' : ''}" data-arm="${p.id}" title="Put on the picture" aria-label="Put this part on the picture">${i + 1}</button>
    <label class="bk-cell nm ${asked(p, '').length ? 'ask' : ''}"><span class="bk-l">Part</span><input data-f="name" value="${esc(p.name)}" maxlength="40" autocomplete="off"></label>
    <label class="bk-cell q"><span class="bk-l">Qty</span><input data-f="qty" type="number" min="1" inputmode="numeric" value="${p.qty}" autocomplete="off"></label>
    ${keys().map(k => { const c = p.cells[k]; return `<label class="bk-cell ${isSet(c) ? (c.ai ? 'ai' : '') : 'fac'} ${asked(p, k).length ? 'ask' : ''}" ${asked(p, k).length ? `title="The factory asked about this"` : ''}><span class="bk-l">${L[k]}</span><input data-cell="${k}" value="${esc(isSet(c) ? c.v : '')}" placeholder="${FAC()}" maxlength="160" autocomplete="off"></label>`; }).join('')}
    <button class="bk-x" data-del="${p.id}" aria-label="Delete this part" title="Delete">${I.x}</button>
    <p class="bk-why" hidden></p></li>`;
}

// ───────── Edit ─────────
function touched() { const c = $('#bkcnt'); if (c) c.innerHTML = count(); clearTimeout(U.timer); U.timer = setTimeout(save, 600); }
async function save() {
  if (U.saving) { U.again = true; return; }
  U.saving = true;
  try {
    const r = await api(`/api/projects/${pid}/bench/save`, { method: 'POST', body: { parts: D.parts } });
    D.rev = r.rev; D.views = r.views; D.exists = true;
    const h = $('#bkhint'); if (h && !U.arm) h.innerHTML = hint(D.views.find(v => v.id === U.view));
  } catch (e) { fail(e); }
  U.saving = false; if (U.again) { U.again = false; save(); }
}
function bind() {
  const el = $('#bk'), list = $('#bkparts'); bindGo(el);
  $$('[data-view]', el).forEach(b => b.addEventListener('click', () => { U.view = b.dataset.view; draw(); }));
  $('[data-more]', el)?.addEventListener('click', () => { U.more = !U.more; draw(); });
  $('[data-disarm]', el)?.addEventListener('click', () => { U.arm = ''; draw(); });
  $('[data-reseed]', el)?.addEventListener('click', async () => { try { D = await api(`/api/projects/${pid}/bench/reseed`, { method: 'POST', body: {} }); draw(); toast('Rebuilt from the new spec sheet'); } catch (e) { fail(e); } });
  $('[data-add]', el)?.addEventListener('click', () => {
    const id = 'p' + Math.random().toString(36).slice(2, 8);
    D.parts.push({ id, name: '', qty: 1, note: '', pin: null, cells: Object.fromEntries(D.cells.map(k => [k, { v: '', mode: 'factory', ai: false, why: '' }])) });
    draw(); touched(); const i = $(`li[data-p="${id}"] [data-f="name"]`); i?.focus(); i?.scrollIntoView({ block: 'center' });
  });
  // The table is the editor: typing sets it yourself; clearing leaves it to the factory
  list?.addEventListener('input', (e) => {
    const inp = e.target, p = part(inp.closest('li')?.dataset.p); if (!p) return;
    if (inp.dataset.cell) { const k = inp.dataset.cell, v = inp.value.trim().slice(0, 160); p.cells[k] = { ...p.cells[k], v, mode: v ? 'set' : 'factory', ai: false, why: v ? '' : p.cells[k].why, tol: undefined }; p.cells[k].t = Date.now(); inp.closest('.bk-cell').className = 'bk-cell ' + (v ? '' : 'fac ' + (asked(p, k).length ? 'ask' : '')); const w = $('.bk-why', inp.closest('li')); if (w) w.hidden = true; }
    else if (inp.dataset.f === 'qty') p.qty = Math.max(1, Math.round(Number(inp.value) || 1));
    else if (inp.dataset.f === 'name') p.name = inp.value.trim().slice(0, 40);
    touched();
  });
  list?.addEventListener('focusin', (e) => {   // focusing a cell shows why the AI filled it, or the note for the factory
    const inp = e.target; $$('.bk-why', list).forEach(w => { w.hidden = true; });
    if (inp.dataset?.f === 'name') { const li = inp.closest('li'), q = askLine(asked(part(li.dataset.p) || {}, '')), w = $('.bk-why', li); if (q && w) { w.textContent = q; w.hidden = false; } return; }
    if (!inp.dataset?.cell) return;
    const li = inp.closest('li'), pp = part(li.dataset.p), c = pp?.cells[inp.dataset.cell], w = $('.bk-why', li); if (!c || !w) return;
    const t = askLine(asked(pp, inp.dataset.cell)) + (isSet(c) ? (c.ai ? 'Pre-filled by AI. Change it if it’s wrong.' + (c.why ? ' ' + c.why : '') + (c.tol ? ' Tolerance: ' + c.tol : '') : '') : (c.why ? 'Known so far: ' + c.why : ''));
    if (t) { w.textContent = t; w.hidden = false; }
  });
  list?.addEventListener('keydown', (e) => {   // Enter: same column, next row
    if (e.key !== 'Enter' || e.isComposing) return; const inp = e.target, li = inp.closest('li'); if (!li) return; e.preventDefault();
    const sel = inp.dataset.cell ? `[data-cell="${inp.dataset.cell}"]` : `[data-f="${inp.dataset.f}"]`; const nx = li.nextElementSibling && $(sel, li.nextElementSibling); if (nx) { nx.focus(); nx.select?.(); } else inp.blur();
  });
  list?.addEventListener('click', (e) => {
    const arm = e.target.closest('[data-arm]'), del = e.target.closest('[data-del]');
    if (arm) { if (!D.views.length) return toast('No picture yet — get one in the project first', true); U.arm = U.arm === arm.dataset.arm ? '' : arm.dataset.arm; draw(); if (U.arm && innerWidth <= 1000) $('#bkstage')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    if (del) { if (!del.classList.contains('sure')) { $$('.bk-x.sure', list).forEach(x => x.classList.remove('sure')); del.classList.add('sure'); del.title = 'Tap again to delete'; setTimeout(() => del.classList.remove('sure'), 3500); return; }
      D.parts = D.parts.filter(p => p.id !== del.dataset.del); if (U.arm === del.dataset.del) U.arm = ''; draw(); touched(); }
  });
  // Picture: while holding a part, a tap places it; tapping a pin jumps to its row
  const im = $('.bk-im', el);
  im?.addEventListener('click', (e) => {
    const pin = e.target.closest('[data-pin]');
    if (pin && !U.arm) { const i = $(`li[data-p="${pin.dataset.pin}"] [data-cell]`); i?.focus(); i?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const q = part(U.arm); if (!q) return;
    const r = im.getBoundingClientRect(); q.pin = { view: U.view, x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
    U.arm = ''; draw(); touched();
  });
  $('[data-pack]', el)?.addEventListener('click', async () => {
    clearTimeout(U.timer); U.packing = true; U.pack = null; draw();
    try { await save(); const r = await api(`/api/projects/${pid}/bench/pack`, { method: 'POST', body: {} }); U.pack = { v: r.v, item: r.item, changes: r.changes, ok: false }; D = { ...D, ...r }; }
    catch (e) { fail(e); }
    U.packing = false; draw(); $('#bkdone')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
  $('[data-use]', el)?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { await api(`/api/projects/${pid}/items/${U.pack.item}/review`, { method: 'POST', body: { action: 'accept' } }); U.pack.ok = true; toast('Approved — it goes out with your inquiry'); draw();
      api(`/api/projects/${pid}/bench`).then(r => { D.views = r.views; D.history = r.history; }).catch(() => { }); }
    catch (err) { e.currentTarget.disabled = false; fail(err); }
  });
}
