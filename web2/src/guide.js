// Supplier guide: lists every kind of factory by group; open one to see process, certificates, MOQ and lead time, clusters, and what we check for you.
import { $, $$, esc, I, LG, modal } from './core.js';
import { TYPES, GROUPS, ROWS } from './suppliers.js';

const L = (s) => s || '';

export function guideModal(focus = '') {
  const body = (q) => {
    const ql = q.trim().toLowerCase();
    const html = GROUPS.map(([g, keys]) => {
      const ks = keys.filter(k => !ql || JSON.stringify(TYPES[k]).toLowerCase().includes(ql));
      if (!ks.length) return '';
      return `<section class="gg"><h4>${esc(L(g))}</h4>${ks.map(k => { const t = TYPES[k];
        return `<details class="gt" id="gt-${k}" ${k === focus || (ql && ks.length < 4) ? 'open' : ''}><summary><b>${esc(L(t.n))}</b><span>${esc(L(t.p))}</span>${I.chev}</summary>
          <dl class="sup">${ROWS.map(([f, lab]) => `<div><dt>${esc(L(lab))}</dt><dd>${esc(L(t[f]))}</dd></div>`).join('')}</dl></details>`; }).join('')}</section>`;
    }).join('');
    return html || '<div class="empty">No such type</div>';
  };
  const mb = modal(`<div class="mh"><div><div class="eb">Supplier guide</div><h3>For each part, what kind of factory</h3></div><button class="x" data-x aria-label="Close">${I.x}</button></div>
    <div class="mc"><input class="gq" placeholder="Search: PCBA, moulding, battery, fabric, gems…" autocomplete="off"><p class="fine">MOQ and lead times are typical ranges; the factory’s quote decides. Your agent picks factories and sends RFQs by this table, and checks the “We check” column for each supplier while sourcing.</p><div class="gl-list" data-raw>${body('')}</div></div>`, { wide: true });
  const q = $('.gq', mb);
  q.addEventListener('input', () => { $('.gl-list', mb).innerHTML = body(q.value); });
  if (focus) setTimeout(() => $('#gt-' + focus, mb)?.scrollIntoView({ block: 'center' }), 60);
}
