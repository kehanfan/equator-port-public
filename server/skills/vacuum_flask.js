// Drinkware: vacuum cups, flasks, tumblers, water bottles.
import { Q, F, D } from './kit.js';

export default {
  id: 'vacuum_flask', name: 'Vacuum flasks and drinkware',
  fields: {
    lid: F('Lid', 'item', 'Lid', { type: 'enum', options: [['straw', 'Straw lid', 'Straw lid'], ['flip', 'Flip lid', 'Flip lid'], ['sip', 'Sip lid', 'Sip lid'], ['tea', 'Tea infuser', 'Tea infuser'], ['handle', 'Handle lid', 'Handle lid']] }),
    coating: F('Exterior finish', 'item', 'Exterior finish', { type: 'enum', options: [['powder', 'Powder coat (matte)', 'Powder coat'], ['paint', 'Gloss paint', 'Gloss paint'], ['gradient', 'Gradient', 'Gradient'], ['bare', 'Bare steel', 'Bare steel']] }),
    keep_hours: F('Heat retention', 'quality', 'Heat retention', { type: 'text', max: 12 }),
  },
  kinds: [{ id: 'flask', name: 'Drinkware', match: /./, spec: [] }],
  route: {
    q: 'Use one of the factory\'s existing cup shapes with your logo, or a new mold?',
    opts: ['Existing shape, my logo', 'Existing shape, different lid / color', 'New mold'],
    why: 'Existing shapes (common molds): MOQ 300-1,000, samples in 5-7 days; a new mold (body drawing die + lid injection mold) costs tens of thousands of CNY and adds 4-6 weeks',
    def: (c) => (c.qty && c.qty < 5000 ? 'Off-the-shelf, my brand' : 'Modified off-the-shelf'), def_why: (c) => `First order ${c.qty || ''} pcs; an existing shape is fastest`,
  },
  spec: [
    Q('capacity', 'owner', 'What capacity?', ['350 ml', '500 ml', '750 ml', '1200 ml (40 oz)'], 'Capacity decides the shape, weight and unit price'),
    Q('lid', 'owner', 'Which lid?', ['Straw lid', 'Flip lid', 'Sip lid', 'Tea infuser'], 'The lid is where leaks and bad reviews come from most'),
    Q('inner', 'agent', 'Inner material', null, '304 stainless by default; 316 for lots of juice or coffee', { def: 'Stainless 304' }),
    Q('keep_hours', 'agent', 'Heat retention', null, 'A vacuum cup typically keeps 95°C water at >= 60°C after 6 hours; this goes into the inspection standard', { def: '>= 60°C after 6 hours' }),
  ],
  look: [
    Q('look_src', 'owner', 'What should the look follow?', ['I have a design; I will upload it', 'Factory stock design', 'Make a rendering for me (with my logo on it)'], 'If you have a design we follow it; if you only want to see the logo on it, I will make one', { def: 'Factory stock design' }),
    Q('color', 'owner', 'What color is the body?', ['One color', 'A few colorways to compare', 'Pantone numbers'], 'Powder coat MOQ is usually 300-500 per color'),
    Q('coating', 'agent', 'Exterior finish', null, 'Powder coat by default (hard-wearing, non-slip)', { def: 'Powder coat (matte)' }),
    Q('logo', 'owner', 'How is the logo done?', ['Laser engraving', 'Screen print', 'UV / heat transfer (full color)', 'You decide'], 'Laser is the most durable and color doesn\'t matter; a full-color logo needs UV or heat transfer', { def: 'Laser engraving' }),
  ],
  use: { qty_opts: ['300 pcs', '500-1,000 pcs', '3,000 pcs', 'Over 10,000 pcs'], price_opts: ['Under USD 3', 'USD 3-6', 'Over USD 6', 'See quotes first'] },
  make: { pack_opts: ['White box', 'Printed box', 'Gift box (with insert)', 'You decide'], pack_def: 'Printed box', samples_def: '1 round, 2 samples (with logo)', qc_def: 'Third-party inspection (AQL 2.5/4.0) + heat retention and leak spot tests' },
  drafts: {
    stock: [D('render', ['capacity', 'color', 'logo'], 'My logo on an existing shape', { only_if: { look_src: /rendering|render/ } }), D('colorways', ['color'], 'A few colorways to compare', { only_if: { color: /few|colorway/ } }), D('packaging', ['packaging'], 'Printed box design', { only_if: { packaging: /printed box|gift box/ } }), D('spec', ['capacity', 'lid', 'logo', 'packaging'], 'Private-label requirements')],
    modify: [D('render', ['capacity', 'color', 'logo', 'lid'], 'Look after changing the lid / color', { only_if: { look_src: /rendering|render/ } }), D('colorways', ['color'], 'A few colorways to compare'), D('packaging', ['packaging'], 'Printed box design'), D('spec', ['capacity', 'lid', 'logo'], 'Modification requirements')],
    new: [D('render', ['capacity', 'lid', 'color'], 'New shape look', { only_if: { look_src: /rendering|render/ } }), D('turnaround', ['capacity'], 'Three views with dimensions', { after_any: ['render', 'own'] }), D('packaging', ['packaging'], 'Printed box design'), D('spec', ['capacity', 'lid', 'inner'], 'Development spec sheet', { after_any: ['turnaround', 'own'] })],
  },
  certs: { US: 'Food contact FDA, California Prop 65 (no lead in the body coating or the bottom seal), the lid needs a BPA-free test', EU: 'Food contact EC 1935/2004 + LFGB (Germany), REACH', UK: 'Food contact materials regulations' },
  pitfalls: ['201 steel passed off as 304: ask for a material certificate and spot-check with a spectrometer or reagent at inspection', 'Leaded solder in the bottom seal (the 2024 Stanley case): the contract states a lead-free process', 'Powder coat peeling: require a cross-hatch test + dishwasher test', 'Leaking lids are the top complaint: upside-down + shake test at inspection'],
  split: 'One cup factory does the body, lid, logo, printed box and carton; testing (FDA / LFGB) goes to a lab',
  factory_asks: ['Capacity', 'Lid type', 'Logo process and number of colors', 'Quantity per color', 'Packaging'],
};
