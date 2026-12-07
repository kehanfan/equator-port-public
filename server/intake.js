// Taking the brief: ask section by section following the category playbook (server/skills), with the platform enforcing it.
// 2026-12-02: "this needs to be very specific" "whether to make a rendering is something you ask the user! what if they have their own images" "fill in what you can first, then ask".
//
//   Sections: who it is for, how many, when -> which route -> the product itself -> the look -> packaging, compliance and delivery
//   Each round the agent gets: ask_now (ask only these this round, only the owner can answer them), fill_now (you infer from the playbook or hand to the factory, do not ask),
//   drafts (which you may ask about, which the owner approved, what each still needs), and this category's certifications and pitfalls.
//   The platform blocks: asking before filling in, asking outside the playbook / what was already answered / what you should infer, making drafts without asking, drafts off the route.
import { one, all, now } from './db.js';
import { SKILLS } from './skills/index.js';
import { Q, DRAFT_NAME, DRAFT_Q, useStage, makeStage } from './skills/kit.js';
import { marketCodes } from './templates.js';
import { schemaOf } from './fields.js';

const str = (f) => (f && f.state !== 'na' ? String(f.value ?? '') : '');
const ROUTE_NAME = { stock: 'Off-the-shelf, my brand', modify: 'Modified off-the-shelf', new: 'New design' };
const NO = /no thanks|not now|no need|don'?t|skip|use mine|no\b/i;

function ownerText(pid, n = 3) { return all(`SELECT text FROM chat WHERE project_id=? AND role='owner' ORDER BY seq LIMIT ?`, pid, n).map(r => r.text).join(' '); }

export function skillOf(pj) {
  const sk = SKILLS[pj.category] || SKILLS.general;
  const text = [pj.title, str(pj.fields?.product), ownerText(pj.id)].join(' ');
  const kind = sk.kinds.find(k => k.match.test(text)) || sk.kinds[sk.kinds.length - 1];
  return { sk, kind, text };
}

function routeOf(pj, sk) {
  const f = pj.fields?.route;
  const v = schemaOf('route').options.find(o => str(f).includes(o.en));
  if (v) return v.code;
  const a = (pj.answered || []).filter(x => x.key === 'route').pop();
  if (a) { const i = sk.route.opts.findIndex(o => a.a && (a.a.includes(o) || o.includes(a.a))); if (i >= 0) return sk.route.map[i]; }
  return null;
}

function ctxOf(pj, sk, text) {
  const f = Object.fromEntries(Object.entries(pj.fields || {}).map(([k, v]) => [k, str(v)]));
  const qty = Number((f.quantity || '').replace(/,/g, '').match(/\d+(\.\d+)?/)?.[0]) || 0;
  const dl = (f.deadline || '').match(/20\d\d-\d\d-\d\d/)?.[0];
  const weeks = dl ? Math.max(0, Math.round((Date.parse(dl) - now()) / (7 * 864e5))) : 0;
  return { f, qty, weeks, market: marketCodes(f.market), route: routeOf(pj, sk), text };
}

function stagesOf(sk, kind) {
  const use = useStage(sk), early = use.filter(q => ['purpose', 'market', 'quantity', 'deadline'].includes(q.key)), late = use.filter(q => !early.includes(q));
  const kspec = kind.spec || [];
  return [
    { id: 'use', name: 'Who, how many, when', qs: early },
    { id: 'route', name: 'Which route', qs: [Q('route', 'owner', sk.route.q, sk.route.opts, sk.route.why, { route: true })] },
    { id: 'spec', name: 'The product', qs: [...kspec, ...(sk.spec || []).filter(q => !kspec.some(k => k.key === q.key))] },
    { id: 'look', name: 'The look', qs: sk.look || [] },
    { id: 'make', name: 'Packaging, compliance, price and delivery', qs: [...late, ...makeStage(sk), ...(sk.make_extra || [])] },
  ];
}

function hasOwnArt(pj) { return !!one(`SELECT 1 FROM items WHERE project_id=? AND author='owner' AND kind IN ('image','pdf','cad') AND status NOT IN ('rejected','replaced') LIMIT 1`, pj.id); }

