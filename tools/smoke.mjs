#!/usr/bin/env node
// Equator Port smoke test: no model calls, no image generation (AGENT_NO_LLM=1), its own data folder, port 4359.
// It tests the platform's rules (none of these are left to the model): an account without logging in, projects visible only to their owner, materials stored as-is and read, items the owner changed are locked,
// answering one question takes only that one, the budget is never sent to the other side, quotes cannot go below the floor price, decision card amounts come from the other side's quote, only the owner decides, the first payment is verified in one tap,
// booking goes into escrow, release, cancel and refund, one open card per matter, no release card without deliverables, CNY tax-included quotes.
//   node --no-warnings tools/smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'eq-agent-smoke-'));
const PORT = 4359, BASE = `http://127.0.0.1:${PORT}`;
process.env.AGENT_DATA = DATA; process.env.AGENT_NO_LLM = '1';
// Fixed exchange rate (not fetched online): 1 USD = 7 CNY
fs.writeFileSync(path.join(DATA, 'fx.json'), JSON.stringify({ at: Date.now(), date: '2026-12-01', rates: { CNY: 7, KZT: 450 } })); process.env.AGENT_NO_FX = '1';
const env = { ...process.env, PORT: String(PORT), AGENT_TICK_MS: '600000' };
const srv = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server', 'main.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 80; i++) { try { await fetch(BASE + '/'); break; } catch { await sleep(200); } }

function client() {
  const jar = {};
  const call = async (method, p, body, headers = {}) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers };
    let payload;
    if (Buffer.isBuffer(body)) { payload = body; h['content-type'] = 'application/octet-stream'; }
    else if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = 'application/json'; }
    const r = await fetch(BASE + p, { method, headers: h, body: payload });
    for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const [k, v] = kv.split('='); jar[k] = v; }
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { status: r.status, body: j };
  };
  return { get: (p) => call('GET', p), post: (p, b = {}, h) => call('POST', p, b, h), jar };
}
let n = 0, failed = 0;
async function step(name, fn) { n++; try { await fn(); console.log(`  ✓ ${String(n).padStart(2)} ${name}`); } catch (e) { failed++; console.log(`  ✗ ${String(n).padStart(2)} ${name}\n       ${e.message}`); } }
const ok = (c, m) => { if (!c) throw new Error(m); };
async function until(fn, ms = 10000, what = '') { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(200); } throw new Error('Timed out waiting for: ' + what); }

// Platform internals (same data folder)
const { one, run, now } = await import(path.join(ROOT, 'server', 'db.js'));
const { project, saveProject, post, party } = await import(path.join(ROOT, 'server', 'store.js'));
const M = await import(path.join(ROOT, 'server', 'money.js'));
const { checkFloor } = await import(path.join(ROOT, 'server', 'brains', 'party.js'));
const { leakCheck, mergeFields } = await import(path.join(ROOT, 'server', 'brains', 'buyer.js'));

const A = client(), B = client();
let pid, userA, thSample, thGoods, thSvc;
console.log(`Equator Port smoke test (${BASE}, data ${DATA})`);

