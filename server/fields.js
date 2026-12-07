// Brief items: fixed items, fixed formats, sources checked by the platform (2026-12-01: "too AI-like; I need clear categories, formatting and standards that the user can edit;
// AI-generated content must show its reasoning clearly" "all of this needs a person to confirm" "these are your AI guesses about what a person does, understand?").
//   - Items can only come from the category template (the agent cannot invent items such as "current status" or "basis for the look");
//   - Values follow a format: options (standard options, multiple allowed) / number + unit / L x W x H mm / date / short text / a pointer to a material. Explanations never go into the value; they go into why;
//   - The platform checks sources instead of trusting the model's labels: "you said" must be found in the owner's words or tapped options; "file text" must be found in the file text;
//     what is read from an image counts only as "AI looked"; anything not found is "AI guess" and must carry its reasoning (basis, logic, assumptions, confidence, alternatives);
//   - Everything the agent writes is only a suggestion (confirmed=false) until the owner confirms it; the agent cannot change what the owner confirmed, only propose "change to...".
import { one, all } from './db.js';
import crypto from 'node:crypto';

// Standard options: code -> English label
const O = (rows) => rows.map(([code, en]) => ({ code, en }));
const OPT = {
  purpose: O([['inside', 'Own use / internal sample'], ['merch', 'Fan merch'], ['retail', 'Retail stores'], ['ecom', 'E-commerce'], ['wholesale', 'Wholesale'], ['corporate', 'Corporate gifts'], ['crowd', 'Crowdfunding'], ['gift', 'Gifts']]),
  market: O([['none', 'Not for sale'], ['CN', 'China'], ['US', 'USA'], ['EU', 'EU'], ['UK', 'UK'], ['JP', 'Japan'], ['KR', 'Korea'], ['SEA', 'Southeast Asia'], ['ME', 'Middle East'], ['EAEU', 'Kazakhstan / Russia (EAEU)'], ['AU', 'Australia / NZ'], ['LATAM', 'Latin America'], ['AF', 'Africa']]),
  material: O([['resin', 'Resin'], ['pu', 'PU'], ['pvc', 'PVC'], ['abs', 'ABS'], ['pp', 'PP'], ['silicone', 'Silicone'], ['ss304', 'Stainless 304'], ['al', 'Aluminium'], ['zinc', 'Zinc alloy'], ['wood', 'Wood'], ['bamboo', 'Bamboo'], ['ceramic', 'Ceramic'], ['glass', 'Glass'], ['plush', 'Plush'], ['cotton', 'Cotton'], ['polyester', 'Polyester'], ['leather', 'Leather'], ['paper', 'Paper']]),
  color: O([['as_ref', 'As in the reference'], ['pantone', 'Pantone numbers'], ['multi', 'Several colorways'], ['tbd', 'To be decided']]),
  logo: O([['none', 'None'], ['print', 'Screen / pad print'], ['emb', 'Embroidery'], ['laser', 'Laser'], ['foil', 'Foil'], ['label', 'Woven label'], ['pack', 'Packaging only']]),
  packaging: O([['none', 'None'], ['opp', 'Clear bag'], ['header', 'Header card'], ['color_box', 'Printed box'], ['window_box', 'Window box'], ['kraft', 'Kraft box'], ['gift_box', 'Gift box'], ['mailer', 'Mailer box']]),
  labels: O([['barcode', 'Barcode (UPC/EAN)'], ['care', 'Care label'], ['warning', 'Warning label'], ['origin', 'Country of origin'], ['manual', 'Manual'], ['tracking', 'Tracking label (CPSIA)']]),
  certs: O([['none', 'None'], ['cpc', 'CPC / CPSIA'], ['astm', 'ASTM F963'], ['en71', 'EN71'], ['ce', 'CE'], ['ukca', 'UKCA'], ['fcc', 'FCC'], ['rohs', 'RoHS'], ['reach', 'REACH'], ['fda', 'FDA food contact'], ['lfgb', 'LFGB'], ['eac', 'EAC'], ['ccc', 'CCC'], ['pse', 'PSE'], ['kc', 'KC'], ['un383', 'UN38.3'], ['msds', 'MSDS'], ['prop65', 'Prop 65']]),
  ip: O([['own', 'My own design'], ['licensed', 'Licensed'], ['unsure', 'Not sure'], ['na', 'Not applicable']]),
  qc: O([['aql', 'Third-party inspection (AQL 2.5/4.0)'], ['factory', 'Factory self-check'], ['photo', 'Photo / video check'], ['none', 'No inspection']]),
  payment: O([['escrow_30_70', 'Escrow: 30% deposit, 70% balance'], ['escrow_full', 'Escrow: full, released on delivery'], ['other', 'Other']]),
  tooling: O([['none', 'No tooling'], ['existing', 'Existing mold'], ['new', 'New mold'], ['silicone', 'Silicone mold'], ['unsure', 'Factory to advise']]),
  incoterm: O([['EXW', 'EXW (ex works)'], ['FOB', 'FOB (loaded at a China port)'], ['CIF', 'CIF (to the destination port)'], ['DAP', 'DAP (to the door, duties unpaid)'], ['DDP', 'DDP (to the door, duties paid)']]),
  shipping: O([['sea', 'Sea'], ['air', 'Air'], ['express', 'Express'], ['rail', 'Rail'], ['pickup', 'Pick-up']]),
  supplier_req: O([['direct', 'Direct factory'], ['export', 'Export experience'], ['certs', 'Has the certifications'], ['small', 'Accepts small orders'], ['oem', 'Custom / OEM']]),
  ownership: O([['nda', 'NDA'], ['design', 'Design is mine'], ['mould', 'Mold is mine'], ['exclusive', 'Exclusive']]),
  craft: O([['print3d', '3D printing'], ['silicone', 'Silicone casting'], ['injection', 'Injection molding'], ['handpaint', 'Hand painting'], ['spray', 'Spray painting'], ['pad', 'Pad printing'], ['plating', 'Plating'], ['glaze', 'Glazing']]),
  chem: O([['lead', 'Lead / cadmium'], ['nickel', 'Nickel release'], ['formaldehyde', 'Formaldehyde'], ['phthalates', 'Phthalates']]),
  tolerance: O([['1mm', '±1 mm'], ['2mm', '±2 mm'], ['5pct', '±5%'], ['handmade', 'Handmade variation OK']]),
  fabric: O([['short_plush', 'Short plush'], ['long_plush', 'Long plush'], ['minky', 'Minky'], ['cotton', 'Cotton'], ['linen', 'Linen'], ['polyester', 'Polyester'], ['knit', 'Knit'], ['denim', 'Denim']]),
  eyes: O([['embroidered', 'Embroidered'], ['safety', 'Safety eyes'], ['printed', 'Printed']]),
  filling: O([['pp', 'PP fiber'], ['memory', 'Memory foam'], ['pellets', 'Pellets'], ['mixed', 'Mixed']]),
  print: O([['screen', 'Screen print'], ['laser', 'Laser'], ['transfer', 'Heat transfer'], ['uv', 'UV'], ['emb', 'Embroidery'], ['dtg', 'DTG']]),
  inner: O([['ss304', 'Stainless 304'], ['ss316', 'Stainless 316'], ['glass', 'Glass'], ['ceramic', 'Ceramic coating']]),
  kd: O([['kd', 'Knock-down'], ['assembled', 'Assembled']]),
};
OPT.mold = OPT.tooling;

