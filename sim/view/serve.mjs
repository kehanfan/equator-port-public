#!/usr/bin/env node
// Local preview page:/ → view/index.html (add the document header that will be added at publish time),/*.json → sim/*.json
//   PORT=4356 node sim/view/serve.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VIEW = path.dirname(fileURLToPath(import.meta.url));
const SIM = path.resolve(VIEW, '..');
const PORT = Number(process.env.PORT || 4356);
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const name = path.basename(decodeURIComponent(u.pathname));
  if (u.pathname === '/' || name === 'index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end('<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body>' + fs.readFileSync(path.join(VIEW, 'index.html'), 'utf8') + '</body></html>');
  }
  const f = path.join(SIM, name);
  if (name.endsWith('.json') && fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return fs.createReadStream(f).pipe(res); }
  res.writeHead(404); res.end();
}).listen(PORT, () => console.log(`sim view on http://localhost:${PORT}`));
