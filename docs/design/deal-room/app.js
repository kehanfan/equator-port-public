// Equator Port · Deal Room UI design draft (clickable prototype, 2026-12-07)
// Main flow follows equator-port: matching → Checked by the principals themselves → One Room per supplier for the 14 items → Selected into Deal Room → Both principals negotiate directly → Both sides approve the terms version → PO/PI signed by both;
// After signing, the payment plan from equator-agent kicks in (deposit paid to the factory on the day it arrives, balance held in escrow after inspection, inspection photos uploaded directly + bill of lading verification + 5 business days for objections).
// Everything here is sample data, not connected to a server.
'use strict';

/* ───────── Small tools ───────── */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = (n) => '$' + n.toFixed(2);
const usd = (n) => '$' + Math.round(n).toLocaleString('en-US');
const later = (ms, fn) => setTimeout(fn, ms);
const I = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 017 0v3"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z"/><circle cx="19" cy="18.5" r="2"/></svg>',
  tray: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 13.5l2.4-7.2A2 2 0 018.3 5h7.4a2 2 0 011.9 1.3l2.4 7.2V18a2 2 0 01-2 2H6a2 2 0 01-2-2z"/><path d="M4 13.5h4.5l1.3 2.5h4.4l1.3-2.5H20"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  fp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6.5 6.2A8 8 0 0120 12v1.5"/><path d="M4 12a8 8 0 01.9-3.7"/><path d="M8 18.5a14 14 0 001-6.5 3 3 0 016 0c0 1.5-.1 3-.4 4.4"/><path d="M12 12c0 3.4-.7 6.4-2 8.5"/><path d="M5 16.5c.6-1.4 1-2.9 1-4.5a6 6 0 0111.6-2.1"/><path d="M15.6 19.6c.3-.7.6-1.5.8-2.3"/><path d="M18.2 16.3c.2-.9.3-1.9.3-2.8"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 18.5V7a3 3 0 013-3h8a3 3 0 013 3v6a3 3 0 01-3 3H9z"/></svg>',
  eyeoff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A9.7 9.7 0 0112 6c5.5 0 9 6 9 6a16 16 0 01-3.2 3.9M6.6 6.7C4.3 8.2 3 12 3 12s3.5 6 9 6c1.4 0 2.7-.4 3.8-.9"/><path d="M9.9 9.9a3 3 0 004.2 4.2"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1"/><rect x="13.5" y="5" width="4" height="14" rx="1"/></svg>',
  ship: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l2 3h14l2-5H3z"/><path d="M6 15V9h12v6M9 9V5h6v4"/></svg>',
};

/* ───────── 14 items (per equator-port/web/shared.js CHECKLIST) ───────── */
const CK = [
  { key: 'unit_price', zh: 'Unit price', owner: true },
  { key: 'currency', zh: 'Currency' },
  { key: 'product', zh: 'Product name and item number' },
  { key: 'spec', zh: 'Specifications' },
  { key: 'quantity', zh: 'Quantity' },
  { key: 'lead_time', zh: 'Delivery time', owner: true },
  { key: 'incoterm', zh: 'Incoterms', owner: true },
  { key: 'port', zh: 'Port' },
  { key: 'payment', zh: 'Payment terms', owner: true },
  { key: 'packaging', zh: 'Packaging' },
  { key: 'logo', zh: 'Logo and printing' },
  { key: 'certs', zh: 'Certifications' },
  { key: 'samples', zh: 'Samples' },
  { key: 'inspection', zh: 'Inspection and shipment confirmation' },
];
const NM = Object.fromEntries(CK.map(c => [c.key, c.zh]));
const STC = { agreed: ['Matched', 'ok'], owners: ['Awaiting both principals', 'warn'], conflict: ['Mismatched', 'bad'], open: ['Awaiting reply', 'dash'] };
const LINE = { price: 35, lead: 50, dep: 40 };   // Buyer’s three bottom lines (stored on platform only, not visible to the supplier)

/* ───────── Six suppliers (inquiry stage) ───────── */
const ROOMS = [
  { id: 'sl', name: 'Shenzhen Shenglu Technology', city: 'Longhua, Shenzhen', basis: 'FOB', tiers: { 3000: 33.40, 5000: 31.80, 10000: 30.20 }, tool: 1800, dep: 40, lead: 45, reason: 'Has made 3 generic models of recording charms; has its own SMT line; samples have arrived', st: 'owners agreed agreed agreed agreed owners owners agreed owners agreed open conflict agreed agreed' },
  { id: 'tl', name: 'Dongguan Tinglan Electronics', city: 'Chang’an, Dongguan', basis: 'EXW', tiers: { 3000: 32.10, 5000: 30.90, 10000: 29.60 }, tool: 2600, dep: 40, lead: 50, reason: 'Solution provider with its own factory; white-labeling the app is ready-made', st: 'owners agreed agreed agreed agreed agreed agreed agreed owners agreed agreed agreed open agreed' },
  { id: 'sj', name: 'Shenzhen Shanji Intelligent', city: 'Nanshan, Shenzhen', basis: 'FOB', tiers: { 3000: 35.50, 5000: 34.20, 10000: 32.80 }, tool: 0, dep: 30, lead: 35, reason: 'Shortest lead time; generic casing, no tooling needed', st: 'owners agreed agreed open agreed agreed agreed agreed agreed open conflict agreed agreed open' },
  { id: 'ms', name: 'Huizhou Musheng Electronics', city: 'Zhongkai, Huizhou', basis: 'FOB', tiers: { 3000: 31.20, 5000: 29.90, 10000: 28.70 }, tool: 4200, dep: 30, lead: 60, reason: 'Lowest price, but casing needs new tooling', st: 'owners agreed agreed agreed agreed conflict agreed agreed agreed agreed open open agreed agreed' },
  { id: 'yw', name: 'Shenzhen Yinwei Technology', city: 'Bao’an, Shenzhen', basis: 'FOB', tiers: { 3000: 34.00, 5000: 32.60, 10000: 31.10 }, tool: 1500, dep: 0, lead: 40, reason: 'Asking: who issues the battery UN38.3 report', ask: true, payNote: 'Full payment before shipment', st: 'owners agreed agreed agreed open agreed owners agreed conflict agreed open open open agreed' },
  { id: 'xl', name: 'Zhongshan Xiaolu Electronics', city: 'Torch, Zhongshan', basis: 'CIF', tiers: { 3000: 33.90, 5000: 32.90, 10000: 31.70 }, tool: 2000, dep: 30, lead: 55, reason: 'Quote includes freight to Jebel Ali', st: 'owners agreed agreed agreed agreed conflict agreed agreed agreed open agreed agreed open agreed' },
].map(r => ({ ...r, st: r.st.split(' ') }));
const DEST = { jea: { n: 'Jebel Ali', f: 0.21 }, ham: { n: 'Hamburg', f: 0.27 }, lax: { n: 'Los Angeles', f: 0.33 } };

function landed(r) {
  const q = S.qty, d = DEST[S.dest];
  let base = r.tiers[q];
  const parts = [];
  parts.push([r.basis === 'EXW' ? 'Ex-works price (EXW)' : r.basis === 'CIF' ? 'Landed price (CIF Jebel Ali)' : 'Free on board (FOB)', base]);
  if (r.basis === 'EXW') parts.push(['Factory to port, customs declaration', 0.12]);
  if (r.basis === 'CIF') parts.push(['Subtract the freight and insurance included in the quote', -0.21]);
  parts.push([`Mold amortization ($${r.tool.toLocaleString('en-US')} ÷ ${q.toLocaleString('en-US')})`, r.tool / q]);
  parts.push([`to ${d.n}freight and insurance to`, d.f]);
  const pay = Math.max(0, r.dep - 30) / 100 * base * 0.08 * 60 / 365;
  parts.push([r.dep > 30 ? `Overpaid ${r.dep - 30}% Financing cost of the deposit (60 days · 8% p.a.)` : 'Payment terms adjustment', pay]);
  return { total: parts.reduce((a, [, v]) => a + v, 0), parts };
}
function flags(r) {
  const f = [];
  const L = landed(r).total;
  if (r.lead > LINE.lead) f.push(['bad', 'Lead time over limit']);
  if (r.dep > LINE.dep) f.push(['bad', 'Deposit over limit']);
  if (L > LINE.price) f.push(['bad', 'Price over limit']);
  return f;
}

/* ───────── Status ───────── */
const S = {
  view: 'buyer', stage: 2, reached: 2,
  qty: 5000, dest: 'jea', picked: new Set(['sl', 'tl']), pop: null, wallPlayed: false,
  seq: 47, k: {}, msgs: [], typing: null, ctr: null, chatOpen: false, unread: 3, stopOpen: false,
  price: 31.80, dep: 40, logoFee: 0, certPick: null,
  terms: 'none', sellerOk: false, buyerOk: false, termsAt: '',
  po: false, pi: false, paid: false,
  delay: null, stop: null, stopPick: null, inbox: false,
};
const B = (v, by, seq) => ({ v, by, seq });
S.k = {
  unit_price: { state: 'owners', waiting: 'buyer', b: B('$30.50 / pcs · FOB', 'owner', 41), s: B('$31.80 / pcs · FOB Yantian', 'owner', 44) },
  currency: { state: 'agreed', b: B('USD', 'agent', 12), s: B('USD', 'agent', 13) },
  product: { state: 'agreed', b: B('AI voice recorder pendant · modified from generic VP-2 · your item no. NR-01', 'agent', 14), s: B('Same as left', 'agent', 15) },
  spec: { state: 'agreed', b: B('Per spec package v4: 64 GB · dual MEMS mics · Bluetooth 5.3 · 20-hour battery · magnetic clip · aluminum shell in space gray', 'agent', 19), s: B('Build to v4', 'agent', 20) },
  quantity: { state: 'agreed', b: B('5,000 pcs', 'agent', 12), s: B('5,000 pcs (MOQ 3,000)', 'agent', 13) },
  lead_time: { state: 'owners', waiting: 'buyer', b: B('Ship within 40 days after sample sealing', 'owner', 41), s: B('Ship 45 days after sample sealing', 'owner', 46) },
  incoterm: { state: 'owners', waiting: 'buyer', b: B('FOB Shenzhen', 'agent', 23), s: B('FOB Yantian', 'owner', 46) },
  port: { state: 'agreed', b: B('Yantian → Jebel Ali', 'agent', 23), s: B('Yantian', 'agent', 24) },
  payment: { state: 'owners', waiting: 'buyer', b: B('30% deposit · 70% into escrow after inspection', 'agent', 23), s: B('40% deposit · 60% into escrow after inspection', 'owner', 44) },
  packaging: { state: 'agreed', b: B('Color box, 1 pc each · 100 pcs / Carton · 42×32×28 cm · gross weight 9.6 kg · shipping mark per your spec', 'agent', 27), s: B('Yes', 'agent', 28) },
  logo: { state: 'open', waiting: 'seller', b: B('Laser logo on shell + your brand on the app splash screen', 'agent', 25), s: B('The enclosure is fine; rebranding the App needs Mr. Chen to decide', 'agent', 28) },
  certs: { state: 'conflict', waiting: 'buyer', b: B('CE-RED · FCC · UN38.3 (battery) · UAE TDRA', 'agent', 14), s: B('CE-RED, FCC, UN38.3 have reports; TDRA must be applied for under the importer’s name', 'agent', 47) },
  samples: { state: 'agreed', b: B('3 sealed samples · DHL · $120 credited on order · sealed on 12-05', 'agent', 39), s: B('Same as left', 'agent', 40) },
  inspection: { state: 'agreed', b: B('Third-party inspection · AQL Level II (critical 0 / major 2.5 / minor 4.0) + 100% inspection of the recording function · inspection fee is on you', 'agent', 30), s: B('Agreed', 'agent', 31) },
};
const V2 = Object.fromEntries(Object.entries(S.k).filter(([, x]) => x.state === 'agreed').map(([k, x]) => [k, x.b.v]));   // Terms v2 (the 8 items effective 12-05)
const BATCH0 = ['lead_time', 'incoterm'];
let batchLeft = new Set(BATCH0);

