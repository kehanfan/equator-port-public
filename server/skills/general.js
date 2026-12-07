// The general playbook when the category is not recognized: asks only the general questions; the look and drafts still need the owner's yes.
import { Q, D } from './kit.js';

export default {
  id: 'general', name: 'Other',
  fields: {},
  kinds: [{ id: 'general', name: 'Other', match: /./, spec: [] }],
  route: {
    q: 'Is this something the factory already makes, or made to your own idea?',
    opts: ['Buy off-the-shelf with my brand', 'Modify something off-the-shelf', 'Make it new to my idea'],
    why: 'Decides whether sampling and tooling are needed, how long and how much',
    def: (c) => (c.qty && c.qty < 1000 ? 'Off-the-shelf, my brand' : 'Modified off-the-shelf'), def_why: () => 'Off-the-shelf is fastest for small quantities',
  },
  spec: [
    Q('function', 'owner', 'What matters most about it? (The one thing you care most about among function, size and material)', null, 'Get the one thing they care most about; the rest can be inferred from practice'),
    Q('size', 'owner', 'Roughly how big?', null, 'If there is a drawing, follow it', { when: (c) => c.route !== 'stock' }),
    Q('material', 'agent', 'Material', null, 'Infer from the use; they tick it', { def: '' }),
  ],
  look: [
    Q('look_src', 'owner', 'What should the look follow?', ['I have images; I will upload them', 'I have a reference link', 'Make a rendering for me', 'Use the factory\'s stock design'], 'If you have images we follow them and make nothing extra', { def: '' }),
    Q('logo', 'owner', 'Do you want your logo on it?', ['Yes, printed / engraved on the product', 'Only on the packaging', 'No'], 'Decides the process and the MOQ'),
  ],
  use: {},
  make: {},
  drafts: {
    stock: [D('spec', ['product', 'quantity'], 'Private-label requirements')],
    modify: [D('render', ['look_src'], 'Look after modification', { only_if: { look_src: /rendering|render/ } }), D('spec', ['product', 'quantity'], 'Requirements')],
    new: [D('render', ['look_src', 'size'], 'Settle the look first', { only_if: { look_src: /rendering|render/ } }), D('turnaround', ['size'], 'Three-view drawing', { after_any: ['render', 'own'] }), D('spec', ['product', 'size'], 'Spec sheet', { after_any: ['turnaround', 'render', 'own'] })],
  },
  certs: {},
  pitfalls: ['When the category is not recognized, first ask what it is and who it is for, then go on'],
  split: 'By default one main factory supplies labor and materials',
  factory_asks: ['Images or reference', 'Quantity', 'Material', 'Markets'],
};
