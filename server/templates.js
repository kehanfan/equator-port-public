import { skillFields } from './skills/index.js';   // Items owned by category playbooks (which route, what the look follows, which sounds to record...)
// Category templates for filling in the brief: which items each category needs, default suggestions, what must be settled before each step, certifications by market, and what a factory's order follow-up will always ask.
// The model uses them as the basis for filling in the brief; the server uses them to work out which step is possible now. Prices and durations are rough orders of magnitude, not quotes.

// Ten groups (the brief is grouped by these)
export const GROUPS = [
  { id: 'use', name: 'Use and destination' },
  { id: 'item', name: 'The product' },
  { id: 'pack', name: 'Packaging and labels' },
  { id: 'comply', name: 'Compliance' },
  { id: 'quality', name: 'Quality and testing' },
  { id: 'qty', name: 'Quantity and money' },
  { id: 'time', name: 'Timing' },
  { id: 'deliver', name: 'Delivery' },
  { id: 'who', name: 'Who makes it' },
  { id: 'terms', name: 'Terms and decisions' },
];

// Items shared by every category (key -> display name, group, platform-only items are never shown to factories)
export const COMMON = {
  purpose: { label: 'Purpose & channel', group: 'use' },
  market: { label: 'Markets', group: 'use' },
  product: { label: 'Product', group: 'item' },
  style: { label: 'Style / design', group: 'item' },
  size: { label: 'Size', group: 'item' },
  material: { label: 'Material', group: 'item' },
  color: { label: 'Color', group: 'item' },
  logo: { label: 'Logo / branding', group: 'item' },
  packaging: { label: 'Retail packaging', group: 'pack' },
  carton: { label: 'Carton & marks', group: 'pack' },
  labels: { label: 'Labels / barcode', group: 'pack' },
  certs: { label: 'Certifications & testing', group: 'comply' },
  ip: { label: 'IP / license', group: 'comply' },
  samples: { label: 'Samples', group: 'quality' },
  qc: { label: 'Inspection standard', group: 'quality' },
  quantity: { label: 'Quantity', group: 'qty' },
  target_price: { label: 'Target price / budget', group: 'qty', private: true },
  payment: { label: 'Payment terms', group: 'qty' },
  tooling: { label: 'Tooling / one-time costs', group: 'qty' },
  deadline: { label: 'Bulk needed by / launch date', group: 'time' },
  sample_by: { label: 'Samples needed by', group: 'time' },
  timeline: { label: 'Timeline', group: 'time' },
  ship_to: { label: 'Deliver to', group: 'deliver' },
  incoterm: { label: 'Incoterm', group: 'deliver' },
  shipping: { label: 'Shipping method', group: 'deliver' },
  hs_code: { label: 'HS code (customs)', group: 'deliver' },
  barcode: { label: 'Barcode number (GTIN)', group: 'pack' },
  supplier_req: { label: 'What kind of factory', group: 'who' },
  known_supplier: { label: 'Named factory / person', group: 'who' },
  defects: { label: 'What happens to defects', group: 'terms' },
  ownership: { label: 'Confidentiality, design and tooling ownership', group: 'terms' },
  decider: { label: 'Who decides', group: 'terms', private: true },
};

