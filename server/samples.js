// Sample tender (12-04: "request a sample tender: the user describes the product and rough volume in as much detail as possible, factories bid with samples, samples are paid for too; also an entry on the home page")
// The buyer's signed brief (description, images, rough volume, sample deadline, acceptable sample fee, where to ship) -> the platform invites matching factories to quote for samples
// (test-network factories quote automatically from their own sampling terms and price lists, marked "simulated"; factories the buyer brings are filled in by a coordinator) -> the buyer pays a few of them to make samples
// (the sample fee stays on the platform until the factory ships and gives a tracking number) -> samples are scored on arrival -> the record goes into the factory profile -> the winner continues in the same project for the production order.
import fs from 'node:fs';
import path from 'node:path';
import { db, DATA, one, all, run, now, rid, J, S, need } from './db.js';
import { party, newProject, saveProject, say, project } from './store.js';
import { addCandidate, mainLine } from './deal.js';
import { signedProject, briefPack, briefRows, note, L } from './briefpack.js';
import { guessCategory, CAT_FAMILY } from './templates.js';

db.exec(`CREATE TABLE IF NOT EXISTS sample_reqs (id TEXT PRIMARY KEY, user_id TEXT, status TEXT DEFAULT 'open', req TEXT DEFAULT '{}', bids TEXT DEFAULT '[]', files TEXT DEFAULT '[]', created_at INTEGER, updated_at INTEGER)`);
const DIR = path.join(DATA, 'samples');
const MAX_INVITE = 6;
export const EVAL_KEYS = ['quality', 'workmanship', 'match', 'packaging'];

