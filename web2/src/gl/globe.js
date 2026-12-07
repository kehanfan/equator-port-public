// Globe: the base is a generated pen-line world map (globe-ink); factories are points of light (one star cut from the generated dust asset).
// Inquiries fly from "you" along great-circle arcs to each factory; replied, quoted and agreed each look different. Labels float beside points (front hemisphere only).
//   new GlobeView(el, { focus: [lat, lon] })
//   .setPoints([{ id, lat, lon, state: 'idle'|'asked'|'replied'|'quoted'|'declined'|'signed', tag }])
//   .fly(fromLatLon, id)   send one inquiry
//   Drag to rotate; it turns slowly on its own when left alone.
import { THREE, View, loadTex, clamp, reduced, cssColor, colorOf } from './gl.js';

const ASSET = (p) => new URL('../../assets/' + p, import.meta.url).href;
const STATE = {
  hide: { c: '#1046C8', s: 0, a: 0 }, idle: { c: '#1046C8', s: 7, a: .38 }, asked: { c: '#1E7BFF', s: 11, a: .8 }, replied: { c: '#00AAFF', s: 14, a: .95 },
  quoted: { c: '#00AAFF', s: 18, a: 1 }, declined: { c: '#9A9A94', s: 9, a: .55 }, signed: { c: '#00AAFF', s: 30, a: 1 }, home: { c: '#0A0A0A', s: 16, a: 1 },
};

export function ll2v(lat, lon, r) {
  const phi = (lon + 180) / 360 * Math.PI * 2, th = (90 - lat) / 180 * Math.PI;
  return new THREE.Vector3(-r * Math.cos(phi) * Math.sin(th), r * Math.cos(th), r * Math.sin(phi) * Math.sin(th));
}

const EARTH_V = /* glsl */`varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`;
const EARTH_F = /* glsl */`precision highp float; varying vec2 vUv; varying vec3 vN; uniform sampler2D uTex; uniform vec3 uBg, uPaper; uniform float uHas;
void main(){
  vec3 c = uHas > .5 ? clamp(texture2D(uTex, vUv).rgb / max(uBg, vec3(.03)) * uPaper, 0., 1.) : uPaper;
  float rim = 1. - clamp(vN.z, 0., 1.);
  c *= mix(1., .82, pow(rim, 2.2));
  c = mix(c, vec3(0., .667, 1.), pow(rim, 7.) * .35);
  gl_FragColor = vec4(c, 1.);
}`;
const HALO_F = /* glsl */`precision highp float; varying vec2 vUv; varying vec3 vN;
void main(){ float r = abs(vN.z); float a = pow(1. - r, 3.) * smoothstep(0., .25, r) * .28; gl_FragColor = vec4(vec3(0., .55, 1.) * a, a); }`;
const PT_V = /* glsl */`attribute float aSize; attribute vec3 aColor; attribute float aAlpha; attribute float aPhase;
uniform float uT, uDpr; varying vec3 vC; varying float vA;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.);
  vec3 n = normalize(normalMatrix * normalize(position));
  float face = smoothstep(-.05, .25, n.z);
  float tw = .85 + .15 * sin(uT * 2.2 + aPhase * 6.28);
  vC = aColor; vA = aAlpha * face * tw;
  gl_PointSize = aSize * uDpr * (.9 + .1 * tw);
  gl_Position = projectionMatrix * mv;
}`;
const PT_F = /* glsl */`precision highp float; uniform sampler2D uStar; varying vec3 vC; varying float vA;
void main(){ vec3 s = texture2D(uStar, gl_PointCoord).rgb; float l = max(s.r, max(s.g, s.b)) * smoothstep(.5, .3, length(gl_PointCoord - .5)); float a = clamp(l * 1.25, 0., 1.) * vA; if (a < .01) discard;
  vec3 c = mix(vC, vec3(1.), smoothstep(.75, 1., l) * .55); gl_FragColor = vec4(c * a, a); }`;