// Is this question settled
function landed(pj, c, q) {
  if (q.key === 'route') return !!c.route;
  if ((pj.answered || []).some(a => a.key === q.key)) return true;
  const fd = pj.fields?.[q.key];
  if (!fd) return false;
  if (fd.state === 'na' || fd.confirmed || fd.locked) return true;
  if (q.who === 'owner') return !!str(fd) && (fd.state === 'known' || ['user', 'file', 'look'].includes(fd.src));
  return fd.state === 'handoff' || !!str(fd);
}
const applies = (q, c) => { try { return !q.when || q.when(c); } catch { return true; } };
// An option on the card already appears in their words / the title: flag it so the agent records it first (from=said) instead of asking
const core = (o) => String(o).replace(/[(].*?[)]/g, '').replace(/\b(?:about|around|or more|or less|max|at most)\b|,.*$/g, '').trim();
function saidHint(q, text) {
  const t = String(text || '').toLowerCase().replace(/\s+/g, '');
  for (const o of q.opts || []) { const k = core(o).toLowerCase().replace(/\s+/g, ''); if (k.length >= 2 && !/you decide|not sure|undecided|haven'?t decided/.test(o) && t.includes(k)) return o; }
  if (/size|height|capacity|power_w|quantity/.test(q.key)) { const m = String(text).match(/(\d+(?:\.\d+)?)\s*(cm|mm|ml|w|m)\b/i); if (m) return m[0]; }
  return null;
}
// Orders that have sent RFQs / entered negotiation: no going back through the playbook (only "drafts need the owner's yes" stays)
const pastIntake = (pj) => !!one(`SELECT 1 FROM threads WHERE project_id=? AND status!='declined' LIMIT 1`, pj.id);

// Drafts: which are in this route's plan, done or not, whether you may ask, whether the owner said yes
function draftDone(items, kind) {
  const mine = items.filter(i => i.author === 'agent' && !['rejected', 'replaced'].includes(i.status));
  const of = (i) => kind === '3d' ? i.kind === 'cad' : kind === 'spec' ? i.kind === 'pdf' : i.meta?.style === kind;
  const xs = mine.filter(of);
  return { settled: xs.some(i => i.status === 'read'), waiting: xs.some(i => i.status === 'draft' && !i.meta?.review), any: xs.length > 0 };
}
const ASK_RE = { render: /render(?:ing)?|make (?:an? )?(?:image|picture)/i, turnaround: /three.?view|turnaround/i, views: /multi.?angle|angles/i, colorways: /colou?rways?/i, packaging: /packaging (?:render|design|mock.?up)/i, flat: /flat sketch|style sketch/i, exploded: /exploded/i, '3d': /\b3d\b|three.?d|model it/i, spec: /spec sheet|specification/i };
// They asked for this kind of draft themselves in the chat (last 30 minutes, without saying "no")
export function ownerAskedDraft(pj, kind) {
  const re = ASK_RE[kind]; if (!re) return false;
  const msgs = all(`SELECT text FROM chat WHERE project_id=? AND role='owner' AND created_at>? ORDER BY seq DESC LIMIT 4`, pj.id, now() - 30 * 60000);
  return msgs.some(m => re.test(m.text) && !/ → /.test(m.text) && !new RegExp('(?:no|not|don\'?t|skip|without)\\s+(?:\\S+\\s+){0,2}(' + re.source.replace(/^\//, '') + ')', 'i').test(m.text));
}
function permitted(pj, c, d) {
  const a = (pj.answered || []).filter(x => x.key === 'want_' + d.kind).pop();
  if (a) return !NO.test(a.a || '');
  if (d.only_if?.look_src && /render|flat|sketch/.test(c.f.look_src || '') && d.only_if.look_src.test(c.f.look_src || '')) return true;   // They chose "make one for me"
  return false;
}
function draftsOf(pj, sk, c, items, labelOf) {
  const plan = c.route ? (sk.drafts[c.route] || []) : pastIntake(pj) ? (sk.drafts.new || []).map(d => ({ ...d, needs: [], after: [], after_any: null, only_if: null })) : [];
  const own = hasOwnArt(pj) || /I have|own|mine/.test(c.f.look_src || '');
  const out = [];
  for (const d of plan) {
    const st = draftDone(items, d.kind);
    const onlyOk = Object.entries(d.only_if || {}).every(([k, re]) => re.test(c.f[k] || ''));
    const needMiss = d.needs.filter(k => !landed(pj, c, { key: k, who: 'agent' }));
    const afterMiss = (d.after || []).filter(k => !draftDone(items, k).settled);
    const anyOk = !d.after_any || d.after_any.some(k => k === 'own' ? own : draftDone(items, k).settled);
    const asked = (pj.answered || []).some(x => x.key === 'want_' + d.kind) || (pj.asks || []).some(x => x.key === 'want_' + d.kind);
    const ok = permitted(pj, c, d) || ownerAskedDraft(pj, d.kind);
    const declined = (pj.answered || []).some(x => x.key === 'want_' + d.kind && NO.test(x.a || ''));
    const state = st.settled ? 'done' : st.waiting ? 'waiting' : declined ? 'declined' : !onlyOk && !ok ? 'not_needed' : needMiss.length || afterMiss.length || !anyOk ? 'later' : ok ? 'go' : asked ? 'asked' : 'ask';
    out.push({ kind: d.kind, name: DRAFT_NAME[d.kind], why: d.why, state, ...(state === 'later' ? { missing: [...needMiss.map(labelOf), ...afterMiss.map(k => DRAFT_NAME[k] + ' (signed off)'), ...(anyOk ? [] : [d.after_any.map(k => k === 'own' ? 'their own images' : DRAFT_NAME[k]).join(' or ') + ' (signed off)'])] } : {}), ...(state === 'ask' ? { q: DRAFT_Q[d.kind] } : {}) });
  }
  return out;
}

export function intakeOf(pj, items = []) {
  const { sk, kind, text } = skillOf(pj);
  const c = ctxOf(pj, sk, text);
  const labelOf = (k) => (pj.fields?.[k]?.label) || sk.fields?.[k]?.label || ({ route: 'Which route', look_src: 'What the look follows' }[k]) || k;
  const stages = stagesOf(sk, kind);
  const rows = stages.map(s => ({ ...s, qs: s.qs.filter(q => applies(q, c)).map(q => ({ ...q, done: landed(pj, c, q) })) }));
  const openOwner = rows.flatMap(s => s.qs.filter(q => q.who === 'owner' && !q.done).map(q => ({ ...q, stage: s.name })));
  const cur = rows.find(s => s.qs.some(q => q.who === 'owner' && !q.done)) || null;
  const curI = cur ? rows.indexOf(cur) : rows.length;
  const certsFor = c.market.map(m => (kind.certs?.[m] || sk.certs?.[m]) && `${m}: ${kind.certs?.[m] || sk.certs?.[m]}`).filter(Boolean).join('; ');
  const def = (q) => q.key === 'certs' ? certsFor : q.route ? sk.route.def(c) : typeof q.def === 'function' ? q.def(c) : q.def;
  const fill = rows.slice(0, Math.min(rows.length, curI + 2)).flatMap(s => s.qs.filter(q => q.who !== 'owner' && !q.done)).map(q => ({ key: q.key, label: labelOf(q.key), how: q.who === 'factory' ? 'hand to the factory (handoff, to=factory)' : 'infer from practice (state=infer, with reasoning)', suggest: def(q) || undefined, why: q.why }));
  // No sign-off without purchase items: list a main factory line first, following the industry split (update_brief lines)
  if (pj.mode !== 'service' && !(pj.lines || []).length && c.route) fill.unshift({ key: 'lines', label: 'Purchase items', how: 'List purchase items with update_brief lines: one line per main factory per the split (specified parts and services on their own lines)', suggest: sk.split, why: 'Without purchase items they cannot sign off or send RFQs' });
  const past = pastIntake(pj);
  const ask = (past ? [] : openOwner.slice(0, 3)).map(q => ({ key: q.key, q: q.q, options: q.opts || undefined, why: q.why, ...(saidHint(q, text) ? { he_already_said: saidHint(q, text) } : {}), ...(q.kind === 'date' ? { kind: 'date' } : {}), if_you_decide: def(q) ? `${def(q)} (${typeof q.def_why === 'function' ? q.def_why(c) : q.def_why || (q.route ? sk.route.def_why(c) : '')})` : undefined, stage: q.stage }));
  const drafts = draftsOf(pj, sk, c, items, labelOf);
  return {
    skill: `${sk.name} · ${kind.name}`, route: c.route ? ROUTE_NAME[c.route] : 'not decided yet',
    stage: past ? 'RFQs have been sent, so the playbook is no longer followed; if the need changes, change it as they say' : cur ? cur.name : 'Everything has been asked; you can go on to matching factories',
    stages: rows.map(s => { const o = s.qs.filter(q => q.who === 'owner' && !q.done).map(q => q.key), y = s.qs.filter(q => q.who !== 'owner' && !q.done).map(q => q.key); return `${s.name}: ${!o.length && !y.length ? 'complete' : [o.length ? 'waiting for them: ' + o.join(', ') : '', y.length ? 'for you to fill: ' + y.join(', ') : ''].filter(Boolean).join('; ')}`; }),
    ask_now: ask, fill_now: past ? [] : fill, ...(past ? { past_intake: true } : {}),
    drafts: drafts.filter(d => d.state !== 'not_needed'),
    reference: kind.ref || undefined, certs: certsFor || undefined,
    pitfalls: [...(kind.pitfalls || []), ...(sk.pitfalls || [])], split: sk.split, factory_will_ask: sk.factory_asks,
    route_note: c.route ? undefined : `${sk.route.why}; if you decide for them: ${sk.route.def(c)} (${sk.route.def_why(c)})`,
    ready: !openOwner.length || openOwner.every(q => ['target_price', 'ship_to', 'packaging'].includes(q.key)),
    _open: openOwner, _rows: rows, _drafts: drafts, _ctx: c, _sk: sk,
  };
}

// Checks before ask_owner: fill in first, ask only playbook items the owner must answer, never ask what was answered, ask before drafts
export function checkAsk(pj, questions, items, { briefDone = false } = {}) {
  const it = intakeOf(pj, items);
  if (it.past_intake) return { questions, skipped: [] };   // Follow-up questions after RFQs are sent work as before
  if (!briefDone && it.fill_now.length && !(pj.mode === 'service')) throw Object.assign(new Error(`Fill in first, then ask: update_brief has not been called this round. First write into the brief what is already in their words and files, plus what in fill_now you can infer / hand to the factory (${it.fill_now.slice(0, 6).map(x => x.key).join(', ')}), then ask them only what only they can answer`), { code: 'fill_first' });
  const open = it._open, allKeys = new Map(it._rows.flatMap(s => s.qs).map(q => [q.key, q]));
  const allowed = new Set(open.slice(0, 6).map(q => q.key));
  const draftAsk = new Map(it._drafts.filter(d => d.state === 'ask').map(d => ['want_' + d.kind, d]));
  const errs = [], out = []; let free = 0;
  for (const q of questions || []) {
    const k = String(q.key || '').trim();
    if (draftAsk.has(k)) { out.push({ ...q, key: k, q: q.q || draftAsk.get(k).q, options: (q.options?.length >= 2 ? q.options : ['Yes, show me a draft', 'No, I have my own images', 'Not now']) }); continue; }
    if (/^want_/.test(k)) { const d = it._drafts.find(x => 'want_' + x.kind === k); errs.push(d ? `${d.name} cannot be asked now: ${d.state === 'later' ? 'still needs ' + (d.missing || []).join(', ') : d.state === 'done' ? 'already settled' : d.state === 'waiting' ? 'they have not looked at the last draft' : d.state === 'declined' ? 'they said no' : d.state === 'asked' ? 'already asked, waiting for the answer' : 'they already agreed; just make it'}` : `This route (${it.route}) has no "${k.slice(5)}" draft in its plan`); continue; }
    if (/^x_/.test(k)) { if (free++ < 1) { out.push(q); continue; } errs.push('At most 1 off-playbook follow-up question per card'); continue; }
    const s = allKeys.get(k);
    if (!s) { errs.push(`"${k}" is not in the playbook. Ask playbook items (see intake.ask_now); for an off-playbook follow-up use key=x_short_name, at most 1 per card`); continue; }
    if (s.who !== 'owner') { errs.push(`Do not ask them "${k}": ${s.who === 'factory' ? 'the factory quotes it' : 'infer it from practice (with reasoning); they tick it in the brief'}`); continue; }
    if (!open.some(o => o.key === k)) { errs.push(`"${k}" is already answered / settled; do not ask again`); continue; }
    if (!allowed.has(k)) { errs.push(`"${k}" is not due yet: ask ${open.slice(0, 3).map(o => o.key).join(', ')} first, in order`); continue; }
    const opts = (q.options || []).filter(Boolean);
    const sopts = s.opts || [];
    if (opts.length < 2 && sopts.length < 2) { errs.push(`"${k}" needs 2-3 common options (they can also type), for example from a benchmark product or the value you inferred`); continue; }
    out.push({ ...q, key: k, q: q.q || s.q, options: opts.length >= 2 ? opts : sopts, ...(s.kind === 'date' ? { kind: 'date' } : {}) });
  }
  if (!out.length && errs.length) throw Object.assign(new Error(errs.join('; ')), { code: 'ask_rejected' });
  return { questions: out, skipped: errs };
}

// Checks before the agent makes a draft: does this route need it, did they say yes, is what it depends on settled
const KIND_OF = (name, input) => name === 'make_3d' ? '3d' : name === 'make_spec' ? 'spec' : (input?.kind || 'render');
export function checkDraft(pj, name, input, items) {
  if (pj.mode === 'service') return;
  const kind = KIND_OF(name, input);
  if (input?.based_on) return;   // Revising the last draft per their comments: studio checks that they actually asked for changes
  const it = intakeOf(pj, items);
  const dname = DRAFT_NAME[kind] || kind;
  if (ownerAskedDraft(pj, kind)) return;
  if (!it._ctx.route && !it.past_intake) throw Object.assign(new Error(`The route is not decided yet (off-the-shelf / modified / new design), so no ${dname}. Ask route first`), { code: 'no_route' });
  const d = it._drafts.find(x => x.kind === kind);
  if (!d) throw Object.assign(new Error(`This order follows "${it.route}", whose plan has no ${dname}. If they want one they will say so, or ask them first (drafts this route can ask about: ${it._drafts.map(x => x.name).join(', ') || 'none'})`), { code: 'not_in_plan' });
  if (d.state === 'done') throw Object.assign(new Error(`The ${dname} is already settled; no remake`), { code: 'already_settled' });
  if (d.state === 'waiting') throw Object.assign(new Error(`They have not looked at the last ${dname} draft`), { code: 'waiting' });
  if (d.state === 'declined') throw Object.assign(new Error(`They said no to a ${dname}`), { code: 'declined' });
  if (d.state === 'not_needed') throw Object.assign(new Error(`They have their own images / did not ask for a ${dname}; not making one`), { code: 'not_needed' });
  if (d.state === 'later') throw Object.assign(new Error(`The ${dname} cannot be made yet; still needs: ${(d.missing || []).join(', ')}`), { code: 'not_ready' });
  if (d.state !== 'go') throw Object.assign(new Error(`Ask before making a ${dname} (ask_owner with key=want_${kind}); make it only after they tap "Yes", they may have their own images`), { code: 'ask_first' });
}

// What the agent sees (internal fields removed)
export function intakeForAgent(pj, items) {
  if (pj.mode === 'service') return null;
  const it = intakeOf(pj, items);
  const { _open, _rows, _drafts, _ctx, _sk, ...rest } = it;
  return rest;
}
