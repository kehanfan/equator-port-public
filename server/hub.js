// Hub (/hub): everything happening across your projects, seen and answered in one place (12-04: "you need a universal entry point... a buyer asked many factories,
// they replied a lot, and some common things can be answered once... later this is how they reply by phone, on calls, on WhatsApp, even in Claude" "keep it separate from the agent that writes the brief").
// Rules:
//   1. The hub only gathers and relays: it never edits a brief, makes drafts or decides. Each project's agent still owns "getting one thing clear".
//   2. Answer the same thing once: items marked "waiting for you" in each room's 14-item checklist are grouped by item (for example 3 factories waiting on payment terms); you write one line and every ticked factory gets it.
//   3. How a reply reaches the other side: Deal Rooms get it directly in your name; inquiry rooms get it relayed word for word by that project's agent (in the inquiry stage the agent speaks; that is Port's rule).
//      Both leave a line in the project chat so it can be checked later.
//   4. What you need to pay, sign or decide comes straight from My to-do (payapi.todoOf); nothing is computed twice.
//   5. A plain-text "today" paragraph: phone calls, WhatsApp, WeChat and Claude will read this one and use the same reply route.
import { one, all, J, need } from './db.js';
import { project, thread, party, say, threadsOf, msgsOf } from './store.js';
import { checklistOf, CHECKLIST, ownerSay } from './deal.js';
import { todoOf } from './payapi.js';

const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const myProjects = (user) => all('SELECT id FROM projects WHERE user_id=? ORDER BY updated_at DESC', user.id).map(r => project(r.id)).filter(Boolean);
const live = (t) => t.status !== 'declined' && t.rstate !== 'closed';
const QMARK = /\?\s*$|\?[^?]{0,40}$/;

export function hubOf(user) {
  const pjs = myProjects(user);
  const groups = {}, loose = [];
  for (const pj of pjs) {
    for (const t of threadsOf(pj.id).filter(live)) {
      const p = party(t.party_id) || {};
      const row = { tid: t.id, project: pj.id, project_title: pj.title || '', party: p.short || p.name || '', city: p.city || '', phase: t.phase === 'deal' ? 'deal' : 'inquiry' };
      // Checklist items waiting for you (you alone, or both owners)
      let waitingKeys = [];
      if (t.phase) for (const c of checklistOf(t.id).filter(c => ['buyer', 'both'].includes(c.waiting) && c.state !== 'agreed')) {
        waitingKeys.push(c.key);
        (groups[c.key] ||= { key: c.key, label: c.en, rows: [] }).rows.push({ ...row, theirs: clip(c.seller, 120), yours: clip(c.buyer, 120), state: c.state });
      }
      // The other side's last line is a question and you have not replied: listed separately (rooms already grouped above are listed too; the question may be about something else)
      const ms = msgsOf(t.id), last = ms[ms.length - 1];
      if (last && last.sender === 'party' && QMARK.test(String(last.text || '')) && !waitingKeys.length) loose.push({ ...row, text: clip(last.text, 220), at: last.created_at });
    }
  }
  const asks = Object.values(groups).sort((a, b) => b.rows.length - a.rows.length || CHECKLIST.findIndex(c => c.key === a.key) - CHECKLIST.findIndex(c => c.key === b.key));
  const todo = todoOf(user);
  // Latest: what the other side said, and what the platform noted in the project (sign-off, RFQs sent, sample tenders, visits...), most recent of each
  const ids = pjs.map(p => p.id), title = Object.fromEntries(pjs.map(p => [p.id, p.title || '']));
  const Q = ids.map(() => '?').join(',') || "''";
  const said = ids.length ? all(`SELECT m.seq, m.text, m.created_at, t.id AS tid, t.project_id, t.party_id FROM msgs m JOIN threads t ON m.thread_id=t.id WHERE t.project_id IN (${Q}) AND m.sender='party' ORDER BY m.created_at DESC LIMIT 20`, ...ids) : [];
  const sys = ids.length ? all(`SELECT seq, project_id, text, meta, created_at FROM chat WHERE project_id IN (${Q}) AND role='system' ORDER BY created_at DESC LIMIT 20`, ...ids) : [];
  const feed = [
    ...said.map(m => ({ kind: 'party', at: m.created_at, project: m.project_id, project_title: title[m.project_id], tid: m.tid, who: party(m.party_id)?.short || '', text: clip(m.text, 160) })),
    ...sys.map(m => ({ kind: 'platform', at: m.created_at, project: m.project_id, project_title: title[m.project_id], text: clip(m.text, 160), link: J(m.meta, {}).link || null })),
  ].sort((a, b) => b.at - a.at).slice(0, 25);
  const counts = { asks: asks.reduce((n, g) => n + g.rows.length, 0), groups: asks.length, loose: loose.length, todo: todo.length, projects: pjs.length };
  return { counts, asks, loose, todo, feed, text: digest(counts, asks, loose, todo, feed) };
}