// Category templates
export const TEMPLATES = {
  vacuum_flask: {
    name: 'Drinkware / vacuum flasks', tier: 'medium', port: 'vacuum_flask',
    match: /insulated|vacuum|flask|tumbler|bottle|mug|cup|thermos/i,
    extra: { capacity: { label: 'Capacity', group: 'item' }, inner: { label: 'Inner material', group: 'item' }, print: { label: 'Print method and position', group: 'item' } },
    defaults: { inner: 'Stainless 304', print: 'One-color screen print or laser engraving, front of the body', packaging: 'Single white box', samples: '1 pre-production sample with logo', qc: 'Third-party inspection before shipment, AQL 2.5 / 4.0', defects: 'Replace defective units or refund pro rata per the inspection result' },
    required: {
      estimate: ['product', 'quantity', 'capacity'],
      rfq: ['product', 'quantity', 'capacity', 'market', 'deadline', 'logo', 'packaging', 'ship_to'],
      order: ['samples', 'qc', 'payment', 'incoterm', 'certs'],
    },
    market_certs: { US: 'Food contact (FDA), California Prop 65', EU: 'Food contact (LFGB / EU 1935/2004)', UK: 'Food contact (UK food contact rules)', EAEU: 'EAC certification (Eurasian Economic Union)' },
    lines: ['Cups. In why: the main factory supplies labor and materials: body, lid, logo, printed box and carton all from one supplier'],
    services: ['sample', 'lab', 'inspection', 'freight'],
    preask: ['How big is the logo, where does it go, how many colors?', 'How many per carton, and what goes on the carton marks?', 'Do you need a barcode?', 'Which test report do you need?', 'What are the lid and seal made of?'],
    estimate: 'Private-label flasks, 1,000-10,000 pcs, about USD 2.5-6 each; samples often free with freight paid by the buyer; lead time 25-45 days (indicative)',
  },
  plush_toy: {
    name: 'Plush toys', tier: 'light', port: 'plush_toy',
    match: /plush|stuffed|soft toy|cuddly|pillow|cushion|mascot/i,
    extra: { fabric: { label: 'Fabric', group: 'item' }, eyes: { label: 'Eyes', group: 'item' }, filling: { label: 'Filling', group: 'item' } },
    defaults: { fabric: 'Short plush', eyes: 'Embroidered (no plastic eyes for children)', filling: 'PP fiber', packaging: 'Single clear bag + header card', samples: '1-2 rounds, including revisions', qc: 'Third-party inspection before shipment', defects: 'Replace defective units or refund pro rata per the inspection result' },
    required: {
      estimate: ['product', 'quantity', 'size'],
      rfq: ['product', 'style', 'size', 'quantity', 'market', 'deadline', 'packaging', 'ip'],
      sample: ['style', 'size', 'color'],
      order: ['samples', 'qc', 'certs', 'payment', 'ship_to'],
    },
    market_certs: { US: 'ASTM F963, CPSIA (with CPC), tracking label; some states require a stuffing law label', EU: 'EN71-1/2/3, CE, REACH', UK: 'EN71, UKCA', EAEU: 'EAC (toy safety)' },
    lines: ['Plush figure. In why: the main factory supplies labor and materials: fabric, filling, embroidery, hang tags and care labels, single packaging all from one supplier'],
    services: ['design', 'sample', 'lab', 'inspection', 'fulfil'],
    preask: ['Do you have front, side and back views?', 'How big?', 'Is the character yours, and is there a license?', 'How should it be packed?', 'What age is it for?'],
    estimate: 'Custom plush, 300-3,000 pcs, 20-30 cm, about USD 3-12 each; sampling about USD 50-150 per design, 10-20 days; bulk 25-45 days (indicative)',
  },
  apparel: {
    name: 'Apparel and merch', tier: 'light', port: 'apparel',
    match: /apparel|clothing|merch|t-?shirt|tee|hoodie|sweatshirt|cap|hat|sock|tote|bag/i,
    extra: { sizes: { label: 'Sizes and quantity split', group: 'item' }, fabric: { label: 'Fabric and weight', group: 'item' }, print: { label: 'Print / embroidery', group: 'item' } },
    defaults: { fabric: '100% cotton, about 180-220 g/m²', print: 'Screen print or DTG', packaging: 'Single OPP bag', samples: '1 physical sample', qc: 'Third-party inspection before shipment', defects: 'Replace defective units or refund pro rata per the inspection result' },
    required: {
      estimate: ['product', 'quantity', 'print'],
      rfq: ['product', 'quantity', 'sizes', 'fabric', 'print', 'color', 'market', 'deadline'],
      order: ['samples', 'qc', 'labels', 'payment', 'ship_to'],
    },
    market_certs: { US: 'Fiber content, country of origin, care label (FTC); California Prop 65', EU: 'Textile fiber content label, REACH', UK: 'Fiber content label', EAEU: 'EAC (light industry products)' },
    lines: ['Garments / merch. In why: the main factory supplies labor and materials: fabric, print and embroidery, trims, hang tags and care labels, packaging all from one supplier; a named fabric or color card is a specified part'],
    services: ['design', 'sample', 'inspection', 'fulfil'],
    preask: ['How is the size split?', 'How big is the print, where, how many colors?', 'Do you need neck labels and care labels?', 'What fabric weight?'],
    estimate: 'T-shirts, 100-2,000 pcs, about USD 3-8 each; sampling about USD 20-60; bulk 20-35 days (indicative)',
  },
  electronics: {
    name: 'Electronics and small appliances', tier: 'heavy', port: 'electronics',
    match: /electronic|bluetooth|speaker|headphone|earbud|charger|battery|pcb|firmware|appliance|lamp|light|hardware|device|gadget/i,
    extra: { function: { label: 'Functions and performance', group: 'item' }, pcba: { label: 'Circuit and components (PCBA / BOM)', group: 'item' }, battery: { label: 'Battery', group: 'item' }, firmware: { label: 'Firmware / app', group: 'item' }, enclosure: { label: 'Housing and structure', group: 'item' } },
    defaults: { samples: 'Three rounds: EVT -> DVT -> PVT', qc: 'Third-party inspection before shipment + 100% function test', ownership: 'Tooling and design files belong to the buyer once paid' },
    required: {
      estimate: ['product', 'quantity', 'function'],
      rfq: ['product', 'function', 'pcba', 'enclosure', 'quantity', 'market', 'certs', 'deadline'],
      order: ['samples', 'qc', 'tooling', 'ownership', 'payment', 'incoterm'],
    },
    market_certs: { US: 'FCC, California Prop 65; UN38.3 if it has a battery', EU: 'CE (RED / EMC / LVD), RoHS, WEEE, REACH', UK: 'UKCA', EAEU: 'EAC' },
    lines: ['Finished product. In why: a design house delivers the finished product with a factory: PCBA, housing tooling, battery, assembly and testing, packaging and accessories all from one supplier; a named cell / chip model is a specified part bought by the main factory'],
    services: ['engineering', 'sample', 'lab', 'inspection', 'freight', 'expert'],
    preask: ['Do you have a BOM, schematic or structure drawing?', 'What battery spec?', 'Which certifications, and who submits for testing?', 'What annual volume?', 'Who owns the tooling?'],
    estimate: 'Hardware varies a lot: one-time costs (tooling, NRE, certification) are often USD 10,000-100,000, and EVT/DVT/PVT takes about 3-6 months; small accessories on an existing design are much faster (indicative)',
  },
  packaging: {
    name: 'Print and packaging', tier: 'light', port: 'packaging',
    match: /packag|box|carton|gift box|print|sticker|card|label|paper bag|shopping bag/i,
    extra: { box_type: { label: 'Box type', group: 'item' }, finish: { label: 'Paper and finish', group: 'item' } },
    defaults: { samples: '1 blank sample + 1 printed sample', qc: 'Spot check before shipment' },
    required: {
      estimate: ['product', 'quantity', 'size'],
      rfq: ['product', 'box_type', 'size', 'finish', 'quantity', 'deadline', 'ship_to'],
      order: ['samples', 'payment'],
    },
    market_certs: { US: 'Packaging in direct contact with food is separate; FSC optional', EU: 'FSC optional; food contact is separate', UK: 'FSC optional', EAEU: 'EAC for food contact' },
    lines: ['Boxes / printed matter'],
    services: ['design', 'sample'],
    preask: ['What are the inner dimensions?', 'Do you have a dieline?', 'How many print colors; hot foil or lamination?'],
    estimate: 'Printed boxes, 1,000-10,000 pcs, about USD 0.2-2 each; sampling about USD 30-100; 10-20 days (indicative)',
  },
  // Added after the 2026-12-01 simulation: a "complete set" for molded parts, furniture, crafts and cosmetics (they used to fall under "Other", where an order looked ready after only 3 items)
  hard_goods: {
    name: 'Structural parts / tooling', tier: 'medium', port: 'general',
    match: /kitchen|knife|cookware|pan|pot|bathroom|faucet|valve|hardware|eyewear|sunglass|frame|fitness|dumbbell|camping|tent|outdoor|plastic toy|building block|mold|mould|injection|die.?cast/i,
    extra: { drawing: { label: 'Drawings (2D dimensions and tolerances / 3D STEP)', group: 'item' }, grade: { label: 'Material grade (304 / PP / zinc alloy...)', group: 'item' }, finish: { label: 'Surface finish and color number', group: 'item' }, performance: { label: 'Performance (load / seal / life...)', group: 'quality' }, mold: { label: 'Tooling: existing or new, cavities, ownership', group: 'qty' }, tests: { label: 'Tests (drop / leak / salt spray...)', group: 'quality' } },
    defaults: { samples: 'Prototype -> first shot sample (T1) -> pre-production sample', qc: 'Third-party inspection before shipment, AQL 2.5 / 4.0', ownership: 'Tooling belongs to the buyer once paid; the factory may not use it for others' },
    required: {
      estimate: ['product', 'quantity', 'material'],
      rfq: ['product', 'drawing', 'grade', 'finish', 'quantity', 'market', 'certs', 'deadline'],
      sample: ['mold', 'performance'],
      order: ['tests', 'samples', 'qc', 'ownership', 'payment', 'incoterm'],
    },
    market_certs: { US: 'FDA for food contact; CPSIA / ASTM for children\'s products; Prop 65', EU: 'Food contact LFGB / EU 1935/2004; toys EN71; REACH', UK: 'UKCA; food contact per UK rules', EAEU: 'EAC' },
    lines: ['Product. In why: the main factory does tooling, production, accessories and packaging; the tooling cost is this supplier\'s one-time cost, not another supplier\'s'],
    services: ['engineering', 'sample', 'lab', 'inspection', 'freight'],
    preask: ['Do you have 2D / 3D drawings?', 'Which material grade?', 'Existing mold or new mold, and who owns it?', 'What surface finish and color number?', 'Which tests must it pass?'],
    estimate: 'Molded parts vary a lot: a logo change on an existing mold usually samples in 1-4 weeks; a new mold costs USD 2,000-20,000 and takes 4-8 weeks (indicative)',
  },
  furniture: {
    name: 'Furniture / large items', tier: 'heavy', port: 'general',
    match: /furniture|sofa|chair|table|cabinet|desk|bed|shelf|bookcase|wardrobe|stool|bench/i,
    extra: { dims: { label: 'Dimensions and structure drawing', group: 'item' }, kd: { label: 'Knock-down (KD) or assembled', group: 'item' }, board: { label: 'Wood species / board grade / hardware', group: 'item' }, finish: { label: 'Surface finish and color board', group: 'item' }, tests: { label: 'Load and durability tests (BIFMA / EN)', group: 'quality' }, fire: { label: 'Flame retardance and formaldehyde (TB117 / CARB)', group: 'comply' }, loading: { label: 'Pack drop test and container load', group: 'pack' } },
    defaults: { samples: 'White-wood sample -> finished sample -> pre-production sample', qc: 'Third-party inspection before shipment + loading supervision' },
    required: {
      estimate: ['product', 'quantity', 'dims'],
      rfq: ['product', 'dims', 'board', 'finish', 'quantity', 'market', 'deadline', 'ship_to'],
      sample: ['kd'],
      order: ['tests', 'fire', 'loading', 'samples', 'qc', 'payment', 'incoterm'],
    },
    market_certs: { US: 'CARB P2 / TSCA Title VI (formaldehyde), California TB117-2013 (upholstery flammability), Prop 65', EU: 'EN 12520 / EN 1335 etc., REACH, EUTR / EUDR (timber origin)', UK: 'UK furniture fire safety regulations (upholstery)', EAEU: 'EAC (furniture)' },
    lines: ['Furniture. In why: the main factory supplies labor and materials: the piece, hardware pack and packaging all from one supplier'],
    services: ['sample', 'inspection', 'freight', 'visit'],
    preask: ['Do you have a dimension drawing or 3D?', 'Knock-down or assembled?', 'Which wood species, and what board grade?', 'Which tests must it pass?', 'How many per container?'],
    estimate: 'Furniture varies a lot: samples USD 150-600 per piece, 2-4 weeks; bulk 35-60 days; freight priced per 40HQ (indicative)',
  },
  craft: {
    name: 'Ceramics, jewelry and crafts', tier: 'medium', port: 'general',
    match: /ceramic|porcelain|bowl|plate|vase|jewel|necklace|earring|ring|bracelet|pearl|christmas|festive|ornament|decor|figurine|craft/i,
    extra: { shape: { label: 'Form (artwork / physical reference)', group: 'item' }, craft: { label: 'Process (glaze / plating / hand painting)', group: 'item' }, chem: { label: 'Lead and cadmium leaching / nickel release', group: 'comply' }, tolerance: { label: 'Acceptable handmade variation', group: 'quality' } },
    defaults: { samples: 'First sample -> revised sample -> pre-production sample', qc: 'Third-party inspection before shipment' },
    required: {
      estimate: ['product', 'quantity', 'material'],
      rfq: ['product', 'shape', 'material', 'craft', 'size', 'quantity', 'market', 'deadline'],
      order: ['chem', 'tolerance', 'packaging', 'samples', 'qc', 'payment'],
    },
    market_certs: { US: 'Food-contact ceramics: FDA lead and cadmium; children\'s jewelry: CPSIA lead; Prop 65', EU: 'Ceramics 84/500/EEC; jewelry nickel release EN 1811, REACH', UK: 'Same as the EU', EAEU: 'EAC' },
    lines: ['Product. In why: the main factory supplies labor and materials, packaging included; premium custom boxes and special collector boxes usually come from a separate box maker'],
    services: ['sample', 'lab', 'inspection', 'consol'],
    preask: ['Do you have artwork or photos of a physical reference?', 'What material?', 'Glaze / plating color?', 'Where will it be sold (this sets the lead, cadmium and nickel rules)?'],
    estimate: 'Crafts vary a lot: samples USD 20-150, 1-3 weeks; bulk 25-45 days (indicative)',
  },
  cosmetics: {
    name: 'Cosmetics formulation', tier: 'heavy', port: 'general',
    match: /cosmetic|skincare|skin care|cream|serum|moistur|cleanser|lotion|lipstick|formula|makeup/i,
    extra: { formula: { label: 'Formula / full ingredients (INCI)', group: 'item' }, claims: { label: 'Claims', group: 'comply' }, primary_pack: { label: 'Primary packaging (bottle / pump / tube)', group: 'pack' }, registration: { label: 'Registration (CPNP / MoCRA / AICIS...)', group: 'comply' }, stability: { label: 'Stability / preservative challenge / efficacy tests', group: 'quality' } },
    defaults: { samples: '2-3 rounds of lab samples', qc: 'Retained sample + COA for every batch' },
    required: {
      estimate: ['product', 'quantity', 'formula'],
      rfq: ['product', 'formula', 'primary_pack', 'quantity', 'market', 'deadline'],
      sample: ['claims'],
      order: ['registration', 'stability', 'labels', 'samples', 'payment', 'incoterm'],
    },
    market_certs: { US: 'FDA MoCRA registration, product listing and labeling', EU: 'CPNP, PIF, EU responsible person', UK: 'SCPN, UK responsible person', EAEU: 'EAC (cosmetics)' },
    lines: ['Product. In why: the OEM factory does formulation, filling, primary and outer packaging; a named bottle or packaging model is a specified part bought by the main factory'],
    services: ['lab', 'expert', 'sample', 'freight'],
    preask: ['Do you have a reference product or a full ingredient list?', 'Which claims do you want to make?', 'Will you supply the primary packaging or should the factory source it?', 'Where will it be sold (this sets the registration)?'],
    estimate: 'Cosmetics OEM: lab samples 2-4 weeks; packaging MOQs are often higher than the formula\'s; bulk 30-45 days (indicative)',
  },
  general: {
    name: 'Other', tier: 'medium', port: 'general', match: /.*/,
    extra: {},
    defaults: { qc: 'Third-party inspection before shipment' },
    required: { estimate: ['product', 'quantity'], rfq: ['product', 'quantity', 'market', 'deadline', 'ship_to'], order: ['samples', 'qc', 'payment'] },
    market_certs: {},
    lines: [], services: ['sample', 'inspection', 'expert'],
    preask: ['Are the specs complete?', 'Quantity and lead time?'],
    estimate: 'No template fits this category: a rough estimate needs a factory quote or a person to look at it (indicative)',
  },
};

