// Reads a business license (step one of seller sign-up): on-device OCR -> rules pick out fields -> the model fills the gaps (when a model is available). Ported from equator-port/server/ocr/ocr.js;
// the OCR program is this project's server/swift/ocr.swift (compiled to the same .cache/ocr as materials.js). The result is only a pre-fill: the page marks it and the owner checks every field.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './db.js';
import { complete, offline, look } from './llm.js';
import { toJpeg } from './sys.js';

const BIN = path.join(ROOT, '.cache', 'ocr'), SRC = path.join(ROOT, 'server', 'swift', 'ocr.swift');
const sh = (cmd, args, timeout = 120000) => new Promise((resolve, reject) => execFile(cmd, args, { maxBuffer: 8 << 20, timeout }, (e, out, err) => e ? reject(Object.assign(e, { stderr: err })) : resolve(out)));
let building = null;
async function bin() {
  if (fs.existsSync(BIN) && fs.statSync(BIN).mtimeMs >= fs.statSync(SRC).mtimeMs) return BIN;
  building ||= (async () => { fs.mkdirSync(path.dirname(BIN), { recursive: true }); const tmp = BIN + '.' + process.pid + '.lic.tmp'; await sh('xcrun', ['swiftc', '-O', SRC, '-o', tmp], 300000); fs.renameSync(tmp, BIN); })().finally(() => { building = null; });
  await building;
  return BIN;
}
async function ocr(file) { if (process.platform !== 'darwin') return []; return JSON.parse((await sh(await bin(), [file])) || '[]'); }

// Merge into lines (OCR returns separate blocks)
function rows(blocks) {
  const r = [];
  for (const b of blocks) { const last = r[r.length - 1]; if (last && Math.abs(last.y - b.y) < 0.012) last.parts.push(b); else r.push({ y: b.y, parts: [b] }); }
  return r.map(x => x.parts.sort((a, b) => a.x - b.x).map(p => p.text).join(' ').replace(/\s+/g, ' ').trim());
}
// Chinese / Russian labels are written as \u escapes so the source stays English-only; they still match real licenses
const RULES = [
  ['legal_name', [/(?:\u540d\s*\u79f0|\u4f01\u4e1a\u540d\u79f0|Company name|\u041d\u0430\u0438\u043c\u0435\u043d\u043e\u0432\u0430\u043d\u0438\u0435)\s*[:\uff1a]?\s*(.+)/i]],
  ['license_no', [/\b([0-9A-HJ-NPQRTUWXY]{2}\d{6}[0-9A-HJ-NPQRTUWXY]{10})\b/i, /\u7edf\u4e00\u793e\u4f1a\u4fe1\u7528\u4ee3\u7801\s*[:\uff1a]?\s*([0-9A-Z\-]{8,})/i, /(?:Registration (?:No\.?|number)|Company Number|Identification (?:code|number)|\u041e\u0413\u0420\u041d|\u0418\u041d\u041d|\u0411\u0418\u041d)\s*[:\uff1a]?\s*([0-9A-Z\-]{6,})/i]],
  ['reg_address', [/(?:\u4f4f\s*\u6240|\u6ce8\u518c\u5730\u5740|\u8425\u4e1a\u573a\u6240|Registered (?:office|address)|Legal address|\u042e\u0440\u0438\u0434\u0438\u0447\u0435\u0441\u043a\u0438\u0439 \u0430\u0434\u0440\u0435\u0441|\u0410\u0434\u0440\u0435\u0441)\s*[:\uff1a]?\s*(.+)/i]],
  ['legal_rep', [/(?:\u6cd5\u5b9a\u4ee3\u8868\u4eba|\u8d1f\s*\u8d23\s*\u4eba|\u7ecf\u8425\u8005|Director|Legal representative|\u0413\u0435\u043d\u0435\u0440\u0430\u043b\u044c\u043d\u044b\u0439 \u0434\u0438\u0440\u0435\u043a\u0442\u043e\u0440|\u0420\u0443\u043a\u043e\u0432\u043e\u0434\u0438\u0442\u0435\u043b\u044c)\s*[:\uff1a]?\s*(.+)/i]],
  ['main_business', [/(?:\u7ecf\u8425\u8303\u56f4|Business scope|\u0412\u0438\u0434 \u0434\u0435\u044f\u0442\u0435\u043b\u044c\u043d\u043e\u0441\u0442\u0438)\s*[:\uff1a]?\s*(.+)/i]],
];
export function parseFields(lines) {
  const f = {};
  for (const line of lines) for (const [key, res] of RULES) {
    if (f[key]) continue;
    for (const re of res) { const m = line.match(re); if (m && m[1].trim().length > 1) { f[key] = m[1].trim(); break; } }
  }
  if (f.legal_name) f.legal_name = f.legal_name.replace(/\s*(\u7c7b\s*\u578b|Type).*$/, '').trim();
  if (f.legal_rep) f.legal_rep = f.legal_rep.replace(/\s*(\u6ce8\u518c\u8d44\u672c|\u6210\u7acb\u65e5\u671f|Registered capital).*$/, '').trim();
  if (f.reg_address) f.reg_address = f.reg_address.replace(/\s*(\u767b\u8bb0\u673a\u5173|Registration authority).*$/, '').trim();
  if (f.main_business) f.main_business = f.main_business.slice(0, 120);
  for (const k of Object.keys(f)) f[k] = f[k].replace(/\s*[\u25ce\u25cb\u25cf\u25c6\u25a0\u25a1\u25b2\u25b3\u203b]+\s*/g, ' ').trim();
  return f;
}
// When on-device OCR (macOS only) reads nothing, the vision model reads the license directly (12-03 beta: the server is Linux with no OCR program, every license came back empty and not one seller could sign up)
async function readByVision(file) {
  if (offline()) return {};
  let f = file;
  if (!/\.(png|jpe?g|webp)$/i.test(file)) { try { const out = file.replace(/\.[^.]+$/, '') + '.read.jpg'; await toJpeg(file, out, 2000); f = out; } catch { return {}; } }
  const mime = /\.png$/i.test(f) ? 'image/png' : /\.webp$/i.test(f) ? 'image/webp' : 'image/jpeg';
  const toDataUrl = async (x) => `data:${mime};base64,${fs.readFileSync(x).toString('base64')}`;
  const t = await look([f], 'This is a company business license or registration certificate (often a Chinese one). Read it and return ONLY JSON with keys legal_name, license_no, reg_address, legal_rep, main_business. Write every value in English: translate Chinese text, and write Chinese names in Hanyu Pinyin. Copy numbers and codes exactly. Empty string if a field is not on the image. No explanations.', toDataUrl).catch(() => '');
  try { const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1) || '{}'); return Object.fromEntries(['legal_name', 'license_no', 'reg_address', 'legal_rep', 'main_business'].filter(k => typeof j[k] === 'string' && j[k].trim()).map(k => [k, j[k].trim().slice(0, k === 'main_business' ? 120 : 160)])); } catch { return {}; }
}
const NOTHING = 'Could not read the text. Fill in the fields below from the license (full company name and license number are required)';

