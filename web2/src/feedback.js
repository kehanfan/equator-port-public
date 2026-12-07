// For colleagues testing the product: a "Test" drawer on the right
//   Feedback: text plus images, video or a voice note (recordable on the spot), sent with the page, project and screen width; you see every item you sent with our status and reply. Append-only.
//   Test suppliers: pick type, category, how many and temperament; one click adds them to the network (inside a project, the agent searches again)
import { $, $$, esc, S, api, toast, fail, LG } from './core.js';

const dt = (t) => new Date(t).toLocaleString('en-GB', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const kb = (n) => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
let el = null, tab = 'fb', files = [], rec = null, recT = 0, recTimer = null, opts = null;

export function initFeedback() {
  if ($('#fbk-tab')) return;
  const b = document.createElement('button');
  b.id = 'fbk-tab'; b.type = 'button'; b.setAttribute('aria-label', 'Testing: feedback and test sellers');
  b.innerHTML = `<span>Test</span>`;
  b.addEventListener('click', () => { dismissAnn(); el ? close() : open(); });
  document.body.appendChild(b);
  setTimeout(showAnn, 900);   // let the home page visual start before the notice
}

// ───────── What's-new notice ─────────
const ANN = 'eqa-ann-test-1202';
const seenAnn = () => { try { return localStorage.getItem(ANN) === '1'; } catch { return false; } };
function dismissAnn() { try { localStorage.setItem(ANN, '1'); } catch { } $('#fbk-ann')?.remove(); }
function showAnn() {
  if (seenAnn() || $('#fbk-ann') || el) return;
  const a = document.createElement('div'); a.id = 'fbk-ann'; a.setAttribute('role', 'dialog'); a.setAttribute('aria-modal', 'true'); a.setAttribute('aria-label', 'New for testers');
  a.innerHTML = `<div class="fbk-ac"><span class="eb">New · for testers</span>
    <b>Two new things under “Test” on the right</b>
    <ul><li><b>Feedback</b>: text, screenshots, screen recordings or voice notes; see everything you sent and our replies.</li>
    <li><b>Test sellers</b>: generate factories or service providers of a given type (easy, tough, big, declines…) into the network to test against.</li></ul>
    <div class="row"><button class="b ac sm" data-go1>Show me</button><button class="b gh sm" data-ok1>Got it</button></div></div>`;
  document.body.appendChild(a);
  a.addEventListener('click', (e) => { if (!e.target.closest('.fbk-ac')) dismissAnn(); });   // clicking outside closes it too
  const esc_ = (e) => { if (e.key === 'Escape') { dismissAnn(); removeEventListener('keydown', esc_); } }; addEventListener('keydown', esc_);
  $('[data-ok1]', a).focus();
  $('[data-go1]', a).addEventListener('click', () => { dismissAnn(); open('fb'); });
  $('[data-ok1]', a).addEventListener('click', dismissAnn);
}
function close() { stopRec(true); el?.remove(); el = null; document.body.classList.remove('fbk-open'); }
function open(which) {
  if (which) tab = which;
  el?.remove(); el = document.createElement('aside'); el.id = 'fbk'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Testing');
  document.body.appendChild(el); document.body.classList.add('fbk-open');
  draw();
}
function draw() {
  if (!el) return;
  el.innerHTML = `<div class="fbk-h"><div class="fbk-tabs"><button data-t="fb" class="${tab === 'fb' ? 'on' : ''}">Feedback</button><button data-t="mk" class="${tab === 'mk' ? 'on' : ''}">Test sellers</button></div><button class="fbk-x" aria-label="Close">×</button></div>
    <div class="fbk-b">${tab === 'fb' ? fbHTML() : mkHTML()}</div>`;
  $('.fbk-x', el).addEventListener('click', close);
  $$('[data-t]', el).forEach(x => x.addEventListener('click', () => { tab = x.dataset.t; draw(); }));
  if (tab === 'fb') bindFb(); else bindMk();
}

// ───────── Feedback ─────────
const ctx = () => ({ url: location.pathname + location.search, project_id: S.pid || '', stage: S.tab || '', room: S.room || '', viewport: `${innerWidth}×${innerHeight}`, lang: LG(), title: document.title, ua: navigator.userAgent });
function fbHTML() {
  const c = ctx();
  return `<p class="small muted">Tell us what is wrong, where you got stuck, what you want. Attach screenshots, screen recordings or voice notes. We review everything; nothing changes automatically.</p>
    <textarea class="fbk-ta" rows="5" placeholder="e.g. In the Deal Room, “Send & sign” did nothing…"></textarea>
    <div class="fbk-att">${files.map((f, i) => `<span class="fbk-f">${f.type.startsWith('image/') ? `<img src="${esc(f.url)}" alt="">` : `<i>${f.type.startsWith('video/') ? '▶' : f.type.startsWith('audio/') ? '♪' : '·'}</i>`}<span data-raw>${esc(f.name)}</span><span class="muted">${kb(f.size)}</span><button data-rm="${i}" aria-label="Remove">×</button></span>`).join('')}</div>
    <div class="fbk-row"><label class="b gh sm fbk-pick">+ Image / video / audio<input type="file" accept="image/*,video/*,audio/*" multiple hidden></label>
      <button class="b gh sm" data-rec>${rec ? `● Stop ${Math.floor(recT / 60)}:${String(recT % 60).padStart(2, '0')}` : '🎙 Record'}</button></div>
    <p class="small muted fbk-ctx">Sent along: <span data-raw>${esc(c.url)}</span>${c.project_id ? ' · ' + 'this project' : ''}${c.stage ? ' · ' + esc(c.stage) : ''} · ${esc(c.viewport)} · ${esc(c.lang)}</p>
    <div class="fbk-row"><button class="b ac" data-send>Send feedback</button><span class="small muted" data-prog></span></div>
    <div class="fbk-mine"><span class="eb">My feedback</span><div data-mine class="small muted">Loading…</div></div>`;
}
const ST = { new: ['ac', () => 'received'], seen: ['warn', () => 'in review'], done: ['ok', () => 'handled'] };
function mineHTML(items) {
  if (!items.length) return `<p class="small muted">Nothing yet.</p>`;
  return items.map(f => `<div class="fbk-it"><div class="fbk-ih"><span class="mono small">${dt(f.created_at)}</span><span class="c ${ST[f.status]?.[0] || ''}">${ST[f.status]?.[1]() || esc(f.status)}</span>${f.project_title ? `<span class="small muted" data-raw>${esc(f.project_title)}</span>` : ''}</div>
    ${f.text ? `<p data-raw>${esc(f.text)}</p>` : ''}
    ${f.files.length ? `<div class="fbk-media">${f.files.map(x => x.kind === 'image' ? `<a href="${esc(x.url)}" target="_blank" rel="noopener"><img src="${esc(x.url)}" alt="" loading="lazy"></a>` : x.kind === 'video' ? `<video src="${esc(x.url)}" controls preload="metadata"></video>` : x.kind === 'audio' ? `<audio src="${esc(x.url)}" controls preload="none"></audio>` : `<a href="${esc(x.url)}" target="_blank" rel="noopener" data-raw>${esc(x.name)}</a>`).join('')}</div>` : ''}
    ${f.note ? `<p class="fbk-note"><b>Our reply: </b><span data-raw>${esc(f.note)}</span></p>` : ''}</div>`).join('');
}
async function loadMine() { const box = $('[data-mine]', el); if (!box) return; try { const r = await api('/api/feedback/mine'); box.className = ''; box.innerHTML = mineHTML(r.items); } catch (e) { box.textContent = e.message; } }
function addFiles(list) {
  for (const f of list) { if (!/^(image|video|audio)\//.test(f.type)) { toast('Images, video and audio only', true); continue; } if (files.length >= 8) { toast('Up to 8 attachments', true); break; } files.push(Object.assign(f, { url: URL.createObjectURL(f) })); }
  const ta = $('.fbk-ta', el), v = ta?.value; draw(); if (v) $('.fbk-ta', el).value = v;
}
async function startRec() {
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mr = new MediaRecorder(st), parts = [];
    mr.ondataavailable = (e) => e.data.size && parts.push(e.data);
    mr.onstop = () => { st.getTracks().forEach(t => t.stop()); if (mr._drop) return; const type = mr.mimeType || 'audio/webm'; const ext = /mp4/.test(type) ? 'm4a' : 'webm'; const f = new File(parts, `voice-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${ext}`, { type }); addFiles([f]); };
    mr.start(); rec = mr; recT = 0; recTimer = setInterval(() => { recT++; const b = $('[data-rec]', el); if (b) b.textContent = `● Stop ${Math.floor(recT / 60)}:${String(recT % 60).padStart(2, '0')}`; if (recT >= 600) stopRec(); }, 1000);
    const b = $('[data-rec]', el); if (b) { b.textContent = `● Stop 0:00`; b.classList.add('rec'); }
  } catch (e) { toast('Microphone not available', true); }
}
function stopRec(drop = false) { if (!rec) return; clearInterval(recTimer); rec._drop = drop; try { rec.stop(); } catch { } rec = null; }
function bindFb() {
  $('.fbk-pick input', el).addEventListener('change', (e) => addFiles([...e.target.files]));
  $$('[data-rm]', el).forEach(b => b.addEventListener('click', () => { files.splice(Number(b.dataset.rm), 1); const v = $('.fbk-ta', el).value; draw(); $('.fbk-ta', el).value = v; }));
  $('[data-rec]', el).addEventListener('click', () => (rec ? stopRec() : startRec()));
  el.addEventListener('dragover', (e) => e.preventDefault()); el.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); addFiles([...e.dataTransfer.files]); });
  $('.fbk-ta', el).addEventListener('paste', (e) => { const fs_ = [...(e.clipboardData?.files || [])]; if (fs_.length) addFiles(fs_); });
  $('[data-send]', el).addEventListener('click', async (e) => {
    const btn = e.currentTarget, text = $('.fbk-ta', el).value.trim(), prog = $('[data-prog]', el);
    if (!text && !files.length) { $('.fbk-ta', el).focus(); toast('Write something or attach a file', true); return; }
    btn.disabled = true;
    try {
      const fb = await api('/api/feedback', { method: 'POST', body: { text, ...ctx() } });
      for (let i = 0; i < files.length; i++) {
        prog.textContent = `Uploading ${i + 1} / ${files.length}…`;
        const r = await fetch(`/api/feedback/${fb.id}/file`, { method: 'POST', headers: { 'x-name': encodeURIComponent(files[i].name), 'content-type': files[i].type || 'application/octet-stream' }, body: files[i] });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || r.statusText);
      }
      files = []; prog.textContent = ''; draw(); toast('Got it — thank you!');
    } catch (er) { fail(er); btn.disabled = false; prog.textContent = ''; }
  });
  loadMine();
}

