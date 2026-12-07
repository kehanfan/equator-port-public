// Board: at the top is "the thing" (what you gave → the agent's drafts, settling in place), below it one road: idea → standard brief → find makers → negotiate → decide → escrow → delivery (+ brain).
// The road is the board's table of contents: every cell is clickable and opens that section; the current cell is bright blue and its number is that section's live status ("3 asking", "2 quoted").
// 2026-12-02 user: "none of this can be clicked", "nothing happens after I click find makers", "there is no screening before the deal room; show this whole flow clearly".
import { $, $$, esc, S, I, api, toast, fail, M, loc, heldStr, locSum, usd, hm, LG, num, go, modal, closeModal } from './core.js';
import { MorphView } from './gl/morph.js';
import { GlobeView, CITY } from './gl/globe.js';
import { hasGL } from './gl/gl.js';
import { itemModal, view3d, noteModal, drawModal, lineModal, whyFlow, editField, KIND } from './forms.js';
import { askLink, addFiles } from './compose.js';
import { sketchPad } from './sketch.js';
import { guideModal } from './guide.js';
import { TYPES } from './suppliers.js';
import { funnels, funnelBlock, stages, STAGES as ROAD, ALIAS, TH_ST } from './funnel.js';
import { apvCard, apvDone, bindApv } from './apv.js';
import { todoHTML, todos } from './flow.js';

let pn = null, ctx = null, thing = null, globe = null, lastBody = '', lastTab = '';

export function leaveBoard() { thing?.dispose(); thing = null; globe?.dispose(); globe = null; pn = null; lastBody = ''; }
export function boardBadge() { const n = (S.d?.threads || []).length; const a = S.d ? todos(S.d).length : 0; return a ? `${a} waiting for you` : n ? `${n} negotiating` : ''; }   // The Board button on phones: say first how many things are waiting

export function mountBoard(el, c) {
  leaveBoard(); pn = el; ctx = c;
  pn.innerHTML = `<div class="thing"><div class="th-img gl-box" id="thimg"><div class="th-empty" id="thempty"><b>No picture yet</b><span>Sketch one, upload one, or let it render one</span></div></div>
      <div class="th-txt"><div class="tt" contenteditable="true" spellcheck="false" data-title></div><div class="meta" id="thmeta"></div><p class="sum" id="thsum"></p></div></div>
    <div id="waitu"></div>
    <ol class="road" id="road"></ol>
    <div class="pin"><div class="stg-h" id="pst"></div><div class="phead" id="phead"></div><div class="pbody" id="pbody"></div></div>`;
  S.goStage = goStage;
  for (const ev of ['wheel', 'touchmove']) pn.addEventListener(ev, () => { S.hold = null; }, { passive: true });   // If they scrolled themselves, do not pin
  const tt = $('[data-title]', pn);
  tt.addEventListener('focus', () => { S.editing = 'title'; });
  tt.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); tt.blur(); } });
  tt.addEventListener('blur', () => { S.editing = null; const v = tt.textContent.trim(); if (v !== (S.d.project.title || '')) api(`/api/projects/${S.pid}/title`, { method: 'POST', body: { title: v } }).catch(fail); });
  if (hasGL()) thing = new MorphView($('#thimg', pn), { lens: false, tilt: true, pad: .04, breathe: true });
  lastBody = ''; lastTab = '';
}

// The thing: their own images (sketches, photos) → the agent's renderings (approved ones first)
function pickImages(d) {
  const ok = (i) => !['rejected', 'replaced'].includes(i.status);
  const mine = (d.items || []).filter(i => i.author === 'owner' && i.kind === 'image' && ok(i)).slice(-1)[0];
  const gens = (d.items || []).filter(i => i.kind === 'generated' && ok(i));
  // The top shows the product itself: packaging, exploded views and barcodes are not the cover (12-02 UI test: after the packaging image was approved, the top image became a box)
  const prod = gens.filter(i => !['packaging', 'exploded', 'barcode'].includes(i.meta?.style));
  const pool = prod.length ? prod : mine ? [] : gens;   // No product draft: use their own image if they have one; never use a packaging draft as the cover
  const ai = pool.filter(i => i.status === 'read').slice(-1)[0] || pool.slice(-1)[0];
  const src = (i) => i ? (i.meta.previews ? `/api/view/${i.id}/0` : `/api/file/${i.id}`) : null;
  return { a: src(mine), b: src(ai), ai };
}
let shown = '';
function renderThing(d) {
  const p = d.project;
  const tt = $('[data-title]', pn);
  if (S.editing !== 'title') { tt.textContent = p.title || ''; tt.classList.toggle('empty', !p.title); }
  $('#thmeta', pn).innerHTML = `${p.category && p.category !== 'general' ? `<span class="c">${esc(p.category_name)}</span>` : ''}${p.mode ? `<span class="c ac">${MODE[p.mode] || esc(p.mode)}</span>` : ''}<span class="c ${p.status === 'active' ? 'ok' : 'dash'}">${p.status === 'active' ? 'In progress' : 'Draft'}</span>${p.brief?.signoff ? `<span class="c ${p.brief.signoff.stale ? 'warn' : 'ink'}">${p.brief.signoff.stale ? 'Changed since sign-off' : 'Sign-off v' + p.brief.signoff.v}</span>` : ''}`;
  $('#thsum', pn).textContent = p.summary || '';
  const { a, b, ai } = pickImages(d);
  const key = (a || '') + '|' + (b || '');
  $('#thempty', pn).hidden = !!(a || b);
  if (thing && key !== shown) {
    const first = !shown; shown = key;
    (async () => {
      if (a && b) { if (first) await thing.show(a, { dur: 0 }); else await thing.show(a, { dur: .6 }); await new Promise(r => setTimeout(r, 300)); await thing.show(b, { dur: 1.3 }); thing.lens?.(a); thing.opt.lens = true; }
      else if (a || b) await thing.show(a || b, { dur: first ? .9 : 1.2 });
    })();
  }
  $('#thimg', pn).classList.toggle('has-ai', !!b);
  $('#thimg', pn).dataset.ai = ai ? (ai.status === 'read' ? 'Approved draft' : 'AI draft · awaiting you') : '';
}
const MODE = { buy: 'Buy ready-made', modify: 'Modify', make: 'Make new', service: 'Service only', find: 'Specific factory' };

// The road: each cell opens its section; the current cell is bright blue; the selected cell has a white background
const RL = { en: ['Idea', 'Brief', 'Match', 'Deal Room', 'Decide', 'Escrow', 'Delivery', 'Brain'] };
function renderRoad(d) {
  const sg = stages(d); sg.pop();
  const cur = S.tab;
  const lb = RL[LG()];   // Cells are narrow: short names
  const h = sg.map((x, i) => `<li class="${x.st} ${x.k === cur ? 'sel' : ''} ${i && ['done', 'part'].includes(sg[i - 1].st) ? 'pd' : ''}"><button data-road="${x.k}" aria-current="${x.k === cur ? 'page' : 'false'}"><span class="nd">${x.st === 'done' ? I.check : x.st === 'now' ? '<i></i>' : i + 1}</span>${lb ? `<b data-raw>${lb[i]}</b>` : `<b>${x.t}</b>`}<em ${x.k === 'escrow' ? 'data-raw' : ''}>${esc(x.sub || '')}</em></button></li>`).join('')
    + `<li class="bn ${cur === 'brain' ? 'sel' : ''}"><button data-road="brain" aria-current="${cur === 'brain' ? 'page' : 'false'}"><span class="nd">${d.project.busy ? '<i></i>' : '·'}</span>${lb ? `<b data-raw>${lb[7]}</b>` : '<b>Brain</b>'}<em>${d.project.busy ? 'Thinking' : ''}</em></button></li>`;
  const road = $('#road', pn);
  if (road._h !== h) { road._h = h; road.innerHTML = h; $$('[data-road]', road).forEach(b => b.addEventListener('click', () => goStage(b.dataset.road))); }
  if (road._sel !== cur) { road._sel = cur; const li = $('li.sel', road); if (li) road.scrollTo({ left: Math.max(0, li.offsetLeft - (road.clientWidth - li.offsetWidth) / 2), behavior: road._init ? 'smooth' : 'auto' }); road._init = true; }
}
// What is waiting for you now (FLOW.md item 2): one line and one button each, which goes straight to where it can be done
function renderTodo(d) {
  const el = $('#waitu', pn); if (!el) return;
  const h = todoHTML(d);
  if (el._h === h) return; el._h = h; el.innerHTML = h;
  $$('[data-go]', el).forEach(b => b.addEventListener('click', () => { const g = b.dataset.go; if (g === 'room') { S.goRoom?.(b.dataset.key); return; } if (g === 'order') { go('/o/' + b.dataset.key); return; } if (g === 'chat') { ctx?.setM('chat'); $('#msgs')?.scrollTo({ top: 1e9 }); } else goStage(g, b.dataset.key || null, b.dataset.step || null); }));
}
// Open a section (optionally: which sourcing line and step; which supplier's chat in negotiation)
export function goStage(tab, key, step, thr, fromPop = false) {
  if (!pn) return;
  const was = S.tab;
  S.tab = ALIAS[tab] || tab;
  // 12-04 feedback "page navigation (back, drill-down)": section changes go into browser history, so Back returns to the previous section (no full reload)
  if (!fromPop && S.tab && S.tab !== was && new URLSearchParams(location.search).get('s') !== S.tab) { try { history.pushState(null, '', `${location.pathname}?s=${encodeURIComponent(S.tab)}`); } catch { } }
  S.focus = key != null || step || thr ? { key: key || '', step, thr } : null;
  S.hold = null;
  const toStep = !!S.focus;
  ctx?.setM('board');
  renderPanel(true);
  if (!toStep) { const y = $('.pin', pn).getBoundingClientRect().top - pn.getBoundingClientRect().top + pn.scrollTop - $('#road', pn).offsetHeight - 8; if (pn.scrollTop > y) pn.scrollTop = Math.max(0, y); }
}
// Jump to that step: go straight there (no smooth scroll, so the next poll's redraw does not interrupt it) and flash it; for 2.5 s after, redraws stay pinned there (the step gets shorter once sent)
function scrollToEl(el, flash = true) {
  const y = pn.scrollTop + el.getBoundingClientRect().top - pn.getBoundingClientRect().top - $('#road', pn).offsetHeight - 14;
  pn.scrollTop = Math.max(0, y);
  if (flash) { el.classList.remove('hi'); void el.offsetWidth; el.classList.add('hi'); setTimeout(() => el.classList.remove('hi'), 2200); }
}
function focusEl(fx, pb) {
  if (fx.thr) { const el = $(`details.thr[data-k="${CSS.escape(fx.thr)}"]`, pb); if (el) { el.open = true; return el; } const o = $('.outs', pb); if (o) o.open = true; return o; }
  const fr = fx.key && $(`.fr[data-k="${CSS.escape(fx.key)}"]`, pb);   // One item of the brief (arriving from "1 item left to tick: HS code")
  if (fr) { const dd = fr.closest('details'); if (dd) dd.open = true; return fr; }
  const fun = (fx.key && $(`.fun[data-fk="${CSS.escape(fx.key)}"]`, pb)) || $('.fun', pb);
  return (fun && fx.step && $(`[data-step="${fx.step}"]`, fun)) || fun;
}
const VIEWS = [...ROAD.map(x => x[0]), 'brain'];
const HEAD = {
  idea: 'What you first said, and the materials you gave.', brief: 'Your idea as a brief factories understand: every line has a source, and you tick it.',
  find: 'One track per purchase line: search the network → screen → you decide → who we asked → compare → negotiate.', talk: 'Every quote side by side; your agent talks directly to theirs, with translations.',
  decide: 'Everything that needs your yes, open ones first. The AI can’t move money on its own.', escrow: 'After both sign, money follows the signed plan: the deposit goes to the factory on arrival; the balance waits in escrow until the conditions are met.', deliver: 'Where each order is, and what the supplier has handed over.', brain: 'Its plan, every step it took, what it remembers about you, and the models it uses.',
};
const stageHead = (k) => { const i = ROAD.findIndex(x => x[0] === k); return `<span class="num">${i >= 0 ? String(i + 1).padStart(2, '0') : '··'}</span><h3>${i >= 0 ? ROAD[i][1] : 'Brain'}</h3><p>${HEAD[k] || ''}</p>`; };

