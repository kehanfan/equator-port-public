// Shared parts of the category playbooks.
// 2026-12-02: "the whole buyer agent needs a proper rewrite... look at how this flow collects requirements, it needs to be very specific.
//   Then pull in skills based on the category" "whether to make a rendering, you ask the user! what if they have their own images" "fill in what you can first, then ask".
//
// A playbook = how this kind of product is asked about in the industry, in what order, what the owner decides / what the agent infers from practice / what goes to the factory, when to ask whether to make which draft,
// which certifications each market needs, common pitfalls, and how the industry splits the work. The platform enforces the playbook (server/intake.js); the agent can only ask what it says.
//
// Question: Q(key, who, question, card options, why ask, { def, def_why, when, kind, opts_from })
//   key  - the brief item (written there once answered);
//   who  - owner: only they can answer (intent, trade-offs, money, time) / agent: you infer from practice (with reasoning, they tick it) / factory: given by the factory when quoting (handoff);
//   def  - what to write when they tap "You decide", def_why says why;
//   when - only ask in this case (c = { route, kind, f: item values, market: ['US'...], qty: number }).

export const Q = (key, who, q, opts, why, x = {}) => ({ key, who, q, opts, why, ...x });
export const F = (label, group, en, x = {}) => ({ label, group, en, ...x });
export const has = (c, k, re) => re.test(String(c.f[k] || ''));

// Which route: off-the-shelf with my brand / modified off-the-shelf / new design. This one question decides tooling, time, cost and whether drafts are needed
export const ROUTE_FIELD = F('Route', 'item', 'Route', { type: 'enum', options: [['stock', 'Off-the-shelf, my brand', 'Existing model, my brand'], ['modify', 'Modified off-the-shelf', 'Modify an existing model'], ['new', 'New design', 'New development']] });
export const LOOK_FIELD = F('What the look follows', 'item', 'Where the look comes from', { type: 'enum', options: [['own', 'I have images / designs', 'I have drawings'], ['link', 'Reference link or model', 'Reference link / model'], ['render', 'Make a rendering', 'Make a render for me'], ['stock', 'Factory stock design', "Factory's existing model"]] });
export const ANNUAL_FIELD = F('Yearly volume', 'qty', 'Yearly volume', { type: 'number', unit: 'pcs' });
export const AGE_FIELD = F('Age group', 'use', 'Age group', { type: 'enum', options: [['u3', 'Under 3', 'Under 3'], ['3_14', '3-14', '3–14'], ['14p', '14+ / adults', '14+ / adults'], ['collect', 'Adult collectible (not sold as a toy)', 'Adult collectible']] });

// Drafts: each one needs the owner's yes first (the want_<kind> question); needs = items settled before asking; after = drafts that must be settled first
//   kind: render / turnaround (three views) / views (multi-angle) / colorways / packaging / flat (flat sketch) / exploded / 3d (3D model) / spec (spec sheet)
export const D = (kind, needs, why, x = {}) => ({ kind, needs, why, ...x });
export const DRAFT_NAME = { render: 'rendering', turnaround: 'three-view drawing', views: 'multi-angle views', colorways: 'colorways', packaging: 'packaging rendering', flat: 'flat sketch', exploded: 'exploded view', '3d': '3D model', spec: 'spec sheet' };
export const DRAFT_Q = {
  render: 'Shall I make a rendering so you can see the look? (Not needed if you have images.)',
  turnaround: 'The rendering is settled. Shall I make a three-view drawing (front / side / back, with dimensions) for factory sampling?',
  views: 'Shall I make a few views from different angles to show the details?',
  colorways: 'Shall I make a few colorways to compare side by side?',
  packaging: 'Shall I make a packaging rendering (box type, what is printed, where the logo goes)?',
  flat: 'Shall I make a flat sketch (front and back laid flat, with dimensions and process positions)? Garment factories sample from it',
  exploded: 'Shall I make an exploded view (parts and how they fit)? Engineering and quoting use it',
  '3d': 'Shall I turn the settled image into a 3D model (about CNY 2.4, 6-9 minutes; you can rotate it, and it also gives an STL for 3D printing)?',
  spec: 'Shall I put all this into a spec sheet PDF for factories? One file is enough for them to quote and sample',
};

