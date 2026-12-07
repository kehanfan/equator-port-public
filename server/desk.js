// Human help (2026-12-01: "some things need people involved, for design and support").
//   - The owner taps "Ask a person" in the chat, or your agent decides a step is beyond the model (final structure, tooling and parting, circuits, physical work, compliance calls) and shows an "Ask a person?" card; a ticket opens only when the owner taps it;
//   - Equator staff see the ticket and the whole project at the staff desk /desk (brief, materials, recent chat) and reply or upload files right in the project chat; uploaded files are drafts too and only join the materials when the owner approves;
//   - Your agent reads what the person said and carries on.
// The desk's door: a code generated at start-up and stored in data/desk.token (this machine only); /desk?t=code sets a cookie.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, DATA, one, all, run, now, rid, J, S, Fail, need } from './db.js';
import { project, say, bump, trace, itemsOf, addItem, saveFile } from './store.js';

db.exec(`CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, project_id TEXT, user_id TEXT, role TEXT, need TEXT, why TEXT DEFAULT '', status TEXT DEFAULT 'open', staff TEXT DEFAULT '', from_agent INTEGER DEFAULT 0, created_at INTEGER, updated_at INTEGER);
CREATE INDEX IF NOT EXISTS tickets_p ON tickets(project_id);`);

export const ROLES = {
  designer: { en: 'Designer', does: 'Final form and look, packaging and logo design, figure sculpting' },
  engineer: { en: 'Mechanical engineer', does: 'Final structure, part split and parting lines, STEP drawings, DFM' },
  sourcing: { en: 'Sourcing advisor', does: 'Finding factories and materials outside the network, negotiation strategy, factory visits' },
  qc: { en: 'QC & compliance', does: 'Certification path, test plan, inspection standard' },
  support: { en: 'Support', does: 'Account, escrow, payments, how to use the platform' },
};

const TOKEN_FILE = path.join(DATA, 'desk.token');
export const deskToken = (() => { try { return fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch { const t = crypto.randomBytes(12).toString('base64url'); fs.writeFileSync(TOKEN_FILE, t, { mode: 0o600 }); return t; } })();

const MSG = {
  open: { en: (r) => `Passed to an Equator ${r.toLowerCase()}. A real person sees your brief and files and will reply right here — there is no set reply time. Carry on with anything else meanwhile.` },
};

// Open a ticket (the owner taps it, or taps the agent's "Ask a person?" card)
export function openTicket(pj, { role = 'support', need: what = '', why = '', from_agent = false }) {
  need(ROLES[role], 'bad_role', 'No such role');
  const id = rid('tk');
  run('INSERT INTO tickets(id,project_id,user_id,role,need,why,status,from_agent,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', id, pj.id, pj.user_id, role, String(what).slice(0, 400), String(why).slice(0, 400), 'open', from_agent ? 1 : 0, now(), now());
  say(pj.id, 'system', MSG.open.en(ROLES[role].en), { ticket: id });
  trace(pj.id, 'Platform', 'note', 'ticket', `Ask a person: ${ROLES[role].en} · ${String(what).slice(0, 80)}`);
  return ticket(id);
}
export function ticket(id) { return one('SELECT * FROM tickets WHERE id=?', id); }
export const ticketsOf = (pid) => all('SELECT * FROM tickets WHERE project_id=? ORDER BY created_at', pid);

// Staff desk: ticket list, one ticket's whole project, replies (files allowed; files are drafts), close
export function deskList() {
  return all(`SELECT t.*, p.title FROM tickets t JOIN projects p ON p.id=t.project_id ORDER BY CASE t.status WHEN 'open' THEN 0 WHEN 'claimed' THEN 1 ELSE 2 END, t.updated_at DESC LIMIT 200`);
}
export function deskView(id) {
  const t = ticket(id); need(t, 'no_ticket', 'No such ticket', 404);
  const pj = project(t.project_id);
  const fields = Object.values(pj.fields).filter(f => f.value).map(f => ({ label: f.label, value: f.value, confirmed: !!(f.confirmed || f.locked), private: !!f.private }));
  const items = itemsOf(pj.id).filter(i => !['rejected', 'replaced'].includes(i.status)).map(i => ({ id: i.id, kind: i.kind, name: i.name, status: i.status, author: i.author, reading: String(i.reading || i.text || '').slice(0, 300) }));
  const chat = all('SELECT role, text, meta, created_at FROM chat WHERE project_id=? ORDER BY seq DESC LIMIT 30', pj.id).reverse().map(m => ({ ...m, meta: J(m.meta, {}) }));
  return { ticket: t, role: ROLES[t.role], project: { id: pj.id, title: pj.title, summary: pj.summary, lang: pj.lang, category: pj.category, lines: pj.lines }, fields, items, chat };
}
export function deskReply(id, { text = '', staff = '', status = '' }, file = null) {
  const t = ticket(id); need(t, 'no_ticket', 'No such ticket', 404);
  const body = String(text).trim().slice(0, 4000);
  need(body || file, 'empty', 'Write something or upload a file');
  const who = String(staff || 'Equator').slice(0, 30);
  let it = null;
  if (file) {
    const f = saveFile(t.project_id, file.name, file.buf);
    const kind = /\.(png|jpe?g|webp)$/i.test(f.name) ? 'generated' : /\.pdf$/i.test(f.name) ? 'pdf' : /\.(stl|step|stp|glb|obj)$/i.test(f.name) ? 'cad' : 'doc';
    it = addItem(t.project_id, { kind, author: 'agent', name: `${ROLES[t.role].en} ${who} · ${f.name}`.slice(0, 80), path: f.path, mime: f.mime, size: f.size, status: 'draft',
      reading: `File from Equator's ${ROLES[t.role].en} (a real person): ${f.name}${body ? '. Note: ' + body.slice(0, 300) : ''}`, meta: { draft: true, staff: who, role: t.role, round: 1, group: rid('g') } });
  }
  if (body || it) say(t.project_id, 'staff', body || 'Sent a file. Please check it.', { ticket: id, staff: who, role: t.role, role_name: ROLES[t.role].en, ...(it ? { drafts: [it.id] } : {}) });
  run('UPDATE tickets SET status=?, staff=?, updated_at=? WHERE id=?', ['answered', 'closed', 'claimed'].includes(status) ? status : 'answered', who, now(), id);
  bump(t.project_id);
  return { ok: true, item: it?.id || null, project_id: t.project_id };
}
export function deskClaim(id, staff) { run(`UPDATE tickets SET status='claimed', staff=?, updated_at=? WHERE id=? AND status='open'`, String(staff || '').slice(0, 30), now(), id); return ticket(id); }