// Format of each item (anything not listed is short text)
export const SCHEMA = {
  product: { type: 'text', max: 16 }, purpose: { type: 'multi' }, market: { type: 'multi' },
  style: { type: 'ref' }, shape: { type: 'ref' }, drawing: { type: 'ref' },
  size: { type: 'dims' }, dims: { type: 'dims' }, material: { type: 'multi' }, color: { type: 'enum', detail: 60 }, logo: { type: 'multi', detail: 60 },
  packaging: { type: 'multi', detail: 60 }, carton: { type: 'text', max: 24 }, labels: { type: 'multi' }, certs: { type: 'multi' }, ip: { type: 'enum' },
  samples: { type: 'number', unit: 'pcs' }, qc: { type: 'enum' }, quantity: { type: 'number', unit: 'pcs' }, target_price: { type: 'text', max: 20 },
  payment: { type: 'enum' }, tooling: { type: 'enum' }, mold: { type: 'enum' }, deadline: { type: 'date' }, timeline: { type: 'text', max: 24 },
  ship_to: { type: 'text', max: 24 }, incoterm: { type: 'enum' }, shipping: { type: 'multi' }, supplier_req: { type: 'multi' }, known_supplier: { type: 'text', max: 24 },
  defects: { type: 'text', max: 24 }, ownership: { type: 'multi' }, decider: { type: 'text', max: 40 },
  hs_code: { type: 'text', max: 14 }, barcode: { type: 'text', max: 14 },
  capacity: { type: 'number', unit: 'ml' }, battery: { type: 'number', unit: 'mAh' }, craft: { type: 'multi' }, chem: { type: 'multi' }, tolerance: { type: 'enum' },
  fabric: { type: 'multi' }, eyes: { type: 'enum' }, filling: { type: 'enum' }, print: { type: 'multi', detail: 60 }, inner: { type: 'enum' }, kd: { type: 'enum' },
};
export const optionsOf = (key) => OPT[key] || null;
// Category playbooks (server/skills) register their own items: format, standard options, English name
export function registerField(key, { type = 'text', options = null, max, detail, unit, en } = {}) {
  if (options && !OPT[key]) OPT[key] = O(options);
  if (!SCHEMA[key]) SCHEMA[key] = { type: options ? type : type, ...(max ? { max } : {}), ...(detail ? { detail } : {}), ...(unit ? { unit } : {}) };
  if (en && !LABEL_I18N.en[key]) LABEL_I18N.en[key] = en;
}
export const schemaOf = (key) => ({ type: 'text', max: 20, ...(SCHEMA[key] || {}), options: OPT[key] || null });