export function renderPanel(force = false) {
  if (!pn || !S.d) return;
  const d = S.d;
  S.tab = ALIAS[S.tab] || S.tab;
  if (!VIEWS.includes(S.tab)) { const sg = stages(d); S.tab = ROAD[Math.min(sg[sg.length - 1].now, 6)][0]; }   // Just opened: land on the current section
  renderThing(d); renderTodo(d); renderRoad(d);
  if (S.editing && S.editing !== 'title' && pn.contains(document.activeElement)) return;
  if (S.tab !== lastTab) { lastTab = S.tab; lastBody = ''; globe?.dispose(); globe = null; $('#phead', pn).innerHTML = ''; $('#pst', pn).innerHTML = stageHead(S.tab); }
  // 2026-12-02: the globe covered the first screen (the six sourcing steps were pushed down). The sourcing section now starts with the six steps
  const V = { idea: ideaView, brief: briefTab, find: findView, talk: talkView, decide: decideView, escrow: escrowView, deliver: deliverView, brain: brainTab };
  const body = V[S.tab](d);
  if (body === lastBody && !force) return;
  lastBody = body;
  const pb = $('#pbody', pn);
  const top = pn.scrollTop;
  const open = new Set($$('details[open]', pb).map(x => x.dataset.k));
  pb.innerHTML = body;
  $$('details[data-k]', pb).forEach(x => { if (open.has(x.dataset.k)) x.open = true; });
  bindCommon(pb);
  ({ idea: bindBrief, brief: bindBrief, find: bindDeal, talk: bindDeal, decide: () => {}, escrow: bindMoney, deliver: bindMoney, brain: bindBrain })[S.tab](pb);
  pn.scrollTop = top;
  const fx = S.focus;
  if (fx) { S.focus = null; S.hold = { ...fx, tab: S.tab, until: Date.now() + 2500 }; const el = focusEl(fx, pb); if (el) scrollToEl(el); }
  else if (S.hold && S.hold.tab === S.tab && Date.now() < S.hold.until) { const el = focusEl(S.hold, pb); if (el) scrollToEl(el, false); }
}
function bindCommon(pb) {
  $$('[data-room]', pb).forEach(x => x.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); S.goRoom?.(x.dataset.room); }));
  $$('[data-mpick]', pb).forEach(x => x.addEventListener('change', () => { const k = x.dataset.mpick; const ids = $$(`[data-mpick="${CSS.escape(k)}"]:checked:not(:disabled)`, pb).map(i => i.value); api(`/api/projects/${S.pid}/match/select`, { method: 'POST', body: { key: k, party_ids: ids } }).catch(fail); }));
  $$('[data-gobrief]', pb).forEach(x => x.addEventListener('click', () => goStage('brief')));
  $$('[data-msend]', pb).forEach(x => x.addEventListener('click', async () => { const k = x.dataset.msend; const ids = $$(`[data-mpick="${CSS.escape(k)}"]:checked:not(:disabled)`, pb).map(i => i.value); if (!ids.length) { toast('Tick the factories to ask first', true); return; } x.disabled = true; x.innerHTML = '<span class="spin sm"></span> Sending…'; try { const r = await api(`/api/projects/${S.pid}/match/send`, { method: 'POST', body: { key: k, party_ids: ids } }); toast(`Sent to ${r.opened.map(o => o.party).join(', ')}: one inquiry room per factory`); goStage('talk'); } catch (e) { fail(e); x.disabled = false; x.textContent = 'Send the inquiry to the ticked factories'; } }));
  $$('[data-enter]', pb).forEach(x => x.addEventListener('click', async () => { const k = x.dataset.enter; const ids = $$(`[data-epick="${CSS.escape(k)}"]:checked`, pb).map(i => i.value); if (!ids.length) { toast('Tick the factories to take into the Deal Room first', true); return; } x.disabled = true; x.innerHTML = '<span class="spin sm"></span> Entering…'; try { await api(`/api/projects/${S.pid}/deal/enter`, { method: 'POST', body: { key: k, thread_ids: ids } }); S.goRoom?.(ids[0]); } catch (e) { fail(e); x.disabled = false; x.textContent = 'Take the ticked ones into the Deal Room'; } }));
  $$('[data-tab-go]', pb).forEach(x => x.addEventListener('click', () => goStage(x.dataset.tabGo)));
  $$('[data-doc]', pb).filter(x => !x.closest('.apv')).forEach(x => x.addEventListener('click', () => itemModal(x.dataset.doc)));
  $$('[data-thr]', pb).forEach(x => x.addEventListener('click', () => goStage('talk', null, null, x.dataset.thr)));
  $$('[data-startsrc]', pb).forEach(x => x.addEventListener('click', async () => {
    const st = x.dataset.st || 'go';
    if (st === 'left') { const box = $('.sc-left', pb); if (box) scrollToEl(box); toast('Sort these out first: tap one to jump to it; for purchase lines just tap “Confirm”'); return; }
    if (st === 'nolines') { x.disabled = true; ctx.send('List what I’m buying as purchase lines (the main factory and anything sourced separately); I’ll confirm.'); toast('Asked your agent to list the purchase lines'); return; }
    x.disabled = true;
    if (st === 'sign') { try { const r = await api(`/api/projects/${S.pid}/signoff`, { method: 'POST', body: {} }); toast(`Sign-off v${r.v}`); } catch (er) { x.disabled = false; fail(er); return; } }
    const rt = x.dataset.route || 'src';
    if (rt !== 'src') { x.disabled = false; if (st === 'sign') { try { S.d = await api('/api/projects/' + S.pid); } catch { } } }
    goRoute(rt, ctx);
  }));
  $$('[data-alt]', pb).forEach(x => x.addEventListener('click', async () => {
    const k = x.dataset.alt;
    if (k === 'src' && S.d?.project?.track) { try { await api(`/api/projects/${S.pid}/track`, { method: 'POST', body: { track: '' } }); } catch (er) { fail(er); return; } }
    goRoute(k, ctx);
  }));
  bindApv(pb);
  $$('[data-guide]', pb).forEach(x => x.addEventListener('click', () => guideModal(x.dataset.guide)));
}
const post = (path, body) => api(`/api/projects/${S.pid}/${path}`, { method: 'POST', body }).catch(fail);

