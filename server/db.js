// Equator Port · data layer (node:sqlite, single-file database data/agent.db)
// One project = one living brief (materials + what was filled in) + your agent's plan and trace + A2A threads with the other side's agents + decision cards + orders and escrow.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.AGENT_DATA || path.join(ROOT, 'data');
fs.mkdirSync(path.join(DATA, 'files'), { recursive: true });

export const db = new DatabaseSync(path.join(DATA, 'agent.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS kyc (user_id TEXT PRIMARY KEY, name TEXT, status TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS memory (user_id TEXT, key TEXT, value TEXT, updated_at INTEGER, PRIMARY KEY(user_id, key));

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, user_id TEXT, title TEXT DEFAULT '', category TEXT DEFAULT 'general', mode TEXT DEFAULT '', summary TEXT DEFAULT '',
  fields TEXT DEFAULT '{}', lines TEXT DEFAULT '[]', estimate TEXT DEFAULT '{}', risks TEXT DEFAULT '[]', conflicts TEXT DEFAULT '[]',
  asks TEXT DEFAULT '[]', plan TEXT DEFAULT '[]', status TEXT DEFAULT 'draft', busy TEXT DEFAULT '', version INTEGER DEFAULT 1,
  runs INTEGER DEFAULT 0, auto_runs INTEGER DEFAULT 0, images_used INTEGER DEFAULT 0, created_at INTEGER, updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY, project_id TEXT, kind TEXT, author TEXT DEFAULT 'owner', name TEXT DEFAULT '', text TEXT DEFAULT '',
  path TEXT, mime TEXT, size INTEGER, url TEXT DEFAULT '', meta TEXT DEFAULT '{}', reading TEXT DEFAULT '', status TEXT DEFAULT 'new', created_at INTEGER
);
CREATE TABLE IF NOT EXISTS chat (seq INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, role TEXT, text TEXT, meta TEXT DEFAULT '{}', created_at INTEGER);
CREATE INDEX IF NOT EXISTS chat_p ON chat(project_id, seq);
CREATE TABLE IF NOT EXISTS trace (seq INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, actor TEXT, kind TEXT, name TEXT DEFAULT '', text TEXT DEFAULT '', created_at INTEGER);
CREATE INDEX IF NOT EXISTS trace_p ON trace(project_id, seq);

CREATE TABLE IF NOT EXISTS parties (
  id TEXT PRIMARY KEY, kind TEXT, name TEXT, short TEXT, city TEXT, country TEXT, lang TEXT DEFAULT 'en',
  categories TEXT DEFAULT '[]', services TEXT DEFAULT '[]', profile TEXT DEFAULT '{}', created_at INTEGER
);
CREATE TABLE IF NOT EXISTS threads (
  id TEXT PRIMARY KEY, project_id TEXT, party_id TEXT, line_id TEXT DEFAULT '', topic TEXT DEFAULT 'rfq', service TEXT DEFAULT '',
  status TEXT DEFAULT 'open', offer TEXT DEFAULT 'null', buyer_turns INTEGER DEFAULT 0, busy INTEGER DEFAULT 0, created_at INTEGER, updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS msgs (seq INTEGER PRIMARY KEY AUTOINCREMENT, thread_id TEXT, sender TEXT, text TEXT, payload TEXT DEFAULT 'null', created_at INTEGER);
CREATE INDEX IF NOT EXISTS msgs_t ON msgs(thread_id, seq);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY, project_id TEXT, kind TEXT, title TEXT, body TEXT DEFAULT '', options TEXT DEFAULT '[]', recommended INTEGER DEFAULT 0,
  action TEXT DEFAULT 'null', status TEXT DEFAULT 'open', answer TEXT DEFAULT '', note TEXT DEFAULT '', created_at INTEGER, answered_at INTEGER
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, project_id TEXT, thread_id TEXT, party_id TEXT, kind TEXT, title TEXT, terms TEXT DEFAULT '{}', amount REAL, currency TEXT DEFAULT 'USD',
  status TEXT DEFAULT 'booked', milestones TEXT DEFAULT '[]', number TEXT, ticks INTEGER DEFAULT 0, created_at INTEGER, updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS escrow (
  id TEXT PRIMARY KEY, project_id TEXT, order_id TEXT, milestone INTEGER DEFAULT 0, payee TEXT, amount REAL, currency TEXT DEFAULT 'USD',
  status TEXT DEFAULT 'held', release_on TEXT DEFAULT '', created_at INTEGER, released_at INTEGER
);
CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, n INTEGER);
CREATE TABLE IF NOT EXISTS llm_log (id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT, model TEXT, secs REAL, prompt_tokens INTEGER, completion_tokens INTEGER, ok INTEGER, error TEXT DEFAULT '', created_at INTEGER);
`);

// Columns added later: added to old databases at start-up (skipped if already there)
for (const sql of [`ALTER TABLE approvals ADD COLUMN meta TEXT DEFAULT '{}'`, `ALTER TABLE projects ADD COLUMN lang TEXT DEFAULT ''`, `ALTER TABLE projects ADD COLUMN track TEXT DEFAULT ''`, `ALTER TABLE projects ADD COLUMN answered TEXT DEFAULT '[]'`, `ALTER TABLE projects ADD COLUMN fails INTEGER DEFAULT 0`, `ALTER TABLE msgs ADD COLUMN tr TEXT DEFAULT '{}'`, `ALTER TABLE projects ADD COLUMN currency TEXT DEFAULT ''`, `ALTER TABLE projects ADD COLUMN vat TEXT DEFAULT ''`, `ALTER TABLE projects ADD COLUMN cur_lock INTEGER DEFAULT 0`, `ALTER TABLE projects ADD COLUMN signoff TEXT DEFAULT 'null'`, `ALTER TABLE projects ADD COLUMN sim_gate TEXT DEFAULT ''`, `ALTER TABLE orders ADD COLUMN pay TEXT DEFAULT 'null'`]) { try { db.exec(sql); } catch { /* already there */ } }

export const now = () => Date.now();
export const rid = (p) => p + '_' + crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, '').slice(0, 8).toLowerCase();
export const token = (n = 24) => crypto.randomBytes(n).toString('base64url');
export const J = (s, d = null) => { if (s == null || s === '') return d; try { return JSON.parse(s); } catch { return d; } };
export const S = (o) => JSON.stringify(o ?? null);
export const one = (sql, ...a) => db.prepare(sql).get(...a) || null;
export const all = (sql, ...a) => db.prepare(sql).all(...a);
export const run = (sql, ...a) => db.prepare(sql).run(...a);

// Document number: EQ-SMP-261130-0001
export function nextNumber(prefix) {
  const d = new Date();
  const ymd = String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  const name = `${prefix}-${ymd}`;
  const n = (one('SELECT n FROM counters WHERE name=?', name)?.n || 0) + 1;
  run('INSERT INTO counters(name,n) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET n=excluded.n', name, n);
  return `EQ-${name}-${String(n).padStart(4, '0')}`;
}

export class Fail extends Error { constructor(code, msg, status = 400) { super(msg || code); this.code = code; this.status = status; } }
export const need = (c, code, msg, status) => { if (!c) throw new Fail(code, msg, status); };
