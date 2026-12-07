// RFQ readiness (2026-12-01: "there should be a scoring system: how complete the information is, so the user can take it to factories for a quote... save the factory tokens and back-and-forth,
// and remind the user along the way why this matters").
//   Score 0-100: scored against this category's checklist; each item has a weight (items required for a quote weigh most);
//     said by you / read from your files / a draft you approved = full marks, inferred by the model = half, items factories usually supply (lead time, tooling cost, packaging plan) handed to the factory = no deduction, missing = 0.
//   Four gates: estimate / quote / sample / order. Passing needs both "score high enough" and "every required item for this gate is settled".
//   Each missing item says who fills it: ai (the agent drafts it) · owner (only you can decide) · factory (given when the factory quotes) · service (needs a person or service provider) · source (has to be found).
//   The "who fills it" table comes from sim/fillmap (200 simulated buyers, over 6,000 missing items judged one by one).
import { TEMPLATES, fieldDefs } from './templates.js';
import { skillFields } from './skills/index.js';

export const GATES = [
  { id: 'estimate', name: 'Estimate', min: 30 },
  { id: 'rfq', name: 'Quote', min: 70 },
  { id: 'sample', name: 'Sample', min: 85 },
  { id: 'order', name: 'Order', min: 95 },
];

// Who fills each item when it is missing, and how (general items; category items are inferred by group)
const WHO = {
  product: ['owner', 'Say in one line what you want to make or buy'], purpose: ['owner', 'Who you sell to and where'], market: ['owner', 'Which countries you sell in'],
  style: ['ai', 'The agent drafts a rendering; you approve'], size: ['ai', 'The agent drafts sizes from the category and the rendering; you approve'], material: ['ai', 'The agent suggests materials for the use; you approve'],
  color: ['ai', 'The agent drafts colorways; you pick'], logo: ['owner', 'Send the logo file and say where it goes'], packaging: ['ai', 'The agent drafts the packaging and requirements; the factory refines them when quoting'],
  carton: ['factory', 'The factory gives the carton plan from the product size'], labels: ['ai', 'The agent lists label and barcode requirements for where it is sold'], certs: ['ai', 'The agent lists the certifications needed; testing itself is done by a lab'],
  ip: ['owner', 'Say whether the design is yours and whether it is licensed'], samples: ['owner', 'How many samples, how many rounds'], qc: ['ai', 'The agent drafts acceptance standards (AQL etc.); you approve'],
  quantity: ['owner', 'How many for the first order'], target_price: ['owner', 'Your target price (kept on the platform, never sent to factories)'], payment: ['owner', 'Payment terms (platform escrow, released at milestones)'],
  tooling: ['factory', 'The factory gives tooling / one-time costs when quoting'], deadline: ['owner', 'When bulk goods must arrive'], sample_by: ['owner', 'When samples must arrive'], timeline: ['ai', 'The agent plans the timeline back from the deadline'],
  ship_to: ['owner', 'Which city / warehouse to deliver to'], incoterm: ['ai', 'The agent suggests the Incoterm; you approve'], shipping: ['ai', 'The agent suggests sea or air from timing and volume'],
  supplier_req: ['ai', 'The agent writes what kind of factory to look for'], hs_code: ['ai', 'The agent suggests the HS code from the product and material; the customs broker confirms'], barcode: ['source', 'Register a number range with GS1 (your own numbers; they cannot be made up)'], known_supplier: ['owner', 'Any factory you want to use'], defects: ['ai', 'The agent drafts the defects clause'],
  ownership: ['ai', 'The agent drafts the confidentiality and tooling ownership clauses'], decider: ['owner', 'Who makes the final call'],
  // Category-specific items
  capacity: ['owner', 'What capacity'], inner: ['ai', 'The agent suggests the material'], print: ['ai', 'The agent renders where the print goes'], fabric: ['ai', 'The agent suggests a fabric; you confirm by touching the sample'], eyes: ['ai', 'The agent suggests what the safety rules require'], filling: ['ai', 'The agent suggests the filling'],
  sizes: ['owner', 'How many of each size'], size_chart: ['ai', 'The agent drafts the size chart; the factory grades it'], trims: ['ai', 'The agent lists the trims'], safety: ['ai', 'The agent lists chemical and safety requirements; testing is done by a lab'],
  function: ['ai', 'The agent drafts a feature list from your idea; you approve'], pcba: ['factory', 'A design house / factory proposes a solution and BOM for the features'], battery: ['factory', 'The factory picks the cell from the features and battery life'], firmware: ['factory', 'The design house\'s stock firmware; custom work needs a developer'],
  enclosure: ['ai', 'The agent makes renderings and a 3D look; final structure needs a mechanical engineer'], performance: ['ai', 'The agent drafts the specs; an engineer / the factory checks them'], power: ['ai', 'The agent sets voltage and plug from where it is sold'], reliability: ['ai', 'The agent lists the tests; testing is done by a lab'],
  dev_stages: ['ai', 'The agent plans the development stages and NRE milestones'], box_type: ['ai', 'The agent renders the packaging and suggests a box type'], finish: ['ai', 'The agent drafts colors / finishes; you pick'], drawing: ['ai', 'The agent makes three-view drawings and a 3D look; the STEP files for tooling need a mechanical engineer'],
  grade: ['ai', 'The agent suggests material grades'], mold: ['factory', 'The factory quotes the tooling plan (existing / new mold, cavities, ownership)'], tests: ['ai', 'The agent lists the tests; testing is done by a lab'], dims: ['ai', 'The agent drafts the dimensions'], kd: ['owner', 'Flat-pack or assembled'],
  board: ['ai', 'The agent suggests the wood and hardware'], fire: ['ai', 'The agent lists requirements for where it is sold'], loading: ['factory', 'The factory gives container loading from the packaging'], shape: ['ai', 'The agent drafts the form; you approve'], craft: ['ai', 'The agent suggests the process'],
  chem: ['ai', 'The agent lists the requirements; testing is done by a lab'], tolerance: ['owner', 'How much handmade variation is acceptable'], formula: ['factory', 'The OEM factory\'s R&D develops the formula from the claims'], claims: ['owner', 'Which claims you want to make'],
  primary_pack: ['ai', 'The agent renders the packaging and makes suggestions'], registration: ['service', 'Find a registration agent for where it is sold'], stability: ['service', 'A lab runs stability and preservative tests'],
};
const WHO_BY_GROUP = { item: 'ai', pack: 'ai', comply: 'ai', quality: 'ai', qty: 'owner', time: 'owner', deliver: 'owner', use: 'owner', who: 'ai', terms: 'ai' };
// What factories naturally give when quoting is handed to the factory with no deduction
const FACTORY_OK = new Set(['carton', 'tooling', 'packaging', 'payment', 'incoterm', 'shipping', 'timeline', 'defects', 'labels', 'qc', 'material', 'color', 'size', 'pcba', 'battery', 'firmware', 'mold', 'loading', 'formula', 'grade', 'board', 'inner', 'filling', 'trims', 'craft']);