// Sections every category has (a playbook can change the wording, options and defaults)
export function useStage(sk) {
  const u = sk.use || {};
  return [
    Q('purpose', 'owner', u.purpose_q || 'Who is it for, and where will it be sold?', u.purpose_opts || ['E-commerce (Amazon / own store)', 'Physical stores', 'Corporate gifts / events', 'Own use / sample first'], 'The channel decides packaging, barcodes, certifications and price: Amazon needs barcodes and test reports, gifts need no retail packaging'),
    Q('market', 'owner', 'Which country or region will it be sold in?', u.market_opts || ['USA', 'EU', 'China', 'Several'], 'The market decides the certifications, the label language and the plug and voltage'),
    Q('quantity', 'owner', u.qty_q || 'How many for the first batch?', u.qty_opts || ['Under 300', '500–1000', '1000–5000', 'Over 5,000'], u.qty_why || 'Quantity decides off-the-shelf or new tooling, the price tier, and which factories will take it'),
    Q('target_price', 'owner', u.price_q || 'Roughly what target unit price (ex-factory) do you have in mind? Kept on the platform, never shown to factories', u.price_opts || ['See quotes first'], 'With a target price the agent negotiates with a floor in mind; it is optional, and the platform only uses it to judge whether quotes are high'),
    Q('deadline', 'owner', 'When must the bulk goods reach you (or go on sale) at the latest?', ['ASAP', 'Within two months', 'Within three months', 'No rush'], 'Sampling, production and shipping are planned back from this date; if it is too tight, only off-the-shelf works', { kind: 'date' }),
    Q('ship_to', 'owner', 'Where should the goods go? (City, or a warehouse name such as an Amazon FBA warehouse)', u.ship_opts || ['To me', 'Amazon FBA warehouse', 'Overseas warehouse', 'Pick up at the factory'], 'Decides the shipping method, Incoterm, freight and customs'),
  ];
}
export function makeStage(sk) {
  const m = sk.make || {};
  return [
    Q('packaging', 'owner', m.pack_q || 'What retail packaging do you want for each unit?', m.pack_opts || ['Clear bag', 'Printed box', 'Gift box', 'You decide'], m.pack_why || 'Packaging is a real part of the unit price, and decides whether a design draft and barcode are needed', { def: m.pack_def || 'Printed box', def_why: m.pack_def_why || 'The most common for retail and e-commerce' }),
    Q('labels', 'agent', 'Which labels?', null, 'Infer from the market and channel: barcode, country of origin, warning label, manual', { def: m.labels_def || 'Barcode (UPC/EAN), Country of origin' }),
    Q('certs', 'agent', 'Which certifications?', null, 'Infer from the market and tell them why each is needed, who pays and how long it takes; do not ask them whether they want it', { def: '' }),
    Q('samples', 'agent', 'How many samples, how many rounds?', null, m.samples_why || 'Bulk production starts only after the samples are approved', { def: m.samples_def || '1 round first, 2-3 pieces' }),
    Q('qc', 'agent', 'How is the bulk order inspected?', null, 'By default, third-party AQL sampling before shipment', { def: m.qc_def || 'Third-party inspection (AQL 2.5/4.0)' }),
    Q('payment', 'agent', 'Payment terms', null, 'Platform escrow: 30% deposit, 70% balance released after inspection passes', { def: 'Escrow: 30% deposit, 70% balance' }),
    Q('incoterm', 'agent', 'Incoterm', null, 'Delivered within China -> door delivery; overseas depends on whether they use their own forwarder', { def: '' }),
    Q('ownership', 'agent', 'Who owns the design and tooling', null, 'Their own design -> NDA, design belongs to them; new tooling -> tooling belongs to them', { def: 'NDA, Design is mine' }),
  ];
}
