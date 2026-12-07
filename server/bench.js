// Workbench: one picture + one table + one button. Turns an idea into a drawing pack a factory can quote and sample from without coming back with questions.
// Frontend: web2/src/bench.js, route /p/:id/bench. Plan: web2/WORKBENCH-PLAN.md.
//
// The record is the single source of truth: a parts table, six cells per part (material, colour & finish, size, process, how it joins, must achieve).
//   A cell has two states only: set (has text; ai=true when the AI pre-filled it, false once a person edits it) · factory (empty = the factory decides).
//   There is no "to be confirmed" state: issuing the drawing pack and pressing "Use this one" is the buyer confirming that version.
//   On first open the parts come from the latest spec sheet (spec.json written by studio.js); spec text like "TBD" counts as empty, and the sentence is kept for the factory.
// Drawing pack: the printout of the record (PDF with version number, what changed, numbered parts; empty cells print "Factory to fill"). It goes into the chat as a draft and
//   reaches factories with the inquiry only after the buyer presses "Use this one".
import fs from 'node:fs';
import path from 'node:path';
import { db, DATA, one, run, now, rid, J, S, need, Fail } from './db.js';
import { project, itemsOf, addItem, say, bump } from './store.js';
import { printPdf } from './sys.js';
import { pdfPreviews } from './materials.js';
import { fieldDefs } from './templates.js';

db.exec(`CREATE TABLE IF NOT EXISTS bench (project_id TEXT PRIMARY KEY, data TEXT DEFAULT '{}', rev INTEGER DEFAULT 0, v INTEGER DEFAULT 0, updated_at INTEGER);`);

export const CELLS = ['material', 'finish', 'dims', 'process', 'join', 'spec'];
const CELL_NAME = { material: 'Material', finish: 'Colour & finish', dims: 'Size', process: 'Process', join: 'How it joins', spec: 'Must achieve' };
const OPENRX = /\b(?:TBD|TBC|to be (?:confirmed|defined|decided|determined)|unknown|not (?:yet )?(?:defined|decided|confirmed)|pending|n\/a)\b/i;
const BARE = /^[\s;,.]*(?:TBD|TBC|to be (?:confirmed|defined|decided|determined)|unknown|pending|none|n\/a)[\s;,.]*$/i;   // a bare placeholder tells the factory nothing, so it is not printed
// Spec sheets are written for internal use and say things like "boss" or "ai+human": plain words before they reach the workbench and the pack
const plain = (s) => String(s ?? '').replace(/\bthe boss\b/gi, 'the buyer').replace(/\bboss\b/gi, 'buyer').replace(/ai\s*\+\s*human/gi, 'AI drafts, a person finalizes').replace(/\bai\b(?!\s*[A-Za-z])/g, 'AI');
const clip = (s, n) => plain(s).replace(/\s+/g, ' ').trim().slice(0, n);
const c01 = (x) => Math.max(0, Math.min(1, Number(x) || 0));

// One cell from one spec sentence. Placeholders such as "TBD" count as empty; the sentence is kept for the factory
function mk(v, why = '') {
  const t = clip(v, 160), w = clip(why, 240);
  if (!t) return { v: '', mode: 'factory', ai: false, why: w, t: 0, by: '' };
  if (OPENRX.test(t)) return { v: '', mode: 'factory', ai: false, why: clip(t + (w ? '; ' + w : ''), 240), t: 0, by: 'agent' };
  return { v: t, mode: 'set', ai: true, why: w, t: 0, by: 'agent' };
}
const blank = () => Object.fromEntries(CELLS.map(k => [k, mk('')]));

// The same part is named differently across a spec sheet ("front panel", "aluminium front panel", "front aluminium panel"):
// compare word by word; if the shared words cover at least 60% of the shorter name, it is the same part
const toks = (s) => { const t = new Set(); const x = String(s || '').toLowerCase(); for (const w of x.match(/[a-z0-9]+/g) || []) t.add(w); return t; };
const sim = (a, b) => { const A = toks(a), B = toks(b); if (!A.size || !B.size) return 0; let k = 0; for (const x of A) if (B.has(x)) k++; return k / Math.min(A.size, B.size) + k / (A.size + B.size) / 100; };
const nearest = (parts, name) => { let best = null, bs = 0; for (const p of parts) { const s = sim(p.name, name); if (s > bs) { bs = s; best = p; } } return bs >= 0.6 ? best : null; };

