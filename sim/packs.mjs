// “The full set”: for each brief type, the complete list of information needed to actually place an order, plus where each piece of information currently lives (its source).
// The buyer’s answer sheet (complete) is organized by the sections here; the factory’s “what you need to provide for a quote” also maps to these sections.
// The platform’s future goal is to fill in this checklist — during testing, count how many items the platform moves from “he doesn’t know / needs a decision” to settled.

export const SOURCES = [
  ['Bring', 'Written in the materials he brought (see whether the platform can read it out)'],
  ['open', 'He said it in his very first sentence'],
  ['Only says when asked', 'He knows it in his head and only says it when asked'],
  ['He doesn’t know', 'should come from the factory, the engineer, or the platform (v is a reasonable industry benchmark)'],
  ['To decide', 'there are a few options, and they need to decide'],
  ['N/A', 'not needed for this brief'],
];

export const STAGES = ['idea', 'Concept is settled', 'has a prototype', 'has been mass-produced'];

// Each section:[Section name, what needs to be made clear in this section]
const COMMON_HEAD = [['Product definition', 'Who uses it, where it is used, which channels it is sold through, retail price and target ex-factory price, initial order quantity and annual volume, launch timeline, competing products to benchmark against']];
const COMMON_TAIL = [
  ['Quality and acceptance', 'AQL level, first article / Pre-production sample confirmation, full inspection or sampling, who conducts pre-shipment inspection, maximum defect rate, warranty and after-sales service'],
  ['Delivery and payment', 'Trade terms (FOB / CIF / DDP), destination port or warehouse, who arranges the forwarder, payment milestones (mold opening, / Samples / Deposit / final payment), escrow, currency'],
];

