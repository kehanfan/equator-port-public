#!/usr/bin/env node
// Run an order like a real person: headless Chrome with a kept profile (--profile); types, clicks, waits for the agent, prints what a person can see on the page, takes screenshots and times everything.
// Used to run complex real requests end to end and find where people get stuck or where the logic breaks.
//   node web2/tools/drive.mjs --name s1 --profile /tmp/prof-s1 --to / --steps '[{"type":["#ta-hero","……"]},{"click":".cmp .go"},{"idle":240},{"state":1},{"shot":"a"}]'
// Steps: type [selector, text] · file [file-input selector, path] · click selector · clickText "button text" · idle max seconds (until the agent and the other side are idle) · state prints the page state · shot name · full page · js · wait ms
// Step times go to <out>/<name>.log; the same --profile carries on next time (same account, same project).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const BASE = opt('base', 'http://127.0.0.1:4350'), TO = opt('to', '/'), OUT = opt('out', '/tmp/eq-drive'), NAME = opt('name', 'run');
const [W, H, MOB] = (() => { const m = opt('size', '1440x900').match(/^(\d+)x(\d+)(:m)?$/); return [+m[1], +m[2], !!m[3]]; })();
const steps = JSON.parse(opt('steps', '[]'));
const PROF = opt('profile', path.join(OUT, 'prof-' + NAME));
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(PROF, { recursive: true });
const LOG = path.join(OUT, NAME + '.log');
const t0 = Date.now();
const log = (s) => { const line = `[${new Date().toTimeString().slice(0, 8)} +${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}`; console.log(line); fs.appendFileSync(LOG, line + '\n'); };
const port = 9400 + Math.floor(Math.random() * 500);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${PROF}`, '--hide-scrollbars', '--mute-audio', '--no-first-run', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1500,1000', 'about:blank'], { stdio: 'ignore' });
const errs = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bye = async (code) => { try { chrome.kill(); } catch { } await sleep(300); process.exit(code); };
setTimeout(() => { log('watchdog: timed out'); bye(2); }, +opt('max', '560000')).unref?.();
let tab; for (let i = 0; i < 80 && !tab; i++) { await sleep(200); try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { } }
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let id = 0; const wait = new Map();
ws.onmessage = (ev) => {
  const d = JSON.parse(ev.data);
  if (d.id && wait.has(d.id)) { wait.get(d.id)(d.result || d); wait.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errs.push('exception: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errs.push('console: ' + d.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 200));
  if (d.method === 'Network.responseReceived' && d.params.response.status >= 400 && !/\/api\/projects\/\w+\?v=/.test(d.params.response.url)) errs.push('http ' + d.params.response.status + ' ' + d.params.response.url.replace(BASE, '').slice(0, 120));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? 'ERR ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) : r.result?.value; };
const shoot = async (file, full) => {
  let clip;
  if (full) { const h = await ev('Math.max(document.documentElement.scrollHeight, innerHeight)'); clip = { x: 0, y: 0, width: W, height: Math.min(h, 9000), scale: 1 }; }
  const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80, ...(clip ? { clip, captureBeyondViewport: true } : {}) });
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
};
// Page state: only what a person can see: progress, what waits for you, the last few messages, its questions, open cards, toasts
const STATE = `(() => {
  const S = window.__eq?.S, d = S?.d; const tx = (e) => (e?.innerText || '').replace(/\\s+/g, ' ').trim();
  const q = (s) => [...document.querySelectorAll(s)];
  const o = { url: location.pathname, m: S?.m, tab: S?.tab };
  if (!d) { o.page = tx(document.querySelector('main, #app')).slice(0, 400); return JSON.stringify(o, null, 1); }
  const p = d.project;
  o.title = p.title; o.busy = p.busy || ''; o.live = (p.live?.title || '') + (p.live?.detail ? ' · ' + p.live.detail : '');
  o.road = q('#road li').map(li => (li.classList.contains('now') ? '▶' : li.classList.contains('done') ? '✓' : li.classList.contains('sel') ? '□' : '·') + tx(li)).join(' | ');
  o.waitu = q('#waitu [data-wu], #waitu li, #waitu button').map(tx).filter(Boolean).slice(0, 8);
  o.score = p.score?.score; o.signoff = p.brief?.signoff ? 'v' + p.brief.signoff.v + (p.brief.signoff.stale ? ' changed' : '') : ''; o.todo = (p.brief?.todo || []).length;
  o.lines = (p.lines || []).map(l => l.title + ' ×' + (l.qty ?? '') + ' [' + l.status + (l.deal ? ',' + l.deal : '') + ']');
  o.items = (d.items || []).map(i => i.kind + ':' + (i.meta?.title || i.name || '').slice(0, 24) + '[' + i.status + ']').slice(-8);
  o.chat = (d.chat || []).slice(-4).map(m => m.role + ': ' + String(m.text || '').replace(/\\s+/g, ' ').slice(0, 260));
  o.asks = (p.asks || []).map(a => a.q + ' → ' + a.options.join(' / '));
  o.approvals = (d.approvals || []).filter(a => a.status === 'open').map(a => '[' + a.kind + '] ' + a.title + ' → ' + a.options.map(x => x.label).join(' / '));
  o.threads = (d.threads || []).map(t => (t.party?.short || t.party?.name) + ':' + t.status + (t.phase ? '/' + t.phase : '') + (t.busy ? '(busy)' : ''));
  o.orders = (d.orders || []).map(x => x.number + ':' + x.status);
  o.toast = tx(document.querySelector('#toast.show'));
  o.modal = tx(document.querySelector('#modal')).slice(0, 300);
  o.buttons = q('#pnl button, #pbody button').filter(b => b.offsetParent && !b.disabled).map(tx).filter(t => t && t.length < 28).slice(0, 40).join(' ¦ ');
  return JSON.stringify(o, null, 1);
})()`;
const BUSY = `(() => { const S = window.__eq?.S, d = S?.d; if (!d) return 'nod'; return (d.project.busy ? 'agent:' + d.project.busy : '') + ((d.threads || []).filter(t => t.busy).map(t => t.party?.short || t.party?.name).join(',')) + (S.uploading ? ' up' : '') + ((d.items || []).some(i => ['new', 'reading', 'wait'].includes(i.status)) ? ' item' : ''); })()`;

await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: MOB });
await send('Emulation.setTouchEmulationEnabled', { enabled: MOB, maxTouchPoints: MOB ? 5 : 0 });
await send('Page.navigate', { url: BASE + TO });
for (let i = 0; i < 60; i++) { await sleep(200); if (await ev(`!!document.querySelector('#app > *')`) === true) break; }
if (opt('lang')) { await ev(`localStorage.setItem('eqa-lang', ${JSON.stringify(opt('lang'))}); location.reload()`); await sleep(1500); }
await sleep(+opt('wait', '2200'));
log(`open ${TO}`);
for (const s of steps) {
  if (s.type) { const [sel, text] = s.type; log(`type ${sel}: ${String(text).slice(0, 60)}…`); const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'no ' + ${JSON.stringify(sel)}; e.focus(); const set = Object.getOwnPropertyDescriptor(e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set; set.call(e, ${JSON.stringify(text)}); e.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`); if (r !== 'ok') log('  ' + r); }
  if (s.file) { const [sel, f] = s.file; const doc = await send('DOM.getDocument'); const n = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: sel }); if (!n.nodeId) log('  no ' + sel); else { await send('DOM.setFileInputFiles', { nodeId: n.nodeId, files: [].concat(f) }); log(`file ${sel}: ${[].concat(f).map(x => path.basename(x)).join(', ')}`); } }
  if (s.click) { const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(s.click)}); if (!e) return 'no ' + ${JSON.stringify(s.click)}; e.scrollIntoView({ block: 'center' }); e.click(); return 'ok: ' + (e.innerText || '').replace(/\\s+/g, ' ').slice(0, 50); })()`); log(`click ${s.click} -> ${r}`); }
  if (s.clickText) { const r = await ev(`(() => { const t = ${JSON.stringify(s.clickText)}; const e = [...document.querySelectorAll('button, [role=button], a, summary, label')].filter(b => b.offsetParent && !b.disabled && (b.innerText || '').replace(/\\s+/g, ' ').includes(t)).sort((a, b) => a.innerText.length - b.innerText.length)[0]; if (!e) return 'no button: ' + t; e.scrollIntoView({ block: 'center' }); e.click(); return 'ok: ' + e.innerText.replace(/\\s+/g, ' ').slice(0, 60); })()`); log(`click "${s.clickText}" -> ${r}`); }
  if (s.js) log('js → ' + String(await ev(s.js)).slice(0, 600));
  if (s.wait) await sleep(s.wait);
  if (s.idle) {   // wait until both sides are idle (3 checks in a row, 2 s apart); log how long it took and what it said it was doing
    const start = Date.now(); let quiet = 0, last = '';
    await sleep(1500);
    while (Date.now() - start < s.idle * 1000) {
      const b = await ev(BUSY);
      if (!b) { if (++quiet >= 3) break; } else { quiet = 0; const live = await ev(`(() => { const p = window.__eq?.S?.d?.project; return (p?.live?.title || p?.busy || '') + (p?.live?.detail ? ' · ' + p.live.detail : ''); })()`); if (live && live !== last) { last = live; log(`  … ${b} | ${live}`); } }
      await sleep(2000);
    }
    log(`done after ${((Date.now() - start) / 1000).toFixed(0)} s${quiet >= 3 ? '' : ' (still busy at the time limit)'}`);
  }
  if (s.asks) {   // its questions: answer round by round (option index from pick, the last option if out of range), then wait; at most s.asks rounds
    const pick = s.pick || [0];
    for (let r = 1; r <= s.asks; r++) {
      const qs = JSON.parse(await ev(`JSON.stringify((window.__eq?.S?.d?.project?.asks || []).map(a => ({ q: a.q, n: a.options.length, o: a.options })))`) || '[]');
      if (!qs.length) { log(`round ${r}: no more questions`); break; }
      log(`round ${r}: ${qs.length} questions`);
      for (let i = 0; i < qs.length; i++) { const k = Math.min(pick[(r * 3 + i) % pick.length], qs[i].n - 1); log(`  answer "${qs[i].q.slice(0, 40)}" -> ${qs[i].o[k]}`); await ev(`document.querySelector('[data-q="0"][data-o="${k}"]')?.click()`); await sleep(1200); }
      const start = Date.now(); let quiet = 0; await sleep(1500);
      while (Date.now() - start < 420000) { const b = await ev(BUSY); if (!b) { if (++quiet >= 3) break; } else quiet = 0; await sleep(2000); }
      log(`  round took ${((Date.now() - start) / 1000).toFixed(0)} s, readiness ${await ev('window.__eq?.S?.d?.project?.score?.score')}`);
    }
  }
  if (s.state) { const st = await ev(STATE); console.log(st); fs.appendFileSync(LOG, st + '\n'); }
  if (s.shot) { await sleep(300); const f = path.join(OUT, `${NAME}-${s.shot}.jpg`); await shoot(f, s.full); log(`screenshot ${path.basename(f)}`); }
}
if (errs.length) log('errors: ' + [...new Set(errs)].join(' | '));
ws.close(); await bye(0);
