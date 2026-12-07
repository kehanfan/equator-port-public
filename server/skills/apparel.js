// Apparel, caps, socks, bags, shoes, merch.
import { Q, F, D, AGE_FIELD } from './kit.js';

export default {
  id: 'apparel', name: 'Apparel and merch',
  fields: {
    age: AGE_FIELD,
    garment: F('Style', 'item', 'Garment', { type: 'enum', options: [['tee', 'T-shirt', 'T-shirt'], ['hoodie', 'Hoodie', 'Hoodie'], ['cap', 'Cap', 'Cap'], ['tote', 'Canvas tote', 'Tote bag'], ['socks', 'Socks', 'Socks'], ['jacket', 'Jacket', 'Jacket'], ['other', 'Other', 'Other']] }),
    fit: F('Fit', 'item', 'Fit', { type: 'enum', options: [['regular', 'Regular', 'Regular'], ['oversize', 'Loose / oversize', 'Oversized'], ['slim', 'Slim', 'Slim']] }),
    gsm: F('Fabric weight', 'item', 'Fabric weight', { type: 'text', max: 12 }),
  },
  kinds: [{ id: 'garment', name: 'Apparel', match: /./, spec: [] }],
  route: {
    q: 'Print / embroider on existing blanks, or develop a pattern?',
    opts: ['Existing blanks with my print / embroidery', 'Existing fit with changed fabric or details', 'New pattern'],
    why: 'Printing or embroidering blanks starts at 50-100 pieces and takes a week or two; changed fits and new patterns need paper patterns and sample garments (a few hundred to a few thousand CNY per style), and MOQ is usually 300 per style per color',
    def: (c) => (c.qty && c.qty < 500 ? 'Off-the-shelf, my brand' : 'Modified off-the-shelf'), def_why: (c) => `${c.qty || ''} pcs; printing on blanks is fastest`,
  },
  spec: [
    Q('garment', 'owner', 'Which style?', ['T-shirt', 'Hoodie', 'Cap', 'Canvas tote'], 'Settle the style first'),
    Q('fit', 'owner', 'Fit?', ['Regular', 'Loose / oversize', 'Slim'], 'The fit decides the size chart'),
    Q('fabric', 'owner', 'Fabric?', ['100% cotton', 'Cotton + polyester', 'Quick-dry polyester', 'You decide'], 'Feel, price and the print methods that work all follow from it', { def: '100% cotton' }),
    Q('gsm', 'agent', 'Weight', null, 'T-shirts usually 180-220 g, heavyweight 240 g and up; hoodies 320-400 g', { def: '' }),
    Q('sizes', 'owner', 'Which sizes, how many of each?', ['S-XL evenly', 'S-XXL in the usual ratio', 'You decide'], 'Get the size ratio wrong and you end up with piles of large or small sizes', { def: 'S 15%, M 30%, L 30%, XL 20%, XXL 5%' }),
    Q('print', 'owner', 'How is the design applied?', ['Screen print', 'Direct-to-garment (DTG)', 'Embroidery', 'Heat transfer'], 'Screen printing needs a screen per color and is cheap in volume; DTG has no color limit and suits small runs; embroidery feels premium but costs more'),
    Q('age', 'agent', 'Is it children\'s wear', null, 'Children\'s wear (under 12) must meet CPSIA, drawstring and flammability rules', { def: '14+ / adults' }),
  ],
  look: [
    Q('look_src', 'owner', 'Do you have the print art / design?', ['I have a design; I will upload it', 'Only a logo', 'Make a flat sketch for me'], 'If you have artwork we follow it; with only a logo I make a flat sketch showing where the print goes and how big', { def: '' }),
    Q('color', 'owner', 'What garment color?', ['Black', 'White', 'Several colors', 'Pantone numbers'], 'Each color has its own MOQ'),
    Q('trims', 'agent', 'Trims', null, 'Neck label, care label (content / origin / care), hang tag', { def: 'Neck label, care label, hang tag' }),
  ],
  use: { purpose_opts: ['Fan merch / events', 'Brand retail', 'Company team wear', 'E-commerce'], qty_opts: ['Under 100 pcs', '300 pcs', '1,000 pcs', 'Over 3,000 pcs'], price_opts: ['See quotes first'] },
  make: { pack_opts: ['Single OPP bag', 'Folded + hang tag + OPP bag', 'Gift box', 'You decide'], pack_def: 'Single OPP bag', samples_def: '1 sample garment (size M)', qc_def: 'Third-party inspection (AQL 2.5/4.0) + size and color fastness spot checks', labels_def: 'Fiber content label, care label, country of origin label, size label' },
  drafts: {
    stock: [D('flat', ['garment', 'print'], 'Flat sketch: print / embroidery position and size clearly marked', { only_if: { look_src: /flat|sketch|only (?:a )?logo/ } }), D('spec', ['garment', 'print', 'sizes'], 'Production sheet (tech pack)')],
    modify: [D('flat', ['garment', 'fit', 'print'], 'Flat sketch', { only_if: { look_src: /flat|sketch|only (?:a )?logo/ } }), D('colorways', ['color'], 'A few colors to compare', { only_if: { color: /several|few/ } }), D('spec', ['garment', 'fabric', 'sizes', 'print'], 'Production sheet (tech pack)')],
    new: [D('flat', ['garment', 'fit', 'fabric'], 'Flat sketch (front and back laid flat, with dimensions and processes)', { only_if: { look_src: /flat|sketch|only (?:a )?logo/ } }), D('colorways', ['color'], 'A few colors to compare'), D('spec', ['garment', 'fabric', 'gsm', 'sizes', 'print'], 'Production sheet (tech pack: size chart, grading, processes, trims)', { after_any: ['flat', 'own'] })],
  },
  certs: { US: 'Fiber content label (Textile Fiber Products Identification Act), country of origin, care label (Care Labeling Rule), general apparel flammability 16 CFR 1610; children\'s wear CPSIA (lead, phthalates), children\'s outerwear drawstrings, children\'s sleepwear flammability', EU: 'Fiber content label (EU 1007/2011), REACH (azo dyes etc.), children\'s drawstrings EN 14682', UK: 'Fiber content label, REACH' },
  pitfalls: ['Shrinkage: require pre-shrinking and put it in the inspection standard (<= 5% after washing)', 'Color fastness: test washing and rubbing fastness for dark colors', 'Set the size ratio from the channel\'s sales history, not evenly', 'Approve the pre-production (PP) sample before bulk; it sets the color standard'],
  split: 'One garment factory does fabric, cutting and sewing, print and embroidery, trims and packaging; outsourced printing is the factory\'s job, not a separate supplier',
  factory_asks: ['Flat sketch or sample garment', 'Fabric and weight', 'Size ratio', 'Print / embroidery method and number of colors', 'Quantity per color'],
};