export const FORMS = {
  hardware: {
    zh: 'Hardware / Electronics', what: 'Need a PRD: features, electrical specs, solution, firmware, certifications, and development phases — everything must be defined',
    cats: ['audio', '3c_accessory', 'small_appliance', 'lighting', 'power_tools'],
    secs: [...COMMON_HEAD,
      ['Feature list', 'Must-have, nice-to-have, explicitly excluded; acceptance criteria for each feature'],
      ['Appearance and structure (ID, / MD)', 'Dimensions and weight, enclosure material and CMF (color, material, finish), buttons, / ports, / indicator lights, IP rating for water and dust resistance, renderings or 3D files'],
      ['Electrical and battery', 'Power supply, target-market voltage and plug type, battery chemistry, capacity, cell source, charging protocol and time, power consumption and runtime, protection circuit'],
      ['Solution and core components', 'Main controller / Bluetooth / Wi‑Fi chip platform, off-the-shelf reference design or custom, key component (speaker, motor, LED, sensor) specs, who provides the BOM'],
      ['Performance metrics', 'By category: audio — frequency response, sensitivity, latency, noise reduction depth; small appliances — power, temperature, noise; lighting — luminous flux, color temperature, CRI, dimming; power tools — torque, speed, impact'],
      ['firmware / App / Connectivity', 'Who writes the firmware, whether the app is in-house or off-the-shelf platform, OTA, cloud and data compliance (GDPR, etc.)'],
      ['Certification and regulations', 'By target market: wireless and EMC (FCC / CE‑RED / UKCA / IC / KC / TELEC / EAC), electrical safety (UL / ETL / CE‑LVD / CB), battery transport (UN38.3 / MSDS / IEC 62133), materials (RoHS / REACH / Prop 65 / WEEE), energy efficiency; which lab, who pays'],
      ['Reliability testing', 'Drop, high/low temperature / humidity, aging, button and charge/discharge cycle life, waterproof testing'],
      ['Packaging and accessories', 'Color box and inner tray, manual languages, cables / adapter / storage bag, barcode and FBA labels, transport drop test (ISTA)'],
      ['Development and prototyping stages', 'CNC prototype → EVT → DVT → PVT → mass production — sample count, cost, and lead time per stage; tooling cost, tooling ownership, NRE'],
      ['Intellectual property and confidentiality', 'NDA, design / utility model patents, solution licensing, brand licensing, infringement clearance'],
      ...COMMON_TAIL],
  },
  soft: {
    zh: 'Soft goods / Sewing', what: 'Need a tech pack: artwork, sizes, fabric, trims, construction, safety — every item specified with numbers',
    cats: ['plush_toy', 'apparel', 'kidswear', 'socks', 'bags', 'shoes', 'pet'],
    secs: [...COMMON_HEAD,
      ['Style and artwork', 'Front and back flat drawings / Renderings, three-view character drawings (plush), close-up details, reference images'],
      ['Dimensions and sizing', 'Measurement chart for each part, size range and grading, tolerances; plush height and proportion'],
      ['fabric', 'Composition, weight, and hand feel / pile length, color (Pantone / color swatch), color samples'],
      ['accessories', 'zippers, buttons, webbing, filling weight, safety eyes, main label, care label, hang tag, and packaging bag'],
      ['craft', 'Stitching and embroidery / Printing (technique, number of colors, placement, size), washing, special finishes'],
      ['Logo and artwork files', 'Vector files, placement, size, color codes, and who prepares the artwork'],
      ['Safety and compliance', 'Children (EN71 / ASTM F963 / CPSIA / CPC / UKCA), small parts and tensile strength, REACH / OEKO-TEX, flame retardancy, and wash label regulations (composition, country of origin, language)'],
      ['Ratio and packaging', 'size ratio, color ratio, individual poly-bag, carton quantity, shipping marks'],
      ['Sampling round', 'initial sample → Edit sample → pre-production sample → shipping samples, cost and lead time per round'],
      ...COMMON_TAIL],
  },
  hard_goods: {
    zh: 'structural parts / mold making', what: 'drawings, material grade, surface treatment, mold (new or shared, and who owns it), food-contact or safety testing',
    cats: ['plastic_toy', 'vacuum_flask', 'kitchenware', 'sanitary_hardware', 'eyewear', 'fitness', 'outdoor'],
    secs: [...COMMON_HEAD,
      ['drawings and documents', '2D drawings (dimensions, tolerances), 3D files (STEP), exploded views and assembly'],
      ['Materials', 'Grade (304 / 316 stainless steel, PP / ABS / Tritan, zinc alloy, TR90…), food-grade or skin-contact certification'],
      ['Surface finish', 'Spray coating / Plating / Anodizing / Silk screen / Laser, color code, adhesion and wear resistance requirements'],
      ['Performance and function', 'By category: insulation duration, load capacity, sealing, pressure resistance, impact resistance, service life'],
      ['tooling', 'New tool or existing mold, steel grade and tool life, number of cavities, tooling cost and ownership, mold modification'],
      ['Compliance', 'Food contact (FDA / LFGB / EU 1935/2004), toys (EN71 / ASTM), water systems (NSF / WRAS / ACS), eyewear (ISO 12312 / FDA impact resistance), Prop 65'],
      ['Test', 'Drop test, sealing / Leakage, cycle life, salt spray'],
      ['Packaging and accessories', 'Individual packaging, color box, manual, barcode'],
      ['make a sample', 'Prototype (3D printing / CNC)→ T1 trial mold → Mold adjustment → Pre-production sample, cost and lead time per round'],
      ...COMMON_TAIL],
  },
  furniture: {
    zh: 'Furniture / Large items', what: 'Require dimensional structure drawings, assembly and disassembly method, board and hardware grade, load-bearing and flame-retardant tests, container loading quantity',
    cats: ['furniture'],
    secs: [...COMMON_HEAD,
      ['dimensions and structure', 'dimension drawings, KD or fully assembled, installation instructions, hardware list'],
      ['Materials', 'wood species / board grade (E0 / E1 / CARB P2), hardware, fabric and foam density'],
      ['surface', 'paint (PU / NC / water-based), color swatches, gloss level'],
      ['performance testing', 'load capacity, stability, durability (BIFMA / EN 12520 / EN 1335)'],
      ['flame retardancy and chemical', 'CA TB117-2013, formaldehyde (CARB / TSCA Title VI), REACH'],
      ['packaging and container loading', '5-layer corrugated, drop test (ISTA 3A), pieces per carton, how many fit in a 40HQ'],
      ['make a sample', 'blank sample → finished sample → pre-production sample, cost and lead time'],
      ...COMMON_TAIL],
  },
  craft: {
    zh: 'crafts / material', what: 'shape, material, glaze color / plating process, chemical compliance such as lead, cadmium and nickel release, acceptable level of handwork variation',
    cats: ['ceramics', 'jewelry', 'festive_gifts'],
    secs: [...COMMON_HEAD,
      ['shape', 'artwork / physical reference, dimensions, weight, capacity'],
      ['material', 'earthenware / porcelain / bone china, alloy composition / 925 silver, resin, glass'],
      ['craft', 'glaze color / decal / hand-painting, plating color and thickness and color retention, distressing'],
      ['Compliance', 'lead and cadmium release (FDA / Prop 65 / EU 84/500), nickel release (EN 1811), lead content in children’s jewelry (CPSIA), string light electrical safety (if applicable)'],
      ['consistency', 'acceptable color variation by hand, defect definition'],
      ['Packaging', 'individual packaging, shatterproof, gift box'],
      ['make a sample', 'first sample → Edit sample → pre-production sample, cost and lead time'],
      ...COMMON_TAIL],
  },
  formula: {
    zh: 'formula / cosmetics', what: 'formula direction or full ingredient list, efficacy claims, inner packaging materials, registration and filing in each market, stability and efficacy testing',
    cats: ['cosmetics_oem'],
    secs: [...COMMON_HEAD,
      ['formula', 'reference product or full INCI ingredient list, must include / banned ingredients, texture, fragrance, color'],
      ['efficacy and claims', 'Claimed efficacy, required efficacy testing, and whether the wording is acceptable'],
      ['Primary packaging', 'Bottle / Pump / Tube material, capacity, decoration process, custom or standard tooling, and packaging MOQ'],
      ['Regulatory', 'EU CPNP + PIF + Responsible Person, UK SCPN, US MoCRA registration and listing, labeling requirements, vegan / Cruelty-free'],
      ['Test', 'Stability, compatibility, preservative efficacy challenge, skin irritation (HRIPT)'],
      ['make a sample', 'Sample rounds, what is adjusted in each round, cost and lead time'],
      ['Batch size and filling', 'Whether formula MOQ and packaging MOQ align, filling, outer packaging'],
      ...COMMON_TAIL],
  },
  packaging: {
    zh: 'Packaging printing', what: 'Box dieline, paper type and weight, printing process, bleed files, sustainability requirements',
    cats: ['packaging'],
    secs: [...COMMON_HEAD,
      ['Structure', 'box style, dieline, and insert'],
      ['Materials', 'paper type and weight, corrugated flute type, FSC / recyclable / plastic-free'],
      ['printing', 'number of colors (CMYK / spot colors), hot stamping / UV / embossing / lamination, vector files, and bleed'],
      ['quantity and version', 'multiple SKUs on one layout, quantity per style'],
      ['make a sample', 'white sample → digital proof → printed proof'],
      ...COMMON_TAIL],
  },
  service: {
    zh: 'service only', what: 'service scope, target (which factory, which order), standards, time and location, documents, deliverables',
    cats: [],
    secs: [
      ['services and scope required', 'Inspection / Factory visit / inspection / freight forwarder / overseas warehouse / Escrow / translation and escort, etc.; what is included and what is not'],
      ['target', 'factory name, address, and contact person; order PI / PO, product specifications, quantity'],
      ['standards', 'inspection: AQL and inspection items; freight forwarder: product name, HS code, number of packages, gross weight, volume, carton dimensions; escrow: amount, milestones, release conditions'],
      ['time and location', 'which day, where, whether rescheduling is possible'],
      ['documents and compliance', 'customs declaration documents, certificate of origin, bill of lading type, documents required by the importing country'],
      ['Fees and payment', 'Pricing model (person-day / container / CBM / percentage), payment, cancellation'],
      ['Deliverables', 'Reports, photos, videos, who to hand over to'],
    ],
  },
};

