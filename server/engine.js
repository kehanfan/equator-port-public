// Scheduling: wake whoever should be awake.
//   Owner speaks / uploads / decides -> wake your agent; your agent sends a message -> wake the other side's agent; they reply -> wake your agent again (replies from several arriving together are merged into one wake-up);
//   after an order is paid into escrow -> the other side reports progress on schedule (one step every AGENT_TICK_MS) -> at the pre-production sample / delivery the platform shows a release card and wakes your agent to tell you.
//   Without the owner involved, your agent runs at most AGENT_MAX_AUTO times in a row, so the two sides' agents cannot talk forever.
import { all, run, now } from './db.js';
import { project, saveProject, trace, post, say, itemsOf, item, chatOf } from './store.js';
import { runBuyer } from './brains/buyer.js';
import { partyRespond, partyProgress, stagesOf } from './brains/party.js';
import { order, milestoneCard, deliverNeeds, attachDeliverables } from './money.js';
import { payTick } from './pay.js';
import { draw } from './images.js';
import { readItem } from './materials.js';
import { t as i18n } from './i18n.js';
import { onRecover, complete, offline, FAST_MODEL } from './llm.js';
import { design, make3d, makeSpec, makeBarcode } from './studio.js';
import { buildPackage } from './sourcing.js';
import { one } from './db.js';
import { party } from './store.js';
import { runAs, ownerOf, imagesAllowed, recordImage } from './accounts.js';
import { setDealHooks, onRoomMessage } from './deal.js';
import { setOnRoomMessage } from './store.js';   // Run on the project owner's account (whose model, whose quota)

const MAX_AUTO = Number(process.env.AGENT_MAX_AUTO || 8);
const TICK = Number(process.env.AGENT_TICK_MS || 20000);
const GATHER = Number(process.env.AGENT_GATHER_MS || 7000);   // The other side replies over time: wait a moment and wake your agent once

const queue = new Map();
queueMicrotask(() => { setDealHooks({ wakeParty: (tid) => wakeParty(tid), wakeBuyer: (pid, ev, o) => wakeBuyer(pid, ev, o) }); setOnRoomMessage(onRoomMessage); });

// 2026-12-02: "it runs too slowly". From the owner's first message to the first real reply took tens of seconds (reading files, filling in the brief first).
// First message: the fast model (Doubao lite / Qwen flash, about 1.5 s) replies "Got it, first I'll..." and the real reply follows. If it cannot answer within 8 s, it says nothing.
const ACK_SYS = 'You are the owner\'s sourcing agent. The owner just spoke (and may have uploaded files). Reply with one sentence in English (at most 25 words; do not call them "boss"): say you got it and what you will do first. Only mention preparation (reading the files, writing what they said into the brief, listing the few things to ask for this kind of product). Do not mention making images or renderings (ask first; they may have their own). Do not mention finding factories or sending requests for quotes (that only happens when they tap). Promise no results, ask no questions, invent no numbers or names. Output only that sentence.';
const ACKED = new Set();
async function ackFirst(pid) {
  if (ACKED.has(pid) || offline()) return;
  ACKED.add(pid);
  const pj = project(pid), ch = chatOf(pid);
  if (!pj || ch.some(m => m.role === 'agent')) return;
  const said = ch.filter(m => m.role === 'owner' && !m.meta?.upload).map(m => m.text).join('\n').slice(-600);
  const files = itemsOf(pid).filter(i => i.author === 'owner').map(i => i.name).slice(0, 6);
  if (!said && !files.length) return;
  let late = false; const tm = setTimeout(() => { late = true; }, 8000);
  try {
    const m = await runAs(pj.user_id, () => complete({ who: 'brain-ack', model: FAST_MODEL, maxTokens: 120, temperature: 0.3, timeout: 6000,
      messages: [{ role: 'system', content: ACK_SYS + `\nLanguage: English` }, { role: 'user', content: `The owner said: "${said || '(nothing, only uploaded files)'}"${files.length ? `\nFiles they gave: ${files.join(', ')}` : ''}` }] }), pid);
    const t = String(m.content || '').trim().replace(/^["“]|["”]$/g, '');
    if (t && t.length <= 140 && !late && !chatOf(pid).some(x => x.role === 'agent')) say(pid, 'agent', t, { ack: true });
  } catch { /* if it cannot answer, skip it; the real reply comes as usual */ }
  finally { clearTimeout(tm); }
}

