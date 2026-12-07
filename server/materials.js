// Reading materials (forked from the equator-port brief entry): anything the user drops into the brief is read first; what is read is written under the material (expandable on the page) and given to the model as evidence when filling in the brief.
//   Images -> vision model + on-device OCR; PDF -> text layer, or rendered to images when there is none (drawings, scans); video -> a few frames;
//   Word / Excel / PPT -> unzip and read the text; STL -> measure the bounding box; STEP / DXF -> read the header and the text on the drawing; links -> read the title and description.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { MAC, toJpeg as toJpegX, pdfTextLinux, pdfPagesLinux, framesLinux } from './sys.js';   // On the Linux server: ImageMagick / poppler / ffmpeg
import { ROOT, run, now, S, one } from './db.js';
import { look as llmLook } from './llm.js';
import { extOf, bump } from './store.js';

const CACHE = path.join(ROOT, '.cache');

function sh(cmd, args, timeout = 120000) {
  return new Promise((resolve, reject) => execFile(cmd, args, { maxBuffer: 16 << 20, timeout }, (e, out, err) => e ? reject(Object.assign(e, { stderr: err })) : resolve(out)));
}

const building = new Map();
async function tool(name) {
  const bin = path.join(CACHE, name), src = path.join(ROOT, 'server', 'swift', name + '.swift');
  if (fs.existsSync(bin) && fs.statSync(bin).mtimeMs >= fs.statSync(src).mtimeMs) return bin;
  if (!building.has(name)) building.set(name, (async () => {
    fs.mkdirSync(CACHE, { recursive: true });
    const tmp = bin + '.' + process.pid + '.tmp';
    await sh('xcrun', ['swiftc', '-O', src, '-o', tmp], 300000);
    fs.renameSync(tmp, bin);
  })().finally(() => building.delete(name)));
  await building.get(name);
  return bin;
}

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'eq-read-'));

// Shrink images to a JPEG within 1600 (macOS built-in sips; HEIC works too)
async function toJpeg(file, max = 1600) {
  const out = path.join(tmpDir(), 'img.jpg');
  return (await toJpegX(file, out, max)) || file;
}
const dataUrl = (file) => `data:image/${/\.png$/i.test(file) ? 'png' : 'jpeg'};base64,` + fs.readFileSync(file).toString('base64');

// Vision model: looks at one or more images, returns a bullet list in English
export async function look(files, prompt) {
  return llmLook(files, prompt, async (f) => dataUrl(await toJpeg(f)));
}

// On-device OCR (Vision) and PDF text layer (PDFKit): the compiled helpers live in .cache/
async function ocrImage(file) {
  if (process.platform !== 'darwin') return [];
  return JSON.parse((await sh(await tool('ocr'), [file])) || '[]');
}
async function pdfText(file) {
  if (!MAC) return pdfTextLinux(file);
  return String(await sh(await tool('pdftext'), [file])).trim();
}

const LOOK = 'This is a file a buyer put into their brief (they want to make or buy something). First say what it is (product photo, design draft, hand sketch, engineering drawing, reference product, packaging, business card, screenshot, factory floor...). If it is an illustration or a scene, first say how many characters / objects are in it, what animal or thing each one is (for example a sandworm, a hamster, a robot), which is the main one, and each one\'s shape, colors, patterns and accessories. Then list, item by item, everything useful for making or buying it: category, look and structure, sizes and markings, materials, colors, text and logos on it, quantity, model numbers, requirements. If something cannot be made out, write "unclear"; do not guess. English, bullet list, at most 120 words.';

// Audio: transcribed on this machine (FunASR SenseVoice; never leaves this machine). If it is not installed, say so (2026-12-01 report X2)
const ASR_PY = path.join(os.homedir(), '.local/share/equator-asr/venv/bin/python');
async function readAudio(file, id) {
  let dur = 0;
  try { dur = Math.round(Number((String(await sh('afinfo', [file], 30000)).match(/estimated duration: ([\d.]+)/) || [])[1]) || 0); } catch { /* no duration is fine */ }
  if (!fs.existsSync(ASR_PY)) return { reading: 'Recording received (on-device transcription is not installed on this machine; you can use voice input in the chat)', meta: { duration: dur } };
  const wav = path.join(tmpDir(), 'a.wav');
  try {
    await sh('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', file, wav], 120000);
    const out = JSON.parse(String(await sh(ASR_PY, ['-I', path.join(ROOT, 'tools', 'asr', 'asr.py'), wav], 600000)).trim().split('\n').pop());
    if (!out.text || out.lang === 'nospeech') return { reading: 'No speech heard in the recording', meta: { duration: dur } };
    return { reading: `Recording transcript (on-device${dur ? ', ' + dur + ' s' : ''}):\n${out.text}`, meta: { duration: dur, asr_lang: out.lang } };
  } catch (e) { return { reading: 'Recording received; transcription failed: ' + String(e.message).slice(0, 80), meta: { duration: dur } }; }
}

