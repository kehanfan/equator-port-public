// Factory visits (12-04: "just add a feature to book a visit"; partner feedback: foreign hardware buyers almost always visit the factory and place a trial order before the first real order)
// Its own flow: the buyer says which days, where and what to see -> the platform suggests factories on one route -> books them (test-network factories confirm automatically from their published visiting hours, marked "simulated";
// factories the buyer brings are confirmed by a coordinator in the back office) -> itinerary and on-site question list -> scores, photos and notes on site -> the record goes into the factory profile -> factories you like go back to the project for quotes.
// Video visits use the same flow, without a route or car. Interpreter and car get a simulated quote from the network's "factory visit trip" service providers; nothing is charged.
import fs from 'node:fs';
import path from 'node:path';
import { db, DATA, one, all, run, now, rid, J, S, need } from './db.js';
import { party, newProject, saveProject, say, project } from './store.js';
import { addCandidate, mainLine } from './deal.js';
import { signedProject, briefPack, briefRows, note, L as LX } from './briefpack.js';
import { guessCategory, CAT_FAMILY } from './templates.js';

db.exec(`CREATE TABLE IF NOT EXISTS visits (id TEXT PRIMARY KEY, user_id TEXT, mode TEXT DEFAULT 'onsite', status TEXT DEFAULT 'scheduling',
  req TEXT DEFAULT '{}', stops TEXT DEFAULT '[]', services TEXT DEFAULT '{}', created_at INTEGER, updated_at INTEGER)`);
const DIR = path.join(DATA, 'visits');

// Cities that can be covered on one route in a day (same area). A city not in the table counts on its own
const AREAS = [['Shenzhen', 'Dongguan', 'Huizhou'], ['Guangzhou', 'Foshan', 'Zhongshan', 'Jiangmen'], ['Ningbo', 'Hangzhou', 'Huzhou', 'Shaoxing'], ['Yiwu', 'Jinhua', 'Yongkang', 'Wuyi'], ['Shanghai', 'Suzhou', 'Kunshan'], ['Xiamen', 'Quanzhou', 'Zhangzhou'], ['Jieyang', 'Chaozhou', 'Shantou'], ['Yangzhou', 'Nanjing']];
export const areaOf = (city) => AREAS.find(a => a.includes(city)) || [city];
export const CITIES = [...new Set(AREAS.flat())];
const MAX_PER_DAY = 3;

const DEC = { interested: 'Want to proceed', maybe: 'Maybe', no: 'Not for me' };
export const SCORE_KEYS = ['capacity', 'quality', 'fit', 'communication'];

const row = (v) => v && ({ ...v, req: J(v.req, {}), stops: J(v.stops, []), services: J(v.services, {}) });
const get = (id) => row(one('SELECT * FROM visits WHERE id=?', id));
const mine = (user, id) => { const v = get(id); need(v && v.user_id === user.id, 'no_visit', 'No such visit', 404); return v; };
const save = (v, patch) => { const n = { ...v, ...patch, updated_at: now() }; run('UPDATE visits SET mode=?, status=?, req=?, stops=?, services=?, updated_at=? WHERE id=?', n.mode, n.status, S(n.req), S(n.stops), S(n.services), n.updated_at, v.id); return n; };

// Dates: YYYY-MM-DD; weekdays: 1 = Monday ... 7 = Sunday (same as visits.weekdays in factory profiles)
const days = (a, b) => { const out = []; let t = Date.parse(a + 'T00:00:00Z'); const e = Date.parse(b + 'T00:00:00Z'); while (t <= e && out.length < 14) { out.push(new Date(t).toISOString().slice(0, 10)); t += 864e5; } return out; };
const wd = (d) => { const x = new Date(d + 'T00:00:00Z').getUTCDay(); return x === 0 ? 7 : x; };
const WD = 'MTWTFSS';
const mins = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + (m || 0); };

