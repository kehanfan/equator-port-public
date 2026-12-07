// Cross-platform helpers (12-02, deployed to the server): on the Mac the built-in tools (sips, Chrome, the small programs in server/swift),
// on the Linux server ImageMagick, poppler (pdftotext / pdftoppm), ffmpeg and chromium (install them with the system package manager).
// Same output as the Mac version: PDF preview {pages, images: [.../p0.png]}, video frames {duration, frames: [.../f0.jpg]}.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const MAC = process.platform === 'darwin';
const sh = (cmd, args, timeout = 120000) => new Promise((res, rej) => execFile(cmd, args, { timeout, maxBuffer: 32 << 20 }, (e, o, er) => e ? rej(Object.assign(e, { stderr: er })) : res(String(o))));
const found = new Map();
export function which(bin) {
  if (!found.has(bin)) { let p = null; try { p = String(execFileSync('which', [bin], { stdio: ['ignore', 'pipe', 'ignore'] })).trim() || null; } catch { } found.set(bin, p); }
  return found.get(bin);
}

// Chrome: PDFs for POs / PIs and spec sheets
export function chromePath() {
  // On the server prefer headless_shell (the chromium-headless package): Fedora / EPEL chromium-browser crashes in crashpad when run as a service user (seen 12-02)
  const c = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/lib64/chromium-browser/headless_shell', '/usr/lib/chromium/headless_shell', '/usr/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].filter(Boolean);
  return c.find(p => fs.existsSync(p)) || null;
}
export async function printPdf(html, pdf, { budget = 0, timeout = 120000 } = {}) {
  const chrome = chromePath(); if (!chrome) throw new Error('No Chrome / Chromium on this machine, so no PDF can be made');
  const args = [...(/headless_shell$/.test(chrome) ? [] : ['--headless=new']), '--disable-gpu', '--no-pdf-header-footer', ...(MAC ? [] : ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none']), ...(budget ? [`--virtual-time-budget=${budget}`] : []), `--print-to-pdf=${pdf}`, 'file://' + html];
  await sh(chrome, args, timeout);
}

// Convert an image to a JPEG with its longest side at max (PSD / HEIC / WebP work too); null if it cannot be converted
const imArgs = (file, out, max) => [file + '[0]', '-auto-orient', '-resize', `${max}x${max}>`, '-quality', '88', out];
export async function toJpeg(file, out, max = 1600) {
  try {
    if (MAC) await sh('sips', ['-Z', String(max), '-s', 'format', 'jpeg', file, '--out', out], 60000);
    else if (which('magick')) await sh('magick', imArgs(file, out, max), 60000);
    else if (which('convert')) await sh('convert', imArgs(file, out, max), 60000);
    else return null;
    return fs.existsSync(out) ? out : null;
  } catch { return null; }
}
export function toJpegSync(file, out, max = 2048) {
  try {
    if (MAC) execFileSync('sips', ['-Z', String(max), '-s', 'format', 'jpeg', file, '--out', out], { timeout: 60000, stdio: 'ignore' });
    else if (which('magick')) execFileSync('magick', imArgs(file, out, max), { timeout: 60000, stdio: 'ignore' });
    else if (which('convert')) execFileSync('convert', imArgs(file, out, max), { timeout: 60000, stdio: 'ignore' });
    else return null;
    return fs.existsSync(out) ? out : null;
  } catch { return null; }
}

// Linux: PDF text layer, the first pages rendered as images, video frames sampled evenly over time
export async function pdfTextLinux(file) {
  if (!which('pdftotext')) return '';
  return (await sh('pdftotext', ['-layout', '-q', file, '-'], 60000)).trim();
}
export async function pdfPagesLinux(file, outDir, n = 3) {
  if (!which('pdftoppm')) return { pages: 0, images: [] };
  fs.mkdirSync(outDir, { recursive: true });
  let pages = 0; try { pages = Number(((await sh('pdfinfo', [file], 30000)).match(/^Pages:\s+(\d+)/m) || [])[1]) || 0; } catch { }
  const want = Math.max(1, Math.min(n, pages || n));
  await sh('pdftoppm', ['-png', '-r', '110', '-f', '1', '-l', String(want), file, path.join(outDir, 'pg')], 120000);
  const made = fs.readdirSync(outDir).filter(f => /^pg-\d+\.png$/.test(f)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  const images = made.map((f, i) => { const to = path.join(outDir, `p${i}.png`); fs.renameSync(path.join(outDir, f), to); return to; });
  return { pages: pages || images.length, images };
}
export async function framesLinux(file, outDir, n = 5) {
  if (!which('ffmpeg') || !which('ffprobe')) throw new Error('ffmpeg is not installed on this machine');
  fs.mkdirSync(outDir, { recursive: true });
  const duration = Number((await sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], 30000)).trim()) || 0;
  const frames = [];
  for (let i = 0; i < n; i++) {
    const t = duration ? (duration * (i + 0.5)) / n : i;
    const out = path.join(outDir, `f${i}.jpg`);
    try { await sh('ffmpeg', ['-y', '-v', 'error', '-ss', String(t.toFixed(2)), '-i', file, '-frames:v', '1', '-vf', 'scale=1280:-2', out], 60000); if (fs.existsSync(out)) frames.push(out); } catch { }
  }
  return { duration, frames };
}
