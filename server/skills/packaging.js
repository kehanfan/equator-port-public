// Print and packaging: printed boxes, gift boxes, mailer boxes, paper bags, stickers, cards.
import { Q, F, D } from './kit.js';

export default {
  id: 'packaging', name: 'Print and packaging',
  fields: {
    insert: F('Insert', 'pack', 'Insert', { type: 'enum', options: [['none', 'None', 'None'], ['paper', 'Paper insert', 'Paper insert'], ['eva', 'EVA', 'EVA foam'], ['blister', 'Blister tray', 'Blister']] }),
    print_fx: F('Print finish', 'item', 'Print effects', { type: 'multi', options: [['cmyk', 'CMYK print', 'CMYK'], ['spot', 'Spot color', 'Spot colour'], ['foil', 'Gold / silver foil', 'Foil'], ['emboss', 'Embossing', 'Emboss'], ['uv', 'Spot UV', 'Spot UV']] }),
  },
  kinds: [{ id: 'box', name: 'Boxes and printed matter', match: /./, spec: [] }],
  route: { q: 'A standard box style, or a special structure?', opts: ['Standard box style', 'Special structure / custom shape'], why: 'Factories have dielines for standard styles and make a blank sample in a few days; custom shapes need structural sampling, 1-2 weeks more', def: () => 'Modified off-the-shelf', def_why: () => 'A standard box style is enough for most packaging' },
  spec: [
    Q('box_type', 'owner', 'What kind of box?', ['Folding carton (tuck end)', 'Lid and base gift box', 'Mailer box (shipping)', 'Magnetic flap gift box'], 'The box style decides the material, cost, and whether it ships flat'),
    Q('size', 'owner', 'How big is what goes inside? (L × W × H)', null, 'The box is built to the inner size; if unknown, send a sample to the factory to measure'),
    Q('material', 'agent', 'Board', null, 'Infer from the box style: folding carton 350 g white board; gift box 1200 g grey board wrapped in coated paper; mailer box E-flute corrugated', { def: '' }),
    Q('print_fx', 'owner', 'Which print finishes?', ['CMYK print is enough', 'Add gold / silver foil', 'Add embossing or spot UV', 'You decide'], 'Each extra finish adds a process step and cost', { def: 'CMYK print' }),
    Q('finish', 'agent', 'Surface', null, 'Matte lamination by default (scratch-resistant, nice to touch)', { def: 'Matte lamination' }),
    Q('insert', 'owner', 'Does it need an insert to hold the product?', ['None', 'Paper insert', 'EVA', 'Blister tray'], 'Fragile or multi-item packs need an insert'),
  ],
  look: [Q('look_src', 'owner', 'Do you have the print artwork?', ['I have artwork (AI / PDF); I will upload it', 'Only a logo', 'Make a packaging rendering for me'], 'If you have artwork we follow it; with only a logo I make renderings for you to pick; the final print file is laid out on the factory\'s dieline', { def: '' })],
  use: { purpose_opts: ['Product retail packaging', 'E-commerce shipping packaging', 'Gifts / events', 'Other'], qty_opts: ['500 pcs', '1,000-3,000 pcs', '5,000 pcs', 'Over 10,000 pcs'], price_opts: ['See quotes first'] },
  make: { pack_q: 'How are they packed in the carton?', pack_opts: ['Flat-packed (folded on arrival)', 'Packed assembled'], pack_def: 'Flat-packed (folded on arrival)', pack_why: 'Flat packing saves a lot of freight', samples_def: '1 blank sample (structure) + 1 printed sample (color)', qc_def: 'Spot check against the printed sample' },
  drafts: {
    modify: [D('packaging', ['box_type', 'size'], 'Packaging rendering', { only_if: { look_src: /rendering|render|only (?:a )?logo/ } }), D('spec', ['box_type', 'size', 'material', 'print_fx'], 'Packaging spec sheet (the factory makes the dieline)')],
    new: [D('packaging', ['box_type', 'size'], 'Packaging rendering', { only_if: { look_src: /rendering|render|only (?:a )?logo/ } }), D('spec', ['box_type', 'size', 'material'], 'Packaging spec sheet')],
    stock: [D('spec', ['box_type', 'size'], 'Packaging spec sheet')],
  },
  certs: { US: 'Food packaging needs food-contact paper; a "recyclable" claim needs evidence', EU: 'Packaging and packaging waste regulation (PPWR), German LUCID registration, French Triman mark; food packaging needs food-contact proof', UK: 'Packaging EPR reporting' },
  pitfalls: ['Lay the print file out on the factory\'s dieline with 3 mm bleed', 'Screen colors differ from print: give Pantone spot colors for key colors and check the printed sample first', 'Don\'t mix up the inner and outer dimensions'],
  split: 'One packaging factory does printing, forming, inserts and cartoning',
  factory_asks: ['Box type', 'Inner dimensions', 'Board and finishes', 'Quantity', 'Whether there is artwork'],
};
