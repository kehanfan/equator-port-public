// Decision cards: the stack under the chat, the Decide section of the board and step ③ of sourcing all use the same card and the same clicks.
// After "Send formal RFQ / Rough check first": the card turns into "Sent · rough · 3 suppliers" at once and the board jumps to sourcing (no wait for the server).
import { $$, esc, S, I, api, toast, fail, M, loc, hm } from './core.js';
import { itemModal } from './forms.js';

export const KIND_EB = { release: 'Release', source: 'Start sourcing', human: 'Ask a human', choose: 'Your decision' };
export const MODE_NAME = { rough: 'Rough check', formal: 'Formal RFQ' };
export const keyOfSrc = (src) => src?.service ? 'svc:' + src.service : src?.line_id || 'main';

// Cards clicked but not yet confirmed by the server (approval id → { mode, n, ids, key, at })
export const sentOf = (id) => S.sent?.[id] || null;

export function apvCard(a) {
  const s = sentOf(a.id);
  if (s) return sentCard(s);
  const dn = S.doneAp?.[a.id];
  if (dn) return `<div class="apv done kind-${esc(a.kind)}"><div class="ah"><span class="eb">${KIND_EB[a.kind] || 'Your decision'}</span><b>${esc(a.title)}</b></div><div class="apst ${dn.ok ? 'ok' : ''}">${dn.ok ? I.check : '<span class="spin sm"></span>'}<span><b data-raw>${esc(dn.label)}</b>${dn.ok ? ' · <span data-raw>' + esc(dn.result || 'Got it — handed to your agent') + '</span>' : ' · Got it, working on it…'}</span></div></div>`;
  return `<div class="apv kind-${esc(a.kind)}"><div class="ah"><span class="eb">${KIND_EB[a.kind] || 'Your decision'}</span><b>${esc(a.title)}</b></div>
    ${a.body ? `<p class="${a.body.length > 90 ? 'clamp' : ''}" data-more>${esc(a.body)}</p>` : ''}
    ${a.action?.files?.length ? `<div class="af">${a.action.files.map(f => `<button data-doc="${esc(f.id)}">${I.doc}<span data-raw>${esc(f.name)}</span><span class="op">Open</span></button>`).join('')}</div>` : ''}
    <div class="ao">${(a.options || []).map((o, i) => `<button data-apv="${a.id}" data-i="${i}" class="${i === a.recommended ? 'rec' : ''}"><b>${esc(o.label)}${i === a.recommended ? '<em class="rt">Recommended</em>' : ''}</b>${o.amount != null ? `<span class="amt">${M(o.amount, o.currency)}${loc(o.amount, o.currency)}</span>` : ''}${o.detail ? `<span>${esc(o.detail)}</span>` : ''}</button>`).join('')}</div></div>`;
}
function sentCard(s) {
  return `<div class="apv sent"><div class="ah"><span class="eb ok">${I.check}Sent</span><b><span>${MODE_NAME[s.mode] || 'RFQ'}</span> · <span class="mono">${s.n}</span> <span>suppliers</span></b></div>
    <p class="small muted"><span class="spin"></span>Sending the RFQ now; as soon as they reply, “Who we asked” updates by itself.</p>
    <button class="lk" data-go-find="${esc(s.key)}" data-step="asked">See Sourcing ${I.chev}</button></div>`;
}
// Already answered (history in the Decide section of the board)
export function apvDone(a) {
  const st = { answered: 'You chose', expired: 'Expired', cancelled: 'Withdrawn' }[a.status] || a.status;
  return `<div class="apv done kind-${esc(a.kind)}"><div class="ah"><span class="eb">${KIND_EB[a.kind] || 'Your decision'}</span><b>${esc(a.title)}</b></div>
    <p class="ans"><span>${esc(st)}</span>${a.answer ? `: <b data-raw>${esc(a.answer)}</b>` : ''}${a.answered_at ? ` · <span class="mono">${hm(a.answered_at)}</span>` : ''}</p></div>`;
}

export function bindApv(box) {
  $$('.apv [data-doc]', box).forEach(b => b.addEventListener('click', () => itemModal(b.dataset.doc)));
  $$('p[data-more].clamp', box).forEach(p => p.addEventListener('click', () => p.classList.toggle('open')));
  $$('[data-go-find]', box).forEach(b => b.addEventListener('click', () => S.goStage?.('find', b.dataset.goFind, b.dataset.step || 'asked')));
  $$('[data-apv]', box).forEach(b => b.addEventListener('click', async () => {
    const ap = (S.d.approvals || []).find(x => x.id === b.dataset.apv), op = ap?.options?.[+b.dataset.i];
    // Before the first payment, verify identity (personal ID / company verification; one click in the demo); the dialog is in account.js
    if (op?.amount != null && ap.kind !== 'release' && !S.me?.kyc) {
      const ok = await import('../account.js').then(m => m.ensureVerified({ api, toast })).catch(() => true);
      if (!ok) return;
      if (S.me) S.me.kyc = 'verified';
    }
    b.disabled = true; b.classList.add('picked');
    const src = op?.source;
    if (!src) { S.doneAp = S.doneAp || {}; S.doneAp[ap.id] = { label: op?.label || '', ok: false }; S.rerender?.(); }
    if (src) {   // Send RFQ: turns into "Sent" at once and takes them to sourcing
      S.sent = S.sent || {};
      S.sent[ap.id] = { mode: src.mode, n: (src.party_ids || []).length, ids: src.party_ids || [], key: keyOfSrc(src), at: Date.now() };
      S.rerender?.();
      S.goStage?.('find', S.sent[ap.id].key, 'decide');
    }
    try { const r = await api(`/api/approvals/${b.dataset.apv}`, { method: 'POST', body: { index: +b.dataset.i } }); if (!src) { S.doneAp[ap.id] = { label: op?.label || '', ok: true, result: r.result }; S.rerender?.(); } else toast(r.result || 'Got it — handed to your agent'); }
    catch (e) { fail(e); if (src) { delete S.sent[ap.id]; } else delete S.doneAp?.[ap.id]; S.rerender?.(); b.disabled = false; b.classList.remove('picked'); }
  }));
}