// ───────────── Brief ─────────────
const SRC = { user: ['You said', 'said'], profile: ['Remembered', 'said'], file: ['From file', 'file'], look: ['AI read image', 'look'], party: ['Factory said', 'party'], ai: ['AI guess', 'ai'], template: ['AI guess', 'ai'], agent: ['AI guess', 'ai'] };
const optLabel = (o) => o.en || o.code;
function stChip(f) {
  if (!f) return '<span class="st miss">Missing</span>';
  if (f.state === 'na') return '<span class="st na">N/A</span>';
  if (f.state === 'handoff') { const to = f.to || 'factory'; return `<span class="st hand">${{ factory: 'Factory to propose', service: 'Third party', person: 'A person' }[to]}${f.by ? ' · ' + esc(f.by) : ''}</span>`; }
  if (!f.why && !(f.confirmed || f.locked)) return '<span class="st s-ai" title="Written before sources were tracked">AI tidied · not verified</span>';
  const s = SRC[f.src] || (f.state === 'known' ? SRC.user : SRC.ai);
  return `<span class="st s-${s[1]}">${s[0]}</span>`;
}
function fmtVal(key, f) {
  const sc = S.d.project.schema?.[key] || {}, v = f.v;
  if (!v) return null;
  if (v.codes) return [...v.codes.map(c => (sc.options || []).find(o => o.code === c)).filter(Boolean).map(o => `<span class="vc" data-raw>${esc(optLabel(o))}</span>`), ...(v.other || []).map(x => `<span class="vc o" data-raw>${esc(x)}</span>`)].join('') + (v.detail ? `<span class="vd" data-raw>${esc(v.detail)}</span>` : '');
  if (v.n != null) return `<span class="mono">${Number(v.n).toLocaleString('en-US')}</span> ${esc(v.unit || '')}`;
  if (v.l != null || v.h != null || v.w != null || v.d != null || v.t != null) return `<span class="mono">${esc(f.value)}</span>`;
  if (v.date) return `<span class="mono">${esc(v.date)}</span>`;
  if (v.asap) return 'ASAP';
  if (v.items) return v.items.map(id => { const it = (S.d.items || []).find(x => x.id === id); return `<button class="vref" data-item="${esc(id)}" data-raw>${esc(it?.name || id)}</button>`; }).join('');
  if (v.text != null) return `<span data-raw>${esc(v.text)}</span>`;
  return `<span class="mono">${esc(f.value)}</span>`;
}
function reasoning(key, w, label = 'Show reasoning') {
  if (!w || !((w.basis || []).length || w.logic)) return '';
  const FROM = { said: 'You said', memory: 'Remembered', file: 'From file', look: 'AI read image', party: 'Factory said', template: 'Category norm', rule: 'Common rule' };
  const checkable = (b) => ['said', 'file', 'party', 'memory'].includes(b.from);
  return `<details class="why" data-k="why-${esc(key)}"><summary>${label}${w.confidence ? ` · confidence ${{ high: 'high', mid: 'medium', low: 'low' }[w.confidence]}` : ''}</summary>
    ${(w.basis || []).length ? `<div class="wh"><span class="eb">Basis</span><ol class="wb">${w.basis.map(b => `<li class="${b.ok ? 'ok' : checkable(b) ? 'bad' : ''}"><span class="wf">${FROM[b.from] || esc(b.from)}</span>${b.quote ? `<q data-raw>${esc(b.quote)}</q>` : ''}${b.text ? `<span data-raw>${esc(b.text)}</span>` : ''}${checkable(b) || b.from === 'look' ? `<span class="wk">${b.ok ? '✓ Platform checked the source' : '✗ Not found in the source — treated as a guess'}</span>` : ''}</li>`).join('')}</ol></div>` : ''}
    ${w.logic ? `<div class="wh"><span class="eb">Reasoning</span><span data-raw>${esc(w.logic)}</span></div>` : ''}
    ${w.assume?.length ? `<div class="wh"><span class="eb">Assumes</span><span data-raw>${w.assume.map(esc).join('; ')}</span></div>` : ''}
    ${w.alt?.length ? `<div class="wh"><span class="eb">Alternatives</span><span data-raw>${w.alt.map(esc).join(' / ')}</span></div>` : ''}</details>`;
}
const WHO = { ai: ['AI drafts', 'ai'], owner: ['You decide', 'owner'], factory: ['Factory quotes', 'factory'], service: ['Find a service', 'service'], source: ['To source', 'source'] };
// 12-04 feedback "simplify: use icons for status (AI, human)": tags in the still-needed list keep only the icon; the words go in the hover tooltip
const SV = (d) => `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const WHO_I = {
  owner: SV('<circle cx="8" cy="5.2" r="2.6"/><path d="M3 14c.6-2.8 2.6-4.3 5-4.3s4.4 1.5 5 4.3"/>'),
  ai: SV('<path d="M8 1.8l1.4 3.6 3.6 1.4-3.6 1.4L8 11.8 6.6 8.2 3 6.8l3.6-1.4z"/><path d="M12.6 11.2l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z"/>'),
  factory: SV('<path d="M2 14V7.5l3.5 2.2V7.5L9 9.7V4h3.2v10z"/><path d="M2 14h12"/>'),
  service: SV('<path d="M2.5 8.5l3-3 2.5 1.5 2.5-1.5 3 3"/><path d="M5.5 8.5l2.5 2.5 2.5-2.5"/>'),
  source: SV('<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>'),
};
const whoBadge = (w) => { const k = WHO[w] ? w : 'owner'; return `<em class="ic" title="${WHO[k][0]}" aria-label="${WHO[k][0]}">${WHO_I[k]}</em>`; };
function scoreBlock(d) {
  const p = d.project, sc = p.score, b = p.brief; if (!sc || !b) return '';
  const G = [['estimate', 'Rough estimate', 30], ['rfq', 'RFQ', 70], ['sample', 'Sample', 85], ['order', 'Order', 95]];
  const nx = sc.next, g = nx ? sc.gates[nx] : null;
  const todo = (sc.todo || []).slice(0, 6), unconf = g?.unconfirmed || [];
  const so = b.signoff, signed = !!so && !so.stale, lf = b.left || [];
  return `<div class="score card">
    <div class="sc1"><div class="big"><b class="mono">${sc.score}</b><span>/ 100</span></div><div><span class="eb">RFQ readiness</span><p>${g ? `Next gate: ${esc(g.name)}` : 'All four gates passed'}</p></div></div>
    <div class="track"><i style="width:${sc.score}%"></i>${G.map(([k, zh, m]) => `<span class="gt ${sc.gates[k]?.ok ? 'ok' : k === nx ? 'nx' : ''}" style="left:${m}%"><b>${sc.gates[k]?.ok ? '✓ ' : ''}${zh}</b><em>${m}</em></span>`).join('')}</div>
    ${g ? `<div class="sc2"><span class="lab">Missing</span>${todo.map(t => `<button class="td w-${(WHO[t.who] || WHO.owner)[1]}" data-td="${esc(t.key)}" data-who="${esc(t.who)}" data-label="${esc(t.label)}" title="${esc(t.how || '')}"><span data-raw>${esc(t.label)}</span>${whoBadge(t.who)}</button>`).join('')}${unconf.length ? `<span class="small muted">Plus <b class="mono">${unconf.length}</b> required items to tick</span>` : ''}</div>` : ''}
    <div class="sc3"><span>Confirmed <b class="mono">${b.confirmed}</b> / ${b.total} items${b.lines_todo.length ? ` · <button class="lk" data-tab-go="find">Line item <b class="mono">${b.lines_todo.length}</b> to confirm</button>` : ''}${b.proposals.length ? ` · <b class="mono">${b.proposals.length}</b> suggestions pending` : ''}</span>
      ${so ? `<span class="so ${so.stale ? 'stale' : ''}">${so.stale ? `Sign-off v${so.v} then changed ${so.changed.length} items` : `✓ Signed off v${so.v}`}</span>` : ''}
      <button class="b sm ${b.can_signoff ? 'ac' : 'gh'}" data-signoff ${b.can_signoff ? '' : 'disabled'} title="Sign-off needs every item, detail and purchase line ticked">${so && !so.stale ? 'Signed off' : `Sign-off v${(so?.v || 0) + 1}`}</button></div>
    ${!signed && lf.length ? `<div class="sc-left"><span class="lab">Still needed before finalizing: <b class="mono">${lf.length}</b> items</span><div class="lfs">${lf.slice(0, 8).map(x => x.kind === 'line' ? `<span class="lf ln"><em>Line item</em><b data-raw>${esc(x.name)}</b><button class="b sm ac" data-lok="${esc(x.key)}">${I.check}Confirm</button></span>` : `<button class="lf" data-lgo="${esc(x.key)}"><b data-raw>${esc(x.name)}</b><em>${x.kind === 'proposal' ? 'suggestion pending' : 'not ticked'}</em></button>`).join('')}${lf.length > 8 ? `<span class="small muted">Still ${lf.length - 8} items — scroll down</span>` : ''}</div></div>` : ''}
    ${sc4(d, signed, lf)}
  </div>`;
}
// Buttons in the sign-off area follow the entry route (12-04: sample tenders and factory visits also start with the brief and are launched here after sign-off; results come back to this project)
const ROUTE = { samples: 'Start a sample tender', visit: 'Plan factory visits', src: 'Start sourcing' };
function sc4(d, signed, lf) {
  const p = d.project, b = p.brief, tr = p.track || '', rt = tr || 'src', lk = d.links || { samples: [], visits: [] };
  const t = lk.samples.find(x => ['open', 'sampling', 'awarded'].includes(x.status)), v = lk.visits.find(x => x.status !== 'cancelled');
  let main;
  if (signed && rt === 'samples' && t) main = `<button class="b ac" data-path="/samples/${esc(t.id)}">${I.globe}View sample tender (${t.quoted}/${t.invited} quoted${t.won ? `, chosen: ${esc(t.won)}` : ''})</button>`;
  else if (signed && rt === 'visit' && v) main = `<button class="b ac" data-path="/visit/${esc(v.id)}">${I.globe}View visit plan (${v.confirmed}/${v.stops} confirmed)</button>`;
  else main = `<button class="b ${signed || b.can_signoff ? 'ac' : 'gh'}" data-startsrc data-route="${rt}" data-st="${signed ? 'go' : b.no_lines ? 'nolines' : b.can_signoff ? 'sign' : 'left'}">${I.globe}${signed ? ROUTE[rt] : b.no_lines ? 'List what you’re buying first' : b.can_signoff ? `Sign off · ${ROUTE[rt]}` : `${lf.length} item(s) left · ${ROUTE[rt]}`}</button>`;
  const why = tr ? '' : '<button class="lk" data-whyflow>Why complete and sign off before sourcing?</button>';
  const alt = signed ? ['samples', 'visit', 'src'].filter(k => k !== rt).map(k => `<button class="lk" data-alt="${k}">${k === 'samples' ? 'Also get samples from factories' : k === 'visit' ? 'Also plan factory visits' : tr ? 'Switch to comparing quotes' : 'Compare quotes'}</button>`).join('<span class="muted">·</span>') : '';
  const note = tr && !signed ? `<p class="sc-trk">${tr === 'samples' ? 'This is a <b>Sample tender</b>: first complete and finalize the brief; then matching factories quote samples against that version. Your budget and target price are never sent.' : 'This is a<b>Factory visit</b>: first complete and finalize the brief; then we suggest factories on one route from that version, and the on-site checklist comes from it too.'}</p>` : '';
  const rows = [...lk.samples.map(x => `<button class="sc-ln" data-path="/samples/${esc(x.id)}"><em>Sample tender</em><span>Brief v${x.brief_v} · invited ${x.invited}, ${x.quoted} quoted${x.sampling ? `, ${x.sampling} shipping samples` : ''}${x.received ? `, samples received: ${x.received} ` : ''}${x.won ? `, chosen: ${esc(x.won)}` : ''}</span><b>View ›</b></button>`),
    ...lk.visits.map(x => `<button class="sc-ln" data-path="/visit/${esc(x.id)}"><em>Factory visits</em><span>${x.mode === 'video' ? 'Video' : esc(x.city)} ${esc(x.start)} · ${x.confirmed}/${x.stops} confirmed${x.recorded ? `, notes on ${x.recorded} suppliers` : ''}${x.interested ? `, liked ${x.interested} suppliers` : ''}</span><b>View ›</b></button>`)].join('');
  return `${note}<div class="sc4">${main}${why}${alt ? `<span class="sc-alt">${alt}</span>` : ''}</div>${rows ? `<div class="sc-lns">${rows}</div>` : ''}`;
}
// Start a sample tender: samples per factory, sample-fee cap, and factories you know yourself (sent from the signed-off brief; budget and target price are never sent)
function sampleLaunch() {
  const v = S.d?.project?.brief?.signoff?.v || '';
  const box = modal(`<div class="mh"><div><div class="eb">Sample tender · Brief v${v}</div><h3>Start a sample tender</h3></div><button class="x" data-x aria-label="Close">${I.x}</button></div>
    <div class="mc"><div class="sl-m">
    <p class="muted small">Based on final brief v${v}  — sent to matching factories; each quotes a sample fee, days to ship and an indicative bulk price. Your budget and target price are never sent. Sample fees you pay stay with the platform and reach a factory only after it ships and gives a tracking number.</p>
    <div class="vt-row"><label class="vt-f"><span>Samples per factory</span><input type="number" id="sl-n" min="1" max="10" value="2"></label><label class="vt-f"><span>Max sample fee per factory (USD, optional)</span><input id="sl-budget" inputmode="decimal" placeholder="e.g. 100"></label></div>
    <div class="vt-f"><span>Also invite a factory you know (optional)</span><div class="vt-row"><input id="sl-oname" placeholder="Factory name"><input id="sl-ocontact" placeholder="Contact, phone or WeChat"></div></div>
    <div class="sl-acts"><button class="b gh" data-x>Not now</button><button class="b ac" id="sl-go">Send — ask factories to quote samples</button></div></div></div>`);
  $('#sl-go', box).addEventListener('click', async (e) => {
    const bt = e.currentTarget; bt.disabled = true; bt.textContent = 'Sending…';
    const name = $('#sl-oname', box).value.trim();
    try {
      const r = await api(`/api/projects/${S.pid}/samples`, { method: 'POST', body: { samples_per: $('#sl-n', box).value, budget: $('#sl-budget', box).value.trim(), own: name ? [{ name, contact: $('#sl-ocontact', box).value.trim() }] : [] } });
      closeModal(); toast(r.existed ? 'This project already has a sample tender running' : `Sent: invited ${r.bids.length} suppliers`); go('/samples/' + r.id);
    } catch (er) { bt.disabled = false; bt.textContent = 'Send — ask factories to quote samples'; fail(er); }
  });
}
function goRoute(rt, ctx) {
  if (rt === 'samples') return sampleLaunch();
  if (rt === 'visit') return go(`/visit?project=${S.pid}`);
  ctx.send('I want to start sourcing: pick the right factories, write the RFQ and give me a card to approve.'); toast('Told your agent — it will give you a “Start sourcing?” card when ready');
}
function briefTab(d) {
  const mine = (d.items || []).filter(i => i.author !== 'party' && !['draft', 'rejected', 'replaced'].includes(i.status));
  const p = d.project, labels = p.labels || {}, fields = p.fields || {};
  const missing = new Set([...(p.score?.gates?.rfq?.missing || []).map(m => m.key), ...(p.score?.gates?.estimate?.missing || []).map(m => m.key)]);
  const groups = (p.groups || []).map(g => ({ g, rows: Object.values(fields).filter(f => f.group === g.id && labels[f.key]), odd: Object.values(fields).filter(f => f.group === g.id && !labels[f.key]), miss: [...missing].filter(k => !fields[k] && labels[k]?.group === g.id) })).filter(x => x.rows.length || x.miss.length || x.odd.length);
  return `${scoreBlock(d)}
  <p class="basis"><span>Based on: </span><button class="lk" data-tab-go="idea"><span>your own words and</span> <b class="mono">${mine.length}</b> <span>materials</span> ${I.chev}</button></p>
  <section class="sec"><div class="sh"><h3>Brief</h3><span class="small muted">Tick every item · tap a value to edit it · for AI guesses tap “Show reasoning”</span></div>
    <div class="legend"><span class="st s-said">You said</span><span class="st s-file">From file</span><span class="st s-look">AI read image</span><span class="st s-ai">AI guess</span><span class="st s-party">Factory said</span><span class="st hand">Factory to propose</span><span class="st miss">Missing</span><span class="cf ok">${I.check}Confirmed by you</span></div>
    ${groups.length ? groups.map(({ g, rows, miss, odd }) => { const n = rows.filter(f => f.state !== 'na' && !(f.confirmed || f.locked) && !f.proposal).length;
      return `<div class="grp"><div class="gh"><span>${esc(g.name)}</span><i></i>${n ? `<button class="lk" data-okg="${esc(g.id)}">Confirm all ${n} in this group</button>` : ''}</div>${rows.map(f => fieldRow(f.key, f.label, f)).join('')}${miss.map(k => fieldRow(k, labels[k]?.label || k, null)).join('')}${odd.map(f => `<div class="fr odd"><div class="k" data-raw>${esc(f.label)}</div><div class="v"><span data-raw>${esc(f.value)}</span><span class="st legacy">Not a standard item; your agent will merge it</span></div><div class="s"></div></div>`).join('')}</div>`; }).join('') : '<div class="empty">Your agent is reading and filling this in — it will appear here shortly.</div>'}
  </section>
  ${(p.estimate?.unit || p.risks?.length || p.conflicts?.length) ? `<section class="sec"><div class="sh"><h3>Rough estimate</h3><span class="small muted">${esc(p.estimate?.basis || 'Rough estimate, not a quote')}</span></div>
    ${p.estimate?.unit ? `<div class="est"><div><span class="eb">Unit price</span><b>${esc(p.estimate.unit)}</b></div><div><span class="eb">One-time</span><b>${esc(p.estimate.one_time || '—')}</b></div><div><span class="eb">Timing</span><b>${esc(p.estimate.timeline || '—')}</b></div></div>` : ''}
    ${p.conflicts?.length ? `<div class="qs conf">${p.conflicts.map(c => `<div class="q"><div class="qt">Check: ${esc(c.what)}</div><div class="op">${(c.options || []).map(o => `<button data-pick="${esc(c.what)} → ${esc(o)}">${esc(o)}</button>`).join('')}</div></div>`).join('')}</div>` : ''}
    ${p.risks?.length ? `<ul class="risk">${p.risks.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</section>` : ''}`;
}
// Idea: their own words and materials
function ideaView(d) {
  const said = (d.chat || []).filter(m => m.role === 'owner' && !m.meta?.upload && String(m.text || '').trim());
  const mine = (d.items || []).filter(i => i.author !== 'party' && !['draft', 'rejected', 'replaced'].includes(i.status));
  const row = (m) => `<div class="sd"><span class="tm mono">${m.created_at ? hm(m.created_at) : ''}</span><p data-raw>${esc(m.text)}</p></div>`;
  const first = said[0], rest = said.slice(1);
  return `<section class="sec first"><div class="sh"><h3>You said</h3><span class="small muted">Word for word, unedited</span></div>
    ${first ? `<div class="said">${row(first)}</div>${rest.length ? `<details class="more" data-k="said"><summary><span>Later:</span> <b class="mono">${rest.length}</b> <span>messages</span> · <span>show</span></summary><div class="said">${rest.map(row).join('')}</div></details>` : ''}` : '<div class="empty">Nothing yet. Say a line, sketch, or drop a file on the left.</div>'}</section>
  <section class="sec"><div class="sh"><h3>Files</h3><span class="small muted"><b class="mono">${mine.length}</b> <span>materials</span> · <span>shown as-is to the other side’s agent</span></span></div>
    ${mine.length ? `<div class="mats">${mine.map(matTile).join('')}</div>` : ''}
    <div class="adds"><button data-add="file">${I.clip}<span>Images, PDF, drawings, video</span></button><button data-add="sketch">${I.pen}<span>Sketch</span></button><button data-add="link">${I.link}<span>Link</span></button><button data-add="note">${I.doc}<span>A note</span></button>${d.can_draw ? `<button class="ai" data-add="draw">${I.plus}<span>Let it render one</span></button>` : ''}</div></section>`;
}
function fieldRow(key, label, f) {
  const p = S.d.project, sc = p.schema?.[key] || {}, priv = f?.private || p.labels?.[key]?.private;
  const lab = (LG() !== 'zh' && sc.l?.[LG()]) || label;
  const sure = f && (f.confirmed || f.locked);
  const fv = f ? fmtVal(key, f) : null;
  const val = !f ? '<span class="miss-t">Tap to fill in</span>' : fv != null ? (fv || '—') : f.value ? `<span data-raw>${esc(f.value)}</span><span class="st legacy">Format pending</span>` : f.state === 'handoff' ? 'Supplier to propose' : '—';
  const dets = (f?.details || []).map(dd => `<div class="dt"><span class="dl" data-raw>${esc(dd.label)}</span><span class="dv" data-raw>${esc(dd.value)}</span>${dd.confirmed ? '' : '<span class="cf todo sm">To confirm</span>'}</div>`).join('');
  const prop = f?.proposal ? `<div class="prop"><span class="eb">Agent suggests</span><b data-raw>${esc(f.proposal.value)}</b>${reasoning(key + '-p', f.proposal.why, 'Why change')}<span class="pa"><button class="b ac sm" data-prop="${esc(key)}" data-acc="1">Use this</button><button class="b gh sm" data-prop="${esc(key)}" data-acc="0">Keep mine</button></span></div>` : '';
  const conf = !f || f.state === 'na' ? '' : sure ? (f.confirmed_by === 'chat' ? `<span class="cf ok" title="${esc(f.confirm_quote || '')}">${I.check}Confirmed by you in chat</span>` : `<span class="cf ok">${I.check}Confirmed by you</span>`) : f.proposal ? '' : `<button class="cf todo" data-ok="${esc(key)}">${I.check}Confirm</button>`;
  return `<div class="fr ${sure ? 'sure' : ''} ${f ? '' : 'none'}" data-k="${esc(key)}" data-label="${esc(lab)}"><div class="k" data-raw>${esc(lab)}${priv ? '<span class="nt">Platform only — factories never see it</span>' : ''}</div>
    <div class="v ${f ? '' : 'miss'}"><div class="vv" tabindex="0" role="button" data-edit>${val}</div>${dets ? `<div class="dts">${dets}</div>` : ''}${f && !sure ? reasoning(key, f.why) : ''}${prop}</div>
    <div class="s">${stChip(f)}${conf}</div></div>`;
}
function matTile(i) {
  const url = `/api/file/${i.id}`;
  let pv;
  if (i.kind === 'image' || i.kind === 'generated') pv = `<div class="pv" style="background-image:url('${i.meta.previews ? `/api/view/${i.id}/0` : url}')">${i.kind === 'generated' ? '<span class="ai-tag">AI made</span>' : ''}</div>`;
  else if (i.kind === 'video') pv = `<div class="pv" ${i.meta.frames ? `style="background-image:url('/api/view/${i.id}/0')"` : ''}><span class="play"></span>${i.meta.duration ? `<span class="dur">${Math.floor(i.meta.duration / 60)}:${String(i.meta.duration % 60).padStart(2, '0')}</span>` : ''}</div>`;
  else if (i.kind === 'pdf') pv = i.meta.previews ? `<div class="pv paper" style="background-image:url('/api/view/${i.id}/0')">${i.meta.pages ? `<span class="dur">${i.meta.pages} pages</span>` : ''}</div>` : '<div class="pv doc">PDF</div>';
  else if (i.kind === 'cad') pv = `<div class="pv doc" ${i.meta.poster ? `style="background-image:url('/api/file/${i.meta.poster}')"` : ''}><span class="b3">3D</span>${i.meta.bbox ? `<span class="dur">${i.meta.bbox.join('×')}</span>` : ''}</div>`;
  else if (i.kind === 'link') pv = `<div class="pv doc">${esc(i.meta.host || 'Link')}</div>`;
  else if (i.kind === 'note') pv = `<div class="pv doc note" data-raw>${esc(String(i.text || '').slice(0, 90))}</div>`;
  else pv = `<div class="pv doc">${esc((String(i.name || '').split('.').pop() || 'FILE').toUpperCase().slice(0, 5))}</div>`;
  const reading = ['new', 'reading'].includes(i.status);
  return `<button class="mat ${reading ? 'reading' : ''}" data-item="${i.id}">${pv}<span class="nm"><b data-raw>${esc(i.meta.title || i.name || i.url || 'Text')}</b><span>${esc(reading ? 'Reading…' : String(i.reading || i.text || '').split('\n')[0])}</span></span></button>`;
}
function bindBrief(pb) {
  $$('.sc-left [data-lok]', pb).forEach(x => x.addEventListener('click', () => { x.disabled = true; post('lines', { op: 'confirm', id: x.dataset.lok }).then(() => toast('Purchase line confirmed')); }));
  $$('[data-lgo]', pb).forEach(x => x.addEventListener('click', () => { const fr = focusEl({ key: x.dataset.lgo }, pb); if (fr && fr.matches('.fr')) scrollToEl(fr); else toast('This item is in the brief below', true); }));
  $$('[data-item]', pb).forEach(x => x.addEventListener('click', (e) => { e.stopPropagation(); const it = (S.d.items || []).find(y => y.id === x.dataset.item); if (it?.kind === 'cad' && it.author === 'agent') view3d(it.id); else itemModal(x.dataset.item); }));
  $$('[data-add]', pb).forEach(x => x.addEventListener('click', () => { const k = x.dataset.add; if (k === 'file') $('#file-ws')?.click(); else if (k === 'link') askLink('ws'); else if (k === 'note') noteModal(); else if (k === 'sketch') sketchPad((f) => addFiles([f], 'ws')); else drawModal(); }));
  $$('.fr [data-edit]', pb).forEach(v => { const go = () => editField(v.closest('.fr'), { onClose: () => renderPanel(true), send: ctx.send }); v.addEventListener('click', go); v.addEventListener('keydown', e => e.key === 'Enter' && go()); });
  $$('[data-pick]', pb).forEach(x => x.addEventListener('click', () => ctx.send(x.dataset.pick)));
  $$('[data-ok]', pb).forEach(x => x.addEventListener('click', () => { x.disabled = true; x.classList.add('going'); post('confirm', { keys: [x.dataset.ok] }); }));
  $$('[data-okg]', pb).forEach(x => x.addEventListener('click', () => { x.disabled = true; post('confirm', { group: x.dataset.okg }); }));
  $$('[data-prop]', pb).forEach(x => x.addEventListener('click', () => { x.disabled = true; post('proposal', { key: x.dataset.prop, accept: x.dataset.acc === '1' }); }));
  $('[data-signoff]', pb)?.addEventListener('click', async (e) => { e.currentTarget.disabled = true; try { const r = await api(`/api/projects/${S.pid}/signoff`, { method: 'POST', body: {} }); toast(`Sign-off v${r.v}`); } catch (er) { fail(er); } });
  $('[data-whyflow]', pb)?.addEventListener('click', whyFlow);
  $$('[data-td]', pb).forEach(x => x.addEventListener('click', () => {
    const k = x.dataset.td, who = x.dataset.who, label = x.dataset.label;
    if (who === 'owner') { const row = $(`.fr[data-k="${CSS.escape(k)}"]`, pb); if (row) { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); editField(row, { onClose: () => renderPanel(true), send: ctx.send }); } else ctx.send(`${label}: `); }
    else if (who === 'ai') { ctx.send(`Please draft “${label}” for me; I’ll confirm.`); toast('Handed to your agent to draft'); }
    else if (who === 'factory') toast('Factories give this with their quote — nothing to do');
    else ctx.send(`“${label}” needs someone found or sourced outside — please look into it.`);
  }));
}

