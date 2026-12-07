// Plastic / hardware / kitchenware / bathroom / eyewear / fitness / outdoor / plastic toys: hard goods with structure that need tooling.
import { Q, F, D, AGE_FIELD } from './kit.js';

export default {
  id: 'hard_goods', name: 'Plastic, hardware and everyday hard goods',
  fields: {
    age: AGE_FIELD,
    process: F('Forming process', 'item', 'Process', { type: 'multi', options: [['inject', 'Injection molding', 'Injection moulding'], ['diecast', 'Die casting', 'Die casting'], ['stamp', 'Stamping', 'Stamping'], ['blow', 'Blow molding', 'Blow moulding'], ['cnc', 'CNC', 'CNC'], ['silicone', 'Silicone compression molding', 'Silicone moulding']] }),
    food: F('Food contact', 'comply', 'Food contact', { type: 'enum', options: [['yes', 'Food contact', 'Food contact'], ['no', 'No food contact', 'No']] }),
  },
  kinds: [
    { id: 'kitchen', name: 'Kitchenware / tableware', match: /kitchen|cookware|pan|pot|knife|cutlery|cutting board|storage box/i, spec: [Q('food', 'agent', 'Food contact', null, 'Kitchenware touches food by default -> food-grade materials + migration tests', { def: 'Food contact' })] },
    { id: 'toy', name: 'Plastic toys', match: /toy|building block|blocks/i, spec: [Q('age', 'owner', 'What age is it for?', ['Under 3', '3-14', '14+'], 'Decides small parts, sharp edges and material tests')] },
    { id: 'general', name: 'Everyday hard goods', match: /./, spec: [] },
  ],
  route: {
    q: 'Use the factory\'s existing molds, or open new ones?',
    opts: ['Stock design (common mold) with my logo', 'Stock design with changed color / details', 'New molds'],
    why: 'Common molds have no tooling cost and low MOQs; new molds: aluminium several thousand to tens of thousands of CNY (thousands of shots), steel tens to hundreds of thousands (hundreds of thousands of shots); T1 trial in 4-6 weeks',
    def: (c) => (c.qty && c.qty < 3000 ? 'Off-the-shelf, my brand' : 'New design'), def_why: (c) => `${c.qty || ''} pcs: ${c.qty && c.qty < 3000 ? 'too few to amortize tooling' : 'enough to amortize tooling'}`,
  },
  spec: [
    Q('function', 'owner', 'What must it do? (Load, sealing, heat resistance...)', null, 'Performance requirements decide material and structure; write them as testable numbers'),
    Q('size', 'owner', 'Roughly how big?', null, 'If there is a drawing, follow it'),
    Q('material', 'owner', 'What material?', ['PP', 'ABS', 'Stainless steel', 'You decide'], 'Material decides feel, durability, price and which tests are needed', { def: '' }),
    Q('grade', 'agent', 'Material grade', null, 'Infer from the use (304 / food-grade PP / zinc alloy ZA-8); the factory checks', { def: '' }),
    Q('process', 'agent', 'Forming process', null, 'Infer from material and structure', { def: '' }),
    Q('performance', 'agent', 'Performance specs', null, 'Turn their requirements into testable numbers (load in kg, temperature in °C, life in cycles)', { def: '' }),
    Q('mold', 'factory', 'Tooling: cavities, steel, life, ownership', null, 'The factory quotes the tooling plan'),
  ],
  look: [
    Q('look_src', 'owner', 'What should the look follow?', ['I have drawings / a 3D file; I will upload them', 'I have a reference link', 'Make a rendering for me', 'Use the factory\'s stock design'], 'If you have drawings we follow them; with only an idea I make a rendering', { def: '', when: (c) => c.route !== 'stock' }),
    Q('color', 'owner', 'Color?', ['One color', 'Several colors', 'Pantone numbers'], 'Injection molding has an MOQ per color'),
    Q('logo', 'owner', 'How is the logo done?', ['Molded in (raised / recessed)', 'Screen / pad print', 'Laser', 'None'], 'A molded-in logo is the most durable but cannot be changed'),
  ],
  use: { qty_opts: ['Under 500 pcs', '1,000-3,000 pcs', '5,000 pcs', 'Over 10,000 pcs'], price_opts: ['See quotes first'] },
  make: { pack_opts: ['OPP bag', 'Printed box', 'Blister card', 'You decide'], pack_def: 'Printed box', samples_def: 'Common mold: 1 round of samples; new tooling: T1 -> T2 trials', qc_def: 'Third-party inspection (AQL 2.5/4.0) + function spot tests' },
  drafts: {
    stock: [D('packaging', ['packaging', 'logo'], 'Packaging design', { only_if: { packaging: /printed box|blister/ } }), D('spec', ['logo', 'color'], 'Private-label requirements')],
    modify: [D('render', ['color', 'logo'], 'Look with changed color / details', { only_if: { look_src: /rendering|render/ } }), D('packaging', ['packaging'], 'Packaging design'), D('spec', ['material', 'color'], 'Modification requirements')],
    new: [D('render', ['function', 'size', 'look_src'], 'Settle the look first', { only_if: { look_src: /rendering|render/ } }), D('turnaround', ['size'], 'Three views with dimensions', { after_any: ['render', 'own'] }), D('3d', [], '3D look (structure and parting are the engineer\'s job)', { after_any: ['render', 'own'] }), D('exploded', ['material'], 'Parts and assembly', { after: ['turnaround'] }), D('spec', ['function', 'size', 'material'], 'Development spec sheet', { after_any: ['turnaround', 'own'] })],
  },
  certs: { US: 'Food contact: FDA; children\'s products: CPSIA + CPC; toys: ASTM F963; California Prop 65', EU: 'Food contact: EC 1935/2004, plastics EU 10/2011, LFGB; REACH; toys EN71; GPSR', UK: 'UKCA or CE' },
  pitfalls: ['Do a DFM (manufacturability) review before tooling: draft angles, wall thickness and parting lines are expensive to fix after the mold is made', 'Tooling ownership, cavities and shot life go in the contract', 'T1 samples often have sink marks and flash; leave time for T2 / T3'],
  split: 'One main factory does tooling, forming, finishing, assembly and packaging; structural design / DFM can go to an engineering service; testing goes to a lab',
  factory_asks: ['Is there a 2D drawing (dimensions and tolerances) or a 3D STEP', 'Material grade', 'Annual volume (decides cavities and steel)', 'Surface finish and color number', 'Who owns the tooling'],
};