export function seedFrom(spec) {
  const parts = (spec.parts || []).slice(0, 40).map((p, i) => ({ id: 'p' + (i + 1), name: clip(p.name, 40) || `Part ${i + 1}`, qty: Number(p.qty) > 0 ? Math.round(Number(p.qty)) : 1, note: clip(p.note, 200),
    cells: { ...blank(), material: mk(p.material), process: mk(p.process) }, pin: null }));
  const whole = () => parts.find(p => /\b(?:whole|complete|finished|assembly|overall|unit)\b/i.test(p.name)) || parts[0];
  const at = (name) => {
    const hit = nearest(parts, name); if (hit) return hit;
    if (/\b(?:whole|complete|overall|outline|exterior|finished|unit)\b/i.test(name) && parts.length) return whole();
    const p = { id: 'p' + (parts.length + 1), name: clip(name, 40) || `Part ${parts.length + 1}`, qty: 1, note: '', cells: blank(), pin: null };
    parts.push(p); return p;
  };
  const put = (p, k, c) => { if (c.mode === 'set' || (p.cells[k].mode !== 'set' && c.why)) p.cells[k] = c; };
  for (const m of spec.materials || []) { if (!clip(m.part, 40)) continue; const p = at(m.part); put(p, 'material', mk(m.material, m.note)); if (clip(m.finish, 10)) put(p, 'finish', mk(m.finish)); }
  for (const c of spec.colors || []) { if (!clip(c.part, 40)) continue; const p = at(c.part);
    const v = [c.color, OPENRX.test(c.pantone || '') ? '' : c.pantone, c.finish].map(x => clip(x, 60)).filter(Boolean).join(' · ');
    put(p, 'finish', mk(OPENRX.test(clip(c.color, 60)) ? c.color : v, OPENRX.test(c.pantone || '') ? 'Colour code: ' + c.pantone : '')); }
  for (const d of spec.dimensions || []) { if (!clip(d.part, 40)) continue; const p = at(d.part); const c = mk(d.value, d.note);
    if (c.mode === 'set' && clip(d.tolerance, 10) && !OPENRX.test(d.tolerance)) c.tol = clip(d.tolerance, 80);
    put(p, 'dims', c); }
  const strs = (a, n = 16) => (Array.isArray(a) ? a : []).map(x => clip(typeof x === 'string' ? x : x?.what || x?.item || '', 300)).filter(Boolean).slice(0, n);
  return { parts: parts.slice(0, 60), whole: {
    packaging: (spec.packaging || []).slice(0, 12).map(x => ({ item: clip(x.item, 40), spec: clip(x.spec, 300) })).filter(x => x.item || x.spec),
    marking: strs(spec.marking), fragile: strs(spec.fragile, 8),
    qc: (spec.qc || []).slice(0, 16).map(x => ({ check: clip(x.check, 40), method: clip(x.method, 240), standard: clip(x.standard, 200) })).filter(x => x.check) }, history: [] };
}

// No spec sheet yet (one takes about two minutes and comes several steps later): seed a first table from the brief so there is something to edit straight away.
// Row one is the whole product: material, colour and size come from the brief (only these; private fields such as budget are never touched). Then the other goods in the brief (not services).
// Fields the buyer confirmed count as theirs; the rest are AI pre-fills; fields left to the other side stay empty for the factory. Until the buyer edits the table it follows the brief; once a spec sheet exists it takes over.
const BRIEF_CELL = { material: ['material', 'fabric', 'materials', 'inner'], finish: ['color', 'colour', 'finish', 'surface'], dims: ['size', 'dimensions'] };
export function seedFromBrief(pj) {
  const F = pj.fields || {}, defs = fieldDefs(pj.category) || {};
  const pub = (k) => { const f = F[k]; return f && !f.private && !defs[k]?.private && f.state !== 'na' ? f : null; };
  const val = (k, n = 300) => { const f = pub(k); return f && f.state !== 'handoff' ? clip(f.value, n) : ''; };
  const cellOf = (keys) => {
    for (const k of keys) { const f = pub(k); if (!f) continue; const v = clip(f.value, 160), lab = clip(f.label, 20) || k, sure = !!(f.confirmed || f.locked);
      if (f.state === 'handoff') return { ...mk(''), why: clip(`The brief leaves "${lab}" to the factory${f.by ? ' (' + f.by + ')' : ''}${v ? '; for reference: ' + v : ''}`, 240), by: 'agent' };
      if (!v) continue;
      const c = mk(v, `From the brief, "${lab}"${sure ? '' : ', not confirmed by you yet'}${!sure && f.why?.logic ? ': ' + f.why.logic : ''}`);
      if (c.mode === 'set') { c.ai = !sure; c.by = sure ? 'owner' : 'agent'; } return c; }
    return mk('');
  };
  const name = clip(val('product', 40) || pj.title, 40);
  const goods = (pj.lines || []).filter(l => l && l.kind !== 'service' && clip(l.title, 40));
  if (!name && !goods.length) return null;
  const parts = [{ id: 'p1', name: name || clip(goods[0].title, 40), qty: 1, note: '', cells: { ...blank(), material: cellOf(BRIEF_CELL.material), finish: cellOf(BRIEF_CELL.finish), dims: cellOf(BRIEF_CELL.dims) }, pin: null }];
  for (const l of goods) { const t = clip(l.title, 40); if (parts.length >= 20) break; if (sim(t, parts[0].name) >= 0.6 || parts.some(p => p.name === t)) continue;
    parts.push({ id: 'p' + (parts.length + 1), name: t, qty: 1, note: clip(l.why, 200), cells: blank(), pin: null }); }
  return { parts, whole: { packaging: val('packaging') ? [{ item: 'Packaging', spec: val('packaging') }] : [], marking: [val('labels'), val('logo')].filter(Boolean), fragile: [],
    qc: val('qc') ? [{ check: 'Inspection standard', method: val('qc', 240), standard: '' }] : [] }, history: [], seeded_from: 'brief', untouched: true };
}