export function formOf(b) {
  if (b.type === 'service_only') return 'service';
  for (const [k, f] of Object.entries(FORMS)) if (f.cats.includes(b.category)) return k;
  return 'hard_goods';
}
export function stageHint(b) {
  return { idea: 'idea', spec: 'Concept is set or there is a prototype (hardware team is likely already at EVT)', know_who: 'Concept is settled', reference: 'Concept is settled', existing: 'has been mass-produced', service_only: 'has been mass-produced', own_agent: 'Concept is settled', proxy: 'Set by each item in their to-do list, take the earliest one', presale: 'has a prototype' }[b.type] || 'Concept is settled';
}

// Factory side: write what ‘development capabilities’ should include by product type
export const CAP_FIELDS = {
  hardware: 'R&D team (headcount, electronics / Structure / firmware / App, how many people each), common solutions and chip platforms, off-the-shelf reference designs, SMT lines and assembly/test equipment, in-house lab, certifications they can handle (fees, lead time), prototypes / EVT / DVT / Sample quantity, cost and lead time per PVT stage, tooling cost range and ownership, NRE',
  soft: 'Pattern makers and designers (can they start from a single image), sample room, fabric and trim sources, printing and embroidery capabilities, lab or third-party, tests they can handle, sampling rounds, cost and lead time',
  hard_goods: 'Structural engineers, mold shop (in-house or outsourced), tooling cost range and lifespan, off-the-shelf mold library, surface treatment capabilities, lab, tests they can handle, prototyping and mold trial process',
  furniture: 'Design and disassembly/reassembly capabilities, woodworking / upholstery / hardware lines, lab, tests they can handle, sampling process, container loading experience',
  craft: 'Stylists / Mold carving, kiln or electroplating lines, glaze and color library, lab, tests they can handle, sampling process',
  formula: 'Formulators, filing and registration capabilities (which countries), packaging supply chain, filling lines, stability and efficacy testing, sampling process',
  packaging: 'Structural design, printing machine types and color counts, post-press processes, sampling process, eco-friendly paper sources',
  service: 'Team and regions covered, execution standards, deliverable samples, response time',
};

// If the buyer changes the opening line or product, the spec pack must be redone
export const packHash = (b) => { let h = 2166136261; for (const c of String(b.opening + '|' + b.need?.product)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