const ARC_V = /* glsl */`attribute float aT; varying float vT; void main(){ vT = aT; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`;
const ARC_F = /* glsl */`precision highp float; varying float vT; uniform float uHead, uFade; uniform vec3 uC;
void main(){ float a = smoothstep(uHead - .55, uHead, vT) * step(vT, uHead) * uFade; a = max(a * .9, step(vT, uHead) * .07 * uFade); if (a < .01) discard; gl_FragColor = vec4(uC * a, a); }`;

let starP = null;
const star = () => starP || (starP = loadTex(ASSET('fx/star.jpg')));

export class GlobeView extends View {
  constructor(el, { focus = [25, 100], radius = .4, spin = .045, interactive = true, tags = true } = {}) {
    super(el);
    this.opt = { radius, spin, interactive, tags };
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(30, 1, 1, 20000);
    this.earth = new THREE.Group(); this.earth.rotation.order = 'XYZ'; this.scene.add(this.earth);
    this.R = 200;
    const paper = colorOf(cssColor(el));
    this.eu = { uTex: { value: null }, uBg: { value: new THREE.Vector3(1, 1, 1) }, uPaper: { value: new THREE.Vector3(paper.r, paper.g, paper.b) }, uHas: { value: 0 } };
    this.sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.ShaderMaterial({ uniforms: this.eu, vertexShader: EARTH_V, fragmentShader: EARTH_F }));
    this.earth.add(this.sphere);
    this.halo = new THREE.Mesh(new THREE.SphereGeometry(1.06, 64, 32), new THREE.ShaderMaterial({ vertexShader: EARTH_V, fragmentShader: HALO_F, transparent: true, depthWrite: false, side: THREE.BackSide, premultipliedAlpha: true }));
    this.scene.add(this.halo);
    loadTex(ASSET('globe.jpg')).then(t => { t.tex.wrapS = THREE.RepeatWrapping; t.tex.needsUpdate = true; this.eu.uTex.value = t.tex; this.eu.uBg.value.copy(t.bg); this.eu.uHas.value = 1; }).catch(() => {});
    // points
    this.pu = { uStar: { value: null }, uT: { value: 0 }, uDpr: { value: this.r.getPixelRatio() } };
    star().then(t => { this.pu.uStar.value = t.tex; });
    this.ptMat = new THREE.ShaderMaterial({ uniforms: this.pu, vertexShader: PT_V, fragmentShader: PT_F, transparent: true, depthWrite: false, premultipliedAlpha: true });
    this.pts = null; this.points = []; this.byId = new Map();
    // arcs
    this.arcs = [];
    this.arcMat = (c) => new THREE.ShaderMaterial({ uniforms: { uHead: { value: 0 }, uFade: { value: 1 }, uC: { value: new THREE.Color(c) } }, vertexShader: ARC_V, fragmentShader: ARC_F, transparent: true, depthWrite: false, premultipliedAlpha: true });
    // labels
    this.tagBox = document.createElement('div'); this.tagBox.className = 'gtags'; el.appendChild(this.tagBox);
    // facing
    this.rot = { y: 0, x: 0, ty: 0, tx: 0, vy: 0, vx: 0, drag: false, idle: 0 };
    this.focus(focus[0], focus[1], true);
    if (interactive) this.bindDrag();
    this.resize();
  }
  onResize() {
    const w = this.w, h = this.h, dist = 1600;
    this.cam.position.set(0, 0, dist); this.cam.aspect = w / h; this.cam.fov = 2 * Math.atan(h / 2 / dist) * 180 / Math.PI; this.cam.updateProjectionMatrix();
    this.R = Math.min(w, h) * this.opt.radius;
    this.earth.scale.setScalar(this.R); this.halo.scale.setScalar(this.R);
    this.pu.uDpr.value = this.r.getPixelRatio() * clamp(this.R / 220, .7, 1.4);
  }
  focus(lat, lon, now = false) {
    const phi = (lon + 180) / 360 * Math.PI * 2;
    let ty = Math.PI / 2 - phi; const tx = clamp(lat, -50, 50) * Math.PI / 180;
    while (ty - this.rot.y > Math.PI) ty -= Math.PI * 2; while (ty - this.rot.y < -Math.PI) ty += Math.PI * 2;
    this.rot.ty = ty; this.rot.tx = tx;
    if (now) { this.rot.y = ty; this.rot.x = tx; }
  }
  bindDrag() {
    const el = this.el; let lx = 0, ly = 0, id = null;
    this._down = (e) => { if (e.button > 0) return; id = e.pointerId; lx = e.clientX; ly = e.clientY; this.rot.drag = true; this.rot.idle = 0; el.setPointerCapture?.(id); };
    this._move = (e) => { if (!this.rot.drag || e.pointerId !== id) return; const k = 1 / Math.max(120, this.R) ; const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY;
      this.rot.ty += dx * k; this.rot.tx = clamp(this.rot.tx + dy * k, -1, 1); this.rot.vy = dx * k * 60; };
    this._up = () => { this.rot.drag = false; id = null; };
    el.addEventListener('pointerdown', this._down); el.addEventListener('pointermove', this._move, { passive: true });
    el.addEventListener('pointerup', this._up); el.addEventListener('pointercancel', this._up);
  }
  setPoints(list) {
    const N = list.length;
    this.points = list.map((p, i) => ({ ...p, v: ll2v(p.lat, p.lon, 1.012), phase: (i * 0.618) % 1 }));
    this.byId = new Map(this.points.map(p => [p.id, p]));
    if (this.pts) { this.earth.remove(this.pts); this.pts.geometry.dispose(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(N), 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(N), 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(N), 1));
    this.pts = new THREE.Points(g, this.ptMat); this.pts.frustumCulled = false; this.earth.add(this.pts);
    this.points.forEach((p, i) => { g.attributes.position.setXYZ(i, p.v.x, p.v.y, p.v.z); g.attributes.aPhase.setX(i, p.phase); p.cur = { s: 0, a: 0 }; });
    this.paint(true);
    this.syncTags();
    return this;
  }
  set(id, patch) { const p = this.byId.get(id); if (p) { Object.assign(p, patch); this.paint(); if ('tag' in patch) this.syncTags(); } }
  paint() {
    if (!this.pts) return; const g = this.pts.geometry; const col = new THREE.Color();
    this.points.forEach((p, i) => { const st = STATE[p.state] || STATE.idle; col.set(st.c); g.attributes.aColor.setXYZ(i, col.r, col.g, col.b); p.to = { s: st.s * (p.scale || 1), a: st.a }; });
    g.attributes.aColor.needsUpdate = true;
  }
  syncTags() {
    if (!this.opt.tags) return;
    const want = this.points.filter(p => p.tag);
    const have = new Map([...this.tagBox.children].map(d => [d.dataset.id, d]));
    for (const p of want) {
      let d = have.get(String(p.id));
      if (!d) { d = document.createElement('div'); d.className = 'gtag'; d.dataset.id = p.id; this.tagBox.appendChild(d); }
      if (d._t !== p.tag) { d._t = p.tag; d.innerHTML = p.tag; d._w = 0; }
      d.className = 'gtag s-' + (p.state || 'idle');
      have.delete(String(p.id));
    }
    for (const d of have.values()) d.remove();
  }
  // One inquiry: fly from `from` along a great-circle arc to factory `id`
  fly(from, id, { dur = 1.4, color = '#1E7BFF', stay = 2.2, onArrive } = {}) {
    const p = this.byId.get(id); if (!p) return;
    const a = ll2v(from[0], from[1], 1).normalize(), b = p.v.clone().normalize();
    const n = 56, pos = new Float32Array(n * 3), ts = new Float32Array(n);
    const ang = a.angleTo(b), lift = .03 + ang * .075;   // keep the arc inside the frame
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const v = new THREE.Vector3().copy(a).lerp(b, t).normalize();
      if (ang > 3.1) v.set(a.x, a.y + t, a.z).normalize();
      v.multiplyScalar(1.01 + Math.sin(Math.PI * t) * lift);
      pos.set([v.x, v.y, v.z], i * 3); ts[i] = t;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aT', new THREE.BufferAttribute(ts, 1));
    const line = new THREE.Line(g, this.arcMat(color)); line.frustumCulled = false; this.earth.add(line);
    this.arcs.push({ line, t: 0, dur: reduced ? .01 : dur, stay, onArrive, done: false });
  }
  tick(dt, time) {
    const R = this.rot;
    if (!R.drag) { R.idle += dt; R.ty += R.vy * dt; R.vy *= Math.exp(-dt * 3); if (R.idle > 2.5 && this.opt.spin && !reduced) R.ty += this.opt.spin * dt; }
    const k = 1 - Math.exp(-dt * (R.drag ? 18 : 3.2));
    R.y += (R.ty - R.y) * k; R.x += (R.tx - R.x) * k;
    this.earth.rotation.set(R.x, R.y, 0);
    this.pu.uT.value = time;
    // point size and opacity ease towards the state
    if (this.pts) {
      const g = this.pts.geometry; const kk = 1 - Math.exp(-dt * 6);
      this.points.forEach((p, i) => { p.cur.s += ((p.to?.s || 0) - p.cur.s) * kk; p.cur.a += ((p.to?.a || 0) - p.cur.a) * kk; g.attributes.aSize.setX(i, p.cur.s); g.attributes.aAlpha.setX(i, p.cur.a); });
      g.attributes.aSize.needsUpdate = true; g.attributes.aAlpha.needsUpdate = true;
    }
    for (const a of this.arcs) {
      a.t += dt; const head = clamp(a.t / a.dur);
      a.line.material.uniforms.uHead.value = head * 1.02;
      if (head >= 1 && !a.done) { a.done = true; a.onArrive?.(); }
      if (a.t > a.dur + a.stay) a.line.material.uniforms.uFade.value = clamp(1 - (a.t - a.dur - a.stay) / .8);
    }
    this.arcs = this.arcs.filter(a => { if (a.line.material.uniforms.uFade.value <= 0) { this.earth.remove(a.line); a.line.geometry.dispose(); a.line.material.dispose(); return false; } return true; });
    this.r.render(this.scene, this.cam);
    this.placeTags();
  }
  placeTags() {
    if (!this.opt.tags || !this.tagBox.children.length) return;
    this.earth.updateMatrixWorld();
    const v = new THREE.Vector3(), n = new THREE.Vector3(); const placed = [];
    const kids = [...this.tagBox.children].sort((a, b) => (b.classList.contains('s-signed') || b.classList.contains('s-home')) - (a.classList.contains('s-signed') || a.classList.contains('s-home')));
    for (const d of kids) {
      const p = this.byId.get(d.dataset.id) || this.byId.get(+d.dataset.id); if (!p) continue;
      v.copy(p.v).applyMatrix4(this.earth.matrixWorld); n.copy(v).normalize();
      const facing = n.z; // camera on +z
      v.project(this.cam);
      const x = (v.x + 1) / 2 * this.w, y = (1 - v.y) / 2 * this.h;
      const vis = clamp((facing - .2) / .25);
      const left = x > this.w * .62;
      d.style.transform = `translate(${Math.round(left ? x - 12 : x + 12)}px, ${Math.round(y)}px) translate(${left ? '-100%' : '0'}, -50%)`;
      const w = d._w || (d._w = d.offsetWidth || 90), hh = 26, x0 = left ? x - 12 - w : x + 12, box = [x0, y - hh / 2, x0 + w, y + hh / 2];
      const hit = vis > .02 && placed.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
      const out = box[0] < 2 || box[2] > this.w - 2 || box[1] < 2 || box[3] > this.h - 2;
      const op = hit || out ? 0 : vis;
      if (op > .02) placed.push(box);
      d.style.opacity = op.toFixed(2); d.style.visibility = op < .02 ? 'hidden' : 'visible';
    }
  }
  onDispose() {
    const el = this.el;
    el.removeEventListener('pointerdown', this._down); el.removeEventListener('pointermove', this._move); el.removeEventListener('pointerup', this._up); el.removeEventListener('pointercancel', this._up);
    this.tagBox.remove();
  }
}

