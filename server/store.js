// Reads and writes for projects, materials, chat, traces and thread messages; every change bumps version by 1 and the page long-polls on version.
import fs from 'node:fs';
import path from 'node:path';
import { one, all, run, now, rid, J, S, DATA } from './db.js';
import { recordOutbound } from './accounts.js';   // What your agent sends to the other side is logged in the outbound record

const JSON_COLS = { fields: {}, lines: [], estimate: {}, risks: [], conflicts: [], asks: [], plan: [], answered: [], signoff: null };

export function project(id) {
  const p = one('SELECT * FROM projects WHERE id=?', id);
  if (!p) return null;
  for (const [k, d] of Object.entries(JSON_COLS)) p[k] = J(p[k], d);
  return p;
}
export function saveProject(id, patch) {
  const cols = Object.keys(patch);
  if (!cols.length) return;
  run(`UPDATE projects SET ${cols.map(k => `${k}=?`).join(',')}, version=version+1, updated_at=? WHERE id=?`,
    ...cols.map(k => k in JSON_COLS ? S(patch[k]) : patch[k]), now(), id);
}
export function bump(id) { if (id) run('UPDATE projects SET version=version+1, updated_at=? WHERE id=?', now(), id); }

// What your agent is saying / thinking / which tool it is calling right now (2026-12-02: "I want to see what the AI is doing, like Claude").
// Memory only; pushed about every 300 ms (bump makes the long poll return); clearLive when done.
const LIVE = new Map();
export const liveOf = (id) => LIVE.get(id)?.v || null;
export function setLive(id, v) {
  const L = LIVE.get(id) || { v: null, last: 0, timer: null };
  L.v = { text: String(v.text || ''), think: String(v.think || ''), tool: v.tool || '', detail: String(v.detail || '').slice(0, 60), at: now() };
  LIVE.set(id, L);
  const wait = 300 - (Date.now() - L.last);
  if (wait <= 0) { L.last = Date.now(); bump(id); }
  else if (!L.timer) L.timer = setTimeout(() => { L.timer = null; if (LIVE.get(id) === L) { L.last = Date.now(); bump(id); } }, wait);
}
export function clearLive(id, { quiet = false } = {}) {
  const L = LIVE.get(id); if (!L) return;
  clearTimeout(L.timer); LIVE.delete(id);
  if (!quiet) bump(id);
}

export function newProject(user_id) {
  const id = rid('pj');
  run('INSERT INTO projects(id,user_id,created_at,updated_at) VALUES(?,?,?,?)', id, user_id, now(), now());
  return project(id);
}

// Chat: owner <-> your agent (system = the platform speaking)
export function say(project_id, role, text, meta = {}) {
  run('INSERT INTO chat(project_id,role,text,meta,created_at) VALUES(?,?,?,?,?)', project_id, role, String(text), S(meta), now());
  bump(project_id);
}
export const chatOf = (id) => all('SELECT * FROM chat WHERE project_id=? ORDER BY seq', id).map(m => ({ ...m, meta: J(m.meta, {}) }));

// Trace: which tools your agent and the other side's agents called, and what came back
export function trace(project_id, actor, kind, name, text) {
  run('INSERT INTO trace(project_id,actor,kind,name,text,created_at) VALUES(?,?,?,?,?,?)', project_id, actor, kind, name || '', String(text || '').slice(0, 2000), now());
  bump(project_id);
}
export const traceOf = (id, limit = 160) => all('SELECT * FROM trace WHERE project_id=? ORDER BY seq DESC LIMIT ?', id, limit).reverse();

