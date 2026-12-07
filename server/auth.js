// Sign-up, sign-in, sign-out, change password (2026-12-02: "upgrade the whole site, from sign-up to use; fill in every page").
// One click in, as before: opening the site gives an anonymous account (api.js userOf). Sign-up = attach an email and password to the current account; projects, memory and account settings stay with it.
// Sign-in = switch to that account's session; if the anonymous account in hand has projects, they are merged into the account signed in to.
import crypto from 'node:crypto';
import { db, one, all, run, now, token } from './db.js';
import { setIdentity } from './accounts.js';
import { Fail } from './db.js';

for (const sql of [`ALTER TABLE users ADD COLUMN email TEXT DEFAULT ''`, `ALTER TABLE users ADD COLUMN pass TEXT DEFAULT ''`, `ALTER TABLE users ADD COLUMN registered_at INTEGER DEFAULT 0`]) { try { db.exec(sql); } catch { /* already there */ } }
try { db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email) WHERE email != ''`); } catch (e) { console.error('[auth] email index', e.message); }

const err = (code, message, status = 400) => new Fail(code, message, status);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) => `${salt}$${crypto.scryptSync(String(pw), salt, 64).toString('hex')}`;
function check(pw, stored) {
  const [salt, h] = String(stored || '').split('$'); if (!salt || !h) return false;
  const a = Buffer.from(hash(pw, salt).split('$')[1], 'hex'), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const cleanEmail = (e) => String(e || '').trim().toLowerCase().slice(0, 120);
function strong(pw) { if (String(pw || '').length < 8) throw err('weak_password', 'The password needs at least 8 characters'); }

// Same IP + email: at most 10 tries a minute
const TRIES = new Map();
function limit(ip, email) {
  const k = ip + '|' + email, t = now(), xs = (TRIES.get(k) || []).filter(x => t - x < 60000);
  if (xs.length >= 10) throw err('too_many', 'Too many tries. Try again in a minute', 429);
  xs.push(t); TRIES.set(k, xs);
  if (TRIES.size > 5000) for (const [kk, v] of TRIES) if (!v.some(x => t - x < 60000)) TRIES.delete(kk);
}
const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();

// Open a new session and return the set-cookie
function newSession(uid, CK) {
  const tk = token(24);
  run('INSERT INTO sessions(token,user_id,created_at) VALUES(?,?,?)', tk, uid, now());
  return `${CK}=${tk}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${365 * 86400}`;
}
// Move the anonymous account's things into the signed-in account: projects, memory, human tickets, outbound record
function mergeInto(from, to) {
  if (!from || from === to) return 0;
  const n = one('SELECT COUNT(*) n FROM projects WHERE user_id=?', from).n;
  run('UPDATE projects SET user_id=? WHERE user_id=?', to, from);
  run('INSERT OR IGNORE INTO memory(user_id,key,value,updated_at) SELECT ?, key, value, updated_at FROM memory WHERE user_id=?', to, from);
  run('DELETE FROM memory WHERE user_id=?', from);
  for (const t of ['tickets', 'egress']) { try { run(`UPDATE ${t} SET user_id=? WHERE user_id=?`, to, from); } catch { /* no such table */ } }
  return n;
}

export const AUTH_ROUTES = (json, { CK, meView }) => [
  ['POST', /^\/api\/auth\/signup$/, async (req, u, user) => {
    const b = await json(req);
    const email = cleanEmail(b.email);
    if (!EMAIL.test(email)) throw err('bad_email', 'That email address does not look right');
    strong(b.password);
    limit(ipOf(req), email);
    if (one(`SELECT 1 FROM users WHERE email=?`, email)) throw err('email_taken', 'This email is already registered. Sign in instead');
    const kind = ['personal', 'enterprise'].includes(b.kind) ? b.kind : '';
    if (kind === 'enterprise' && !String(b.org || '').trim()) throw err('no_org', 'Add the full company name');
    let uid = user.id, cookie = null;
    if (user.email) {   // The current account is already registered: open a new account
      uid = 'u_' + crypto.randomBytes(5).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
      run('INSERT INTO users(id,name,created_at) VALUES(?,?,?)', uid, 'Owner ' + uid.slice(-4).toUpperCase(), now());
      cookie = newSession(uid, CK);
    }
    run(`UPDATE users SET email=?, pass=?, registered_at=? WHERE id=?`, email, hash(b.password), now(), uid);
    const name = String(b.name || '').trim().slice(0, 30);
    if (name) run('UPDATE users SET name=? WHERE id=?', name, uid);
    if (kind) setIdentity(uid, kind, b.org);
    const me = meView(one('SELECT * FROM users WHERE id=?', uid));
    return cookie ? { ...me, __set_cookie: cookie } : me;
  }],
  ['POST', /^\/api\/auth\/login$/, async (req, u, user) => {
    const b = await json(req);
    const email = cleanEmail(b.email);
    limit(ipOf(req), email);
    const target = email && one('SELECT * FROM users WHERE email=?', email);
    if (!target || !check(b.password, target.pass)) throw err('bad_login', 'Wrong email or password', 401);
    // The account in hand is anonymous (not registered) and has projects: merge them into the account signed in to
    const merged = !user.email && user.id !== target.id ? mergeInto(user.id, target.id) : 0;
    const cookie = user.id === target.id ? null : newSession(target.id, CK);
    return { ok: true, merged, ...meView(one('SELECT * FROM users WHERE id=?', target.id)), ...(cookie ? { __set_cookie: cookie } : {}) };
  }],
  ['POST', /^\/api\/auth\/logout$/, async (req, u, user, _m, ctx) => {
    const t = ctx?.token; if (t) run('DELETE FROM sessions WHERE token=?', t);
    return { ok: true, __set_cookie: `${CK}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` };
  }],
  ['POST', /^\/api\/auth\/password$/, async (req, u, user) => {
    const b = await json(req);
    if (!user.email) throw err('not_registered', 'Not registered yet: add an email and password first');
    if (!check(b.old, user.pass)) throw err('bad_login', 'The current password is not right', 401);
    strong(b.new);
    run('UPDATE users SET pass=? WHERE id=?', hash(b.new), user.id);
    return { ok: true };
  }],
];
