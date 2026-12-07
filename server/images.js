// Image generation (forked from the equator-port brief entry): renderings, three-view drawings, colorways, packaging, style sketches... What comes out is a draft: it goes to the chat for the owner first and joins the materials only when approved.
// Volcano Engine Ark Seedream 5.5; about CNY 0.13 per image (<=2.6 MP), plus CNY 0.05 per image with references; at most AGENT_IMAGE_LIMIT per project; every call is logged to data/images.jsonl.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { toJpegSync } from './sys.js';
import { DATA, run } from './db.js';
import { project, saveProject, addItem, saveFile } from './store.js';

const MODEL = process.env.AGENT_IMAGE_MODEL || 'doubao-seedream-5-5-261028';
export const IMAGE_LIMIT = Number(process.env.AGENT_IMAGE_LIMIT || 12);

function arkKey() {
  if (process.env.AGENT_ARK_KEY) return process.env.AGENT_ARK_KEY;
  for (const f of [os.homedir() + '/.config/equator-agent/ark.env', os.homedir() + '/.config/qnps/key-20261114-unidentified.env']) {
    try { const m = fs.readFileSync(f, 'utf8').match(/^(?:DOUBAO_API_KEY|ARK_API_KEY)=(.+)$/m); if (m) return m[1].trim().replace(/^["']|["']$/g, ''); } catch { /* */ }
  }
  return null;
}
export const canDraw = () => !!arkKey() && process.env.AGENT_NO_LLM !== '1';

const STYLE = {
  render: 'Clean product photography rendering: light grey seamless background, soft studio light, product centered and fully in frame, real material detail, no text, no watermark, no extra props.',
  views: 'Product design sheet: front, side, back and top views of the same product on one image, white background, consistent scale and light, like a factory sampling reference; no captions, no watermark.',
  turnaround: 'Three-view drawing for the factory: front, side, back and top views of the same product, orthographic (no perspective), white background, all views the same scale and aligned side by side, clear lines and colors, no shadows, no text or dimension lines, no watermark.',
  colorways: 'Colorway sheet: the same product from the same angle in the same light, 3-4 colorways side by side, white background, identical shape with only the colors changed, no text, no watermark.',
  packaging: 'Packaging rendering: the product\'s retail packaging (box / blister card / bag, by category), front and side, clear placement of graphics and brand, studio light, light grey background, no watermark; use placeholder text on the pack and do not invent a brand name.',
  scene: 'Lifestyle image: the product in a real setting, natural light, clean frame, product clearly visible, no text, no watermark.',
  flat: 'Flat sketch of a garment / soft good: front and back, black line drawing with light fills, white background, seams, pockets, zips and label positions clear, like the style sketch in a tech pack; no text, no watermark.',
  exploded: 'Exploded view: the main parts pulled apart along one axis so each part\'s shape and how they fit together are clear, white background, no text, no watermark.',
};
export const NAMES = { render: 'Rendering', views: 'Multi-angle design sheet', turnaround: 'Three-view drawing', colorways: 'Colorways', packaging: 'Packaging rendering', scene: 'Lifestyle image', flat: 'Flat sketch', exploded: 'Exploded view' };
const SIZE = { turnaround: '2048x1152', colorways: '2048x1152', exploded: '2048x1152' };

// Reference images: the image model only takes png / jpeg. PSD, TIFF, HEIC and WebP are first converted to jpeg with the built-in macOS sips (2026-12-01: an owner's PSD was not used as a reference and a bee came out)
export function asRef(file) {
  if (!file || !fs.existsSync(file)) return null;
  if (/\.(png|jpe?g)$/i.test(file) && fs.statSync(file).size < 2.5e6) return file;   // Shrink large images first: several base64 originals in one request get cut off (fetch failed)
  const out = path.join(os.tmpdir(), 'eq-ref-' + path.basename(file).replace(/\.[^.]+$/, '') + '-' + fs.statSync(file).size + '.jpg');
  if (fs.existsSync(out)) return out;
  return toJpegSync(file, out, 2048);
}

// Make one draft (a draft by default: it goes to the chat first and joins the materials only when the owner taps "Use this")
export async function draw(project_id, { prompt, style = 'render', refs = [], draft = true, group = '', round = 1, parent = '' }) {
  const p = project(project_id);
  if (p.images_used >= IMAGE_LIMIT) throw new Error(`This project has already made ${IMAGE_LIMIT} images; work with those for now`);
  const key = arkKey();
  if (!key || process.env.AGENT_NO_LLM === '1') throw new Error('The image service has no key');
  run('UPDATE projects SET images_used=images_used+1 WHERE id=?', project_id);
  saveProject(project_id, { busy: 'draw' });
  const body = { model: MODEL, prompt: `${prompt}\n\n${STYLE[style] || STYLE.render}${refs.length ? '\n\nFollow the reference images strictly for shape, proportions, colors and patterns; do not swap in a different object or add characters that are not in the references.' : ''}`, size: SIZE[style] || '1600x1600', response_format: 'url', watermark: false, output_format: 'png' };
  const refData = refs.map(asRef).filter(Boolean).slice(0, 4).map(f => `data:image/${/\.png$/i.test(f) ? 'png' : 'jpeg'};base64,` + fs.readFileSync(f).toString('base64'));
  if (refData.length) body.image = refData.length === 1 ? refData[0] : refData;
  const row = { at: new Date().toISOString(), project_id, style, refs: refData.length };
  const t0 = Date.now();
  try {
    // On a network hiccup (fetch failed) try twice more
    let r; for (let k = 0; k < 3; k++) { try { r = await fetch('https://ark.cn-beijing.volces.com/api/v3/images/generations', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify(body) }); break; } catch (e) { if (k === 2) throw e; await new Promise(res => setTimeout(res, 3000 * (k + 1))); } }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.data?.[0]?.url) throw new Error((j.error?.code || r.status) + ' ' + String(j.error?.message || '').slice(0, 160));
    const buf = Buffer.from(await (await fetch(j.data[0].url)).arrayBuffer());
    const f = saveFile(project_id, `${NAMES[style] || 'image'}-draft-${round}-${Date.now() % 1e6}.png`, buf);
    const price = +(0.13 + 0.05 * refData.length).toFixed(2);
    Object.assign(row, { ok: true, secs: +((Date.now() - t0) / 1000).toFixed(1), price });
    return addItem(project_id, { kind: 'generated', author: 'agent', name: `${NAMES[style] || 'Image'} · draft ${round}`, path: f.path, mime: f.mime, size: f.size,
      meta: { prompt, style, price, refs: refData.length, draft, group, round, parent },
      reading: `${NAMES[style] || 'Image'} made by your agent (an illustration, not a factory photo): ${prompt}`, status: draft ? 'draft' : 'read' });
  } catch (e) {
    run('UPDATE projects SET images_used=MAX(0,images_used-1) WHERE id=?', project_id);
    Object.assign(row, { ok: false, error: String(e.message).slice(0, 200) });
    throw new Error('Image generation failed: ' + String(e.message).slice(0, 120));
  } finally {
    fs.appendFileSync(path.join(DATA, 'images.jsonl'), JSON.stringify(row) + '\n');
    saveProject(project_id, { busy: '' });
  }
}