// ───────── Test suppliers ─────────
function mkHTML() {
  if (!opts) { api('/api/test/mock-sellers').then(r => { opts = r; draw(); }).catch(fail); return `<p class="small muted">Loading…</p>`; }
  const pc = S.d?.project?.category || 'general';
  return `<p class="small muted">Generate test factories or service providers into the network (names marked “test”). About 30 s per seller — keep this panel open.</p>
    <div class="fbk-form">
      <label>Type<select data-mk="type">${Object.entries(opts.types).map(([k, v]) => `<option value="${k}">${esc({ factory: 'Factory', trader: 'Trading company', solution: 'Solution house (with factory)', service: 'Service provider' }[k] || v)}</option>`).join('')}</select></label>
      <label data-cat>Category<select data-mk="category">${Object.entries(opts.categories).map(([k, v]) => `<option value="${k}" ${k === pc ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label data-svc hidden>Service<select data-mk="service">${Object.entries(opts.services).filter(([k]) => !['sample', 'expert'].includes(k)).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
      <label>How many<select data-mk="count">${[1, 2, 3, 4, 5].map(n => `<option ${n === 2 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>City (optional)<input data-mk="city" placeholder="e.g. Dongguan"></label>
    </div>
    <span class="eb">Behaviour (pick any)</span>
    <div class="fbk-traits">${Object.entries(opts.traits).map(([k, v]) => `<button type="button" class="c" data-tr="${k}" title="${esc(v)}">${esc(TR_EN[k] || v.split(':')[0])}</button>`).join('')}</div>
    <textarea data-mk="note" rows="2" class="fbk-ta" placeholder="Extra, e.g. “PCBA only, no housing”"></textarea>
    ${S.pid ? `<label class="small fbk-ck"><input type="checkbox" data-mk="here" checked> Add to this project and have the agent search again</label>` : ''}
    <div class="fbk-row"><button class="b ac" data-mkgo>Generate</button><span class="small muted" data-prog></span></div>
    <div data-made></div>
    <div class="fbk-mine"><span class="eb">Recently generated</span>${(opts.items || []).length ? `<ul class="fbk-ml">${opts.items.slice(0, 20).map(x => `<li><b data-raw>${esc(x.short)}</b> <span class="small muted" data-raw>${esc(x.city || '')} · ${esc(opts.categories[x.category] || opts.services[x.service] || '')}${x.traits?.length ? ' · ' + esc(x.traits.map(t => (TR_EN[t] || opts.traits[t] || t).split(':')[0]).join(', ')) : ''}${x.mine ? ' · ' + 'mine' : ''}</span></li>`).join('')}</ul>` : `<p class="small muted">None yet.</p>`}</div>`;
}
const TR_EN = { easy: 'Easy to deal', tough: 'Tough negotiator', big: 'Big factory', small: 'Small orders OK', high: 'Prices high', low: 'Prices low', slow_lead: 'Long lead time', partial: 'Only some steps', decline: 'Often declines', slow_reply: 'Slow to reply', english: 'Speaks English', vague: 'Vague quotes' };
function bindMk() {
  if (!opts) return;
  const typ = $('[data-mk="type"]', el), sync = () => { const svc = typ.value === 'service'; $('[data-cat]', el).hidden = svc; $('[data-svc]', el).hidden = !svc; };
  typ.addEventListener('change', sync); sync();
  $$('[data-tr]', el).forEach(b => b.addEventListener('click', () => b.classList.toggle('ink')));
  $('[data-mkgo]', el).addEventListener('click', async (e) => {
    const btn = e.currentTarget, prog = $('[data-prog]', el); btn.disabled = true; prog.textContent = 'Generating (~30 s per seller)…';
    const v = (k) => $(`[data-mk="${k}"]`, el)?.value || '';
    const body = { type: v('type'), category: v('category'), service: v('service'), count: Number(v('count')), city: v('city'), note: v('note'), traits: $$('[data-tr].ink', el).map(b => b.dataset.tr), project_id: $('[data-mk="here"]', el)?.checked ? S.pid : '' };
    try {
      const r = await api('/api/test/mock-sellers', { method: 'POST', body });
      prog.textContent = '';
      $('[data-made]', el).innerHTML = `<div class="fbk-it"><b>Added ${r.made.length}</b>${r.made.map(x => `<p><b data-raw>${esc(x.name)}</b><br><span class="small muted" data-raw>${esc(x.city || '')}${x.catalog?.length ? ' · ' + esc(x.catalog.join('; ')) : ''}${x.rates ? ' · ' + esc(Object.entries(x.rates).map(([k, r_]) => `${opts.services[k] || k} $${r_.price}/${r_.per}`).join('; ')) : ''}</span></p>`).join('')}${body.project_id ? `<p class="small muted">Posted in the chat; your agent will search again.</p>` : ''}</div>`;
      opts = null; api('/api/test/mock-sellers').then(x => { opts = x; const keep = $('[data-made]', el)?.innerHTML; draw(); if (keep) $('[data-made]', el).innerHTML = keep; });
    } catch (er) { fail(er); prog.textContent = ''; btn.disabled = false; }
  });
}
