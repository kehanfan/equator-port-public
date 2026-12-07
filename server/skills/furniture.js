// Furniture: chairs, tables, cabinets, beds, outdoor, upholstered.
import { Q, F, D } from './kit.js';

export default {
  id: 'furniture', name: 'Furniture',
  fields: {
    upholstery: F('Upholstery fabric', 'item', 'Upholstery', { type: 'text', max: 20 }),
  },
  kinds: [
    { id: 'soft', name: 'Sofa / upholstered', match: /sofa|couch|upholster|mattress/i, spec: [Q('upholstery', 'owner', 'What fabric?', ['Fabric', 'Leather', 'Tech fabric', 'You decide'], 'Decides price, cleaning and flammability tests', { def: 'Tech fabric' })] },
    { id: 'case', name: 'Cabinets', match: /cabinet|dresser|drawer|wardrobe/i, spec: [Q('tests', 'agent', 'Tip-over prevention', null, 'Clothing storage units sold in the US must meet the STURDY Act tip-over rule (16 CFR 1261)', { def: 'Tip-over prevention (STURDY)' })] },
    { id: 'general', name: 'Furniture', match: /./, spec: [] },
  ],
  route: {
    q: 'Use a factory stock model, or build to your design?',
    opts: ['Factory stock model, my brand', 'Stock model with changed size / color', 'Build to my design'],
    why: 'Stock models are fastest with low MOQs; changed sizes need new samples; a new design needs 2-4 weeks of sampling and possibly hardware or plastic-part molds',
    def: () => 'Modified off-the-shelf', def_why: () => 'Most furniture orders change the size and color of a stock model',
  },
  spec: [
    Q('dims', 'owner', 'Dimensions? (L × W × H)', null, 'If there is a drawing, follow it'),
    Q('board', 'owner', 'Which wood / board / metal?', ['Solid wood', 'Board (plywood / MDF)', 'Metal', 'You decide'], 'The material decides price, weight and formaldehyde requirements', { def: '' }),
    Q('finish', 'owner', 'Surface color and finish?', ['Natural wood', 'Per color board', 'You decide'], 'Give a color board or Pantone number', { def: 'Natural wood' }),
    Q('kd', 'agent', 'Knock-down or assembled', null, 'Knock-down (KD) by default for sea freight; less than half the volume', { def: 'Knock-down' }),
    Q('tests', 'agent', 'Load and durability tests', null, 'Infer BIFMA / EN from the use', { def: '' }),
  ],
  look: [
    Q('look_src', 'owner', 'What should the look follow?', ['I have drawings / renderings; I will upload them', 'I have a reference link', 'Make a rendering for me', 'Use the factory\'s stock model'], 'If you have images we follow them', { def: '', when: (c) => c.route !== 'stock' }),
    Q('color', 'agent', 'Color', null, 'Per the surface finish', { def: '' }),
  ],
  use: { purpose_opts: ['E-commerce', 'Retail stores', 'Hotel / contract projects', 'Own use'], qty_opts: ['Under 50 pcs', '100-500 pcs', 'One 40 ft container', 'Several containers'], qty_why: 'Furniture is often counted per container: how many fit in a 40HQ decides the freight per piece', price_opts: ['See quotes first'] },
  make: { pack_opts: ['5-ply corrugated carton + foam corners', 'Wooden crate', 'You decide'], pack_def: '5-ply corrugated carton + foam corners', samples_def: '1 sample piece (video / shipped sample)', qc_def: 'Third-party inspection + packaging drop test (ISTA)' },
  make_extra: [Q('loading', 'factory', 'Container load', null, 'The factory works out how many fit in a 40HQ from the packed size')],
  drafts: {
    modify: [D('render', ['dims', 'board', 'finish'], 'Look after modification', { only_if: { look_src: /rendering|render/ } }), D('spec', ['dims', 'board', 'finish'], 'Modification requirements')],
    new: [D('render', ['dims', 'board'], 'Settle the look first', { only_if: { look_src: /rendering|render/ } }), D('turnaround', ['dims'], 'Three views with dimensions', { after_any: ['render', 'own'] }), D('spec', ['dims', 'board', 'finish', 'kd'], 'Spec sheet', { after_any: ['turnaround', 'own'] })],
    stock: [D('spec', ['finish'], 'Private-label requirements')],
  },
  certs: { US: 'Composite wood formaldehyde TSCA Title VI (CARB P2), STURDY tip-over for clothing storage, upholstered furniture 16 CFR 1640 (TB117-2013 label), California Prop 65', EU: 'EUDR (traceable timber origin), REACH, EN durability standards', UK: 'Upholstered furniture fire safety (FFR 1988)' },
  pitfalls: ['Wood with too much moisture cracks on arrival: require 8-12%', 'KD needs assembly instructions and a hardware pack; one missing screw means a bad review', 'Bulky: work out freight from the packed size first; sometimes freight costs more than the goods'],
  split: 'One furniture factory does materials, machining, finishing, hardware pack and packaging; upholstery fabric can be specified',
  factory_asks: ['Drawings or reference images', 'Dimensions', 'Material and finish', 'Knock-down or assembled', 'Quantity (how many containers)'],
};
