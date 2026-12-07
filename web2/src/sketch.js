// Draw a sketch: draw freely on paper, then hand it to the agent (saved as a PNG file it reads and uses for renderings and 3D).
import { $, $$, I, modal, closeModal, toast } from './core.js';

export function sketchPad(done) {
  const mb = modal(`<div class="mh"><div><div class="eb">Sketch</div><h3>A rough sketch is enough — it understands</h3></div><button class="x" data-x aria-label="Close">${I.x}</button></div>
    <div class="mc sk"><div class="skw"><canvas id="skc"></canvas><span class="skh" id="skh">Draw here: outline, sizes, which colour where — writing is fine too</span></div>
      <div class="skb"><div class="seg" id="skp"><button data-w="2.2" class="on">Fine</button><button data-w="4.5">Bold</button><button data-w="-1">Erase</button></div>
        <button class="b gh sm" id="sku">Undo</button><button class="b gh sm" id="skx">Clear</button><span class="sp"></span><button class="b ac" id="skok">Give to agent</button></div></div>`, { wide: true, cls: 'mod-sk' });
  const cv = $('#skc', mb), wrap = cv.parentElement, g = cv.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  let W = 0, H = 0, strokes = [], cur = null, width = 2.2;
  const PAPER = '#F3F2EE', INK = '#1046C8';
  function size() { const r = wrap.getBoundingClientRect(); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; draw(); }
  function line(s) {
    const p = s.pts; if (!p.length) return;
    g.globalCompositeOperation = s.w < 0 ? 'destination-out' : 'source-over';
    g.strokeStyle = INK; g.lineWidth = (s.w < 0 ? 22 : s.w) * dpr; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(p[0][0] * dpr, p[0][1] * dpr);
    for (let i = 1; i < p.length - 1; i++) { const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2; g.quadraticCurveTo(p[i][0] * dpr, p[i][1] * dpr, mx * dpr, my * dpr); }
    if (p.length > 1) g.lineTo(p[p.length - 1][0] * dpr, p[p.length - 1][1] * dpr); else g.lineTo(p[0][0] * dpr + .1, p[0][1] * dpr);
    g.stroke(); g.globalCompositeOperation = 'source-over';
  }
  function draw() { g.clearRect(0, 0, cv.width, cv.height); for (const s of strokes) line(s); if (cur) line(cur); $('#skh', mb).hidden = strokes.length > 0 || !!cur; }
  const pt = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', (e) => { try { cv.setPointerCapture(e.pointerId); } catch { } cur = { w: width, pts: [pt(e)] }; draw(); });
  cv.addEventListener('pointermove', (e) => { if (!cur) return; const co = e.getCoalescedEvents?.() || []; for (const ce of (co.length ? co : [e])) cur.pts.push(pt(ce)); draw(); });
  const end = () => { if (cur) { strokes.push(cur); cur = null; draw(); } };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  $$('#skp button', mb).forEach(b => b.addEventListener('click', () => { width = +b.dataset.w; $$('#skp button', mb).forEach(x => x.classList.toggle('on', x === b)); }));
  $('#sku', mb).addEventListener('click', () => { strokes.pop(); draw(); });
  $('#skx', mb).addEventListener('click', () => { strokes = []; draw(); });
  $('#skok', mb).addEventListener('click', () => {
    if (!strokes.length) { toast('Draw something first', true); return; }
    // Saved as a PNG on paper colour (some vision models read a transparent background as black)
    const out = document.createElement('canvas'); out.width = cv.width; out.height = cv.height;
    const o = out.getContext('2d'); o.fillStyle = PAPER; o.fillRect(0, 0, out.width, out.height); o.drawImage(cv, 0, 0);
    out.toBlob((b) => { if (!b) return; const f = new File([b], `sketch-${new Date().toTimeString().slice(0, 5).replace(':', '')}.png`, { type: 'image/png' }); closeModal(); done(f); }, 'image/png');
  });
  new ResizeObserver(size).observe(wrap);
  size();
}
