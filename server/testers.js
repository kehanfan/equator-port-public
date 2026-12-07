// Tester records (12-02: "the back office should show each person's record: how many times they tested, what they asked... I want to know how seriously they tested")
//   One account = one person (unregistered = "this device"; registered ones have an email). Only people who actually did something (opened a project, sent feedback or clicked on a page)
//   Sessions: page events (ux_events) split wherever there are 30 minutes of silence; time spent: gaps under 5 minutes added up
//   What they asked: every line they typed in chat and every line they said themselves in a Deal Room, by time
import { db, one, all, J } from './db.js';

for (const sql of [`ALTER TABLE users ADD COLUMN last_seen INTEGER DEFAULT 0`, `ALTER TABLE users ADD COLUMN last_ip TEXT DEFAULT ''`, `ALTER TABLE users ADD COLUMN last_ua TEXT DEFAULT ''`]) { try { db.exec(sql); } catch { /* already there */ } }
const has = (t) => { try { one(`SELECT 1 FROM ${t} LIMIT 1`); return true; } catch { return false; } };

// Note when this person last came and from where, on every request (at most one write a minute)
const seen = new Map();
export function touchUser(uid, req) {
  const t = Date.now(); if (!uid || t - (seen.get(uid) || 0) < 60000) return; seen.set(uid, t);
  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim().slice(0, 60);
  try { db.prepare('UPDATE users SET last_seen=?, last_ip=?, last_ua=? WHERE id=?').run(t, ip, String(req.headers['user-agent'] || '').slice(0, 200), uid); } catch { }
}
const device = (ua) => { const u = String(ua || ''); const os = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac OS X/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /Linux/.test(u) ? 'Linux' : ''; const br = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : /Firefox\//.test(u) ? 'Firefox' : ''; return [os, br].filter(Boolean).join(' · '); };

function sessionsOf(ts) {
  const s = []; let cur = null, active = 0;
  for (const t of ts) {
    if (!cur || t - cur.end > 30 * 60000) { cur = { start: t, end: t, events: 0 }; s.push(cur); }
    else if (t - cur.end <= 5 * 60000) active += t - cur.end;
    cur.end = t; cur.events++;
  }
  return { sessions: s, active_min: Math.round(active / 60000) };
}
const ownerChats = (uid) => all(`SELECT c.project_id, c.text, c.meta, c.created_at FROM chat c JOIN projects p ON p.id=c.project_id WHERE p.user_id=? AND c.role='owner' ORDER BY c.created_at`, uid)
  .map(m => ({ ...m, meta: J(m.meta, {}) })).filter(m => !m.meta.approval && !m.meta.upload);
const roomSays = (uid) => has('msgs') ? all(`SELECT t.project_id, m.text, m.created_at, m.thread_id FROM msgs m JOIN threads t ON t.id=m.thread_id JOIN projects p ON p.id=t.project_id WHERE p.user_id=? AND m.sender='buyer' AND m.author='owner' AND COALESCE(m.payload,'') NOT LIKE '%"kind":"doc"%' ORDER BY m.created_at`, uid) : [];

export function testersList() {
  const ids = new Set([
    ...all('SELECT DISTINCT user_id FROM projects').map(r => r.user_id),
    ...(has('feedback') ? all('SELECT DISTINCT user_id FROM feedback').map(r => r.user_id) : []),
    ...(has('ux_events') ? all(`SELECT DISTINCT user_id FROM ux_events WHERE type NOT IN ('vis')`).map(r => r.user_id) : []),
  ].filter(Boolean));
  const out = [];
  for (const uid of ids) {
    const u = one('SELECT * FROM users WHERE id=?', uid); if (!u) continue;
    const ts = has('ux_events') ? all(`SELECT t FROM ux_events WHERE user_id=? AND type NOT IN ('vis','idle_wait') ORDER BY t`, uid).map(r => r.t) : [];
    const ses = sessionsOf(ts);
    const chats = ownerChats(uid), says = roomSays(uid);
    const pj = all('SELECT id FROM projects WHERE user_id=?', uid).length;
    const fb = has('feedback') ? one('SELECT COUNT(*) n FROM feedback WHERE user_id=?', uid).n : 0;
    const up = one(`SELECT COUNT(*) n FROM items i JOIN projects p ON p.id=i.project_id WHERE p.user_id=? AND i.author='owner'`, uid).n;
    const dec = one(`SELECT COUNT(*) n FROM approvals a JOIN projects p ON p.id=a.project_id WHERE p.user_id=? AND a.status='answered'`, uid).n;
    const signed = has('docs') ? all(`SELECT d.signs FROM docs d JOIN projects p ON p.id=d.project_id WHERE p.user_id=?`, uid).filter(d => J(d.signs, {}).buyer).length : 0;
    const last = Math.max(u.last_seen || 0, ts[ts.length - 1] || 0, chats[chats.length - 1]?.created_at || 0);
    out.push({ id: uid, name: u.name, email: u.email || '', registered: !!u.email, created_at: u.created_at, last_seen: last, ip: u.last_ip || '', device: device(u.last_ua),
      sessions: ses.sessions.length, active_min: ses.active_min, projects: pj, questions: chats.length + says.length, room_says: says.length, feedback: fb, uploads: up, decisions: dec, signed });
  }
  // Seriousness: roughly by effort (time spent, questions asked, feedback sent)
  return out.sort((a, b) => (b.active_min + b.questions * 2 + b.feedback * 5) - (a.active_min + a.questions * 2 + a.feedback * 5) || b.last_seen - a.last_seen);
}

export function testerDetail(uid) {
  const u = one('SELECT * FROM users WHERE id=?', uid); if (!u) return null;
  const ts = has('ux_events') ? all(`SELECT t FROM ux_events WHERE user_id=? AND type NOT IN ('vis','idle_wait') ORDER BY t`, uid).map(r => r.t) : [];
  const ses = sessionsOf(ts);
  const chats = ownerChats(uid), says = roomSays(uid);
  const projects = all('SELECT id, title, category, status, created_at, updated_at FROM projects WHERE user_id=? ORDER BY created_at', uid).map(p => ({
    ...p,
    asked: [...chats.filter(m => m.project_id === p.id).map(m => ({ at: m.created_at, text: m.text, where: 'Chat' })), ...says.filter(m => m.project_id === p.id).map(m => ({ at: m.created_at, text: m.text, where: 'Deal Room' }))].sort((a, b) => a.at - b.at),
    agent_replies: one(`SELECT COUNT(*) n FROM chat WHERE project_id=? AND role='agent'`, p.id).n,
    uploads: all(`SELECT name, kind, created_at FROM items WHERE project_id=? AND author='owner' ORDER BY created_at`, p.id),
    decisions: all(`SELECT title, answer, answered_at FROM approvals WHERE project_id=? AND status='answered' ORDER BY answered_at`, p.id),
    orders: all(`SELECT number, status, amount, currency FROM orders WHERE project_id=?`, p.id),
  }));
  const feedback = has('feedback') ? all('SELECT id, text, status, files, created_at, url FROM feedback WHERE user_id=? ORDER BY created_at DESC', uid).map(f => ({ ...f, files: J(f.files, []).length })) : [];
  return { user: { id: u.id, name: u.name, email: u.email || '', created_at: u.created_at, last_seen: u.last_seen || 0, ip: u.last_ip || '', device: device(u.last_ua) },
    sessions: ses.sessions.slice(-40).reverse().map(s => ({ start: s.start, end: s.end, minutes: Math.max(1, Math.round((s.end - s.start) / 60000)), events: s.events })), active_min: ses.active_min, projects, feedback };
}