// Today in one paragraph (what a phone call reads out and WhatsApp sends)
function digest(c, asks, loose, todo, feed) {
  const out = [];
  if (!c.projects) return 'You have no projects yet.';
  if (asks.length) out.push(`${c.asks} things are waiting for your answer: ` + asks.slice(0, 4).map(g => `${g.rows.length} on “${g.label}” (${g.rows.map(r => r.party).slice(0, 3).join(', ')})`).join('; ') + '.');
  if (loose.length) out.push(`${loose.length} factories asked you something; latest, ${loose[0].party}: “${clip(loose[0].text, 60)}”`);
  const pay = todo.filter(x => x.kind === 'pay').length, sign = todo.filter(x => x.kind === 'sign').length, dec = todo.filter(x => ['decide', 'answer', 'confirm', 'window', 'change', 'remedy'].includes(x.kind)).length;
  if (pay || sign || dec) out.push(`For you: ${[pay && `${pay} to pay`, sign && `${sign} to sign`, dec && `${dec} to decide`].filter(Boolean).join(', ')}.`);
  if (!out.length) out.push('Nothing needs you right now.');
  const f = feed[0]; if (f) out.push(`Latest: ${f.who ? f.who + ': ' : ''}${clip(f.text, 70)}`);
  return out.join('\n');
}

// Reply to several at once with the same line. Deal Rooms get it directly in your name; inquiry rooms get it relayed by that project's agent. Each project keeps a line in its chat.
export function hubReply(user, { tids = [], text = '' } = {}, hooks = {}) {
  const t0 = String(text || '').trim();
  need(t0, 'empty', 'Write the reply first');
  need(t0.length <= 1200, 'too_long', 'At most 1,200 characters at a time');
  const list = [...new Set((Array.isArray(tids) ? tids : []).map(String))].slice(0, 30);
  need(list.length, 'no_target', 'Tick at least one');
  const byPj = {};
  for (const tid of list) {
    const t = thread(tid); need(t, 'no_room', 'One of these conversations no longer exists', 404);
    const pj = project(t.project_id); need(pj && pj.user_id === user.id, 'no_room', 'One of these conversations is not yours', 404);
    need(live(t), 'closed', `The conversation with ${party(t.party_id)?.short || 'this factory'} is closed`);
    (byPj[pj.id] ||= { pj, deal: [], inquiry: [] })[t.phase === 'deal' ? 'deal' : 'inquiry'].push(t);
  }
  const sent = [], relayed = [];
  for (const { pj, deal, inquiry } of Object.values(byPj)) {
    const nm = (ts) => ts.map(t => party(t.party_id)?.short || '').filter(Boolean).join(', ');
    for (const t of deal) { ownerSay(pj, t.id, t0); sent.push({ tid: t.id, party: party(t.party_id)?.short || '' }); }
    if (deal.length) say(pj.id, 'system', `You replied to ${nm(deal)} directly from the hub (Deal Room): "${clip(t0, 200)}"`, { hub: { threads: deal.map(t => t.id), direct: true } });
    if (inquiry.length) {
      say(pj.id, 'owner', `(One reply from the hub to ${nm(inquiry)}) ${t0}`, { hub: { threads: inquiry.map(t => t.id) } });
      hooks.wake?.(pj.id, { type: 'owner_message', text: `The owner replied from the hub to these inquiry rooms: ${inquiry.map(t => `${party(t.party_id)?.short || ''} (thread_id ${t.id})`).join(', ')}. Their words: "${t0}". Use message_party to pass this to each of them (do not change the meaning or add your own words; you may translate it for them), then update those rooms' 14-item checklists from the answer.` });
      for (const t of inquiry) relayed.push({ tid: t.id, party: party(t.party_id)?.short || '', project: pj.id });
    }
  }
  return { ok: true, sent, relayed };
}

export const HUB_ROUTES = (json, hooks = {}) => [
  ['GET', /^\/api\/hub$/, async (req, u, user) => hubOf(user)],
  // Plain text (phone, WhatsApp and Claude will read this later)
  ['GET', /^\/api\/hub\/digest$/, async (req, u, user) => ({ text: hubOf(user).text })],
  ['POST', /^\/api\/hub\/reply$/, async (req, u, user) => hubReply(user, await json(req), hooks)],
];
