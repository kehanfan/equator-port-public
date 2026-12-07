#!/usr/bin/env node
// convert the 200 simulated sellers (sellers.json + caps.json) into the product ‘network’ format → sim/network.sim.json
// server uses AGENT_NETWORK=sim/network.sim.json replaces the default 38 on startup.
//   node --no-warnings sim/network-sim.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sellers = JSON.parse(fs.readFileSync(path.join(HERE, 'sellers.json'), 'utf8'));
const caps = fs.existsSync(path.join(HERE, 'caps.json')) ? JSON.parse(fs.readFileSync(path.join(HERE, 'caps.json'), 'utf8')) : {};
const num = (x) => Number(String(x ?? '').replace(/[^0-9.]/g, '')) || 0;
const arr = (x) => Array.isArray(x) ? x : x ? [x] : [];

// the broad categories in the product (brief templates); keep the fine categories as-is, and recognize both when searching
const COARSE = { audio: 'electronics', '3c_accessory': 'electronics', small_appliance: 'electronics', lighting: 'electronics', power_tools: 'electronics', kidswear: 'apparel', socks: 'apparel' };

function discount(s) {
  if (/high first|8–12%/.test(s.quirk + s.style)) return 12;
  if (/hold the line|stick to it/.test(s.quirk + s.style)) return 3;
  return 6;
}
function persona(s) {
  return { contact: s.contact, quirk: s.quirk, style: s.style, negotiation: s.negotiation, response_time: s.response_time, strengths: arr(s.strengths), weaknesses: arr(s.weaknesses), red_flags: arr(s.red_flags), languages: s.contact?.languages || s.languages };
}

const out = sellers.map(s => {
  const cp = caps[s.id] || null;
  const base = { slug: s.id, name: s.name, short: s.short || s.name, city: s.city, country: s.country, lang: 'en' };
  if (s.kind === 'service') {
    const rates = {};
    const first = (s.services || [])[0] || {};
    rates[s.service] = { per: first.unit || 'order', price: num(first.price) || null, days: num(first.days) || null, note: (s.services || []).map(x => `${x.name}: ${x.price ?? 'per order'} ${x.unit || ''}${x.covers ? '(' + x.covers + ')' : ''}`).join(';').slice(0, 900) };
    return { ...base, kind: 'service', categories: [], services: [s.service], profile: { type: s.type, person: /Individual|studio/.test(s.type), equator: false, cities: [s.city], rates, cancel: first.cancel || 'as agreed per order', intro: s.intro, persona: persona(s), caps: cp } };
  }
  const prods = s.products || [];
  const fee = prods.length ? Math.round(prods.reduce((a, p) => a + num(p.sample_fee), 0) / prods.length) : 0;
  const days = prods.length ? Math.round(prods.reduce((a, p) => a + (num(p.sample_days) || 7), 0) / prods.length) : 7;
  const noVisit = /not available|not open|not yet|Video only|Video only/.test(s.visit_policy || '');
  return { ...base, kind: 'factory', categories: [...new Set([s.category, COARSE[s.category] || s.category])], services: ['sample', 'vvisit', 'visit_slot'],
    profile: {
      type: s.type, business: `${s.category_zh}: ${prods.map(p => p.name).join(', ')}`, intro: s.intro, certs: arr(s.certs).map(c => c.name || c), address: `${s.region || ''}${s.city}`,
      catalog: prods.map(p => ({ sku: p.sku, name: p.name, spec: { ...(p.spec || {}), material: p.material, custom: p.custom }, moq: p.moq, tiers: p.tiers, lead_days: p.lead_days, currency: 'USD', certs: arr(p.certs) })),
      floor: s.floor || {},
      authority: { discount_max_pct: discount(s), payment: arr(s.payment), incoterms: arr(s.incoterms), lead_min_days: Math.min(...prods.map(p => num(p.lead_days) || 30)), notes: [s.sample_policy].filter(Boolean) },
      samples: { free_per_model: fee ? 0 : 1, fee_per_model: fee, days, logo_ok: true, notes: [s.sample_policy].filter(Boolean) },
      visits: noVisit ? null : { weekdays: [1, 2, 3, 4, 5], slots: [{ start: '10:00', end: '12:00' }, { start: '14:00', end: '17:00' }], host: s.contact?.name || 'Business', languages: s.contact?.languages || ['Chinese'], fee: 'Free', rules: [s.visit_policy].filter(Boolean) },
      persona: persona(s), caps: cp,
    } };
});
fs.writeFileSync(path.join(HERE, 'network.sim.json'), JSON.stringify(out, null, 1));
console.log(`Web: ${out.length} Factory ( ${out.filter(x => x.kind === 'factory').length}Service provider ( ${out.filter(x => x.kind === 'service').length}with in-house development capability ( ${out.filter(x => x.profile.caps).length})→ sim/network.sim.json`);
