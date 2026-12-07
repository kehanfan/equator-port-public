// API. No sign-in: the first visit gives this browser an account (cookie); decided 2026-11-30: "no sign-in, one click".
import fs from 'node:fs';
import path from 'node:path';
import { langOf } from './store.js';
import { one, all, run, now, rid, token, J, S, Fail, need, ROOT, DATA } from './db.js';
import { project, newProject, saveProject, say, chatOf, traceOf, itemsOf, item, addItem, saveFile, kindOf, threadsOf, msgsOf, party, bump, liveOf } from './store.js';
import { approvalsOf, ordersOf, escrowOf, answerApproval, order, release, approval } from './money.js';
import { wakeBuyer, drawFor, startReading, isThinking, startSourcing } from './engine.js';
import { scoreOf, gateOf, funnelOf, keyOf, screenSummary } from './sourcing.js';
import { dealView, runMatch, setSelection, sendInquiries, enterDeal, reopenHeld, closeRoom, ownerSay, decideTerms, termsGet, sendDoc, signDoc, docGet, docHtml, ownerClause, ownerClauses, syncBrief, compileTerms } from './deal.js';
import { normalize, schemaOf, briefState, briefLeft, leftText, LABEL_I18N } from './fields.js';
import { review as reviewDraft } from './studio.js';
import { openTicket, ticketsOf, deskList, deskView, deskReply, deskClaim, deskToken, ROLES } from './desk.js';
import { publicCard, SERVICE_NAME, COMP } from './network.js';
import { translateFor, needsTr } from './translate.js';
import { fxView, CURRENCIES } from './fx.js';
import { GROUPS, TEMPLATES, fieldDefs, readiness } from './templates.js';
import { TITLES, settled, upgradeBrief } from './brains/buyer.js';
import { canDraw, IMAGE_LIMIT } from './images.js';
import { health, offline } from './llm.js';
import { ACCOUNT_ROUTES, accountView, runAs } from './accounts.js';   // Accounts: who you are / whose model / where data lives (three separate things)
import { SELLER_ROUTES } from './sellers.js';
import { PAY_ROUTES } from './payapi.js';
import { BENCH_ROUTES } from './bench.js';   // Workbench (added by the UI session, 12-04): /api/projects/:id/bench
import { VISIT_ROUTES, deskVisits, deskStop, deskGuide, visitsOfProject } from './visits.js';   // Factory visits (12-04)
import { SAMPLE_ROUTES, deskList as sampleDeskList, deskBid as sampleDeskBid, deskShip as sampleDeskShip, tendersOf } from './samples.js';
import { TRACKS } from './briefpack.js';
import { HUB_ROUTES } from './hub.js';   // Hub (12-04): every project in one place, answer the same thing once; separate from the project agent   // Which entry point a project came from: sample tender, factory visit (both start with the brief, 12-04)   // Sample tenders (12-04)
// Colleague testing (12-02): feedback box, test merchant generator, each tester's record in the back office
import { fbCreate, fbAddFile, fbMine, fbAll, fbSetStatus, fbFile, FB_STATUS } from './feedback.js';
import { makeMockSellers, mockList, MOCK_TYPES, MOCK_TRAITS } from './mockgen.js';
import { touchUser, testersList, testerDetail } from './testers.js';   // Payments, order file, My to-do, document center
import { payView } from './pay.js';
import { AUTH_ROUTES } from './auth.js';   // Sign-up / sign-in / sign-out / change password (one click in, as before)   // Seller sign-up, seller workspace, routes for sellers' own agents

// Front-end version: the latest modification time of files in web2 (3-second cache). Pages use it to tell whether they are stale
let BUILD = { at: 0, v: '' };
function buildId() {
  if (Date.now() - BUILD.at < 3000) return BUILD.v;
  let m = 0;
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'examples' || e.name === 'fonts') continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|css|html)$/.test(e.name)) m = Math.max(m, fs.statSync(p).mtimeMs); } };
  try { walk(path.join(ROOT, 'web2')); } catch { /* omitted if missing */ }
  BUILD = { at: Date.now(), v: m ? String(Math.round(m)) : '' };
  return BUILD.v;
}
export function send(res, status, body, headers = {}) {
  const isText = typeof body === 'string';
  res.writeHead(status, { 'content-type': isText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-build': buildId(), ...headers });
  res.end(isText ? body : JSON.stringify(body));
}
const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));

// Sign-in cookie name: on test / simulation servers (AGENT_DEV=1) it includes the port. Cookies are shared per host, not per port;
// 2026-12-01: twice a test server opened in the built-in browser signed the user out of 4350
const CK = process.env.AGENT_COOKIE || (process.env.AGENT_DEV === '1' ? 'eqa_' + (process.env.PORT || '4350') : 'eqa');
const CKD = CK.replace(/^eqa/, 'eqd');
function userOf(req, res) {
  const t = cookies(req)[CK];
  const s = t && one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?', t);
  if (s) { touchUser(s.id, req); return { user: s, headers: {}, token: t }; }
  const id = rid('u'), tk = token(24);
  const name = 'Owner ' + id.slice(-4).toUpperCase();
  run('INSERT INTO users(id,name,created_at) VALUES(?,?,?)', id, name, now());
  run('INSERT INTO sessions(token,user_id,created_at) VALUES(?,?,?)', tk, id, now());
  return { user: one('SELECT * FROM users WHERE id=?', id), token: tk, headers: { 'set-cookie': `${CK}=${tk}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${365 * 86400}` } };
}

async function json(req) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 2 << 20) throw new Fail('too_big', 'Too large', 413); chunks.push(c); }
  const s = Buffer.concat(chunks).toString('utf8');
  if (!s) return {};
  try { return JSON.parse(s); } catch { throw new Fail('bad_json'); }
}
async function raw(req) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 400 << 20) throw new Fail('too_big', 'File too large (max 400 MB)', 413); chunks.push(c); }
  return Buffer.concat(chunks);
}

function mine(user, id) { const p = project(id); need(p && p.user_id === user.id, 'no_project', 'No such project', 404); return p; }

