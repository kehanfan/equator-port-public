// Equator Port (formerly Equator Agent, renamed 12-02): http://127.0.0.1:4350
// One page: say what you want to make -> your agent fills in the brief, finds factories and service providers in the network and talks to their agents -> you only decide -> the platform holds the money in escrow and releases it on delivery.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA } from './db.js';
import { handle, send } from './api.js';
import { seedNetwork } from './network.js';
import { startTicks, resume } from './engine.js';
import { offline, probeAll } from './llm.js';
import { deskToken } from './desk.js';
import { gate, gateOn } from './gate.js';   // On the server: link + access code (AGENT_ACCESS_CODE)

const PORT = Number(process.env.PORT || 4350);
const HOST = process.env.HOST || '127.0.0.1';
const WEB = path.join(ROOT, 'web');
const WEB2 = path.join(ROOT, 'web2');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.glb': 'model/gltf-binary', '.mp4': 'video/mp4', '.webm': 'video/webm', '.ktx2': 'image/ktx2', '.wasm': 'application/wasm', '.hdr': 'application/octet-stream' };

function serveStatic(res, file) {
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) return send(res, 404, 'not found');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': /fonts|examples/.test(file) ? 'max-age=86400' : 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  let p; try { p = decodeURIComponent(u.pathname); } catch { return send(res, 400, 'bad path'); }
  if (gateOn && await gate(req, res, u, p)) return;
  if (p.startsWith('/api/') || p === '/desk' || p === '/desk/admin') return handle(req, res, u);
  // The interface is web2/ at /. web/ only keeps the staff desk (/desk), the test console (/desk/admin) and the desk's stylesheet, served under /v1/ (the old /v1 interface was removed with the move to English only)
  if (p.startsWith('/v1/')) { const f1 = path.normalize(path.join(WEB, p.slice(3))); if (!f1.startsWith(WEB)) return send(res, 403, 'no'); return serveOld(res, f1); }
  // /v2 was the address during the comparison; kept so old links still work
  if (p === '/v2' || p === '/v2/' || p.startsWith('/v2/p/') || p === '/v2/seller') return serveStatic(res, path.join(WEB2, 'index.html'));
  if (p.startsWith('/v2/')) { const f2 = path.normalize(path.join(WEB2, p.slice(3))); if (!f2.startsWith(WEB2)) return send(res, 403, 'no'); return serveStatic(res, f2); }
  if (p === '/' || p.startsWith('/p/') || p === '/seller' || /^\/(visit|samples|hub)(\/|$)/.test(p)) return serveStatic(res, path.join(WEB2, 'index.html'));   // /visit factory visits, /samples sample tenders (12-04)   // /seller: seller sign-up and workspace
  // Full site (12-02): sign-up / sign-in, my projects, account, pricing, help, supplier guide, terms, privacy: all front-end pages
  if (/^\/(login|signup|forgot|projects|account|pricing|help|guide|terms|privacy)\/?$/.test(p)) return serveStatic(res, path.join(WEB2, 'index.html'));
  const f = path.normalize(path.join(WEB2, p));
  if (!f.startsWith(WEB2)) return send(res, 403, 'no');
  if (fs.existsSync(f) && fs.statSync(f).isFile()) return serveStatic(res, f);
  const g = path.normalize(path.join(WEB, p));   // Anything the new interface does not have (for example /examples/...) is looked up in the old folder
  if (!g.startsWith(WEB)) return send(res, 403, 'no');
  if (fs.existsSync(g) && fs.statSync(g).isFile()) return serveStatic(res, g);
  // No extension and not found anywhere: serve the home shell; the front end draws the 404
  if (!path.extname(p)) return serveStatic(res, path.join(WEB2, 'index.html'));
  return serveStatic(res, g);
});
// The old interface lives under /v1: its pages and scripts use absolute paths (/app.css, /i18n.js), rewritten to /v1/... when served so they do not pick up the new interface's files of the same name
function serveOld(res, file) {
  if (!/\.(html|js|css)$/.test(file)) return serveStatic(res, file);
  fs.readFile(file, 'utf8', (e, t) => {
    if (e) return send(res, 404, 'not found');
    const out = t.replace(/(href|src)="\/(?!\/|api\/|v1\/)/g, '$1="/v1/').replace(/from '\/(?!v1\/)/g, "from '/v1/").replace(/url\((['"]?)\/(?!\/|v1\/)/g, 'url($1/v1/');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)], 'cache-control': 'no-cache' }); res.end(out);
  });
}
server.requestTimeout = 0;
server.headersTimeout = 65000;

const n = seedNetwork();
resume();
startTicks();
server.listen(PORT, HOST, () => {
  console.log(`Equator Port  http://${HOST}:${PORT}  (data ${DATA})`);
  console.log(`Network: ${n ? 'added ' + n : 'ready'}${offline() ? '; no model key: the agents are not connected' : ''}${gateOn ? '; access code required' : ''}`);
  console.log(`Equator staff desk (people answering tickets): http://${HOST}:${PORT}/desk?t=${deskToken}`);
  // Probe which model provider works at start-up (one in arrears is noted and the other is used)
  if (!offline()) probeAll().then(h => console.log(h.ok ? `Your agent and the other side's agents: ${h.name} (${h.brain})` : `Neither model provider works: ${h.down.map(d => d.provider + d.reason).join(', ')}; checking every 3 minutes, work resumes on its own when one is back`));
});
if (HOST === '127.0.0.1') { const v6 = http.createServer(server.listeners('request')[0]); v6.on('error', () => {}); v6.listen(PORT, '::1'); }
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