const squash = (s) => String(s ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
// Option names contain "/" and brackets ("Own use / internal sample", "EXW (ex works)"): the whole name or any one part counts as a match
const parts_ = (x) => [x, ...String(x).split(/\s*\/\s*|[()]/)].map(squash).filter(Boolean);
function matchOpt(key, word) {
  const w = squash(word); if (!w) return null;
  return (OPT[key] || []).find(o => [o.code, o.en].some(x => squash(x) === w)) || (OPT[key] || []).find(o => parts_(o.en).includes(w))
    || (OPT[key] || []).find(o => squash(o.en).startsWith(w) && w.length >= 2) || null;
}
const UNIT = { pcs: ['pcs', 'pc', 'piece', 'pieces', 'sets', 'set', 'units', 'unit'], ml: ['ml'], mAh: ['mah'] };

// Turn a value written by the model or the owner into the standard format: { ok, v (structured), value (display text, also used for factories and scoring), err }
export function normalize(key, raw, items = []) {
  const sc = schemaOf(key);
  const s = typeof raw === 'string' ? raw.trim() : raw;
  if (s == null || s === '') return { ok: false, err: 'No value' };
  // HS code: 6-10 digits (dots allowed); barcode: 12-digit UPC-A / 13-digit EAN-13 with a valid check digit
  if (key === 'hs_code') { const d = String(s).replace(/[.\s]/g, ''); if (!/^\d{6,10}$/.test(d)) return { ok: false, err: 'Write the HS code as 6-10 digits, for example 9503.00 or 9503000090' }; return { ok: true, v: { text: d }, value: d.length > 6 ? d.slice(0, 4) + '.' + d.slice(4, 6) + '.' + d.slice(6) : d.slice(0, 4) + '.' + d.slice(4) }; }
  if (key === 'barcode') { const d = String(s).replace(/\s/g, ''); if (!/^\d{12,13}$/.test(d)) return { ok: false, err: 'A barcode number has 12 (UPC-A) or 13 (EAN-13) digits from the owner\'s GS1 range; it cannot be made up' }; if (gtinCheck(d.slice(0, -1)) !== Number(d.slice(-1))) return { ok: false, err: 'The barcode\'s last (check) digit is wrong' }; return { ok: true, v: { text: d }, value: d }; }
  if (sc.type === 'enum' || sc.type === 'multi') {
    if (typeof s === 'string' && s.length > 60) return { ok: false, err: 'Pick standard options only (comma separated), not a sentence; explanations go into why' };
    // If the whole string is exactly one option (names can contain "/"), do not split; otherwise split on commas and semicolons
    const whole = matchOpt(key, s);
    const val = Array.isArray(s) ? s : whole ? [s] : String(s).split(/[,;|]+|\s+and\s+/i);
    const codes = [], other = [];
    let detail = '';
    for (const part of val) {
      const p = String(part).trim(); if (!p) continue;
      const m = p.match(/^other\s*:\s*(.+)$/i);
      if (m) { other.push(m[1].slice(0, 30)); continue; }
      const d = p.match(/^(?:detail|note)\s*:\s*(.+)$/i);
      if (d && sc.detail) { detail = d[1].slice(0, sc.detail); continue; }
      const o = matchOpt(key, p);
      const subs = !o && p.includes('/') ? p.split('/').map(x => matchOpt(key, x)) : null;   // "Resin/PU"
      if (subs && subs.every(Boolean)) { for (const x of subs) if (!codes.includes(x.code)) codes.push(x.code); continue; }
      if (o) { if (!codes.includes(o.code)) codes.push(o.code); } else if (p.length <= 40 && !sc.options) other.push(p); else return { ok: false, err: `"${p.slice(0, 40)}" is not a standard option. Choose from: ${sc.options.map(o => '"' + o.en + '"').join(', ')}; if none fits, write "Other: ..." (up to 40 characters)${sc.detail ? '; add details as "Detail: ..."' : ''}` };
    }
    if (sc.type === 'enum' && codes.length + other.length > 1) return { ok: false, err: 'Pick only one for this item' };
    if (!codes.length && !other.length) return { ok: false, err: 'No value' };
    const text = [...codes.map(c => OPT[key].find(o => o.code === c).en), ...other.map(x => 'Other: ' + x)].join(', ') + (detail ? ` (${detail})` : '');
    return { ok: true, v: { codes, other, detail }, value: text };
  }
  if (sc.type === 'number') {
    const t = String(s).replace(/,(?=\d{3})/g, '');
    const m = t.match(/^(?:about|approx\.?|around|~)?\s*(\d+(?:\.\d+)?)\s*(k)?\s*([^\d\s].*)?$/i);
    if (!m) return { ok: false, err: `Write a number${sc.unit ? ' (unit ' + sc.unit + ')' : ''}, for example "300"; explanations go into why` };
    const n = Number(m[1]) * (/k/i.test(m[2] || '') ? 1000 : 1);
    const u = String(m[3] || '').trim().toLowerCase();
    const unit = u ? (Object.entries(UNIT).find(([, a]) => a.includes(u))?.[0] === sc.unit ? (['sets', 'set', 'units', 'unit'].includes(u) ? u.replace(/^(set|unit)$/, '$1s') : sc.unit) : null) : sc.unit;
    if (u && !unit) return { ok: false, err: `The unit must be ${sc.unit} (or sets / units); put "${u.slice(0, 12)}" into why` };
    return { ok: true, v: { n, unit }, value: `${n.toLocaleString('en-US')} ${unit}` };
  }
  if (sc.type === 'dims') {
    // L x W x H / height 200 / 20-25 cm (range) / 5 m; mm, cm and m are all accepted and stored in mm
    const t = String(s).toLowerCase();
    const k = /mm/.test(t) ? 1 : /cm/.test(t) ? 10 : /(\d)\s*m(?![a-z])/.test(t) ? 1000 : 1;
    if (t.replace(/[\d.\s×x*hwlmcø~–—≤<=-]|height|width|length|depth|thick(?:ness)?|diameter|dia|max|under|below|up to|at most|tall|high|long|wide/g, '').length > 4) return { ok: false, err: 'Write it as "L × W × H mm", "height 200 mm" or "height 200-250 mm"; explanations go into why' };
    const mm = (n) => +(Number(n) * k).toFixed(1);
    const only = /diameter|ø|dia/.test(t) ? 'd' : /thick/.test(t) ? 't' : /length|long/.test(t) ? 'l' : /width|wide/.test(t) ? 'w' : 'h';
    const le = /≤|<=|max|under|below|up to|at most/.test(t) ? '≤ ' : '';   // round three: "thickness under 12 mm" was stored as "height 12 mm"
    const rg = t.match(/(\d+(?:\.\d+)?)\s*(?:~|to|–|—|-)\s*(\d+(?:\.\d+)?)/);
    const NAME = { h: 'Height', l: 'Length', w: 'Width', d: 'Diameter', t: 'Thickness' };
    if (rg && !/[×x*]/.test(t)) return { ok: true, v: { [only]: mm(rg[1]), [only + '_max']: mm(rg[2]) }, value: `${NAME[only]} ${mm(rg[1])}–${mm(rg[2])} mm` };
    const nums = (t.match(/\d+(?:\.\d+)?/g) || []).slice(0, 3).map(mm);
    if (!nums.length) return { ok: false, err: 'Write it as "L × W × H mm" or "height 200 mm"; explanations go into why' };
    const v = nums.length === 1 ? { [only]: nums[0], ...(le ? { max: true } : {}) } : nums.length === 2 ? { l: nums[0], h: nums[1] } : { l: nums[0], w: nums[1], h: nums[2] };
    const value = nums.length === 1 ? `${NAME[only]} ${le}${nums[0].toLocaleString('en-US')} mm` : `${nums.join(' × ')} mm`;
    return { ok: true, v, value };
  }
  if (sc.type === 'date') {
    if (/^(asap|as soon as possible|the sooner the better)$/i.test(String(s).trim())) return { ok: true, v: { asap: true }, value: 'ASAP' };
    const m = String(s).match(/(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (!m) return { ok: false, err: 'Write a date as YYYY-MM-DD, for example 2026-12-20; notes like "ASAP" go into why' };
    const d = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return { ok: true, v: { date: d }, value: d };
  }
  if (sc.type === 'ref') {
    const ids = String(s).match(/it_[a-z0-9]+/gi) || [];
    const hit = items.filter(i => ids.includes(i.id) || (i.name && String(s).includes(i.name)));
    if (!hit.length) return { ok: false, err: 'Point to a material or draft (write its id, for example it_xxx)' };
    return { ok: true, v: { items: hit.map(i => i.id) }, value: 'As in ' + hit.map(i => `"${i.name}"`).join(', ') };
  }
  // Length limit: an English term of a few words (2026-12-02: "stainless insulated tumbler", 27 letters, was treated as too long)
  const max = Math.round((sc.max || 20) * 2.5);
  // A value is a word or phrase, not a sentence (2026-12-01: "it is usually a term, not a sentence")
  if (String(s).length > max || /[,;!?]|\.\s|\s{2,}/.test(String(s).replace(/(\d),(\d)/g, '$1$2') + ' ')) return { ok: false, err: `Write one word or phrase (up to ${max} characters, no commas or full stops), for example "character figure" or "Shenzhen warehouse"; explanations go into why` };
  return { ok: true, v: { text: String(s) }, value: String(s) };
}

// Sources are checked by the platform: the owner's words / tapped options, file text, what was seen in images, what the factory said. Anything not found does not count
export function verifyWhy(pj, why = {}) {
  const ownerText = squash(all(`SELECT text FROM chat WHERE project_id=? AND role='owner'`, pj.id).map(r => r.text).join('\n') + '\n' + (pj.answered || []).map(a => a.q + a.a).join('\n'));
  const partyText = squash(all(`SELECT m.text FROM msgs m JOIN threads t ON t.id=m.thread_id WHERE t.project_id=? AND m.sender='party'`, pj.id).map(r => r.text).join('\n'));
  const mem = squash(all(`SELECT value FROM memory WHERE user_id=?`, pj.user_id).map(r => r.value).join('\n'));
  const basis = (Array.isArray(why.basis) ? why.basis : []).slice(0, 6).map(b => {
    const q = String(b.quote || '').slice(0, 200), sq = squash(q);
    let ok = false, kind = b.from || 'rule';
    if (b.from === 'said') ok = sq.length >= 2 && ownerText.includes(sq);
    else if (b.from === 'memory') ok = sq.length >= 2 && mem.includes(sq);
    else if (b.from === 'party') ok = sq.length >= 2 && partyText.includes(sq);
    else if (b.from === 'file' || b.from === 'look') {
      const it = b.item ? one('SELECT kind, text, reading, author FROM items WHERE id=? AND project_id=?', b.item, pj.id) : null;
      if (it && sq.length >= 2) {
        const textual = ['doc', 'note', 'pdf'].includes(it.kind);
        const inText = squash((it.text || '') + (it.kind === 'pdf' ? String(it.reading || '').split('Text layer (excerpt): ')[1] || '' : textual ? it.reading || '' : '')).includes(sq);
        const inLook = squash(it.reading || '').includes(sq);
        if (inText) { ok = true; kind = 'file'; } else if (inLook) { ok = true; kind = 'look'; }
      }
    }
    return { from: kind, quote: q, item: b.item || '', ok, text: String(b.text || '').slice(0, 160) };
  });
  return {
    basis, logic: String(why.logic || '').slice(0, 300), assume: (why.assume || []).slice(0, 4).map(x => String(x).slice(0, 120)),
    alt: (why.alt || []).slice(0, 4).map(x => String(x).slice(0, 80)), confidence: ['high', 'mid', 'low'].includes(why.confidence) ? why.confidence : 'mid',
    said: basis.some(b => b.ok && ['said', 'memory'].includes(b.from)), text: basis.some(b => b.ok && b.from === 'file'), look: basis.some(b => b.ok && b.from === 'look'), party: basis.some(b => b.ok && b.from === 'party'),
  };
}

// Item names in English
export const LABEL_I18N = { en: { hs_code: 'HS code (customs)', barcode: 'Barcode (GTIN)', sizes: 'Sizes & quantity split', size_chart: 'Size chart & grading', trims: 'Trims (zips / tags / care labels)', safety: 'Child safety & chemicals (CPSIA / REACH)', function: 'Functions & performance', pcba: 'Circuit & components (PCBA / BOM)', firmware: 'Firmware / app', enclosure: 'Housing & structure', performance: 'Performance', power: 'Power, voltage & plug', reliability: 'Reliability tests (drop / temperature / life)', dev_stages: 'Development stages (prototype / EVT / DVT / PVT) & NRE', box_type: 'Box type', finish: 'Finish', grade: 'Material grade', tests: 'Tests', board: 'Wood / board grade / hardware', fire: 'Fire & formaldehyde (TB117 / CARB)', loading: 'Pack drop test & container load', formula: 'Formula / full ingredients (INCI)', claims: 'Claims', primary_pack: 'Primary packaging (bottle / pump / tube)', registration: 'Registration (CPNP / MoCRA / AICIS…)', stability: 'Stability / challenge / efficacy tests', purpose: 'Purpose & channel', market: 'Markets', product: 'Product', style: 'Design reference', size: 'Size', material: 'Material', color: 'Colour', logo: 'Logo / branding', packaging: 'Retail packaging', carton: 'Carton & marks', labels: 'Labels / barcode', certs: 'Certifications', ip: 'IP / licence', samples: 'Samples', qc: 'Quality check', quantity: 'Quantity', target_price: 'Target price / budget', payment: 'Payment', tooling: 'Tooling', deadline: 'Needed by', sample_by: 'Sample needed by', timeline: 'Timeline', ship_to: 'Deliver to', incoterm: 'Incoterm', shipping: 'Shipping', supplier_req: 'Supplier requirements', known_supplier: 'Named supplier', defects: 'Defects', ownership: 'NDA & ownership', decider: 'Decision maker', shape: 'Shape reference', craft: 'Process', chem: 'Chemical tests', tolerance: 'Tolerance', fabric: 'Fabric', eyes: 'Eyes', filling: 'Filling', capacity: 'Capacity', inner: 'Inner material', print: 'Print', battery: 'Battery', dims: 'Dimensions', kd: 'KD / assembled', mold: 'Mould', drawing: 'Drawings' }, };

// What is left before sign-off, by name (12-03 beta: "1 item not ticked ()" had empty brackets: it listed only brief items, not purchase items or suggestions)
export function briefLeft(pj, st = briefState(pj)) {
  const F = pj.fields || {}, L = pj.lines || [];
  return [
    ...st.todo.map(k => ({ kind: 'field', key: k, name: F[k]?.label || k })),
    ...st.lines_todo.map(id => ({ kind: 'line', key: id, name: L.find(l => l.id === id)?.title || id })),
    ...st.proposals.filter(k => !st.todo.includes(k)).map(k => ({ kind: 'proposal', key: k, name: F[k]?.label || k })),
  ];
}
export const leftText = (left, n = 5) => left.slice(0, n).map(x => x.kind === 'line' ? `purchase item "${x.name}"` : x.kind === 'proposal' ? `${x.name} (suggestion pending)` : x.name).join(', ') + (left.length > n ? '…' : '');

// Brief status: every item, sub-item and purchase item needs the owner's tick; sign-off only when all are ticked; anything changed after sign-off needs confirming again
const ok_ = (f) => f.state === 'na' || !!(f.confirmed || f.locked);
const sig = (f) => [f.value, f.state, ...(f.details || []).map(d => d.label + d.value)].join('|');
export function briefState(pj) {
  const fs = Object.values(pj.fields || {}).filter(f => !f.private || true);
  const todo = fs.filter(f => !ok_(f) || (f.details || []).some(d => !d.confirmed)).map(f => f.key);
  const proposals = fs.filter(f => f.proposal).map(f => f.key);
  const lines = (pj.lines || []).filter(l => l.status !== 'confirmed').map(l => l.id);
  const hashes = Object.fromEntries(fs.map(f => [f.key, crypto.createHash('sha1').update(sig(f)).digest('hex').slice(0, 10)]));
  const lh = crypto.createHash('sha1').update((pj.lines || []).map(l => `${l.title}|${l.qty}|${l.unit}|${l.kind}|${l.status}`).join(';')).digest('hex').slice(0, 10);
  const so = pj.signoff;
  const changed = so ? [...Object.keys(hashes).filter(k => so.fields?.[k] !== hashes[k]), ...Object.keys(so.fields || {}).filter(k => !hashes[k]), ...(so.lines !== lh ? ['lines'] : [])] : [];
  const no_lines = pj.mode !== 'service' && !(pj.lines || []).length;   // 12-02 UI test: 45 items and 0 purchase items could be signed off; purchase items were only created after sign-off
  return { total: fs.length, confirmed: fs.length - todo.length, todo, proposals, lines_todo: lines, no_lines, can_signoff: fs.length > 0 && !no_lines && !todo.length && !proposals.length && !lines.length && (!so || changed.length > 0),
    signoff: so ? { v: so.v, at: so.at, stale: changed.length > 0, changed } : null, hashes, lh };
}

// Barcode check digit (GTIN: 12-digit UPC-A / 13-digit EAN-13, the last digit is the check digit)
export function gtinCheck(body) { const d = String(body).split('').reverse().map(Number); const sum = d.reduce((t, x, i) => t + x * (i % 2 === 0 ? 3 : 1), 0); return (10 - sum % 10) % 10; }