const upgraded = new Set();
function view(p) {
  translateFor(p);
  // Briefs from before the redesign: tidied into standard terms in the background the first time they are opened (once)
  if (!upgraded.has(p.id) && Object.values(p.fields || {}).some(f => f.v === undefined && f.state !== 'na')) { upgraded.add(p.id); upgradeBrief(p.id); }
  const items = itemsOf(p.id);
  const t = TEMPLATES[p.category] || TEMPLATES.general;
  return {
    project: { ...p, category_name: t.name, tier: t.tier, busy: p.busy || (isThinking(p.id) ? 'think' : ''), live: (() => { const l = liveOf(p.id); return l ? { ...l, title: l.tool ? (TITLES[l.tool] || l.tool) : '', tool: l.tool ? (TITLES[l.tool] || l.tool) + (l.detail ? ' · ' + l.detail : '') : '' } : null; })(), groups: GROUPS, ready: readiness(p.category, p.fields, items.filter(settled)), score: scoreOf(p),
      labels: Object.fromEntries(Object.entries(fieldDefs(p.category)).map(([k, d]) => [k, { label: d.label, group: d.group, private: !!d.private }])),
      schema: Object.fromEntries(Object.keys(fieldDefs(p.category)).map(k => { const sc = schemaOf(k); return [k, { type: sc.type, unit: sc.unit, max: sc.max, detail: sc.detail, options: sc.options, l: { en: LABEL_I18N.en[k] } }]; })),
      brief: (() => { const b = briefState(p); b.left = briefLeft(p, b); delete b.hashes; delete b.lh; return b; })() },
    items: items.map(i => ({ id: i.id, kind: i.kind, author: i.author, name: i.name, text: i.text, url: i.url, status: i.status, reading: i.reading,
      meta: { order_id: i.meta.order_id, milestone: i.meta.milestone, party: i.meta.party, demo: i.meta.demo, draft: !!i.meta.draft, round: i.meta.round, group: i.meta.group, review: i.meta.review, note: i.meta.note, style: i.meta.style, poster: i.meta.poster, stl: !!i.meta.stl, spec: !!i.meta.json, preview: !!i.meta.preview, tris: i.meta.tris, size_mm: i.meta.size_mm, duration: i.meta.duration, pages: i.meta.pages, bbox: i.meta.bbox, title: i.meta.title, host: i.meta.host, style: i.meta.style, frames: (i.meta.frames || []).length, previews: (i.meta.previews || []).length } })),
    chat: chatOf(p.id),
    trace: traceOf(p.id).map(x => ({ ...x, title: TITLES[x.name] || x.name })),
    deal: (() => { try { return dealView(p); } catch (e) { console.error('[deal view]', e.message); return null; } })(),
    funnel: (() => { try { const ths = threadsOf(p.id).map(t => ({ ...t, party: party(t.party_id), msgs: msgsOf(t.id) })); return funnelOf(p, { approvals: approvalsOf(p.id), threads: ths, orders: ordersOf(p.id) }); } catch (e) { console.error('[funnel]', e.message); return []; } })(),
    // Every message on the negotiation page carries an English translation if needed (tr_wait while pending; the page says the translation is being made)
    threads: threadsOf(p.id).map(t => ({ ...t, party: publicCard(party(t.party_id)), msgs: msgsOf(t.id).map(m => { const need = needsTr(m.text, p.lang); return { ...m, tr: need ? m.tr[p.lang] || null : null, tr_wait: need && !m.tr[p.lang] }; }) })),
    approvals: approvalsOf(p.id).filter(a => a.status !== 'replaced'),
    orders: ordersOf(p.id).map(o => ({ ...o, party: party(o.party_id).short, pay: payView(o, p.lang) })),
    escrow: escrowOf(p.id),
    tickets: ticketsOf(p.id).map(t => ({ id: t.id, role: t.role, role_name: ROLES[t.role]?.en, need: t.need, status: t.status, staff: t.staff, created_at: t.created_at })), roles: ROLES,
    links: (() => { try { return { samples: tendersOf(p.id), visits: visitsOfProject(p.id) }; } catch (e) { console.error('[links]', e.message); return { samples: [], visits: [] }; } })(),
    can_draw: canDraw(), image_limit: IMAGE_LIMIT,
    fx: fxView(p.currency, [...threadsOf(p.id).map(t => t.offer?.currency), ...ordersOf(p.id).map(o => o.currency)]), currencies: CURRENCIES,
  };
}

