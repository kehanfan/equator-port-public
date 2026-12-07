// Factory visits (/visit, /visit/:id). 12-04 user: "add a separate feature to book a visit". The server side is server/visits.js.
// One thing per page: no visit yet → fill in "which days, where, what to see" → tick recommended factories (you can add your own) → hand it to us to book;
// with a visit → itinerary (by day), interpreter and car, on-site question list, a visit record per factory (scores, photos, whether to continue) → one tap opens a project to request quotes from the ones you liked.
// Test-network factories confirm automatically from their published reception slots (marked "simulated"); factories the buyer brings are confirmed by a coordinator in the back office. No browser dialogs.
import { $, $$, esc, S, api, toast, fail, go, LG } from './core.js';
import { topbar, bindTop, footer, bindFooter, bindGo } from './shell.js';
import { briefFirst, bindBriefFirst } from './samples.js';   // The start looks the same as sample tenders: write the brief first (12-04)

const tx = (o) => !o ? '' : typeof o === 'string' ? o : o.en || '';
const WD = (n) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][n - 1];
const dayName = (d) => { const [y, m, dd] = d.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, dd)).getUTCDay() || 7; return `${WD(w)}, ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${dd}`; };
const ST = () => ({ scheduling: ['Booking', 'warn'], confirmed: ['Confirmed', 'ok'], done: ['Done', 'dash'], cancelled: ['Cancelled', 'dash'] });
const STOP = () => ({ confirmed: ['Confirmed', 'ok'], asked: ['Being arranged', 'warn'], declined: ['Not available', 'dash'], new: ['Pending', 'dash'] });
const SCORES = () => [['capacity', 'Capacity'], ['quality', 'Quality control'], ['fit', 'Fit for my product'], ['communication', 'Communication']];
const DEC = () => ({ interested: 'Want to proceed', maybe: 'Maybe', no: 'Not for me' });

let poll = null;
const stop = () => { clearInterval(poll); poll = null; };

// 12-04 user: factory visits also start with the brief. /visit is the start (open a project, write the brief, sign off); /visit?project=ID plans the trip from the project after sign-off; /visit/:id is one visit
export async function visitPage(app, id, startFn) {
  stop();
  document.body.className = 'pg-page pg-visit';
  try { S.me = await api('/api/me'); } catch { }
  const shell = (html) => { app.innerHTML = `${topbar(false)}<main class="pgm" id="pgm"><div class="pg-w vt-w">${html}</div></main>${footer()}`; bindTop(); bindFooter(app); bindGo($('#pgm')); };
  if (id) return detail(shell, id);
  const pid = new URLSearchParams(location.search).get('project');
  if (pid) return plan(shell, pid);
  return start(shell, startFn);
}

// ───────── Start: write the brief first ─────────
async function start(shell, startFn) {
  let mine = []; try { mine = (await api('/api/visits')).items; } catch (e) { fail(e); }
  const projs = (S.me?.projects || []).filter(p => p.signed && !mine.some(v => v.project_id === p.id && ['scheduling', 'confirmed'].includes(v.status)));
  shell(briefFirst({
    eb: 'Book a factory visit',
    h1: 'Get the brief right, then we line up the right factories on one route',
    lede: 'Which factories to see and what to ask on site both come from your brief. So the brief comes first — the same one you would order from.',
    steps: [
      '<b>Write the brief</b>: your agent asks item by item; you confirm and sign off.',
      '<b>Plan the trip</b>: pick dates and a city; we suggest factories that match your brief and receive visitors then. Interpreter and car optional.',
      '<b>On site</b>: the question list includes what your brief leaves to the factory. Factories you like go back to the same project for quotes and samples.',
    ],
    ph: 'e.g. Bluetooth speakers, 3,000 first order for the US; want to visit 2–3 factories in Shenzhen in December',
    go: 'Start the brief →',
    readyH: projs.length ? `<section class="vt-mine"><h3>${'Briefs already signed off'}</h3><div class="vt-list">${projs.slice(0, 6).map(p => `<button class="vt-li card" data-path="/visit?project=${esc(p.id)}"><b data-raw>${esc(p.title || 'Untitled')}</b><span class="mono">v${p.signed}</span><span class="muted">${esc(p.category_name || '')}</span><span class="c ok">${'Plan →'}</span></button>`).join('')}</div></section>` : '',
    mineH: mine.length ? `<section class="vt-mine"><h3>${'My visits'}</h3><div class="vt-list">${mine.map(v => `<button class="vt-li card" data-path="/visit/${esc(v.id)}"><b data-raw>${v.mode === 'video' ? 'Video visit' : esc(v.city)}</b><span class="mono">${esc(v.start)}${v.end !== v.start ? ' → ' + esc(v.end) : ''}</span><span class="muted" data-raw>${esc(v.title || v.need)}</span><span class="c ${ST()[v.status]?.[1] || ''}">${ST()[v.status]?.[0] || v.status} · ${v.confirmed}/${v.stops}</span></button>`).join('')}</div></section>` : '',
  }));
  bindBriefFirst(startFn);
}