await step('The page opens; without logging in, the first request already has an account', async () => {
  ok((await A.get('/')).status === 200, 'The page does not open');
  const me = await A.get('/api/me');
  ok(me.status === 200 && me.body.user?.id && A.jar.eqa, JSON.stringify(me.body).slice(0, 200));
  userA = me.body.user.id;
});
await step('The network has factories and service providers; they can be found by category, service and city', async () => {
  const net = (await A.get('/api/network')).body;
  ok(net.filter(x => x.kind === 'factory').length >= 20 && net.filter(x => x.kind === 'service').length >= 10, 'Wrong number of suppliers in the network');
  const { search } = await import(path.join(ROOT, 'server', 'network.js'));
  ok(search({ kind: 'factory', category: 'plush_toy' }).results.every(r => /plush|doll|toy/.test(r.business)), 'The plush factory search returned other kinds');
  ok(/Yiwu Yixing/.test(search({ kind: 'service', service: 'visit', city: 'Yangzhou' }).results[0]?.name), 'Wrong ranking for factory-visit escorts in Yangzhou');
  ok(!JSON.stringify(search({ kind: 'factory', category: 'plush_toy' })).includes('floor'), 'The public profile leaked the floor price');
});
await step('Open a project; others cannot see it', async () => {
  pid = (await A.post('/api/projects')).body.id;
  ok(pid, 'Not created');
  ok((await B.get('/api/projects/' + pid)).status === 404, 'Others can see it');
});
await step('Drop an STL: stored as-is, outer dimensions read', async () => {
  const stl = Buffer.alloc(84 + 50); stl.writeUInt32LE(1, 80);
  [[0, 0, 0], [80, 0, 0], [0, 50, 20]].forEach((v, i) => v.forEach((x, k) => stl.writeFloatLE(x, 84 + 12 + i * 12 + k * 4)));
  const r = await A.post(`/api/projects/${pid}/files`, stl, { 'x-name': encodeURIComponent('housing.stl') });
  ok(r.status === 200 && r.body.item.kind === 'cad', JSON.stringify(r.body));
  const it = await until(async () => (await A.get('/api/projects/' + pid)).body.items.find(i => i.status === 'read'), 10000, 'read');
  ok(it.reading.includes('80 × 50 × 20'), it.reading);
  ok((await A.get('/api/file/' + it.id)).status === 200 && (await B.get('/api/file/' + it.id)).status === 404, 'Wrong file permissions');
});
await step('The owner changes an item on the brief: it locks and the agent cannot change it', async () => {
  await A.post(`/api/projects/${pid}/field`, { key: 'size', value: '20 cm', label: 'Size', group: 'item' });
  const f = project(pid).fields;
  ok(f.size.locked && f.size.src === 'user', JSON.stringify(f.size));
  ok(f.size.value === 'Height 200 mm' && f.size.confirmed, 'What the owner entered was not stored in format: ' + f.size.value);
  const merged = mergeFields(f, [{ key: 'size', value: '25 cm', why: { basis: [{ from: 'template', text: 'Plush is usually 25cm' }], logic: 'Category practice' } }], 'plush_toy', project(pid), []);
  ok(merged.fields.size.value === 'Height 200 mm' && merged.fields.size.proposal?.value === 'Height 250 mm', 'What the owner confirmed was changed, or not recorded as a suggestion');
});
await step('Standard brief: unknown items, sentence values and guesses without reasoning are sent back; "you said" must be found in their words', async () => {
  await A.post(`/api/projects/${pid}/say`, { text: 'I want to make 300 hamster plushies to sell in the US' });
  const pj = project(pid);
  const r = mergeFields(pj.fields, [
    { key: 'current_status', value: 'Rendering approved' },
    { key: 'material', value: 'Mostly short plush, prioritising feel and faithful detail, can be reviewed later' , why: { basis: [{ from: 'template' }], logic: 'Plush practice' } },
    { key: 'deadline', value: '2026-12-20' },
    { key: 'quantity', value: '300', why: { basis: [{ from: 'said', quote: '300 hamster plushies' }] } },
    { key: 'market', value: 'US', why: { basis: [{ from: 'said', quote: 'I want to sell in Europe' }], logic: 'They mentioned it' } },
  ], 'plush_toy', pj, []);
  ok(r.errs.length === 3, 'Should send back 3: ' + r.errs.join(' | '));
  ok(r.fields.quantity?.state === 'known' && r.fields.quantity.src === 'user' && r.fields.quantity.value === '300 pcs' && !r.fields.quantity.confirmed, 'What is in their words should be marked "you said" but still need their confirmation: ' + JSON.stringify(r.fields.quantity));
  ok(r.fields.market?.state === 'infer' && r.fields.market.src === 'ai' && r.fields.market.why.basis[0].ok === false, 'What is not in their words cannot be marked "you said": ' + JSON.stringify(r.fields.market));
  ok(!r.fields.current_status && !r.fields.deadline, 'An unknown item / a guess without reasoning was saved');
});
await step('Ticks and sign-off: no sign-off until everything is ticked; all ticked signs off v1; changing an item after sign-off needs a new sign-off', async () => {
  const { briefState } = await import(path.join(ROOT, 'server', 'fields.js'));
  saveProject(pid, { lines: [{ id: 'l1', title: 'Hamster plush', qty: 300, unit: 'pcs', kind: 'goods', status: 'proposed' }] });
  ok((await A.post(`/api/projects/${pid}/signoff`, {})).status === 400, 'Signed off without everything ticked');
  const f = project(pid).fields;
  await A.post(`/api/projects/${pid}/confirm`, { keys: Object.keys(f).filter(k => !f[k].proposal) });
  for (const k of Object.keys(project(pid).fields).filter(k => project(pid).fields[k].proposal)) await A.post(`/api/projects/${pid}/proposal`, { key: k, accept: false });
  await A.post(`/api/projects/${pid}/lines`, { op: 'confirm', id: 'l1' });
  ok(briefState(project(pid)).can_signoff, 'Everything ticked but still cannot sign off: ' + JSON.stringify(briefState(project(pid))).slice(0, 200));
  const r = await A.post(`/api/projects/${pid}/signoff`, {});
  ok(r.status === 200 && r.body.v === 1 && !briefState(project(pid)).signoff.stale, 'Sign-off failed');
  await A.post(`/api/projects/${pid}/field`, { key: 'quantity', value: '500' });
  const st = briefState(project(pid));
  ok(st.signoff.stale && st.signoff.changed.includes('quantity') && st.can_signoff, 'A change after sign-off was not flagged');
});
await step('Answering one question takes only that one; the rest stay', async () => {
  saveProject(pid, { asks: [{ q: 'Where will it sell?', options: ['US', 'You decide for me'] }, { q: 'How big?', options: ['20cm', 'You decide for me'] }] });
  await A.post(`/api/projects/${pid}/say`, { text: 'Where will it sell? → US', answered: 'Where will it sell?' });
  const asks = project(pid).asks;
  ok(asks.length === 1 && asks[0].q === 'How big?', JSON.stringify(asks));
});
await step('Numbers in the budget (stored on the platform only) are never sent to the other side', async () => {
  const pj = project(pid);
  pj.fields.target_price = { key: 'target_price', label: 'Target unit price', value: 'Up to USD 6.2 each', private: true, state: 'known' };
  let threw = false; try { leakCheck(pj, 'Our target price is USD 6.2, can you do it?'); } catch { threw = true; }
  ok(threw, 'The budget leaked and was not blocked');
  leakCheck(pj, 'Please quote tiered prices for 300 pcs');   // Messages without the budget go out as usual
});
const yz = 'pt_yzlemeng';
await step('A quote below the other side\'s floor price is blocked (by the platform)', async () => {
  const p = party(yz);
  ok(p, 'No Yangzhou Lemeng');
  let threw = false; try { checkFloor(p, { items: [{ sku: 'LM-25', name: 'Plush figure', unit_price: 3.9 }] }); } catch { threw = true; }
  ok(threw, 'A price below the floor was not blocked');
  checkFloor(p, { items: [{ sku: 'LM-25', name: 'Plush figure', unit_price: 6.5 }] });
});
const mkThread = (party_id, offer, extra = {}) => {
  const id = 'th_' + Math.random().toString(36).slice(2, 10);
  run('INSERT INTO threads(id,project_id,party_id,line_id,topic,service,status,offer,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', id, pid, party_id, extra.line_id || 'l1', extra.service ? 'service' : 'rfq', extra.service || '', 'quoted', JSON.stringify(offer), now(), now());
  post(id, 'party', 'Quote', { offer });
  return id;
};
await step('Decision card: amounts come from the other side\'s quote (sampling = sample fee × models + shipping; bulk = unit price × quantity)', async () => {
  saveProject(pid, { fields: { ...project(pid).fields, quantity: { key: 'quantity', label: 'Quantity', value: '300 pcs', state: 'known' } } });
  thSample = mkThread(yz, { items: [{ sku: 'LM-25', name: 'Plush figure', unit_price: 6.5, moq: 300 }], sample_fee: 80, sample_days: 12 });
  thGoods = mkThread('pt_yzxiaorong', { items: [{ sku: 'XR-S', name: 'Plush figure', unit_price: 8.6, moq: 100 }], payment: '50% deposit' });
  const a = M.createApproval(project(pid), { title: 'Who makes the samples', options: [{ label: 'Lemeng samples', book: { thread_id: thSample, what: 'sample' } }, { label: 'Xiaorong bulk', book: { thread_id: thGoods, what: 'goods' } }, { label: 'Not yet' }] });
  ok(a.options[0].amount === 115, 'Sample amount: ' + a.options[0].amount);
  ok(a.options[1].amount === 2580, 'Bulk amount: ' + a.options[1].amount);
});
await step('Only one open card per matter', async () => {
  M.createApproval(project(pid), { title: 'Who makes the samples (title changed)', options: [{ label: 'Lemeng samples', book: { thread_id: thSample, what: 'sample' } }, { label: 'Not yet' }] });
  const open = M.approvalsOf(pid).filter(a => a.status === 'open');
  ok(open.length === 1 && open[0].title.includes('title changed'), open.map(a => a.title).join(' / '));
});
let orderId;
await step('Only the owner decides; the first payment is verified in one tap; booking goes into escrow and tells the other side to start', async () => {
  const a = M.approvalsOf(pid).find(x => x.status === 'open');
  const other = (await B.post('/api/approvals/' + a.id, { index: 0 }));
  ok(other.status === 403, 'Someone else could decide: ' + other.status);
  const r = await A.post('/api/approvals/' + a.id, { index: 0 });
  ok(r.status === 200 && /one click/.test(r.body.result) && /\$115 is in escrow/.test(r.body.result), JSON.stringify(r.body).slice(0, 200));
  const o = M.ordersOf(pid)[0]; orderId = o.id;
  ok(o.status === 'booked' && /^EQ-SMP-/.test(o.number), JSON.stringify(o));
  ok(M.escrowOf(pid).every(e => e.status === 'held') && M.escrowOf(pid)[0].amount === 115, 'Escrow is wrong');
  ok(/Please start/.test(one(`SELECT text FROM msgs WHERE thread_id=? ORDER BY seq DESC`, thSample).text), 'The other side was not told');
  ok(one('SELECT status FROM kyc WHERE user_id=?', userA)?.status === 'verified', 'Not verified');
});
await step('Delivery: no release card until the other side sends the inspection sheet; then it appears and opens from the card (with no recommendation for you); release only when the owner confirms', async () => {
  run(`UPDATE orders SET status='delivered' WHERE id=?`, orderId);
  const miss = M.milestoneCard(M.order(orderId), 0);
  ok(miss?.missing?.length && !M.approvalsOf(pid).some(a => a.kind === 'release' && a.status === 'open'), 'A release card appeared with nothing delivered');
  M.attachDeliverables(M.order(orderId), 0, [{ title: 'Sample inspection sheet SMP-0001', body: 'Size 20cm ±0.5, colour matches the colour card, workmanship passed.' }]);
  M.milestoneCard(M.order(orderId), 0);
  const card = M.approvalsOf(pid).find(a => a.kind === 'release' && a.status === 'open');
  ok(card && card.recommended === -1 && card.action?.files?.length === 1 && /Sample inspection sheet/.test(card.body), 'Release card is wrong: ' + JSON.stringify(card?.action));
  const f = await A.get('/api/file/' + card.action.files[0].id);
  ok(f.status === 200 && /colour card/.test(f.body), 'The deliverable does not open: ' + f.status);
  ok((await B.get('/api/file/' + card.action.files[0].id)).status !== 200, 'Others can see the deliverable');
  const r = await A.post('/api/approvals/' + card.id, { index: 0 });
  ok(/Released \$115/.test(r.body.result), JSON.stringify(r.body).slice(0, 200));
  ok(M.order(orderId).status === 'done' && M.escrowOf(pid)[0].status === 'released', 'Not released');
});
await step('Drafts: what the agent makes is posted to the chat as a draft and does not join the materials; "Change" needs a note, only "Use this" adds it; nobody else can act on it', async () => {
  const { addItem, itemsOf } = await import(path.join(ROOT, 'server', 'store.js'));
  const d1 = addItem(pid, { kind: 'generated', author: 'agent', name: 'Rendering · draft 1', status: 'draft', meta: { draft: true, group: 'g1', round: 1 } });
  const v = (await A.get('/api/projects/' + pid)).body;
  ok(v.items.find(i => i.id === d1.id)?.status === 'draft' && v.project.ready, 'The draft is missing');
  ok((await A.post(`/api/projects/${pid}/items/${d1.id}/review`, { action: 'revise' })).status === 400, '"Change" went through without a note');
  ok((await B.post(`/api/projects/${pid}/items/${d1.id}/review`, { action: 'accept' })).status !== 200, 'Someone else can approve my draft');
  ok((await A.post(`/api/projects/${pid}/items/${d1.id}/review`, { action: 'revise', note: 'Make the body a bit chubbier' })).status === 200, '"Change" failed');
  ok(/change: Make the body a bit chubbier/.test(one(`SELECT text FROM chat WHERE project_id=? AND role='owner' ORDER BY seq DESC`, pid).text), 'The note was not recorded in the chat');
  ok((await A.post(`/api/projects/${pid}/items/${d1.id}/review`, { action: 'accept' })).status === 200 && itemsOf(pid).find(i => i.id === d1.id).status === 'read', '"Use this" did not add it to the materials');
  ok((await A.post(`/api/projects/${pid}/items/${d1.id}/review`, { action: 'accept' })).status !== 200, 'The same draft can be approved twice');
});
await step('Start sourcing: the agent cannot send by itself; the card offers options by readiness; the platform sends only when the owner taps (with the RFQ pack, without the budget); large factories only take formal RFQs that score high enough', async () => {
  const SO = await import(path.join(ROOT, 'server', 'sourcing.js'));
  saveProject(pid, { category: 'plush_toy', fields: { ...project(pid).fields, product: { key: 'product', label: 'What it is', value: 'Hamster plush figure', state: 'known', src: 'user' }, target_price: { key: 'target_price', label: 'Target unit price', value: 'USD 4.35', state: 'known', private: true } } });
  const pj = project(pid), sc = SO.scoreOf(pj);
  ok(sc.score >= 0 && sc.score <= 100 && sc.gates.rfq && sc.todo.every(t => ['ai', 'owner', 'factory', 'service', 'source'].includes(t.who)), 'Wrong score: ' + JSON.stringify(sc).slice(0, 200));
  const a = SO.proposeSourcing(pj, { line_id: 'l9', party_ids: [yz, 'pt_yzxiaorong'], text: 'RFQ: hamster plush figure 20cm, 300 pcs, short plush + PP cotton; please quote tiered unit prices, MOQ, sample fee and days, lead time, payment terms and Incoterm.' }, M.createApproval);
  ok(a.kind === 'source' && a.options.some(o => o.source?.mode === 'rough'), 'No rough-check option');
  ok(a.options.some(o => o.source?.mode === 'formal') === sc.gates.rfq.ok, 'The formal RFQ option does not match the gate');
  ok(sc.gates.rfq.ok || a.options[0].fill, 'Below the gate, the first option is not "Fill in first"');
  const n0 = one(`SELECT COUNT(*) n FROM threads WHERE project_id=? AND line_id='l9'`, pid).n;
  ok(n0 === 0, 'It was sent when the agent showed the card');
  const r = await A.post('/api/approvals/' + a.id, { index: a.options.findIndex(o => o.source?.mode === 'rough') });
  ok(r.status === 200 && /Rough price check sent to/.test(r.body.result), JSON.stringify(r.body).slice(0, 200));
  const m = one(`SELECT m.payload FROM msgs m JOIN threads t ON t.id=m.thread_id WHERE t.project_id=? AND t.line_id='l9' AND m.sender='buyer' ORDER BY m.seq DESC`, pid);
  const pk = JSON.parse(m.payload).package;
  ok(pk?.mode === 'rough' && pk.please_quote.length && !JSON.stringify(pk).includes('4.35'), 'Wrong RFQ pack, or it carries the budget: ' + JSON.stringify(pk).slice(0, 200));
  ok(SO.gateOf({ kind: 'factory', profile: { catalog: [{ moq: 3000 }] } }).min_score === 70 && SO.gateOf({ kind: 'factory', profile: { catalog: [{ moq: 300 }] } }).min_score === 0, 'Wrong factory threshold');
});
await step('Ask a person: the owner opens a ticket; the desk needs its token; the person\'s reply goes into the chat and their files are drafts; the agent cannot open a ticket for the owner', async () => {
  const r = await A.post(`/api/projects/${pid}/human`, { role: 'engineer', need: 'Turn the three-view drawing into a split-part plan ready for tooling' });
  ok(r.status === 200 && r.body.ticket, 'Cannot open a ticket: ' + JSON.stringify(r.body));
  ok((await B.post(`/api/projects/${pid}/human`, { role: 'engineer', need: 'x' })).status === 404, 'Someone else can open a ticket for them');
  ok((await A.get('/api/desk/tickets')).status === 403, 'The desk opens without its token');
  const tok = fs.readFileSync(path.join(DATA, 'desk.token'), 'utf8').trim();
  const D = client(); D.jar.eqd = tok;
  const ls = await D.get('/api/desk/tickets');
  ok(ls.status === 200 && ls.body.some(t => t.id === r.body.ticket), 'The desk cannot see the ticket');
  const v = await D.get('/api/desk/tickets/' + r.body.ticket);
  ok(v.status === 200 && v.body.project.id === pid && Array.isArray(v.body.fields), 'Wrong ticket details');
  ok((await D.post(`/api/desk/tickets/${r.body.ticket}/reply`, { text: 'Split into head, body and base; copper wire inside the antennae', staff: 'Wang' })).status === 200, 'Cannot reply');
  const last = one(`SELECT role, text, meta FROM chat WHERE project_id=? AND role='staff' ORDER BY seq DESC`, pid);
  ok(last && /Split into head/.test(last.text) && JSON.parse(last.meta).staff === 'Wang', 'The person\'s reply is not in the chat');
  const f = await D.post(`/api/desk/tickets/${r.body.ticket}/reply`, Buffer.from('solid x\nendsolid x'), { 'x-name': encodeURIComponent('split-parts.stl'), 'x-staff': encodeURIComponent('Wang') });
  ok(f.status === 200 && f.body.item && one('SELECT status FROM items WHERE id=?', f.body.item).status === 'draft', 'The person\'s file is not a draft: ' + JSON.stringify(f.body));
});
await step('CNY tax-included quotes: the floor price is compared in USD using the exchange rate and 13% tax; decision cards and escrow are kept in CNY', async () => {
  let threw = false; try { checkFloor(party(yz), { currency: 'CNY', tax_included: true, items: [{ sku: 'LM-25', name: 'Plush figure', unit_price: 30 }] }); } catch { threw = true; }
  ok(threw, 'A low CNY price was not blocked (CNY 30 incl. tax ≈ USD 3.8)');
  checkFloor(party(yz), { currency: 'CNY', tax_included: true, items: [{ sku: 'LM-25', name: 'Plush figure', unit_price: 52 }] });
  const th = mkThread(yz, { currency: 'CNY', tax_included: true, items: [{ sku: 'LM-25', name: 'Plush figure', unit_price: 52, moq: 300 }] }, { line_id: 'l2' });
  const a = M.createApproval(project(pid), { title: 'Book bulk (CNY)', options: [{ label: 'Lemeng bulk', book: { thread_id: th, what: 'goods', qty: 300 } }, { label: 'Not yet' }] });
  const o = a.options[0];
  ok(o.amount === 15600 && o.currency === 'CNY' && /¥15,600/.test(o.detail) && /VAT/.test(o.detail), JSON.stringify(o));
});
await step('Display currency: the owner\'s currency and invoice choice are saved and the agent no longer changes them', async () => {
  const r = await A.post(`/api/projects/${pid}/currency`, { currency: 'CNY', vat: 'normal' });
  ok(r.status === 200 && project(pid).currency === 'CNY' && project(pid).vat === 'normal' && project(pid).cur_lock, 'Currency not saved: ' + r.status);
  ok((await A.post(`/api/projects/${pid}/currency`, { currency: 'XXX' })).status === 400, 'An unknown currency was accepted');
  ok((await B.post(`/api/projects/${pid}/currency`, { currency: 'USD' })).status === 404, 'Someone else can change my currency');
});
await step('Service order: cancel after booking, escrow refunded', async () => {
  thSvc = mkThread('pt_qchuace', { service: 'Inspection', price: 268, unit: 'person-day', days: 2 }, { service: 'inspection', line_id: '' });
  const a = M.createApproval(project(pid), { title: 'Book inspection', options: [{ label: 'CTI', book: { thread_id: thSvc, what: 'service' } }, { label: 'Not yet' }] });
  ok(a.options[0].amount === 268, 'Service amount: ' + a.options[0].amount);
  await A.post('/api/approvals/' + a.id, { index: 0 });
  const o = M.ordersOf(pid).find(x => x.kind === 'inspection');
  ok(o && /^EQ-INS-/.test(o.number), 'Not booked');
  const c = M.cancel(o.id, userA);
  ok(/\$268 refunded/.test(c) && M.escrowOf(pid).find(e => e.order_id === o.id).status === 'refunded', c);
});

console.log(failed ? `\n${failed} / ${n} steps failed` : `\n${n} steps all passed`);
if (failed) console.log('\nServer log (last 30 lines):\n' + log.split('\n').slice(-30).join('\n'));
srv.kill(); fs.rmSync(DATA, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