// ───────────── Breakdown and sourcing ─────────────
const SVC = { sample: 'Sample', vvisit: 'Video factory tour', visit: 'Factory visit trip', audit: 'Factory audit', inspection: 'Inspection', lab: 'Testing & certification', design: 'Design', engineering: 'Engineering', freight: 'Freight', consol: 'Sample consolidation', fulfil: 'Overseas warehouse / fulfilment', expert: 'Find a person', goods: 'Bulk', service: 'Service' };
const GLOBE_ST = { open: 'asked', replied: 'replied', quoted: 'quoted', negotiating: 'quoted', agreed: 'signed', ordered: 'signed', declined: 'declined', closed: 'declined' };
// Purchase item → which kind of factory to look for (guessed from words in the name; shows nothing if no guess)
const GUESS = [[/complete unit|white.?label|finished product|ODM|OEM|solution provider/i, 'odm'], [/plush|stuffed|doll/i, 'plush'], [/figure|resin|collectible/i, 'toyinj'], [/PCBA|PCB|circuit board|mainboard/i, 'pcba'], [/battery|cell/i, 'cell'], [/injection|housing|enclosure|plastic|shell/i, 'inject'], [/CNC|alumin|metal part/i, 'cnc'],
  [/fabric|textile/i, 'fabric'], [/garment|apparel|jacket|coat|t-?shirt|hoodie|shirt|pants|trousers/i, 'garment'], [/packag|gift box|carton|box/i, 'packaging'], [/\bring\b|necklace|earring|jewel/i, 'jewelry'], [/gem|diamond/i, 'gem'],
  [/speaker|audio|headphone|earphone/i, 'acoustic'], [/glasses|eyewear/i, 'frame'], [/motor/i, 'motor'], [/testing|certification|\blab\b/i, 'lab'], [/Inspection|Factory audit|inspect/i, 'qc'], [/freight|forwarder|shipping|logistics/i, 'freight'], [/assembly|contract manufactur/i, 'odm'], [/silicone|rubber/i, 'silicone']];
