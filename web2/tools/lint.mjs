#!/usr/bin/env node
// Page lint: opens every page on wide and phone sizes and looks for hard layout faults. Run it after every round of changes.
//   node web2/tools/lint.mjs                         all pages
//   node web2/tools/lint.mjs --pages /,/pricing --sizes 375x812:m
//   node web2/tools/lint.mjs --pages /p/pj_xxx --profile <drive.mjs used profile>   check a project page (needs that account)
// Checks: horizontal overflow · overlapping text · clipped text · any Chinese text left on the page · headings and paragraphs ending with one or two words · characters used as icons (▶ ✓ ✗ ×) · .b on something that is not a button (turns into a black pill) · tap targets that are too small on phones
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const BASE = opt('base', 'http://127.0.0.1:4350');
const PAGES = opt('pages', '/,/login,/signup,/forgot,/projects,/account,/pricing,/help,/guide,/terms,/privacy,/seller,/nope').split(',');
const LANGS = ['en'];
const HIDE = opt('hide', '');
const SIZES = opt('sizes', '1440x900,820x1180,375x812:m').split(',').map(s => { const m = s.match(/^(\d+)x(\d+)(:m)?$/); return { w: +m[1], h: +m[2], mobile: !!m[3], tag: m[1] }; });
const keep = !!opt('profile'); const prof = opt('profile') || fs.mkdtempSync(path.join(os.tmpdir(), 'eq2-lint-'));
const port = 9400 + Math.floor(Math.random() * 500);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--hide-scrollbars', '--mute-audio', '--no-first-run', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1500,1000', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bye = async (c) => { try { chrome.kill(); } catch { } await sleep(300); if (!keep) try { fs.rmSync(prof, { recursive: true, force: true }); } catch { } process.exit(c); };
setTimeout(() => { console.log('timed out'); bye(2); }, +opt('max', '560000')).unref?.();
let tab; for (let i = 0; i < 80 && !tab; i++) { await sleep(200); try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { } }
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let id = 0; const wait = new Map(); const jsErr = [];
ws.onmessage = (ev) => { const d = JSON.parse(ev.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d.result || d); wait.delete(d.id); } if (d.method === 'Runtime.exceptionThrown') jsErr.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).split('\n')[0].slice(0, 160)); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Page.enable');
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? 'ERR ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) : r.result?.value; };