const routes = [
  ['GET', /^\/api\/me$/, async (req, u, user) => meView(user)],
  ...AUTH_ROUTES(json, { CK, meView }),
  ['POST', /^\/api\/me\/name$/, async (req, u, user) => { const { name } = await json(req); run('UPDATE users SET name=? WHERE id=?', String(name || '').slice(0, 30) || user.name, user.id); return { ok: true }; }],
  ['POST', /^\/api\/memory\/forget$/, async (req, u, user) => { const { key } = await json(req); run('DELETE FROM memory WHERE user_id=? AND key=?', user.id, key); return { ok: true }; }],
  ['POST', /^\/api\/projects$/, async (req, u, user) => { const b = await json(req).catch(() => ({})); const p = newProject(user.id); if (TRACKS.includes(b?.track)) saveProject(p.id, { track: b.track }); if (process.env.AGENT_DEV === '1' && req.headers['x-sim-gate'] === 'off') saveProject(p.id, { sim_gate: 'off' }); return { id: p.id }; }],   // x-sim-gate: only on simulation servers, for the round-three control group

  ['GET', /^\/api\/projects\/(\w+)$/, async (req, u, user, [id]) => {
    let p = mine(user, id);
    const since = Number(u.searchParams.get('v') || 0);
    const t0 = Date.now();
    while (since && p.version === since && Date.now() - t0 < 20000 && !req.destroyed) { await new Promise(r => setTimeout(r, 300)); p = project(id); }
    return view(p);
  }],
  ['POST', /^\/api\/projects\/(\w+)\/say$/, async (req, u, user, [id]) => {
    const p = mine(user, id);
    const { text = '', answered = '', options = [], redo = 0 } = await json(req);
    const t = String(text).trim().slice(0, 4000);
    // Answers given by tapping an option record the question and its options, so a mistap can be changed under that message (12-03 beta)
    const ansMeta = answered ? { ans: { q: String(answered).slice(0, 300), options: (Array.isArray(options) ? options : []).slice(0, 8).map(o => String(o).slice(0, 80)) }, ...(redo ? { redo: 1 } : {}) } : {};
    if (t) { say(id, 'owner', t, ansMeta); if (!p.title) saveProject(id, { title: t.slice(0, 18) }); }
    // Tapping a question removes only that question; the others stay tappable; answers are recorded so the agent never asks again
    if (answered) { const ask = (p.asks || []).find(q => q.q === answered), prev = (p.answered || []).find(x => x.q === answered), a = (t.split(' → ').slice(1).join(' → ') || t).replace(/ \(changed: .*\)$/, ''); saveProject(id, { asks: (p.asks || []).filter(q => q.q !== answered), answered: [...(p.answered || []).filter(x => !(redo && x.q === answered)), { q: answered, a, ...(ask?.key || prev?.key ? { key: ask?.key || prev.key } : {}) }].slice(-40) }); }
    // Answers by tapping wait 2.5 s: owners often tap several in a row, merged into one wake-up
    wakeBuyer(id, { type: 'owner_message', text: redo ? `(They changed the answer above; go with the new one: change that brief item to the new answer, and say whether drafts made or messages sent based on the old answer should change too) ${t}` : t || '(The owner said nothing; they just uploaded files)' }, { owner: true, delay: answered ? 2500 : t ? 300 : 2500 });
    return { ok: true };
  }],
  ['POST', /^\/api\/projects\/(\w+)\/files$/, async (req, u, user, [id]) => {
    const pj = mine(user, id);
    // Files before any words: read them in English
    if (!pj.lang) saveProject(id, { lang: 'en' });
    const name = decodeURIComponent(String(req.headers['x-name'] || 'file'));
    const buf = await raw(req);
    need(buf.length, 'empty', 'The file is empty');
    const f = saveFile(id, name, buf);
    const it = addItem(id, { kind: kindOf(name), author: 'owner', name: f.name, path: f.path, mime: f.mime, size: f.size });
    say(id, 'owner', '📎 ' + f.name, { files: [it.id], upload: true });
    startReading(it);
    return { item: { id: it.id, kind: it.kind, name: it.name } };
  }],
  ['POST', /^\/api\/projects\/(\w+)\/link$/, async (req, u, user, [id]) => {
    mine(user, id);
    const { url } = await json(req);
    need(/^https?:\/\//.test(url || ''), 'bad_url', 'The link must start with http');
    const it = addItem(id, { kind: 'link', url: String(url).slice(0, 1000), name: String(url).slice(0, 120) });
    startReading(it);
    return { ok: true };
  }],
  ['POST', /^\/api\/projects\/(\w+)\/note$/, async (req, u, user, [id]) => {
    mine(user, id);
    const { text } = await json(req);
    need(String(text || '').trim(), 'empty', 'Write something');
    addItem(id, { kind: 'note', name: 'Text', text: String(text).slice(0, 8000), status: 'read' });
    wakeBuyer(id, { type: 'materials_read', item: 'A note' }, { delay: 800 });
    return { ok: true };
  }],
  ['POST', /^\/api\/projects\/(\w+)\/item\/(\w+)\/delete$/, async (req, u, user, [id, iid]) => { mine(user, id); run('DELETE FROM items WHERE id=? AND project_id=?', iid, id); bump(id); return { ok: true }; }],
  // The owner edits one brief item (in its format): an edit counts as their confirmation and locks it; the agent can only suggest
  ['POST', /^\/api\/projects\/(\w+)\/field$/, async (req, u, user, [id]) => {
    const p = mine(user, id);
    const { key, value, details } = await json(req);
    const k = String(key || '').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40);
    const def = fieldDefs(p.category)[k];
    need(def, 'no_key', 'No such item');
    const items = itemsOf(id);
    const na = value === '__na__';
    const n = na ? { ok: true, v: null, value: '' } : normalize(k, value, items);
    need(n.ok, 'bad_value', n.err);
    const dets = (details || []).slice(0, 12).map(d => { const dn = normalize(k, d.value, items); need(dn.ok, 'bad_value', `${d.label}: ${dn.err}`); return { label: String(d.label || '').slice(0, 20), value: dn.value, v: dn.v, confirmed: true }; });
    const prev = p.fields[k] || {};
    const fields = { ...p.fields, [k]: { ...prev, key: k, label: def.label, group: def.group, value: n.value, v: n.v, state: na ? 'na' : 'known', src: 'user', to: '', details: details ? dets : (prev.details || []).map(d => ({ ...d, confirmed: true })),
      why: { basis: [{ from: 'said', quote: ' (you filled this in on the brief)', ok: true }], logic: '' }, confirmed: true, locked: true, proposal: undefined, private: !!def.private, at: now() } };
    saveProject(id, { fields });
    return { ok: true, value: n.value };
  }],
  // Tick to confirm: one item / one group / all (sub-items included)
  ['POST', /^\/api\/projects\/(\w+)\/confirm$/, async (req, u, user, [id]) => {
    const p = mine(user, id);
    const { keys = [], group = '', all: everything = false, lines = [] } = await json(req);
    const fields = { ...p.fields };
    let n = 0;
    for (const f of Object.values(fields)) {
      if (!(everything || keys.includes(f.key) || (group && f.group === group))) continue;
      if (f.proposal && !keys.includes(f.key)) continue;              // Items with a pending suggestion must be decided one by one
      fields[f.key] = { ...f, confirmed: true, locked: true, details: (f.details || []).map(d => ({ ...d, confirmed: true })) }; n++;
    }
    const ls = (p.lines || []).map(l => (everything || lines.includes(l.id)) && l.status !== 'confirmed' ? (n++, { ...l, status: 'confirmed' }) : l);
    saveProject(id, { fields, lines: ls });
    return { ok: true, confirmed: n };
  }],
  // The agent suggested a change to an item they confirmed: use it / keep it
  ['POST', /^\/api\/projects\/(\w+)\/proposal$/, async (req, u, user, [id]) => {
    const p = mine(user, id);
    const { key, accept, line } = await json(req);
    if (line) {
      const ls = (p.lines || []).map(l => l.id !== line || !l.proposal ? l : accept ? { ...l, ...l.proposal, id: l.id, status: 'confirmed', proposal: undefined } : { ...l, proposal: undefined });
      saveProject(id, { lines: ls });
      return { ok: true };
    }
    const f = p.fields[key]; need(f?.proposal, 'no_proposal', 'No such suggestion');
    const fields = { ...p.fields, [key]: accept ? { ...f, ...f.proposal, confirmed: true, locked: true, details: (f.proposal.details || []).map(d => ({ ...d, confirmed: true })), proposal: undefined, at: now() } : { ...f, proposal: undefined } };
    saveProject(id, { fields });
    say(id, 'owner', `${accept ? 'Accepted suggestion' : 'Kept as is'}: ${f.label}${accept ? ' -> ' + f.proposal.value : ''}`);
    wakeBuyer(id, { type: 'owner_message', text: `${f.label}: ${accept ? 'your suggestion was accepted' : 'your suggestion was not accepted; it stays as it was'}` }, { owner: true, delay: 1500 });
    return { ok: true };
  }],
  // Items to buy: confirm / edit / delete / add
  ['POST', /^\/api\/projects\/(\w+)\/lines$/, async (req, u, user, [id]) => {
    const p = mine(user, id);
    const { op, id: lid, title, qty, kind } = await json(req);
    let ls = [...(p.lines || [])];
    if (op === 'delete') ls = ls.filter(l => l.id !== lid);
    else if (op === 'confirm') ls = ls.map(l => l.id === lid ? { ...l, status: 'confirmed' } : l);
    else if (op === 'edit' || op === 'add') {
      need(String(title || '').trim() && String(title).length <= 30, 'bad_title', 'Keep the name short (up to 60 characters)');
      const q = normalize('quantity', qty ?? '1'); need(q.ok, 'bad_qty', q.err);
      const rec = { title: String(title).trim(), qty: q.v.n, unit: q.v.unit, kind: ['goods', 'sample', 'service'].includes(kind) ? kind : 'goods', status: 'confirmed' };
      if (op === 'add') ls.push({ id: 'l' + (Math.max(0, ...ls.map(l => Number(String(l.id).slice(1)) || 0)) + 1), why: '', ...rec });
      else ls = ls.map(l => l.id === lid ? { ...l, ...rec, proposal: undefined } : l);
    } else need(false, 'bad_op');
    saveProject(id, { lines: ls });
    return { ok: true };
  }],
  // Sign-off: only when every item, sub-item and purchase item is ticked; formal RFQs use only the signed-off version
  ['POST', /^\/api\/projects\/(\w+)\/signoff$/, async (req, u, user, [id]) => {
    const p = mine(user, id);
    const st = briefState(p);
    need(!st.no_lines, 'no_lines', 'No purchase items yet: what to buy has not been listed (your agent lists a main factory line by industry practice; once you confirm it you can sign off)');
    need(st.can_signoff, 'not_ready', (() => { const lf = briefLeft(p, st); return lf.length ? `${lf.length} items still open: ${leftText(lf)}` : 'Nothing changed; no need to sign off again'; })());
    const v = (p.signoff?.v || 0) + 1;
    saveProject(id, { signoff: { v, at: now(), fields: st.hashes, lines: st.lh } });
    const nx = p.track === 'samples' ? 'Next: tap "Start a sample tender" to have matching factories quote samples against this version.' : p.track === 'visit' ? 'Next: tap "Plan factory visits" to get factories on one route suggested from this version.' : 'Formal RFQs will be sent from this version.';
    say(id, 'system', `Brief signed off as v${v}: ${st.total} items and ${(p.lines || []).length} purchase items, all confirmed by you. ${nx}`);
    wakeBuyer(id, { type: 'owner_message', text: `The owner signed off the brief as v${v}${p.track ? ` (this project came from the ${p.track === 'samples' ? 'Sample tender' : 'Factory visit'} entry: the page has a button and only their tap sends anything; do not match or send RFQs yourself)` : ''}` }, { owner: true, delay: 1000 });
    return { ok: true, v };
  }],
  // The owner picks the currency to see prices in (the agent no longer changes it); buyers in China can set the invoice too
  ['POST', /^\/api\/projects\/(\w+)\/currency$/, async (req, u, user, [id]) => {
    mine(user, id);
    const { currency, vat } = await json(req);
    need(CURRENCIES.includes(currency), 'bad_currency', 'Unknown currency');
    saveProject(id, { currency, cur_lock: 1, ...(['special', 'normal', 'none'].includes(vat) ? { vat } : {}) });
    return { ok: true };
  }],
  ['POST', /^\/api\/projects\/(\w+)\/track$/, async (req, u, user, [id]) => { mine(user, id); const { track = '' } = await json(req); need(!track || TRACKS.includes(track), 'bad_track'); saveProject(id, { track }); return { ok: true, track }; }],
  ['POST', /^\/api\/projects\/(\w+)\/title$/, async (req, u, user, [id]) => { mine(user, id); const { title } = await json(req); saveProject(id, { title: String(title || '').slice(0, 40) }); return { ok: true }; }],
  ['POST', /^\/api\/projects\/(\w+)\/draw$/, async (req, u, user, [id]) => {
    const p = mine(user, id);
    const { style = 'render', prompt } = await json(req);
    drawFor(id, { style, prompt: prompt || `${p.title}: ${p.summary}` });
    return { ok: true };
  }],
  // Reviewing a draft: use this (joins the materials) / change it (say what) / no
  ['POST', /^\/api\/projects\/(\w+)\/items\/(\w+)\/review$/, async (req, u, user, [id, iid]) => {
    mine(user, id);
    const { action, note = '' } = await json(req);
    need(['accept', 'revise', 'reject'].includes(action), 'bad_action');
    if (action === 'revise') need(String(note).trim(), 'empty', 'Say what to change');
    const it = reviewDraft(id, iid, action, note);
    const T = { accept: `Use this: ${it.name}`, revise: `${it.name}, change: ${String(note).trim()}`, reject: `${it.name}, not wanted${note ? ': ' + note : ''}` }[action];
    say(id, 'owner', T, { review: iid, action });
    wakeBuyer(id, { type: 'draft_review', item_id: iid, name: it.name, action, note }, { owner: true, delay: 500 });
    return { ok: true };
  }],
  // Ask a person: the owner opens a ticket
  ['POST', /^\/api\/projects\/(\w+)\/human$/, async (req, u, user, [id]) => {
    const p = mine(user, id);
    const { role, need: what } = await json(req);
    const t = openTicket(p, { role, need: what });
    wakeBuyer(id, { type: 'owner_message', text: `The owner asked a person (${ROLES[t.role].en}): ${String(what || '').slice(0, 200)}. Wait for the person's answer and do not duplicate the work; you can prepare the material they will need` }, { owner: true, delay: 1500 });
    return { ok: true, ticket: t.id };
  }],
  // Decisions
  ['POST', /^\/api\/approvals\/(\w+)$/, async (req, u, user, [id]) => {
    const { index, note } = await json(req);
    const r = answerApproval(user.id, id, Number(index), note);
    if (r.human) { const pj = project(r.approval.project_id); openTicket(pj, { ...r.human, from_agent: true }); }
    if (r.source) { const sent = startSourcing(r.approval.project_id, r.source); r.result = (r.result ? r.result + ' ' : '') + (r.source.mode === 'rough' ? 'Rough price check' : 'Formal RFQ') + ` sent to ${sent.join(', ')}.`; const ap_ = approval(id); const k_ = ap_?.meta?.key || keyOf(r.source.line_id, r.source.service); const ths_ = threadsOf(r.approval.project_id).filter(t => keyOf(t.line_id, t.service) === k_ && (r.source.party_ids || []).includes(t.party_id)); say(r.approval.project_id, 'system', r.result + (ap_?.meta?.screen ? '.' + screenSummary(project(r.approval.project_id), ap_.meta.screen) : ''), { sourcing: { key: k_, mode: r.source.mode, approval_id: id, thread_ids: ths_.map(t => t.id) } }); }
    wakeBuyer(r.approval.project_id, { type: 'approval', title: r.approval.title, answer: r.approval.answer, note: r.approval.note, result: r.result }, { owner: true, delay: 300 });
    return r;
  }],
  // Release from Orders and money directly (after "Hold for now", release here once the goods arrive)
  ['POST', /^\/api\/orders\/(\w+)\/release$/, async (req, u, user, [id]) => {
    const { milestone } = await json(req);
    const o = order(id); need(o, 'no_order', null, 404);
    const r = release(id, milestone == null ? null : Number(milestone), user.id);
    run(`UPDATE approvals SET status='answered', answer='Released from the order', answered_at=? WHERE project_id=? AND status='open' AND kind='release' AND title LIKE ?`, now(), o.project_id, o.number + '%');
    say(o.project_id, 'system', r);
    wakeBuyer(o.project_id, { type: 'approval', title: `${o.number} release`, answer: 'The owner confirmed the release in the order', result: r }, { owner: true, delay: 500 });
    return { result: r };
  }],
  // Files and previews
  ['GET', /^\/api\/file\/(\w+)$/, async (req, u, user, [iid]) => {
    const it = item(iid); need(it && it.path, 'no_file', null, 404); mine(user, it.project_id);
    if (u.searchParams.get('f') === 'stl' && it.meta.stl) return { stream: it.meta.stl, mime: 'model/stl', name: path.basename(it.meta.stl), download: true };   // STL of a 3D draft
    if (u.searchParams.get('f') === 'preview' && it.meta.preview && fs.existsSync(it.meta.preview)) return { stream: it.meta.preview, mime: 'model/gltf-binary', name: 'preview.glb' };   // Lightweight 3D preview
    const ext = path.extname(it.path);
    if (it.kind === 'image' && !/\.(png|jpe?g|webp|gif|svg)$/i.test(it.path) && u.searchParams.get('dl') !== '1' && it.meta.previews?.[0] && fs.existsSync(it.meta.previews[0])) return { stream: it.meta.previews[0], mime: 'image/jpeg', name: path.basename(it.name, ext) + '.jpg' };
    return { stream: it.path, mime: it.mime || 'application/octet-stream', name: it.name + (path.extname(it.name) ? '' : ext), download: u.searchParams.get('dl') === '1' };
  }],
  ['GET', /^\/api\/view\/(\w+)\/(\d+)$/, async (req, u, user, [iid, n]) => {
    const it = item(iid); need(it && it.path, 'no_item', null, 404); mine(user, it.project_id);
    // Spec sheet preview images are stored in meta.previews (12-02 UI test: spec sheet preview 404)
    const pv = Array.isArray(it.meta?.previews) ? it.meta.previews[Number(n)] : null;
    const pvOk = pv && path.resolve(pv).startsWith(path.resolve(DATA)) && fs.existsSync(pv);
    const p = pvOk ? pv : path.join(path.dirname(it.path), iid + '-views', it.kind === 'pdf' ? `p${n}.png` : `f${n}.jpg`);
    need(fs.existsSync(p), 'no_view', null, 404);
    return { stream: p, mime: it.kind === 'pdf' ? 'image/png' : 'image/jpeg', name: path.basename(p) };
  }],
  ['POST', /^\/api\/ux$/, async (req, u, user) => {
    const evs = await json(req); if (!Array.isArray(evs)) return { ok: true };
    for (const e of evs.slice(0, 200)) { const { t, type, pid, stage, m, w, label, sel, ...rest } = e || {}; run('INSERT INTO ux_events(user_id,project_id,t,type,stage,m,w,label,sel,data,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', user.id, String(pid || '').slice(0, 20), Number(t) || now(), String(type || '').slice(0, 20), String(stage || '').slice(0, 20), String(m || '').slice(0, 10), Number(w) || 0, String(label || '').slice(0, 300), String(sel || '').slice(0, 120), S(rest), now()); }
    return { ok: true };
  }],
  // ── The deal flow from the video (deal.js): tick -> send RFQs -> enter the Deal Room -> owners talk -> update progress -> approve terms -> send and sign the PO / sign the PI ──
  ['POST', /^\/api\/projects\/(\w+)\/match$/, async (req, u, user, [id]) => { const pj = mine(user, id); const { key } = await json(req); return runMatch(pj, String(key || '')); }],
  ['POST', /^\/api\/projects\/(\w+)\/match\/select$/, async (req, u, user, [id]) => { const pj = mine(user, id); const { key, party_ids = [] } = await json(req); return setSelection(pj, String(key || ''), party_ids); }],
  ['POST', /^\/api\/projects\/(\w+)\/match\/send$/, async (req, u, user, [id]) => {
    const pj = mine(user, id); const { key, party_ids } = await json(req);
    if (Array.isArray(party_ids)) setSelection(pj, String(key || ''), party_ids);
    const r = sendInquiries(project(id), String(key || ''));
    wakeBuyer(id, { type: 'owner_message', text: `The owner ticked ${r.opened.length} suppliers and the platform sent RFQs (one inquiry room each): ${r.opened.map(o => o.party).join(', ')}. Wait for their replies and check the alignment checklist` }, { owner: true, delay: 2500 });
    return r;
  }],
  ['POST', /^\/api\/projects\/(\w+)\/deal\/enter$/, async (req, u, user, [id]) => { const pj = mine(user, id); const { key, thread_ids = [] } = await json(req); return enterDeal(pj, String(key || ''), thread_ids); }],
  ['POST', /^\/api\/projects\/(\w+)\/rooms\/(\w+)\/(say|reopen|close|progress)$/, async (req, u, user, [id, tid, act]) => {
    const pj = mine(user, id); const b = await json(req);
    if (act === 'say') return ownerSay(pj, tid, b.text);
    if (act === 'reopen') return reopenHeld(pj, tid);
    if (act === 'close') return closeRoom(pj, tid, b.reason);
    // Update progress: the platform makes a new version straight from the living contract (only items both owners settled), then wakes your agent to tell the owner what is still missing
    const tm = compileTerms(tid);
    if (!tm.same_as_open) wakeBuyer(id, { type: 'terms_proposed', thread_id: tid, version: tm.version, pending: tm.pending, text: `The owner tapped "Update progress" and the platform made terms version ${tm.version} (${tm.items.length} items settled by both owners)${tm.pending.length ? '; still under negotiation: ' + tm.pending.join(', ') : ''}. Tell them in a sentence or two what is still missing and how you suggest settling it` }, { owner: true, delay: 1500 });
    return { ok: true, version: tm.version, pending: tm.pending };
  }],
  ['POST', /^\/api\/projects\/(\w+)\/rooms\/(\w+)\/clauses$/, async (req, u, user, [id, tid]) => { const pj = mine(user, id); const { keys = [] } = await json(req); return ownerClauses(pj, tid, keys); }],
  ['POST', /^\/api\/projects\/(\w+)\/rooms\/(\w+)\/clause$/, async (req, u, user, [id, tid]) => { const pj = mine(user, id); const { key, action, value } = await json(req); return ownerClause(pj, tid, String(key || ''), { action, value }); }],
  ['POST', /^\/api\/projects\/(\w+)\/terms\/(\w+)$/, async (req, u, user, [id, tmid]) => { mine(user, id); const tm = termsGet(tmid); need(tm && threadsOf(id).some(t => t.id === tm.thread_id), 'no_terms', null, 404); const { decision = 'accept', note = '' } = await json(req); return decideTerms(tmid, 'buyer', decision, { name: user.name, note }); }],
  ['POST', /^\/api\/projects\/(\w+)\/docs\/(\w+)\/(send|sign)$/, async (req, u, user, [id, did, act]) => {
    mine(user, id); const d = docGet(did); need(d && d.project_id === id, 'no_doc', null, 404);
    const { name } = await json(req); const who = String(name || user.name || '').trim();
    return act === 'send' ? sendDoc(did, 'buyer', who) : signDoc(did, 'buyer', who);
  }],
  ['GET', /^\/api\/docs\/(\w+)\/pdf$/, async (req, u, user, [did]) => {
    const d = docGet(did); need(d, 'no_doc', null, 404); mine(user, d.project_id);
    if (d.pdf && fs.existsSync(d.pdf)) return { stream: d.pdf, mime: 'application/pdf', name: `${d.number}-v${d.version}.pdf` };
    const html = path.join(DATA, 'docs', `${d.number}-v${d.version}.html`);   // When the server cannot make a PDF, serve the web version (12-02 deployment)
    if (!fs.existsSync(html)) { fs.mkdirSync(path.dirname(html), { recursive: true }); fs.writeFileSync(html, docHtml(d)); }
    return { stream: html, mime: 'text/html; charset=utf-8', name: `${d.number}-v${d.version}.html` };
  }],
  // Who is in the network (public profiles)
  ['GET', /^\/api\/network$/, async () => all(`SELECT id FROM parties WHERE NOT ${COMP} ORDER BY kind, city`).map(r => publicCard(party(r.id)))],
  // Account and model (accounts.js)
  ...ACCOUNT_ROUTES(json, { wakeBuyer }),
  // Seller sign-up and seller workspace (sellers.js)
  ...SELLER_ROUTES(json, { wakeBuyer }),
  ...PAY_ROUTES(json, { wake: (pid, ev) => wakeBuyer(pid, ev, { owner: true, delay: 500 }) }),
  ...BENCH_ROUTES(json),
  ...VISIT_ROUTES(json, raw, { wake: (pid, ev) => wakeBuyer(pid, ev, { owner: true, delay: 300 }) }),
  ...SAMPLE_ROUTES(json, raw, { wake: (pid, ev) => wakeBuyer(pid, ev, { owner: true, delay: 300 }) }),
  ...HUB_ROUTES(json, { wake: (pid, ev) => wakeBuyer(pid, ev, { owner: true, delay: 300 }) }),
  // Feedback: receive only; the sender sees what they sent and our status
  ['POST', /^\/api\/feedback$/, async (req, u, user) => fbCreate(user, await json(req))],
  ['POST', /^\/api\/feedback\/(\w+)\/file$/, async (req, u, user, [id]) => fbAddFile(user, id, decodeURIComponent(String(req.headers['x-name'] || 'file')), String(req.headers['content-type'] || ''), req)],
  ['GET', /^\/api\/feedback\/mine$/, async (req, u, user) => ({ items: fbMine(user), status: FB_STATUS })],
  ['GET', /^\/api\/feedback\/(\w+)\/file\/(\d+)$/, async (req, u, user, [id, k]) => { const x = fbFile(id, k, user); return { stream: x.path, mime: x.mime || 'application/octet-stream', name: x.name }; }],
  // Generate test merchants: added to the network; with a project open, say so in the chat and wake the agent to search again
  ['GET', /^\/api\/test\/mock-sellers$/, async (req, u, user) => ({ items: mockList(user), types: MOCK_TYPES, traits: MOCK_TRAITS, categories: Object.fromEntries(Object.entries(TEMPLATES).map(([k, v]) => [k, v.name])), services: SERVICE_NAME })],
  ['POST', /^\/api\/test\/mock-sellers$/, async (req, u, user) => {
    const r = await makeMockSellers(user, await json(req));
    if (r.project_id && r.made.length) {
      const names = r.made.map(x => x.short).join(', ');
      say(r.project_id, 'system', `Platform: ${r.made.length} test merchants were added to the network: ${names}. Your agent will search again.`, { mock: true });
      wakeBuyer(r.project_id, { type: 'network_update', text: `${r.made.length} test merchants were added to the network: ${names}. Run search_network / matching again; recommend the matching ones for them to tick as usual (if the brief is not signed off yet, remind them to sign it off first)` }, { owner: true, delay: 800 });
    }
    return r;
  }],
];