export const ACTIONS = [
  { id: 'estimate', name: 'See the estimate', portal: false },
  { id: 'rfq', name: 'Send to factories for a quote', portal: true },
  { id: 'sample', name: 'Sampling', portal: true },
  { id: 'order', name: 'Order', portal: true },
];

// The "complete set" for hardware: performance, power, reliability and development stages added to the electronics template, so quotes and orders need more items (an order used to count as ready after 14 items)
Object.assign(TEMPLATES.electronics.extra, {
  performance: { label: 'Performance specs (power / frequency response / battery life...)', group: 'item' },
  power: { label: 'Power, target-market voltage and plug', group: 'item' },
  reliability: { label: 'Reliability tests (drop / high-low temperature / life)', group: 'quality' },
  dev_stages: { label: 'Development stages (prototype / EVT / DVT / PVT) and NRE', group: 'time' },
});
TEMPLATES.electronics.required = {
  estimate: ['product', 'quantity', 'function'],
  rfq: ['product', 'function', 'performance', 'pcba', 'battery', 'enclosure', 'quantity', 'market', 'certs', 'deadline'],
  sample: ['dev_stages', 'firmware', 'power'],
  order: ['samples', 'reliability', 'qc', 'tooling', 'ownership', 'payment', 'incoterm'],
};
TEMPLATES.apparel.extra = { ...TEMPLATES.apparel.extra, size_chart: { label: 'Size chart and grading', group: 'item' }, trims: { label: 'Trims (zips / hang tags / care labels)', group: 'item' }, safety: { label: 'Child safety and chemicals (CPSIA / REACH)', group: 'comply' } };
TEMPLATES.apparel.match = /apparel|clothing|merch|t-?shirt|tee|hoodie|sweatshirt|cap|hat|sock|tote|bag|shoe|sneaker|boot|kids|pet bed/i;