// Materials
export function addItem(project_id, d) {
  const id = rid('it');
  run('INSERT INTO items(id,project_id,kind,author,name,text,path,mime,size,url,meta,reading,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, project_id, d.kind, d.author || 'owner', d.name || '', d.text || '', d.path || null, d.mime || '', d.size || 0, d.url || '', S(d.meta || {}), d.reading || '', d.status || 'new', now());
  bump(project_id);
  return item(id);
}
export function item(id) { const i = one('SELECT * FROM items WHERE id=?', id); return i ? { ...i, meta: J(i.meta, {}) } : null; }
export const itemsOf = (id) => all('SELECT * FROM items WHERE project_id=? ORDER BY created_at', id).map(i => ({ ...i, meta: J(i.meta, {}) }));

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', pdf: 'application/pdf',
  mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', webm: 'video/webm', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8', json: 'application/json', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  stl: 'model/stl', glb: 'model/gltf-binary', psd: 'image/vnd.adobe.photoshop', tif: 'image/tiff', tiff: 'image/tiff', step: 'model/step', stp: 'model/step', dxf: 'image/vnd.dxf', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', svg: 'image/svg+xml',
};
export const extOf = (n) => (String(n).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
export const mimeOf = (n) => MIME[extOf(n)] || 'application/octet-stream';
export function kindOf(name) {
  const e = extOf(name);
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic', 'psd', 'tif', 'tiff', 'bmp'].includes(e)) return 'image';   // PSD / TIFF are converted to a JPEG preview when read
  if (e === 'pdf') return 'pdf';
  if (['mp4', 'mov', 'm4v', 'webm'].includes(e)) return 'video';
  if (['step', 'stp', 'stl', 'obj', 'iges', 'igs', 'dxf', 'dwg', 'x_t', 'sldprt', 'sldasm', '3dm', 'f3d', '3mf'].includes(e)) return 'cad';
  if (['m4a', 'mp3', 'wav'].includes(e)) return 'audio';
  if (['docx', 'xlsx', 'pptx', 'txt', 'md', 'csv', 'json'].includes(e)) return 'doc';
  return 'file';
}
export function saveFile(project_id, name, buf) {
  const safe = String(name || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(-120);
  const dir = path.join(DATA, 'files', project_id);
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, rid('f') + '-' + safe);
  fs.writeFileSync(p, buf);
  return { name: safe, path: p, size: buf.length, mime: mimeOf(safe) };
}

// A2A threads
export function thread(id) { const t = one('SELECT * FROM threads WHERE id=?', id); return t ? { ...t, offer: J(t.offer, null) } : null; }
export const threadsOf = (project_id) => all('SELECT * FROM threads WHERE project_id=? ORDER BY created_at', project_id).map(t => ({ ...t, offer: J(t.offer, null) }));
export const msgsOf = (thread_id) => all('SELECT * FROM msgs WHERE thread_id=? ORDER BY seq', thread_id).map(m => ({ ...m, payload: J(m.payload, null), tr: J(m.tr, {}) }));
let onRoomMsg = null;
export const setOnRoomMessage = (f) => { onRoomMsg = f; };   // deal.js: the living contract
export function post(thread_id, sender, text, payload = null) {
  const ins = run('INSERT INTO msgs(thread_id,sender,text,payload,created_at) VALUES(?,?,?,?,?)', thread_id, sender, String(text), S(payload), now());
  if (onRoomMsg && sender !== 'platform') { const seq = Number(ins.lastInsertRowid); setImmediate(() => { try { onRoomMsg(thread_id, seq); } catch (e) { console.error('[contract]', e.message); } }); }
  run('UPDATE threads SET updated_at=? WHERE id=?', now(), thread_id);
  bump(one('SELECT project_id FROM threads WHERE id=?', thread_id)?.project_id);
  if (sender === 'buyer') recordOutbound(thread_id, text, payload);
}

export function party(id) {
  const p = one('SELECT * FROM parties WHERE id=?', id);
  return p ? { ...p, categories: J(p.categories, []), services: J(p.services, []), profile: J(p.profile, {}) } : null;
}

// Which language a piece of text is in (by script). The product is English only; this decides whether a message needs translating into English
export function langOf(text) {
  const t = String(text || '');
  if (/[\u0400-\u04FF]/.test(t)) return 'ru';
  if (/[\uAC00-\uD7AF]/.test(t)) return 'ko';
  if (/[\u3040-\u30FF]/.test(t)) return 'ja';
  if (/[\u4E00-\u9FFF]/.test(t) && (t.match(/[\u4E00-\u9FFF]/g) || []).length > (t.match(/[A-Za-z]/g) || []).length / 3) return 'zh';
  if (/[A-Za-z]{3,}/.test(t)) return 'en';
  return '';
}
