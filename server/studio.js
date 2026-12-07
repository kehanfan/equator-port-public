// Design studio: drafts the model can make directly, your agent makes itself (2026-12-01: "some things can be made directly with models... first make the rendering I want,
// then generate engineering files factories can read" "generated material must be laid out in the front end... it goes in only after I confirm; this is a negotiation too, with the AI as the counterpart").
//   - Everything produced is a draft (items.status='draft'): the platform posts it to the chat and the owner says "use this / change... / no". Only approved drafts join the materials; unapproved ones never go to factories.
//   - Renderings, three views, colorways, packaging, flat sketches, exploded views: Seedream (images.js). References are the owner's own images (PSD converted first); the prompt says what the reference shows.
//   - 3D: Seed3D 2.0 (Volcano Engine Ark, about CNY 2.4, 6-9 minutes) -> GLB (rotatable) + STL (real size, for blank 3D prints and as a modeling reference for factories).
//   - Spec sheet: the model writes specs from approved drafts and the brief, the platform lays it out as a PDF (dimensions, materials, colors, parts, processes, fragile points, packaging, marking, acceptance, what is missing and who fills it).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { printPdf } from './sys.js';
import { DATA, ROOT, run, one, rid, now, Fail } from './db.js';
import { project, saveProject, itemsOf, item, addItem, saveFile, say, trace, bump } from './store.js';
import { draw, asRef, NAMES, IMAGE_LIMIT } from './images.js';
import { complete } from './llm.js';
import { glbToStl } from './mesh.js';
import { pdfPreviews } from './materials.js';

