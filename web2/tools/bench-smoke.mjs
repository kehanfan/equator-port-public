// Workbench smoke test (in-process, no model calls): empty project -> table seeded from the brief when there is no spec sheet -> spec sheet split into a parts table
//   -> edit / clear cells / add a part -> "picture is out of date" counts only cells the buyer filled
//   -> newer spec sheet re-seeds (the buyer's edits and added parts stay) -> drawing pack v1 -> "Use this one" -> edit and issue v2 (what changed)
//   -> approving v2 replaces v1 -> unseen drafts are replaced -> agent digests (factories only see the approved version) -> factory questions hang on cells
//   node --no-warnings web2/tools/bench-smoke.mjs          the PDF steps need Chrome on this machine; without it they are skipped and reported
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'eqa-bench-'));
process.env.AGENT_DATA = TMP; process.env.AGENT_NO_LLM = '1'; process.env.AGENT_NO_FX = '1';
let step = 0, failed = 0, skipped = 0;
const ok = (c, what, extra = '') => { step++; if (c) console.log(`✓ ${step}. ${what}`); else { failed++; console.log(`✗ ${step}. ${what} ${extra}`); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const { run, now } = await import('../../server/db.js');
const store = await import('../../server/store.js');
const { BENCH_ROUTES, CELLS, benchDigest, benchAsk } = await import('../../server/bench.js');
const { review } = await import('../../server/studio.js');
const R = BENCH_ROUTES(async (req) => req.body);
const call = async (m, p, { uid = 'u_a', body } = {}) => {
  const r = R.find(([mm, re]) => mm === m && re.test(p)); const params = p.match(r[1]).slice(1);
  try { return await r[2]({ body }, new URL('http://x' + p), { id: uid }, params); } catch (e) { return { err: e.code || e.message, msg: e.message }; }
};
for (const [id, name] of [['u_a', 'Owner A'], ['u_b', 'Owner B']]) run('INSERT INTO users(id,name,created_at) VALUES(?,?,?)', id, name, now());

const spec1 = { parts: [{ name: 'Complete unit', qty: 1, material: 'Aluminium + ABS', process: 'Assembly' }, { name: 'Aluminium front panel', qty: 1, material: 'Aluminium alloy', process: 'CNC' }, { name: 'ABS back housing', qty: 1, material: 'ABS', process: 'Injection moulding' }, { name: 'Round record button', qty: 1, material: 'TBD', process: 'Assembly' }],
  materials: [{ part: 'Front panel', material: '6063 aluminium alloy', finish: 'Anodized', note: 'The boss wants it matte' }],
  colors: [{ part: 'Front aluminium panel', color: 'Space grey', pantone: 'to be confirmed', finish: 'Matte' }, { part: 'Back housing', color: 'Black', pantone: '', finish: 'Matte' }],
  dimensions: [{ part: 'Overall outline', value: '85 × 54 × 4 mm', tolerance: '±0.3', note: '' }, { part: 'Round record button', value: 'to be defined by the structure drawing', tolerance: '', note: 'Diameter and travel to be set' }],
  packaging: [{ item: 'Retail box', spec: 'Paper' }], marking: ['Logo screen-printed on the back'], fragile: ['Button feel'], qc: [{ check: 'Appearance', method: 'Visual', standard: 'No scratches' }] };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

try {
  const pj = store.newProject('u_a');
  const F = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { key: k, ...v }]));
  const B = `/api/projects/${pj.id}/bench`;
  // 1 empty project
  let r = await call('GET', B);
  ok(r.exists === false && r.parts.length === 0 && r.views.length === 0 && r.v === 0, 'Empty project: opens, parts table is empty', JSON.stringify(r).slice(0, 200));
  ok((await call('POST', B + '/pack')).err === 'empty', 'No drawing pack from an empty table');
  ok((await call('GET', B, { uid: 'u_b' })).err === 'no_project', 'Someone else\'s project does not open');
  ok((await call('POST', B + '/reseed')).err === 'no_spec', 'No re-seed without a spec sheet');

  // 1b no spec sheet: seed from the brief
  const brief = { product: { label: 'Product', value: 'Magnetic recorder card', state: 'known' }, material: { label: 'Material', value: 'Aluminium, ABS', state: 'infer', why: { logic: 'Thin cards usually use an aluminium top cover' } },
    color: { label: 'Colour', value: 'Space grey', state: 'known', confirmed: true }, size: { label: 'Size', value: '85 × 54 × 4 mm', state: 'handoff', by: 'measured size before quoting' },
    target_price: { label: 'Target price / budget', value: 'Unit price under $12.5', state: 'known', private: true }, qc: { label: 'Inspection standard', value: 'AQL 2.5', state: 'known' } };
  store.saveProject(pj.id, { title: 'Test recorder card', fields: F(brief), lines: [{ id: 'l1', title: 'Magnetic recorder card', qty: 1000, unit: 'pcs', kind: 'goods' }, { id: 'l2', title: 'Magnetic charging cable', qty: 1000, unit: 'pcs', kind: 'goods', why: 'One per unit' }, { id: 'l3', title: 'US customs clearance', kind: 'service' }] });
  r = await call('GET', B);
  ok(r.exists && r.seeded_from === 'brief' && r.parts.map(p => p.name).join() === 'Magnetic recorder card,Magnetic charging cable' && r.parts.every(p => p.qty === 1), 'No spec sheet: seeded from the brief (whole product + other goods; services skipped, order quantity is not a part quantity)', JSON.stringify(r.parts.map(p => [p.name, p.qty])));
  let w = r.parts[0].cells;
  ok(w.material.v === 'Aluminium, ABS' && w.material.ai === true && /Thin cards/.test(w.material.why) && w.finish.v === 'Space grey' && w.finish.ai === false && w.finish.by === 'owner', 'Only confirmed brief fields count as the buyer\'s; AI guesses are pre-fills with their reason', JSON.stringify(w.material) + JSON.stringify(w.finish));
  ok(w.dims.mode === 'factory' && /to the factory/.test(w.dims.why) && /85/.test(w.dims.why), 'Fields left to the other side stay empty for the factory, with the reference value in the note', JSON.stringify(w.dims));
  ok(!JSON.stringify(r).includes('12.5') && r.whole.qc?.[0]?.method === 'AQL 2.5', 'Private fields (budget) never reach the workbench; the inspection standard does');
  store.saveProject(pj.id, { fields: F({ ...brief, color: { label: 'Colour', value: 'Silver', state: 'known', confirmed: true } }) });
  r = await call('GET', B);
  ok(r.parts[0].cells.finish.v === 'Silver', 'Untouched table follows brief changes');
  // 1c another project: the buyer edited the seeded table -> brief changes no longer replace it; a spec sheet only offers a re-seed, and filled cells stay
  const pj2 = store.newProject('u_a'); store.saveProject(pj2.id, { title: 'Tumbler', fields: F({ product: { label: 'Product', value: 'Stainless steel tumbler', state: 'known' } }), lines: [{ id: 'l1', title: 'Stainless steel tumbler', qty: 500, kind: 'goods' }, { id: 'l2', title: 'Silicone sleeve', kind: 'goods' }] });
  const B2 = `/api/projects/${pj2.id}/bench`;
  let q = await call('GET', B2); const ps2 = structuredClone(q.parts);
  ps2[0].cells.material = { v: '304 stainless inner wall', mode: 'set' }; ps2[1].cells.finish = { v: 'Matte black', mode: 'set' };
  await call('POST', B2 + '/save', { body: { parts: ps2 } });
  store.saveProject(pj2.id, { fields: F({ product: { label: 'Product', value: 'Titanium tumbler', state: 'known' } }) });
  q = await call('GET', B2);
  ok(q.parts[0].name === 'Stainless steel tumbler' && q.parts[0].cells.material.by === 'owner', 'Once the buyer edits the table, brief changes no longer replace it');
  const dir2 = path.join(TMP, 'f2'); fs.mkdirSync(dir2, { recursive: true }); fs.writeFileSync(path.join(dir2, 's.json'), JSON.stringify({ parts: [{ name: 'Stainless tumbler body', qty: 1, material: '316 stainless', process: 'Deep drawing' }, { name: 'Lid', qty: 1, material: 'PP', process: 'Injection moulding' }] })); fs.writeFileSync(path.join(dir2, 's.pdf'), '%PDF-1.4');
  store.addItem(pj2.id, { kind: 'pdf', author: 'agent', name: 'Spec sheet · v1', path: path.join(dir2, 's.pdf'), mime: 'application/pdf', status: 'read', meta: { json: path.join(dir2, 's.json') } });
  q = await call('GET', B2);
  ok(q.spec?.newer === true && q.seeded_from === 'brief' && q.parts.length === 2, 'Spec sheet ready: an edited table is not replaced automatically; a re-seed is offered');
  q = await call('POST', B2 + '/reseed');
  const Q = (n) => q.parts.find(p => p.name === n);
  ok(Q('Stainless tumbler body')?.cells.material.v === '304 stainless inner wall' && Q('Lid')?.cells.material.v === 'PP' && Q('Silicone sleeve')?.cells.finish.v === 'Matte black' && q.spec.newer === false, 'Re-seed: the buyer\'s material stays, new spec parts arrive, and a part the buyer filled (the sleeve) stays even though the spec lacks it', JSON.stringify(q.parts.map(p => [p.name, p.cells.material.v, p.cells.finish.v])));

  // 2 spec sheet split into a parts table
  const dir = path.join(TMP, 'f'); fs.mkdirSync(dir, { recursive: true });
  const j1 = path.join(dir, 'spec1.json'), pdf1 = path.join(dir, 'spec1.pdf'), img = path.join(dir, 'render.png');
  fs.writeFileSync(j1, JSON.stringify(spec1)); fs.writeFileSync(pdf1, '%PDF-1.4'); fs.writeFileSync(img, png);
  const im = store.addItem(pj.id, { kind: 'generated', author: 'agent', name: 'Render · draft 1', path: img, mime: 'image/png', status: 'read', meta: { style: 'render' } });
  const s1 = store.addItem(pj.id, { kind: 'pdf', author: 'agent', name: 'Spec sheet · v1', path: pdf1, mime: 'application/pdf', status: 'read', meta: { json: j1 } });
  r = await call('GET', B);
  const P = (name) => r.parts.find(p => p.name === name);
  ok(r.exists && r.parts.length === 4 && r.seeded_from === s1.id && r.views.length === 1 && r.spec.newer === false, 'Spec sheet arrives: the untouched seeded table becomes the 4 spec parts; different names for one part merge', JSON.stringify(r.parts.map(p => p.name)));
  ok(P('Aluminium front panel').cells.material.v === '6063 aluminium alloy' && P('Aluminium front panel').cells.material.ai === true && /Space grey/.test(P('Aluminium front panel').cells.finish.v) && !/to be confirmed/.test(P('Aluminium front panel').cells.finish.v), 'AI pre-fills are marked; a colour code still "to be confirmed" is not written into the cell', JSON.stringify(P('Aluminium front panel').cells));
  ok(P('Round record button').cells.material.mode === 'factory' && P('Round record button').cells.dims.mode === 'factory' && /Diameter/.test(P('Round record button').cells.dims.why), 'Spec placeholders ("TBD", "to be defined") stay empty for the factory, with the sentence kept');
  ok(!/boss/i.test(JSON.stringify(r.parts)) && /buyer/.test(P('Aluminium front panel').cells.material.why), 'Internal words (boss) never reach the workbench', P('Aluminium front panel').cells.material.why);
  ok(P('Complete unit').cells.dims.v === '85 × 54 × 4 mm' && P('Complete unit').cells.dims.tol === '±0.3', 'Overall size and tolerance land on the complete unit');
  ok(r.levels.count.ai > 0 && r.levels.count.set === 0 && r.levels.count.ai + r.levels.count.factory === 4 * CELLS.length, 'Counts: 0 set by you; pre-filled plus empty is everything');

  // 3 edit / clear / add a part / pin on the picture
  await sleep(5);
  const parts = structuredClone(r.parts);
  const face = parts.find(p => p.name === 'Aluminium front panel'), back = parts.find(p => p.name === 'ABS back housing');
  face.cells.finish = { v: 'Matte space grey, Pantone 432 C', mode: 'set', ai: false }; face.pin = { view: im.id, x: 0.42, y: 1.7 };
  back.cells.material = { v: '', mode: 'factory', ai: false };
  parts.push({ id: 'pnew01', name: 'Lanyard', qty: 2, cells: { material: { v: 'Nylon', mode: 'set' } }, pin: { view: 'it_nope', x: 0.5, y: 0.5 } });
  r = await call('POST', B + '/save', { body: { parts } });
  const f2 = P('Aluminium front panel'), b2 = P('ABS back housing'), rope = P('Lanyard');
  ok(f2.cells.finish.by === 'owner' && f2.cells.finish.ai === false && f2.cells.material.by === 'agent' && f2.cells.material.ai === true, 'An edited cell becomes yours; untouched ones stay AI pre-fills');
  ok(f2.pin?.view === im.id && f2.pin.y === 1 && rope.pin === null, 'Pins land on the picture (clamped to 0-1); a pin on a missing picture is dropped');
  ok(b2.cells.material.mode === 'factory' && b2.cells.material.v === '' && b2.cells.material.by === 'owner', 'Clearing a cell = leaving it to the factory');
  ok(rope.own === true && rope.qty === 2 && rope.cells.material.by === 'owner' && rope.cells.dims.by === '' && rope.cells.dims.t === 0, 'A part you added is marked; its empty cells do not count as edited');
  const v = r.views[0];
  ok(v.stale === 2 && v.stale_what.every(w => w.name && w.k) && !v.stale_what.some(w => w.name === 'ABS back housing'), 'Picture out of date: counts only cells you filled (not cleared ones, not empty cells of new parts)', JSON.stringify(v));
  ok(r.levels.count.set === 2, 'Counts: 2 set by you', JSON.stringify(r.levels.count));

  // 4 newer spec sheet -> re-seed
  await sleep(5);
  const spec2 = structuredClone(spec1); spec2.parts[2].material = 'PC + ABS'; spec2.parts.push({ name: 'Charging contacts', qty: 1, material: 'Gold-plated copper', process: '' }); spec2.materials[0].material = '6061 aluminium alloy';
  spec2.colors[0].color = 'Silver';
  const j2 = path.join(dir, 'spec2.json'); fs.writeFileSync(j2, JSON.stringify(spec2));
  const s2 = store.addItem(pj.id, { kind: 'pdf', author: 'agent', name: 'Spec sheet · v2', path: pdf1, mime: 'application/pdf', status: 'read', meta: { json: j2 } });
  r = await call('GET', B);
  ok(r.spec.newer === true && r.spec.id === s2.id && r.parts.length === 5, 'Newer spec sheet: a re-seed is offered; the table stays until you choose it');
  r = await call('POST', B + '/reseed');
  ok(r.seeded_from === s2.id && r.spec.newer === false && !!P('Charging contacts'), 'Re-seed from the new sheet: new parts arrive');
  ok(P('Aluminium front panel').cells.finish.v === 'Matte space grey, Pantone 432 C' && P('Aluminium front panel').cells.material.v === '6061 aluminium alloy' && P('Aluminium front panel').pin?.view === im.id, 'Your edited cells stay, the rest follow the new sheet, pins stay', JSON.stringify(P('Aluminium front panel').cells.finish));
  ok(P('ABS back housing').cells.material.mode === 'factory', 'A cell you cleared stays empty (the new sheet does not refill it)', JSON.stringify(P('ABS back housing').cells.material));
  ok(P('Lanyard')?.cells.material.v === 'Nylon' && r.parts.length === 6, 'A part you added stays even if the new sheet lacks it', JSON.stringify(r.parts.map(p => p.name)));

  // 5 drawing pack
  const before = store.chatOf(pj.id).length;
  r = await call('POST', B + '/pack');
  if (r.err === 'no_pdf') { skipped = 1; console.log(`… this machine cannot make PDFs (${r.msg}); drawing pack steps skipped`); }
  else {
    const it1 = store.item(r.item);
    ok(r.v === 1 && it1?.status === 'draft' && it1.meta.style === 'pack' && it1.meta.bench_v === 1 && fs.statSync(it1.path).size > 5000, 'Drawing pack v1: one PDF, as a draft (not sent to anyone yet)', JSON.stringify(r).slice(0, 200));
    ok(/Factory to fill/.test(it1.reading) && /Lanyard ×2/.test(it1.reading) && fs.readFileSync(path.join(path.dirname(it1.path), 'pack.html'), 'utf8').includes('Open cells: what is known so far'), 'In the pack, empty cells print "Factory to fill"; spec notes are not presented as the buyer\'s words');
    const chat = store.chatOf(pj.id);
    ok(chat.length === before + 1 && chat.at(-1).meta?.drafts?.[0] === r.item && r.history.length === 1 && r.changes.length === 0, 'One chat message with the draft; v1 has no change list');
    ok(r.spec?.id === s2.id, 'The pack is never mistaken for a spec sheet');
    review(pj.id, r.item, 'accept');
    ok(store.item(r.item).status === 'read', '"Use this one": this version joins the materials');
    // change one cell, drop a part, issue v2
    const ps = structuredClone((await call('GET', B)).parts).filter(p => p.name !== 'Charging contacts');
    ps.find(p => p.name === 'Lanyard').qty = 1; ps.find(p => p.name === 'Complete unit').cells.join = { v: 'Four corner snaps', mode: 'set' };
    await call('POST', B + '/save', { body: { parts: ps } });
    const r2 = await call('POST', B + '/pack');
    const ops = r2.changes.map(c => c.op + ':' + c.name + (c.k ? ':' + c.k : '')).sort().join(' ');
    ok(r2.v === 2 && ops === 'cell:Complete unit:join del:Charging contacts qty:Lanyard', 'v2 lists exactly what changed (a cell, a quantity, a removed part)', ops);
    ok(store.item(r.item).status === 'read' && store.item(r2.item).status === 'draft', 'Until v2 is approved, v1 stays the live version');
    review(pj.id, r2.item, 'accept'); await call('GET', B);
    ok(store.item(r.item).status === 'replaced' && store.item(r2.item).status === 'read', 'Approving v2 replaces v1 (inquiries never carry two versions)');
    // agent outlets
    const fd = benchDigest(pj.id, 'factory');
    ok(fd?.v === 2 && fd.parts.length === ps.length && /Factory to fill/.test(fd.text) && /Four corner snaps/.test(fd.text) && !/Charging contacts/.test(fd.text) && /based on v2/.test(fd.text), 'Factory digest: only the approved version (v2)', (fd?.text || '').slice(0, 200));
    const ps3 = structuredClone((await call('GET', B)).parts); ps3.find(p => p.name === 'Complete unit').cells.finish = { v: 'Sandblasted', mode: 'set' };
    await call('POST', B + '/save', { body: { parts: ps3 } });
    const bd = benchDigest(pj.id, 'buyer');
    ok(bd.dirty === true && bd.approved?.v === 2 && /edited the table after approving/.test(bd.text) && bd.mine.includes('Complete unit · Colour & finish') && /Sandblasted/.test(bd.text) && !/Sandblasted/.test(benchDigest(pj.id, 'factory').text), 'Edits after approval: the buyer digest says so; the factory still sees approved v2', bd.text.slice(0, 200));
    const ask = benchAsk(pj.id, { part: 'Back housing', cell: 'Material', text: 'ABS or PC+ABS for the back?', party: 'Factory X' });
    r = await call('GET', B);
    ok(ask?.cell === 'material' && P('ABS back housing').asks?.length === 1 && benchDigest(pj.id, 'buyer').asks.length === 1 && benchAsk(pj.id, { part: 'Nonexistent thing xyz', text: '?' }) === null, 'A factory question hangs on that part\'s cell; unknown parts are not guessed');
    await sleep(5);
    const ps4 = structuredClone(r.parts).map(({ asks, ...x }) => x); ps4.find(p => p.name === 'ABS back housing').cells.material = { v: 'PC+ABS', mode: 'set' };
    r = await call('POST', B + '/save', { body: { parts: ps4 } });
    ok(P('ABS back housing').asks?.length === 1 && benchDigest(pj.id, 'buyer').asks.length === 0, 'Saving keeps the questions; filling the cell answers it');
    const r3 = await call('POST', B + '/pack'), r4 = await call('POST', B + '/pack');
    ok(r3.v === 3 && r4.v === 4 && store.item(r3.item).status === 'replaced' && store.item(r4.item).status === 'draft' && store.item(r2.item).status === 'read', 'Unseen drafts are replaced by newer ones; the approved version stays');
    ok(r4.changes.length === 0 && r4.history.length === 4, 'Issuing again with no edits says "unchanged" and still bumps the version');
  }
} catch (e) { failed++; console.log('✗ the test itself failed:', e.stack || e); }

try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { }
console.log(failed ? `\n${failed} failed (of ${step})` : `\nAll ${step} passed${skipped ? ' (PDF steps skipped)' : ''}`);
process.exit(failed ? 1 : 0);