const guess = (t) => (GUESS.find(([re]) => re.test(t || '')) || [])[1];

function cityLL(party) { for (const c of [party.city, ...(party.cities || [])]) { if (c && CITY[c]) return CITY[c]; } return null; }
function homeLL(p) {
  const codes = p.fields?.market?.v?.codes || [];
  const M = { US: [34.05, -118.24], EU: [50.11, 8.68], UK: [51.5, -0.12], JP: [35.68, 139.69], KR: [37.57, 126.98], EAEU: [43.24, 76.89], CN: [31.23, 121.47], ME: [25.2, 55.27], AU: [-33.87, 151.21], LATAM: [19.43, -99.13], SEA: [1.35, 103.82] };
  for (const c of codes) if (M[c]) return M[c];
  return null;
}
function dealHead(d) {
  const ph = $('#phead', pn); const th = d.threads || [];
  const lines = d.project.lines || [];
  const quoted = th.filter(t => t.offer && t.status !== 'declined').length, out = th.filter(t => t.status === 'declined').length;
  const sum = `<div class="dsum"><div><b class="mono">${lines.length}</b><span>Parts</span></div><div><b class="mono">${th.length}</b><span>Asked</span></div><div><b class="mono">${quoted}</b><span>Quoted</span></div><div><b class="mono">${out}</b><span>Declined</span></div></div>`;
  if (!$('.dmap', ph)) {
    ph.innerHTML = `<div class="dmap card"><div class="gl-box" id="dglobe"></div><div class="dside" id="dside"></div></div>`;
    if (hasGL()) globe = new GlobeView($('#dglobe', ph), { focus: [28, 112], radius: .42, spin: .03 });
  }
  const side = $('#dside', ph); if (side._h !== sum) { side._h = sum; side.innerHTML = sum + `<p class="small muted">${th.length ? 'Each light is a supplier: blue asked, bright blue quoted, grey declined. Drag to spin.' : 'Nobody asked yet. When you tap “Start sourcing”, the RFQs fly out from here.'}</p>`; }
  if (globe) {
    const pts = []; const home = homeLL(d.project);
    for (const t of th) { const ll = cityLL(t.party); if (!ll) continue; pts.push({ id: t.id, lat: ll[0] + (Math.random() - .5) * .01, lon: ll[1], state: GLOBE_ST[t.status] || 'asked', tag: ['quoted', 'agreed', 'ordered', 'negotiating'].includes(t.status) ? `<span data-raw>${esc(t.party.name)}</span>` : '' }); }
    if (home) pts.push({ id: 'home', lat: home[0], lon: home[1], state: 'home', tag: '<b>You</b>' });
    const key = JSON.stringify(pts.map(p => [p.id, p.state]));
    if (globe._k !== key) {
      const before = globe._k ? new Map(JSON.parse(globe._k)) : new Map();
      globe._k = key; globe.setPoints(pts);
      // A newly appearing inquiry: flies over from you
      if (home) for (const p of pts) if (p.id !== 'home' && !before.has(p.id)) globe.fly(home, p.id, { dur: 1.2, stay: 1.5 });
      const any = pts.find(p => p.id !== 'home'); if (any && !before.size) globe.focus(any.lat, any.lon, true);
    }
  }
}
function offerLine(o) {
  if (!o) return '';
  if (o.items) { const it = o.items[0]; return `${it.qty ? it.qty + '  ' : ''}${M(it.unit_price, o.currency)}${o.items.length > 1 ? ` · plus ${o.items.length - 1} tiers` : ''}`; }
  if (o.total != null) return `${M(o.total, o.currency)}${o.price != null ? ` (${M(o.price, o.currency)}${o.unit ? ' / ' + o.unit : ''})` : ''}`;
  if (o.price != null) return `${M(o.price, o.currency)}${o.unit ? ' / ' + o.unit : ''}`;
  return '';
}
function pickItem(items, need) {
  if (!items?.length) return null; if (!need) return items[0];
  return items.find(i => Number(i.qty) === need) || items.filter(i => !i.moq || i.moq <= need).sort((a, b) => (b.moq || 0) - (a.moq || 0))[0] || items[0];
}
function lineCard(l, d) {
  const n = (d.threads || []).filter(t => t.line_id === l.id).length; const ok = l.status === 'confirmed';
  const g = guess(l.title + ' ' + (l.why || l.note || ''));
  return `<div class="line ${ok ? 'sure' : ''}"><div class="lh"><b data-raw>${esc(l.title)}</b><span class="mono">${esc(l.qty ?? '')}</span> <span>${esc(l.unit || '')}</span><span class="c">${KIND[l.kind] || 'Bulk'}</span>${g ? `<button class="c ac" data-guide="${g}"><span>Find:</span><span data-raw>${esc(TYPES[g].n)}</span></button>` : ''}<span class="sp"></span><span class="c ${n ? 'ac' : 'dash'}">${n ? n + ' negotiating' : 'Not asked yet'}</span></div>
    ${l.why || l.note ? `<p class="sub" data-raw>${esc(l.why || l.note)}</p>` : ''}
    ${l.proposal ? `<div class="prop"><span class="eb">Agent suggests</span><b data-raw>${esc(l.proposal.title)} · ${esc(l.proposal.qty)} ${esc(l.proposal.unit || '')}</b><span class="pa"><button class="b ac sm" data-lprop="${esc(l.id)}" data-acc="1">Use this</button><button class="b gh sm" data-lprop="${esc(l.id)}" data-acc="0">Keep mine</button></span></div>` : ''}
    <div class="la">${ok ? `<span class="cf ok">${I.check}Confirmed by you</span>` : `<button class="cf todo" data-lok="${esc(l.id)}">${I.check}Confirm</button>`}<button class="lk" data-ledit="${esc(l.id)}">Edit</button><button class="lk" data-ldel="${esc(l.id)}">Delete</button></div></div>`;
}
// Sourcing: six steps per purchase item (funnel.js); the purchase items themselves are confirmed / edited / deleted / added here
// Matching (step one of the video flow): the platform runs through every supplier in the category and ranks them, the agent writes reasons and pre-ticks a few; you tick and press "Send inquiries", one inquiry room per supplier
function matchBlock(d, m) {
  const sent = m.candidates.filter(c => c.state !== 'candidate'), open = m.candidates.filter(c => c.state === 'candidate');
  const title = m.key.startsWith('svc:') ? m.key.slice(4) : ((d.project.lines || []).find(l => l.id === m.key)?.title || 'This order');
  // Inquiries for goods need the signed-off brief (12-02: negotiating without a signed-off brief is a serious mistake)
  const bf = d.project.brief || {}, signed = !!bf.signoff && !bf.signoff.stale, left = (bf.total || 0) - (bf.confirmed || 0);
  const gate = !m.key.startsWith('svc:') && !signed ? `<div class="dr-gate"><b>The brief isn’t final yet, so no inquiries go out</b><span>${bf.signoff?.stale ? `Changed since finalizing: ${bf.signoff.changed?.length || ''} items — confirm again and re-finalize` : left > 0 ? `Still ${left} items not ticked` : 'Every item is ticked — just press “Finalize”'}. Factories only ever get the version you confirmed.</span><button class="b ac" data-gobrief>Go to the brief to confirm and finalize</button></div>` : '';
  const row = (c) => `<label class="dr-mc ${c.state !== 'candidate' ? 'done' : ''}"><input type="checkbox" data-mpick="${esc(m.key)}" value="${esc(c.party_id)}" ${c.selected || c.state !== 'candidate' ? 'checked' : ''} ${c.state !== 'candidate' ? 'disabled' : ''}>
      <span class="dr-mh"><b data-raw>${esc(c.name)}</b><span class="small muted" data-raw>${esc(c.city || '')}</span>${c.recommended ? '<span class="c ink">Your agent recommends</span>' : ''}${c.state !== 'candidate' ? `<button type="button" class="c ac" data-room="${esc(c.thread_id)}">Inquiry sent · Enter room ${I.chev}</button>` : ''}${c.reasons?.price != null ? `<span class="mono small">Reference price ${M(c.reasons.price, c.reasons.currency)}</span>` : ''}</span>
      ${c.agent_note ? `<span class="dr-mn" data-raw>${esc(c.agent_note)}</span>` : ''}
      <span class="dr-mr">${(c.reasons?.pros || []).slice(0, 3).map(x => `<span class="dr-pro" data-raw>✓ ${esc(x)}</span>`).join('')}${(c.reasons?.doubts || []).map(x => `<span class="dr-dbt" data-raw>? ${esc(x)}</span>`).join('')}</span></label>`;
  return `<section class="sec blk dr-mtc"><div class="lh"><b data-raw>${esc(title)}</b><span class="small muted">Scanned ${m.scanned} factories · relevant ${m.relevant} · top ${m.candidates.length}</span></div>
    ${m.why ? `<p class="why"><span class="eb">Why your agent picked these</span> <span data-raw>${esc(m.why)}</span></p>` : ''}
    ${open.length ? `<div class="dr-mcs">${open.map(row).join('')}</div>` : ''}
    ${open.length && gate ? gate : open.length ? (m.text ? `<details class="dr-mtx"><summary>The inquiry that went out (all 14 items in one message, no budget)</summary><p data-raw>${esc(m.text)}</p></details><div class="dr-msend"><button class="b ac" data-msend="${esc(m.key)}">Send the inquiry to the ticked factories</button><span class="small muted">One inquiry room per factory; both agents go through the 14-item checklist line by line</span></div>` : '<p class="small muted">Your agent is writing the inquiry; “Send inquiry” appears here when it’s ready.</p>') : ''}
    ${sent.length ? `<div class="dr-mcs sent"><span class="eb">Already asking</span>${sent.map(row).join('')}</div>` : ''}</section>`;
}
function findView(d) {
  const MS = d.deal?.matches || [];
  if (MS.length) return MS.map(m => matchBlock(d, m)).join('') + `<details class="sec old"><summary class="small muted">Previous sourcing steps (old)</summary>${findViewOld(d)}</details>`;   // 12-02: two entry routes
  return findViewOld(d);
}
function findViewOld(d) {
  const F = funnels(d), lines = d.project.lines || [];
  const used = new Set(), blocks = [];
  for (const l of lines) {
    const f = F.find(x => x.key === l.id); if (f) used.add(f.key);
    blocks.push(`<section class="sec blk">${lineCard(l, d)}${f ? funnelBlock(f, d) : l.deal === 'specified' ? '<p class="fnote">Specified part: the main factory buys it; no separate sourcing.</p>' : '<p class="fnote">Not sourced yet. Once you confirm it, your agent picks a few and asks you to decide.</p>'}</section>`);
  }
  for (const f of F) if (!used.has(f.key)) { const g = guess(f.title); blocks.push(`<section class="sec blk"><div class="line svc"><div class="lh"><b data-raw>${esc(f.title || '')}</b>${f.kind === 'service' ? '<span class="c">Service</span>' : ''}${g ? `<button class="c ac" data-guide="${g}"><span>Find:</span><span data-raw>${esc(TYPES[g].n)}</span></button>` : ''}</div></div>${funnelBlock(f, d)}</section>`); }
  return `<section class="sec"><div class="sh"><h3>What to buy</h3><span class="small muted">Each part is sourced only after you confirm it</span><span class="sp"></span><button class="lk" data-guide="">Supplier guide ${I.chev}</button></div>
    ${blocks.length ? '' : '<div class="empty">Not split yet. Your agent splits the brief into things to buy (bulk / samples / services), each confirmed by you.</div>'}</section>${blocks.join('')}<button class="b gh sm addl" data-ladd>${I.plus}Add a purchase line</button>`;
}
// Negotiate: quotes for each purchase item side by side + each supplier's chat (deal room)
// One room per supplier (inquiry / Deal Room): opening it shows the Deal Room page; tick a few to "Enter Deal Room"
const declinedR = (d, r) => (d.threads || []).find(t => t.id === r.id)?.status === 'declined';   // 12-02: a supplier that declined still offers "Enter Deal Room"
function roomsBlock(d) {
  const RS = (d.deal?.rooms || []); if (!RS.length) return '';
  const keys = [...new Set(RS.map(r => r.key))];
  return keys.map(k => { const rs = RS.filter(r => r.key === k).sort((a, b) => (a.phase === 'deal' ? 0 : 1) - (b.phase === 'deal' ? 0 : 1) || (a.rank || 99) - (b.rank || 99));
    const title = k.startsWith('svc:') ? k.slice(4) : ((d.project.lines || []).find(l => l.id === k)?.title || 'This order');
    const canEnter = rs.filter(r => r.phase === 'inquiry' && ['open', 'answered'].includes(r.rstate) && !declinedR(d, r));
    const rec = (d.deal.matches || []).find(m => m.key === k)?.deal_rec || [];
    return `<section class="sec blk dr-rms"><div class="lh"><b data-raw>${esc(title)}</b><span class="small muted">One room per factory: open it to see the conversation and where this order stands</span></div>
      <div class="dr-rcs">${rs.map(r => { const c = r.count, you = r.checklist.filter(x => x.waiting === 'buyer').length, key = Object.fromEntries(r.checklist.map(x => [x.key, x]));
        return `<div class="dr-rc ${r.phase}"><button class="dr-rco" data-room="${r.id}"><span class="dr-rt"><b data-raw>${esc(r.party)}</b>${r.rank ? `<em class="mono">#${r.rank}</em>` : ''}<span class="c ${r.phase === 'deal' ? 'ink' : declinedR(d, r) ? 'bad' : ''}">${r.phase === 'deal' ? 'Deal Room' : declinedR(d, r) ? 'Declined' : 'RFQ'}</span>${r.rstate === 'held' ? '<span class="c dash">Kept</span>' : r.rstate === 'signed' ? '<span class="c ok">Agreed</span>' : ''}${you ? `<span class="dr-yw">Your reply needed ${you}</span>` : ''}</span>
          <span class="dr-rb"><i style="--p:${Math.round(c.agreed / c.total * 100)}%"></i></span>
          <span class="dr-rk small"><span>Unit price <b data-raw>${esc(key.unit_price?.seller || '—')}</b></span><span>Lead time <b data-raw>${esc(key.lead_time?.seller || '—')}</b></span><span>Payment <b data-raw>${esc(key.payment?.seller || '—')}</b></span></span>
          <span class="dr-rs small"><span class="ok">Agreed ${c.agreed}</span><span class="warn">Awaiting both owners ${c.owners}</span>${c.conflict ? `<span class="bad">Mismatched ${c.conflict}</span>` : ''}<span class="muted">Awaiting reply ${c.open}</span><span class="dr-go">Enter room ${I.chev}</span></span></button>
          ${r.phase === 'inquiry' && ['open', 'answered'].includes(r.rstate) && !declinedR(d, r) ? `<label class="dr-rce"><input type="checkbox" data-epick="${esc(k)}" value="${r.id}" ${rec.includes(r.id) ? 'checked' : ''}> Enter Deal Room</label>` : ''}</div>`; }).join('')}</div>
      ${canEnter.length ? `<div class="dr-msend"><button class="b ac" data-enter="${esc(k)}">Take the ticked ones into the Deal Room</button><span class="small muted">Pick several if you like; the rest are kept for later. Inside, you talk directly with their owner</span></div>` : ''}</section>`; }).join('');
}
function talkView(d) {
  const RB = roomsBlock(d);
  if (RB) return RB + `<details class="sec old"><summary class="small muted">Previous quote comparison and conversation log</summary>${talkViewOld(d)}</details>`;
  return talkViewOld(d);
}
function talkViewOld(d) {
  const ths = d.threads || [], lines = d.project.lines || [];
  if (!ths.length) return `<div class="empty">No one asked yet. Go to Sourcing: your agent screens and picks a few, and nothing is sent until you decide.<br><button class="lk" data-tab-go="find">Go to Sourcing ${I.chev}</button></div>`;
  const need = Number(String(d.project.fields.quantity?.value || '').replace(/,/g, '').match(/\d+/)?.[0]) || 0;
  const groups = new Map();
  for (const t of ths) {
    const key = t.line_id ? 'l:' + t.line_id : 's:' + (t.service || 'other');
    if (!groups.has(key)) groups.set(key, { line: lines.find(l => l.id === t.line_id) || null, title: t.line_id ? 'Line item' : (SVC[t.service] || 'Service'), service: t.service, list: [] });
    groups.get(key).list.push(t);
  }
  const blocks = [...groups.values()].map(gr => {
    const list = gr.list;
    const fits = (t) => !t.offer?.items || !need || t.offer.items.some(i => !i.moq || i.moq <= need);
    const priced = list.filter(t => t.offer && t.status !== 'declined' && fits(t));
    const price = (t) => usd(t.offer?.items ? Math.min(...t.offer.items.filter(i => !need || !i.moq || i.moq <= need).map(i => i.unit_price)) : t.offer?.total ?? t.offer?.price ?? Infinity, t.offer?.currency);
    const best = priced.length > 1 ? priced.reduce((a, b) => price(a) <= price(b) ? a : b) : null;
    list.sort((a, b) => (a.status === 'declined') - (b.status === 'declined'));
    const goods = list.some(t => t.offer?.items);
    const table = list.length ? `<div class="cmpw"><table class="cmpt"><thead><tr><th>Who</th><th>Status</th>${goods ? '<th>Unit price</th><th>MOQ</th><th>Sample</th><th>Lead time</th><th>Payment</th><th>Glossary</th>' : '<th>Quote</th><th>Delivery</th><th>Cancel</th>'}</tr></thead><tbody>
      ${list.map(t => { const o = t.offer || {}; const it = pickItem(o.items, need) || {}; const [sz, sc] = TH_ST[t.status] || [t.status, 'dash'];
        return `<tr class="${best?.id === t.id ? 'best' : ''} ${t.status === 'declined' ? 'out' : ''}"><td><b data-raw>${esc(t.party.name)}</b><br><span class="small muted"><span data-raw>${esc(t.party.city || (t.party.cities || []).join(' / '))}</span> · ${esc(t.party.type || '')}</span></td><td><span class="c ${sc}">${sz}</span>${t.busy ? ' <span class="blink"></span>' : ''}</td>
          ${goods ? `<td class="n">${it.unit_price != null ? M(it.unit_price, o.currency) : '—'}${it.qty ? `<br><span class="small muted">${it.qty} </span>` : ''}</td><td class="n">${it.moq ?? '—'}</td><td class="n">${o.sample_fee != null ? M(o.sample_fee, o.currency) : '—'}${o.sample_days ? `<br><span class="small muted">${o.sample_days} days</span>` : ''}</td><td class="n">${it.lead_days ? it.lead_days + ' days' : '—'}</td><td>${esc(o.payment || '—')}</td><td>${esc(o.incoterm || '—')}</td>`
            : `<td class="n">${o.total != null ? M(o.total, o.currency) : o.price != null ? M(o.price, o.currency) : '—'}${o.total != null && o.price != null ? `<br><span class="small muted">${M(o.price, o.currency)}${o.unit ? ' / ' + esc(o.unit) : ''}</span>` : o.unit ? `<br><span class="small muted">${esc(o.unit)}</span>` : ''}</td><td class="n">${o.days ? o.days + ' days' : '—'}</td><td class="small">${esc(o.cancel || '—')}</td>`}</tr>`; }).join('')}</tbody></table></div>` : '';
    const conv = (t) => {
      const last = t.msgs[t.msgs.length - 1];
      return `<details class="thr" data-k="${t.id}"><summary><b data-raw>${esc(t.party.name)}</b><span class="c ${(TH_ST[t.status] || [])[1] || 'dash'}">${(TH_ST[t.status] || [t.status])[0]}</span><span class="sub">${last ? (last.sender === 'buyer' ? 'Your agent: ' : last.sender === 'party' ? '' : 'Platform: ') + `<span data-raw>${esc((last.tr || last.text).slice(0, 90))}</span>` : ''}</span>${I.chev}</summary>
        <div class="a2a">${t.msgs.map(m => {
          const who = m.sender === 'buyer' ? 'Your agent' : m.sender === 'party' ? `<span data-raw>${esc(t.party.name)}</span>’s agent` : 'Platform';
          const o = m.payload?.offer;
          const chips = o ? `<div class="offerchip">${o.items ? o.items.map(i => `<span class="c ac">${i.qty ? i.qty + ' ' : ''}${M(i.unit_price, o.currency)}${i.moq ? ' · MOQ ' + i.moq : ''}${i.lead_days ? ' · ' + i.lead_days + ' days' : ''}</span>`).join('') : ''}${o.total != null ? `<span class="c ac">${M(o.total, o.currency)}</span>` : ''}${o.price != null ? `<span class="c ${o.total != null ? '' : 'ac'}">${M(o.price, o.currency)}${o.unit ? ' / ' + esc(o.unit) : ''}</span>` : ''}${o.sample_fee != null ? `<span class="c">Sample ${M(o.sample_fee, o.currency)}</span>` : ''}${o.payment ? `<span class="c">${esc(o.payment)}</span>` : ''}${o.incoterm ? `<span class="c">${esc(o.incoterm)}</span>` : ''}${o.tax_included ? '<span class="c">VAT incl.</span>' : ''}${m.payload?.kind === 'accept' ? '<span class="c ok">Agreed</span>' : ''}</div>` : '';
          const body = m.tr ? `<span data-raw>${esc(m.tr)}</span><details class="og"><summary>Original</summary><div data-raw>${esc(m.text)}</div></details>`
            : `<span data-raw>${esc(m.text)}</span>${m.tr_wait ? `<span class="trw">${S.me?.models?.offline ? 'Translation waits for the model' : 'Translating…'}</span>` : ''}`;
          return `<div class="x ${m.sender === 'buyer' ? 'me' : m.sender === 'platform' ? 'pf' : ''}"><span class="w">${who} · ${hm(m.created_at)}</span><div class="tx">${body}${chips}</div></div>`; }).join('')}
          ${t.busy ? `<div class="typing"><span class="dots"><i></i><i></i><i></i></span><span data-raw>${esc(t.party.name)}</span>’s agent is typing…</div>` : ''}</div></details>`;
    };
    const live = list.filter(t => t.status !== 'declined'), out = list.filter(t => t.status === 'declined');
    const convos = live.map(conv).join('') + (out.length ? `<details class="outs" data-k="out-${gr.line?.id || gr.service}"><summary><b class="mono">${out.length}</b> declined · tap to see why</summary>${out.map(conv).join('')}</details>` : '');
    const top = gr.line ? `<div class="line svc"><div class="lh"><b data-raw>${esc(gr.line.title)}</b><span class="mono">${esc(gr.line.qty ?? '')}</span> <span>${esc(gr.line.unit || '')}</span><span class="sp"></span><span class="c ac">${list.length} suppliers</span></div></div>` : `<div class="line svc"><div class="lh"><b>${esc(gr.title)}</b>${guess(gr.title) ? `<button class="c ac" data-guide="${guess(gr.title)}"><span>Find:</span><span data-raw>${esc(TYPES[guess(gr.title)].n)}</span></button>` : ''}<span class="sp"></span><span class="c ac">${list.length} suppliers</span></div></div>`;
    return `<section class="sec blk ${S.tab === 'talk' ? '' : ''}">${top}${list.length ? `<div class="sh2"><span class="small muted">${list.length} · your agent talks directly with each supplier’s agent${best ? ' · green is cheapest among reachable MOQs' : ''}</span></div>` : ''}${table}${convos}</section>`;
  }).join('');
  return blocks;
}
// Decide: all decision cards, open ones first
function decideView(d) {
  const ap = d.approvals || [];
  const open = ap.filter(a => a.status === 'open'), done = ap.filter(a => a.status !== 'open').slice().reverse();
  return `${open.length ? `<div class="apl">${open.map(apvCard).join('')}</div>` : '<div class="empty">Nothing needs your call right now. Sending RFQs, booking and paying all show up here as cards.</div>'}
    ${done.length ? `<section class="sec"><div class="sh"><h3>Decided</h3><span class="pill">${done.length}</span></div><div class="apl">${done.map(apvDone).join('')}</div></section>` : ''}`;
}
function bindDeal(pb) {
  $$('[data-lprop]', pb).forEach(x => x.addEventListener('click', () => post('proposal', { line: x.dataset.lprop, accept: x.dataset.acc === '1' })));
  $$('[data-lok]', pb).forEach(x => x.addEventListener('click', () => { x.disabled = true; post('lines', { op: 'confirm', id: x.dataset.lok }); }));
  // Delete a purchase item: the first tap turns into "Tap again to delete"; only a second tap within 3 s deletes (the built-in browser does not support confirm())
  $$('[data-ldel]', pb).forEach(x => x.addEventListener('click', () => { if (x.dataset.armed === '1') { post('lines', { op: 'delete', id: x.dataset.ldel }); return; } x.dataset.armed = '1'; const was = x.innerHTML; x.textContent = 'Tap again to delete'; setTimeout(() => { x.dataset.armed = ''; x.innerHTML = was; }, 3000); }));
  $$('[data-ledit]', pb).forEach(x => x.addEventListener('click', () => lineModal(x.dataset.ledit)));
  $('[data-ladd]', pb)?.addEventListener('click', () => lineModal(''));
}