export function wakeBuyer(project_id, event, { delay = 0, owner = false } = {}) {
  let q = queue.get(project_id);
  if (!q) { q = { events: [], running: false, timer: null }; queue.set(project_id, q); }
  q.events.push({ ...event, at: new Date().toLocaleTimeString('en-GB', { hour12: false }) });
  if (owner) run('UPDATE projects SET auto_runs=0 WHERE id=?', project_id);
  if (owner && event.type === 'owner_message' && !ACKED.has(project_id)) ackFirst(project_id);
  if (q.running) return;
  clearTimeout(q.timer);
  q.timer = setTimeout(() => drain(project_id), delay);
}
export const isThinking = (pid) => !!queue.get(pid)?.running;

async function drain(pid) {
  const q = queue.get(pid);
  if (!q || q.running || !q.events.length) return;
  const auto = !q.events.some(e => ['owner_message', 'approval', 'materials_read'].includes(e.type));
  const pj = project(pid);
  if (auto && pj.auto_runs >= MAX_AUTO) {
    q.events = [];
    trace(pid, 'Platform', 'note', 'pause', `Your agent has worked ${MAX_AUTO} times in a row on its own; it is pausing until you are back`);
    return;
  }
  // 2026-12-01 simulation: the owner spoke right after uploading, and the agent replied "could not read it, please upload again" while the PDF was still being read. Now: if files are still being read, wait (up to 90 s)
  const reading = itemsOf(pid).filter(i => ['new', 'reading'].includes(i.status));
  if (reading.length && (q.waited || 0) < 60 && q.events.some(e => e.type === 'owner_message')) {
    q.waited = (q.waited || 0) + 1;
    if (q.waited === 1) saveProject(pid, { busy: 'read' });
    clearTimeout(q.timer); q.timer = setTimeout(() => drain(pid), 1500);
    return;
  }
  q.waited = 0;
  q.running = true;
  const events = q.events.splice(0);
  if (auto) run('UPDATE projects SET auto_runs=auto_runs+1 WHERE id=?', pid);
  try { await runAs(pj.user_id, () => runBuyer(pid, events, HOOKS), pid); }
  catch (e) { console.error('[engine]', e); }
  finally { q.running = false; if (q.events.length) { clearTimeout(q.timer); q.timer = setTimeout(() => drain(pid), 1500); } }
}

// The other side: replies a little after receiving a message (like a person), then wakes your agent
export function wakeParty(thread_id) {
  setTimeout(() => partyRespond(thread_id, {
    onDone: () => {
      const t = all('SELECT project_id, party_id FROM threads WHERE id=?', thread_id)[0];
      if (t) wakeBuyer(t.project_id, { type: 'party_reply', thread_id }, { delay: GATHER });
    },
  }), 600 + Math.random() * 1800);
}

export async function drawFor(project_id, { style, prompt }) {
  return runStudio(project_id, 'design', { kind: style || 'render', prompt }).catch(() => null);
}

// Drafts are made in the background: studio posts the draft to the chat when it is ready; on error it says so and wakes your agent
export function runStudio(pid, what, input) {
  // Barcode images are drawn on this machine and never leave it
  if (what === 'make_barcode') { const j = Promise.resolve().then(() => makeBarcode(pid)); j.catch(e => say(pid, 'system', String(e.message || e).slice(0, 200))); return j; }
  // Local version (platform models off): images / 3D need the description and reference images sent to an outside image service, so this is not done; tell the owner
  if (what !== 'make_spec' && !imagesAllowed(pid)) {
    say(pid, 'system', 'Local version: images and 3D need the description and reference images sent to an outside image service, and you chose to keep data on this machine, so this step was not done. You can upload your own design files instead.');
    trace(pid, 'Platform', 'note', what, 'No images in the local version');
    return Promise.resolve(null);
  }
  if (what !== 'make_spec') recordImage(pid, input?.prompt || input?.kind || what);
  const job = runAs(ownerOf(pid), () => what === 'make_3d' ? make3d(pid, input) : what === 'make_spec' ? makeSpec(pid, input) : design(pid, input), pid);
  job.then(it => trace(pid, 'Your agent', 'note', what, 'Draft ready: ' + it.name))
    .catch(e => {
      trace(pid, 'Platform', 'error', what, e.message);
      // Network hiccup (fetch failed / timeout): say it plainly and retry once automatically; other errors are reported as they are (an owner once replied with just "?")
      const net = /fetch failed|ETIMEDOUT|ECONNRESET|ENOTFOUND|socket hang up|network|aborted/i.test(String(e.message));
      const W = { design: 'Image generation', make_3d: '3D generation', make_spec: 'Spec sheet', make_barcode: 'Barcode image' }[what] || 'This step';
      if (net && !input?.__retried) { say(pid, 'system', `The ${W} service did not connect just now. The platform retries in 1 minute; nothing for you to do.`); setTimeout(() => runStudio(pid, what, { ...input, __retried: true }), 60000); }
      else say(pid, 'system', net ? `The ${W} service still does not connect, so this is paused. In a while, tell your agent "try again".` : `${W} failed: ${String(e.message || e).slice(0, 160)}`);
    });
  return job;
}
const HOOKS = { wakeParty, wake: (pid, ev, o) => wakeBuyer(pid, ev, o), studio: runStudio, draw: (pid, o) => { drawFor(pid, o); }, retry: (pid, ms) => setTimeout(() => wakeBuyer(pid, { type: 'retry', text: 'The model did not connect last time. Finish what was left.' }), ms) };   // Wait the full time before queueing (it is still running while queued and will continue 1.5 s later)

