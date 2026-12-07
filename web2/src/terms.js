// Terms: jargon on the page gets a dotted underline; hover (or tap on phones) shows a plain one- or two-line explanation.
import { $, esc, I, modal } from './core.js';
import { TERMS, explain, findTerm, markTerms } from '../glossary.js';

let tmr = null, forEl = null;
function hide() { clearTimeout(tmr); tmr = setTimeout(() => { $('.glp')?.remove(); forEl = null; }, 160); }
function show(ab) {
  clearTimeout(tmr);
  if (forEl === ab && $('.glp')) return;
  $('.glp')?.remove();
  const t = findTerm(ab.dataset.g); if (!t) return;
  forEl = ab;
  const box = document.createElement('div'); box.className = 'glp'; box.setAttribute('role', 'tooltip');
  box.innerHTML = `<b data-raw>${esc(t.name)}</b><p data-raw>${esc(explain(t))}</p><button class="lk" data-allg>All terms ${I.chev}</button>`;
  document.body.appendChild(box);
  const r = ab.getBoundingClientRect(), w = Math.min(300, innerWidth - 24);
  box.style.width = w + 'px';
  box.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left)) + 'px';
  const below = r.bottom + 8 + box.offsetHeight < innerHeight;
  box.style.top = (below ? r.bottom + 6 : Math.max(12, r.top - box.offsetHeight - 6)) + 'px';
  requestAnimationFrame(() => box.classList.add('in'));
  box.addEventListener('mouseenter', () => clearTimeout(tmr));
  box.addEventListener('mouseleave', hide);
  box.querySelector('[data-allg]').addEventListener('click', (ev) => { ev.stopPropagation(); box.remove(); forEl = null; glossary(t.name); });
}
export function glossary(focus) {
  const groups = [...new Set(TERMS.map(t => t.group))];
  const body = (q) => groups.map(g => { const ts = TERMS.filter(t => t.group === g && (!q || (t.name + t.re + explain(t)).toLowerCase().includes(q.toLowerCase()))); return ts.length ? `<section class="gg"><h4>${esc(g)}</h4>${ts.map(t => `<div class="glr ${t.name === focus ? 'on' : ''}" id="gl-${esc(t.name.replace(/\W/g, '_'))}"><b data-raw>${esc(t.name)}</b><span data-raw>${esc(explain(t))}</span></div>`).join('')}</section>` : ''; }).join('') || '<div class="empty">No such term</div>';
  const mb = modal(`<div class="mh"><div><div class="eb">Glossary</div><h3>Look up any term you don’t know</h3></div><button class="x" data-x aria-label="Close">${I.x}</button></div>
    <div class="mc"><input class="gq" placeholder="Search: STL, FOB, AQL, tooling…" autocomplete="off"><div class="gll">${body('')}</div></div>`, { wide: true });
  const q = $('.gq', mb);
  q.addEventListener('input', () => { $('.gll', mb).innerHTML = body(q.value.trim()); });
  if (focus) setTimeout(() => $(`#gl-${focus.replace(/\W/g, '_')}`, mb)?.scrollIntoView({ block: 'center' }), 50);
}
export function initTerms() {
  let q = false;
  new MutationObserver(() => { if (q) return; q = true; requestAnimationFrame(() => { q = false; try { markTerms(document.body); } catch { } }); }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('mouseover', (e) => { const ab = e.target.closest?.('abbr.gl'); if (ab) show(ab); });
  document.addEventListener('scroll', () => { if (forEl) { $('.glp')?.remove(); forEl = null; } }, true);
  document.addEventListener('mouseout', (e) => { if (e.target.closest?.('abbr.gl') && !e.relatedTarget?.closest?.('.glp')) hide(); });
  document.addEventListener('focusin', (e) => { if (e.target.matches?.('abbr.gl')) show(e.target); });
  document.addEventListener('focusout', (e) => { if (e.target.matches?.('abbr.gl')) hide(); });
  document.addEventListener('click', (e) => {
    const ab = e.target.closest?.('abbr.gl');
    if (ab) { e.preventDefault(); e.stopPropagation(); show(ab); return; }
    if (!e.target.closest?.('.glp')) { $('.glp')?.remove(); forEl = null; }
  }, true);
}