// ───────── Counts: cells you set, cells the AI pre-filled, empty cells left to the factory ─────────
export function levels(b) {
  const n = { set: 0, ai: 0, factory: 0 };
  for (const p of b.parts) for (const k of CELLS) { const c = p.cells[k]; if (c?.mode !== 'set') n.factory++; else if (c.ai) n.ai++; else n.set++; }
  return { inquiry: { ok: b.parts.length > 0, left: 0 }, count: n, parts: b.parts.length };
}

// ───────── Read / store ─────────
const row = (pid) => one('SELECT * FROM bench WHERE project_id=?', pid);
function store(pid, b, { v } = {}) {
  const r = row(pid);
  if (r) run('UPDATE bench SET data=?, rev=rev+1, v=?, updated_at=? WHERE project_id=?', S(b), v ?? r.v, now(), pid);
  else run('INSERT INTO bench(project_id,data,rev,v,updated_at) VALUES(?,?,?,?,?)', pid, S(b), 0, v ?? 0, now());
  return row(pid);
}
const latestSpec = (its) => [...its].reverse().find(i => i.kind === 'pdf' && i.meta?.json && i.meta?.style !== 'pack' && !['rejected', 'replaced'].includes(i.status) && fs.existsSync(i.meta.json));
const isImg = (i) => ['generated', 'image'].includes(i.kind) && i.path && !['rejected', 'replaced'].includes(i.status);
function viewsOf(its, b) {
  const edited = []; for (const p of b?.parts || []) for (const k of ['material', 'finish', 'dims']) { const c = p.cells[k]; if (c?.by === 'owner' && c.t && c.mode === 'set') edited.push({ t: c.t, name: p.name, k }); }
  const img = its.filter(isImg).slice(-12).map(i => ({ id: i.id, name: i.name, style: i.meta?.style || (i.author === 'owner' ? 'upload' : ''), by: i.author, draft: i.status === 'draft', at: i.created_at, url: `/api/file/${i.id}` }));
  const cad = its.filter(i => i.kind === 'cad' && i.meta?.poster && !['rejected', 'replaced'].includes(i.status)).slice(-2).map(i => ({ id: i.meta.poster, name: i.name, style: 'model3d', by: 'agent', draft: i.status === 'draft', at: i.created_at, url: `/api/file/${i.meta.poster}`, cad: i.id }));
  const seen = new Set();
  return [...img, ...cad].filter(v => !seen.has(v.id) && seen.add(v.id)).map(v => { const late = v.by === 'agent' ? edited.filter(e => e.t > v.at) : []; return { ...v, stale: late.length, stale_what: late.slice(0, 3).map(e => ({ name: e.name, k: e.k })) }; });
}
// Only one pack version is live: approving a new one replaces older approved ones (or inquiries would carry two); issuing a new one replaces unseen drafts
const isPack = (i) => i.kind === 'pdf' && i.meta?.style === 'pack';
function tidy(pid, { drafts = false } = {}) {
  const ps = itemsOf(pid).filter(isPack), ok = ps.filter(i => i.status === 'read'), keep = ok.at(-1);
  let n = 0;
  for (const i of ok) if (i !== keep) { run(`UPDATE items SET status='replaced' WHERE id=?`, i.id); n++; }
  if (drafts) for (const i of ps) if (i.status === 'draft') { run(`UPDATE items SET status='replaced' WHERE id=?`, i.id); n++; }
  return n;
}
export function benchView(pj) {
  if (tidy(pj.id)) bump(pj.id);
  const its = itemsOf(pj.id); let r = row(pj.id);
  const spec = latestSpec(its);
  let b = r ? J(r.data, null) : null;
  const fresh = !b || (b.untouched && b.seeded_from === 'brief');   // no record yet, or only the brief-seeded table the buyer hasn't touched: it may be replaced whole
  if (fresh && spec) { const sp = J(fs.readFileSync(spec.meta.json, 'utf8'), null); if (sp) { b = { ...seedFrom(sp), seeded_from: spec.id, history: b?.history || [] }; r = store(pj.id, b); } }
  else if (fresh) { const nb = seedFromBrief(pj); if (nb && S([nb.parts, nb.whole]) !== S([b?.parts, b?.whole])) { b = { ...nb, history: b?.history || [] }; r = store(pj.id, b); } }
  const rec = b || { parts: [], whole: {}, history: [] };
  return { project: pj.id, title: pj.title || '', lang: 'en', exists: !!b, rev: r?.rev || 0, v: r?.v || 0,
    parts: rec.parts, whole: rec.whole || {}, history: (rec.history || []).map(h => ({ v: h.v, at: h.at, item: h.item, changes: h.changes || [] })),
    seeded_from: rec.seeded_from || '', spec: spec ? { id: spec.id, name: spec.name, newer: !!(b && rec.seeded_from && rec.seeded_from !== spec.id) } : null,
    views: viewsOf(its, b), levels: levels(rec), cells: CELLS };
}
function clean(body, its, prev) {
  const ids = new Set(its.map(i => i.id)); for (const i of its) if (i.kind === 'cad' && i.meta?.poster) ids.add(i.meta.poster);
  const used = new Set();
  return (Array.isArray(body?.parts) ? body.parts : []).slice(0, 60).map((p, idx) => {
    const id = /^p\w{1,10}$/.test(p?.id || '') && !used.has(p.id) ? p.id : 'p' + rid('x').slice(2, 8); used.add(id);
    const old = prev?.parts?.find(x => x.id === id);
    const cells = Object.fromEntries(CELLS.map(k => {
      const c = p?.cells?.[k] || {}, o = old?.cells?.[k];
      const v = c.mode === 'set' ? clip(c.v, 160) : '';
      const n = { v, mode: v ? 'set' : 'factory', ai: v ? !!c.ai : false, why: clip(c.why, 240) };
      if (k === 'dims' && v && clip(c.tol, 80)) n.tol = clip(c.tol, 80);
      const same = o && o.v === n.v && o.mode === n.mode && !!o.ai === n.ai && (o.tol || '') === (n.tol || '');
      const touched = o ? !same : !!v;   // a newly added part: its empty cells don't count as edited
      n.t = touched ? now() : (o?.t || 0); n.by = touched ? 'owner' : (o?.by || '');
      return [k, n];
    }));
    const pin = p?.pin && ids.has(p.pin.view) && Number.isFinite(Number(p.pin.x)) && Number.isFinite(Number(p.pin.y)) ? { view: p.pin.view, x: c01(p.pin.x), y: c01(p.pin.y) } : null;
    return { id, name: clip(p?.name, 40) || `Part ${idx + 1}`, qty: Math.max(1, Math.min(1e6, Math.round(Number(p?.qty) || 1))), note: clip(old?.note ?? p?.note, 200), cells, pin, ...((old ? old.own : true) ? { own: true } : {}), ...(old?.asks?.length ? { asks: old.asks } : {}) };   // own: a part the buyer added (kept on re-seed)
  });
}
export function benchSave(pj, body) {
  const its = itemsOf(pj.id), r = row(pj.id), prev = r ? J(r.data, null) : null;
  const b = { ...(prev || { whole: {}, history: [] }), parts: clean(body, its, prev), untouched: false };
  store(pj.id, b); bump(pj.id);
  return benchView(pj);
}
// A newer spec sheet: rebuild the table from it. Cells the buyer edited (by=owner) and pins on the picture stay
export function benchReseed(pj) {
  const its = itemsOf(pj.id), spec = latestSpec(its); need(spec, 'no_spec', 'No spec sheet yet: ask your agent to write one, or add parts yourself');
  const sp = J(fs.readFileSync(spec.meta.json, 'utf8'), null); need(sp, 'bad_spec', 'This spec sheet cannot be read');
  const r = row(pj.id), prev = r ? J(r.data, null) : null, b = seedFrom(sp), hit = new Set();
  if (prev) for (const p of b.parts) { const o = nearest(prev.parts || [], p.name); if (!o) continue;
    hit.add(o.id); p.pin = o.pin || null; if (o.asks?.length) p.asks = o.asks; for (const k of CELLS) if (o.cells?.[k]?.by === 'owner') p.cells[k] = o.cells[k]; }
  for (const o of prev?.parts || []) if ((o.own || CELLS.some(k => o.cells?.[k]?.by === 'owner' && o.cells[k].mode === 'set')) && !hit.has(o.id) && b.parts.length < 60) b.parts.push(b.parts.some(p => p.id === o.id) ? { ...o, id: 'p' + rid('x').slice(2, 8) } : o);   // parts the buyer added stay even if the new spec sheet lacks them
  b.history = prev?.history || []; b.seeded_from = spec.id;
  store(pj.id, b); bump(pj.id);
  return benchView(pj);
}