// ───────── File types ─────────
// Summaries are written in English (the product is English only)
const lookFor = () => LOOK;   // English only
async function readImage(file, lang) {
  let ocr = '';
  try { ocr = (await ocrImage(file)).map(b => b.text).join(' ').slice(0, 800); } catch { /* OCR failure is fine */ }
  const seen = await look([file], lookFor(lang) + (ocr ? `\n\n(On-device OCR read: ${ocr})` : ''));
  return { reading: seen || (ocr ? 'Text on the image: ' + ocr : 'Image received (no vision model connected; content not read)'), meta: { ocr: ocr.slice(0, 400) } };
}

// Render a preview of a PDF's first pages (also used for the platform's spec sheets)
export async function pdfPreviews(file, outDir, n = 3) {
  try { return MAC ? JSON.parse(await sh(await tool('pdfpages'), [file, outDir, String(n)])) : await pdfPagesLinux(file, outDir, n); } catch { return { pages: 0, images: [] }; }
}
async function readPdf(file, outDir, lang) {
  let text = '';
  try { text = await pdfText(file); } catch { /* no text layer */ }
  let pages = { pages: 0, images: [] };
  try { pages = MAC ? JSON.parse(await sh(await tool('pdfpages'), [file, outDir, '3'])) : await pdfPagesLinux(file, outDir, 3); } catch { /* could not render */ }
  let seen = '';
  if (pages.images?.length && (text.length < 400 || /drawing|dwg|dimension|mm/i.test(text))) {
    seen = await look(pages.images, lookFor(lang) + '\nThese are the first pages of one PDF; if it is an engineering drawing, list every dimension, tolerance, material and surface finish shown.');
  }
  const parts = [];
  if (seen) parts.push(seen);
  if (text) parts.push('Text layer (excerpt): ' + text.replace(/\s+\n/g, '\n').slice(0, 2400));
  return { reading: parts.join('\n\n') || 'PDF received (no text could be read)', meta: { pages: pages.pages || 0, text_len: text.length, previews: pages.images || [] } };
}

async function readVideo(file, outDir, lang) {
  const d = outDir;
  let r = { duration: 0, frames: [] };
  try { r = MAC ? JSON.parse(await sh(await tool('frames'), [file, d, '5'])) : await framesLinux(file, d, 5); } catch (e) { return { reading: 'Video received (no frames could be taken: ' + String(e.message).slice(0, 80) + ')', meta: {} }; }
  const seen = r.frames.length ? await look(r.frames, lookFor(lang) + `\nThese are ${r.frames.length} frames taken evenly from a ${Math.round(r.duration)}-second video, in order; say what the video shows.`) : '';
  return { reading: seen || 'Video received', meta: { duration: Math.round(r.duration), frames: r.frames } };
}

// zip (docx / xlsx / pptx): read only the central directory, unzip what is needed
function unzip(buf) {
  let i = buf.length - 22;
  while (i >= 0 && buf.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < 0) throw new Error('not_zip');
  const n = buf.readUInt16LE(i + 10); let p = buf.readUInt32LE(i + 16);
  const out = new Map();
  for (let k = 0; k < n; k++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString('utf8');
    out.set(name, () => { const ln = buf.readUInt16LE(lho + 26), le = buf.readUInt16LE(lho + 28); const d = buf.slice(lho + 30 + ln + le, lho + 30 + ln + le + csize); return (method === 8 ? zlib.inflateRawSync(d) : d).toString('utf8'); });
    p += 46 + nl + el + cl;
  }
  return out;
}
const xmlText = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function readOffice(file) {
  const e = extOf(file), z = unzip(fs.readFileSync(file));
  if (e === 'docx') {
    const x = z.get('word/document.xml')?.() || '';
    return x.split(/<\/w:p>/).map(p => xmlText(p.replace(/<w:tab\/>/g, '\t'))).filter(s => s.trim()).join('\n');
  }
  if (e === 'pptx') {
    const slides = [...z.keys()].filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
    return slides.map((k, i) => `Page ${i + 1}: ` + (z.get(k)().match(/<a:t>[^<]*<\/a:t>/g) || []).map(xmlText).join(' ')).join('\n');
  }
  if (e === 'xlsx') {
    const ss = (z.get('xl/sharedStrings.xml')?.() || '').split(/<\/si>/).map(si => (si.match(/<t[^>]*>[^<]*<\/t>/g) || []).map(xmlText).join(''));
    const sheets = [...z.keys()].filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort();
    const rows = [];
    for (const sk of sheets.slice(0, 3)) {
      rows.push(`# ${sk.match(/sheet\d+/)[0]}`);
      for (const r of (z.get(sk)().match(/<row[^>]*>[\s\S]*?<\/row>/g) || []).slice(0, 150)) {
        const cells = (r.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []).map(c => {
          const v = (c.match(/<v>([^<]*)<\/v>/) || [])[1] ?? xmlText((c.match(/<is>[\s\S]*?<\/is>/) || [''])[0]);
          return /t="s"/.test(c) ? (ss[Number(v)] ?? '') : v;
        });
        if (cells.some(x => String(x).trim())) rows.push(cells.join('\t'));
      }
    }
    return rows.join('\n');
  }
  return '';
}