// Product template -> fine categories of merchants in the network (search accepts both)
export const CAT_FAMILY = {
  electronics: ['audio', '3c_accessory', 'small_appliance', 'lighting', 'power_tools'],
  apparel: ['apparel', 'kidswear', 'socks', 'bags', 'shoes', 'pet'],
  hard_goods: ['plastic_toy', 'kitchenware', 'sanitary_hardware', 'eyewear', 'fitness', 'outdoor'],
  furniture: ['furniture'], craft: ['ceramics', 'jewelry', 'festive_gifts'], cosmetics: ['cosmetics_oem'],
  vacuum_flask: ['vacuum_flask'], plush_toy: ['plush_toy'], packaging: ['packaging'],
  components: ['components'],   // Electronic components (HQChip brand directory, simulated): used only when looking for parts
};

export function guessCategory(text) {
  for (const [k, t] of Object.entries(TEMPLATES)) if (k !== 'general' && t.match.test(text || '')) return k;
  return 'general';
}

export function fieldDefs(category) {
  const t = TEMPLATES[category] || TEMPLATES.general;
  return { ...COMMON, ...(t.extra || {}), ...skillFields(category) };
}

// Template summary for the model (only the current category, plus the category list)
export function templateBrief(category) {
  const t = TEMPLATES[category] || TEMPLATES.general;
  const defs = fieldDefs(category);
  return {
    category, name: t.name, tier: t.tier,
    fields: Object.entries(defs).map(([k, d]) => `${k}=${d.label}(${d.group}${d.private ? ',platform only' : ''})`).join('; '),
    defaults: t.defaults, required: t.required, market_certs: t.market_certs, lines: t.lines,
    services: t.services, factory_will_ask: t.preask, rough: t.estimate,
    all_categories: Object.entries(TEMPLATES).map(([k, x]) => `${k}=${x.name}`).join('; '),
  };
}

