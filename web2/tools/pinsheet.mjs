// Check that the pins on each exploded image match its parts: one image per object with numbered pins and a "number name" list below. Four per sheet, captured with headless Chrome.
//   node pinsheet.mjs <output dir> [only these object keys, comma-separated]
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const W = '~/work/equator-agent/web2/';
const { OBJECTS } = await import('file://' + W + 'src/objects.js?' + Date.now());
const OUT = process.argv[2]; const only = (process.argv[3] || '').split(',').filter(Boolean);
fs.mkdirSync(OUT, { recursive: true });
const list = OBJECTS.filter(o => !only.length || only.includes(o.k));
const PER = 4, S = 700;
const GRID = process.argv[4] ? Array.from({length:9},(_,i)=>`<u style="position:absolute;left:${(i+1)*10}%;top:0;bottom:0;border-left:1px solid rgba(255,0,80,.55)"></u><u style="position:absolute;top:${(i+1)*10}%;left:0;right:0;border-top:1px solid rgba(255,0,80,.55)"></u><s style="position:absolute;left:${(i+1)*10}%;top:2px;font:700 11px monospace;color:#e0004d;text-decoration:none">.${i+1}</s><s style="position:absolute;top:${(i+1)*10}%;left:2px;font:700 11px monospace;color:#e0004d;text-decoration:none">.${i+1}</s>`).join('') : '';
const pages = [];
for (let i = 0; i < list.length; i += PER) pages.push(list.slice(i, i + PER));
pages.forEach((pg, pi) => {
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:#f3f2ee;font:13px/1.35 -apple-system,"PingFang SC",sans-serif;display:grid;grid-template-columns:${S}px ${S}px;width:${S * 2}px}
    .o{position:relative;width:${S}px} .im{position:relative;width:${S}px;height:${S}px} img{width:100%;height:100%;display:block}
    .p{position:absolute;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:#00aaff;color:#fff;font:700 14px/26px ui-monospace,monospace;text-align:center;box-shadow:0 0 0 2px #fff}
    .t{padding:6px 10px 12px;background:#fff;border-bottom:3px solid #000;min-height:64px} .t b{font-size:16px} .t span{display:inline-block;margin-right:12px;white-space:nowrap}
  </style>${pg.map(o => `<div class="o"><div class="im"><img src="file://${W}assets/obj/${o.k}-exploded.jpg">${GRID}${o.parts.map((p, j) => p.at ? `<i class="p" style="left:${p.at[0] * 100}%;top:${p.at[1] * 100}%">${j + 1}</i>` : '').join('')}</div>
    <div class="t"><b>${o.k} · ${o.name.en}</b><br>${o.parts.map((p, j) => `<span>${j + 1} ${p.name.en}${p.at ? '' : ' (no pin)'}</span>`).join('')}</div></div>`).join('')}`;
  const f = path.join(OUT, `sheet-${pi + 1}.html`); fs.writeFileSync(f, html);
  execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', `--window-size=${S * 2},${(S + 90) * 2}`, `--screenshot=${path.join(OUT, `sheet-${pi + 1}.png`)}`, 'file://' + f], { stdio: 'ignore' });
});
console.log(pages.map((p, i) => `sheet-${i + 1}: ${p.map(o => o.k).join(' ')}`).join('\n'));