// Reading files: wake your agent when done (files dropped in together are merged into one wake-up)
export function startReading(it) {
  runAs(ownerOf(it.project_id), () => readItem(it, it.path), it.project_id).then((r) => r?.wait ? null : wakeBuyer(it.project_id, { type: 'materials_read', item: it.name || it.url }, { delay: 2500 }))
    .catch(e => console.error('[read]', e.message));
}

// Order progress
const ticking = new Set();
const asked = new Map();   // Order -> how many times the other side has been asked to send the missing deliverables
const deliverablesNames = (o, which) => itemsOf(o.project_id).filter(i => i.author === 'party' && i.meta.order_id === o.id && i.meta.milestone === which).map(i => i.name);
async function tick() {
  // Orders running on a payment plan after both signed (pay.js): deposit -> production -> inspection report sent directly -> balance into escrow -> shipment, B/L checked -> objection window -> automatic release -> telex release
  for (const { id } of all(`SELECT id FROM orders WHERE pay LIKE '%"v":2%' AND status != 'cancelled'`)) {
    if (ticking.has(id)) continue;
    ticking.add(id);
    try { await payTick(order(id), { progress: partyProgress, attach: attachDeliverables, wake: (pid, ev) => wakeBuyer(pid, ev, { delay: 1000 }) }); }
    catch (e) { console.error('[pay tick]', id, e.message); }
    finally { ticking.delete(id); }
  }
  for (const { id } of all(`SELECT id FROM orders WHERE status IN ('booked','in_progress') AND (pay IS NULL OR pay NOT LIKE '%"v":2%')`)) {
    if (ticking.has(id)) continue;
    ticking.add(id);
    try {
      const o = order(id);
      const stages = stagesOf(o.kind);
      const at = Math.min(o.ticks, stages.length - 1);
      // Is this a step where you release money: step 2 of a bulk order (pre-production sample) -> deposit; the last step -> balance / full amount
      const which = o.kind === 'goods' && at === 1 ? 0 : at === stages.length - 1 ? o.milestones.length - 1 : null;
      const needs = which == null ? [] : deliverNeeds(o.kind, o.kind === 'goods' ? which : 0);
      const again = (asked.get(id) || 0) > 0;
      const r = await partyProgress(o, needs, again);
      post(o.thread_id, 'party', r.text, { kind: 'progress', stage: r.stage });
      trace(o.project_id, 'Other side', 'progress', o.number, r.text);
      let status = 'in_progress';
      if (which != null) {
        if (r.deliverables?.length) { const fs_ = attachDeliverables(o, which, r.deliverables); trace(o.project_id, 'Other side', 'progress', o.number, 'Delivered: ' + fs_.map(f => f.name).join(', ')); }
        const res = milestoneCard(order(id), which);
        if (res?.missing) {
          // Incomplete: no release card and no next step; ask the other side to complete it (on the third miss, tell your agent)
          const n = (asked.get(id) || 0) + 1; asked.set(id, n);
          post(o.thread_id, 'platform', `Platform: this step needs ${res.missing.join(', ')} attached before the buyer is asked to release payment. Please add them.`, { kind: 'need_docs' });
          if (n === 3) wakeBuyer(o.project_id, { type: 'order_update', number: o.number, stage: r.stage, text: `${o.number}: the other side reported "${r.stage}" but has failed three times to send ${res.missing.join(', ')}, so the platform did not show a release card.`, needs_owner: false }, { delay: 1000 });
          run('UPDATE orders SET updated_at=? WHERE id=?', now(), id);
          continue;
        }
        asked.delete(id);
        status = r.last ? 'delivered' : 'waiting';
      }
      run('UPDATE orders SET ticks=?, status=?, updated_at=? WHERE id=?', Math.min(o.ticks + 1, stages.length), status, now(), id);
      if (status !== 'in_progress') wakeBuyer(o.project_id, { type: 'order_update', number: o.number, stage: r.stage, text: r.text, files: deliverablesNames(o, which), needs_owner: true }, { delay: 1000 });
    } catch (e) { console.error('[tick]', id, e.message); }
    finally { ticking.delete(id); }
  }
}
export function startTicks() { setInterval(() => tick().catch(() => {}), TICK); }