const CHECK = `(async () => {
  const out = []; const lang = document.documentElement.lang || 'en'; const mobile = innerWidth < 500;
  const CJK = /[\\u3000-\\u303f\\u4e00-\\u9fff\\uff00-\\uffef]/; const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).opacity !== '0'; };
  const tx = (e) => (e.innerText || e.textContent || '').replace(/\\s+/g, ' ').trim();
  const sel = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).slice(0, 2).join('.') : '');
  // scroll through the page once so anything that appears on scroll is there
  for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * .8) { scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } scrollTo(0, 0);
  // 1 horizontal overflow
  const ow = document.documentElement.scrollWidth - innerWidth; if (ow > 1) out.push('Horizontal overflow ' + ow + 'px: ' + [...document.querySelectorAll('body *')].filter(e => vis(e) && e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.sp-pick, .road, .cmpw, .tnav')).slice(0, 3).map(sel).join(' | '));
  // Covered buttons: tap the centre of every clickable thing on the first screen; the hit must be the thing itself (a Start button once sat under the canvas at 761-900px and nobody could start a project)
  { const top = (document.querySelector('header.top')?.getBoundingClientRect().bottom || 0) + 2; const cov = [];
    for (const e of document.querySelectorAll('button, a[href], [role=button], input:not([type=hidden]), textarea')) {
      if (!vis(e) || e.disabled || e.closest('[hidden], .umenu, .mod, .toast, [aria-hidden=true]') || getComputedStyle(e).pointerEvents === 'none') continue;
      const r = e.getBoundingClientRect(); if (r.top < top || r.bottom > innerHeight - 2 || r.left < 0 || r.right > innerWidth) continue;
      const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (h && h !== e && !e.contains(h) && !h.contains(e) && !h.closest('.toast')) cov.push((tx(e) || e.getAttribute('aria-label') || e.placeholder || sel(e)).slice(0, 16) + '←' + sel(h));
    }
    if (cov.length) out.push('Covered, cannot be tapped (' + cov.length + '): ' + cov.slice(0, 5).join(' | ')); }
  // 2 neighbouring text overlapping
  const seen = new Set();
  for (const p of document.querySelectorAll('li, div, p, span, header, button, a, td, figcaption')) {
    const kids = [...p.children].filter(c => vis(c) && tx(c) && getComputedStyle(c).position !== 'absolute'); if (kids.length < 2 || kids.length > 10) continue;
    for (let i = 0; i < kids.length - 1; i++) { const a = kids[i].getBoundingClientRect(), b = kids[i + 1].getBoundingClientRect();
      const vo = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top), ho = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      if (vo > Math.min(a.height, b.height) * .6 && ho > 4 && a.left < b.left && a.right < b.right && !kids[i].contains(kids[i + 1])) { const k = tx(kids[i]).slice(0, 14) + '↔' + tx(kids[i + 1]).slice(0, 14); if (!seen.has(k)) { seen.add(k); out.push('Text overlaps: "' + k + '" ' + sel(p)); } } }
  }
  // 3 clipped text (no ellipsis)
  for (const e of document.querySelectorAll('b, span, p, h1, h2, h3, a, button, td, dd')) { if (!vis(e) || e.children.length || !tx(e)) continue; const cs = getComputedStyle(e); if (e.scrollWidth > e.clientWidth + 3 && cs.overflow !== 'visible' && cs.textOverflow !== 'ellipsis' && cs.display !== 'inline') out.push('Clipped text: "' + tx(e).slice(0, 24) + '" ' + sel(e)); }
  // 3b text wider than its cell, spilling into the next one (grid / flex cells)
  for (const e of document.querySelectorAll('span, b, em, dt, i')) { if (!vis(e) || e.children.length || tx(e).length < 3) continue; const pd = e.parentElement && getComputedStyle(e.parentElement).display; if (!/grid|flex/.test(pd || '')) continue; if (e.scrollWidth > e.clientWidth + 3 && getComputedStyle(e).overflow === 'visible' && getComputedStyle(e).whiteSpace !== 'nowrap') out.push('Text wider than its cell: "' + tx(e).slice(0, 20) + '" ' + sel(e)); }
  // 4 any Chinese text left on the page (the product is English only)
  { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const miss = new Set(); while (w.nextNode()) { const n = w.currentNode; const pe = n.parentElement; if (!pe || pe.closest('[data-raw], textarea, script, style, .lng') || !vis(pe)) continue; if (CJK.test(n.nodeValue)) miss.add(n.nodeValue.trim().slice(0, 26)); }
    for (const el of document.querySelectorAll('[placeholder]')) if (vis(el) && CJK.test(el.placeholder)) miss.add('placeholder: ' + el.placeholder.slice(0, 20));
    if (miss.size) out.push('Chinese text on the page (' + miss.size + '): ' + [...miss].slice(0, 6).join(' | ')); }
  // 5 last line holds only one or two words
  for (const e of document.querySelectorAll('h1, h2, h3, .pg-hd p, .chh p, .sub, .lede span')) { if (!vis(e) || tx(e).length < 8) continue; const r = document.createRange(); r.selectNodeContents(e); const rects = [...r.getClientRects()].filter(x => x.width > 1); if (rects.length < 2) continue; const lines = []; for (const x of rects) { const l = lines.find(y => Math.abs(y.top - x.top) < 6); if (l) { l.left = Math.min(l.left, x.left); l.right = Math.max(l.right, x.right); } else lines.push({ top: x.top, left: x.left, right: x.right }); }
    if (lines.length >= 2) { const last = lines.sort((a, b) => a.top - b.top).at(-1); const fs = parseFloat(getComputedStyle(e).fontSize); if (last.right - last.left < fs * 3.2) out.push('Orphan: "…' + tx(e).slice(-10) + '" ' + sel(e)); } }
  // 6 characters used as icons
  { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const g = new Set(); while (w.nextNode()) { const n = w.currentNode, t = n.nodeValue.trim(); if (t.length <= 2 && /^[▶►✓✔✗✕✖×☑★●]+$/.test(t) && n.parentElement && vis(n.parentElement) && !n.parentElement.closest('[data-raw]')) g.add(t + ' ' + sel(n.parentElement)); } if (g.size) out.push('Character used as an icon (' + g.size + '): ' + [...g].slice(0, 5).join(' | ')); }
  // 7 .b on something that is not a button
  { const bad = [...document.querySelectorAll('.b')].filter(e => vis(e) && !/^(BUTTON|A|LABEL)$/.test(e.tagName)); if (bad.length) out.push('.b on a non-button (becomes a black pill): ' + bad.slice(0, 4).map(sel).join(' | ')); }
  // 8 tap targets too small on phones
  if (mobile) { const small = [...document.querySelectorAll('button, a[href], [role=button]')].filter(e => vis(e) && tx(e) && (e.getBoundingClientRect().height < 26)).filter(e => !e.closest('.lng, .sft, .legal, p, .fine, .alt')); if (small.length > 2) out.push('Tap targets under 26px on phones: ' + small.length + ': ' + small.slice(0, 4).map(e => tx(e).slice(0, 10)).join(' | ')); }
  return JSON.stringify(out);
})()`;