// ───────────── Orders and money ─────────────
const OD_ST = { booked: ['Booked — money in escrow', 'ok'], in_progress: ['In progress', 'ac'], waiting: ['Waiting for you', 'warn'], delivered: ['Delivered — please confirm', 'warn'], done: ['Settled', 'ink'], cancelled: ['Cancelled', 'dash'] };
const STAGES = {
  goods: ['Scheduled', 'PP sample sent', 'Production', 'Inspection & shipping', 'B/L uploaded'], sample: ['Sampling started', 'Sample ready', 'Shipped'], vvisit: ['Booked', 'Done'], visit: ['Itinerary set', 'Factories booked', 'Itinerary delivered'],
  audit: ['Assigned', 'On site', 'Report'], inspection: ['Assigned', 'Sampling inspection', 'Report'], lab: ['Awaiting samples', 'Testing', 'Report'], design: ['Accepted', 'First draft'], engineering: ['Accepted', 'Report'], freight: ['Booking space', 'Shipped', 'Arrived'], consol: ['Samples received', 'Shipped'], fulfil: ['Scheduled', 'In warehouse'], expert: ['Booked', 'Done'],
};
function escrowView(d) {
  const es = d.escrow || [];
  const tot = (st) => heldStr(es, st) || M(0, 'USD');
  const fx = d.fx || {}, cur = d.project.currency || '';
  return `${archLinks()}<div class="curbar card"><label><span>Currency</span><select data-cur data-raw>${['', ...(d.currencies || [])].map(c => `<option value="${c}" ${c === cur ? 'selected' : ''}>${c || '—'}</option>`).join('')}</select></label>
    ${cur === 'CNY' ? `<label><span>Invoice</span><select data-vat>${[['special', '13% VAT special invoice'], ['normal', 'Ordinary invoice'], ['none', 'No invoice']].map(([v, t]) => `<option value="${v}" ${d.project.vat === v || (!d.project.vat && v === 'special') ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
    <span class="small muted">${cur && cur !== 'USD' ? (cur === 'CNY' ? 'Domestic buyers can pay in RMB incl. VAT; USD prices are converted at the' : 'USD amounts are converted at the') + ` <span class="mono" data-raw>${esc(fx.date || '')}</span> rate — for reference only; you pay in the quote currency` : 'Pick your currency to see amounts converted at today’s rate'}</span></div>
  <div class="tots"><div class="card"><span class="eb">In escrow</span><b>${tot('held')}</b>${locSum(es, 'held')}</div><div class="card"><span class="eb">Released</span><b>${tot('released')}</b></div><div class="card"><span class="eb">Refunded</span><b>${tot('refunded')}</b></div></div>
  ${es.length ? `<section class="sec"><div class="sh"><h3>Escrow ledger</h3></div><div class="cmpw"><table class="ledger"><thead><tr><th>Pay to</th><th>Release condition</th><th>Status</th><th class="n">Amount</th></tr></thead><tbody>
    ${es.slice().reverse().map(x => `<tr><td data-raw>${esc(x.payee)}</td><td class="small">${esc(x.release_on)}</td><td><span class="c ${x.status === 'held' ? 'ac' : x.status === 'released' ? 'ok' : 'dash'}">${{ held: 'In escrow', released: 'Released', refunded: 'Refunded' }[x.status]}</span></td><td class="n">${M(x.amount, x.currency)}</td></tr>`).join('')}</tbody></table></div></section>` : '<div class="empty">Nothing in escrow yet. Money goes in only when you book on a card, and comes out by milestone when you click.</div>'}
  <p class="small muted foot-note">Demo ledger: in production a licensed institution collects, holds and pays out. For signed orders the deposit goes to the factory the day it arrives; the balance is held in escrow and released under the PO you signed (inspection passed + B/L verified + 5 business days without objection). The model can’t move money.</p>`;
}
// Delivery: how far each order has got, the files delivered, release by milestone
function deliverView(d) {
  const os = d.orders || [], es = d.escrow || [];
  return `${archLinks()}${os.length ? os.slice().reverse().map(o => { if (o.pay) return payCard(o); const [sz, sc] = OD_ST[o.status] || [o.status, 'dash']; const st = STAGES[o.kind] || ['Confirm', 'Delivery']; const at = Math.min(o.ticks, st.length);
    return `<div class="od card"><div class="oh"><b>${esc(SVC[o.kind] || o.title)}</b><span class="mono small">${esc(o.number)}</span><span class="c ${sc}">${sz}</span><span class="sp"></span><span class="small"><span data-raw>${esc(o.party)}</span> · ${M(o.amount, o.currency)}${loc(o.amount, o.currency)}</span></div>
      <ol class="stg">${st.map((s, i) => `<li class="${i < at ? 'on' : ''} ${i === at ? 'now' : ''}"><i></i><span>${esc(s)}</span></li>`).join('')}</ol>
      <div class="ms">${o.milestones.map((m, i) => { const e = es.find(x => x.order_id === o.id && x.milestone === i);
        const due = e?.status === 'held' && ((o.status === 'waiting' && i === 0) || (o.status === 'delivered' && i === o.milestones.length - 1));
        const docs = (d.items || []).filter(x => x.author === 'party' && x.meta.order_id === o.id && x.meta.milestone === i);
        return `<div class="mr"><span>${esc(m.name)} · <span class="muted">${esc(m.release_on)}</span></span><span class="mono">${M(e?.amount || 0, o.currency)}</span>${due ? `<button class="b ac sm" data-release="${o.id}" data-ms="${i}">Release payment</button>` : `<span class="c ${m.status === 'released' ? 'ok' : e?.status === 'refunded' ? 'dash' : 'ac'}">${m.status === 'released' ? 'Released' : e?.status === 'refunded' ? 'Refunded' : 'In escrow'}</span>`}</div>
          ${docs.length ? `<div class="af in">${docs.map(f => `<button data-doc="${esc(f.id)}">${I.doc}<span data-raw>${esc(f.name)}</span><span class="op">Open</span></button>`).join('')}</div>` : ''}`; }).join('')}</div></div>`; }).join('')
    : '<div class="empty">No orders yet. Once the PO / PI are signed by both sides the order appears here, and payment follows the signed plan.</div>'}`;
}
// From 12-02, double-signed orders follow the payment plan: each payment says who is waiting on what; details are in the order file
const PST = { wait: 'dash', due: 'warn', sent: 'ac', held: 'ac', window: 'warn', paused: 'bad', released: 'ok', refunded: 'dash' };
function payCard(o) {
  const next = o.pay.steps.find(s => ['due', 'window', 'paused'].includes(s.status) || (s.status === 'held' && s.ready));
  return `<div class="od card od-mini"><div class="oh"><b data-raw>${esc(o.title)}</b><span class="mono small">${esc(o.number)}</span>${next ? `<span class="c ${PST[next.status]}">${PCHIP(next)}</span>` : ''}<span class="sp"></span><span class="small"><span data-raw>${esc(o.party)}</span> · ${M(o.amount, o.currency)}${loc(o.amount, o.currency)}</span></div>
    <div class="ms">${o.pay.steps.map(s => `<div class="mr"><span data-raw>${esc(s.name)}</span><span class="mono">${M(s.amount, s.currency)}</span><span class="c ${PST[s.status] || ''}">${PCHIP(s)}</span></div>`).join('')}</div>
    <div class="row od-mini-a"><button class="b sm ${next ? 'ac' : 'gh'}" data-path="/o/${esc(o.id)}">Open order file ${I.chev}</button></div></div>`;
}
const PCHIP = (s) => s.status === 'released' ? (s.type === 'deposit' ? 'Paid to factory' : 'Released') : s.status === 'due' ? 'Pay now' : s.status === 'window' ? 'Objection period' : s.status === 'held' ? (s.ready ? 'Confirm receipt' : 'In escrow') : s.status === 'paused' ? 'Stopped' : s.status === 'sent' ? 'In transit' : 'Not yet';
const archLinks = () => (S.d?.orders || []).some(o => o.pay) ? `<div class="od-links small"><button class="lk" data-path="/todo">My to-do ${I.chev}</button><button class="lk" data-path="/docs">Documents ${I.chev}</button></div>` : '';
function bindMoney(pb) {
  $$('[data-release]', pb).forEach(x => x.addEventListener('click', async () => {
    x.disabled = true;
    try { const r = await api(`/api/orders/${x.dataset.release}/release`, { method: 'POST', body: { milestone: +x.dataset.ms } }); toast(r.result); } catch (e) { fail(e); x.disabled = false; }
  }));
  $('[data-cur]', pb)?.addEventListener('change', (e) => { if (e.target.value) api(`/api/projects/${S.pid}/currency`, { method: 'POST', body: { currency: e.target.value, vat: S.d.project.vat || undefined } }).catch(fail); });
  $('[data-vat]', pb)?.addEventListener('change', (e) => api(`/api/projects/${S.pid}/currency`, { method: 'POST', body: { currency: 'CNY', vat: e.target.value } }).catch(fail));
}

// ───────────── Brain ─────────────
const TR_KIND = { tool: '', result: '', error: 'error', money: 'money', progress: 'party', note: '' };
function brainTab(d) {
  const p = d.project, tr = (d.trace || []).slice().reverse();
  const mem = S.me?.memory || [];
  return `<section class="sec"><div class="sh"><h3>Its plan</h3><span class="small muted">Written and updated by the agent</span></div>
    ${p.plan?.length ? `<ol class="plan">${p.plan.map(s => `<li class="${s.status}"><i>${s.status === 'done' ? I.check : ''}</i><span>${esc(s.text)}${s.status === 'waiting' ? ' <span class="c warn">Waiting</span>' : ''}</span></li>`).join('')}</ol>` : '<div class="empty">No plan yet.</div>'}</section>
  <section class="sec"><div class="sh"><h3>What happened at each step</h3><span class="small muted">Your agent, suppliers’ agents, the platform</span></div>
    ${tr.length ? `<ul class="trc">${tr.slice(0, 80).map(x => { const mine = x.actor === 'Your agent'; return `<li class="${mine ? 'me' : x.actor === 'Platform' || x.actor === 'platform' ? TR_KIND[x.kind] || '' : 'party'} ${TR_KIND[x.kind] || ''}"><b>${esc(mine ? x.title : x.actor)}</b>${mine ? '' : ` <span>${esc(x.kind === 'progress' ? 'Progress update ' + x.name : x.title)}</span>`}<span class="tm">${hm(x.created_at)}</span>${x.text ? `<span class="tx">${esc(x.text)}</span>` : ''}</li>`; }).join('')}</ul>` : '<div class="empty">Every action shows up here.</div>'}</section>
  <section class="sec"><div class="sh"><h3>What it remembers about you</h3><span class="small muted">Used in your next project too</span></div>
    ${mem.length ? `<div class="mem">${mem.map(m => `<div><span class="k">${esc(m.key)}</span><span>${esc(m.value)}</span><button class="b gh sm" data-forget="${esc(m.key)}">Forget</button></div>`).join('')}</div>` : '<div class="empty">Nothing yet. Preferences you mention (delivery address, payment terms, no trading companies…) will be remembered.</div>'}</section>
  <section class="sec"><div class="sh"><h3>Models</h3></div><div class="stats"><div class="card"><span class="eb">Your agent</span><b>${S.me?.models?.offline ? 'Unavailable right now' : esc(S.me?.models?.brain || '')}</b></div><div class="card"><span class="eb">Suppliers’ agents</span><b>${S.me?.models?.offline ? 'Unavailable right now' : esc(S.me?.models?.party || '')}</b></div><div class="card"><span class="eb">Calls today:</span><b>${S.me?.usage?.calls || 0} </b></div></div>
    ${S.me?.models?.offline && (S.me.models.down || []).length ? `<p class="small muted">${(S.me.models.down || []).map(x => esc(x.provider + ': ' + x.reason)).join('; ')}</p>` : ''}
    ${S.me?.account ? (() => { const a = S.me.account; return `<p class="small muted accl"><span>${a.model.mode === 'byo' ? 'Your own AI — billed on your own AI account' : `Equator AI: this month about ${(a.usage.platform.tokens / a.usage.per_project).toFixed(1)} projects of usage${a.usage.unlimited ? ' (unlimited)' : ` / plan includes about ${Math.round(a.usage.allowance / a.usage.per_project)} `}`} · ${a.edition === 'local' ? 'Self-hosted' : 'Equator Cloud'}</span><button class="b sm gh" data-account="plans">Account & plan</button></p>`; })() : ''}</section>`;
}
function bindBrain(pb) {
  $$('[data-forget]', pb).forEach(x => x.addEventListener('click', async () => { await api('/api/memory/forget', { method: 'POST', body: { key: x.dataset.forget } }).catch(fail); S.me = await api('/api/me'); renderPanel(true); }));
  if (!bindBrain._t || Date.now() - bindBrain._t > 8000) { bindBrain._t = Date.now(); api('/api/me').then(m => { const before = JSON.stringify(S.me?.memory) + S.me?.usage?.calls; S.me = m; if (JSON.stringify(m.memory) + m.usage?.calls !== before) renderPanel(true); }).catch(() => {}); }
}
void num;