// After a restart: continue reading unfinished files
export function resume() {
  // Projects still marked "thinking / reading" at restart have nobody running them any more (2026-12-01 test: after a restart it kept showing "your agent is thinking")
  run(`UPDATE projects SET busy='' WHERE busy != ''`);
  run(`UPDATE threads SET busy=0 WHERE busy != 0`);
  requeue('(The server restarted before you replied to this message from the owner; reply now)');
  for (const r of all(`SELECT id FROM items WHERE status IN ('new','reading')`)) { const it = item(r.id); if (it) startReading(it); }
}

// Queued work lives only in memory: after a restart, or when the models come back from "none available", pick up what was left:
//   factories that have not replied to the buyer (the platform's own last line does not count), owner messages the agent has not answered, files waiting for the model to read them
export function requeue(why = '(The model is back: you have not replied to this message from the owner yet; reply now)') {
  for (const t of all(`SELECT t.id FROM threads t WHERE t.status NOT IN ('declined','closed','ordered') AND (SELECT sender FROM msgs m WHERE m.thread_id=t.id AND m.sender != 'platform' ORDER BY seq DESC LIMIT 1) = 'buyer'`)) wakeParty(t.id);
  for (const p of all(`SELECT p.id FROM projects p WHERE (SELECT role FROM chat c WHERE c.project_id=p.id AND c.role IN ('owner','agent') ORDER BY seq DESC LIMIT 1) = 'owner'`)) wakeBuyer(p.id, { type: 'owner_message', text: why }, { owner: true, delay: 3000 });
  for (const r of all(`SELECT id FROM items WHERE status='wait'`)) { const it = item(r.id); if (it) startReading(it); }
}
onRecover(() => requeue());

// Start sourcing: the owner tapped "Send formal RFQ / Ask roughly first" on the card, and the platform sends to the list and with the RFQ written on the card (no model involved).
// Each message carries the RFQ pack (structured data); the other side's agent reads that instead of the whole conversation.
export function startSourcing(pid, src) {
  const pj = project(pid);
  const pkg = buildPackage(pj, src.mode);
  const sent = [];
  for (const id of src.party_ids || []) {
    const p = party(id); if (!p) continue;
    let t = one(`SELECT id FROM threads WHERE project_id=? AND party_id=? AND line_id=? AND service=?`, pid, id, src.line_id || '', src.service || '');
    if (!t) {
      const tid = 'th_' + Math.random().toString(36).slice(2, 10);
      run('INSERT INTO threads(id,project_id,party_id,line_id,topic,service,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)', tid, pid, id, src.line_id || '', src.service ? 'service' : 'rfq', src.service || '', 'open', now(), now());
      t = { id: tid };
    }
    post(t.id, 'buyer', src.text, { kind: 'rfq', mode: src.mode, package: pkg });
    run('UPDATE threads SET buyer_turns=buyer_turns+1 WHERE id=?', t.id);
    wakeParty(t.id);
    sent.push(p.short);
  }
  saveProject(pid, { status: 'active' });
  trace(pid, 'Platform', 'note', 'rfq', `${src.mode === 'rough' ? 'Rough price check' : 'Formal RFQ'} sent to ${sent.join(', ')} (readiness ${pkg.score})`);
  return sent;
}