const row = (r) => r && ({ ...r, req: J(r.req, {}), bids: J(r.bids, []), files: J(r.files, []) });
const get = (id) => row(one('SELECT * FROM sample_reqs WHERE id=?', id));
const mine = (user, id) => { const r = get(id); need(r && r.user_id === user.id, 'no_request', 'No such sample request', 404); return r; };
const save = (r, patch) => { const n = { ...r, ...patch, updated_at: now() }; run('UPDATE sample_reqs SET status=?, req=?, bids=?, files=?, updated_at=? WHERE id=?', n.status, S(n.req), S(n.bids), S(n.files), n.updated_at, r.id); return n; };
const num = (v) => { const m = String(v ?? '').replace(/[,\s]/g, '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null; };

// Who bids: matching factories that take sampling (component brands excluded)
export function matchFactories(req) {
  const text = `${req.title} ${req.detail}`, cat = req.category || guessCategory(text), fam = [cat, ...(CAT_FAMILY[cat] || [])];
  // Words every category has, like packaging or color, do not count (12-04: "Bluetooth speaker" invited vacuum flask factories because of "color box" and "three colors")
  const STOP = /^(color box|colour box|packaging|color|colors|colour|colours|logo|print logo|size|sizes|material|custom|customized|sell|sample|samples|hang tag|manual|carton|white box|gift box|export|usa|us|germany|europe|amazon)$/i;
  const words = text.split(/[\s,;/.:()]+/).filter(w => w.length >= 2 && !STOP.test(w)).slice(0, 40);
  return all(`SELECT id FROM parties WHERE kind='factory' AND categories NOT LIKE '%"components"%'`).map(r => party(r.id)).filter(Boolean)
    .filter(p => (p.services || []).includes('sample'))
    .map(p => { const t = JSON.stringify(p.profile) + p.name; let s = 0; const why = [];
      if (cat !== 'general' && (p.categories || []).some(c => fam.includes(c))) { s += 10; why.push({ en: `makes ${p.profile.business || 'this kind of product'}` }); }
      const hit = words.filter(w => t.includes(w)); s += Math.min(6, hit.length) * 1.5;
      if (hit.length && !why.length) why.push({ en: `matches: ${hit.slice(0, 3).join(', ')}` });
      return { p, s, why }; })
    .filter(x => (cat !== 'general' && x.s >= 10) || x.s >= 4.5)   // Matching category first; off-category factories need three or more real word matches
    .sort((a, b) => b.s - a.s).slice(0, MAX_INVITE);
}

// Test-network factories quote from their own sampling terms and price lists (simulated): sample fee, days, indicative bulk price, MOQ
function autoBid(p, req) {
  const pr = p.profile || {}, sm = pr.samples || {}, cat = (pr.catalog || [])[0];
  const qty = num(req.qty) || 0, n = Math.max(1, Number(req.samples_per) || 1);
  const tier = cat?.tiers ? [...cat.tiers].reverse().find(([q]) => qty >= q) || cat.tiers[0] : null;
  const free = sm.free_per_model && n <= sm.free_per_model;
  const fee = free ? 0 : Math.round(((sm.fee_per_model || 30) * n) * 100) / 100;
  const budget = num(req.budget);
  const over = budget != null && fee > budget;
  return { sample_fee: fee, currency: 'USD', sample_days: sm.days || 7, unit_price: tier ? tier[1] : null, unit_qty: tier ? tier[0] : null, moq: cat?.moq || null,
    note: { en: `${cat ? `reference model: ${cat.sku} ${cat.name}` : ''}${free ? `; ${sm.free_per_model} free per model` : ''}${qty && cat?.moq && qty < cat.moq ? `; your volume is below their MOQ ${cat.moq}` : ''}${over ? '; sample fee is above your limit' : ''}`.replace(/^; /, '') },
    over_budget: over, status: 'bid', demo: true, bid_at: now() };
}

// 12-04: sample tenders go through the brief first. There is no separate form any more: once the project's brief is signed off, factories quote samples against the signed version
const ownOf = (b) => (Array.isArray(b.own) ? b.own : []).slice(0, 5).map(o => ({ name: String(o.name || '').slice(0, 60), contact: String(o.contact || '').slice(0, 80) })).filter(o => o.name);
function insertRequest(user, req, own) {
  const matched = matchFactories(req);
  const bids = [
    ...matched.map(({ p, why }) => ({ party_id: p.id, name: p.name, short: p.short, city: p.city, why, ...autoBid(p, req) })),
    ...own.map(o => ({ own: true, name: o.name, contact: o.contact, why: [{ en: 'your own factory' }], status: 'invited' })),
  ].map((x, i) => ({ i, ...x }));
  const id = rid('sr');
  run('INSERT INTO sample_reqs(id,user_id,status,req,bids,files,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)', id, user.id, 'open', S(req), S(bids), '[]', now(), now());
  return view(get(id));
}
export function fromProject(user, pid, b = {}) {
  const { pj, v } = signedProject(user, pid, 'ask factories for sample quotes');
  const open = all('SELECT * FROM sample_reqs WHERE user_id=? ORDER BY created_at DESC LIMIT 50', user.id).map(row).find(r => r.req.project_id === pid && ['open', 'sampling'].includes(r.status));
  if (open) return { ...view(open), existed: true };
  const bp = briefPack(pj);
  const req = { project_id: pid, brief_v: v, title: bp.title, detail: bp.detail, brief: briefRows(bp), lines: bp.lines, category: bp.category,
    qty: bp.qty, target_price: '', market: bp.market, certs: bp.certs,
    due: /^\d{4}-\d{2}-\d{2}$/.test(String(b.due || '')) ? b.due : bp.due, samples_per: Math.max(1, Math.min(10, Number(b.samples_per) || 1)),
    budget: String(b.budget || '').slice(0, 20), ship_to: String(b.ship_to || bp.ship_to || '').slice(0, 120), lang: 'en' };
  need(req.title, 'no_title', 'The brief does not say what the product is yet');
  const r = insertRequest(user, req, ownOf(b));
  const n = r.bids.filter(x => x.status === 'bid').length;
  note(pid, `Sample tender sent from brief v${v}: ${r.bids.length} matching factories invited, ${n} quoted already. Your budget and target price were not shared.`, { path: '/samples/' + r.id, en: 'Open sample tender' });
  return r;
}
export const tendersOf = (pid) => all(`SELECT * FROM sample_reqs WHERE json_extract(req, '$.project_id')=? ORDER BY created_at DESC`, pid).map(row)
  .map(r => ({ id: r.id, status: r.status, invited: r.bids.length, quoted: r.bids.filter(b => b.sample_fee != null).length, sampling: r.bids.filter(b => ['paid', 'shipped'].includes(b.status)).length, received: r.bids.filter(b => ['received', 'won'].includes(b.status)).length, won: r.bids.find(b => b.status === 'won')?.name || '', brief_v: r.req.brief_v || 0, created_at: r.created_at }));

export function view(r) {
  const bids = r.bids.map(b => ({ ...b, photos: (b.photos || []).map((f, k) => ({ k, url: `/api/samples/${r.id}/bids/${b.i}/photo/${k}` })) }));
  return { id: r.id, status: r.status, req: r.req, bids, files: r.files.map((f, k) => ({ k, name: f.name, url: `/api/samples/${r.id}/file/${k}` })), created_at: r.created_at, updated_at: r.updated_at };
}
export const listMine = (user) => all('SELECT * FROM sample_reqs WHERE user_id=? ORDER BY created_at DESC LIMIT 30', user.id).map(row).map(r => ({ id: r.id, project_id: r.req.project_id || '', brief_v: r.req.brief_v || 0, status: r.status, title: r.req.title, qty: r.req.qty, due: r.req.due, bids: r.bids.filter(b => b.sample_fee != null).length, invited: r.bids.length, created_at: r.created_at }));
export const getRequest = (user, id) => view(mine(user, id));
const statusOf = (r) => ['awarded', 'cancelled', 'closed'].includes(r.status) ? r.status : r.bids.some(b => ['paid', 'shipped', 'received'].includes(b.status)) ? 'sampling' : 'open';

// Pick a few to sample: pay the sample fee (demo: simulated payment). The money stays on the platform until the factory ships and gives a tracking number
export function pick(user, id, b) {
  const r = mine(user, id); need(!['awarded', 'cancelled'].includes(r.status), 'closed', 'This request is already closed');
  const ids = (Array.isArray(b.bids) ? b.bids : []).map(Number);
  need(ids.length && ids.length <= 5, 'pick_some', 'Pick 1 to 5 factories to sample');
  for (const i of ids) {
    const x = r.bids[i]; need(x && x.status === 'bid', 'not_bid', `${x?.name || 'This factory'} has not quoted yet, so it cannot be picked`);
    x.status = 'paid'; x.paid_at = now(); x.pay = { amount: x.sample_fee, currency: x.currency || 'USD', held: x.sample_fee > 0, demo: true };
    if (x.demo) { x.status = 'shipped'; x.tracking = `DEMO-${Math.random().toString(36).slice(2, 10).toUpperCase()}`; x.shipped_at = now(); x.eta_days = x.sample_days; x.pay.held = false; x.pay.released_at = now(); }   // Simulated factories: make and ship on the spot (the demo skips the sampling time)
  }
  const n = save(r, { bids: r.bids });
  return view(save(n, { status: statusOf(n) }));
}
export function received(user, id, i) { const r = mine(user, id), x = r.bids[Number(i)]; need(x && ['shipped', 'paid'].includes(x.status), 'not_shipped', 'Not shipped yet'); x.status = 'received'; x.received_at = now(); return view(save(r, { bids: r.bids })); }
export function evaluate(user, id, i, b) {
  const r = mine(user, id), x = r.bids[Number(i)]; need(x && ['shipped', 'received'].includes(x.status), 'not_received', 'The sample has not arrived yet');
  const scores = Object.fromEntries(EVAL_KEYS.map(k => [k, Math.max(0, Math.min(5, Math.round(Number(b.scores?.[k]) || 0)))]).filter(([, v]) => v));
  x.eval = { scores, notes: String(b.notes || '').slice(0, 1500), at: now() }; if (x.status === 'shipped') { x.status = 'received'; x.received_at = now(); }
  if (x.party_id) { const p = party(x.party_id); if (p) { const pr = p.profile || {}; pr.sample_log = [...(pr.sample_log || []).filter(s => s.req !== r.id), { req: r.id, title: r.req.title, scores, note: x.eval.notes.slice(0, 300), fee: x.sample_fee, days: x.sample_days, at: now() }].slice(-20); run('UPDATE parties SET profile=? WHERE id=?', S(pr), p.id); } }
  return view(save(r, { bids: r.bids }));
}
// Picking this one: the others are marked as not picked; open a project for the production order (the first line names the factory and the sample)
export function award(user, id, i) {
  const r = mine(user, id), x = r.bids[Number(i)]; need(x && ['received', 'shipped'].includes(x.status), 'not_received', 'Receive the sample before you decide');
  if (x.project_id) return { project_id: x.project_id, existed: true };
  r.bids.forEach(b => { if (b !== x && ['bid', 'invited', 'paid', 'shipped', 'received'].includes(b.status)) b.lost = true; });
  x.status = 'won';
  const ev = x.eval?.notes ? x.eval.notes.slice(0, 300) : '';
  const pj = r.req.project_id ? project(r.req.project_id) : null;
  if (pj) {   // From a project: back to the same project; the winner is added to the main factory line's candidates (ticked by default); your agent writes the RFQ and you tap Send
    const line = mainLine(pj), sc = x.eval?.scores || {}, avg = Object.values(sc).length ? (Object.values(sc).reduce((a, b) => a + b, 0) / Object.values(sc).length).toFixed(1) : '';
    if (x.party_id && line) addCandidate(pj, line.id, x.party_id, { pros: [`Won your sample tender${avg ? `, sample score ${avg}/5` : ''}`], note: 'You picked it in the sample tender' });
    const text = `I picked ${x.name} in the sample tender${avg ? ` (sample score ${avg}/5)` : ''} and want to discuss the production order, based on signed brief v${r.req.brief_v}.${ev ? ` Sample review: ${ev}` : ''}`;
    say(pj.id, 'owner', text, { from_samples: { id: r.id, name: x.name, party_id: x.party_id || '' } });
    x.project_id = pj.id;
    save(r, { bids: r.bids, status: 'awarded' });
    return { project_id: pj.id, text };
  }
  const nt = ev;
  const text = `We picked ${x.name} from the sample tender and want to discuss a production order: ${r.req.title}, roughly ${r.req.qty || 'volume TBD'}.${nt ? ` Sample review: ${nt}` : ''}`;
  const p = newProject(user.id);
  saveProject(p.id, { title: r.req.title.slice(0, 30), lang: 'en' });
  say(p.id, 'owner', text, { from_samples: { id: r.id, name: x.name, party_id: x.party_id || '' } });
  x.project_id = p.id;
  save(r, { bids: r.bids, status: 'awarded' });
  return { project_id: p.id, text };
}
export function cancel(user, id) { const r = mine(user, id); return view(save(r, { status: 'cancelled' })); }

// Buyer's extra images (references, sketches) and sample photos
async function store(dir, name, mime, buf) {
  need(buf.length > 0 && buf.length <= 20 * 1024 * 1024, 'too_big', 'Each file can be at most 20 MB');
  fs.mkdirSync(dir, { recursive: true });
  const ext = (path.extname(name || '') || '.jpg').toLowerCase().replace(/[^.a-z0-9]/g, '');
  const p = path.join(dir, `${Date.now()}${ext}`); fs.writeFileSync(p, buf);
  return { name: String(name || 'file').slice(-60), mime: mime || 'application/octet-stream', size: buf.length, path: p };
}
export async function addFile(user, id, name, mime, buf) { const r = mine(user, id); need(r.files.length < 10, 'too_many', 'At most 10 files'); const f = await store(path.join(DIR, r.id), name, mime, buf); return view(save(r, { files: [...r.files, f] })); }
export async function addBidPhoto(user, id, i, name, mime, buf) { const r = mine(user, id), x = r.bids[Number(i)]; need(x, 'no_bid', 'No such factory', 404); need((x.photos || []).length < 10, 'too_many', 'At most 10 photos per factory'); x.photos = [...(x.photos || []), await store(path.join(DIR, r.id, 'b' + x.i), name, mime, buf)]; return view(save(r, { bids: r.bids })); }
const fileOf = (f) => { need(f && fs.existsSync(f.path), 'no_file', null, 404); return { stream: f.path, mime: f.mime, name: f.name }; };

// ── Coordinator (back office): fill in quotes for factories the buyer brought; add tracking numbers after real factories ship ──
export const deskList = () => all('SELECT * FROM sample_reqs ORDER BY updated_at DESC LIMIT 100').map(row).map(r => ({ ...view(r), user: one('SELECT name, email FROM users WHERE id=?', r.user_id) || {} }));
export function deskBid(id, i, b) {
  const r = get(id); need(r, 'no_request', 'No such request', 404); const x = r.bids[Number(i)]; need(x, 'no_bid', 'No such factory', 404);
  need(num(b.sample_fee) != null && num(b.sample_days), 'bad_bid', 'Sample fee and days are required');
  Object.assign(x, { sample_fee: num(b.sample_fee), currency: 'USD', sample_days: num(b.sample_days), unit_price: num(b.unit_price), moq: num(b.moq), note: b.note ? { en: String(b.note).slice(0, 300) } : x.note, status: 'bid', bid_at: now(), by: 'staff' });
  return view(save(r, { bids: r.bids }));
}
export function deskShip(id, i, b) {
  const r = get(id); need(r, 'no_request', 'No such request', 404); const x = r.bids[Number(i)]; need(x && x.status === 'paid', 'not_paid', 'The buyer has not paid the sample fee yet');
  need(String(b.tracking || '').trim(), 'no_tracking', 'A courier tracking number is required');
  x.status = 'shipped'; x.tracking = String(b.tracking).trim().slice(0, 40); x.shipped_at = now(); if (x.pay) { x.pay.held = false; x.pay.released_at = now(); }
  return view(save(r, { bids: r.bids }));
}

export const SAMPLE_ROUTES = (json, raw, hooks = {}) => [
  ['GET', /^\/api\/samples$/, async (req, u, user) => ({ items: listMine(user) })],
  ['POST', /^\/api\/samples$/, async (req, u, user) => { const b = await json(req); need(b.project_id, 'brief_first', 'Sample tenders start from a brief: open a project from Sample tender, sign off the brief, then tap "Start a sample tender" in the project'); return fromProject(user, String(b.project_id), b); }],
  ['POST', /^\/api\/projects\/(\w+)\/samples$/, async (req, u, user, [pid]) => fromProject(user, pid, await json(req))],
  ['GET', /^\/api\/samples\/(\w+)$/, async (req, u, user, [id]) => getRequest(user, id)],
  ['POST', /^\/api\/samples\/(\w+)\/pick$/, async (req, u, user, [id]) => pick(user, id, await json(req))],
  ['POST', /^\/api\/samples\/(\w+)\/cancel$/, async (req, u, user, [id]) => cancel(user, id)],
  ['POST', /^\/api\/samples\/(\w+)\/bids\/(\d+)\/received$/, async (req, u, user, [id, i]) => received(user, id, i)],
  ['POST', /^\/api\/samples\/(\w+)\/bids\/(\d+)\/eval$/, async (req, u, user, [id, i]) => evaluate(user, id, i, await json(req))],
  ['POST', /^\/api\/samples\/(\w+)\/bids\/(\d+)\/award$/, async (req, u, user, [id, i]) => { const r = award(user, id, i); if (!r.existed) hooks.wake?.(r.project_id, { type: 'owner_message', text: r.text }); return r; }],
  ['POST', /^\/api\/samples\/(\w+)\/file$/, async (req, u, user, [id]) => addFile(user, id, decodeURIComponent(String(req.headers['x-name'] || 'file')), String(req.headers['content-type'] || ''), await raw(req))],
  ['GET', /^\/api\/samples\/(\w+)\/file\/(\d+)$/, async (req, u, user, [id, k]) => fileOf(mine(user, id).files[Number(k)])],
  ['POST', /^\/api\/samples\/(\w+)\/bids\/(\d+)\/photo$/, async (req, u, user, [id, i]) => addBidPhoto(user, id, i, decodeURIComponent(String(req.headers['x-name'] || 'photo.jpg')), String(req.headers['content-type'] || ''), await raw(req))],
  ['GET', /^\/api\/samples\/(\w+)\/bids\/(\d+)\/photo\/(\d+)$/, async (req, u, user, [id, i, k]) => fileOf(mine(user, id).bids[Number(i)]?.photos?.[Number(k)])],
];