// Conversation (view: buyer Noor Devices · Sara; seller Shenzhen SoundDeer Tech · Mr. Chen)
const M = (seq, who, at, text, orig) => ({ seq, who, at, text, orig });
S.msgs = [
  M(36, 'pf', '12-01 09:12', 'You brought SoundDeer into the Deal Room. The two agents already aligned on 8 items during the RFQ; 6 items remain to be negotiated.'),
  M(37, 'pa', '12-01 09:20', 'Welcome. The 3 samples are shipped via DHL today; the tracking number is posted under the Samples item.'),
  M(38, 'mya', '12-03 16:05', 'Samples arrived. Sara tested them against spec pack v4; all 3 passed.', 'Samples arrived. Sara checked them against spec pack v4 — all 3 pass.'),
  M(39, 'pf', '12-05 11:30', 'Samples → Samples sealed (6 photos, 4 key dimensions measured, both sides confirmed)'),
  M(40, 'pa', '12-05 11:42', 'Received. Sealed samples are on file; mass production will follow these 3 units.'),
  M(41, 'me', '12-06 10:02', 'If shipment can be made within 40 days after sealing, we can offer $30.50 FOB.', 'We can do $30.50 FOB if you can ship within 40 days of sample approval.'),
  M(42, 'pa', '12-06 10:03', 'Price and lead time need Mr. Chen’s personal decision; already forwarded to him.'),
  M(43, 'pf', '12-06 10:03', 'Unit price → Awaiting both principals; lead time → Awaiting both principals'),
  M(44, 'po', '12-06 18:40', '30.5 is not workable; 31.8 is the price for this batch of materials. Payment 40/60; the deposit is needed first to buy the PCBA materials.'),
  M(45, 'pf', '12-06 18:41', 'Unit price: counterparty principal $31.80; payment terms: counterparty principal 40% / 60%'),
  M(46, 'po', '12-06 18:44', 'Shipment 45 days after sealing, FOB Yantian. 40 days is not feasible for SMT scheduling.'),
  M(47, 'pa', '12-07 09:15', 'Certifications: CE-RED, FCC, UN38.3 all have reports. UAE TDRA must be applied for under the importer’s name; we can provide the full documentation.'),
];

