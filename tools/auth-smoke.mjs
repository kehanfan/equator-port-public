#!/usr/bin/env node
// Sign up / sign in / sign out / change password / merge an anonymous project into the signed-in account / new page addresses (2026-12-02 site completion)
//   node --no-warnings tools/auth-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4362, BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'eq-auth-'));
const srv = spawn(process.execPath, ['--no-warnings', 'server/main.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), AGENT_DATA: DATA, AGENT_NO_LLM: '1', AGENT_DEV: '1', AGENT_TICK_MS: '600000' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 50 && !/http:\/\/127\.0\.0\.1/.test(log); i++) await sleep(200);

class Browser {
  cookie = '';
  async req(m, p, body, raw) {
    const r = await fetch(BASE + p, { method: m, headers: { 'content-type': 'application/json', cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const c of r.headers.getSetCookie?.() || []) {
      const [kv] = c.split(';'); const [k, v] = kv.split('=');
      const jar = Object.fromEntries(this.cookie.split('; ').filter(Boolean).map(x => x.split('=')));
      if (/Max-Age=0/.test(c)) jar[k] = undefined; else jar[k] = v;
      this.cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    }
    const t = await r.text(); let b; try { b = JSON.parse(t); } catch { b = t; }
    return { status: r.status, body: b, type: r.headers.get('content-type') || '' };
  }
}
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };

try {
  const A = new Browser();
  const me0 = (await A.req('GET', '/api/me')).body;
  ok(me0.user?.id && me0.user.registered === false && me0.user.email === '', '1. Opening gives an anonymous account (one tap in), not signed up');
  const p1 = (await A.req('POST', '/api/projects')).body.id;
  ok(!!p1, '2. The anonymous account can open projects');
  ok((await A.req('POST', '/api/auth/signup', { email: 'boss@example.com', password: '123' })).body.error === 'weak_password', '3. Password too short: weak_password');
  ok((await A.req('POST', '/api/auth/signup', { email: 'not-an-email', password: '12345678' })).body.error === 'bad_email', '4. Bad email format: bad_email');
  const su = await A.req('POST', '/api/auth/signup', { email: 'Boss@Example.com', password: 'secret-123', name: 'Test Owner', kind: 'enterprise', org: 'Test Trading Co., Ltd.' });
  ok(su.status === 200 && su.body.user.id === me0.user.id && su.body.user.registered && su.body.user.email === 'boss@example.com', '5. Sign up = the current account gets the email (same id, email stored lowercase)');
  ok(su.body.projects.some(p => p.id === p1), '6. Projects opened before signing up are still there');
  ok(su.body.user.kind === 'enterprise' && su.body.account?.identity?.org === 'Test Trading Co., Ltd.', '7. Enterprise identity and company name were saved');
  const B = new Browser(); await B.req('GET', '/api/me');
  const dup = await B.req('POST', '/api/auth/signup', { email: 'boss@example.com', password: 'another-123' });
  ok(dup.status === 400 && dup.body.error === 'email_taken' && /Sign in instead/.test(dup.body.message), '8. Email already registered: email_taken "... Sign in instead"');
  const lo = await A.req('POST', '/api/auth/logout');
  const me1 = (await A.req('GET', '/api/me')).body;
  ok(lo.status === 200 && me1.user.id !== me0.user.id && !me1.user.registered, '9. After signing out, opening again gives a new anonymous account');
  const p2 = (await A.req('POST', '/api/projects')).body.id;
  ok((await A.req('POST', '/api/auth/login', { email: 'boss@example.com', password: 'wrong-pass' })).status === 401, '10. Wrong password: 401 bad_login');
  const li = await A.req('POST', '/api/auth/login', { email: 'BOSS@example.com', password: 'secret-123' });
  ok(li.status === 200 && li.body.user.id === me0.user.id && li.body.merged === 1, '11. Signing in returns to the original account and merges the 1 project from the anonymous account');
  const me2 = (await A.req('GET', '/api/me')).body;
  ok(me2.user.id === me0.user.id && [p1, p2].every(id => me2.projects.some(p => p.id === id)), '12. Cookie switched: later requests use the signed-in account, both projects are there');
  ok((await A.req('POST', '/api/auth/password', { old: 'nope-nope', new: 'secret-456' })).status === 401, '13. Change password: wrong current password 401');
  ok((await A.req('POST', '/api/auth/password', { old: 'secret-123', new: 'secret-456' })).status === 200, '14. Password changed');
  const C = new Browser();
  ok((await C.req('POST', '/api/auth/login', { email: 'boss@example.com', password: 'secret-456' })).status === 200, '15. The new password signs in');
  ok((await B.req('POST', '/api/auth/password', { old: 'x', new: 'y' })).body.error === 'not_registered', '16. Accounts that are not signed up cannot change a password');
  const D = new Browser(); let last = 0;
  for (let i = 0; i < 11; i++) last = (await D.req('POST', '/api/auth/login', { email: 'boss@example.com', password: 'wrong' + i })).status;
  ok(last === 429, '17. More than 10 failures a minute from the same IP + email: 429');
  // A signed-up account signing up another email: opens a new account
  const su2 = await C.req('POST', '/api/auth/signup', { email: 'second@example.com', password: 'secret-789' });
  ok(su2.status === 200 && su2.body.user.id !== me0.user.id && su2.body.user.email === 'second@example.com', '18. A signed-up account signing up a new email: opens a new account');
  ok((await C.req('GET', '/api/me')).body.user.email === 'second@example.com', '19. And switches to the new account');
  for (const pth of ['/login', '/signup', '/forgot', '/projects', '/account', '/pricing', '/help', '/guide', '/terms', '/privacy', '/no/such/page']) {
    const r = await A.req('GET', pth);
    if (!(r.status === 200 && /text\/html/.test(r.type))) { ok(false, `20. ${pth} did not return the page (${r.status})`); break; }
  }
  ok(true, '20. New page addresses and unknown addresses all return the app shell (the front end draws the 404)');
  ok((await A.req('GET', '/api/no-such-api')).status === 404, '21. Unknown API endpoints still return 404');
} catch (e) { fail++; console.log('  ✗ Error', e); }
finally { srv.kill(); fs.rmSync(DATA, { recursive: true, force: true }); }
console.log(fail ? `\n${pass} passed, ${fail} failed` : `\n${pass} steps all passed`);
if (fail) { console.log(log.slice(-1500)); process.exit(1); }
