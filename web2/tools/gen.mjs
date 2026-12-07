#!/usr/bin/env node
// Generate assets with Volcano Ark Seedream 5.5. The key is read from a local file only; never printed or written anywhere.
//   node web2/tools/gen.mjs <name> <size 1600x1600> <prompt file> [reference image …]
// Images go to web2/assets/src/<name>.png; each one is logged in web2/assets/gen.jsonl (no key).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'assets', 'src');
const LOG = path.join(HERE, '..', 'assets', 'gen.jsonl');
const [name, size = '1600x1600', promptFile, ...refs] = process.argv.slice(2);
if (!name || !promptFile) { console.error('Usage: gen.mjs <name> <size> <prompt file> [reference image…]'); process.exit(1); }

function key() {
  const f = os.homedir() + '/.config/qnps/key-20261114-unidentified.env';
  const m = fs.readFileSync(f, 'utf8').match(/^(?:DOUBAO_API_KEY|ARK_API_KEY)=(.+)$/m);
  if (!m) throw new Error('No ARK_API_KEY in the key file');
  return m[1].trim().replace(/^["']|["']$/g, '');
}

const prompt = fs.readFileSync(promptFile, 'utf8').trim();
const body = { model: 'doubao-seedream-5-5-261028', prompt, size, response_format: 'url', watermark: false, output_format: 'png' };
const img = refs.map(f => `data:image/${/\.png$/i.test(f) ? 'png' : 'jpeg'};base64,` + fs.readFileSync(f).toString('base64'));
if (img.length) body.image = img.length === 1 ? img[0] : img;
fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const row = { at: new Date().toISOString(), name, size, refs: refs.map(r => path.basename(r)) };
try {
  // retry if the connection fails (nothing sent, nothing charged); retry image downloads too
  const retry = async (fn, n = 6) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { const c = String(e.cause?.code || ''); if (i >= n || !/CONNECT|ECONNRESET|ENOTFOUND|EAI_AGAIN|SOCKET/.test(c)) throw e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); } } };
  const r = await retry(() => fetch('https://ark.cn-beijing.volces.com/api/v3/images/generations', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key() }, body: JSON.stringify(body) }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.data?.[0]?.url) throw new Error((j.error?.code || r.status) + ' ' + String(j.error?.message || '').slice(0, 200));
  const buf = await retry(async () => Buffer.from(await (await fetch(j.data[0].url)).arrayBuffer()), 8);
  const file = path.join(OUT, name + '.png');
  fs.writeFileSync(file, buf);
  Object.assign(row, { ok: true, secs: +((Date.now() - t0) / 1000).toFixed(1), price: +(0.13 + 0.05 * img.length).toFixed(2), bytes: buf.length });
  console.log(JSON.stringify({ ok: true, file, secs: row.secs, price: row.price }));
} catch (e) {
  Object.assign(row, { ok: false, error: (String(e.message) + ' ' + String(e.cause?.code || e.cause?.message || '')).slice(0, 200) });
  console.log(JSON.stringify({ ok: false, error: row.error }));
  process.exitCode = 1;
} finally {
  fs.appendFileSync(LOG, JSON.stringify(row) + '\n');
}
