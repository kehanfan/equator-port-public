// Access code (12-02: on the server it is "link + access code": it runs on real models and costs real money, so only people with the code can use it)
// Only active when AGENT_ACCESS_CODE is set (locally, without it, nothing changes). Enter the code once to get a 30-day cookie; after that it is one click in as before, no sign-up.
// The staff desk (/desk) has its own code and does not go through here.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './db.js';

const CODE = String(process.env.AGENT_ACCESS_CODE || '').trim();
const CK = (process.env.AGENT_COOKIE || 'eqa') + '_gate';
const mark = CODE ? crypto.createHash('sha256').update('equator-gate:' + CODE).digest('hex').slice(0, 32) : '';
const tries = new Map();
// Logo: use web2/port-mark.svg (the Equator Port mark) if it exists, otherwise mark.svg
const MARK = fs.existsSync(path.join(ROOT, 'web2', 'port-mark.svg')) ? '/port-mark.svg' : '/mark.svg';
const LOCKUP = fs.existsSync(path.join(ROOT, 'web2', 'port-lockup.svg'));   // The final mark + wordmark (made by the UI session)   // IP -> wrong attempts in the last minute
export const gateOn = !!CODE;

const cookieOf = (req, k) => (String(req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(k + '=')) || '').slice(k.length + 1);
const ipOf = (req) => String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const safeNext = (n) => /^\/[\w\-/?=&.%]*$/.test(String(n || '')) && !String(n).startsWith('//') ? n : '/';
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function page(res, next, err = '') {
  res.writeHead(err ? 401 : 200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Equator Port</title><link rel="icon" href="${MARK}">
<style>:root{--paper:#F3F2EE;--ink:#0B0B0C;--muted:#7A7973;--line:rgba(11,11,12,.15);--bad:#C2410C}*{box-sizing:border-box}html,body{margin:0;height:100%}
body{background:var(--paper);color:var(--ink);font:15px/1.6 Inter,system-ui,-apple-system,'Segoe UI',sans-serif;display:grid;place-items:center;padding:16px}
.c{width:100%;max-width:380px;background:#fff;border:1px solid rgba(11,11,12,.08);border-radius:16px;padding:28px 24px;box-shadow:0 10px 30px -8px rgba(20,20,18,.1)}
.b{display:flex;align-items:center;gap:8px;font:400 22px/1 Georgia,serif;margin:0 0 18px}.b img{width:26px;height:26px}.b img.lu{width:auto;height:28px}
h1{font:400 24px/1.3 Georgia,serif;margin:0 0 6px}p{margin:0 0 16px;color:var(--muted);font-size:13.5px}
input{width:100%;font:inherit;padding:11px 14px;border:1px solid var(--line);border-radius:10px;background:#fff;margin:0 0 10px}input:focus{outline:2px solid rgba(0,170,255,.35);border-color:transparent}
button{width:100%;font:inherit;font-weight:500;padding:11px 16px;border-radius:999px;border:1px solid var(--ink);background:var(--ink);color:#fff;cursor:pointer}
.e{color:var(--bad);font-size:13px;margin:-4px 0 10px}</style></head>
<body><form class="c" method="post" action="/gate">${LOCKUP ? '<div class="b"><img class="lu" src="/port-lockup.svg" alt="Equator Port"></div>' : `<div class="b"><img src="${MARK}" alt="">Equator Port</div>`}
<h1>Your agent for the physical world</h1><p>Private beta: enter the access code to continue. No sign-up needed.</p>
<input name="code" type="password" autocomplete="current-password" placeholder="Access code" aria-label="Access code" autofocus required>
${err ? `<div class="e">${esc(err)}</div>` : ''}<input type="hidden" name="next" value="${esc(safeNext(next))}"><button>Enter</button></form></body></html>`);
}

// Returns true = this request is handled here (the code page, or blocked); false = let it through
export async function gate(req, res, u, p) {
  if (!CODE) return false;
  if (p === '/desk' || p === '/desk/admin' || p.startsWith('/api/desk/') || p === '/mark.svg' || p === '/port-mark.svg' || p === '/port-lockup.svg' || p === '/favicon.ico') return false;
  if (cookieOf(req, CK) === mark) { if (p === '/gate') { res.writeHead(302, { location: safeNext(u.searchParams.get('next')) }); res.end(); return true; } return false; }
  if (p === '/gate' && req.method === 'POST') {
    const ip = ipOf(req), now = Date.now(), t = (tries.get(ip) || []).filter(x => now - x < 60000);
    let body = ''; for await (const c of req) { body += c; if (body.length > 4000) break; }
    const f = new URLSearchParams(body), code = String(f.get('code') || '').trim(), next = f.get('next');
    if (t.length >= 8) { tries.set(ip, t); page(res, next, 'Too many tries. Wait a minute and try again'); return true; }
    const a = crypto.createHash('sha256').update(code).digest(), b = crypto.createHash('sha256').update(CODE).digest();
    if (!crypto.timingSafeEqual(a, b)) { t.push(now); tries.set(ip, t); page(res, next, 'That code is not right'); return true; }
    res.writeHead(303, { location: safeNext(next), 'set-cookie': `${CK}=${mark}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}` });
    res.end(); return true;
  }
  if (p.startsWith('/api/')) { res.writeHead(401, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: 'gate', message: 'Enter the access code first' })); return true; }
  if (p === '/gate' || !/\.\w+$/.test(p)) { page(res, p === '/gate' ? u.searchParams.get('next') : p + (u.search || '')); return true; }
  res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' }); res.end('locked'); return true;
}