const LIMIT_3D = Number(process.env.AGENT_3D_LIMIT || 4);
const ARK = 'https://ark.cn-beijing.volces.com/api/v3';
const sh = (cmd, args, timeout = 120000) => new Promise((res, rej) => execFile(cmd, args, { timeout, maxBuffer: 32 << 20 }, (e, o) => e ? rej(e) : res(o)));
const ledger = (row) => fs.appendFileSync(path.join(DATA, 'studio.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...row }) + '\n');
function arkKey() {
  for (const f of [os.homedir() + '/.config/equator-agent/ark.env', os.homedir() + '/.config/qnps/key-20261114-unidentified.env']) {
    try { const m = fs.readFileSync(f, 'utf8').match(/^(?:DOUBAO_API_KEY|ARK_API_KEY)=(.+)$/m); if (m) return m[1].trim().replace(/^["']|["']$/g, ''); } catch { /* */ }
  }
  return null;
}

// Drafts are posted to the chat (the owner looks, discusses and approves there)
const DRAFT_MSG = {
  en: (what, n, ref) => `Draft ${n} of the ${what} is ready${ref ? ' (based on your image)' : ''}. Tap “Use this” if it's right, or tell me what to change.`,
};
const WHAT = {
  en: (k) => ({ render: 'render', views: 'multi-view sheet', turnaround: 'orthographic views', colorways: 'colourways', packaging: 'packaging mock-up', scene: 'lifestyle image', flat: 'flat sketch', exploded: 'exploded view', model3d: '3D model', spec: 'spec sheet' }[k] || 'draft'),
};
function postDraft(pid, it, kind) {
    const prev = it.meta.parent ? item(it.meta.parent) : null;
  const how = prev?.meta?.note ? `This one follows your note: “${prev.meta.note}”.` + ' ' : '';
  const ownRef = (Array.isArray(it.meta.refs) ? it.meta.refs : []).some(r => item(typeof r === 'string' ? r : r?.id)?.author === 'owner');   // 12-02: it said "based on your images" even when they had given none
  say(pid, 'agent', how + DRAFT_MSG.en(WHAT.en(kind), it.meta.round || 1, ownRef), { drafts: [it.id], kind });
}

// References: the owner's images (PSD as the converted preview), approved drafts, the first page of PDFs
export function refFiles(pid, ids = []) {
  const its = itemsOf(pid);
  const pick = ids.length ? ids.map(id => its.find(i => i.id === id)).filter(Boolean) : its.filter(i => i.author === 'owner' && i.kind === 'image').slice(-2);
  return pick.map(i => (i.meta.previews?.[0] && fs.existsSync(i.meta.previews[0])) ? i.meta.previews[0] : i.path).filter(Boolean);
}

// One round of drafts: drafts of the same thing form a group; each revision is round + 1 and the previous draft is marked replaced
function nextRound(pid, basedOn, style = '') {
  const prev = basedOn ? item(basedOn) : null;
  const same = (i) => (i.kind === 'cad' ? 'model3d' : i.meta?.style || '') === style;
  if (prev && prev.project_id === pid && style && !same(prev)) return { group: rid('g'), round: 1, parent: prev.id, prev: null };
  if (prev && prev.project_id === pid) {
    run(`UPDATE items SET status='replaced' WHERE id=? AND status='draft'`, prev.id);
    return { group: prev.meta.group || prev.id, round: (prev.meta.round || 1) + 1, parent: prev.id, prev };
  }
  return { group: rid('g'), round: 1, parent: '', prev: null };
}

// 1. Image drafts
const RUN_DESIGN = new Map();   // Project -> draft kinds being made right now (one at a time per kind)
// Did they ask for changes after this draft was settled (their words in the chat, or a "change this" note)
function ownerAskedChange(pid, since) {
  const said = (one(`SELECT COUNT(*) n FROM chat WHERE project_id=? AND role='owner' AND created_at>? AND meta NOT LIKE '%"review"%' AND text NOT LIKE '%→%' AND text NOT LIKE '📎%'`, pid, since) || {}).n;
  const revise = itemsOf(pid).some(i => i.author === 'agent' && i.meta?.review === 'revise' && (i.meta?.reviewed_at || 0) > since);
  return said > 0 || revise;
}
function checkDesign(pid, { kind = 'render', based_on = '' }) {
  if ((RUN_DESIGN.get(pid) || new Set()).has(kind)) throw Object.assign(new Error('A draft of this kind is already being made (a dozen seconds); wait until they have seen it'), { code: 'busy_design' });
  // They already settled this kind: no new draft unless they ask for changes; a change can only be made as the next draft of the settled one (based_on)
  const settledOne = itemsOf(pid).filter(i => i.author === 'agent' && i.meta?.style === kind && i.status === 'read').pop();
  if (settledOne) {
    const at = settledOne.meta?.reviewed_at || settledOne.created_at;
    if (!based_on) throw Object.assign(new Error(`They already settled "${settledOne.name}". If they did not ask for changes, make no more; if they said what to change, make the next draft with based_on=${settledOne.id}`), { code: 'already_settled' });
    if (!ownerAskedChange(pid, at)) throw Object.assign(new Error(`They have not asked for changes since settling "${settledOne.name}"; no new draft`), { code: 'no_change_asked' });
  }
  // Round three: 9 colorway drafts in 13 minutes and they could not tell which was newest. While they have not responded to the last draft of something, no next draft
  const waiting = itemsOf(pid).filter(i => i.status === 'draft' && i.author === 'agent' && i.meta?.style === kind && !i.meta?.review && i.id !== based_on);
  if (waiting.length) throw Object.assign(new Error(`They have not looked at the last draft (${waiting[waiting.length - 1].name}) yet; wait for their response before the next one`), { code: 'wait_review' });
}
// Check everything before telling the agent "started" (if a check fails, tell the agent it was not done)
const RUN_SPEC = new Set();   // Projects with a spec sheet being written (one at a time)
export function precheck(pid, what, input = {}) {
  if (what === 'design') checkDesign(pid, input);
  if (what === 'make_3d') check3d(pid, input);
  if (what === 'make_spec' && RUN_SPEC.has(pid)) throw Object.assign(new Error('A spec sheet is already being written (a minute or two); wait until they have seen it'), { code: 'busy_spec' });
}
export async function design(pid, { kind = 'render', prompt, ref_item_ids = [], based_on = '' }) {
  checkDesign(pid, { kind, based_on });
  const rs = RUN_DESIGN.get(pid) || new Set(); rs.add(kind); RUN_DESIGN.set(pid, rs);
  try { return await designRun(pid, { kind, prompt, ref_item_ids, based_on }); } finally { rs.delete(kind); }
}
async function designRun(pid, { kind = 'render', prompt, ref_item_ids = [], based_on = '' }) {
  const r = nextRound(pid, based_on, kind);
  const refs = refFiles(pid, ref_item_ids);
  if (r.prev?.path && !ref_item_ids.includes(r.prev.id)) refs.unshift(r.prev.path);   // Revisions: the previous draft is a reference too
  // Round three: a milk frother buyer kept saying "cream-white body" and the image came out clear glass. Look points settled in the brief are always included
  const pj = project(pid);
  const keys = ['product', 'color', 'material', 'size', 'finish', 'enclosure', 'shape', 'fabric', 'print', 'logo', 'packaging', 'box_type', 'inner', 'capacity', 'dims'];
  const must = keys.map(k => pj.fields?.[k]).filter(f => f?.value && f.state !== 'na' && (f.confirmed || f.locked || f.state === 'known')).map(f => `${f.label}: ${f.value}`).join('; ');
  const it = await draw(pid, { prompt: must ? `${prompt}\nMust match (settled by the owner): ${must}` : prompt, style: kind, refs, draft: true, group: r.group, round: r.round, parent: r.parent });
  postDraft(pid, it, kind);
  return it;
}

// 2. 3D: Seed3D from one image (best an approved rendering: a single object on a clean background)
const RUN3D = new Set();   // Projects generating 3D right now
function check3d(pid, { from_item_id, based_on = '' }) {
  if (!arkKey()) throw new Error('The 3D service has no key');
  const src = item(from_item_id);
  if (!src || src.project_id !== pid) throw new Error('No such image');
  // Tested 2026-12-01 (jewelry): a composite like a three-view sheet becomes several separate objects. Only single-object images are accepted
  if (['turnaround', 'views', 'colorways', 'exploded', 'barcode'].includes(src.meta?.style)) throw new Error('3D must come from a single-object rendering; three views, colorways and exploded views are several images in one and become several objects. Make one single-object rendering first (kind=render), then generate');
  if (!['image', 'generated'].includes(src.kind)) throw new Error('This material is not an image, so no 3D can be made from it');
  const used = one(`SELECT COUNT(*) n FROM items WHERE project_id=? AND kind='cad' AND author='agent'`, pid).n;
  if (used >= LIMIT_3D) throw new Error(`This project has already made ${LIMIT_3D} 3D models; work with those for now`);
  if (RUN3D.has(pid)) throw Object.assign(new Error('A 3D model is already being generated (6-9 minutes); wait until they have seen it'), { code: 'busy_3d' });
  const wait3 = itemsOf(pid).filter(i => i.kind === 'cad' && i.author === 'agent' && i.status === 'draft' && !i.meta?.review && i.id !== based_on);
  if (wait3.length) throw Object.assign(new Error(`They have not responded to the last 3D model (${wait3[wait3.length - 1].name}) yet; wait for them to look`), { code: 'wait_review' });
  if (src.author === 'agent' && src.status !== 'read') throw new Error(`They have not approved "${src.name}" yet (it is still a draft). 3D is made only from renderings they approved or images they gave`);
  return src;
}
export async function make3d(pid, { from_item_id, size_mm = 200, fit = 'longest', based_on = '' }) {
  const key = arkKey();
  const src = check3d(pid, { from_item_id, based_on });
  const file = asRef(refFiles(pid, [src.id])[0]);
  if (!file) throw new Error('This material is not an image, so no 3D can be made from it');
  RUN3D.add(pid);
  const r = nextRound(pid, based_on, 'model3d');
  saveProject(pid, { busy: 'model' });
  const t0 = Date.now();
  try {
    const H = { 'content-type': 'application/json', authorization: 'Bearer ' + key };
    const url = 'data:image/jpeg;base64,' + fs.readFileSync(file).toString('base64');
    const sub = await fetch(ARK + '/contents/generations/tasks', { method: 'POST', headers: H, body: JSON.stringify({ model: 'doubao-seed3d-2-0-260328', content: [{ type: 'text', text: '--subdivisionlevel medium --fileformat glb' }, { type: 'image_url', image_url: { url } }] }) });
    const j = await sub.json().catch(() => ({}));
    if (!sub.ok || !j.id) throw new Error('Submission failed: ' + (j.error?.code || sub.status) + ' ' + String(j.error?.message || '').slice(0, 120));
    ledger({ kind: 'm3d-submit', pid, id: j.id });
    let st = { status: 'running' };
    while (!['succeeded', 'failed', 'cancelled', 'expired'].includes(st.status)) {
      if (Date.now() - t0 > 30 * 60000) throw new Error('The 3D model was not ready after 30 minutes');
      await new Promise(res => setTimeout(res, 10000));
      st = await fetch(ARK + '/contents/generations/tasks/' + j.id, { headers: H }).then(x => x.json()).catch(() => st);
    }
    if (st.status !== 'succeeded') throw new Error('The 3D model was not generated: ' + st.status + ' ' + String(st.error?.message || '').slice(0, 120));
    const find = (o) => { if (typeof o === 'string') return /^https?:/.test(o) ? o : null; if (o && typeof o === 'object') for (const k in o) { const x = find(o[k]); if (x) return x; } return null; };
    let buf = null; for (let k = 0; k < 5 && !buf; k++) buf = await fetch(find(st.content)).then(x => x.arrayBuffer()).then(a => Buffer.from(a)).catch(() => null);
    if (!buf) throw new Error('The 3D download failed');
    const dir = path.join(DATA, 'files', pid, rid('m3d')); fs.mkdirSync(dir, { recursive: true });
    let glb = path.join(dir, 'model.glb');
    if (buf[0] === 0x50 && buf[1] === 0x4b) {
      fs.writeFileSync(path.join(dir, 'm.zip'), buf);
      await sh('unzip', ['-q', '-o', path.join(dir, 'm.zip'), '-d', path.join(dir, 'z')]);
      const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
      const g = walk(path.join(dir, 'z')).filter(f => f.endsWith('.glb')).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
      if (!g) throw new Error('The 3D package has no GLB');
      fs.renameSync(g, glb); fs.rmSync(path.join(dir, 'z'), { recursive: true, force: true }); fs.rmSync(path.join(dir, 'm.zip'));
    } else fs.writeFileSync(glb, buf);
    const stl = path.join(dir, `model-${size_mm}mm.stl`);
    let info = {}; try { info = glbToStl(glb, stl, { size_mm, fit }); } catch (e) { info = { error: e.message }; }
    // Lightweight preview for the page (about 60,000 faces, 1024 textures, a few MB); the original is kept for download and STL
    let preview = '';
    try { const pv = path.join(dir, 'preview.glb'); await sh(process.execPath, ['--no-warnings', path.join(ROOT, 'tools', 'mesh', 'preview.mjs'), glb, pv], 180000); if (fs.existsSync(pv)) preview = pv; } catch { /* if no preview can be made, use the original */ }
    const secs = Math.round((Date.now() - t0) / 1000);
    ledger({ kind: 'm3d', pid, ok: true, id: j.id, price: 2.4, secs });
    const it = addItem(pid, { kind: 'cad', author: 'agent', name: `3D model · draft ${r.round}`, path: glb, mime: 'model/gltf-binary', size: fs.statSync(glb).size, status: 'draft',
      reading: `3D model generated by your agent with Seed3D from "${src.name}" (an illustration, a modeling and sampling reference for the factory, not an engineering file ready for tooling).${info.size_mm ? ` Scaled to ${size_mm} mm on the ${fit === 'height' ? 'height' : 'longest side'}, the outline is about ${info.size_mm.join(' × ')} mm with ${info.triangles} triangles.` : ''}`,
      meta: { draft: true, group: r.group, round: r.round, parent: r.parent, from: src.id, poster: src.id, stl: info.size_mm ? stl : '', preview, bbox: info.size_mm || null, tris: info.triangles || 0, size_mm, fit, secs, price: 2.4 } });
    postDraft(pid, it, 'model3d');
    return it;
  } catch (e) { ledger({ kind: 'm3d', pid, ok: false, error: String(e.message).slice(0, 200) }); throw e; }
  finally { RUN3D.delete(pid); saveProject(pid, { busy: '' }); }
}

// 3. Spec sheet: the model writes the content (JSON), the platform lays out the PDF
const SPEC_SYS = `You have years of product development and sampling follow-up experience. From the owner's brief and the descriptions of their approved renderings / three views / 3D models, write a product spec sheet any factory understands at a glance (factories quote, model and sample from it).
Rules: write only what is in the brief and approved drafts, or what category common sense implies (mark inferences with "suggested" in note); never invent what you do not know, put it in open_questions. Dimensions in mm. Write everything in English.
Also list gaps item by item: what is still missing to make this product and who fills it. who can only be ai (the model can make it directly, e.g. renderings, three views, 3D blanks, colorways, packaging renderings, copy), ai+human (the model drafts, a person confirms, e.g. part split, DFM pre-check, color numbers), human (must be a person or service provider, e.g. final structure / tooling and parting, physical samples, painted samples, testing and certification, inspection), source (has to be found: factory, material, parts, test lab), owner (only the owner decides, e.g. quantity, budget, launch date).
Output JSON only: {"title","version":"v1","summary","dimensions":[{"part","value","tolerance","note"}],"materials":[{"part","material","finish","note"}],"colors":[{"part","color","pantone","finish"}],"parts":[{"name","qty","material","process","note"}],"process":[""],"fragile":[""],"packaging":[{"item","spec"}],"marking":[""],"qc":[{"check","method","standard"}],"gaps":[{"what","who","note"}],"open_questions":[""]}`;

const escH = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function specHtml(spec, pj, imgs, m3d) {
  const tbl = (head, rows, keys) => rows?.length ? `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${keys.map(k => `<td>${escH(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="na">—</p>';
  const list = (xs) => xs?.length ? `<ul>${xs.map(x => `<li>${escH(x)}</li>`).join('')}</ul>` : '<p class="na">—</p>';
  const WHO = { ai: 'AI makes it', 'ai+human': 'AI draft + person confirms', human: 'Person / service provider', source: 'To be sourced', owner: 'Owner decides' };
  const img = (f) => `data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 14mm 14mm 16mm; }
  body { font: 10.5pt/1.55 'Helvetica Neue', Arial, sans-serif; color: #0a0a0a; }
  .hd { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #0a0a0a; padding-bottom: 6px; margin-bottom: 10px; }
  .hd b { font-size: 18pt; } .hd span { font: 9pt/1.4 Menlo, monospace; color: #666; text-align: right; }
  h2 { font-size: 11.5pt; margin: 16px 0 6px; padding-top: 6px; border-top: 1px solid #ddd; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; } th, td { border: 1px solid #ccc; padding: 4px 6px; text-align: left; vertical-align: top; } th { background: #f2f2f0; font-weight: 600; }
  .imgs { display: grid; grid-template-columns: repeat(${Math.min(imgs.length, 2) || 1}, 1fr); gap: 8px; } .imgs figure { margin: 0; border: 1px solid #ddd; } .imgs img { width: 100%; display: block; } .imgs figcaption { font-size: 8.5pt; color: #666; padding: 3px 6px; }
  .sum { background: #f6f6f3; padding: 8px 10px; } .na { color: #999; } .note { font-size: 8.5pt; color: #777; margin-top: 18px; }
  .who { font-size: 8.5pt; padding: 1px 5px; border: 1px solid #999; border-radius: 2px; white-space: nowrap; }
  </style></head><body>
  <div class="hd"><b>${escH(spec.title || pj.title)}</b><span>Product spec sheet · ${escH(spec.version || 'v1')}<br>${new Date().toISOString().slice(0, 10)} · Equator</span></div>
  <p class="sum">${escH(spec.summary)}</p>
  ${imgs.length ? `<h2>Appearance</h2><div class="imgs">${imgs.map(x => `<figure><img src="${img(x.file)}"><figcaption>${escH(x.name)}</figcaption></figure>`).join('')}</div>` : ''}
  ${m3d ? `<p>3D model: ${escH(m3d.name)} (GLB + STL, outline about ${escH((m3d.meta.bbox || []).join(' × '))} mm, sent to the factory with this spec sheet).</p>` : ''}
  <h2>Dimensions (mm)</h2>${tbl(['Part', 'Dimension', 'Tolerance', 'Note'], spec.dimensions, ['part', 'value', 'tolerance', 'note'])}
  <h2>Materials & finish</h2>${tbl(['Part', 'Material', 'Finish', 'Note'], spec.materials, ['part', 'material', 'finish', 'note'])}
  <h2>Colors</h2>${tbl(['Part', 'Color', 'Color number (ref.)', 'Effect'], spec.colors, ['part', 'color', 'pantone', 'finish'])}
  <h2>Parts</h2>${tbl(['Part', 'Qty', 'Material', 'Process', 'Note'], spec.parts, ['name', 'qty', 'material', 'process', 'note'])}
  <h2>Process</h2>${list(spec.process)}
  <h2>Fragile points and structural risks</h2>${list(spec.fragile)}
  <h2>Packaging</h2>${tbl(['Item', 'Requirement'], spec.packaging, ['item', 'spec'])}
  <h2>Marking & compliance</h2>${list(spec.marking)}
  <h2>Acceptance (QC)</h2>${tbl(['Check', 'Method', 'Standard'], spec.qc, ['check', 'method', 'standard'])}
  <h2>What is missing · who fills it</h2>${spec.gaps?.length ? `<table><thead><tr><th>Missing</th><th>Who</th><th>Note</th></tr></thead><tbody>${spec.gaps.map(g => `<tr><td>${escH(g.what)}</td><td><span class="who">${escH(WHO[g.who] || g.who)}</span></td><td>${escH(g.note)}</td></tr>`).join('')}</tbody></table>` : '<p class="na">—</p>'}
  <h2>Open questions</h2>${list(spec.open_questions)}
  <p class="note">Appearance images and 3D models are AI-generated illustrations of form and proportion; the dimensions in this sheet govern, and before tooling the factory's model and samples govern.</p>
  </body></html>`;
}

export async function makeSpec(pid, { focus = '', based_on = '' }) {
  if (RUN_SPEC.has(pid)) throw Object.assign(new Error('A spec sheet is already being written'), { code: 'busy_spec' });
  RUN_SPEC.add(pid);
  try { return await makeSpecRun(pid, { focus, based_on }); } finally { RUN_SPEC.delete(pid); }
}
async function makeSpecRun(pid, { focus = '', based_on = '' }) {
  const pj = project(pid);
  const its = itemsOf(pid);
  const ok = its.filter(i => i.status === 'read' && i.author !== 'party');
  // The appearance page shows only design drafts they settled (rendering, three views, colorways, packaging, flat sketch); only without them, the images the brief's "style / shape" points to (seen: competitor screenshots and review screenshots ended up in a spec sheet)
  const designs = ok.filter(i => i.author === 'agent' && i.kind === 'generated' && i.meta?.style !== 'barcode');
  const pointed = new Set([...(pj.fields.style?.v?.items || []), ...(pj.fields.shape?.v?.items || []), ...(pj.fields.drawing?.v?.items || [])]);
  const pick = designs.length ? designs : ok.filter(i => i.kind === 'image' && (pointed.size ? pointed.has(i.id) : true));
  const imgs = pick.slice(-4).map(i => ({ file: asRef(refFiles(pid, [i.id])[0]), name: i.name })).filter(x => x.file);
  const m3d = ok.filter(i => i.kind === 'cad' && i.author === 'agent').slice(-1)[0] || null;
  const r = nextRound(pid, based_on);
  const prev = r.prev ? (() => { try { return JSON.parse(fs.readFileSync(r.prev.meta.json, 'utf8')); } catch { return null; } })() : null;
  saveProject(pid, { busy: 'spec' });
  try {
    const fields = Object.values(pj.fields).filter(f => !f.private && f.value).map(f => `${f.label}: ${f.value}`).join('\n');
    const mats = ok.map(i => `[${i.name}] ${String(i.reading || i.text || '').slice(0, 700)}`).join('\n');
    const m = await complete({ who: 'spec', model: 'brain', json: true, maxTokens: 9000, temperature: 0.2, timeout: 240000,
      messages: [{ role: 'system', content: SPEC_SYS }, { role: 'user', content: `Project: ${pj.title}\nSummary: ${pj.summary}\nBrief:\n${fields}\n\nApproved materials and drafts:\n${mats}${m3d ? `\n\n3D model outline about ${(m3d.meta.bbox || []).join(' × ')} mm` : ''}${focus ? `\n\nFocus this time / the owner's request: ${focus}` : ''}${prev ? `\n\nPrevious version (revise per the owner's notes; keep what was not mentioned): ${JSON.stringify(prev).slice(0, 6000)}` : ''}` }] });
    const raw = String(m.content || ''); let spec;
    try { spec = JSON.parse(raw); } catch { spec = JSON.parse((raw.match(/\{[\s\S]*\}/) || ['{}'])[0]); }
    spec.version = 'v' + r.round;
    const dir = path.resolve(DATA, 'files', pid, rid('spec')); fs.mkdirSync(dir, { recursive: true });   // Absolute path: Chrome printing needs an absolute file:// URL
    const html = path.join(dir, 'spec.html'), pdf = path.join(dir, `spec-sheet-v${r.round}.pdf`), json = path.join(dir, 'spec.json');
    fs.writeFileSync(json, JSON.stringify(spec, null, 2)); fs.writeFileSync(html, specHtml(spec, pj, imgs, m3d));
    await printPdf(html, pdf, { budget: 4000, timeout: 120000 });   // Chrome on the Mac, chromium on the server (sys.js)
    const pv = await pdfPreviews(pdf, dir, 4);
    const gaps = (spec.gaps || []).map(g => `${g.what} (${g.who})`).join('; ');
    const it = addItem(pid, { kind: 'pdf', author: 'agent', name: `Spec sheet · v${r.round}`, path: pdf, mime: 'application/pdf', size: fs.statSync(pdf).size, status: 'draft',
      reading: `Product spec sheet v${r.round} written by your agent: ${spec.summary || ''}\nDimensions: ${(spec.dimensions || []).map(d => `${d.part} ${d.value}`).join('; ')}\nMaterials: ${(spec.materials || []).map(d => `${d.part} ${d.material}`).join('; ')}\nMissing and who fills it: ${gaps}\nOpen questions: ${(spec.open_questions || []).join('; ')}`,
      meta: { draft: true, group: r.group, round: r.round, parent: r.parent, pages: pv.pages || 0, previews: pv.images || [], json } });
    ledger({ kind: 'spec', pid, ok: true });
    postDraft(pid, it, 'spec');
    return it;
  } finally { saveProject(pid, { busy: '' }); }
}

// The owner reviews a draft: use this / change it / no
export function review(pid, id, action, note = '') {
  const it = item(id);
  if (!it || it.project_id !== pid || it.author !== 'agent') throw new Fail('no_draft', 'No such draft', 404);
  if (it.status !== 'draft') throw new Fail('done', 'This draft has already been handled');
  const meta = { ...it.meta, review: action, note: String(note || '').slice(0, 600), reviewed_at: now() };
  const status = action === 'accept' ? 'read' : action === 'reject' ? 'rejected' : 'draft';
  run('UPDATE items SET status=?, meta=? WHERE id=?', status, JSON.stringify(meta), id);
  // Once they look at this draft, earlier drafts of the same thing they never responded to count as replaced by it (the stele order: a duplicate "3D draft 1" kept hanging and blocked every later 3D)
  const kindOf_ = (i) => i.kind === 'cad' ? 'model3d' : i.meta?.style || '';
  for (const o of itemsOf(pid)) if (o.id !== id && o.author === 'agent' && o.status === 'draft' && !o.meta?.review && kindOf_(o) === kindOf_(it) && o.created_at < it.created_at) run(`UPDATE items SET status='replaced' WHERE id=?`, o.id);
  bump(pid);
  return item(id);
}

// 4. Barcode image (EAN-13 / UPC-A): a print-ready SVG from the barcode number they confirmed (their GS1 range), shown as a draft. The number cannot be made up
const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const EAN_P = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
export function eanSvg(code) {
  const c = code.length === 12 ? '0' + code : code;   // UPC-A = EAN-13 with a leading 0
  const d = c.split('').map(Number), par = EAN_P[d[0]];
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (par[i - 1] === 'L' ? EAN_L : EAN_G)[d[i]];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += EAN_R[d[i]];
  bits += '101';
  const m = 3, q = 11 * m, h = 78 * m, W = bits.length * m + q * 2, guard = (i) => i < 3 || (i >= 45 && i < 50) || i >= 92;
  const bars = [...bits].map((b, i) => b === '1' ? `<rect x="${q + i * m}" y="${10}" width="${m}" height="${guard(i) ? h + 5 * m : h}"/>` : '').join('');
  const txt = (x, s) => `<text x="${x}" y="${10 + h + 14 * m / 1.3}" font-family="OCR-B, Menlo, monospace" font-size="${11 * m}" text-anchor="middle">${s}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h + 20 * m + 10}" viewBox="0 0 ${W} ${h + 20 * m + 10}"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${bars}</g>`
    + txt(q - 5 * m, c[0]) + txt(q + (3 + 21) * m, c.slice(1, 7)) + txt(q + (50 + 21) * m, c.slice(7)) + '</svg>';
}
export function makeBarcode(pid) {
  const pj = project(pid), f = pj.fields.barcode;
  if (!f?.value || !(f.confirmed || f.locked)) throw new Error('The barcode number must be confirmed by them first (their GS1 range; it cannot be made up)');
  const svg = eanSvg(f.value);
  const sf = saveFile(pid, `barcode-${f.value}.svg`, Buffer.from(svg, 'utf8'));
  const r = nextRound(pid, '');
  const it = addItem(pid, { kind: 'generated', author: 'agent', name: `Barcode ${f.value.length === 12 ? 'UPC-A' : 'EAN-13'} · ${f.value}`, path: sf.path, mime: 'image/svg+xml', size: sf.size, status: 'draft',
    reading: `Print-ready barcode for the number they confirmed, ${f.value} (vector SVG, about 37 × 26 mm at 100%, for the packaging and header card).`, meta: { draft: true, group: r.group, round: 1, style: 'barcode' } });
  say(pid, 'agent', `Barcode artwork is ready (${f.value}) — vector, print-ready. Tap “Use this” to add it to your files.`, { drafts: [it.id], kind: 'barcode' });
  return it;
}
