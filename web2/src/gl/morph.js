// "Becoming real": one image condenses into another in place. The front is a noisy edge with electric blue and dust (the generated fx-dust asset).
//   show(url)        morph from the current image to url (the first one grows out of blank paper)
//   lens(url)        a round window under the pointer shows the other image (the real object reveals its line drawing)
// The shader maps the image background to the container colour, so there are no edges, even with the slight tilt and breathing.
import { THREE, View, loadTex, NOISE, ease, clamp, reduced, touch, cssColor, colorOf } from './gl.js';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D uA, uB, uL, uDust;
uniform vec3 uGA[9], uGB[9], uGL[9], uPaper;
uniform float uP, uT, uHasA, uHasL, uW, uFeather, uGlow, uSeed;
uniform vec2 uDir, uAsp;
uniform vec4 uRect, uLens;
${NOISE}
// Background field: 3×3 bilinear grid (row 0 is the top of the image)
vec3 bgAt(vec3 g[9], vec2 uv) {
  vec2 f = clamp(vec2(uv.x, 1. - uv.y), 0., 1.) * 2.; vec2 i = min(floor(f), vec2(1.)); vec2 t = f - i;
  int c = int(i.x), r = int(i.y);
  vec3 a = g[r * 3 + c], b = g[r * 3 + c + 1], d = g[(r + 1) * 3 + c], e = g[(r + 1) * 3 + c + 1];
  return mix(mix(a, b, t.x), mix(d, e, t.x), t.y);
}
vec3 norm(vec3 c, vec3 bg) { return clamp(c / max(bg, vec3(.03)) * uPaper, 0., 1.); }
void main() {
  vec2 iuv = (vUv - uRect.xy) / (uRect.zw - uRect.xy);
  float ins = smoothstep(0., uFeather, iuv.x) * smoothstep(0., uFeather, 1. - iuv.x) * smoothstep(0., uFeather, iuv.y) * smoothstep(0., uFeather, 1. - iuv.y);
  if (ins <= 0.) { gl_FragColor = vec4(0.); return; }
  // front: advances along the direction; noise makes it condense like matter
  float n = fbm(iuv * 3.4 + uSeed + vec2(0., uT * .04));
  float g = dot(iuv - .5, uDir) + .5;
  float field = g * .7 + n * .42;
  float thr = mix(-.25 - uW, 1.35 + uW, uP);
  float d = field - thr;
  float m = 1. - smoothstep(-uW * .5, uW * .5, d);
  float edge = exp(-pow(d / (uW * .42), 2.)) * step(.0005, uP) * step(uP, .9995);
  vec2 sh = uDir * edge * .007 * sin(uT * 4. + n * 14.);
  vec3 a = uHasA > .5 ? norm(texture2D(uA, clamp(iuv + sh, 0., 1.)).rgb, bgAt(uGA, iuv)) : uPaper;
  vec3 b = norm(texture2D(uB, clamp(iuv - sh, 0., 1.)).rgb, bgAt(uGB, iuv));
  vec3 col = mix(a, b, m);
  // round window: shows the other image
  vec2 dl = (vUv - uLens.xy) * uAsp; float r = length(dl);
  float lm = (1. - smoothstep(uLens.z * .78, uLens.z, r + (n - .5) * uLens.z * .18)) * uLens.w * uHasL;
  float ring = exp(-pow((r - uLens.z * .9) / (uLens.z * .1), 2.)) * uLens.w * uHasL;
  if (uHasL > .5) col = mix(col, norm(texture2D(uL, iuv).rgb, bgAt(uGL, iuv)), lm);
  // electric blue and dust
  float e = max(edge, ring * .7) * uGlow;
  vec3 blue = vec3(0., .667, 1.);
  float dust = texture2D(uDust, iuv * 1.7 + vec2(uT * .012, -uT * .018)).r;
  col = mix(col, col * .7 + blue * .42, e * .55);
  col = mix(col, blue, clamp(pow(dust, 1.6) * e * 2.2, 0., .85));
  col += vec3(.9, .97, 1.) * pow(dust, 3.) * e * .5;
  gl_FragColor = vec4(col * ins, ins);
}`;

const G9 = () => Array.from({ length: 9 }, () => new THREE.Vector3(1, 1, 1));
let dustP = null;
const dust = () => dustP || (dustP = loadTex(new URL('../../assets/fx/dust.jpg', import.meta.url).href).then(t => { t.tex.wrapS = t.tex.wrapT = THREE.RepeatWrapping; t.tex.needsUpdate = true; return t; }));

export class MorphView extends View {
  constructor(el, { dir = [.72, .69], lens = false, tilt = true, breathe = true, pad = 0, glow = 1, aspect = 1 } = {}) {
    super(el);
    this.opt = { lens, tilt, breathe, pad, glow, aspect };
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(30, 1, 1, 10000);
    this.u = {
      uA: { value: null }, uB: { value: null }, uL: { value: null }, uDust: { value: null },
      uGA: { value: G9() }, uGB: { value: G9() }, uGL: { value: G9() }, uPaper: { value: new THREE.Vector3(.953, .949, .933) },
      uP: { value: 0 }, uT: { value: 0 }, uHasA: { value: 0 }, uHasL: { value: 0 }, uW: { value: .16 }, uFeather: { value: .09 }, uGlow: { value: glow }, uSeed: { value: Math.random() * 9 },
      uDir: { value: new THREE.Vector2(dir[0], dir[1]).normalize() }, uAsp: { value: new THREE.Vector2(1, 1) },
      uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uLens: { value: new THREE.Vector4(.5, .5, .16, 0) },
    };
    this.mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, premultipliedAlpha: true });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    this.scene.add(this.mesh);
    this.cur = null; this.anim = null; this.queue = Promise.resolve();
    this.tl = { x: 0, y: 0, tx: 0, ty: 0 }; this.lensS = { x: .5, y: .5, s: 0, ts: 0 };
    dust().then(t => { this.u.uDust.value = t.tex; });
    this.readPaper();
    if (lens || tilt) this.bindPointer();
    this.resize();
  }
  setGrid(u, t) { const P = this.u.uPaper.value; u.value.forEach((v, i) => v.copy(t && t.light ? t.grid[i] : P)); }
  readPaper() { const c = colorOf(cssColor(this.el)); this.u.uPaper.value.set(c.r, c.g, c.b); }
  onResize() {
    const w = this.w, h = this.h;
    const dist = 1200; this.cam.position.set(0, 0, dist); this.cam.aspect = w / h; this.cam.fov = 2 * Math.atan(h / 2 / dist) * 180 / Math.PI; this.cam.updateProjectionMatrix();
    this.mesh.scale.set(w, h, 1);
    // contain: fit the image by its own aspect ratio, with pad around it
    const ar = this.opt.aspect, p = this.opt.pad;
    const cw = w * (1 - 2 * p), ch = h * (1 - 2 * p);
    let iw = cw, ih = cw / ar; if (ih > ch) { ih = ch; iw = ch * ar; }
    const x0 = (w - iw) / 2 / w, y0 = (h - ih) / 2 / h;
    this.u.uRect.value.set(x0, y0, 1 - x0, 1 - y0);
    this.u.uAsp.value.set(w / Math.min(w, h), h / Math.min(w, h));
    this.u.uLens.value.z = Math.min(.22, 110 / Math.min(w, h));
  }
  bindPointer() {
    const el = this.el;
    const mv = (e) => {
      const r = el.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width, y = 1 - (e.clientY - r.top) / r.height;
      this.tl.tx = (x - .5) * 2; this.tl.ty = (y - .5) * 2;
      this.lensS.x = x; this.lensS.y = y; this.lensS.ts = 1;
    };
    this._pm = mv; this._pl = () => { this.tl.tx = 0; this.tl.ty = 0; this.lensS.ts = 0; };
    el.addEventListener('pointermove', mv, { passive: true });
    el.addEventListener('pointerdown', mv, { passive: true });
    el.addEventListener('pointerleave', this._pl);
    el.addEventListener('pointercancel', this._pl);
    if (touch) el.addEventListener('pointerup', this._pl);
  }
  // swap: the previous image condenses into this one in place
  show(url, { dur = 1.15, dir } = {}) {
    this.queue = this.queue.then(async () => {
      if (this.disposed) return;
      let t; try { t = await loadTex(url); } catch { return; }
      if (this.disposed) return;
      if (this.cur && this.cur.url === url) return;
      if (t.w && t.h) { const ar = t.w / t.h; if (Math.abs(ar - this.opt.aspect) > .01) { this.opt.aspect = ar; this.onResize(); } }
      if (dir) this.u.uDir.value.set(dir[0], dir[1]).normalize();
      this.u.uA.value = this.cur?.tex || null; this.setGrid(this.u.uGA, this.cur); this.u.uHasA.value = this.cur ? 1 : 0;
      this.u.uB.value = t.tex; this.setGrid(this.u.uGB, t);
      this.u.uSeed.value = Math.random() * 9;
      this.cur = t;
      if (reduced || dur <= 0) { this.u.uP.value = 1; return; }
      await new Promise(res => { this.anim = { t: 0, dur, res }; this.u.uP.value = 0; if (!this.visible) { this.u.uP.value = 1; this.anim = null; res(); } });
    });
    return this.queue;
  }
  async lens(url) {
    if (!url) { this.u.uHasL.value = 0; return; }
    try { const t = await loadTex(url); this.u.uL.value = t.tex; this.setGrid(this.u.uGL, t); this.u.uHasL.value = 1; } catch { }
  }
  tick(dt, time) {
    this.u.uT.value = time;
    if (this.anim) { const a = this.anim; a.t += dt; const k = clamp(a.t / a.dur); this.u.uP.value = ease(k); if (k >= 1) { this.anim = null; a.res(); } }
    const k = 1 - Math.exp(-dt * 6);
    const tl = this.tl; tl.x += (tl.tx - tl.x) * k; tl.y += (tl.ty - tl.y) * k;
    const L = this.lensS; L.s += (L.ts - L.s) * (1 - Math.exp(-dt * 9));
    this.u.uLens.value.x += (L.x - this.u.uLens.value.x) * (1 - Math.exp(-dt * 18));
    this.u.uLens.value.y += (L.y - this.u.uLens.value.y) * (1 - Math.exp(-dt * 18));
    this.u.uLens.value.w = this.opt.lens && !this.anim ? L.s : 0;
    if (this.opt.tilt && !reduced) { this.mesh.rotation.y = tl.x * .07; this.mesh.rotation.x = -tl.y * .05; }
    if (this.opt.breathe && !reduced) { const b = 1 + Math.sin(time * .8) * .004; this.mesh.scale.set(this.w * b, this.h * b, 1); }
    this.r.render(this.scene, this.cam);
  }
  onDispose() {
    this.el.removeEventListener('pointermove', this._pm); this.el.removeEventListener('pointerdown', this._pm);
    this.el.removeEventListener('pointerleave', this._pl); this.el.removeEventListener('pointercancel', this._pl); this.el.removeEventListener('pointerup', this._pl);
    this.mat.dispose(); this.mesh.geometry.dispose();
  }
}
