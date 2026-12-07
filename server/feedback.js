// Test feedback (12-02: "colleagues are testing... add a feedback box so they can see the feedback they gave and we receive it. We don't change anything directly,
// but we take in everything they send: images, videos, audio and text")
//   - Each item carries: which page, which project, which section, screen width, language and front-end build
//   - Attachments: images, video, recordings (up to 8 per item, 300 MB each), stored as they are in DATA/feedback/<feedback id>/
//   - The sender sees every item they sent, our status (received / looking / done) and our replies; we read them at /desk/feedback
//   - Receive only: nothing here triggers any automatic change
import fs from 'node:fs';
import path from 'node:path';
import { db, DATA, one, all, run, now, rid, J, S, need } from './db.js';
import { project } from './store.js';

db.exec(`CREATE TABLE IF NOT EXISTS feedback (id TEXT PRIMARY KEY, user_id TEXT, project_id TEXT DEFAULT '', url TEXT DEFAULT '', stage TEXT DEFAULT '', ctx TEXT DEFAULT '{}',
  text TEXT DEFAULT '', files TEXT DEFAULT '[]', status TEXT DEFAULT 'new', note TEXT DEFAULT '', created_at INTEGER, updated_at INTEGER);
CREATE INDEX IF NOT EXISTS feedback_u ON feedback(user_id, created_at);`);

const DIR = path.join(DATA, 'feedback');
const MAX_FILES = 8, MAX_SIZE = 300 << 20;
export const FB_STATUS = { new: 'Received', seen: 'Looking at it', done: 'Done' };
const kindOf = (mime, name) => { const m = String(mime || '').match(/^(image|video|audio)\//); if (m) return m[1]; return /\.(png|jpe?g|gif|webp|heic|heif)$/i.test(name) ? 'image' : /\.(mp3|m4a|wav|ogg|aac)$/i.test(name) ? 'audio' : /\.(mp4|mov|webm|m4v)$/i.test(name) ? 'video' : 'file'; };   // Check the file type first (webm can be a screen recording or audio)
const row = (f) => f && { ...f, ctx: J(f.ctx, {}), files: J(f.files, []) };
export const fbGet = (id) => row(one('SELECT * FROM feedback WHERE id=?', id));

export function fbCreate(user, b = {}) {
  const text = String(b.text || '').slice(0, 8000);
  const pid = /^pj_\w+$/.test(String(b.project_id || '')) ? b.project_id : '';
  if (pid) need(project(pid)?.user_id === user.id, 'no_project', 'No such project', 404);
  const ctx = { viewport: String(b.viewport || '').slice(0, 20), lang: String(b.lang || '').slice(0, 5), build: String(b.build || '').slice(0, 40), ua: String(b.ua || '').slice(0, 200), title: String(b.title || '').slice(0, 120), stage: String(b.stage || '').slice(0, 30), room: String(b.room || '').slice(0, 30) };
  const id = rid('fb');
  run('INSERT INTO feedback(id,user_id,project_id,url,stage,ctx,text,files,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, user.id, pid, String(b.url || '').slice(0, 300), ctx.stage, S(ctx), text, '[]', 'new', now(), now());
  return fbGet(id);
}
export async function fbAddFile(user, id, name, mime, stream) {
  const f = fbGet(id); need(f && f.user_id === user.id, 'no_feedback', 'No such feedback', 404);
  need(f.files.length < MAX_FILES, 'too_many', `At most ${MAX_FILES} attachments per feedback item`);
  const safe = String(name || 'file').replace(/[\\/:*?"<>|]/g, '_').slice(-80) || 'file';
  const dir = path.join(DIR, id); fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, `${f.files.length}-${safe}`);
  let size = 0; const out = fs.createWriteStream(p);
  try {
    for await (const c of stream) { size += c.length; if (size > MAX_SIZE) throw Object.assign(new Error('too_big'), { big: true }); if (!out.write(c)) await new Promise(r => out.once('drain', r)); }
    await new Promise((r, j) => out.end(e => e ? j(e) : r()));
  } catch (e) { out.destroy(); fs.rmSync(p, { force: true }); need(!e.big, 'too_big', 'Each attachment can be at most 300 MB', 413); throw e; }
  need(size > 0, 'empty', 'The file is empty');
  const files = [...f.files, { name: safe, mime: String(mime || '').slice(0, 80), size, kind: kindOf(String(mime || ''), safe), path: p }];
  run('UPDATE feedback SET files=?, updated_at=? WHERE id=?', S(files), now(), id);
  return fbGet(id);
}
const pub = (f) => ({ id: f.id, text: f.text, url: f.url, project_id: f.project_id, project_title: f.project_id ? (project(f.project_id)?.title || '') : '', stage: f.stage, ctx: f.ctx, status: f.status, status_zh: FB_STATUS[f.status] || f.status, note: f.note, created_at: f.created_at, updated_at: f.updated_at,
  files: f.files.map((x, k) => ({ k, name: x.name, kind: x.kind, mime: x.mime, size: x.size, url: `/api/feedback/${f.id}/file/${k}` })) });
export const fbMine = (user) => all('SELECT * FROM feedback WHERE user_id=? ORDER BY created_at DESC LIMIT 200', user.id).map(row).map(pub);
// Staff desk: everyone's feedback (newest first), with who sent it
export const fbAll = () => all('SELECT * FROM feedback ORDER BY created_at DESC LIMIT 500').map(row).map(f => ({ ...pub(f), user_id: f.user_id, user: (one('SELECT name, email FROM users WHERE id=?', f.user_id) || {}),
  files: f.files.map((x, k) => ({ k, name: x.name, kind: x.kind, mime: x.mime, size: x.size, url: `/api/desk/feedback/${f.id}/file/${k}` })) }));
export function fbSetStatus(id, { status, note } = {}) {
  const f = fbGet(id); need(f, 'no_feedback', null, 404);
  if (status) need(FB_STATUS[status], 'bad_status', 'Status can only be: new / seen / done');
  run('UPDATE feedback SET status=?, note=?, updated_at=? WHERE id=?', status || f.status, note == null ? f.note : String(note).slice(0, 2000), now(), id);
  return fbGet(id);
}
export function fbFile(id, k, user = null) {
  const f = fbGet(id); need(f && (!user || f.user_id === user.id), 'no_feedback', null, 404);
  const x = f.files[Number(k)]; need(x && fs.existsSync(x.path), 'no_file', null, 404);
  return x;
}
export const FB_COUNT = () => one(`SELECT COUNT(*) n FROM feedback WHERE status='new'`).n;