// Approved by them = full marks; sourced (said by them / file text) but not yet approved = 0.8; AI inference not yet approved = 0.5; handed to the factory (what factories usually give) = no deduction
const credit = (f, key) => {
  if (!f) return 0;
  if (f.state === 'na') return null;                               // Not applicable: not counted
  if (!String(f.value || '').trim() && f.state !== 'handoff') return 0;
  const sure = !!(f.confirmed || f.locked);
  if (f.state === 'handoff') return f.to === 'factory' && FACTORY_OK.has(key) ? 1 : sure ? 0.6 : 0.4;
  if (sure) return 1;
  if (f.state === 'known') return 0.8;
  if (f.state === 'infer') return 0.5;
  return 0;
};

// Service-only orders (factory visit, inspection, testing, freight...) are not scored on the product checklist
const SERVICE = { required: { estimate: ['product'], rfq: ['product', 'deadline', 'supplier_req'], sample: [], order: ['payment'] }, keys: ['product', 'purpose', 'deadline', 'timeline', 'supplier_req', 'known_supplier', 'qc', 'ship_to', 'payment'] };

// items: materials that count toward the brief (undecided drafts do not); mode = 'service' scores as a service
export function score(category, fields = {}, items = [], mode = '') {
  const t = mode === 'service' ? SERVICE : (TEMPLATES[category] || TEMPLATES.general);
  const all = fieldDefs(category);
  const defs = mode === 'service' ? Object.fromEntries(SERVICE.keys.map(k => [k, all[k]]).filter(([, d]) => d)) : all;
  const R = t.required || {};
  const need = { estimate: new Set(R.estimate || []), rfq: new Set([...(R.rfq || [])]), sample: new Set([...(R.rfq || []), ...(R.sample || []), ...(mode === 'service' ? [] : ['style'])]), order: new Set([...(R.rfq || []), ...(R.order || [])]) };
  const design = items.some(i => ['image', 'generated', 'pdf', 'cad'].includes(i.kind) && i.author !== 'party');
  const spec = items.some(i => i.kind === 'pdf' && i.author === 'agent');
  const model3d = items.some(i => i.kind === 'cad');
  // Weight per item: 3 if required for a quote, 2 if required for samples / order, else 1; budget and who decides are kept on the platform and also count (you decide them yourself)
  const weight = (k) => need.rfq.has(k) ? 3 : (need.sample.has(k) || need.order.has(k)) ? 2 : 1;
  let got = 0, tot = 0;
  const SKF = new Set(Object.keys(skillFields(category)));
  const rows = [];
  for (const k of Object.keys(defs)) {
    if (['decider'].includes(k) || (k === 'known_supplier' && mode !== 'service')) continue;        // Not every order has these
    if (!fields[k] && SKF.has(k) && !need.rfq.has(k)) continue;   // Items added by the category playbook: not scored until asked (the playbook asks in order; only counted once asked)
    let c = credit(fields[k], k);
    if (k === 'style' && design) c = 1;                             // With images / drawings / an approved draft, the look is settled
    if (c === null) continue;
    const w = weight(k);
    tot += w; got += w * c;
    if (c < 1) rows.push({ key: k, label: fields[k]?.label || defs[k].label, credit: c, who: (WHO[k] || [WHO_BY_GROUP[defs[k].group] || 'owner'])[0], how: (WHO[k] || [, ''])[1], weight: w });
  }
  // Two bonuses: a spec sheet (the factory understands it from one file) and 3D (fewer sampling detours)
  const bonus = (spec ? 4 : 0) + (model3d ? 2 : 0);
  const pct = Math.min(100, Math.round((tot ? got / tot * 94 : 0) + bonus));
  const landed = (k) => (k === 'style' && design) || (credit(fields[k], k) ?? 1) >= 0.5 || (k === 'supplier_req' && (credit(fields.known_supplier, 'known_supplier') || 0) >= 0.5);
  const gates = Object.fromEntries(GATES.map(g => {
    const miss = [...need[g.id]].filter(k => defs[k] && !landed(k));
    // Required items need their tick (whatever the AI wrote or read still needs their approval)
    const unconf = [...need[g.id]].filter(k => defs[k] && landed(k) && fields[k] && fields[k].state !== 'na' && !(fields[k].confirmed || fields[k].locked) && !(fields[k].state === 'handoff' && FACTORY_OK.has(k)));
    return [g.id, { name: g.name, min: g.min, ok: pct >= g.min && !miss.length && !unconf.length, unconfirmed: unconf.map(k => ({ key: k, label: fields[k]?.label || defs[k].label })), missing: miss.map(k => ({ key: k, label: fields[k]?.label || defs[k].label, who: (WHO[k] || [WHO_BY_GROUP[defs[k].group] || 'owner'])[0], how: (WHO[k] || [, ''])[1] })) }];
  }));
  const next = GATES.find(g => !gates[g.id].ok)?.id || null;
  // Still missing for the next gate: required gaps first, then by weight
  const todo = next ? [...gates[next].missing, ...rows.filter(r => !gates[next].missing.some(m => m.key === r.key)).sort((a, b) => b.weight - a.weight || a.credit - b.credit)].slice(0, 8) : [];
  return { score: pct, gates, next, todo, spec, model3d, design };
}
