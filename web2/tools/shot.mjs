#!/usr/bin/env node
// Background screenshots: starts a headless Chrome (never touches the preview you are looking at), opens the page at several sizes, runs steps, takes screenshots and collects errors.
//   node web2/tools/shot.mjs --base http://127.0.0.1:4371 --to /v2 --sizes 375x812:m,433x649:m,1000x570,1440x900 --out /tmp/shots --name land
//   --token <eqa>   act as this account (the test server needs AGENT_DEV=1 for /api/dev/as)
//   --steps '[{"wait":800},{"scroll":"#s1"},{"click":"..."},{"js":"..."},{"shot":"name"}]'
//   --full          full-page capture (uses the page height)
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const has = (k) => args.includes('--' + k);
const BASE = opt('base', 'http://127.0.0.1:4371'), TO = opt('to', '/v2'), OUT = opt('out', '/tmp/eq-shots'), NAME = opt('name', 'shot');
const SIZES = opt('sizes', '1440x900').split(',').map(s => { const m = s.match(/^(\d+)x(\d+)(:m)?$/); return { w: +m[1], h: +m[2], mobile: !!m[3], tag: s.replace(':m', '') }; });
const steps = JSON.parse(opt('steps', '[]'));
const WAIT = +opt('wait', '2600');
fs.mkdirSync(OUT, { recursive: true });
const port = 9400 + Math.floor(Math.random() * 500), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'eq2-shot-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--hide-scrollbars', '--mute-audio', '--no-first-run', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1500,1000', 'about:blank'], { stdio: 'ignore' });
const errs = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Watchdog: a frozen page never hangs the run
setTimeout(() => { console.log(JSON.stringify({ timeout: true, errs: [...new Set(errs)] })); try { chrome.kill('SIGKILL'); } catch { } try { fs.rmSync(prof, { recursive: true, force: true }); } catch { } process.exit(2); }, +opt('max', '150000')).unref?.();
let tab; for (let i = 0; i < 80 && !tab; i++) { await sleep(200); try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { } }
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let id = 0; const wait = new Map();
ws.onmessage = (ev) => {
  const d = JSON.parse(ev.data);
  if (d.id && wait.has(d.id)) { wait.get(d.id)(d.result || d); wait.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errs.push('exception: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 400));
  if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) errs.push(d.params.type + ': ' + d.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  if (d.method === 'Network.loadingFailed' && !d.params.canceled) errs.push('net: ' + d.params.errorText + ' ' + (d.params.requestId || ''));
  if (d.method === 'Network.responseReceived' && d.params.response.status >= 400 && !/\/api\/projects\/\w+\?v=/.test(d.params.response.url)) errs.push('http ' + d.params.response.status + ' ' + d.params.response.url.slice(0, 160));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? 'ERR ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) : r.result?.value; };
const shoot = async (file, full) => {
  let clip;
  if (full) { const h = await ev('Math.max(document.documentElement.scrollHeight, innerHeight)'); const w = await ev('innerWidth'); clip = { x: 0, y: 0, width: w, height: Math.min(h, 16000), scale: 1 }; }
  const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82, ...(clip ? { clip, captureBeyondViewport: true } : {}) });
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
};
const out = [];
for (const sz of SIZES) {
  await send('Emulation.setDeviceMetricsOverride', { width: sz.w, height: sz.h, deviceScaleFactor: 1, mobile: sz.mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: sz.mobile, maxTouchPoints: sz.mobile ? 5 : 0 });
  const tok = opt('token', '');
  await send('Page.navigate', { url: tok ? `${BASE}/api/dev/as?token=${encodeURIComponent(tok)}&to=${encodeURIComponent(TO)}` : BASE + TO });
  for (let i = 0; i < 60; i++) { await sleep(200); if (await ev(`!!document.querySelector('#app > *')`) === true) break; }
  await sleep(WAIT);
  let n = 0;
  for (const s of steps) {
    if (s.js) out.push(await ev(s.js));
    if (s.click) out.push(await ev(`(() => { const e = document.querySelector(${JSON.stringify(s.click)}); if (!e) return 'no ' + ${JSON.stringify(s.click)}; e.click(); return 'ok'; })()`));
    if (s.scroll) out.push(await ev(`(() => { const e = document.querySelector(${JSON.stringify(s.scroll)}); if (!e) return 'no'; e.scrollIntoView({ block: 'start' }); return 'ok'; })()`));
    if (s.y != null) await ev(`window.scrollTo(0, ${s.y})`);
    if (s.wait) await sleep(s.wait);
    if (s.shot) { await sleep(250); await shoot(path.join(OUT, `${NAME}-${s.shot}-${sz.tag}.jpg`), s.full); n++; }
  }
  if (!n) { await sleep(250); await shoot(path.join(OUT, `${NAME}-${sz.tag}.jpg`), has('full')); }
  const ow = await ev(`(() => { const w = document.documentElement.scrollWidth - innerWidth; return w > 1 ? 'overflow-x ' + w + 'px: ' + [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 6).map(e => e.tagName + '.' + e.className).join(' | ') : ''; })()`);
  if (ow) errs.push(`[${sz.tag}] ${ow}`);
}
console.log(JSON.stringify({ out, errs: [...new Set(errs)] }, null, 1));
ws.close(); chrome.kill(); await sleep(300); fs.rmSync(prof, { recursive: true, force: true });
process.exit(0);
