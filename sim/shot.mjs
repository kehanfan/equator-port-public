#!/usr/bin/env node
// Background screenshot: launch a headless Chrome, open the buyer’s project with the simulated buyer’s account, click through the steps, then take a screenshot. Do not touch the preview page currently being viewed.
//   node sim/shot.mjs --token <eqa> --to /p/<pid> --size 375x812:mobile --out sim/report/shots/x.png --steps '[{"click":".mtabs [data-m=\"talk\"]"},{"wait":800}]'
//   Steps:{"js":"…"} · {"click":"Selector"} · {"wait":milliseconds} · {"scroll":"Selector"} · {"shot":"file name"}(if left blank, captures the last frame to --out)
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const BASE = opt('base', 'http://localhost:4361');
const size = opt('size', '1280x860'), m = size.match(/^(\d+)x(\d+)(?:@([\d.]+))?(:mobile)?$/), W = +m[1], H = +m[2], DPR = +(m[3] || 2), MOBILE = !!m[4];
const steps = JSON.parse(opt('steps', '[]')), OUT = opt('out', 'shot.png');
const port = 9300 + Math.floor(Math.random() * 600), prof = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'eqa-shot-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--hide-scrollbars', '--mute-audio', '--no-first-run', `--window-size=${Math.max(W, 500)},${H}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tab; for (let i = 0; i < 60 && !tab; i++) { await sleep(200); try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { } }
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let id = 0; const wait = new Map(), errs = [];
ws.onmessage = (ev) => {
  const d = JSON.parse(ev.data);
  if (d.id && wait.has(d.id)) { wait.get(d.id)(d.result || d); wait.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errs.push('exception: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: MOBILE });
if (MOBILE) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? 'ERR ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) : r.result?.value; };
const to = opt('to', '/');
await send('Page.navigate', { url: opt('url', '') || `${BASE}/api/dev/as?token=${encodeURIComponent(opt('token', ''))}&to=${encodeURIComponent(to)}` });   // --url: open a URL directly (e.g. a local report file)
for (let i = 0; i < 60; i++) { await sleep(250); if (await ev(`!!document.querySelector('.msgs, .hero, #app > *')`) === true) break; }
await sleep(1800);
const shoot = async (file) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); };
const out = []; let shot = false;
for (const s of steps) {
  if (s.js) out.push(await ev(s.js));
  if (s.click) out.push(await ev(`(() => { const e = document.querySelector(${JSON.stringify(s.click)}); if (!e) return 'no ' + ${JSON.stringify(s.click)}; e.click(); return 'ok'; })()`));
  if (s.scroll) out.push(await ev(`(() => { const e = document.querySelector(${JSON.stringify(s.scroll)}); if (!e) return 'no'; e.scrollIntoView({ block: 'start' }); return 'ok'; })()`));
  if (s.wait) await sleep(s.wait);
  if (s.shot) { await sleep(300); await shoot(s.shot); shot = true; }
}
if (!shot) { await sleep(300); await shoot(OUT); }
console.log(JSON.stringify({ out, errs }));
ws.close(); chrome.kill(); await sleep(300); fs.rmSync(prof, { recursive: true, force: true });
process.exit(0);