/* ───────── Derived ───────── */
const seller = () => S.view === 'seller';
const counts = () => { const c = { agreed: 0, owners: 0, conflict: 0, open: 0 }; for (const x of Object.values(S.k)) c[x.state]++; return c; };
const allAgreed = () => counts().agreed === 14;
const finalPrice = () => S.k.unit_price.state === 'agreed' ? S.price : 31.20;
const total = () => 5000 * finalPrice() + (S.logoFee || 0);
const depAmt = () => Math.round(total() * S.dep / 100);
const balAmt = () => total() - depAmt();
const QC_FEE = 380;
const now = () => { const d = new Date(); return `12-07 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

function todos() {
  const t = [];
  const k = S.k;
  const bl = [...batchLeft].filter(x => k[x].state !== 'agreed');
  if (bl.length) t.push({ who: 'SoundDeer', t: `Confirm what Mr. Chen personally said: ${bl.length} items`, d: bl.map(x => NM[x]).join(', ') + ' · The agent reviewed them; all are within your limits', go: 'batch', btn: 'Go confirm' });
  if (k.unit_price.state !== 'agreed' && k.unit_price.waiting === 'buyer') t.push({ who: 'SoundDeer', t: 'Final price', d: `Mr. Chen ${k.unit_price.s.v.split(' ·')[0]}, you said $30.50`, go: 'unit_price', btn: 'Set it' });
  if (k.payment.state !== 'agreed' && k.payment.waiting === 'buyer') t.push({ who: 'SoundDeer', t: 'Set payment terms', d: k.payment.s.v, go: 'payment', btn: 'Set it' });
  if (k.certs.state === 'conflict') t.push({ who: 'SoundDeer', t: 'One certification item doesn’t match', d: 'Who applies for UAE TDRA: pick one of three options', go: 'certs', btn: 'Choose' });
  if (k.logo.state !== 'agreed' && k.logo.waiting === 'buyer') t.push({ who: 'SoundDeer', t: 'App rebranding one-time $600', d: 'Mr. Chen just replied', go: 'logo', btn: 'View' });
  if (S.terms === 'proposed' && !S.buyerOk) t.push({ who: 'SoundDeer', t: 'Accepted terms v3', d: 'Takes effect once you accept (Mr. Chen has accepted)', go: 'terms', btn: 'Go confirm' });
  if (S.terms === 'effective' && !S.po) t.push({ who: 'SoundDeer', t: 'Sign PO', d: 'Unit price from terms v3', go: 'sign', btn: 'Sign' });
  if (S.po && S.pi && !S.paid) t.push({ who: 'SoundDeer', t: `Pay deposit ${usd(depAmt())}`, d: 'Paid to the factory by a licensed institution on the day it arrives', go: 'sign', btn: 'Pay' });
  return t;
}

/* ───────── Top bar ───────── */
function renderTop() {
  const n = seller() ? (S.k.logo.waiting === 'seller' && S.k.logo.state !== 'agreed' ? 1 : 0) : todos().length;
  $('#top').innerHTML = `
    <img class="lock" src="assets/port-lockup.svg" alt="Equator Port">
    <span class="sep"></span>
    <div class="proj"><b>AI voice recorder · 5,000 pcs</b><span class="chip dash">Sample data</span></div>
    <span class="sp"></span>
    <div class="persp" role="group" aria-label="Check which side">
      <button class="${seller() ? '' : 'on'}" data-act="persp" data-v="buyer" aria-pressed="${!seller()}">Buyer<span class="full"> · Noor</span></button>
      <button class="${seller() ? 'on' : ''}" data-act="persp" data-v="seller" aria-pressed="${seller()}">Factory<span class="full"> · SoundDeer</span></button>
    </div>
    <button class="inbox-b" data-act="about" aria-label="Design notes">${I.doc}<span class="lbl">Design notes</span></button>
    <button class="inbox-b" data-act="inbox" aria-label="My to-do ${n} pcs">${I.tray}<span class="lbl">My to-do</span><span class="n ${n ? '' : 'z'}" id="inboxN">${n}</span></button>
    <span class="avatar" aria-hidden="true">${seller() ? 'Chen' : 'S'}</span>`;
}
function bumpInbox() { const n = $('#inboxN'); if (!n) return; n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump'); later(300, () => n.classList.remove('bump')); }

/* ───────── one path ───────── */
const STEPS = ['RFQ', 'Deal Room', 'terms', 'Sign PO / PI', 'production', 'inspection · shipment', 'release payment'];
function stepSub(i) {
  const c = counts();
  return [
    seller() ? '12-01 Noor’s RFQ received' : '6 suppliers · quotes compared · 2 shortlisted',
    seller() ? `Noor ${c.agreed}/14` : `2 suppliers · SoundDeer ${c.agreed}/14`,
    S.terms === 'effective' ? 'v3 in effect' : S.terms === 'proposed' ? 'v3 waiting on both of you' : 'v2 in effect · 8 items',
    S.po && S.pi ? (S.paid ? 'dual-signed · deposit paid' : 'dual-signed ✓') : S.po ? 'PO signed · waiting on PI' : 'PO · PI',
    '45 days after sealed sample',
    'AQL II · B/L verified',
    usd(balAmt()) + ' in escrow',
  ][i - 1];
}
function youAt(i) {
  if (seller()) return false;
  const t = todos();
  if (i === 2) return t.some(x => !['terms', 'sign'].includes(x.go));
  if (i === 3) return t.some(x => x.go === 'terms');
  if (i === 4) return t.some(x => x.go === 'sign');
  return false;
}
function renderRail() {
  $('#rail').innerHTML = STEPS.map((l, j) => {
    const i = j + 1;
    const cls = [i < S.reached ? 'done' : '', i === S.stage ? 'cur' : ''].join(' ');
    return `<button class="st ${cls}" data-act="stage" data-i="${i}" ${i === S.stage ? 'aria-current="step"' : ''}>
      <span class="i">${i < S.reached ? I.check : ''}0${i}${i === S.reached && i !== S.stage ? ' · you are here now' : ''}${youAt(i) ? '<span class="you"><span class="dot"></span>waiting on you</span>' : ''}</span>
      <span class="l">${l}</span><span class="s">${stepSub(i)}</span></button>`;
  }).join('');
}

/* ───────── now: one sentence ───────── */
function nowLine() {
  const k = S.k;
  if (S.stage === 1) return seller()
    ? { t: 'the factory can only see its own Room.', ag: 'other suppliers’ quotes and the buyer’s bottom line are hidden from the factory.' }
    : { t: `${S.picked.size ? `you shortlisted <em>${S.picked.size} supplier(s)</em>bring them into the Deal Room and both sides can talk directly.` : 'shortlist a few suppliers to bring into the Deal Room.'}`, ag: 'your agent has aligned everything to your line: all prices converted to the same landed unit price.', btn: S.picked.size ? ['bring into the Deal Room', 'enter'] : null };
  if (S.stage === 2) {
    if (seller()) {
      if (k.logo.state !== 'agreed' && k.logo.waiting === 'seller') return { t: 'waiting on you (Mr. Chen): is there a fee for rebranding the app?', ag: 'Your agent is: replying to Noor’s question about the shipping mark size.' };
      const w = Object.entries(k).filter(([, x]) => x.state !== 'agreed' && x.waiting === 'buyer').map(([kk]) => NM[kk]);
      return w.length ? { t: `Waiting for the other side (Noor · Sara): ${w.slice(0, 3).join(', ')}${w.length > 3 ? ' Waiting' : ''}.`, ag: 'Your agent is: watching Noor’s side and will alert you as soon as there’s a reply.' } : { t: '<span class="okk">All 14 items match.</span>Waiting for terms v3.', ag: '' };
    }
    const bl = [...batchLeft].filter(x => k[x].state !== 'agreed');
    if (bl.length) return { t: `Waiting for you: Mr. Chen himself said <em>${bl.length} items</em>just confirm it.`, ag: 'Your agent has reviewed: all within your limits (up to 50 days after final sample sign-off, FOB any Shenzhen port), and recommends accepting them all.', btn: ['Go confirm', 'go:batch'] };
    if (k.unit_price.state !== 'agreed') return k.unit_price.waiting === 'seller'
      ? { t: 'Waiting for the other side: Mr. Chen is reviewing your counter-offer.', ag: 'Mr. Chen usually replies within a few minutes.' }
      : { t: `Waiting for you: set the unit price. Mr. Chen says <em>${k.unit_price.s.v.split(' ·')[0]}</em>you mentioned $30.50.`, ag: 'Your agent has calculated: $31.80 lands at Jebel Ali at $32.41 / each, within your line ($35); same spec Tinglan $31.79.', btn: ['go set the unit price', 'go:unit_price'] };
    if (k.payment.state !== 'agreed') return k.payment.waiting === 'seller'
      ? { t: 'Waiting on them: Mr. Chen is reviewing the payment terms.', ag: '' }
      : { t: 'Waiting on you: set the payment terms. Mr. Chen wants <em>40% deposit</em>.', ag: 'within your line (deposit capped at 40%); the extra 10% deposit works out to +$0.04 per piece.', btn: ['Set it', 'go:payment'] };
    if (k.certs.state === 'conflict') return { t: 'Waiting on you: the certification has <em>1 item that doesn’t match</em>, pick one of the three options.', ag: 'Your agent recommends the first: the factory provides the materials and you apply under your own company name — the most cost-effective option.', btn: ['Choose', 'go:certs'] };
    if (k.logo.state !== 'agreed') return k.logo.waiting === 'buyer'
      ? { t: 'Waiting on you: Mr. Chen said the App rebrand is a one-time <em>$600</em>.', ag: 'Your agent checked: Tinglan quoted $800 for the same work.', btn: ['View', 'go:logo'] }
      : { t: 'Waiting on the other party: Mr. Chen hasn’t replied about the App rebrand yet.', ag: 'Your agent is waiting; Mr. Chen usually replies in the evening.', btn: ['Send a reminder', 'nudge'] };
    if (S.terms === 'none') return { t: '<span class="okk">All 14 items match.</span>Draft terms v3. Once both of you approve, it takes effect.', ag: 'Every line in the terms quotes both of you directly. The platform only accepts unit prices that both sides have confirmed in person.', btn: ['Draft terms v3', 'make-terms'] };
    return { t: 'This room is done. Terms v3 is in the next section.', ag: '', btn: ['Go to terms', 'stage:3'] };
  }
  if (S.stage === 3) {
    if (S.terms === 'none') return { t: 'Terms v3 is not ready yet: first align the 14 items in the Deal Room.', ag: `The active version is v2 (12-05, 8 items). Still missing ${14 - counts().agreed} items.`, btn: ['Go to the Deal Room and finish', 'stage:2'] };
    if (S.terms === 'proposed') return S.sellerOk && !S.buyerOk ? { t: 'Waiting on you: Mr. Chen has approved v3,<em>It takes effect once you approve</em>.', ag: 'The 6 changed items are marked below, and each one links back to the original quote.', btn: ['I approve v3', 'approve'] } : { t: 'Waiting for both of you to approve terms v3.', ag: 'It has already been pushed to Mr. Chen’s phone.' };
    return { t: '<span class="okk">Terms v3 is now in effect.</span>Next: issue the PO and sign.', ag: 'Your agent has already drafted the PO based on v3.', btn: ['Sign the PO', 'stage:4'] };
  }
  if (S.stage === 4) {
    if (S.terms !== 'effective') return { t: 'The PO can only be issued after terms v3 takes effect.', ag: 'Below is a draft laid out based on what has been discussed so far.', btn: ['Go to the Deal Room and finish', 'stage:2'] };
    if (!S.po) return { t: 'Waiting on you: sign the PO. Signing means you agree in advance to the release conditions below.', ag: 'The PO’s unit price, lead time, and payment terms all come from terms v3.', btn: ['Sign the PO with a passkey', 'sign-po'] };
    if (!S.pi) return { t: 'PO is signed. Waiting for Mr. Chen to sign the PI.', ag: 'The PI has been pushed to Mr. Chen’s WeChat. He signs by tapping the link.' };
    if (!S.paid) return { t: `Both signatures are complete. Waiting on you: pay the deposit <em>${usd(depAmt())}</em>.`, ag: 'On the day it arrives, a licensed institution pays the factory directly — no escrow. The factory needs it to buy materials.', btn: ['Pay the deposit', 'pay-dep'] };
    return { t: '<span class="okk">Deposit paid. The factory will start preparing materials.</span>', ag: 'The merchandiser updates production progress every Monday.', btn: ['View production', 'stage:5'] };
  }
  if (S.stage === 5) return S.delay ? { t: `You decided: ${S.delay.short}.`, ag: S.delay.ag } : { t: 'SMT may be delayed <em>4 days</em>. Pick one of three options.', ag: 'Merchandiser Lin Xue checked on the shop floor on 12-29: the PCBA SMT schedule was pushed back by an urgent order.', btn: ['Choose', 'go:delay'] };
  if (S.stage === 6) return { t: 'Inspection passed and the bill of lading was verified.', ag: 'Both pieces of evidence were sent directly by a third party, without passing through the factory.', btn: ['See where the payment is', 'stage:7'] };
  if (S.stage === 7) return S.stop ? { t: `You put a hold on:<em>${S.stop}</em>. Re-inspection arranged, 3 business days.`, ag: 'Both sides accept the re-inspection result. The balance stays in escrow during this period.', btn: ['Cancel hold', 'unstop'] } : { t: 'Dispute window remaining <em>3 business days</em>. If you do not put a hold, the balance is automatically released to the factory.', ag: 'To put a hold, just state which item is wrong.', btn: ['Hold', 'go:stop'] };
}
function renderNow(flash) {
  const n = nowLine();
  const el = $('#now');
  el.innerHTML = `<div class="txt"><span class="eyebrow">${seller() ? 'Now · Factory view' : 'Now'}</span><div class="t">${n.t}</div>${n.ag ? `<div class="ag"><span class="dot live"></span>${n.ag}</div>` : ''}</div>
    ${n.btn && !seller() ? `<div class="acts"><button class="btn pri" data-act="${n.btn[1]}">${n.btn[0]}${I.chev}</button></div>` : ''}`;
  if (flash) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  const pv = $('#pv');
  pv.innerHTML = S.stage > S.reached ? `<div class="preview-note"><span class="chip blue">Preview</span>What this section will look like later; right now this order is at ‘${STEPS[S.reached - 1]}’.<button class="btn gh sm" data-act="stage" data-i="${S.reached}">Back to now</button></div>` : '';
}

/* ───────── View distribution ───────── */
function render() {
  renderTop(); renderRail(); renderNow();
  const v = $('#view');
  v.innerHTML = [null, vWall, vDeal, vTerms, vSign, vMake, vQC, vPay][S.stage]();
  if (S.stage === 2) { renderContract([], true); renderChat(true); }
  if (S.stage === 1 && !seller()) { if (!S.wallPlayed) playWall(); else drawWall(); }
}
function refresh(flash) { renderTop(); renderRail(); renderNow(flash); }

/* ───────── ① RFQ · Room wall ───────── */
function vWall() {
  if (seller()) return `<div class="card seller-wall"><span class="chip">${I.eyeoff}Information wall</span><h2>The factory can only see its own room.</h2><p class="muted" style="margin:0;max-width:640px">Sheng Lu can see the brief Noor sent and the 14 items aligned by both agents in its own Room. Who the other five factories are, how much they quoted, the buyer’s highest price and latest delivery date — Sheng Lu cannot see any of it; likewise, Noor cannot see Sheng Lu’s bottom price.</p></div>`;
  return `<div class="card wall">
    <div class="wall-h"><div><h2>6 factories in active talks at once</h2><div class="live"><span class="dot ${S.wallPlayed ? '' : 'live'}"></span>both agents go through the 14 items one by one · <button class="seq" data-act="replay">replay what happened on 12-01</button></div></div>
      <div class="ctl"><span><span class="lab">Quantity</span><span class="segm">${[3000, 5000, 10000].map(q => `<button class="${S.qty === q ? 'on' : ''}" data-act="qty" data-v="${q}">${q.toLocaleString('en-US')}</button>`).join('')}</span></span>
      <span><span class="lab">converted to</span><span class="segm">${Object.entries(DEST).map(([k, d]) => `<button class="${S.dest === k ? 'on' : ''}" data-act="dest" data-v="${k}" style="font-family:var(--sans)">${d.n}</button>`).join('')}</span></span></div></div>
    <div class="lines" id="wallSum"></div>
    <div class="wall-t"><div class="whead"><span></span><span>factory · the reason the agent wrote</span><span>14 items (hover to see which ones)</span><span style="text-align:right">landed unit price · same basis</span><span style="text-align:right">Delivery time</span></div>
    <div id="wrows"></div></div></div>
    <div class="sbar"><span>checked <b>${S.picked.size}</b> factories${S.picked.size ? ':' + ROOMS.filter(r => S.picked.has(r.id)).map(r => r.name.slice(2, 4)).join(', ') : ''} · leave the unchecked ones; they can still come in later</span><button class="btn blue" data-act="enter" ${S.picked.size ? '' : 'disabled'}>bring into the Deal Room${I.chev}</button></div>`;
}
function wallRows() {
  const sorted = [...ROOMS].sort((a, b) => (flags(a).length ? 1 : 0) - (flags(b).length ? 1 : 0) || landed(a).total - landed(b).total);
  const inl = sorted.filter(r => !flags(r).length && !r.ask).length, over = sorted.filter(r => flags(r).length).length, ask = sorted.filter(r => r.ask && !flags(r).length).length;
  $('#wallSum').innerHTML = `<span class="chip ok">${inl} factories within your line can be compared</span><span class="chip bad">${over} factories over the line</span><span class="chip ai">${ask} factories asking questions</span><span style="margin-left:6px">Your line: to port ≤ $${LINE.price} · After sign-off ≤ ${LINE.lead} days to ship · Deposit ≤ ${LINE.dep}%(held on platform only, not visible to factory)</span>`;
  return sorted.map((r, i) => {
    const L = landed(r), f = flags(r);
    return `<div class="wrow ${S.picked.has(r.id) ? 'picked' : ''} ${f.length ? 'over' : ''}" data-act="pick" data-id="${r.id}" role="checkbox" aria-checked="${S.picked.has(r.id)}" tabindex="0">
      <span class="ck">${I.check}</span>
      <span class="who"><b>${r.name}<span class="mono">#${i + 1} · ${r.city}</span></b><span class="rs">${r.reason}</span>
        <span class="fl">${f.map(([c, t]) => `<span class="chip ${c}">${t}</span>`).join('')}${r.ask ? '<span class="chip ai">Asking a question</span>' : ''}${r.payNote ? `<span class="chip">Payment: ${r.payNote}</span>` : ''}</span></span>
      <span class="cells" data-cells="${r.id}">${r.st.map((s, j) => `<i class="${S.wallPlayed ? 's-' + s : ''}" title="${CK[j].zh} · ${STC[s][0]}"></i>`).join('')}</span>
      <span class="pr"><span class="n">${p2(L.total)}</span><button class="bd" data-act="pop" data-id="${r.id}" aria-expanded="${S.pop === r.id}">How is it calculated</button></span>
      <span class="ld ${r.lead > LINE.lead ? 'bad' : ''}">${r.lead} days<small>Ship after sign-off</small></span>
      ${S.pop === r.id ? `<div class="pop" data-act="noop">${L.parts.map(([n, v]) => `<div class="r"><span>${n}</span><span>${v < 0 ? '−' : '+'}$${Math.abs(v).toFixed(2)}</span></div>`).join('')}<div class="r tot"><span>to ${DEST[S.dest].n}Each</span><span>${p2(L.total)}</span></div><div class="nt">Each supplier quotes differently (ex-works / FOB / CIF, whether tooling is included, payment ratio), so they must be converted to the same basis to compare.</div></div>` : ''}
    </div>`;
  }).join('');
}
function drawWall(animate) {
  const box = $('#wrows'); if (!box) return;
  const before = new Map($$('.wrow', box).map(el => [el.dataset.id, el.getBoundingClientRect().top]));
  box.innerHTML = wallRows();
  if (animate) $$('.wrow', box).forEach(el => {   // Change quantity / Change port: drag rows to reorder, slide to new position
    const b = before.get(el.dataset.id); if (b == null) return;
    const d = b - el.getBoundingClientRect().top; if (!d) return;
    el.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.22,1,.36,1)' });
    const n = $('.pr .n', el); n.animate([{ color: '#0A6FD6' }, { color: 'inherit' }], { duration: 900 });
  });
}
function playWall() {
  S.wallPlayed = false; drawWall();
  const cells = [];
  ROOMS.forEach(r => r.st.forEach((s, j) => cells.push([r.id, j, s])));
  cells.sort(() => Math.random() - .5);
  cells.forEach(([id, j, s], n) => later(120 + n * 38, () => {
    const el = $(`[data-cells="${id}"] i:nth-child(${j + 1})`); if (!el) return;
    el.className = 's-' + s + ' flip';
  }));
  later(160 + cells.length * 38, () => { S.wallPlayed = true; const d = $('.wall-h .live .dot'); if (d) d.classList.remove('live'); });
}

/* ───────── ② Deal Room ───────── */
function roomsHtml() {
  const rl = (r, on) => { const c = r.id === 'sl' ? CK.map(x => S.k[x.key].state) : r.st; const a = c.filter(s => s === 'agreed').length; const y = r.id === 'sl' && !seller() ? todos().filter(t => !['terms', 'sign'].includes(t.go)).length : 0;
    return `<button class="rm ${on ? 'on' : ''} ${S.picked.has(r.id) ? '' : 'held'}" data-act="room" data-id="${r.id}"><span class="h"><b>${r.name}</b>${S.picked.has(r.id) ? '<span class="chip" style="height:20px;font-size:11px">Deal Room</span>' : ''}</span>
      <span class="strip">${c.map(s => `<i class="s-${s}"></i>`).join('')}</span><span class="c"><span>${a}/14 matched</span>${y ? `<span class="y">Waiting for you ${y}</span>` : ''}</span></button>`; };
  if (seller()) { const c = CK.map(x => S.k[x.key].state); return `<span class="eyebrow">Your Room · 1</span><button class="rm on" data-act="noop"><span class="h"><b>Noor Devices (Dubai)</b><span class="chip" style="height:20px;font-size:11px">Deal Room</span></span><span class="strip">${c.map(s => `<i class="s-${s}"></i>`).join('')}</span><span class="c"><span>${c.filter(s => s === 'agreed').length}/14 matched</span></span></button><span class="small muted" style="padding:6px 4px;display:flex;gap:6px;align-items:flex-start">${I.eyeoff.replace('aria-hidden', 'style="width:15px;height:15px;margin-top:3px" aria-hidden')}Which other suppliers Noor is talking to and what they quoted are not visible to the factory.</span>`; }
  const deal = ROOMS.filter(r => S.picked.has(r.id)), held = ROOMS.filter(r => !S.picked.has(r.id));
  return `<span class="eyebrow">Deal Room · ${deal.length}</span>${deal.map(r => rl(r, r.id === 'sl')).join('')}<span class="eyebrow" style="margin-top:10px">On hold · ${held.length}</span>${held.map(r => rl(r, false)).join('')}`;
}
function vDeal() {
  return `<div class="dr">
    <aside class="rooms" id="rooms" aria-label="Room list">${roomsHtml()}</aside>
    <section class="contract" id="contract" aria-label="Where this deal stands"></section>
    <aside class="card chat ${S.chatOpen ? 'open' : ''}" id="chat" aria-label="Chat">
      <div class="chat-h"><div class="r1"><b>Chat · ${seller() ? 'Noor Devices (Dubai)' : 'Shenzhen Shenglu Technology'}</b><button class="x-b chat-x" data-act="chat-close" aria-label="Collapse chat">${I.x}</button></div>
        <div class="legend"><span><i class="l-own"></i>Me</span><span><i class="l-agt"></i>agent</span><span><i class="l-pf"></i>Platform record</span><span style="flex-basis:100%">Each line is translated into your language; tap Original to see the original wording</span></div></div>
      <div class="msgs" id="msgs"></div>
      ${seller() ? '<div class="composer ro"><span class="small muted">Factory view · read-only demo</span></div>' : `<div class="composer"><textarea id="say" rows="1" placeholder="Say this to Mr. Chen in your own voice (it will be translated into Chinese)" aria-label="Say to Mr. Chen"></textarea><button class="btn pri" data-act="say" aria-label="Send">${I.send}</button></div>`}
    </aside>
    <button class="chat-fab" data-act="chat-open">${I.chat}Chat<span class="n" id="fabN" ${S.unread ? '' : 'hidden'}>${S.unread}</span></button>
  </div>`;
}
function sideCell(side, x, key) {
  const v = side === 'b' ? x.b : x.s;
  const mine = seller() ? side === 's' : side === 'b';
  const who = mine ? (seller() ? 'You (Sheng Lu)' : 'You') : (seller() ? 'Noor' : 'Mr. Chen · Sheng Lu');
  return `<div class="side"><span class="w"><span>${who}</span>${v ? `<span class="${v.by === 'owner' ? 'own' : 'agt'}">${v.by === 'owner' ? 'Me' : 'agent'}</span>${v.seq ? `<button class="seq" data-act="src" data-seq="${v.seq}" aria-label="See original message ${v.seq} original message">#${v.seq}</button>` : ''}` : ''}</span>
    <span class="v ${v ? '' : 'nil'}">${v ? fmtVal(key, v.v) : '—'}</span></div>`;
}
const fmtVal = (key, v) => key === 'unit_price' ? v.replace(/(\$\d+\.\d\d)/, '<span class="n">$1</span>') : esc(v);
function waitTxt(x) {
  if (x.state === 'agreed') return '';
  const w = x.waiting === 'buyer' ? (seller() ? 'Waiting for the other side' : 'waiting on you') : x.waiting === 'seller' ? (seller() ? 'waiting on you' : 'Waiting for the other side') : '';
  return w ? `<span class="wt ${w === 'waiting on you' ? 'you' : ''}">${w}</span>` : '';
}
const SUG = {
  unit_price: '$$31.80 lands at Jebel Ali at $32.41 / per unit, within your limit ($35); on the same basis Tinglan is $31.79. You could try countering at $31.20.',
  payment: 'The 40% deposit is within your limit (max 40%); the extra 10% deposit, over 60 days at 8% per year, adds $0.04 per unit.',
  lead_time: '45 days is 5 days later than you said, but within your limit (50 days); estimated ship date 01-19, arriving at Jebel Ali around 02-10, leaving buffer before your latest arrival of 03-20.',
  incoterm: 'Yantian is the port in Shenzhen, consistent with the ‘FOB Shenzhen’ you mentioned.',
};
function ownerRow(c) {
  const x = S.k[c.key], [sz, sc] = STC[x.state];
  const yours = !seller() && x.state !== 'agreed' && x.waiting === 'buyer';
  const inBatch = batchLeft.has(c.key) && x.state !== 'agreed';
  const acts = yours && !inBatch ? `<div class="acts"><button class="btn pri sm" data-act="agree" data-k="${c.key}">${I.check}Accept Mr. Chen’s ${esc(x.s.v.split(' ·')[0])}</button><button class="btn gh sm" data-act="counter" data-k="${c.key}">Change to…</button></div>
    ${S.ctr === c.key ? `<div class="ctr"><input id="ctrIn" placeholder="${c.key === 'unit_price' ? 'e.g. $31.20' : 'e.g. 35% deposit · 65% into escrow after inspection'}" aria-label="The $ you want{c.zh}"><button class="btn pri sm" data-act="ctr-send" data-k="${c.key}">Send to Mr. Chen</button></div>` : ''}` : '';
  const sug = yours && !inBatch && SUG[c.key] ? `<div class="sug">${I.spark}<span><b style="color:var(--ai)">Your agent:</b>${SUG[c.key]}</span></div>` : '';
  const cols = seller() ? sideCell('s', x, c.key) + sideCell('b', x, c.key) : sideCell('b', x, c.key) + sideCell('s', x, c.key);
  return `<div class="orow ${yours && !inBatch ? 'yours' : ''} ${x.state}" id="row-${c.key}" data-k="${c.key}">
    <span class="nm"><span class="star" title="Both parties must decide in person">★</span>${c.zh}</span>${cols}
    <span class="st-col"><span class="chip ${sc}">${x.state === 'agreed' ? I.check : ''}${sz}</span>${waitTxt(x)}${inBatch && !seller() ? '<span class="wt you">Approve it together above</span>' : ''}</span>${sug}${acts}</div>`;
}
const CERT_OPTS = [
  { t: 'The factory provides the documents; you apply under your own company name', d: 'The factory provides the CE-RED report and a sample unit; you apply for TDRA in Dubai as the importer.', rec: true, say: 'You provide the documents; we apply for TDRA under our own company name.', en: 'You provide the documents; we apply for TDRA under our own company.' },
  { t: 'The factory uses a local agent to handle it', d: 'The agency fee is quoted by the factory and added to the unit price; you don’t need to handle the documents or the application.', say: 'Please use a local agent to handle TDRA, and quote us the fee.', en: 'Please have a local agent handle TDRA and quote us the fee.' },
  { t: 'Switch to the one that already has TDRA', d: 'Tinglan already has the same model with TDRA; move this item over to Tinglan to negotiate.', say: 'Let’s set TDRA aside for now and look at it separately.', en: 'Let us park TDRA for now.' },
];
function certsCard() {
  const x = S.k.certs;
  if (x.state === 'agreed') return '';
  const two = seller() ? sideCell('s', x, 'certs') + sideCell('b', x, 'certs') : sideCell('b', x, 'certs') + sideCell('s', x, 'certs');
  return `<div class="conf" id="row-certs"><div class="ch"><span class="chip ${x.state === 'conflict' ? 'bad' : 'dash'}">${x.state === 'conflict' ? 'Mismatched' : 'Awaiting reply'}</span><b>Certifications</b>${waitTxt(x)}<span class="small muted">— The platform offered three options based on both sides’ input</span></div>
    <div class="two">${two}</div>
    ${seller() ? '' : `<div class="opts">${CERT_OPTS.map((o, i) => `<button class="opt ${o.rec ? 'rec' : ''} ${S.certPick === i ? 'on' : ''}" data-act="cert" data-i="${i}" ${S.certPick != null ? 'disabled' : ''}><b>${o.t}</b><span>${o.d}</span>${o.rec ? '<span class="tag">The agent recommends this one</span>' : ''}</button>`).join('')}</div>`}</div>`;
}
function agentRow(c) {
  const x = S.k[c.key];
  const open = x.state !== 'agreed';
  const yours = open && !seller() && x.waiting === 'buyer';
  const mineV = seller() ? x.s : x.b, theirV = seller() ? x.b : x.s;
  return `<div class="arow ${open ? 'open' : ''}" id="row-${c.key}" data-k="${c.key}"><span class="nm">${c.zh}</span>
    <span class="v">${esc(open ? mineV.v : x.b.v)}${open ? `<span class="theirs">${seller() ? 'Noor' : 'Mr. Chen'}${theirV.by === 'owner' ? 'Me' : ' ’s agent'}: ${esc(theirV.v)} <button class="seq" data-act="src" data-seq="${theirV.seq}">#${theirV.seq}</button></span>` : ''}</span>
    <span class="r">${open ? `<span class="chip ${STC[x.state][1]}">${STC[x.state][0]}</span>${waitTxt(x)}${yours ? `<button class="btn pri sm" data-act="agree" data-k="${c.key}">${I.check}Accept</button>` : ''}${!seller() && x.waiting === 'seller' && c.key === 'logo' ? '<button class="btn gh sm" data-act="nudge">Send a reminder</button>' : ''}` : `<button class="seq" data-act="src" data-seq="${x.s.seq}" aria-label="See the basis">#${x.s.seq}</button><span class="chip ok">${I.check}Matched</span>`}</span></div>`;
}
function renderContract(justKeys = [], intro = false) {
  const box = $('#contract'); if (!box) return;
  const rb = $('#rooms'); if (rb) { const sx = rb.scrollLeft; rb.innerHTML = roomsHtml(); rb.scrollLeft = sx; }
  const c = counts();
  const bl = [...batchLeft].filter(k => S.k[k].state !== 'agreed');
  const owners = CK.filter(x => x.owner), rest = CK.filter(x => !x.owner && x.key !== 'certs');
  const restOpen = rest.filter(x => S.k[x.key].state !== 'agreed'), restDone = rest.filter(x => S.k[x.key].state === 'agreed');
  box.innerHTML = `
    <div class="card"><div class="k-head"><div class="k-score">${c.agreed}<small>/14</small><span class="of">It matches</span></div>
      <div><span class="eyebrow">Deal Room · ${seller() ? 'You (Sound Deer) × Noor Devices' : 'Shenzhen Sound Deer Technology · Mr. Chen'}</span></div>
      <div style="display:grid;gap:10px"><div class="k-bar ${intro ? 'intro' : ''}" aria-hidden="true">${CK.map((x, i) => `<i class="s-${S.k[x.key].state}" style="--i:${i}" data-n="${x.zh} · ${STC[S.k[x.key].state][0]}" data-k="${x.key}"></i>`).join('')}</div>
      <div class="k-counts"><span class="chip ok">${c.agreed} Matched</span><span class="chip warn">${c.owners} Awaiting both principals</span><span class="chip bad">${c.conflict} Mismatched</span><span class="chip dash">${c.open} Awaiting reply</span></div></div></div></div>
    ${seller() ? `<div class="mandate" style="margin-top:14px"><div class="mh">${I.lock}<b>Only you can see: the authorization you gave the agent</b></div><ul>
      <li>Floor price <b>$29.90</b> / Only · the platform blocks it, so the agent can’t quote lower</li><li>Price and discount:<b>Only Mr. Chen himself can decide</b></li>
      <li>Payment: the agent can agree directly <b>30/70, 40/60</b></li><li>Lead time:<b>No shorter than 40 days</b>, trade term FOB Yantian / Shenzhen</li></ul>
      <span class="small muted">And the other way around: Noor’s highest price, latest delivery, and maximum deposit are also hidden from you.</span></div>
      <div class="ro-note">${I.eyeoff}Factory view · read-only demo. On the same contract, each side sees their own column first.</div>` : ''}
    ${!seller() && bl.length ? `<div class="batch" id="batch"><div class="bh"><b>Mr. Chen himself said ${bl.length} items, pending your confirmation</b><span class="small muted">Agent has checked: all within your limits. Remove the ones you disagree with, then tap</span></div>
      ${bl.map(k => `<label><input type="checkbox" data-bk="${k}" checked><b>${NM[k]}</b><span>${esc(S.k[k].s.v)}</span><button type="button" class="seq" data-act="src" data-seq="${S.k[k].s.seq}">#${S.k[k].s.seq}</button><span class="why">${SUG[k] || ''}</span></label>`).join('')}
      <div class="ba"><button class="btn pri" data-act="batch">${I.check}Accept the checked ones</button><span class="small muted">Once accepted, it’s recorded as your own words, with the original quote number</span></div></div>` : ''}
    <div class="grp"><b>Must be decided by you two in person</b><span class="small">★ Unit price, lead time, trade term, payment: the agent can only propose; it counts only when both principals have said so</span></div>
    ${owners.map(ownerRow).join('')}
    ${certsCard()}
    ${restOpen.length ? `<div class="grp"><b>Still being matched</b></div><div class="alist">${restOpen.map(agentRow).join('')}</div>` : ''}
    <div class="grp"><b>Items already matched by both agents</b><span class="small">${restDone.length + (S.k.certs.state === 'agreed' ? 1 : 0)} items · every item can be traced back to the original quote</span></div>
    <div class="alist">${[...restDone, ...(S.k.certs.state === 'agreed' ? [CK.find(x => x.key === 'certs')] : [])].map(agentRow).join('')}</div>
    <div class="tfoot"><div><span class="eyebrow">terms</span><div><b>${S.terms === 'effective' ? 'v3 in effect (14 items)' : S.terms === 'proposed' ? 'v3 is out, pending approval from both principals' : 'v2 in effect (12-05 · 8 items)'}</b> · ${allAgreed() ? 'All 14 items are matched' : `Still missing ${14 - c.agreed} items to release v3`}</div></div>
      ${seller() ? '' : S.terms === 'none' ? `<button class="btn ${allAgreed() ? 'blue' : 'gh'}" data-act="make-terms" ${allAgreed() ? '' : 'disabled'}>Draft terms v3</button>` : '<button class="btn gh" data-act="stage" data-i="3">View terms v3</button>'}</div>`;
  justKeys.forEach(k => { const r = $(`#row-${k}`); if (r) { r.classList.add('just'); } const b = $(`.k-bar i[data-k="${k}"]`); if (b) { b.classList.add('pop'); later(380, () => b.classList.remove('pop')); } });
  if (S.ctr) { const i = $('#ctrIn'); if (i) i.focus(); }
}

/* Chat */
function whoOf(m) {
  const sv = seller();
  const map = {
    me: { mine: !sv, own: true, n: sv ? 'Sara · Noor' : 'You', tag: 'Me' },
    mya: { mine: !sv, own: false, n: sv ? 'Noor’s agent' : 'Your agent', tag: 'agent' },
    po: { mine: sv, own: true, n: sv ? 'You (Mr. Chen)' : 'Mr. Chen · Sheng Lu', tag: 'Me' },
    pa: { mine: sv, own: false, n: sv ? 'Your agent' : 'SoundDeer’s agent', tag: 'agent' },
  };
  return map[m.who];
}
function msgHtml(m) {
  if (m.who === 'pf') return `<div class="m pf" data-seq="${m.seq}"><div class="bb">#${m.seq} · ${esc(m.text)}</div></div>`;
  const w = whoOf(m);
  return `<div class="m ${w.mine ? 'mine' : 'theirs'} ${w.own ? 'own' : 'agt'}" data-seq="${m.seq}"><div class="mh"><b>${w.n}</b><span class="tag">${w.tag}</span><span class="mono">#${m.seq} · ${m.at}</span></div>
    <div class="bb">${esc(m.text)}</div>${m.orig ? `<details class="orig"><summary>Original text</summary><div>${esc(m.orig)}</div></details>` : ''}</div>`;
}
function renderChat(scroll) {
  const box = $('#msgs'); if (!box) return;
  box.innerHTML = `<div class="m pf"><div class="bb">35 earlier entries · both agents’ records on the 14 items during the RFQ stage</div></div>` + S.msgs.map(msgHtml).join('') +
    (S.typing ? `<div class="typing"><span class="dots"><i></i><i></i><i></i></span>${S.typing}</div>` : '');
  if (scroll) box.scrollTop = box.scrollHeight;
  const f = $('#fabN'); if (f) { f.textContent = S.unread; f.hidden = S.chatOpen || !S.unread; }
}
function push(who, text, orig) {
  S.seq++; S.msgs.push(M(S.seq, who, now(), text, orig));
  if (!S.chatOpen) S.unread++;
  renderChat(true);
  return S.seq;
}
function typing(who, ms, fn) { S.typing = who; renderChat(true); later(ms, () => { S.typing = null; fn(); renderChat(true); }); }

/* Action: acknowledge / Counter-offer */
function agree(key, opts = {}) {
  const x = S.k[key];
  const val = x.s.v;
  if (!opts.silent) {
    const seq = push('me', `I acknowledge: ${NM[key]} ${val}`, `Agreed: ${NM[key]} — ${val}`);
    x.b = B(val, 'owner', seq);
  } else x.b = B(val, 'owner', opts.seq);
  x.state = 'agreed'; x.waiting = null;
  if (key === 'unit_price') S.price = parseFloat(val.replace(/[^\d.]/g, '')) || S.price;
  if (key === 'payment') S.dep = parseInt(val, 10) || S.dep;
  if (key === 'logo' && /600/.test(val)) S.logoFee = 600;
}
function afterChange(keys) {
  push('pf', keys.map(k => `${NM[k]} → Matched (both principals)`).join(';'));
  renderContract(keys); refresh(true); bumpInbox();
  if (allAgreed()) toast('All 14 items match; we can issue terms v3');
}
function counter(key, raw) {
  const x = S.k[key];
  if (key === 'unit_price') {
    const n = parseFloat(String(raw).replace(/[^\d.]/g, ''));
    if (!n) { toast('Enter a number, e.g. $31.20', true); return; }
    const seq = push('me', `Unit price $${n.toFixed(2)} FOB Yantian; we can settle on that.`, `$${n.toFixed(2)} FOB Yantian and we have a deal.`);
    x.b = B(`$${n.toFixed(2)} / pcs · FOB`, 'owner', seq); x.waiting = 'seller'; S.ctr = null;
    renderContract([key]); refresh();
    typing('Mr. Chen is typing…', 2200, () => {
      if (n >= 31.20) {   // Mr. Chen himself said the same number → Both principals have stated it → Settled
        const s2 = push('po', `OK, then $${n.toFixed(2)}.`);
        x.s = B(`$${n.toFixed(2)} / pcs · FOB Yantian`, 'owner', s2); x.state = 'agreed'; x.waiting = null; S.price = n;
        afterChange([key]);
      } else {
        const s2 = push('po', '31.2 works; any lower and we truly can’t do it — the material cost is right there.');
        x.s = B('$31.20 / pcs · FOB Yantian', 'owner', s2); x.waiting = 'buyer';
        push('pf', 'Unit price: counterparty principal $31.20');
        renderContract([key]); refresh(true); bumpInbox();
      }
    });
    return;
  }
  if (key === 'payment') {
    const seq = push('me', `Payment: ${raw}`, `Payment: ${raw}`);
    x.b = B(String(raw), 'owner', seq); x.waiting = 'seller'; S.ctr = null;
    renderContract([key]); refresh();
    typing('Mr. Chen is typing…', 2200, () => {
      const s2 = push('po', 'Then 35/65; can’t go lower — the deposit is for buying materials.');
      x.s = B('35% deposit · 65% into escrow after inspection', 'owner', s2); x.waiting = 'buyer';
      push('pf', 'Payment terms: counterparty principal 35% / 65%');
      renderContract([key]); refresh(true); bumpInbox();
    });
    return;
  }
  const seq = push('me', `${NM[key]}: ${raw}`); x.b = B(String(raw), 'owner', seq); x.waiting = 'seller'; S.ctr = null; renderContract([key]); refresh();
}
function say(text) {
  if (!text.trim()) return;
  const m = text.match(/\$?\s?(\d{2}(?:\.\d{1,2})?)/);
  if (m && S.k.unit_price.state !== 'agreed' && /\$|Unit price|Price|price/i.test(text)) { counter('unit_price', m[1]); return; }
  push('me', text);
  typing('SoundDeer’s agent is typing…', 1200, () => { push('pa', 'Received; forwarded to Mr. Chen.'); push('pf', 'The contract recorder read this: it did not change any of the 14 items.'); });
}

/* ───────── ③ terms ───────── */
function vTerms() {
  const v3 = S.terms !== 'none';
  const rows = CK.map(c => {
    const x = S.k[c.key]; const old = V2[c.key]; const nw = x.state === 'agreed' ? x.b.v : null;
    const ch = v3 && old !== nw;
    return `<div class="r ${ch ? 'ch' : ''}"><span><b>${c.zh}</b>${c.owner ? ' <span class="star">★</span>' : ''}</span><span class="old ${ch && old ? 'x' : ''}">${old ? esc(old) : '—'}</span><span>${v3 ? esc(nw) : nw ? `<span class="muted">${esc(nw)}</span>` : '<span style="color:var(--warn)">Still negotiating</span>'}${ch ? ' <span class="chip blue" style="height:20px;font-size:11px">' + (old ? 'Edit' : 'New') + '</span>' : ''}</span>
      <span class="src">${v3 && x.b && x.s ? `<button class="seq" data-act="src2" data-seq="${x.b.seq}">#${x.b.seq}</button>${x.b.by === 'owner' ? 'you yourself' : 'Your agent'} · <button class="seq" data-act="src2" data-seq="${x.s.seq}">#${x.s.seq}</button>${x.s.by === 'owner' ? 'Mr. Chen himself' : 'the other party’s agent'}` : ''}</span></div>`;
  }).join('');
  return `<div class="card terms"><div class="terms-h"><div><span class="eyebrow">Terms · Shenzhen SoundDeer Tech</span><h2>${v3 ? 'Terms v3 · 14 items' : 'Terms v2 · in effect'}</h2></div>
    <div class="apv"><span class="who ${S.buyerOk ? 'ok' : ''}"><span class="avatar">S</span>You ${S.buyerOk ? I.check : '○'}</span><span class="who ${S.sellerOk ? 'ok' : ''}"><span class="avatar" style="background:#3A3A37">Chen</span>Mr. Chen ${S.sellerOk ? I.check : '○'}</span>
    ${S.terms === 'effective' ? `<span class="stamp">in effect<small>${S.termsAt}</small></span>` : ''}</div></div>
    <div class="tv"><div class="r"><span>items</span><span>v2 (12-05)</span><span>${v3 ? 'v3' : 'v3 (not out yet)'}</span><span>Basis</span></div>${rows}</div>
    <p class="small muted" style="margin:0">Terms aren’t written by anyone — they grow out of the conversation: every item quotes the parties’ own words; unit price, lead time, Incoterms, and payment must be quoted from the parties themselves (not their agents). They take effect only once both parties have confirmed them.</p>
    ${S.terms === 'proposed' && !S.buyerOk && !seller() ? `<div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn pri" data-act="approve">${I.check}I approve v3</button><button class="btn gh" data-act="stage" data-i="2">Back to the Deal Room to continue</button></div>` : ''}</div>`;
}

/* ───────── ④ Sign PO / PI ───────── */
function vSign() {
  const tp = finalPrice(), tot = total();
  return `<div class="sign">
    <article class="doc" aria-label="Purchase order draft"><div class="dh"><img src="assets/port-lockup.svg" alt="Equator Port"><div class="dt">Purchase order PO<small>NR-PO-2612-01 · 2026-12-08 · from Terms v3</small></div></div>
      <div class="parties"><div><span class="eyebrow">Buyer</span><b>Noor Devices FZ-LLC</b><span class="muted">Dubai · Sara</span></div><div><span class="eyebrow">Seller</span><b>Shenzhen SoundDeer Technology Co., Ltd.</b><span class="muted">Shenzhen Longhua · Mr. Chen</span></div></div>
      <table><thead><tr><th>Product</th><th class="n">Quantity</th><th class="n">Unit price</th><th class="n">Amount</th></tr></thead><tbody>
        <tr><td><b>AI voice recorder pendant NR-01</b><br><span class="muted">Generic VP-2 modified · spec pack v4 · per the 12-05 sealed sample</span></td><td class="n">5,000</td><td class="n">${p2(tp)}</td><td class="n">${usd(5000 * tp)}</td></tr>
        ${S.logoFee ? `<tr><td>App splash screen rebranding (one-time)</td><td class="n">1</td><td class="n">$600.00</td><td class="n">$600</td></tr>` : ''}
        <tr class="tot"><td colspan="3">Total · USD · FOB Yantian</td><td class="n">${usd(tot)}</td></tr></tbody></table>
      <div class="small muted">Lead time: ship within 45 days after sealed sample · Packaging: color box, 1 unit per box, 100 units / Carton · Inspection: AQL Level II + 100% voice function check · Certifications: CE-RED, FCC, UN38.3, TDRA per Terms v3</div>
      <div class="sig"><div><span class="eyebrow">Buyer’s signature</span>${S.po ? '<span class="signed">Sara</span><span class="small muted">Passkey · 12-08 15:02</span>' : '<span class="muted small">Not signed</span>'}</div>
        <div><span class="eyebrow">Seller signed the PI</span>${S.pi ? '<span class="signed">Chen Li</span><span class="small muted">Link in WeChat · 12-08 15:20</span>' : '<span class="muted small">Not signed</span>'}</div></div></article>
    <div class="side-p">
      <div class="card auth"><h3>Signing means you agree to these release terms in advance</h3>
        <div class="ln"><b>Deposit ${S.dep}%</b><span class="amt">${usd(depAmt())}</span><span class="how">You pay after both sides sign; on the day it arrives, a licensed institution pays it to the factory (not escrowed — the factory needs it to buy materials).</span></div>
        <div class="ln"><b>Balance ${100 - S.dep}%</b><span class="amt">${usd(balAmt())}</span><span class="how">You pay it into escrow after inspection passes. The inspection report is sent directly by the inspection agency, and the bill of lading copy is verified with the shipping company; once both are in → 5-business-day objection window → if you don’t call a stop, it’s released to the factory automatically.</span></div>
        <div class="lockl">${I.lock}<span>The receiving account is locked at signing. Changing it requires signatures from both sides, independent verification, and on this order you personally click release.</span></div></div>
      <div class="card sgst"><div class="r"><b>Sign</b><span class="small muted">You sign the PO · Mr. Chen signs the PI</span></div>
        <div class="r"><span>PO · you sign</span>${S.po ? `<span class="chip ok">${I.check}Signed</span>` : '<span class="chip dash">Not signed</span>'}</div>
        <div class="r"><span>PI · Mr. Chen signed</span>${S.pi ? `<span class="chip ok">${I.check}Signed</span>` : S.po ? '<span class="chip warn">Waiting for Mr. Chen</span>' : '<span class="chip dash">Not signed</span>'}</div>
        <div class="r"><span>Deposit</span>${S.paid ? `<span class="chip ok">${I.check}Paid · reaches the factory today</span>` : '<span class="chip dash">Pay after both sides sign</span>'}</div>
        ${seller() ? '' : !S.po ? `<button class="btn pri" data-act="sign-po" ${S.terms === 'effective' ? '' : 'disabled'}>${I.fp}Sign the PO with a passkey</button>${S.terms === 'effective' ? '' : '<span class="small muted">Can only sign after terms v3 take effect</span>'}` : S.pi && !S.paid ? `<button class="btn blue" data-act="pay-dep">Pay deposit ${usd(depAmt())}</button>` : S.paid ? `<div class="done-b">${I.check}Both sides signed, deposit paid. The factory is starting to prepare materials.</div>` : ''}
      </div></div></div>`;
}

/* ───────── ⑤ production ───────── */
const DELAY = [
  { t: 'Waiting · whole shipment loads 4 days late', d: '01-19 → Loading on 01-23, arrival around 02-14, still with margin before your latest delivery date of 03-20.', short: 'Whole shipment loads 4 days late', ag: 'The merchandiser has written the new loading date into the tracking sheet; the arrival date has been synced to your forwarder.' },
  { t: 'Split into two batches · 3,000 units first', d: '3,000 units load on 01-19 as scheduled; 2,000 units are 6 days late. One extra shipment costs about $380, and Mr. Chen says he’ll cover it.', short: 'Ship 3,000 units first, the remaining 2,000 units 6 days late', ag: 'Split shipment changed 2 items; agent has drafted terms v4, pending Mr. Chen’s approval.', v4: true },
  { t: 'Late-delivery penalty', d: 'Terms v3 did not include a late-delivery penalty; need to add one: 0.3% of goods value deducted per day of delay. Mr. Chen must approve.', short: 'Per-day penalty (to be added to terms)', ag: 'Adding the penalty is a new clause; terms v4 drafted, pending Mr. Chen’s approval.', v4: true },
];
function vMake() {
  const N = (st, t, d, plan, act, extra = '') => `<div class="node ${st}"><span class="k">${st === 'done' ? I.check : ''}</span><div class="b"><b>${t}</b><span class="d">${d}</span>${extra}</div><span class="dt2">${act || plan}<small>${act && act !== plan ? 'Plan ' + plan : 'Plan'}</small></span></div>`;
  return `<div class="make"><div class="card tl"><span class="eyebrow">Production · Order tracking sheet · Updated every Monday</span><h2>Week 3 · SMT in progress</h2>
    ${N('done', 'Deposit received, factory starts preparing materials', 'Licensed institution paid the factory on 12-09', '12-09', '12-09')}
    ${N('done', 'Materials all received', 'PCBA, battery, and aluminum casing all arrived at warehouse', '12-16', '12-16')}
    ${N('done', 'First article confirmation', 'Compared against the 12-05 sealed sample; Sara approved', '12-19', '12-20', `<figure class="ph" style="margin:8px 0 0"><img src="assets/pendant-real.jpg" alt="First article photos"><img src="assets/pendant-exploded.jpg" alt="Photos of the disassembled first article"><figcaption>Merchandiser took photos · 12-20</figcaption></figure>`)}
    ${N('cur', 'SMT · 50%', 'PCBA SMT schedule was pushed back by an urgent order; may be delayed 4 days', '12-29', '')}
    ${N('', 'Assembly · Full audio inspection', 'Record 30 seconds of audio for each of the 5,000 units and play back', '01-08', '')}
    ${N('', 'Completed · Packaging', 'Color box, one unit per box, 100 units / Carton', '01-14', '')}
    ${N('', 'Inspection', 'Third-party AQL Level II; report sent directly to the platform', '01-15', '')}
    ${N('', 'Loading', 'Yantian → Jebel Ali', '01-19', '')}</div>
    <div style="display:grid;gap:14px;align-content:start">
      <div class="card mer"><span class="eyebrow">Merchandising is done by humans, not AI guesswork</span><div class="p"><span class="avatar">Lin</span><div><b>Lin Xue · Equator merchandiser</b><div class="small muted">Go to the factory floor every Monday; the delivery date changes daily, so her word is final.</div></div></div></div>
      ${S.delay ? `<div class="decided"><span class="eyebrow">You decided · stays on record.</span><b>${S.delay.short}</b><span class="small" style="opacity:.75">${S.delay.ag}</span></div>` : `<div class="card delay" id="delay"><span class="chip warn">Could be 4 days late.</span><h3>Pick one of three options.</h3>
        <div class="opts">${DELAY.map((o, i) => `<button class="opt ${i === 0 ? 'rec' : ''}" data-act="delay" data-i="${i}" ${seller() ? 'disabled' : ''}><b>${o.t}</b><span>${o.d}</span>${i === 0 ? '<span class="tag">Agent suggestion: easiest, no impact on arrival.</span>' : ''}</button>`).join('')}</div>
        <span class="small muted">Your choice stays on record; changed terms create a new version, only valid once Mr. Chen approves.</span></div>`}
      ${S.reached === 5 && !seller() ? '<button class="btn gh" data-act="ff" data-i="6">(Demo) Fast-forward to inspection · loading</button>' : ''}
    </div></div>`;
}

/* ───────── ⑥ inspection · shipment ───────── */
function vQC() {
  return `<div class="qc">
    <div class="card"><span class="eyebrow">Inspection report · QC-2601-118</span><h3>AQL Level II · 200 units sampled</h3>
      <div class="src-l">${I.lock}Inspection agency sent directly to platform · 01-15 16:40 · factory cannot access this report</div>
      <div class="kv"><span class="k2">Critical defects</span><span>Allowed 0</span><span class="v2">0</span><span class="k2">Major defects (AQL 2.5)</span><span>Allowed 10</span><span class="v2">3</span><span class="k2">Minor defects (AQL 4.0)</span><span>Allowed 14</span><span class="v2">6</span><span class="k2">Recording function fully checked</span><span>5,000 pcs</span><span class="v2">4 units reworked, already replaced</span><span class="k2">Comparison</span><span>Spec pack v4 · 12-05 sealed sample</span><span class="v2">Consistent</span></div>
      <div class="verdict">${I.check}Passed · inspection checklist auto-generated from spec pack v4, each item maps to a spec field</div></div>
    <div class="card"><span class="eyebrow">Loading · Bill of Lading</span><h3>Yantian → Jebel Ali</h3>
      <div class="src-l">${I.ship}Bill of Lading copy verified with shipping line · 01-19</div>
      <div class="kv"><span class="k2">Bill of Lading number</span><span>Example</span><span class="v2">EQ-BL-2601-0193</span><span class="k2">Quantity</span><span>Matches packing list</span><span class="v2">50 cartons ${I.check.replace('aria-hidden', 'style="width:14px;height:14px;display:inline;color:#1E8A57" aria-hidden')}</span><span class="k2">Gross weight</span><span>Matches packing list</span><span class="v2">480 kg</span><span class="k2">Amount</span><span>matches the commercial invoice</span><span class="v2">${usd(total())}</span><span class="k2">consignee</span><span>matches the PO</span><span class="v2">Noor Devices</span></div>
      <div class="verdict">${I.check}Verified · both conditions for the balance payment are met</div>
      ${S.reached === 6 && !seller() ? '<button class="btn gh" data-act="ff" data-i="7">(demo) fast-forward to release</button>' : ''}</div></div>`;
}

/* ───────── ⑦ Release · funds ───────── */
const STOP_OPTS = ['Quantity', 'Packaging', 'Specifications', 'Inspection', 'Documents', 'Other'];
function vPay() {
  const stopped = !!S.stop;
  const me = seller() ? 'Noor' : 'You', fac = seller() ? 'You (Sheng Lu)' : 'SoundDeer';
  const W = (cls) => `<span class="wire ${stopped && cls === 'on' ? 'paused' : cls}"></span>`;
  return `<div class="pay"><div class="card pipe"><div><span class="eyebrow">Funds · follow the terms</span><h2>${seller() ? 'What you will receive' : 'Where every dollar is now'}</h2></div>
    <div class="flow-row"><div class="fh"><b>Deposit ${S.dep}%</b><span class="mono">${usd(depAmt())}</span><span class="chip ok">${I.check}Paid · 12-09</span><span class="small muted">Paid after both sign; released to the factory the same day it arrives</span></div>
      <div class="flow"><span class="nd"><span class="bx ink">${me}</span></span>${W('done')}<span class="nd"><span class="bx">Licensed institution</span><small>Not held in escrow; transferred out the same day</small></span>${W('done')}<span class="nd"><span class="bx">${fac}</span></span></div></div>
    <div class="flow-row tall"><div class="fh"><b>Balance ${100 - S.dep}%</b><span class="mono">${usd(balAmt())}</span>${stopped ? `<span class="chip warn">${I.pause}Held · re-inspection in progress</span>` : '<span class="chip blue">In escrow · dispute period</span>'}<span class="small muted">Paid into escrow after inspection</span></div>
      <div class="flow"><span class="nd"><span class="bx ink">${me}</span></span>${W('done')}<span class="nd"><span class="bx esc">Escrow</span><small>Segregated account at a licensed institution · dedicated to this order</small></span>${W('on')}
        <span class="gate ok">${I.check}<span class="gl">Inspection passed<br>Uploaded directly by the institution</span></span>${W('on')}
        <span class="gate ok">${I.check}<span class="gl">Bill of lading verification<br>Shipping line</span></span>${W('on')}
        <span class="gate ${stopped ? 'stop' : 'wait'}">${stopped ? I.pause : '3'}<span class="gl">${stopped ? 'Re-inspection within 3 business days' : 'Dispute period<br>3 business days remaining'}</span></span>${W('')}
        <span class="nd"><span class="bx">${fac}</span><small>${stopped ? 'Pending re-inspection' : 'Auto-credit around 01-26'}</small></span></div></div>
    <div class="flow-row"><div class="fh"><b>Deducted from the same payment</b><span class="small muted">You pay once, and the platform splits it among the parties per the terms</span></div>
      <div class="flow"><span class="nd"><span class="bx esc">Escrow</span></span>${W('done')}<span class="nd"><span class="bx">Inspection agency</span><small>Inspection fee $${QC_FEE} · 01-16 Paid</small></span></div></div>
    <div class="pay-acts">${seller() ? '' : stopped ? `<button class="btn gh" data-act="unstop">Cancel hold</button>` : `<button class="btn gh" data-act="go:stop">${I.pause}Hold</button>`}
      <span class="chip">${I.lock}Payout account locked · ending 8821</span><span class="chip ok">${I.check}Payee = The exporter on the customs declaration</span></div>
    </div>
    ${S.stopOpen && !stopped ? `<div class="card stopbox" id="stopbox"><b>Which item is wrong?</b><div class="opts">${STOP_OPTS.map((o, i) => `<button class="opt ${S.stopPick === i ? 'on' : ''}" data-act="stop-pick" data-i="${i}"><b>${o}</b></button>`).join('')}</div>
      <textarea id="stopWhy" rows="2" placeholder="Write one line on what’s wrong, e.g. the shipping mark is missing the origin" style="border-radius:12px;border:1px solid var(--line-2);padding:10px 12px;background:var(--paper)"></textarea>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn pri" data-act="stop" ${S.stopPick == null ? 'disabled' : ''}>Confirm stop</button><button class="btn gh" data-act="stop-cancel">Never mind</button><span class="small muted">Stopping requires naming the item; it goes to re-inspection, and both sides accept the result.</span></div></div>` : ''}
    <div class="card ledger"><div class="r"><span>Date</span><span>Which payment</span><span style="text-align:right">Amount</span><span>Basis</span><span>Status</span></div>
      <div class="r"><span class="mono">12-09</span><span>Deposit → ${fac}</span><span class="n">${usd(depAmt())}</span><span class="ref">Terms v3 · Payment method · PO/PI signed by both parties</span><span><span class="chip ok">Paid</span></span></div>
      <div class="r"><span class="mono">01-16</span><span>${me}Paid into escrow (balance + inspection fee)</span><span class="n">${usd(balAmt() + QC_FEE)}</span><span class="ref">Inspection report QC-2601-118 passed</span><span><span class="chip blue">in escrow</span></span></div>
      <div class="r"><span class="mono">01-16</span><span>Inspection fee → Inspection agency</span><span class="n">$${QC_FEE}</span><span class="ref">Terms v3 · Inspection and shipment confirmation</span><span><span class="chip ok">Paid</span></span></div>
      <div class="r fut"><span class="mono">01-26</span><span>Balance → ${fac}</span><span class="n">${usd(balAmt())}</span><span class="ref">Inspection ✓ · Bill of lading ✓ · Objection period expired</span><span>${stopped ? '<span class="chip warn">Hold it</span>' : '<span class="chip dash">Auto-release on expiry</span>'}</span></div></div></div>`;
}

/* ───────── Drawer · My to-do ───────── */
function openInbox() {
  const t = seller() ? [] : todos();
  $('#layer').innerHTML = `<div class="scrim" data-act="inbox-x"></div><aside class="drawer" role="dialog" aria-label="My to-do"><div class="dh"><h3>My to-do · ${t.length}</h3><button class="x-b" data-act="inbox-x" aria-label="Close">${I.x}</button></div>
    <div class="list">${seller() ? `<div class="empty-ok">${I.eyeoff}<b>Factory view read-only demo</b><span>What Mr. Chen needs to decide right now is whether rebranding the App will be charged.</span></div>` : t.length ? t.map((x, i) => `<div class="todo"><span class="tp"><span class="dot" style="color:var(--warn)"></span>${x.who} · AI voice recorder pendant</span><b>${x.t}</b><span class="small muted">${x.d}</span><div class="ta"><button class="btn pri sm" data-act="todo" data-i="${i}">${x.btn}${I.chev}</button></div></div>`).join('') : `<div class="empty-ok">${I.check}<b>There is nothing for you to handle right now.</b><span>Your agent is keeping an eye on it; any replies will be pushed to your WhatsApp.</span></div>`}</div></aside>`;
}
const CMP = [
  ['Left column: one Room per supplier (progress bar, N waiting on you, mismatch)', 'Keep it. Change the progress bar to 14 segments so it’s obvious which item is stuck; on narrow screens, switch to horizontal cards.'],
  ['Middle column conversation: self / agent / Keep platforms separate,#number is clickable, original text collapsed', 'keep the three styles, move to the right column; from the contract point #number scrolls to that item and flashes'],
  ['right column ‘Where this deal stands’ 14 items in two columns', 'promote to main focus in the middle, in three groups: 4 items requiring the two principals to decide → Still being matched → agent already matched'],
  ['four states: awaiting answer / Matched / Awaiting both principals / Mismatched', 'as-is'],
  ['each item shows ‘waiting for whose reply’', 'as-is (waiting for you / waiting for the other party); automatically reversed on the factory side'],
  ['items waiting on you get a one-tap ‘Agree / change to…’', 'as-is; the button shows the other party’s value directly (accept Mr. Chen’s $31.80)'],
  ['‘The other party has stated N items, waiting for your confirmation’ — confirm all at once', 'Keep the original wording, put it at the top, and add the agent’s reason for recommending acceptance for each item'],
  ['The clause version takes effect only when both parties personally approve it', 'Standalone as paragraph 3: v2 → Item-by-item comparison with v3, changes highlighted, with each side’s original wording quoted for every item'],
  ['Update progress can be clicked at any time, and only decisions personally made by both parties are recorded', 'In the prototype, simplified to light up ‘Issue clause v3’ only after all 14 items are settled; in implementation, follow the original rules and allow partial versions to be issued at any time'],
  ['PO / PI signature (fill in the name on the spot) + payment release conditions listed before signing', 'Standalone as paragraph 4; change signature to passkey; keep the release conditions box as is'],
  ['After signing, go to Order File', 'Split into three stages — production, inspection · shipment, and release — all on the same path'],
  ['Payment rules: deposit released to the factory the day it arrives; balance goes into escrow after inspection; inspection photos uploaded directly + bill of lading verified + 5-business-day objection window; account changes require dual sign-off', 'Keep as is, drawn as the money path'],
];
const NEW = ['One line at the top under Now: who is waiting and what to do, with a single button', 'The seven stages on one path are the navigation (FLOW.md item 3); no more chat / Contract tab', 'My to-do (FLOW.md item 2)', 'Factory view: the same contract, with their own section first; only they can see their authorization limits; no visibility into other suppliers', 'Inquiry wall: 6 suppliers × 14 items compared at once; prices converted to a common per-unit landed cost, re-sorted instantly when quantity or port changes', 'For items that don’t match, the platform offers a few options to choose from', 'Three options for delaying order follow-up; changes to terms generate a new version', 'Stopping an order must specify which item'];
const TODO = ['Only Chinese was done (the product needs Chinese, English, and Russian)', 'The edit history for each item is not drawn yet', 'Only Shenglu is expanded', 'The card version in MCP is not done yet', 'All data is made up; not connected to a server'];
function openAbout() {
  $('#layer').innerHTML = `<div class="scrim" data-act="inbox-x"></div><aside class="drawer about" role="dialog" aria-label="Design notes"><div class="dh"><h3>Design notes</h3><button class="x-b" data-act="inbox-x" aria-label="Close">${I.x}</button></div>
    <div class="list"><div class="todo"><b>In one sentence</b><span class="small">Deal Room is a living contract. The two agents turn the conversation into terms, the terms into acceptance criteria, and the acceptance criteria are the release conditions. Humans only appear at three moments: choosing who, setting the four prices, and releasing the money.</span></div>
    <div class="todo"><b>Compared with the current Deal Room (web2/src/room.js)</b>${CMP.map(([a, b]) => `<div class="cmp"><span>${a}</span><span>${b}</span></div>`).join('')}</div>
    <div class="todo"><b>Newly added</b><ul>${NEW.map(x => `<li>${x}</li>`).join('')}</ul></div>
    <div class="todo"><b>Not done yet</b><ul>${TODO.map(x => `<li>${x}</li>`).join('')}</ul></div></div></aside>`;
}
function closeLayer() { $('#layer').innerHTML = ''; }
function goTodo(go) {
  closeLayer();
  if (go === 'terms') return setStage(3);
  if (go === 'sign') return setStage(4);
  if (S.stage !== 2) setStage(2);
  later(60, () => focusRow(go));
}
function focusRow(go) {
  const el = go === 'batch' ? $('#batch') : $(`#row-${go}`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.animate([{ boxShadow: '0 0 0 4px rgba(0,170,255,.7)' }, { boxShadow: '0 0 0 0 rgba(0,170,255,0)' }], { duration: 1400, easing: 'ease-out' });
}

/* ───────── Passkey ───────── */
function passkey(title, what, done) {
  $('#layer').innerHTML = `<div class="sheet" role="dialog" aria-label="${esc(title)}"><div class="pk"><img src="assets/port-lockup.svg" alt="Equator Port"><h3>${title}</h3><div class="what">${what}</div>
    <div class="fp go" id="fp">${I.fp}</div><span class="small" id="fpT">Use Touch ID on this device / Face ID confirmation</span><button class="btn gh sm" data-act="layer-x">Cancel</button></div></div>`;
  later(1500, () => { const f = $('#fp'); if (!f) return; f.className = 'fp ok'; f.innerHTML = I.check.replace('stroke-width="2.4"', 'stroke-width="2.6" style="width:40px;height:40px"'); $('#fpT').textContent = 'Confirmed'; later(650, () => { closeLayer(); done(); }); });
}

/* ───────── Miscellaneous ───────── */
function toast(msg, bad) {
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `${bad ? '' : I.check}<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(t); later(2700, () => t.remove());
}
function setStage(i) {
  S.stage = i; S.pop = null; S.ctr = null; render(); window.scrollTo({ top: 0, behavior: 'smooth' });
}
function reach(i) { S.reached = Math.max(S.reached, i); }

/* ───────── Click ───────── */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const a = b.dataset.act, d = b.dataset;
  if (a === 'noop') return;
  if (a.startsWith('go:')) { const t = a.slice(3); if (t === 'stop') { S.stopOpen = true; S.stopPick = null; render(); later(50, () => focusRow2('#stopbox')); return; } if (t === 'delay') return focusRow2('#delay'); return focusRow(t); }
  if (a.startsWith('stage:')) return setStage(+a.slice(6));
  switch (a) {
    case 'stage': return setStage(+d.i);
    case 'persp': S.view = d.v; S.chatOpen = false; render(); toast(seller() ? 'We’re now on the factory (Sheng Lu) side' : 'Back to the buyer (Noor) side'); return;
    case 'inbox': return openInbox();
    case 'about': return openAbout();
    case 'inbox-x': case 'layer-x': return closeLayer();
    case 'todo': return goTodo(todos()[+d.i].go);
    // ① RFQ
    case 'qty': S.qty = +d.v; S.pop = null; $$('.segm button[data-act="qty"]').forEach(x => x.classList.toggle('on', +x.dataset.v === S.qty)); return drawWall(true);
    case 'dest': S.dest = d.v; S.pop = null; $$('.segm button[data-act="dest"]').forEach(x => x.classList.toggle('on', x.dataset.v === S.dest)); return drawWall(true);
    case 'pop': e.stopPropagation(); S.pop = S.pop === d.id ? null : d.id; return drawWall();
    case 'pick': { if (e.target.closest('.pop')) return; const id = d.id; S.picked.has(id) ? S.picked.delete(id) : S.picked.add(id); S.pop = null; const v = $('#view'); v.innerHTML = vWall(); drawWall(); renderNow(); return; }
    case 'replay': S.wallPlayed = false; return playWall();
    case 'enter': if (!S.picked.has('sl')) { S.picked.add('sl'); toast('Only Sheng Lu is expanded in the prototype; I’ve checked it for you'); } else toast(`${S.picked.size} that entered the Deal Room; the unchecked ones stay`); return setStage(2);
    // ② Deal Room
    case 'room': if (d.id !== 'sl') toast(S.picked.has(d.id) ? 'Only Sheng Lu is expanded in the prototype' : 'Kept: can be brought into the Deal Room anytime (only Sheng Lu is expanded in the prototype)'); return;
    case 'src': case 'src2': {
      if (a === 'src2') { setStage(2); later(80, () => hit(+d.seq)); return; }
      hit(+d.seq); return;
    }
    case 'batch': {
      const ks = $$('[data-bk]:checked').map(i => i.dataset.bk);
      if (!ks.length) return toast('Nothing is checked', true);
      const vals = ks.map(k => `${NM[k]} ${S.k[k].s.v}`).join(';');
      const seq = push('me', `I acknowledge: ${vals}`, `Agreed: ${ks.map(k => NM[k]).join(', ')}`);
      ks.forEach(k => { agree(k, { silent: true, seq }); batchLeft.delete(k); });
      $$('[data-bk]').forEach(i => { if (!i.checked) batchLeft.delete(i.dataset.bk); });
      const bt = $('#batch'); if (bt) bt.classList.add('gone');
      later(420, () => afterChange(ks));
      return;
    }
    case 'agree': { const k = d.k; agree(k); afterChange([k]); return; }
    case 'counter': S.ctr = S.ctr === d.k ? null : d.k; return renderContract();
    case 'ctr-send': { const v = $('#ctrIn')?.value?.trim(); if (!v) return $('#ctrIn')?.focus(); return counter(d.k, v); }
    case 'cert': {
      S.certPick = +d.i; const o = CERT_OPTS[S.certPick];
      const seq = push('me', o.say, o.en);
      S.k.certs.b = B(`CE-RED · FCC · UN38.3 · TDRA: ${o.t}`, 'owner', seq); S.k.certs.state = 'open'; S.k.certs.waiting = 'seller';
      renderContract(['certs']); refresh();
      typing('SoundDeer’s agent is typing…', 1400, () => { const s2 = push('pa', 'OK, let’s do it this way. We’ll have the TDRA documents ready within three days.'); S.k.certs.s = B(S.k.certs.b.v, 'agent', s2); S.k.certs.state = 'agreed'; S.k.certs.waiting = null; afterChange(['certs']); });
      return;
    }
    case 'nudge': {
      push('pf', 'Reminded Mr. Chen: the App rebranding is waiting for his reply (pushed to his WeChat)');
      typing('Mr. Chen is typing…', 2000, () => { const s2 = push('po', 'App rebranding is fine, one-time licensing fee of $600, listed as a separate line.'); S.k.logo.s = B('Laser logo on the shell + rebrand the App splash screen · one-time $600', 'owner', s2); S.k.logo.state = 'owners'; S.k.logo.waiting = 'buyer'; push('pf', 'Logo and printing: the supplier himself, one-time $600'); renderContract(['logo']); refresh(true); bumpInbox(); });
      return;
    }
    case 'say': { const t = $('#say'); const v = t.value; t.value = ''; return say(v); }
    case 'chat-open': S.chatOpen = true; S.unread = 0; $('#chat').classList.add('open'); renderChat(true); return;
    case 'chat-close': S.chatOpen = false; $('#chat').classList.remove('open'); return;
    case 'make-terms': {
      if (!allAgreed()) return toast('Any items still not matched?', true);
      S.terms = 'proposed'; S.sellerOk = false; S.buyerOk = false; reach(3);
      push('pf', 'Terms v3 is out (14 items, each quoting both parties’ own words), waiting for both of you to approve');
      setStage(3);
      later(1600, () => { S.sellerOk = true; toast('Mr. Chen approved v3'); if (S.stage === 3) render(); else refresh(); bumpInbox(); });
      return;
    }
    // ③ terms
    case 'approve': {
      if (!S.sellerOk) { S.sellerOk = true; }
      S.buyerOk = true; S.terms = 'effective'; S.termsAt = '12-08 14:32'; reach(4);
      push('pf', 'Terms v3 → Effective (approved by both parties)');
      render(); toast('Terms v3 is effective'); return;
    }
    // ④ Sign
    case 'sign-po': {
      if (S.terms !== 'effective') return toast('Can only sign after terms v3 take effect', true);
      if (S.stage !== 4) setStage(4);
      return passkey('Sign PO NR-PO-2612-01', `${usd(total())} · Shenzhen Shenglu Technology<br><span class="muted">Signing means agreeing to the deposit / Release conditions for the balance payment</span>`, () => {
        S.po = true; render(); toast('PO is signed; pushed to Mr. Chen to sign the PI');
        later(1800, () => { S.pi = true; toast('Mr. Chen signed the PI on WeChat'); render(); bumpInbox(); });
      });
    }
    case 'pay-dep': return passkey(`Pay deposit ${usd(depAmt())}`, 'Paid to a licensed institution · transferred to Shenzhen Sheng Lu Technology the day it arrives<br><span class="muted">The receiving account was locked at signing</span>', () => { S.paid = true; reach(5); render(); toast('Deposit paid, arriving at the factory today'); });
    // ⑤ production
    case 'delay': { S.delay = DELAY[+d.i]; render(); toast(S.delay.v4 ? 'Terms v4 has been drafted, waiting for Mr. Chen to approve' : 'Noted, the order tracking sheet has been updated.'); return; }
    case 'ff': reach(+d.i); return setStage(+d.i);
    // ⑦ release payment
    case 'stop-pick': S.stopPick = +d.i; $$('#stopbox .opt').forEach((x, i) => x.classList.toggle('on', i === S.stopPick)); $('[data-act="stop"]').disabled = false; return;
    case 'stop': { const why = $('#stopWhy')?.value?.trim(); S.stop = STOP_OPTS[S.stopPick] + (why ? ':' + why : ''); S.stopOpen = false; render(); toast('Stopped, moved to re-inspection.'); return; }
    case 'stop-cancel': S.stopOpen = false; return render();
    case 'unstop': S.stop = null; render(); toast('Withdrawn, the objection period continues.'); return;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'ctrIn') { e.preventDefault(); $('[data-act="ctr-send"]')?.click(); }
  if (e.key === 'Enter' && e.target.id === 'say' && !e.shiftKey) { e.preventDefault(); $('[data-act="say"]')?.click(); }
  if ((e.key === ' ' || e.key === 'Enter') && e.target.classList?.contains('wrow')) { e.preventDefault(); e.target.click(); }
  if (e.key === 'Escape') closeLayer();
});
function hit(seq) {
  if (window.innerWidth <= 1180 && !S.chatOpen) { S.chatOpen = true; S.unread = 0; $('#chat')?.classList.add('open'); renderChat(); }
  const m = $(`#msgs .m[data-seq="${seq}"]`);
  if (!m) return toast(`#${seq} In the earlier RFQ records.`, true);
  m.scrollIntoView({ block: 'center', behavior: 'smooth' }); m.classList.remove('hit'); void m.offsetWidth; m.classList.add('hit');
}
function focusRow2(sel) { const el = $(sel); if (!el) return; el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.animate([{ boxShadow: '0 0 0 4px rgba(0,170,255,.7)' }, { boxShadow: '0 0 0 0 rgba(0,170,255,0)' }], { duration: 1400 }); }

// Address bar ?s=1..7 opens a specific section directly (for screenshots).
const q = new URLSearchParams(location.search);
if (q.get('v') === 'seller') S.view = 'seller';
if (q.get('s')) { const i = +q.get('s'); if (i >= 1 && i <= 7) S.stage = i; }
render();