function readStl(file) {
  const b = fs.readFileSync(file);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const add = (x, y, z) => { [x, y, z].forEach((v, i) => { if (v < min[i]) min[i] = v; if (v > max[i]) max[i] = v; }); };
  let tris = 0;
  const head = b.slice(0, 80).toString('utf8');
  const n = b.length >= 84 ? b.readUInt32LE(80) : 0;
  if (b.length === 84 + n * 50 && n > 0) {
    tris = n;
    for (let t = 0; t < n; t++) { const o = 84 + t * 50 + 12; for (let v = 0; v < 3; v++) add(b.readFloatLE(o + v * 12), b.readFloatLE(o + v * 12 + 4), b.readFloatLE(o + v * 12 + 8)); }
  } else {
    const s = b.toString('utf8');
    for (const m of s.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) add(+m[1], +m[2], +m[3]);
    tris = (s.match(/facet normal/g) || []).length;
  }
  if (!isFinite(min[0])) return { text: 'This is an STL model, but no vertices could be read', meta: {} };
  const size = max.map((v, i) => Math.round((v - min[i]) * 10) / 10);
  return { text: `STL 3D model: ${tris} faces; bounding box ${size.join(' × ')} (units as in the file, usually mm).${/solid/.test(head) ? ' File name: ' + head.replace(/^solid\s*/, '').trim().slice(0, 60) : ''}`, meta: { bbox: size, tris } };
}

