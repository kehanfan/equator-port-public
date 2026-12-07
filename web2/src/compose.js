// Input box: say something / sketch / drop files / paste a link / speak; in the workspace you can also ask a human.
// On the landing page: submitting opens a project; in the workspace: it goes to your agent.
import { $, $$, esc, S, I, api, toast, fail, modal, closeModal, speech, fmtSize } from './core.js';
import { sketchPad } from './sketch.js';

let H = { start: null, send: null, human: null };
export function setHandlers(h) { Object.assign(H, h); }

const PH = {
  hero: ['e.g. A foldable camera drone, 500 to start, selling in the US', 'e.g. 10,000 × 500 ml bottles with my logo, in LA by month-end', 'e.g. Turn my hamster character into a plush, 300 to start', 'e.g. An 18K gold aquamarine ring, 50 pieces', 'e.g. A work jacket in three colours, 200 each'],
  ws: ['Talk to your agent, or drag in images, PDFs, videos…'],
};

export function composer(w) {
  const ws = w === 'ws';
  return `<div class="cmp ${ws ? 'cmp-ws' : 'cmp-hero'}" id="cp-${w}">
    <div class="pend" id="pend-${w}"></div>
    <textarea id="ta-${w}" rows="${ws ? 1 : 2}" placeholder="${esc(PH[ws ? 'ws' : 'hero'][0])}" aria-label="${ws ? 'Talk to your agent' : 'Say what you want made'}"></textarea>
    <div class="bar">
      <button class="ib" data-draw title="Draw a sketch">${I.pen}<span>Sketch</span></button>
      <button class="ib" data-attach title="Images, PDFs, drawings, video, sheets">${I.clip}<span>Files</span></button>
      <button class="ib hide-xs" data-link title="Paste a link">${I.link}<span>Link</span></button>
      ${speech ? `<button class="ib hide-xs" data-mic title="Speak">${I.mic}<span>Speak</span></button>` : ''}
      ${ws ? `<button class="ib" data-human title="Ask an Equator human">${I.human}<span>Ask a human</span></button>` : ''}
      <span class="sp"></span>
      <button class="go" data-send aria-label="${ws ? 'Send' : 'Start'}">${ws ? I.up : '<span>Start</span>' + I.up}</button>
    </div>
    <input type="file" id="file-${w}" multiple hidden>
  </div>`;
}

export function autosize(ta) { if (!ta) return; ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, ta.id === 'ta-ws' ? 180 : 220) + 'px'; }

function renderPend(w) {
  const box = $('#pend-' + w); if (!box) return;
  box.innerHTML = S.pend.map((f, i) => `<span class="pf">${f.type?.startsWith('image/') && f._url ? `<img src="${f._url}" alt="">` : I.doc}<b data-raw>${esc(f.name)}</b><i>${fmtSize(f.size)}</i><button data-rm="${i}" aria-label="Remove">${I.x}</button></span>`).join('');
  box.classList.toggle('on', S.pend.length > 0);
  $$('[data-rm]', box).forEach(b => b.addEventListener('click', () => { S.pend.splice(+b.dataset.rm, 1); renderPend(w); }));
}

// hold: files dragged or pasted in wait on the input box (tap × to remove) and go to the agent only on send; files picked with "Files" are sent straight away as before
export function addFiles(files, w, hold = false) {
  if (!files.length) return;
  if (w === 'ws' && S.pid && !hold) { H.send?.('', files); return; }
  if (w === 'ws' && S.pid) toast(`${files.length} file(s) attached — tap send to hand them to your agent`);
  for (const f of files) if (f.type?.startsWith('image/')) { try { f._url = URL.createObjectURL(f); } catch { } }
  S.pend.push(...files); renderPend(w); $('#ta-' + w)?.focus();
}

function submit(w) {
  const ta = $('#ta-' + w); const text = ta.value.trim();
  if (!text && !S.pend.length) { ta.focus(); ta.closest('.cmp')?.classList.add('nudge'); setTimeout(() => ta.closest('.cmp')?.classList.remove('nudge'), 500); return; }
  const files = S.pend.splice(0); ta.value = ''; autosize(ta); renderPend(w);
  if (w !== 'ws' || !S.pid) H.start?.(text, files); else H.send?.(text, files);
}