export async function readLicense(file) {
  let lines = [];
  try { lines = rows(await ocr(file)); } catch (e) { lines = []; }
  if (!lines.length) {
    const fields = await readByVision(file);
    return Object.keys(fields).length ? { fields, lines: [], by: 'vision' } : { fields: {}, lines: [], error: NOTHING };
  }
  const fields = parseFields(lines);
  const need = ['legal_name', 'license_no', 'reg_address', 'legal_rep'].filter(k => !fields[k]);
  if (need.length && lines.length && !offline()) {
    try {
      const m = await complete({ who: 'license', json: true, maxTokens: 800, temperature: 0, timeout: 60000, messages: [
        { role: 'system', content: 'Extract fields from OCR text of a company registration certificate / business license. Return JSON with keys legal_name, license_no, reg_address, legal_rep, main_business (strings, empty if absent). Copy text exactly as printed; never invent.' },
        { role: 'user', content: lines.join('\n').slice(0, 6000) }] });
      const t = String(m.content || ''), j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1) || '{}');
      for (const k of need) if (j[k]) fields[k] = String(j[k]).trim();
    } catch { /* if the model fails, rules only */ }
  }
  // Keep only what is really on the license: every value must be found in the recognized text
  const blob = lines.join(' ').replace(/\s+/g, '');
  for (const k of Object.keys(fields)) { const v = String(fields[k]).replace(/\s+/g, ''); if (!blob.includes(v.slice(0, Math.min(6, v.length)))) delete fields[k]; }
  return { fields, lines: lines.slice(0, 40) };
}
