// Playbook library: pick a playbook by the project's category and sub-type; each playbook's own items are registered in the brief's format table.
import { registerField } from '../fields.js';
import { ROUTE_FIELD, LOOK_FIELD, ANNUAL_FIELD } from './kit.js';
import electronics from './electronics.js';
import craft from './craft.js';
import plush_toy from './plush_toy.js';
import vacuum_flask from './vacuum_flask.js';
import apparel from './apparel.js';
import packaging from './packaging.js';
import hard_goods from './hard_goods.js';
import furniture from './furniture.js';
import cosmetics from './cosmetics.js';
import general from './general.js';

export const SKILLS = { electronics, craft, plush_toy, vacuum_flask, apparel, packaging, hard_goods, furniture, cosmetics, general };
// Which route each option on the route card stands for (in order)
const ROUTE_MAP = { craft: ['new', 'modify', 'stock'], plush_toy: ['new', 'modify', 'stock'], packaging: ['modify', 'new'] };
for (const [id, sk] of Object.entries(SKILLS)) { sk.route.map = ROUTE_MAP[id] || ['stock', 'modify', 'new']; }

const COMMON_FIELDS = { route: ROUTE_FIELD, look_src: LOOK_FIELD, annual: ANNUAL_FIELD };
for (const [k, f] of Object.entries(COMMON_FIELDS)) registerField(k, f);
for (const sk of Object.values(SKILLS)) for (const [k, f] of Object.entries(sk.fields || {})) registerField(k, f);

// Extra brief items for this category (beyond the template's extra)
export function skillFields(category) {
  const sk = SKILLS[category] || SKILLS.general;
  return Object.fromEntries(Object.entries({ ...COMMON_FIELDS, ...(sk.fields || {}) }).map(([k, f]) => [k, { label: f.label, group: f.group }]));
}