// Watching how it is used (2026-12-02: "watch how I use the product, see where I hesitate and where it breaks, analyse and fix it yourself"): records actions only, never typed text; tools/ux-watch.mjs picks out friction points
run(`CREATE TABLE IF NOT EXISTS ux_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, project_id TEXT, t INTEGER, type TEXT, stage TEXT, m TEXT, w INTEGER, label TEXT, sel TEXT, data TEXT, created_at INTEGER)`);
const deskOk = (req) => cookies(req)[CKD] === deskToken;
async function deskRoute(req, res, u) {
  const m = u.pathname.match(/^\/api\/desk\/(.*)$/);
  if (!deskOk(req)) return send(res, 403, { error: 'desk', message: 'Wrong staff desk code' });
  const path_ = m[1]; let mm0;
  try {
    if (req.method === 'GET' && path_ === 'tickets') return send(res, 200, deskList());
    // Back office: each tester's record, feedback inbox, test merchants
    if (req.method === 'GET' && path_ === 'testers') return send(res, 200, { items: testersList() });
    if (req.method === 'GET' && (mm0 = path_.match(/^testers\/(\w+)$/))) return send(res, 200, testerDetail(mm0[1]) || { error: 'no_user' });
    if (req.method === 'GET' && path_ === 'feedback') return send(res, 200, { items: fbAll(), status: FB_STATUS });
    if (req.method === 'POST' && (mm0 = path_.match(/^feedback\/(\w+)$/))) return send(res, 200, fbSetStatus(mm0[1], await json(req)));
    if (req.method === 'GET' && (mm0 = path_.match(/^feedback\/(\w+)\/file\/(\d+)$/))) { const x = fbFile(mm0[1], mm0[2]); res.writeHead(200, { 'content-type': x.mime || 'application/octet-stream', 'cache-control': 'private, max-age=600' }); return fs.createReadStream(x.path).pipe(res); }
    if (req.method === 'GET' && path_ === 'mock') return send(res, 200, { items: all(`SELECT id, kind, name, short, city, created_at FROM parties WHERE id LIKE 'pt_mk%' ORDER BY created_at DESC LIMIT 200`) });
    // Factory visits: a coordinator confirms factories the buyer brought and arranges interpreter and car
    if (req.method === 'GET' && path_ === 'visits') return send(res, 200, { items: deskVisits() });
    if (req.method === 'POST' && (mm0 = path_.match(/^visits\/(\w+)\/stops\/(\d+)$/))) return send(res, 200, deskStop(mm0[1], mm0[2], await json(req)));
    if (req.method === 'POST' && (mm0 = path_.match(/^visits\/(\w+)\/guide$/))) return send(res, 200, deskGuide(mm0[1], await json(req)));
    // Sample tenders: fill in quotes for factories the buyer brought; add tracking numbers after real factories ship
    if (req.method === 'GET' && path_ === 'samples') return send(res, 200, { items: sampleDeskList() });
    if (req.method === 'POST' && (mm0 = path_.match(/^samples\/(\w+)\/bids\/(\d+)\/(bid|ship)$/))) return send(res, 200, (mm0[3] === 'bid' ? sampleDeskBid : sampleDeskShip)(mm0[1], mm0[2], await json(req)));
    let mm;
    if (req.method === 'GET' && (mm = path_.match(/^tickets\/(\w+)$/))) return send(res, 200, deskView(mm[1]));
    if (req.method === 'POST' && (mm = path_.match(/^tickets\/(\w+)\/claim$/))) { const b = await json(req); return send(res, 200, deskClaim(mm[1], b.staff)); }
    if (req.method === 'POST' && (mm = path_.match(/^tickets\/(\w+)\/reply$/))) {
      let r;
      if (req.headers['x-name']) { const buf = await raw(req); r = deskReply(mm[1], { text: decodeURIComponent(String(req.headers['x-text'] || '')), staff: decodeURIComponent(String(req.headers['x-staff'] || '')) }, { name: decodeURIComponent(String(req.headers['x-name'])), buf }); }
      else r = deskReply(mm[1], await json(req));
      const t = deskView(mm[1]).ticket;
      wakeBuyer(r.project_id, { type: 'staff_reply', role: ROLES[t.role].en, staff: t.staff, text: 'A person replied (see the chat)' }, { delay: 1500 });
      return send(res, 200, r);
    }
    // New factories added to the network (Equator staff tap it at the desk): a platform line in the chat and this order's agent is woken to search again (2026-12-02 stele order: "nobody in the network can take it")
    if (req.method === 'POST' && (mm = path_.match(/^projects\/(\w+)\/network-update$/))) {
      const pj = project(mm[1]); need(pj, 'no_project', 'No such order', 404);
      const b = await json(req), hours = Math.min(72, Number(b.hours) || 24);
      const fresh = all(`SELECT id, short, kind FROM parties WHERE created_at > ? AND id NOT LIKE 'pt_hq%' ORDER BY created_at`, Date.now() - hours * 3600e3);
      need(fresh.length, 'nothing_new', `No new factories or service providers were added to the network in the last ${hours} hours`);
      const names = fresh.map(x => x.short).join(', ');
      say(pj.id, 'system', { en: `Platform: ${fresh.length} new factories and service providers joined the network (test data): ${names}. Your agent will search again.` }[pj.lang] || `Platform: ${fresh.length} added to the network (test data): ${names}.`, { network_update: true });
      wakeBuyer(pj.id, { type: 'network_update', text: `${fresh.length} added to the network: ${names}. For the items where nobody could take it before, run search_network again; pick the matching ones and show a "Start sourcing?" card (propose_sourcing) per readiness for the owner to decide`, parties: fresh.map(x => x.id) }, { owner: true, delay: 800 });
      return send(res, 200, { ok: true, parties: fresh.length, names });
    }
    if (req.method === 'GET' && (mm = path_.match(/^file\/(\w+)$/))) { const it = item(mm[1]); need(it && it.path, 'no_file', null, 404); res.writeHead(200, { 'content-type': it.mime || 'application/octet-stream', 'cache-control': 'private, max-age=600' }); return fs.createReadStream((it.meta.previews?.[0] && fs.existsSync(it.meta.previews[0]) && u.searchParams.get('pv')) ? it.meta.previews[0] : it.path).pipe(res); }
    return send(res, 404, { error: 'not_found' });
  } catch (e) { if (e instanceof Fail) return send(res, e.status, { error: e.code, message: e.message }); console.error('[desk]', e); return send(res, 500, { error: 'server_error' }); }
}

