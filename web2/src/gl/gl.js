// Shared WebGL: one animation loop drives every view (hidden ones are skipped), the renderer, and textures.
// Each texture carries its corner paper colours; the shader maps the image background to the page paper colour, so images have no edges.
// Testing: background tabs get no animation frames; call window.__eqgl.tickAll(1/60) to push one by hand.
import * as THREE from 'three';
export { THREE };

const views = new Set();
let raf = 0, last = 0;
function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
  if (document.hidden) return;
  for (const v of views) if (v.visible) v.tick(dt, now / 1000);
}
export function register(v) { views.add(v); if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
export function unregister(v) { views.delete(v); }
export function tickAll(dt = 1 / 60, n = 1) { for (let i = 0; i < n; i++) for (const v of views) v.tick(dt, performance.now() / 1000 + i * dt); }
window.__eqgl = { tickAll, views };

export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const touch = matchMedia('(hover: none)').matches;

let glOK = null;
export function hasGL() {
  if (glOK != null) return glOK;
  try { const c = document.createElement('canvas'); glOK = !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { glOK = false; }
  return glOK;
}

export function renderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance', stencil: false });
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  r.setClearColor(0x000000, 0);
  return r;
}

// Colour: the shader works on raw sRGB values (no colour-space conversion), so the output matches the CSS colour
export const rgb = (hex) => { const c = new THREE.Color(); c.setStyle(hex, THREE.NoColorSpace); return c; };
export function cssColor(el, prop = 'backgroundColor') {
  let e = el; while (e && e !== document.documentElement) { const v = getComputedStyle(e)[prop]; if (v && !/rgba\(0, 0, 0, 0\)|transparent/.test(v)) return v; e = e.parentElement; }
  return getComputedStyle(document.body)[prop];
}
export function colorOf(css) { const m = String(css).match(/[\d.]+/g) || [243, 242, 238]; return new THREE.Color(+m[0] / 255, +m[1] / 255, +m[2] / 255); }

const cache = new Map();
export function loadTex(url) {
  if (cache.has(url)) return cache.get(url);
  const p = new Promise((res, rej) => {
    const im = new Image(); im.decoding = 'async';
    im.onload = () => {
      // Background field: eight samples around the edge (corners and edge midpoints, each a small averaged patch), the centre is the mean of the midpoints;
      // the shader interpolates each pixel's background. Generated images often have a slight gradient or vignette, so one colour would show a box edge.
      const N = 48, c = document.createElement('canvas'); c.width = c.height = N;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N).data;
      const at = (cx, cy) => { const s = [0, 0, 0]; let n = 0; for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) { const i = (Math.max(0, Math.min(N - 1, y)) * N + Math.max(0, Math.min(N - 1, x))) * 4; s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; n++; } return new THREE.Vector3(s[0] / n / 255, s[1] / n / 255, s[2] / n / 255); };
      const e = 1, m = N >> 1, f = N - 2;
      const grid = [at(e, e), at(m, e), at(f, e), at(e, m), null, at(f, m), at(e, f), at(m, f), at(f, f)];
      grid[4] = grid[1].clone().add(grid[3]).add(grid[5]).add(grid[7]).multiplyScalar(.25);
      const bg = grid.reduce((a, v, i) => i === 4 ? a : a.add(v), new THREE.Vector3()).multiplyScalar(1 / 8);
      const lum = (v) => .3 * v.x + .59 * v.y + .11 * v.z;
      const light = grid.every(v => lum(v) > .55);     // only normalise light backgrounds (dark photos stay as they are)
      const t = new THREE.Texture(im); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
      res({ tex: t, bg, grid, light, w: im.naturalWidth, h: im.naturalHeight, url });
    };
    im.onerror = () => rej(new Error('Image failed to load: ' + url));
    im.src = url;
  });
  cache.set(url, p); p.catch(() => cache.delete(url));
  return p;
}

// Small noise (used in fragment shaders)
export const NOISE = /* glsl */`
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
`;
export const ease = (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// Each view gets its own canvas: sized to its container, drawn only when visible
export class View {
  constructor(el) {
    this.el = el; this.visible = false; this.disposed = false;
    this.canvas = document.createElement('canvas'); this.canvas.className = 'glc';
    el.prepend(this.canvas);
    this.r = renderer(this.canvas);
    this.w = 1; this.h = 1;
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    this.io = new IntersectionObserver((es) => { this.visible = es.some(e => e.isIntersecting); }, { rootMargin: '80px' }); this.io.observe(el);
    register(this);
  }
  resize() { const r = this.el.getBoundingClientRect(); this.w = Math.max(1, r.width); this.h = Math.max(1, r.height); this.r.setSize(this.w, this.h, false); this.onResize?.(); }
  dispose() {
    if (this.disposed) return; this.disposed = true;
    unregister(this); this.ro.disconnect(); this.io.disconnect();
    this.onDispose?.();
    try { this.r.dispose(); this.r.forceContextLoss(); } catch { }
    this.canvas.remove();
  }
}