// ───────── Drawing pack ─────────
const escH = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const disp = (c) => c?.mode === 'set' ? c.v + (c.tol ? ` (${c.tol})` : '') : 'Factory to fill';
const snapOf = (b) => b.parts.map(p => ({ id: p.id, name: p.name, qty: p.qty, c: Object.fromEntries(CELLS.map(k => [k, disp(p.cells[k])])) }));
function diff(prev, cur) {
  if (!prev) return [];
  const out = [], byId = new Map(prev.map(p => [p.id, p]));
  const raw = (x) => x === 'Factory to fill' ? '' : x;
  for (const p of cur) { const o = byId.get(p.id); if (!o) { out.push({ op: 'add', name: p.name }); continue; }
    if (o.name !== p.name) out.push({ op: 'rename', name: p.name, from: o.name }); if (o.qty !== p.qty) out.push({ op: 'qty', name: p.name, from: o.qty, to: p.qty });
    for (const k of CELLS) if (o.c[k] !== p.c[k]) out.push({ op: 'cell', name: p.name, k, from: raw(o.c[k]), to: raw(p.c[k]) }); byId.delete(p.id); }
  for (const o of byId.values()) out.push({ op: 'del', name: o.name });
  return out.slice(0, 40);
}
// One change as one sentence (used in the pack and the agent digest; the page writes its own)
const chgText = (c) => typeof c === 'string' ? c : c.op === 'add' ? `Added part "${c.name}"` : c.op === 'del' ? `Removed part "${c.name}"` : c.op === 'rename' ? `"${c.from}" renamed "${c.name}"`
  : c.op === 'qty' ? `"${c.name}" quantity ${c.from} -> ${c.to}` : `"${c.name}" ${(CELL_NAME[c.k] || '').toLowerCase()}: ${c.from || 'Factory to fill'} -> ${c.to || 'Factory to fill'}`;