function readStep(file) {
  const s = fs.readFileSync(file, 'utf8').slice(0, 200000);
  const pick = (re) => [...s.matchAll(re)].map(m => m[1]).filter(Boolean);
  const names = [...new Set(pick(/PRODUCT\s*\(\s*'([^']*)'/g))].slice(0, 12);
  const desc = pick(/FILE_DESCRIPTION\s*\(\s*\(\s*'([^']*)'/g)[0] || '';
  const fname = pick(/FILE_NAME\s*\(\s*'([^']*)'/g)[0] || '';
  const sys = pick(/FILE_NAME\s*\([^;]*?'([^']*)'\s*,\s*'[^']*'\s*\)\s*;/g)[0] || '';
  return `STEP 3D model. File name: ${fname || '—'}; description: ${desc || '—'}; parts: ${names.join(', ') || '—'}${sys ? '; exported from: ' + sys : ''}. An engineer or the factory needs to open it for dimensions.`;
}

function readDxf(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const texts = [];
  for (let i = 0; i < lines.length - 1; i++) if (/^\s*(1|3)\s*$/.test(lines[i]) && /TEXT|MTEXT|DIMENSION/.test(lines.slice(Math.max(0, i - 40), i).join(' '))) { const t = lines[i + 1].replace(/\\P/g, ' ').replace(/\\[A-Za-z][^;]*;/g, '').trim(); if (t) texts.push(t); }
  return `DXF 2D drawing. Text and markings on it: ${[...new Set(texts)].slice(0, 60).join('; ') || 'none read'}.`;
}

async function readLink(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) EquatorBriefReader/1.0', 'accept-language': 'en-GB,en;q=0.9' } });
    const html = (await r.text()).slice(0, 400000);
    const meta = (p) => (html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]+content=["']([^"']+)`, 'i')) || [])[1] || '';
    const title = meta('og:title') || (html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '';
    const desc = meta('og:description') || meta('description');
    const image = meta('og:image');
    const host = new URL(url).hostname;
    const reading = [title && `Page title: ${title.trim()}`, desc && `Description: ${desc.trim().slice(0, 400)}`].filter(Boolean).join('\n') || `${host} did not allow the page to be read (only the link was saved)`;
    return { reading, meta: { title: title.trim().slice(0, 200), host, image: /^https:\/\//.test(image) ? image : '' } };
  } catch { return { reading: 'The link did not open or did not allow reading (only the link was saved)', meta: { host: (() => { try { return new URL(url).hostname; } catch { return ''; } })() } }; }
  finally { clearTimeout(t); }
}

const WAIT = { en: 'Received. The model that reads files is unavailable right now; it will read this automatically once it is back.' };
// Read one material and write it back to brief_items
export async function readItem(item, filePath) {
  run('UPDATE items SET status=? WHERE id=?', 'reading', item.id);
  bump(item.project_id);
  let out = { reading: '', meta: {} };
  const lang = one('SELECT lang FROM projects WHERE id=?', item.project_id)?.lang || 'en';
  try {
    if (item.kind === 'link') out = await readLink(item.url);
    else if (item.kind === 'note') out = { reading: '', meta: {} };
    else if (item.kind === 'image' || item.kind === 'generated') {
      // Formats neither browsers nor the vision model take (PSD, TIFF, HEIC): make a JPEG preview first, read that and show it on the page
      if (!/\.(png|jpe?g|webp|gif)$/i.test(filePath)) {
        const outDir = path.join(path.dirname(filePath), item.id + '-views'); fs.mkdirSync(outDir, { recursive: true });
        const pv = path.join(outDir, 'f0.jpg');
        await toJpegX(filePath, pv, 2048);   // if it cannot be converted, read the original
        if (fs.existsSync(pv)) { const m0 = JSON.parse(one('SELECT meta FROM items WHERE id=?', item.id)?.meta || '{}'); run('UPDATE items SET meta=? WHERE id=?', S({ ...m0, previews: [pv] }), item.id); bump(item.project_id); }
        out = await readImage(fs.existsSync(pv) ? pv : filePath, lang);
        if (fs.existsSync(pv)) out.meta.previews = [pv];
      } else out = await readImage(filePath, lang);
    }
    else if (item.kind === 'pdf' || item.kind === 'video') {
      const outDir = path.join(path.dirname(filePath), item.id + '-views');
      fs.mkdirSync(outDir, { recursive: true });
      out = item.kind === 'pdf' ? await readPdf(filePath, outDir, lang) : await readVideo(filePath, outDir, lang);
    }
    else if (item.kind === 'doc') {
      const e = extOf(filePath);
      const text = ['docx', 'xlsx', 'pptx'].includes(e) ? readOffice(filePath) : fs.readFileSync(filePath, 'utf8');
      out = { reading: text.trim() ? text.slice(0, 5000) : 'The file is empty', meta: { chars: text.length } };
    } else if (item.kind === 'cad') {
      const e = extOf(filePath);
      if (e === 'stl') { const r = readStl(filePath); out = { reading: r.text, meta: r.meta }; }
      else if (e === 'step' || e === 'stp') out = { reading: readStep(filePath), meta: {} };
      else if (e === 'dxf') out = { reading: readDxf(filePath), meta: {} };
      else out = { reading: `3D / engineering file (.${e}) received; it goes to the engineer or factory as it is.`, meta: {} };
    } else if (item.kind === 'audio') out = await readAudio(filePath, item.id);
    else out = { reading: 'File received; it stays in the brief as it is and goes to the factory or service provider with it.', meta: {} };
  } catch (e) {
    if (e.code === 'nobrain') {   // The model that reads content is unavailable for now: keep it; engine reads it again once the model is back
      run('UPDATE items SET reading=?, status=? WHERE id=?', WAIT.en, 'wait', item.id); bump(item.project_id);
      return { reading: '', meta: {}, wait: true };
    }
    out = { reading: 'Reading failed: ' + String(e.message || e).slice(0, 120) + '. The file is kept as it is.', meta: {} };
  }
  run('UPDATE items SET reading=?, meta=?, status=? WHERE id=?', out.reading, S({ ...(typeof item.meta === 'string' ? JSON.parse(item.meta || '{}') : (item.meta || {})), ...out.meta, read_at: now() }), 'read', item.id);
  bump(item.project_id);
  return out;
}
