// Additions to the whole flow (navigation, the sourcing funnel and the small sourcing cards are in funnel.js; here: what is waiting for you, the idea page, the decide page, instant feedback on clicks, decisions kept in the chat)
// 2026-12-02 user: "none of this can be clicked", "nothing happens after I click find makers", "no screening before the deal room", "the whole UX/UI flow ... basic respect for the user")
// Rules:
//   ① The road is the navigation: idea → brief → find makers → negotiate → decide → escrow → delivery; every cell is clickable, the section opens below it, and the selected cell is visible;
//   ② The top always says "what is waiting for you now", one button per thing, which goes straight to it; if nothing, say "nothing for you right now, the agent is ...";
//   ③ Every decision you clicked stays in the chat (what you clicked and what happened); nothing vanishes on click;
//   ④ Sourcing shows its process: how many were checked in the network → screening (pass or not, and why) → your decision → who it was sent to → who replied what;
//   ⑤ Every button reacts at once (the button changes state + says where to look); no reliance on toasts that flash by.
import { $, $$, esc, S, I, api, toast, fail, M, loc, heldStr, hm, LG } from './core.js';

export const STAGES = [
  ['idea', 'Idea'], ['brief', 'Brief'], ['find', 'Find makers'], ['talk', 'Negotiate'],
  ['decide', 'Decide'], ['escrow', 'Escrow'], ['deliver', 'Delivery'],
];
const stageName = (k) => { const s = STAGES.find(x => x[0] === k); return s ? s[1] : k; };
// Old four pages → new sections
export const TAB_OF = { brief: 'brief', deal: 'talk', money: 'escrow', brain: 'brain' };

// Each section: done or not, whether it needs you, what the cell says
export function stageInfo(d) {
  const p = d.project, th = d.threads || [], ap = d.approvals || [], od = d.orders || [], es = d.escrow || [], fu = d.funnel || [];
  const openAp = ap.filter(a => a.status === 'open');
  const drafts = (d.items || []).filter(i => i.author === 'agent' && i.status === 'draft' && !i.meta?.review);
  const signed = !!p.brief?.signoff && !p.brief.signoff.stale;
  const quoted = th.filter(t => t.offer && t.status !== 'declined');
  const passed = Math.max(0, ...fu.map(f => f.screen?.passed || 0));
  const due = [...es.filter(e => e.status === 'held').filter(e => od.some(o => !o.pay && o.id === e.order_id && ['waiting', 'delivered'].includes(o.status))), ...od.flatMap(o => (o.pay?.steps || []).filter(s => s.status === 'due' || (s.status === 'held' && s.ready)))];
  const st = {
    idea: { done: (d.chat || []).some(m => m.role === 'owner'), you: drafts.length + (p.asks || []).length, note: drafts.length ? `${drafts.length} draft(s)` : (p.asks || []).length ? `${p.asks.length} question(s)` : '' },
    brief: { done: signed, you: !signed && (p.score?.score || 0) >= 70 ? 1 : 0, note: signed ? 'v' + p.brief.signoff.v : p.score ? String(p.score.score) : '' },
    find: { done: th.length > 0, you: openAp.filter(a => a.kind === 'source').length, note: th.length ? `asked ${th.length}` : passed ? `${passed} can do it` : '' },
    talk: { done: od.length > 0, you: quoted.length && !od.length && !openAp.length ? 1 : 0, note: quoted.length ? `${quoted.length} quote(s)` : th.length ? 'waiting' : '' },
    decide: { done: od.length > 0, you: openAp.filter(a => a.kind !== 'source').length, note: openAp.length ? `${openAp.length} open` : ap.length ? `${ap.length}` : '' },
    escrow: { done: es.some(e => e.status === 'released'), you: due.length, note: heldStr(es) || '' },
    deliver: { done: od.length > 0 && od.every(o => ['done', 'cancelled'].includes(o.status)), you: od.filter(o => ['waiting', 'delivered'].includes(o.status)).length, note: od.length ? `${od.length} order(s)` : '' },
  };
  const now = STAGES.map(s => s[0]).find(k => !st[k].done) || 'deliver';
  return { st, now };
}