// ── Suggestions: matching category + on the route + receiving visitors on those days ──
export function recommend(req) {
  const mode = req.mode === 'video' ? 'video' : 'onsite';
  const area = areaOf(req.city), cat = req.category || guessCategory(req.need || ''), fam = [cat, ...(CAT_FAMILY[cat] || [])];
  const words = String(req.need || '').split(/[\s,;/]+/).filter(w => w.length >= 2);
  const ds = days(req.start, req.end);
  const rows = all(`SELECT id FROM parties WHERE kind='factory' AND categories NOT LIKE '%"components"%'`).map(r => party(r.id)).filter(Boolean);
  const out = [];
  for (const p of rows) {
    const pr = p.profile || {}, vis = pr.visits;
    const canSee = mode === 'video' ? (p.services || []).includes('vvisit') : !!vis || (p.services || []).includes('visit_slot');
    if (!canSee) continue;
    if (mode === 'onsite' && !area.includes(p.city)) continue;
    const text = JSON.stringify(pr) + p.name;
    let s = 0; const why = [];
    if (cat && cat !== 'general' && (p.categories || []).some(c => fam.includes(c))) { s += 10; why.push({ en: `makes ${pr.business || 'this kind of product'}` }); }
    const hit = words.filter(w => text.includes(w)); s += hit.length * 2;
    if (hit.length && !why.length) why.push({ en: `matches: ${hit.slice(0, 3).join(', ')}` });
    if (!s) continue;
    const open = mode === 'onsite' && vis ? ds.filter(d => vis.weekdays.includes(wd(d))) : ds.filter(d => wd(d) <= 5);
    if (!open.length) continue;
    if (mode === 'onsite' && vis) why.push({ en: `takes visits ${vis.weekdays.map(w => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][w - 1]).join('/')} ${vis.slots.map(x => x.start + '–' + x.end).join(', ')}` });
    if (mode === 'video') why.push({ en: 'video walk-through available' });
    if (mode === 'onsite' && p.city !== req.city) why.push({ en: `in ${p.city}, on the way from ${req.city}` });
    out.push({ id: p.id, name: p.name, short: p.short, city: p.city, type: pr.type || '', business: pr.business || '', certs: pr.certs || [], host: vis?.host || '', languages: vis?.languages || [], rules: vis?.rules || [], open_days: open, why, score: s + (p.city === req.city ? 2 : 0) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 6);
}

// Interpreter and car: the network's "factory visit trip" service providers (by city), with a simulated quote
function guideFor(req, nDays) {
  if (req.mode === 'video' || !(req.translator || req.car)) return null;
  const area = areaOf(req.city);
  const p = all(`SELECT id FROM parties WHERE kind='service'`).map(r => party(r.id)).find(x => (x.services || []).includes('visit') && (x.profile.cities || []).some(c => area.includes(c)));
  if (!p) return { none: true };
  const r = p.profile.rates?.visit || {};
  return { party_id: p.id, name: p.name, price: r.price || null, per: r.per || 'day', note: r.note || '', days: nDays, total: r.price ? r.price * nDays : null, currency: 'USD', status: 'proposed', demo: true };
}

// Scheduling: each factory's published visiting hours, first slot with no clash; at most 3 factories a day
function schedule(v) {
  const taken = {};
  for (const s of v.stops) if (s.slot && ['confirmed', 'proposed'].includes(s.status)) (taken[s.slot.date] ||= []).push(s.slot);
  const ds = days(v.req.start, v.req.end);
  for (const s of v.stops) {
    if (s.status !== 'new') continue;
    if (s.own || !s.party_id) { s.status = 'asked'; continue; }   // Factories the buyer brings: a coordinator books them
    const p = party(s.party_id), vis = p?.profile?.visits;
    const slots = v.mode === 'video' ? [{ start: '10:00', end: '11:00' }, { start: '15:00', end: '16:00' }] : (vis?.slots || []);
    let hit = null;
    for (const d of ds) {
      if (v.mode === 'onsite' && vis && !vis.weekdays.includes(wd(d))) continue;
      if (v.mode === 'video' && wd(d) > 5) continue;
      if ((taken[d] || []).length >= MAX_PER_DAY) continue;
      for (const sl of slots) { if ((taken[d] || []).some(t => mins(t.start) < mins(sl.end) && mins(sl.start) < mins(t.end))) continue; hit = { date: d, start: sl.start, end: sl.end }; break; }
      if (hit) break;
    }
    if (!hit) { s.status = 'declined'; s.note = { en: 'not receiving visitors on those days, or no free slot' }; continue; }
    (taken[hit.date] ||= []).push(hit);
    s.slot = hit; s.host = vis?.host || ''; s.rules = vis?.rules || []; s.address = p.profile.address || '';
    // Test-network factories are simulated: confirmed automatically from their published hours. Once real factories join, this becomes "waiting for the factory", answered by a coordinator or the factory's agent
    s.status = 'confirmed'; s.by = 'demo';
  }
  return v;
}
const statusOf = (v) => v.status === 'done' || v.status === 'cancelled' ? v.status : v.stops.some(s => s.status === 'asked') ? 'scheduling' : 'confirmed';

// ── Buyer ──
// 12-04: factory visits go through the brief first too. Once the brief is signed off, factories are suggested and the trip planned from the signed version; the on-site question list includes what the brief leaves to the factory
const pjNeed = (bp) => [bp.title, ...bp.rows.filter(r => ['product', 'material', 'function'].includes(r.key) && r.value).map(r => r.value)].join(' ').slice(0, 200);
export function recommendFor(user, pid, b = {}) {
  const { pj } = signedProject(user, pid, 'plan factory visits');
  const bp = briefPack(pj);
  return { items: recommend({ ...b, mode: b.mode === 'video' ? 'video' : 'onsite', need: pjNeed(bp), category: bp.category }), need: bp.title, brief_v: pj.signoff?.v || 0 };
}
export function fromProject(user, pid, b = {}) {
  const { pj, v } = signedProject(user, pid, 'plan factory visits');
  const open = all('SELECT * FROM visits WHERE user_id=? ORDER BY created_at DESC LIMIT 50', user.id).map(row).find(x => x.req.project_id === pid && ['scheduling', 'confirmed'].includes(x.status));
  if (open) return { ...visitView(open), existed: true };
  const bp = briefPack(pj);
  const r = createVisit(user, { ...b, need: pjNeed(bp), category: bp.category, lang: 'en' }, { project_id: pid, brief_v: v, title: bp.title, brief: briefRows(bp) });
  const ok = r.stops.filter(x => x.status === 'confirmed').length;
  note(pid, `Factory visit planned from brief v${v}: ${r.mode === 'video' ? 'video call' : r.req.city} ${r.req.start}, ${r.stops.length} factories, ${ok} confirmed. The on-site question list includes the items your brief leaves to the factory.`, { path: '/visit/' + r.id, en: 'Open the visit plan' });
  return r;
}
export const visitsOfProject = (pid) => all(`SELECT * FROM visits WHERE json_extract(req, '$.project_id')=? ORDER BY created_at DESC`, pid).map(row)
  .map(v => ({ id: v.id, mode: v.mode, status: v.status, city: v.req.city, start: v.req.start, end: v.req.end, stops: v.stops.length, confirmed: v.stops.filter(s => s.status === 'confirmed').length, recorded: v.stops.filter(s => s.record?.at).length, asked: v.stops.filter(s => s.project_id).length, interested: v.stops.filter(s => s.record?.decision === 'interested').length, brief_v: v.req.brief_v || 0, created_at: v.created_at }));

function createVisit(user, b, extra = {}) {
  const mode = b.mode === 'video' ? 'video' : 'onsite';
  const req = { mode, city: String(b.city || '').slice(0, 20), start: String(b.start || '').slice(0, 10), end: String(b.end || b.start || '').slice(0, 10), need: String(b.need || '').slice(0, 200),
    category: String(b.category || '').slice(0, 30), people: Math.max(1, Math.min(20, Number(b.people) || 1)), lang: 'en',
    translator: !!b.translator, car: !!b.car, notes: String(b.notes || '').slice(0, 600), ...extra };
  need(/^\d{4}-\d{2}-\d{2}$/.test(req.start) && /^\d{4}-\d{2}-\d{2}$/.test(req.end) && req.end >= req.start, 'bad_dates', 'Fill in both dates; the end cannot be before the start');
  need(days(req.start, req.end).length <= 14, 'too_long', 'At most 14 days per trip');
  need(mode === 'video' || req.city, 'no_city', 'Say which city');
  need(req.need, 'no_need', 'Say what you want to see');
  const picks = (Array.isArray(b.picks) ? b.picks : []).slice(0, 8).map(String);
  const own = (Array.isArray(b.own) ? b.own : []).slice(0, 5).map(o => ({ name: String(o.name || '').slice(0, 60), contact: String(o.contact || '').slice(0, 80), address: String(o.address || '').slice(0, 120) })).filter(o => o.name);
  need(picks.length + own.length, 'no_stops', 'Pick at least one factory, or add one of your own');
  const rec = recommend(req);
  const stops = [
    ...picks.map(id => { const p = party(id); need(p && p.kind === 'factory', 'bad_pick', 'A picked factory is not in the network'); const r = rec.find(x => x.id === id); return { party_id: id, name: p.name, short: p.short, city: p.city, why: r?.why || [], status: 'new' }; }),
    ...own.map(o => ({ own: true, name: o.name, contact: o.contact, address: o.address, city: req.city, why: [{ en: 'your own factory' }], status: 'new' })),
  ];
  const id = rid('vt');
  run('INSERT INTO visits(id,user_id,mode,status,req,stops,services,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)', id, user.id, mode, 'scheduling', S(req), S(stops), '{}', now(), now());
  let v = schedule(get(id));
  const nDays = new Set(v.stops.filter(s => s.slot).map(s => s.slot.date)).size || 1;
  v = save(v, { stops: v.stops, services: { guide: guideFor(req, nDays) } });
  return visitView(save(v, { status: statusOf(v) }));
}
export const visitsOf = (user) => all('SELECT * FROM visits WHERE user_id=? ORDER BY created_at DESC LIMIT 30', user.id).map(row).map(v => ({ id: v.id, project_id: v.req.project_id || '', title: v.req.title || '', mode: v.mode, status: v.status, city: v.req.city, start: v.req.start, end: v.req.end, need: v.req.need, stops: v.stops.length, confirmed: v.stops.filter(s => s.status === 'confirmed').length, created_at: v.created_at }));

// On-site question list: general + a few per category
const Q_ALL = [
  { en: 'Monthly capacity? How far out is the production schedule booked?' },
  { en: 'How many key machines / lines? Which steps are outsourced?' },
  { en: 'Which markets and customer types do you serve? Can we see current production?' },
  { en: 'How do you do incoming, in-process and outgoing QC? Are there records?' },
  { en: 'Sample lead time and cost? Minimum first order?' },
  { en: 'Typical bulk lead time? What caused your last delay?' },
  { en: 'Usual payment terms? Can you issue invoices? Do you export directly?' },
  { en: 'Which certifications and audit reports do you hold? Can we have copies?' },
];
const Q_CAT = {
  electronics: [{ en: 'Is SMT in-house? Do you run burn-in tests?' }, { en: 'Whose name are the FCC / CE / UN38.3 reports under?' }],
  plush_toy: [{ en: 'Where do fabric and filling come from? EN71 / CPSIA tests?' }, { en: 'Are embroidery and cutting done in-house?' }],
  apparel: [{ en: 'Who sources fabric? How are shrinkage and colour fastness controlled?' }],
  vacuum_flask: [{ en: 'Proof of 304/316 steel? How are vacuum and insulation tested?' }],
  furniture: [{ en: 'How is wood moisture controlled? Do you run drop tests on packaging?' }],
};
export const questionsFor = (req) => {
  const c = req.category || guessCategory(req.need || '');
  const br = req.brief || [];
  const hand = br.filter(r => r.handoff).slice(0, 8).map(r => ({ en: `Left to the factory in your brief: ${r.en || r.label}. Ask them to answer on site.`, brief: true }));
  const check = br.filter(r => !r.handoff && r.value).slice(0, 6).map(r => ({ en: `Check against your brief: ${r.en || r.label} = ${r.value.slice(0, 60)}. Can they do it?`, brief: true }));
  return [...hand, ...check, ...Q_ALL, ...(Q_CAT[c] || Q_CAT[Object.keys(Q_CAT).find(k => (CAT_FAMILY[k] || []).includes(c))] || [])];
};

export function visitView(v) {
  const stops = v.stops.map((s, i) => ({ i, ...s, photos: (s.photos || []).map((f, k) => ({ k, name: f.name, url: `/api/visits/${v.id}/photo/${i}/${k}` })), path: undefined }));
  // Itinerary: by date and time; two stops on one day in different cities get a reminder to allow travel time
  const plan = stops.filter(s => s.status === 'confirmed' && s.slot).sort((a, b) => (a.slot.date + a.slot.start).localeCompare(b.slot.date + b.slot.start));
  const daysOut = []; for (const s of plan) { let d = daysOut.find(x => x.date === s.slot.date); if (!d) daysOut.push(d = { date: s.slot.date, weekday: wd(s.slot.date), stops: [] }); d.stops.push(s.i); }
  return { id: v.id, mode: v.mode, status: v.status, req: v.req, stops: stops.map(s => { delete s.path; return s; }), days: daysOut, services: v.services, questions: questionsFor(v.req), decisions: DEC, created_at: v.created_at, updated_at: v.updated_at };
}
export const getVisit = (user, id) => visitView(mine(user, id));
export function cancelVisit(user, id) { const v = mine(user, id); return visitView(save(v, { status: 'cancelled' })); }
export function finishVisit(user, id) { const v = mine(user, id); return visitView(save(v, { status: 'done' })); }

// On-site record: scores (1-5), notes, whether to proceed; written to the factory profile (network factories)
export function recordStop(user, id, i, b) {
  const v = mine(user, id), s = v.stops[Number(i)]; need(s, 'no_stop', 'No such factory', 404);
  const scores = Object.fromEntries(SCORE_KEYS.map(k => [k, Math.max(0, Math.min(5, Math.round(Number(b.scores?.[k]) || 0)))]).filter(([, x]) => x));
  s.record = { scores, notes: String(b.notes || '').slice(0, 1500), decision: DEC[b.decision] ? b.decision : (s.record?.decision || ''), reason: String(b.reason || '').slice(0, 300), at: now() };
  if (s.party_id) {
    const p = party(s.party_id);
    if (p) { const pr = p.profile || {}; pr.visit_log = [...(pr.visit_log || []).filter(x => !(x.visit === v.id)), { visit: v.id, date: s.slot?.date || '', mode: v.mode, scores, decision: s.record.decision, note: s.record.notes.slice(0, 300), at: now() }].slice(-20); run('UPDATE parties SET profile=? WHERE id=?', S(pr), p.id); }
  }
  return visitView(save(v, { stops: v.stops }));
}
export async function addPhoto(user, id, i, name, mime, buf) {
  const v = mine(user, id), s = v.stops[Number(i)]; need(s, 'no_stop', 'No such factory', 404);
  need((s.photos || []).length < 12, 'too_many', 'At most 12 photos per factory');
  need(buf.length > 0 && buf.length <= 15 * 1024 * 1024, 'too_big', 'Each photo can be at most 15 MB');
  need(/^image\//.test(mime || '') || /\.(jpe?g|png|webp|heic)$/i.test(name || ''), 'not_image', 'Photos only');
  const dir = path.join(DIR, v.id); fs.mkdirSync(dir, { recursive: true });
  const ext = (path.extname(name || '') || '.jpg').toLowerCase().replace(/[^.a-z0-9]/g, '');
  const p = path.join(dir, `${i}-${(s.photos || []).length}${ext}`); fs.writeFileSync(p, buf);
  s.photos = [...(s.photos || []), { name: String(name || 'photo').slice(-60), mime: mime || 'image/jpeg', size: buf.length, path: p }];
  return visitView(save(v, { stops: v.stops }));
}
export function photo(user, id, i, k) { const v = mine(user, id), f = v.stops[Number(i)]?.photos?.[Number(k)]; need(f && fs.existsSync(f.path), 'no_photo', null, 404); return f; }

// You like it: open a project whose first line says so (naming this factory); the agent asks for a quote and samples
export function inquire(user, id, i) {
  const v = mine(user, id), s = v.stops[Number(i)]; need(s, 'no_stop', 'No such factory', 404);
  if (s.project_id) return { project_id: s.project_id, existed: true };
  const rn = s.record?.notes ? s.record.notes.slice(0, 300) : '';
  const pj = v.req.project_id ? project(v.req.project_id) : null;
  if (pj) {   // From a project: back to the same project; a network factory is added to the main factory line's candidates (ticked by default); your agent writes the RFQ and you tap Send
    const line = mainLine(pj), sc = s.record?.scores || {}, vals = Object.values(sc), avg = vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1) : '';
    if (s.party_id && line) addCandidate(pj, line.id, s.party_id, { pros: [`You liked it on the visit${avg ? ` (${avg}/5)` : ''}`], note: 'You liked it on the factory visit' });
    const text = `I liked ${s.name} (${s.city || v.req.city}${avg ? `, ${avg}/5` : ''}) on the factory visit and want them to quote and sample against signed brief v${v.req.brief_v}.${rn ? ` Visit notes: ${rn}` : ''}`;
    say(pj.id, 'owner', text, { from_visit: { id: v.id, name: s.name, party_id: s.party_id || '' } });
    s.project_id = pj.id; save(v, { stops: v.stops });
    return { project_id: pj.id, text };
  }
  const note = rn;
  const text = `I visited ${s.name} (${s.city || v.req.city}) and want them to quote and make samples for: ${v.req.need}.${note ? ` Visit notes: ${note}` : ''}`;
  const p = newProject(user.id);
  saveProject(p.id, { title: `${v.req.need}`.slice(0, 30), lang: 'en' });
  say(p.id, 'owner', text, { from_visit: { id: v.id, name: s.name, party_id: s.party_id || '' } });
  s.project_id = p.id; save(v, { stops: v.stops });
  return { project_id: p.id, text };
}

// ── Coordinator (back office) ──
export const deskVisits = () => all('SELECT * FROM visits ORDER BY updated_at DESC LIMIT 100').map(row).map(v => ({ ...visitView(v), user: one('SELECT name, email FROM users WHERE id=?', v.user_id) || {} }));
export function deskStop(id, i, b) {
  const v = get(id); need(v, 'no_visit', 'No such visit', 404); const s = v.stops[Number(i)]; need(s, 'no_stop', 'No such factory', 404);
  if (b.status === 'confirmed') {
    need(/^\d{4}-\d{2}-\d{2}$/.test(b.date || '') && /^\d{1,2}:\d{2}$/.test(b.start || '') && /^\d{1,2}:\d{2}$/.test(b.end || ''), 'bad_slot', 'Write the date as 2026-12-08 and the time as 10:00');
    s.slot = { date: b.date, start: b.start, end: b.end }; s.status = 'confirmed'; s.by = 'staff';
  } else if (b.status === 'declined') { s.status = 'declined'; s.slot = null; }
  if (b.host != null) s.host = String(b.host).slice(0, 60);
  if (b.address != null) s.address = String(b.address).slice(0, 160);
  if (b.note != null) s.note = { en: String(b.note).slice(0, 300) };
  const n = save(v, { stops: v.stops });
  return visitView(save(n, { status: statusOf(n) }));
}
export function deskGuide(id, b) {
  const v = get(id); need(v, 'no_visit', 'No such visit', 404);
  const g = { ...(v.services.guide || {}), name: String(b.name || v.services.guide?.name || '').slice(0, 60), contact: String(b.contact || '').slice(0, 80), note: String(b.note || v.services.guide?.note || '').slice(0, 300), status: 'confirmed', demo: false };
  return visitView(save(v, { services: { ...v.services, guide: g } }));
}

// Routes (mounted by api.js)
export const VISIT_ROUTES = (json, raw, hooks = {}) => [
  ['GET', /^\/api\/visits\/options$/, async () => ({ cities: CITIES })],
  ['POST', /^\/api\/visits\/recommend$/, async (req, u, user) => { const b = await json(req); need(b.need, 'no_need', 'Say what you want to see'); return { items: recommend({ ...b, mode: b.mode === 'video' ? 'video' : 'onsite' }) }; }],
  ['GET', /^\/api\/visits$/, async (req, u, user) => ({ items: visitsOf(user) })],
  ['POST', /^\/api\/visits$/, async (req, u, user) => { const b = await json(req); need(b.project_id, 'brief_first', 'Factory visits start from a brief: open a project from Factory visit, sign off the brief, then tap "Plan factory visits" in the project'); return fromProject(user, String(b.project_id), b); }],
  ['POST', /^\/api\/projects\/(\w+)\/visit\/recommend$/, async (req, u, user, [pid]) => recommendFor(user, pid, await json(req))],
  ['POST', /^\/api\/projects\/(\w+)\/visit$/, async (req, u, user, [pid]) => fromProject(user, pid, await json(req))],
  ['GET', /^\/api\/visits\/(\w+)$/, async (req, u, user, [id]) => getVisit(user, id)],
  ['POST', /^\/api\/visits\/(\w+)\/(cancel|finish)$/, async (req, u, user, [id, act]) => act === 'cancel' ? cancelVisit(user, id) : finishVisit(user, id)],
  ['POST', /^\/api\/visits\/(\w+)\/stops\/(\d+)\/record$/, async (req, u, user, [id, i]) => recordStop(user, id, i, await json(req))],
  ['POST', /^\/api\/visits\/(\w+)\/stops\/(\d+)\/photo$/, async (req, u, user, [id, i]) => addPhoto(user, id, i, decodeURIComponent(String(req.headers['x-name'] || 'photo.jpg')), String(req.headers['content-type'] || ''), await raw(req))],
  ['POST', /^\/api\/visits\/(\w+)\/stops\/(\d+)\/inquire$/, async (req, u, user, [id, i]) => { const r = inquire(user, id, i); if (!r.existed) hooks.wake?.(r.project_id, { type: 'owner_message', text: r.text }); return r; }],
  ['GET', /^\/api\/visits\/(\w+)\/photo\/(\d+)\/(\d+)$/, async (req, u, user, [id, i, k]) => { const f = photo(user, id, i, k); return { stream: f.path, mime: f.mime || 'image/jpeg', name: f.name }; }],
];