// City coordinates: cities of the factories and providers in the network, plus world manufacturing cities for the home page
export const CITY = {
  Shenzhen: [22.54, 114.06], Dongguan: [23.02, 113.75], Guangzhou: [23.13, 113.26], Foshan: [23.02, 113.12], Jiangmen: [22.58, 113.08], Jieyang: [23.55, 116.37], Chaozhou: [23.66, 116.62], Shantou: [23.35, 116.68],
  Yiwu: [29.31, 120.08], Ningbo: [29.87, 121.54], Hangzhou: [30.27, 120.15], Shanghai: [31.23, 121.47], Xiamen: [24.48, 118.09], Quanzhou: [24.87, 118.68], Yongkang: [28.89, 120.04], Jinhua: [29.08, 119.65], Wuyi: [28.89, 119.82],
  Huzhou: [30.89, 120.09], Yangzhou: [32.39, 119.41], Suzhou: [31.30, 120.58], Qingdao: [36.07, 120.38], Wenzhou: [28.0, 120.67], Tianjin: [39.13, 117.2], Chengdu: [30.66, 104.07], Beijing: [39.9, 116.4], 'Los Angeles': [34.05, -118.24],
  Hamburg: [53.55, 9.99], Kayseri: [38.72, 35.48], 'León': [21.12, -101.68], 'Łódź': [51.76, 19.46], Almaty: [43.24, 76.89], Novosibirsk: [55.03, 82.92],
};
export const WORLD = [
  [22.54, 114.06], [23.02, 113.75], [23.13, 113.26], [29.31, 120.08], [29.87, 121.54], [31.23, 121.47], [24.48, 118.09], [28.89, 120.04], [36.07, 120.38], [30.66, 104.07], [39.13, 117.2], [32.39, 119.41], [28.0, 120.67],
  [10.82, 106.63], [21.03, 105.85], [13.75, 100.5], [-6.2, 106.85], [-7.25, 112.75], [23.81, 90.41], [19.08, 72.88], [11.11, 77.34], [28.61, 77.21], [13.08, 80.27], [24.86, 67.0], [31.52, 74.36],
  [41.01, 28.98], [38.42, 27.14], [38.72, 35.48], [45.46, 9.19], [43.77, 11.25], [41.15, -8.61], [40.42, -3.7], [51.76, 19.46], [50.06, 19.94], [48.14, 11.58], [53.55, 9.99], [45.75, 4.85], [52.37, 4.9], [50.85, 4.35],
  [25.69, -100.32], [21.12, -101.68], [20.67, -103.35], [19.43, -99.13], [-23.55, -46.63], [-34.6, -58.38], [4.71, -74.07], [42.33, -83.05], [34.05, -118.24], [41.88, -87.63], [33.75, -84.39], [29.76, -95.37], [40.71, -74.0],
  [37.57, 126.98], [35.18, 129.08], [34.69, 135.5], [35.68, 139.69], [25.03, 121.57], [22.63, 120.3], [5.41, 100.33], [3.14, 101.69], [14.6, 120.98], [30.04, 31.24], [33.57, -7.59], [36.81, 10.18], [6.52, 3.38], [-1.29, 36.82], [-26.2, 28.04],
  [43.24, 76.89], [55.03, 82.92], [55.75, 37.62], [59.93, 30.36], [41.31, 69.24], [41.72, 44.79], [25.2, 55.27], [24.71, 46.68], [32.08, 34.78], [-33.87, 151.21], [-37.81, 144.96], [49.28, -123.12], [43.65, -79.38],
];
