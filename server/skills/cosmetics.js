// Cosmetics and personal care: skincare, makeup, fragrance, hair and body care.
import { Q, F, D } from './kit.js';

export default {
  id: 'cosmetics', name: 'Cosmetics and personal care',
  fields: {
    volume: F('Size (volume)', 'item', 'Volume', { type: 'text', max: 12 }),
    free_of: F('Free from', 'item', 'Free-from', { type: 'multi', options: [['alcohol', 'Alcohol-free', 'Alcohol-free'], ['fragrance', 'Fragrance-free', 'Fragrance-free'], ['vegan', 'Vegan', 'Vegan'], ['paraben', 'Paraben-free', 'Paraben-free']] }),
  },
  kinds: [
    { id: 'skincare', name: 'Skincare', match: /skincare|skin care|serum|cream|lotion|mask|cleanser/i, spec: [] },
    { id: 'makeup', name: 'Makeup', match: /makeup|lipstick|eyeshadow|foundation|lip/i, spec: [Q('color', 'owner', 'How many shades?', ['1', '3-5', '6 or more'], 'Each shade is matched and ordered separately')] },
    { id: 'fragrance', name: 'Perfume / fragrance', match: /perfume|fragrance|scent|diffuser/i, spec: [] },
    { id: 'body', name: 'Hair and body care', match: /./, spec: [] },
  ],
  route: {
    q: 'Use the factory\'s existing formula with your brand, adjust a formula, or develop a new one?',
    opts: ['Existing formula, my brand (OEM)', 'Adjust an existing formula', 'New development (ODM)'],
    why: 'An existing formula is fastest (4-8 weeks) and already stability-tested; a changed formula needs new stability tests (about 3 months); new development takes 3-6 months or more',
    def: () => 'Off-the-shelf, my brand', def_why: () => 'Fastest and lowest risk for a first order',
  },
  spec: [
    Q('claims', 'owner', 'What is the main claim?', ['Hydration', 'Brightening', 'Anti-aging', 'Oil control / acne'], 'Claims need test evidence; brightening and acne claims count as special use in some markets and need registration'),
    Q('volume', 'owner', 'How big is each bottle?', ['15-30 ml (serum)', '50 ml', '100–200 ml', 'Travel size'], 'The size decides the packaging and unit price'),
    Q('free_of', 'owner', 'Anything it must not contain?', ['Alcohol-free', 'Fragrance-free', 'Vegan', 'No requirement'], 'These go into the formula requirements and the label'),
    Q('formula', 'factory', 'Formula and full ingredients (INCI)', null, 'The factory provides the INCI list of the existing formula'),
    Q('stability', 'agent', 'Stability and preservation', null, 'Stability (including packaging compatibility) 3 months, preservative challenge (ISO 11930)', { def: 'Stability, preservative challenge' }),
  ],
  look: [
    Q('primary_pack', 'owner', 'What container?', ['Dropper bottle', 'Airless pump bottle', 'Tube', 'Cream jar'], 'The packaging needs a compatibility test with the formula'),
    Q('look_src', 'owner', 'Do you have a bottle and box design?', ['I have a design; I will upload it', 'Only a logo', 'Make a packaging rendering for me'], 'If you have a design we follow it; with only a logo I make a rendering', { def: '' }),
  ],
  use: { purpose_opts: ['My own brand retail', 'E-commerce', 'Beauty salons / offline', 'Gifts'], qty_opts: ['500-1,000 units', '3,000 units', '5,000 units', 'Over 10,000 units'], price_opts: ['See quotes first'] },
  make: { pack_q: 'What outer box?', pack_opts: ['Printed box', 'No outer box', 'Gift set box'], pack_def: 'Printed box', samples_def: '2-3 formula lab samples, then packaging samples once one is chosen', qc_def: 'Microbiological + physicochemical test report for every batch' },
  make_extra: [Q('registration', 'agent', 'Registration', null, 'Infer from the market: US MoCRA, EU CPNP + responsible person, UK SCPN, China NMPA', { def: '' })],
  drafts: {
    stock: [D('packaging', ['primary_pack', 'packaging'], 'Packaging rendering of the bottle and outer box', { only_if: { look_src: /rendering|render|only (?:a )?logo/ } }), D('spec', ['claims', 'volume', 'primary_pack'], 'Private-label requirements')],
    modify: [D('packaging', ['primary_pack', 'packaging'], 'Packaging rendering', { only_if: { look_src: /rendering|render|only (?:a )?logo/ } }), D('spec', ['claims', 'volume', 'free_of'], 'Formula adjustment requirements')],
    new: [D('packaging', ['primary_pack', 'packaging'], 'Packaging rendering', { only_if: { look_src: /rendering|render|only (?:a )?logo/ } }), D('spec', ['claims', 'volume', 'free_of', 'primary_pack'], 'Development requirements')],
  },
  certs: { US: 'MoCRA: facility registration, product listing, safety substantiation, adverse event records; labels per FDA (INCI, net content, US contact)', EU: 'EU responsible person (RP), safety assessment report (CPSR), product information file (PIF), CPNP notification; no animal testing', UK: 'UK responsible person + SCPN notification', CN: 'General cosmetics filing / special cosmetics registration (NMPA)' },
  pitfalls: ['Packaging and formula incompatibility (discoloration, separation, clogged pumps): always run a compatibility test', 'Claims without test evidence get fined: claim only what was tested', 'Selling in the EU requires an EU responsible person, whose address goes on the label'],
  split: 'One OEM factory does formulation, filling, packaging sourcing and labeling; packaging can be specified; registration goes to a compliance service provider',
  factory_asks: ['Claims and texture', 'Size', 'Packaging', 'Quantity', 'Markets (decide formula compliance)'],
};