function packHtml(pj, b, n, changes, figs) {
  const P = b.parts, W = b.whole || {};
  const cellH = (c) => c?.mode === 'set' ? `${escH(c.v)}${c.tol ? `<br><span class="sm">Tolerance ${escH(c.tol)}</span>` : ''}` : '<span class="tg">Factory to fill</span>';
  const num = (i) => `<span class="num">${i + 1}</span>`;
  const more = P.some(p => ['join', 'spec'].some(k => p.cells[k].mode === 'set'));
  const notes = []; P.forEach((p, i) => { for (const k of CELLS) { const c = p.cells[k]; if (c.mode !== 'set' && c.why && !BARE.test(c.why)) notes.push([num(i), escH(p.name), CELL_NAME[k], escH(c.why)]); } });
  const tbl = (heads, rows, cls = '') => rows.length ? `<table class="${cls}"><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '';
  const list = (a) => `<ul>${a.map(x => `<li>${escH(x)}</li>`).join('')}</ul>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 13mm 13mm 15mm; }
  body { font: 10pt/1.5 'Helvetica Neue', Arial, sans-serif; color: #0a0a0a; }
  .hd { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0a0a0a; padding-bottom: 6px; margin-bottom: 8px; }
  .hd b { font-size: 17pt; line-height: 1.2; } .hd span { font: 9pt/1.4 Menlo, monospace; color: #555; text-align: right; white-space: nowrap; }
  .ver { display: inline-block; background: #0a0a0a; color: #fff; padding: 1px 8px; border-radius: 3px; font: 600 11pt Menlo, monospace; }
  h2 { font-size: 11pt; margin: 12px 0 5px; break-after: avoid; } h2 i { font: normal 8.5pt Menlo, monospace; color: #888; margin-left: 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 9pt; } th, td { border: 1px solid #bbb; padding: 4px 6px; text-align: left; vertical-align: top; } th { background: #f1f1ee; font-weight: 600; white-space: nowrap; }
  tr { break-inside: avoid; } td:first-child { white-space: nowrap; width: 1%; }
  .chg { background: #f6f6f3; padding: 6px 10px; margin: 0; font-size: 9.5pt; } ul.chg { padding-left: 24px; }
  .figs { display: flex; gap: 8px; justify-content: center; align-items: flex-start; }
  figure { margin: 0; text-align: center; break-inside: avoid; } figure .im { position: relative; display: inline-block; border: 1px solid #ddd; line-height: 0; } figure img { max-height: ${figs.length > 1 ? 70 : 92}mm; max-width: 100%; display: block; }
  figure .pn { position: absolute; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 50%; background: #0A6FD6; color: #fff; font: 700 8.5pt/16px Menlo, monospace; text-align: center; box-shadow: 0 0 0 1.5px #fff; }
  figcaption { font-size: 8.5pt; color: #666; padding: 3px 0 0; line-height: 1.4; }
  .tg { font-size: 8pt; padding: 0 4px; border-radius: 2px; white-space: nowrap; background: #FFF1D6; color: #7a4800; border: 1px solid #d9a441; }
  .num { display: inline-block; min-width: 16px; height: 16px; border-radius: 50%; background: #0A6FD6; color: #fff; font: 700 8.5pt/16px Menlo, monospace; text-align: center; }
  .sm { font-size: 8pt; color: #666; } .note { font-size: 8.5pt; color: #666; margin-top: 14px; border-top: 1px solid #ddd; padding-top: 6px; }
  ul { margin: 4px 0; padding-left: 16px; }
  </style></head><body>
  <div class="hd"><b>${escH(pj.title || 'Product')}</b><span>Drawing pack <span class="ver">v${n}</span><br>${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)} · Equator Port</span></div>
  ${n === 1 ? '<p class="chg">First version. Cells marked "Factory to fill" are for the factory to fill in; what it fills counts once both sides confirm.</p>' : changes.length ? `<ul class="chg">${changes.map(c => `<li>${escH(chgText(c))}</li>`).join('')}</ul>` : '<p class="chg">The parts table is unchanged from the previous version.</p>'}
  ${figs.length ? `<h2>Views</h2><div class="figs">${figs.map(f => `<figure><div class="im"><img src="file://${encodeURI(f.file)}">${f.pins.map(([no, x, y]) => `<i class="pn" style="left:${(x * 100).toFixed(2)}%;top:${(y * 100).toFixed(2)}%">${no}</i>`).join('')}</div><figcaption>${escH(f.name)}${f.pins.length ? ' · blue numbers match the parts table' : ''}. Not to scale; the numbers in the table are what count.</figcaption></figure>`).join('')}</div>` : ''}
  <h2>Parts</h2>${tbl(['No.', 'Part', 'Qty', 'Material', 'Colour & finish', 'Size', 'Process'], P.map((p, i) => [num(i), `<b>${escH(p.name)}</b>`, p.qty, cellH(p.cells.material), cellH(p.cells.finish), cellH(p.cells.dims), cellH(p.cells.process)]))}
  ${more ? `<h2>Joins & requirements</h2>${tbl(['No.', 'Part', 'How it joins', 'Must achieve'], P.map((p, i) => [p, i]).filter(([p]) => ['join', 'spec'].some(k => p.cells[k].mode === 'set')).map(([p, i]) => [num(i), escH(p.name), cellH(p.cells.join), cellH(p.cells.spec)]))}` : ''}
  ${notes.length ? `<h2>Open cells: what is known so far</h2>${tbl(['No.', 'Part', 'Cell', 'Note'], notes.slice(0, 40))}` : ''}
  ${P.some(p => p.note) ? `<h2>Part notes</h2>${tbl(['No.', 'Part', 'Requirement'], P.map((p, i) => [p, i]).filter(([p]) => p.note).map(([p, i]) => [num(i), escH(p.name), escH(p.note)]))}` : ''}
  ${W.packaging?.length ? `<h2>Packaging</h2>${tbl(['Item', 'Requirement'], W.packaging.map(x => [escH(x.item), escH(x.spec)]))}` : ''}
  ${W.marking?.length ? `<h2>Marking</h2>${list(W.marking)}` : ''}
  ${W.qc?.length ? `<h2>Acceptance</h2>${tbl(['Check', 'Method', 'Standard'], W.qc.map(x => [escH(x.check), escH(x.method), escH(x.standard)]))}` : ''}
  ${W.fragile?.length ? `<h2>Watch-outs</h2>${list(W.fragile)}` : ''}
  <p class="note">Generated by the Equator Port workbench from the parts table the buyer confirmed, version v${n}. Please state the version your quote or sample is based on.</p>
  </body></html>`;
}
const RUN = new Set();
export async function benchPack(pj) {
  need(!RUN.has(pj.id), 'busy', 'The drawing pack is being made; one moment');
  const r = row(pj.id), b = r ? J(r.data, null) : null; need(b && b.parts.length, 'empty', 'The parts table is empty: add parts, or ask your agent for a spec sheet');
  RUN.add(pj.id);
  try {
    const its = itemsOf(pj.id), n = (r.v || 0) + 1, hist = b.history || [];
    const prevSnap = [...hist].reverse().find(h => h.snap)?.snap || null, snap = snapOf(b), changes = diff(prevSnap, snap);
    const fileOf = (i) => (i.meta?.previews?.[0] && fs.existsSync(i.meta.previews[0])) ? i.meta.previews[0] : (/\.(png|jpe?g|webp|gif)$/i.test(i.path || '') && fs.existsSync(i.path) ? i.path : null);
    const byView = new Map(); b.parts.forEach((p, i) => { if (p.pin) (byView.get(p.pin.view) || byView.set(p.pin.view, []).get(p.pin.view)).push([i + 1, p.pin.x, p.pin.y]); });
    let figs = [...byView.entries()].map(([vid, pins]) => { const i = its.find(x => x.id === vid); const f = i && fileOf(i); return f ? { file: f, name: i.name, pins } : null; }).filter(Boolean).slice(0, 2);
    if (!figs.length) figs = its.filter(i => isImg(i) && i.author === 'agent' && i.status !== 'draft').slice(-2).map(i => ({ file: fileOf(i), name: i.name, pins: [] })).filter(f => f.file);
    const dir = path.resolve(DATA, 'files', pj.id, rid('pack')); fs.mkdirSync(dir, { recursive: true });
    const html = path.join(dir, 'pack.html'), pdf = path.join(dir, `drawing-pack-v${n}.pdf`), json = path.join(dir, 'pack.json');
    fs.writeFileSync(html, packHtml(pj, b, n, changes, figs)); fs.writeFileSync(json, JSON.stringify({ v: n, parts: b.parts, whole: b.whole, changes }, null, 2));
    try { await printPdf(html, pdf, { budget: 4000, timeout: 120000 }); } catch (e) { throw new Fail('no_pdf', 'This machine cannot make a PDF right now: ' + String(e.message || e).slice(0, 120), 500); }
    let pv = { pages: 0, images: [] }; try { pv = await pdfPreviews(pdf, dir, 4); } catch { /* downloadable even without previews */ }
    const fac = b.parts.reduce((a, p) => a + ['material', 'finish', 'dims'].filter(k => p.cells[k].mode !== 'set').length, 0);
    tidy(pj.id, { drafts: true });   // unseen drafts of earlier versions are replaced by this one
    const it = addItem(pj.id, { kind: 'pdf', author: 'agent', name: `Drawing pack · v${n}`, path: pdf, mime: 'application/pdf', size: fs.statSync(pdf).size, status: 'draft',
      reading: `Drawing pack v${n} set by the buyer on the workbench (${b.parts.length} parts; "Factory to fill" cells are for the factory).\n` + b.parts.map((p, i) => `${i + 1} ${p.name} ×${p.qty}: material ${disp(p.cells.material)}; colour & finish ${disp(p.cells.finish)}; size ${disp(p.cells.dims)}; process ${disp(p.cells.process)}`).join('\n') + (changes.length ? `\nChanged in this version: ${changes.map(chgText).join('; ')}` : ''),
      meta: { draft: true, style: 'pack', group: 'bench', round: n, parent: '', pages: pv.pages || 0, previews: pv.images || [], json, bench_v: n } });
    b.history = [...hist.map(h => ({ v: h.v, at: h.at, item: h.item, changes: h.changes })), { v: n, at: now(), item: it.id, changes, snap }].slice(-20);
    b.untouched = false;   // a pack was issued, so the buyer owns this table now; brief changes no longer replace it
    store(pj.id, b, { v: n });
    say(pj.id, 'agent', `Drawing pack v${n} is ready: ${b.parts.length} parts, ${fac} cells for the factory to fill in.${n > 1 && changes.length ? ` ${changes.length} changes in this version.` : ''} It goes to factories only after you approve it.`, { drafts: [it.id], kind: 'pack' });
    return { item: it.id, changes, ...benchView(pj) };
  } finally { RUN.delete(pj.id); }
}

// ───────── Outlets for the agents (the buyer agent's state, what factory agents may see, factory questions) ─────────
// benchDigest(pid, 'buyer')   the current table (including edits after the last approval) + counts + which pack version is approved
// benchDigest(pid, 'factory') only the pack version the buyer approved (null if none): factories never see unapproved edits
// Both carry parts:[{no,id,name,qty,cells:{material…: text | '' ('' = Factory to fill)}}] and a ready-written text. Private numbers are not handled here; run maskPrivate before sending to the other side.
export function benchDigest(pid, who = 'buyer') {
  const r = row(pid), b = r ? J(r.data, null) : null; if (!b?.parts?.length) return null;
  const packs = itemsOf(pid).filter(isPack), okd = packs.filter(i => i.status === 'read').at(-1), wait = packs.filter(i => i.status === 'draft').at(-1);
  const pk = okd && fs.existsSync(okd.meta?.json || '') ? J(fs.readFileSync(okd.meta.json, 'utf8'), null) : null;
  const shape = (ps) => ps.map((p, i) => ({ no: i + 1, id: p.id, name: p.name, qty: p.qty, cells: Object.fromEntries(CELLS.map(k => [k, p.cells?.[k]?.mode === 'set' ? disp(p.cells[k]) : ''])) }));
  const lines = (ps) => ps.map(p => `${p.no} ${p.name} ×${p.qty}: ` + CELLS.filter(k => p.cells[k] || ['material', 'finish', 'dims'].includes(k)).map(k => `${CELL_NAME[k].toLowerCase()} ${p.cells[k] || 'Factory to fill'}`).join('; ')).join('\n');
  if (who === 'factory') {
    if (!pk?.parts?.length) return null;
    const parts = shape(pk.parts), open = parts.reduce((a, p) => a + ['material', 'finish', 'dims'].filter(k => !p.cells[k]).length, 0);
    return { v: okd.meta.bench_v || pk.v, item: okd.id, parts, open,
      text: `Drawing pack v${okd.meta.bench_v || pk.v} approved by the buyer (${parts.length} parts; the ${open} "Factory to fill" cells are yours to propose; state that your quote is based on v${okd.meta.bench_v || pk.v}):\n${lines(parts)}` };
  }
  const parts = shape(b.parts), n = levels(b).count, dirty = !!pk && S(snapOf(b)) !== S(snapOf({ parts: pk.parts }));
  const mine = []; b.parts.forEach(p => { for (const k of CELLS) if (p.cells[k]?.mode === 'set' && !p.cells[k].ai) mine.push(`${p.name} · ${CELL_NAME[k]}`); });
  const asks = []; b.parts.forEach((p, i) => { for (const a of p.asks || []) if (a.at > (p.cells[a.k]?.t || 0)) asks.push({ no: i + 1, part: p.name, cell: a.k, text: a.text, party: a.party }); });
  const state = okd ? `approved up to v${okd.meta.bench_v}${dirty ? ', and the buyer edited the table after approving without issuing a new version' : ''}` : 'no approved version yet';
  return { v: r.v || 0, approved: okd ? { v: okd.meta.bench_v, item: okd.id } : null, waiting: wait ? { v: wait.meta.bench_v, item: wait.id } : null, dirty, from: b.seeded_from === 'brief' ? 'brief' : b.seeded_from ? 'spec' : 'owner',
    parts, counts: n, mine: mine.slice(0, 40), asks,
    text: `Workbench parts table: ${parts.length} parts; the buyer set ${n.set} cells, the AI pre-filled ${n.ai}, ${n.factory} are empty for the factory. Drawing pack: ${state}${wait ? `; v${wait.meta.bench_v} waits for "Use this one"` : ''}.` +
      `${mine.length ? `\nCells the buyer set (don't ask again, don't contradict): ${mine.slice(0, 12).join(', ')}` : ''}${asks.length ? `\nFactory questions not answered yet: ${asks.slice(0, 6).map(a => `${a.part}${a.cell ? ' · ' + CELL_NAME[a.cell] : ''}: ${a.text}`).join('; ')}` : ''}\n${lines(parts)}` };
}
// A factory asks about a part or one cell: the question hangs on that cell and the workbench marks it; filling or changing the cell counts as the answer.
//   part: part id, number (from 1) or name (closest match); cell: material / finish / dims / process / join / spec or its display name; empty = the whole part
export function benchAsk(pid, { part = '', cell = '', text = '', party = '', thread = '' } = {}) {
  const r = row(pid), b = r ? J(r.data, null) : null, t = clip(text, 400); if (!b?.parts?.length || !t) return null;
  const p = b.parts.find(x => x.id === part) || (/^\d+$/.test(String(part)) ? b.parts[Number(part) - 1] : null) || nearest(b.parts, String(part)); if (!p) return null;
  const k = CELLS.includes(cell) ? cell : (Object.entries(CELL_NAME).find(([, nm]) => nm.toLowerCase() === String(cell).toLowerCase())?.[0] || '');
  p.asks = [...(p.asks || []), { k, text: t, party: clip(party, 60), thread: clip(thread, 40), at: now() }].slice(-12);
  store(pid, b); bump(pid);
  return { part: p.id, no: b.parts.indexOf(p) + 1, name: p.name, cell: k };
}

export const BENCH_ROUTES = (json) => {
  const own = (user, id) => { const p = project(id); need(p && p.user_id === user.id, 'no_project', 'No such project', 404); return p; };
  return [
    ['GET', /^\/api\/projects\/(\w+)\/bench$/, async (req, u, user, [id]) => benchView(own(user, id))],
    ['POST', /^\/api\/projects\/(\w+)\/bench\/save$/, async (req, u, user, [id]) => benchSave(own(user, id), await json(req))],
    ['POST', /^\/api\/projects\/(\w+)\/bench\/reseed$/, async (req, u, user, [id]) => benchReseed(own(user, id))],
    ['POST', /^\/api\/projects\/(\w+)\/bench\/pack$/, async (req, u, user, [id]) => benchPack(own(user, id))],
  ];
};