// Which step is possible now: enough when every item that step needs is settled (known / inferred / handed off / not applicable)
export function readiness(category, fields, items = []) {
  const t = TEMPLATES[category] || TEMPLATES.general;
  const landed = (k) => { const f = fields[k]; return f && f.state !== 'open' && (f.state === 'na' || String(f.value || '').trim()); };
  const out = {};
  for (const a of ACTIONS) {
    let need = [...(t.required[a.id] || [])];
    if (a.id === 'sample') need = [...(t.required.rfq || []), ...(t.required.sample || [])];
    if (a.id === 'order') need = [...(t.required.rfq || []), ...(t.required.order || [])];
    need = [...new Set(need)];
    if (a.id === 'sample' && !need.includes('style')) need.push('style');
    const hasDesign = items.some(i => ['image', 'generated', 'pdf', 'cad'].includes(i.kind));
    const missing = need.filter(k => !landed(k) && !(k === 'style' && hasDesign));
    out[a.id] = { total: need.length, done: need.length - missing.length, missing };
  }
  return out;
}

// Target market -> standard region code
export function marketCodes(text) {
  const s = String(text || '');
  const out = new Set();
  if (/US\b|USA|America|North America|United States/i.test(s)) out.add('US');
  if (/EU\b|Europe|European|Germany|France|Italy|Spain|Netherlands/i.test(s)) out.add('EU');
  if (/UK\b|Britain|United Kingdom|England/i.test(s)) out.add('UK');
  if (/Kazakh|Russia|Belarus|Kyrgyz|Armenia|Eurasia|EAEU/i.test(s)) out.add('EAEU');
  return [...out];
}