// ───────── After sign-off, plan the trip: which days, where → recommendations from the brief → tick factories ─────────
async function plan(shell, pid) {
  let d, cities = [];
  try { [d, cities] = await Promise.all([api('/api/projects/' + pid), api('/api/visits/options').then(r => r.cities)]); } catch (e) { shell(`<p class="muted">${'Project not found'}</p>`); return; }
  const p = d.project, so = p.brief?.signoff, signed = !!so && !so.stale;
  if (!signed) { shell(`<nav class="od-nav"><a href="/p/${esc(pid)}" data-path="/p/${esc(pid)}">← ${'Back to the project'}</a></nav><section class="card vt-form"><h3>${'The brief is not signed off yet'}</h3><p class="muted">${'Which factories and what to ask come from the brief. Sign it off in the project first, then plan the trip.'}</p><button class="b ac" data-path="/p/${esc(pid)}">${'Go to the brief'}</button></section>`); return; }
  const today = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10), later = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
  const lang = 'en';
  shell(`<nav class="od-nav"><a href="/p/${esc(pid)}" data-path="/p/${esc(pid)}">← ${'Back to the project'}</a></nav>
    <header class="vt-hd"><span class="eb">${'Plan a factory visit'}</span>
      <h1 data-raw>${esc(p.title || '')}</h1>
      <p class="small">${`Factories are matched to signed brief v${so.v}; the on-site questions come from it too.`}</p>
      <p class="muted">${'We can arrange an interpreter and a car. Jot a few notes at each factory; ask the ones you like for a quote or samples in one tap.'}</p></header>
    <section class="card vt-form" id="vtf">
      <div class="vt-seg" role="radiogroup"><button data-mode="onsite" class="on" role="radio" aria-checked="true">${'In person'}</button><button data-mode="video" role="radio" aria-checked="false">${'Video call'}</button></div>
      <label class="vt-f" data-onsite><span>${'City'}</span><select id="vt-city">${cities.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
      <div class="vt-row"><label class="vt-f"><span>${'From'}</span><input type="date" id="vt-start" value="${today}"></label><label class="vt-f"><span>${'To'}</span><input type="date" id="vt-end" value="${later}"></label></div>
      <div class="vt-row"><label class="vt-f"><span>${'People'}</span><input type="number" id="vt-people" min="1" max="20" value="1"></label><label class="vt-f"><span>${'Language'}</span><select id="vt-lang"><option value="en" ${lang === 'en' ? 'selected' : ''}>English</option><option value="ru" ${lang === 'ru' ? 'selected' : ''}>Russian</option><option value="zh" ${lang === 'zh' ? 'selected' : ''}>Chinese</option></select></label></div>
      <div class="vt-checks" data-onsite><label><input type="checkbox" id="vt-tr" checked> ${'Interpreter'}</label><label><input type="checkbox" id="vt-car" checked> ${'Car'}</label></div>
      <label class="vt-f"><span>${'Anything else (optional)'}</span><textarea id="vt-notes" rows="2"></textarea></label>
      <button class="b ac" id="vt-rec">${'Find factories'}</button>
    </section>
    <section id="vt-picks"></section>`);
  let mode = 'onsite';
  $$('[data-mode]').forEach(b => b.addEventListener('click', () => { mode = b.dataset.mode; $$('[data-mode]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }); $$('[data-onsite]').forEach(x => { x.hidden = mode !== 'onsite'; }); $('#vt-picks').innerHTML = ''; }));
  const form = () => ({ mode, city: $('#vt-city').value, start: $('#vt-start').value, end: $('#vt-end').value, people: $('#vt-people').value, lang: $('#vt-lang').value, translator: $('#vt-tr').checked, car: $('#vt-car').checked, notes: $('#vt-notes').value.trim() });
  $('#vt-rec').addEventListener('click', async () => {
    const f = form();
    const btn = $('#vt-rec'); btn.disabled = true;
    try { const r = await api(`/api/projects/${pid}/visit/recommend`, { method: 'POST', body: f }); picks(f, r.items, pid); } catch (e) { fail(e); } finally { btn.disabled = false; }
  });
}

function picks(f, items, pid) {
  const box = $('#vt-picks'), own = [];
  const draw = () => {
    box.innerHTML = `<div class="card vt-pk">
      <h3>${items.length ? `${items.length} factories — tick the ones to visit` : 'No matching factories that take visits in this area yet'}</h3>
      ${items.length ? '' : `<p class="muted">${'The test network is still small. Add your own factories below and we will arrange it, or switch to a video visit.'}</p>`}
      ${items.map((x, i) => `<label class="vt-cand"><input type="checkbox" data-pick="${esc(x.id)}" ${i < 3 ? 'checked' : ''}><span class="vt-cb"><b data-raw>${esc(x.name)}</b><span class="muted">${esc(x.city)}${x.type ? ' · ' + esc(x.type) : ''}</span>${x.why.map(w => `<span class="vt-why" data-raw>${esc(tx(w))}</span>`).join('')}${x.rules?.length ? `<span class="vt-why muted" data-raw>${esc(x.rules.join('; '))}</span>` : ''}</span></label>`).join('')}
      <div class="vt-own"><h4>${'Add your own factory'}</h4>
        ${own.map((o, i) => `<div class="vt-ownl"><span data-raw>${esc(o.name)}${o.contact ? ' · ' + esc(o.contact) : ''}</span><button class="lk" data-rmown="${i}">${'Remove'}</button></div>`).join('')}
        <div class="vt-row"><input id="vo-name" placeholder="${'Factory name'}"><input id="vo-contact" placeholder="${'Contact (name, phone or WeChat)'}"></div>
        <div class="vt-row"><input id="vo-addr" placeholder="${'Address (optional)'}"><button class="b gh sm" id="vo-add">${'Add'}</button></div>
        <p class="small muted">${'Our coordinator will contact your own factories and update the plan here.'}</p></div>
      <button class="b ac" id="vt-go">${'Ask Equator to book these'}</button></div>`;
    $('#vo-add', box).addEventListener('click', () => { const name = $('#vo-name').value.trim(); if (!name) { $('#vo-name').focus(); return; } own.push({ name, contact: $('#vo-contact').value.trim(), address: $('#vo-addr').value.trim() }); draw(); });
    $$('[data-rmown]', box).forEach(b => b.addEventListener('click', () => { own.splice(+b.dataset.rmown, 1); draw(); }));
    $('#vt-go', box).addEventListener('click', async (e) => {
      const ids = $$('[data-pick]:checked', box).map(x => x.dataset.pick);
      if (!ids.length && !own.length) { toast('Pick at least one factory or add your own', true); return; }
      e.currentTarget.disabled = true;
      try { const v = await api(`/api/projects/${pid}/visit`, { method: 'POST', body: { ...f, picks: ids, own } }); go('/visit/' + v.id); } catch (er) { e.currentTarget.disabled = false; fail(er); }
    });
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  draw();
}

// ───────── One visit: itinerary, records, quotes ─────────
async function detail(shell, id) {
  let v;
  try { v = await api('/api/visits/' + id); } catch (e) { shell(`<p class="muted">${'Visit not found'}</p>`); return; }
  const open = new Set();
  const draw = () => {
    const st = ST()[v.status] || ['', ''], wait = v.stops.filter(s => s.status === 'asked').length, out = v.stops.filter(s => s.status === 'declined' || s.status === 'asked');
    const g = v.services?.guide;
    shell(`<nav class="od-nav"><a href="/visit" data-path="/visit">← ${'Factory visits'}</a></nav>
      <header class="card vt-hd2"><div class="vt-t"><h1 data-raw>${v.mode === 'video' ? 'Video visit' : esc(v.req.city)} <span class="mono">${esc(v.req.start)}${v.req.end !== v.req.start ? ' → ' + esc(v.req.end) : ''}</span></h1><span class="c ${st[1]}">${st[0]}</span></div>
        <p class="muted" data-raw>${esc(v.req.title || v.req.need)} · ${`${v.req.people} people`}</p>
        ${v.req.project_id ? `<p class="small">${`Planned from signed brief v${v.req.brief_v}`} · <a href="/p/${esc(v.req.project_id)}" data-path="/p/${esc(v.req.project_id)}">${'Back to the project'}</a></p>` : ''}
        ${wait ? `<p class="vt-note">${`${wait} still being arranged — this page updates when our coordinator confirms.`}</p>` : ''}
        ${v.stops.some(s => s.by === 'demo') ? `<p class="small muted">${'Stops marked “demo” are test-network factories, booked automatically from their published visiting hours.'}</p>` : ''}</header>
      ${v.days.length ? v.days.map(d => `<section class="vt-day"><h3>${dayName(d.date)}</h3>${d.stops.map(i => stopCard(v.stops[i], v, open.has(i))).join('')}</section>`).join('') : `<p class="muted">${'No confirmed stops yet.'}</p>`}
      ${out.length ? `<section class="vt-day"><h3>${'Not on the plan yet'}</h3>${out.map(s => stopCard(s, v, false)).join('')}</section>` : ''}
      ${g && !g.none ? `<section class="card vt-g"><h3>${'Interpreter and car'}</h3><p><b data-raw>${esc(g.name)}</b>${g.price ? ` · ${g.price} USD / ${'day'} × ${g.days} = <b>${g.total} USD</b>` : ''}</p><p class="muted small" data-raw>${esc(g.note || '')}</p><p class="small muted">${g.demo ? 'Demo estimate from the network rate card; we confirm the price once the plan is set. Nothing is charged now.' : 'Arranged'}</p></section>` : g?.none ? `<section class="card vt-g"><p class="muted">${'No interpreter service in this area yet — our coordinator will find one.'}</p></section>` : ''}
      <details class="card vt-q"><summary>${`${v.questions.length} questions to ask on site`}</summary><ol>${v.questions.map(q => `<li data-raw>${esc(tx(q))}</li>`).join('')}</ol></details>
      ${v.status !== 'cancelled' && v.status !== 'done' ? `<div class="vt-end"><button class="b gh sm" id="vt-finish">${'Visit finished'}</button><button class="lk" id="vt-cancel">${'Cancel this visit'}</button></div>` : ''}`);
    bind();
  };
  const bind = () => {
    $$('[data-rec]').forEach(b => b.addEventListener('click', () => { const i = +b.dataset.rec; if (open.has(i)) open.delete(i); else open.add(i); draw(); }));
    $$('[data-score]').forEach(b => b.addEventListener('click', () => { const [i, k, n] = b.dataset.score.split(':'); const box = b.closest('.vt-rec'); box.dataset[k] = n; $$(`[data-score^="${i}:${k}:"]`, box).forEach(x => x.classList.toggle('on', +x.dataset.score.split(':')[2] <= +n)); }));
    $$('[data-dec]').forEach(b => b.addEventListener('click', () => { const box = b.closest('.vt-rec'); box.dataset.decision = b.dataset.dec; $$('[data-dec]', box).forEach(x => x.classList.toggle('on', x === b)); }));
    $$('[data-save]').forEach(b => b.addEventListener('click', async () => {
      const i = +b.dataset.save, box = b.closest('.vt-rec'), scores = Object.fromEntries(SCORES().map(([k]) => [k, Number(box.dataset[k] || 0)]));
      b.disabled = true;
      try { v = await api(`/api/visits/${id}/stops/${i}/record`, { method: 'POST', body: { scores, notes: $('textarea', box).value, decision: box.dataset.decision || '', reason: $('input.vt-reason', box)?.value || '' } }); toast('Saved — also added to this factory’s profile'); draw(); } catch (e) { b.disabled = false; fail(e); }
    }));
    $$('[data-photo]').forEach(inp => inp.addEventListener('change', async () => {
      const i = +inp.dataset.photo;
      for (const f of [...inp.files].slice(0, 6)) { try { v = await api(`/api/visits/${id}/stops/${i}/photo`, { method: 'POST', raw: f, name: f.name }); } catch (e) { fail(e); } }
      open.add(i); draw();
    }));
    $$('[data-inq]').forEach(b => b.addEventListener('click', async () => { b.disabled = true; try { const r = await api(`/api/visits/${id}/stops/${b.dataset.inq}/inquire`, { method: 'POST', body: {} }); go('/p/' + r.project_id); } catch (e) { b.disabled = false; fail(e); } }));
    $('#vt-finish')?.addEventListener('click', async () => { try { v = await api(`/api/visits/${id}/finish`, { method: 'POST', body: {} }); draw(); } catch (e) { fail(e); } });
    $('#vt-cancel')?.addEventListener('click', async (e) => { const b = e.currentTarget; if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Tap again to cancel'; setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = 'Cancel this visit'; } }, 3000); return; } try { v = await api(`/api/visits/${id}/cancel`, { method: 'POST', body: {} }); draw(); } catch (er) { fail(er); } });
  };
  draw();
  // Still booking: check every 6 s (updates once a coordinator confirms in the back office); do not redraw while a record is being written
  poll = setInterval(async () => {
    if (!location.pathname.includes('/visit/')) return stop();
    if (v.status !== 'scheduling' || document.activeElement?.closest?.('.vt-rec')) return;
    try { const n = await api('/api/visits/' + id); if (n.updated_at !== v.updated_at) { v = n; draw(); } } catch { }
  }, 6000);
}

function stopCard(s, v, isOpen) {
  const st = STOP()[s.status] || ['', ''], r = s.record || {};
  const time = s.slot ? `<span class="mono vt-time">${esc(s.slot.start)}–${esc(s.slot.end)}</span>` : '';
  const head = `<div class="vt-sh">${time}<b data-raw>${esc(s.name)}</b><span class="c ${st[1]}">${st[0]}${s.by === 'demo' ? ' · ' + 'demo' : ''}</span></div>
    <div class="vt-meta muted">${[s.city, s.address, s.host ? 'Host: ' + s.host : '', s.contact].filter(Boolean).map(x => `<span data-raw>${esc(x)}</span>`).join(' · ')}</div>
    ${s.rules?.length ? `<div class="vt-meta small" data-raw>${esc(s.rules.join('; '))}</div>` : ''}${s.note ? `<div class="vt-meta small muted" data-raw>${esc(tx(s.note))}</div>` : ''}`;
  if (s.status !== 'confirmed' || v.status === 'cancelled') return `<div class="card vt-stop">${head}</div>`;
  const saved = r.at ? `<div class="vt-sum">${SCORES().filter(([k]) => r.scores?.[k]).map(([k, l]) => `<span>${l} <b>${r.scores[k]}</b>/5</span>`).join('')}${r.decision ? `<span class="c ${r.decision === 'interested' ? 'ok' : r.decision === 'no' ? 'dash' : 'warn'}">${DEC()[r.decision]}</span>` : ''}${(s.photos || []).length ? `<span>${`${s.photos.length} photos`}</span>` : ''}</div>` : '';
  const inq = r.decision === 'interested' ? (s.project_id ? `<button class="b gh sm" data-path="/p/${esc(s.project_id)}">${'Back to the project →'}</button>` : `<button class="b ac sm" data-inq="${s.i}">${v.req.project_id ? 'Back to the project to get their quote →' : 'Ask them for a quote and samples →'}</button>`) : '';
  const form = isOpen ? `<div class="vt-rec" ${SCORES().map(([k]) => `data-${k}="${r.scores?.[k] || 0}"`).join(' ')} data-decision="${esc(r.decision || '')}">
      ${SCORES().map(([k, l]) => `<div class="vt-sc"><span>${l}</span><span class="vt-stars">${[1, 2, 3, 4, 5].map(n => `<button data-score="${s.i}:${k}:${n}" class="${n <= (r.scores?.[k] || 0) ? 'on' : ''}" aria-label="${l} ${n}">${n}</button>`).join('')}</span></div>`).join('')}
      <textarea rows="3" placeholder="${'What you saw: lines, workshop condition, current customers, sample quality…'}">${esc(r.notes || '')}</textarea>
      <div class="vt-decs">${Object.entries(DEC()).map(([k, l]) => `<button data-dec="${k}" class="${r.decision === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <input class="vt-reason" placeholder="${'Why (optional)'}" value="${esc(r.reason || '')}">
      <div class="vt-ph">${(s.photos || []).map(p => `<a href="${esc(p.url)}" target="_blank" rel="noopener"><img src="${esc(p.url)}" alt="" loading="lazy"></a>`).join('')}<label class="vt-add">${'+ Photo'}<input type="file" accept="image/*" multiple data-photo="${s.i}" hidden></label></div>
      <button class="b ac sm" data-save="${s.i}">${'Save notes'}</button></div>` : '';
  return `<div class="card vt-stop">${head}${saved}<div class="vt-acts"><button class="lk" data-rec="${s.i}">${isOpen ? 'Close' : r.at ? 'Edit notes' : 'Take notes'}</button>${inq}</div>${form}</div>`;
}