export async function handle(req, res, u) {
  // Staff desk (Equator people): /desk?t=code sets a cookie; routes under /api/desk/...
  if (u.pathname === '/desk') {
    const t = u.searchParams.get('t');
    if (t && t === deskToken) { res.writeHead(302, { location: '/desk', 'set-cookie': `${CKD}=${encodeURIComponent(t)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}` }); return res.end(); }
    if (!deskOk(req)) return send(res, 403, 'The staff desk needs its code: open it with the link printed at start-up (the code is in data/desk.token)');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); return fs.createReadStream(path.join(ROOT, 'web', 'desk.html')).pipe(res);
  }
  // Back office (tester records + feedback + test merchants): same code as the staff desk
  if (u.pathname === '/desk/admin') {
    if (!deskOk(req)) return send(res, 403, 'The back office needs a code: open the staff desk link (/desk?t=code) once first');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); return fs.createReadStream(path.join(ROOT, 'web', 'admin.html')).pipe(res);
  }
  if (u.pathname.startsWith('/api/desk/')) return deskRoute(req, res, u);
  // For tests: after a simulated buyer finishes, open their project in a browser with their account for screenshots. Only exists when started with AGENT_DEV=1 (sim server)
  if (process.env.AGENT_DEV === '1' && u.pathname === '/api/dev/as') {
    const tk = String(u.searchParams.get('token') || ''), to = String(u.searchParams.get('to') || '/').replace(/[^\w/]/g, '');
    res.writeHead(302, { location: to || '/', 'set-cookie': `${CK}=${encodeURIComponent(tk)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400` });
    return res.end();
  }
  let ctx;
  try {
    ctx = userOf(req, res);
    for (const [m, re, fn] of routes) {
      const mm = req.method === m && u.pathname.match(re);
      if (!mm) continue;
      const out = await runAs(ctx.user.id, () => fn(req, u, ctx.user, mm.slice(1), ctx));
      // Sign-up / sign-in / sign-out: the route has to swap cookies
      if (out && typeof out === 'object' && out.__set_cookie) { ctx.headers = { ...ctx.headers, 'set-cookie': out.__set_cookie }; delete out.__set_cookie; }   // Model calls in this request (translation, tidying the brief) count against this person
      // The brief changed (edited / ticked / suggestion accepted / purchase items / currency): in every room still negotiating, the buyer's column of the contract follows and that item reopens (deal.syncBrief)
      { const bm = req.method === 'POST' && u.pathname.match(/^\/api\/projects\/(\w+)\/(field|confirm|proposal|lines|currency)$/); if (bm) { try { const pj_ = project(bm[1]); if (pj_) syncBrief(pj_); } catch (e) { console.error('[syncBrief]', e.message); } } }
      if (out?.stream) {
        res.writeHead(200, { 'content-type': out.mime, 'content-disposition': `${out.download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(out.name)}`, 'cache-control': 'private, max-age=3600', ...ctx.headers });
        return fs.createReadStream(out.stream).pipe(res);
      }
      return send(res, 200, out ?? { ok: true }, ctx.headers);
    }
    return send(res, 404, { error: 'not_found' }, ctx.headers);
  } catch (e) {
    if (e instanceof Fail) return send(res, e.status, { error: e.code, message: e.message }, ctx?.headers || {});
    console.error('[api]', u.pathname, e);
    return send(res, 500, { error: 'server_error', message: String(e.message || e) }, ctx?.headers || {});
  }
}

