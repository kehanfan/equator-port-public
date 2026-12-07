// Plush toys / mascots / cushions.
import { Q, F, D, AGE_FIELD } from './kit.js';

export default {
  id: 'plush_toy', name: 'Plush toys',
  fields: {
    age: AGE_FIELD,
    pose: F('Pose', 'item', 'Pose', { type: 'enum', options: [['sit', 'Sitting', 'Sitting'], ['stand', 'Standing', 'Standing'], ['lie', 'Lying', 'Lying'], ['flat', 'Cushion / flat', 'Cushion / flat']] }),
    details: F('Detail method', 'item', 'Detail work', { type: 'multi', options: [['emb', 'Embroidery', 'Embroidery'], ['print', 'Print', 'Print'], ['felt', 'Appliqué', 'Felt appliqué'], ['acc', 'Accessories (clothes / hats)', 'Accessories']] }),
    hangtag: F('Hang tag and care label', 'pack', 'Hang tag & care label', { type: 'text', max: 24 }),
  },
  kinds: [
    { id: 'character', name: 'Character plush', match: /./, spec: [] },
  ],
  route: {
    q: 'Custom-made to your character, or a factory stock design with your label?',
    opts: ['Custom-made to my character / images', 'Stock design with changed colors or an embroidered logo', 'Stock design with my label'],
    why: 'Custom work needs sampling (CNY 300-800 per design, 7-15 days, often 2 rounds) with an MOQ of 300-1,000 per design; a stock design with only a label or embroidered logo samples in a few days',
    def: () => 'New design', def_why: () => 'Fan merch and brand mascots are usually custom-made to the owner\'s character',
  },
  spec: [
    Q('age', 'owner', 'What age is it for?', ['Under-3s will play with it too', '3 and up', 'Adult collectible / merch'], 'Decides whether safety eyes and small accessories are allowed and which toy tests apply: for under-3s eyes and noses must be embroidered, with no small parts that can be pulled off'),
    Q('size', 'owner', 'How big? (Which height is measured)', ['About 15 cm (keychain size)', 'About 25 cm', 'About 40 cm', 'Over 60 cm'], 'Size decides material and unit price, and freight (plush ships by volume); seated figures are measured seated'),
    Q('pose', 'agent', 'Pose', null, 'Follow their images; without images, sitting by default (most stable, least material)', { def: 'Sitting' }),
    Q('fabric', 'owner', 'What fabric feel?', ['Short plush (fine, prints clearly)', 'Long plush (fluffy, looks fuller)', 'Minky (smooth, glossy)', 'You decide'], 'Fabric decides the feel, the unit price and whether it can be printed', { def: 'Short plush', def_why: 'The most common; embroidery and print both come out clearly' }),
    Q('eyes', 'agent', 'Eyes', null, 'Under 3 or age not given: embroidered eyes (safest); adult merch can use safety eyes', { def: 'Embroidered' }),
    Q('filling', 'agent', 'Filling', null, 'PP fiber by default; add a pouch of pellets for weight (not recommended under 3)', { def: 'PP fiber' }),
    Q('details', 'agent', 'Detail method', null, 'Follow their images: embroider faces and patterns, print large graphics', { def: 'Embroidery' }),
  ],
  look: [
    Q('look_src', 'owner', 'What should the character follow?', ['I have character art / a design sheet; I will upload it', 'I have a reference link', 'Make a rendering for me', 'Use the factory\'s stock design'], 'With character art the factory samples from it, nothing extra; with only a written description I make renderings for you to pick', { def: '' }),
    Q('color', 'owner', 'Should colors match Pantone numbers?', ['Follow my images', 'I will give Pantone numbers', 'You decide'], 'Plush dye lots vary in color; wrong colors on fan merch draw complaints, so color numbers are best', { def: 'Follow my images' }),
    Q('logo', 'owner', 'Where does your brand go?', ['Embroidered on the body', 'Only on the hang tag and care label', 'Both'], 'Embroidery on the body adds a process step'),
  ],
  use: { purpose_opts: ['Fan merch / crowdfunding', 'E-commerce retail', 'Corporate gifts / events', 'Own use'], qty_opts: ['100-300 pcs', '500 pcs', '1,000 pcs', 'Over 3,000 pcs'], qty_why: 'Custom plush MOQ is usually 300-1,000 per design; below that the unit price climbs a lot', price_opts: ['Under USD 5', 'USD 5-10', 'Over USD 10', 'See quotes first'] },
  make: { pack_opts: ['Clear OPP bag', 'Header card', 'Printed box / window box', 'You decide'], pack_def: 'Clear OPP bag', pack_def_why: 'The most common for plush; compresses to save freight', samples_def: '1 round, 2 samples (to the images), one revision, then the golden sample', qc_def: 'Third-party inspection (AQL 2.5/4.0) + needle detection', labels_def: 'Care label, hang tag, barcode, country of origin, stuffing law label (some US states)' },
  make_extra: [Q('hangtag', 'agent', 'Hang tag and care label', null, 'Hang tag carries the brand and barcode; care label carries content, origin and age warning', { def: 'Hang tag + care label' })],
  drafts: {
    new: [
      D('render', ['size', 'look_src'], 'With only text and no images, make a front rendering first to settle the look', { only_if: { look_src: /rendering|render/ } }),
      D('turnaround', ['size', 'fabric'], 'Three views (front / side / back, with dimensions, embroidery and fabric positions) for the sample maker to cut patterns from', { after_any: ['render', 'own'] }),
      D('colorways', ['color'], 'A few colorways side by side to pick from', { after_any: ['render', 'own'], only_if: { color: /few|colorway/ } }),
      D('packaging', ['packaging'], 'Header card / printed box design', { only_if: { packaging: /header card|printed box|box/ } }),
      D('spec', ['size', 'fabric', 'eyes', 'age'], 'Sampling spec sheet (dimensions, fabric, embroidery, labels, tests)', { after_any: ['turnaround', 'own'] }),
    ],
    modify: [D('colorways', ['color'], 'New colorway'), D('spec', ['size'], 'Modification requirements')],
    stock: [D('spec', ['logo'], 'Labeling requirements')],
  },
  certs: { US: 'ASTM F963, CPSIA (lead, phthalates), CPC certificate, tracking label; stuffing law labels (Pennsylvania, Ohio, Massachusetts and others); under 3: 16 CFR 1501 small parts', EU: 'EN71-1/2/3 + CE, REACH, GPSR EU responsible person', UK: 'UKCA or CE + UK Toys (Safety) Regulations' },
  pitfalls: ['Photos and the real thing differ a lot: at least two rounds of samples, and the second becomes the golden sample for bulk', 'Plush color variation: give Pantone numbers and check the dye lab dip before bulk', 'No safety eyes, pellets or small accessories for under-3s', 'Broken needles: bulk goods must pass needle detection and the inspection report must show it'],
  split: 'One plush factory does fabric, filling, embroidery and print, hang tags and care labels, packaging; testing (CPC / EN71) goes to a lab, inspection to a third party',
  factory_asks: ['Are there three views', 'How tall (seated or standing height)', 'Fabric', 'Embroidered eyes or safety eyes', 'How many per design', 'Which tests it must pass'],
};