// 0 class-name clashes between stylesheets (a short name in one file used for something else in another). Only top-level single-class rules are checked
{
  const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const bare = new Map(), used = new Map();   // bare: defined on its own (".x { }") in some file; used: which files' selectors mention the name
  for (const f of ['app.css', 'flow.css', 'account.css', 'seller.css', 'pages.css', 'land2.css']) {
    let t; try { t = fs.readFileSync(path.join(dir, f), 'utf8'); } catch { continue; }
    t = t.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of t.matchAll(/(?:^|[}{])\s*\.([a-zA-Z][\w-]*)\s*\{/g)) { if (!bare.has(m[1])) bare.set(m[1], new Set()); bare.get(m[1]).add(f); }
    for (const m of t.matchAll(/([^{}]+)\{/g)) for (const c of m[1].matchAll(/\.([a-zA-Z][\w-]*)/g)) { if (!used.has(c[1])) used.set(c[1], new Set()); used.get(c[1]).add(f); }
  }
  const OK = new Set(['eb', 'mono', 'lk', 'card', 'row', 'sp', 'small', 'muted', 'fine', 'b', 'c', 'empty', 'seg', 'pill', 'on', 'ok', 'in', 'open', 'done', 'now', 'new', 'sm', 'gh', 'ac', 'full', 'lg', 'spin', 'dots', 'brand', 'top', 'who', 'tb', 'apv', 'ao', 'mod', 'mb', 'mh', 'mc', 'x', 'n', 'k', 'v', 'warn', 'bad', 'ink', 'dash', 'hot', 'me', 'ai', 'p', 'add', 'del', 'ask', 'chg', 'hold', 'go', 'cmp', 'gl-box', 'hide-s', 'toast', 'drop', 'ex', 'num', 'acc', 'tiny', 'from']);
  const hit = [...bare].filter(([k, files]) => !OK.has(k) && k.length <= 4 && [...(used.get(k) || [])].some(f => !files.has(f)));
  if (hit.length) { console.log('■ Short class names also used in other stylesheets (check for clashes; new names should be at least 5 letters)'); for (const [k, v] of hit) console.log(`  · .${k}: defined in ${[...v].join(', ')}; also used in ${[...used.get(k)].filter(f => !v.has(f)).join(', ')}`); }
}
let total = 0;
for (const sz of SIZES) {
  await send('Emulation.setDeviceMetricsOverride', { width: sz.w, height: sz.h, deviceScaleFactor: 1, mobile: sz.mobile });
  for (const lang of LANGS) {
    for (const pg of PAGES) {
      jsErr.length = 0;
      await send('Page.navigate', { url: BASE + pg });
      for (let i = 0; i < 50; i++) { await sleep(150); if (await ev(`!!document.querySelector('#app > *')`) === true) break; }
      const cur = await ev(`localStorage.getItem('eqa-lang') || ''`);
      if (cur !== lang) { await ev(`localStorage.setItem('eqa-lang', ${JSON.stringify(lang)}); location.reload()`); await sleep(600); for (let i = 0; i < 50; i++) { await sleep(150); if (await ev(`!!document.querySelector('#app > *')`) === true) break; } }
      await sleep(+opt('wait', pg === '/' ? '2600' : '1500'));
      if (HIDE) await ev('document.querySelectorAll(' + JSON.stringify(HIDE) + ').forEach(e => e.remove())');   // --hide '#fbk-ann': remove an overlay before checking (e.g. the notice for testers)
      let res; try { res = JSON.parse(await ev(CHECK)); } catch (e) { res = ['Lint script error: ' + String(e).slice(0, 120)]; }
      for (const e of new Set(jsErr)) res.push('Page error: ' + e);
      if (res.length) { total += res.length; console.log(`\n■ ${pg}  ${lang}  ${sz.tag}`); for (const r of res) console.log('  · ' + r); }
    }
  }
}
console.log(total ? `\n${total} issues` : '\nNo issues found');
ws.close(); await bye(0);