// What is waiting for you now (one button each)
export function todos(d) {
  const p = d.project, ap = (d.approvals || []).filter(a => a.status === 'open'), out = [];
  for (const a of ap) out.push({ t: a.title, k: a.kind === 'source' ? 'Sourcing needs your go' : 'Your decision', go: a.kind === 'source' ? 'find' : 'decide', key: a.kind === 'source' ? (a.meta?.key || '') : '', step: a.kind === 'source' ? 'decide' : '', b: 'Decide' });
  const drafts = (d.items || []).filter(i => i.author === 'agent' && i.status === 'draft' && !i.meta?.review);
  if (drafts.length) out.push({ t: drafts.map(i => i.name).slice(0, 2).join(', ') + (drafts.length > 2 ? ` +${drafts.length - 2}` : ''), k: 'Drafts to review', go: 'idea', b: 'Review' });
  if ((p.asks || []).length) out.push({ t: p.asks[0].q + (p.asks.length > 1 ? ` (+${p.asks.length - 1})` : ''), k: 'It asks you', go: 'chat', b: 'Answer' });
  const b = p.brief || {}, signed = !!b.signoff && !b.signoff.stale;
  const asked = (d.deal?.rooms || []).length || (d.threads || []).some(t => t.status !== 'declined');   // Inquiries already sent: stop saying "tick everything to send formal RFQs"
  if (!signed && !asked && (p.score?.score || 0) >= 70) { const left = (b.total || 0) - (b.confirmed || 0), lt = (b.lines_todo || []).length, pr = (b.proposals || []).length; out.push({ t: b.no_lines ? 'No purchase items yet — confirm them before sign-off' : left > 0 ? (left <= 3 && (b.todo || []).length ? `${left} left to tick: ${b.todo.slice(0, 3).map(k => p.schema?.[k]?.l?.en || p.labels?.[k]?.label || k).join(', ')}` : `${left} item(s) left to tick, then sign off for formal quotes`) : lt ? `${lt} purchase item(s) to confirm: ${(b.left || []).filter(x => x.kind === 'line').slice(0, 2).map(x => x.name).join(', ')}` : pr ? `${pr} suggestion(s) to resolve` : b.signoff?.stale ? 'Changed after sign-off — sign off again' : 'All ticked — sign off to send formal quotes', k: 'Brief', go: 'brief', key: left > 0 && left <= 3 ? (b.todo || [])[0] || '' : '', b: left > 0 && left <= 3 ? 'Tick it' : lt && !left ? 'Confirm' : 'Sign off' }); }
  for (const r of (d.deal?.rooms || []).filter(r => r.phase === 'deal')) { const ys = r.checklist.filter(x => x.waiting === 'buyer'); if (ys.length) out.unshift({ t: `${r.party}: ${ys.map(x => x.en).join(', ')}`, k: 'Contract: your turn', go: 'room', key: r.id, b: 'Open' }); const tm = r.terms[r.terms.length - 1]; if (tm?.state === 'proposed' && !tm.approvals?.buyer) out.unshift({ t: `${r.party}: terms v${tm.version}`, k: 'Terms to approve', go: 'room', key: r.id, b: 'Review' }); for (const x of (r.docs || []).filter(x => (x.type === 'PO' && x.status === 'draft') || (x.type === 'PI' && ['sent', 'partially_signed'].includes(x.status) && !x.signs?.buyer))) out.unshift({ t: `${x.type} ${x.number} · ${r.party}`, k: x.type === 'PO' ? 'PO to send & sign' : 'PI to sign', go: 'room', key: r.id, b: 'Sign' }); }
  const priceOff = (t) => (d.deal?.rooms || []).find(r => r.id === t.id)?.checklist?.find(x => x.key === 'unit_price')?.state === 'conflict';
  const th = d.threads || [], quoted = th.filter(t => t.offer && t.status !== 'declined' && !priceOff(t));
  const RS = d.deal?.rooms || [], MS = d.deal?.matches || [];
  for (const m of MS) if (m.text && m.candidates.some(c => c.state === 'candidate' && c.selected) && !RS.some(r => r.key === m.key)) out.push({ t: 'Tick sellers and send inquiries', k: 'Match', go: 'find', b: 'Pick' });
  if (RS.length && !RS.some(r => r.phase === 'deal')) { out.push({ t: `${RS.length} inquiry rooms — pick who enters the Deal Room`, k: 'Inquiry', go: 'talk', b: 'Open' }); return out.slice(0, 4); }
  if (quoted.length && !(d.orders || []).length && !ap.length && !RS.length) out.push({ t: `${quoted.length} quote(s) in`, k: 'Compare', go: 'talk', b: 'Compare' });
  for (const o of (d.orders || []).filter(o => o.pay)) for (const s of o.pay.steps) {
    if (s.status === 'due') out.unshift({ t: `${o.number} · ${s.name}`, k: 'Pay', go: 'order', key: o.id, b: 'Pay' });
    if (s.status === 'held' && s.ready) out.unshift({ t: `${o.number} · ${s.name}`, k: 'Confirm receipt', go: 'order', key: o.id, b: 'Confirm' });
    if (s.status === 'window') out.push({ t: `${o.number} · ${s.name}`, k: 'Objection period', go: 'order', key: o.id, b: 'View' });
  }
  return out.slice(0, 4);
}
export function todoHTML(d) {
  const ts = todos(d);
  const p = d.project;
  if (!ts.length) {
    const what = p.busy ? (p.live?.tool || 'Your agent is working') : (p.plan || []).find(s => s.status === 'waiting')?.text || (p.plan || []).find(s => s.status === 'doing')?.text || '';
    return `<div class="wu none"><span class="eb">${'Now'}</span><span>${'Nothing needs you'}${what ? ' · <span data-raw>' + esc(what) + '</span>' : ''}</span></div>`;
  }
  return `<div class="wu"><span class="eb">${`Waiting on you · ${ts.length}`}</span>${ts.map(x => `<button class="wi" data-go="${x.go}" data-key="${esc(x.key || '')}" data-step="${esc(x.step || '')}"><span class="k">${esc(x.k)}</span><span class="t" data-raw>${esc(x.t)}</span><span class="b2">${esc(x.b)} ${I.chev}</span></button>`).join('')}</div>`;
}

// ───── In the chat: decisions you made leave a line (they do not vanish on click) ─────
export function decisionRow(a) {
  return `<div class="m me dec"><div class="bd"><span class="eb">${'You decided'} · ${hm(a.answered_at)}</span><b>${esc(a.title)}</b><span class="c ok">${I.check}<span data-raw>${esc(a.answer || '')}</span></span></div></div>`;
}