// "Who am I": used by the top bar, the account page and after sign-up / sign-in
function meView(user) {
  return {
    user: { id: user.id, name: user.name, email: user.email || '', registered: !!user.email, kind: one('SELECT kind FROM accounts WHERE user_id=?', user.id)?.kind || 'personal' },
    kyc: one('SELECT status FROM kyc WHERE user_id=?', user.id)?.status || null,
    memory: all('SELECT key, value, updated_at FROM memory WHERE user_id=? ORDER BY updated_at DESC', user.id),
    projects: all('SELECT id, title, category, status, updated_at, track, signoff FROM projects WHERE user_id=? ORDER BY updated_at DESC LIMIT 40', user.id).map(({ signoff, ...p }) => ({ ...p, signed: J(signoff, null)?.v || 0, category_name: (TEMPLATES[p.category] || TEMPLATES.general).zh })),
    models: (() => { const h = health(), ac = accountView(user.id), b = ac.model.showing;
      return b ? { brain: b.brain, party: h.party, name: b.name, offline: ac.model.status !== 'ok' && ac.model.status !== 'untested', down: [], own: true } : { brain: h.brain, party: h.party, name: h.name, offline: offline() || !h.ok || ac.model.status === 'unset', down: h.down }; })(),
    account: accountView(user.id),
    usage: one(`SELECT COUNT(*) calls, SUM(prompt_tokens) pin, SUM(completion_tokens) pout FROM llm_log WHERE created_at > ? AND user_id=?`, now() - 864e5, user.id),
  };
}