export function bindComposer(w) {
  const ta = $('#ta-' + w), fi = $('#file-' + w), cp = $('#cp-' + w);
  if (!ta) return;
  ta.addEventListener('input', () => autosize(ta));
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(w); } });
  ta.addEventListener('paste', (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs, w, true); } });
  $('[data-send]', cp).addEventListener('click', () => submit(w));
  $('[data-attach]', cp).addEventListener('click', () => fi.click());
  fi.addEventListener('change', () => { addFiles([...fi.files], w); fi.value = ''; });
  $('[data-link]', cp)?.addEventListener('click', () => askLink(w));
  $('[data-mic]', cp)?.addEventListener('click', (e) => toggleMic(ta, e.currentTarget));
  $('[data-draw]', cp).addEventListener('click', () => sketchPad((file) => addFiles([file], w)));
  $('[data-human]', cp)?.addEventListener('click', () => H.human?.());
  renderPend(w);
  // Placeholder examples rotate: anything goes
  if (w !== 'ws') {
    let i = 0; const list = PH.hero;
    const t = setInterval(() => { if (!document.body.contains(ta)) return clearInterval(t); if (ta.value || document.activeElement === ta) return; i = (i + 1) % list.length; ta.classList.add('ph-out'); setTimeout(() => { ta.setAttribute('placeholder', list[i]); ta.classList.remove('ph-out'); }, 260); }, 3600);
  }
}

export function askLink(w) {
  const mb = modal(`<div class="mh"><div><div class="eb">Paste a link</div><h3>A reference product, competitor or factory page</h3></div><button class="x" data-x aria-label="Close">${I.x}</button></div>
    <div class="mc"><div class="fm"><input id="lk" placeholder="https://…" autocomplete="off" inputmode="url"><div class="err" id="lkerr"></div><button class="b ac" id="lkok">Add to the brief</button></div></div>`);
  const ok = () => {
    const v = $('#lk').value.trim(); if (!/^https?:\/\//.test(v)) { $('#lkerr').textContent = 'Links must start with http'; return; } closeModal();
    if (S.pid && w === 'ws') api(`/api/projects/${S.pid}/link`, { method: 'POST', body: { url: v } }).then(() => toast('Link added to the brief')).catch(fail);
    else { const ta = $('#ta-' + w); ta.value = (ta.value + ' ' + v).trim(); autosize(ta); }
  };
  $('#lkok', mb).addEventListener('click', ok); $('#lk', mb).addEventListener('keydown', e => e.key === 'Enter' && ok()); $('#lk', mb).focus();
}

function toggleMic(ta, btn) {
  if (S.rec) { S.rec.stop(); return; }
  const r = new speech(); r.lang = 'en-US'; r.continuous = true; r.interimResults = true;
  const base = ta.value;
  r.onresult = (e) => { let t = ''; for (const x of e.results) t += x[0].transcript; ta.value = (base + ' ' + t).trim(); autosize(ta); };
  r.onend = () => { S.rec = null; btn.classList.remove('rec'); };
  r.onerror = (e) => toast(e.error === 'not-allowed' ? 'No microphone permission' : 'Didn’t catch that', true);
  try { r.start(); S.rec = r; btn.classList.add('rec'); } catch { toast('This browser can’t do voice input', true); }
}

// Drop files anywhere on the page
let dragN = 0;
const fbkOpen = () => document.body.classList.contains('fbk-open');
addEventListener('dragenter', (e) => { if (fbkOpen()) return; if ([...(e.dataTransfer?.types || [])].includes('Files')) { dragN++; $('#drop').hidden = false; } });
addEventListener('dragleave', () => { dragN = Math.max(0, dragN - 1); if (!dragN) $('#drop').hidden = true; });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); dragN = 0; $('#drop').hidden = true; if (fbkOpen() || e.target.closest?.('#fbk')) return; const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) addFiles(fs, S.pid ? 'ws' : 'hero', true); });
