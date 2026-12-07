#!/usr/bin/env node
// Verify and clean up simulated roles: price tiers get cheaper as quantity rises, MOQ = first tier, floor price no higher than the lowest tier, name includes (simulated) and is unique, price within market range for the category.
// Fix what can be fixed directly (record in fixes), flag what cannot be fixed (flags). Output sim/report.json and a console summary.
//   node --no-warnings sim/check.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES } from './slots.mjs';
import { FORMS, SOURCES, STAGES, packHash } from './packs.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const load = (f) => fs.existsSync(path.join(HERE, f)) ? JSON.parse(fs.readFileSync(path.join(HERE, f), 'utf8')) : [];
const sellers = load('sellers.json'), buyers = load('buyers.json');
const CAT = Object.fromEntries(CATEGORIES.map(c => [c.key, c]));
const num = (x) => Number(String(x ?? '').replace(/[^0-9.]/g, '')) || 0;

const report = { sellers: { n: sellers.length, fixes: 0, flags: [] }, buyers: { n: buyers.length, fixes: 0, flags: [] } };
const shorts = new Map();
for (const s of sellers) {
  s.fixes = []; s.flags = [];
  if (!/simulated/.test(s.name || '')) { s.name = (s.name || s.short || s.id) + '(simulated)'; s.fixes.push('name filled in (simulated)'); }
  const k = s.short || s.name;
  if (shorts.has(k)) { s.short = `${k}·${s.city}`; s.fixes.push('duplicate short name, city added'); }
  shorts.set(s.short, s.id);
  if (s.kind === 'factory') {
    const c = CAT[s.category];
    if (!Array.isArray(s.products) || !s.products.length) { s.flags.push('no product'); continue; }
    s.floor = s.floor || {};
    for (const p of s.products) {
      p.tiers = (p.tiers || []).map(([q, v]) => [num(q), num(v)]).filter(([q, v]) => q > 0 && v > 0).sort((a, b) => a[0] - b[0]);
      if (!p.tiers.length) { s.flags.push(`${p.sku} no tiered pricing`); continue; }
      for (let i = 1; i < p.tiers.length; i++) if (p.tiers[i][1] > p.tiers[i - 1][1]) { p.tiers[i][1] = p.tiers[i - 1][1]; s.fixes.push(`${p.sku} tiered pricing gets more expensive as quantity rises, flattened`); }
      if (num(p.moq) !== p.tiers[0][0]) { p.moq = p.tiers[0][0]; s.fixes.push(`${p.sku} MOQ aligned with the first tier`); }
      const min = p.tiers[p.tiers.length - 1][1];
      const f = num(s.floor[p.sku]);
      if (!f || f > min) { s.floor[p.sku] = +(min * 0.94).toFixed(2); s.fixes.push(`${p.sku} floor price ${f ? 'above the lowest tier' : 'missing'}, set to 94% of the lowest tier`); }
      if (c && (p.tiers[0][1] > c.price[1] * 1.8 || min < c.price[0] * 0.4)) s.flags.push(`${p.sku} price ${p.tiers[0][1]}–${min} exceeds ${c.zh}common range of ${c.price.join('–')}`);
      p.lead_days = num(p.lead_days) || null; p.sample_fee = num(p.sample_fee); p.sample_days = num(p.sample_days) || null;
    }
  } else if (!Array.isArray(s.services) || !s.services.length) s.flags.push('service provider has no service items');
  report.sellers.fixes += s.fixes.length;
  if (s.flags.length) report.sellers.flags.push({ id: s.id, name: s.short, flags: s.flags });
}
const names = new Map();
for (const b of buyers) {
  b.flags = [];
  if (b.company?.name && !/simulated/.test(b.company.name)) b.company.name += '(simulated)';
  const nm = b.person?.name;
  if (nm && names.has(nm)) b.flags.push(`and ${names.get(nm)} duplicate name`); else if (nm) names.set(nm, b.id);
  for (const k of ['person', 'need', 'opening']) if (!b[k]) b.flags.push('missing ' + k);
  if (!b.hidden?.length) b.flags.push('no hidden information');
  if (b.flags.length) report.buyers.flags.push({ id: b.id, flags: b.flags });
}

const count = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
report.sellers.by_category = count(sellers, s => s.kind === 'service' ? 'Service:' + s.service_zh : s.category_zh);
report.sellers.by_type = count(sellers, s => s.kind === 'service' ? 'Service provider' : /trading/.test(s.type) ? 'trading company' : /industry and trade/.test(s.type) ? 'integrated industry and trade' : 'Factory');
report.sellers.by_country = count(sellers, s => s.country);
report.sellers.by_city = count(sellers, s => s.city);
report.sellers.by_quirk = count(sellers, s => s.quirk);
report.buyers.by_type = count(buyers, b => b.type_zh);
report.buyers.by_country = count(buyers, b => b.country);
report.buyers.by_lang = count(buyers, b => b.lang);
report.buyers.by_role = count(buyers, b => b.role);
report.buyers.by_twist = count(buyers, b => b.twist);
report.buyers.by_category = count(buyers, b => (CAT[b.category] || {}).zh || b.category);

// specification packs and development capabilities: count what is missing and what has expired, then produce a distribution by form × stage
const packs = load('packs.json'), caps = load('caps.json');
if (!Array.isArray(packs)) {
  const miss = buyers.filter(b => !packs[b.id]).map(b => b.id), stale = buyers.filter(b => packs[b.id] && packs[b.id].hash !== packHash(b)).map(b => b.id);
  const src = {}; let items = 0;
  for (const b of buyers) { const p = packs[b.id]; if (!p) continue; for (const s of p.complete) for (const i of s.items) { src[i.src] = (src[i.src] || 0) + 1; items++; } }
  report.packs = { have: buyers.length - miss.length, miss, stale, by_form: count(buyers.filter(b => packs[b.id]), b => FORMS[packs[b.id].form]?.zh), by_stage: count(buyers.filter(b => packs[b.id]), b => packs[b.id].stage), src, avg_items: Math.round(items / Math.max(1, buyers.length - miss.length)) };
}
if (!Array.isArray(caps)) report.caps = { have: sellers.filter(s => caps[s.id]).length, miss: sellers.filter(s => !caps[s.id]).map(s => s.id) };
fs.writeFileSync(path.join(HERE, 'forms.json'), JSON.stringify({ sources: SOURCES, stages: STAGES, forms: Object.fromEntries(Object.entries(FORMS).map(([k, f]) => [k, { zh: f.zh, what: f.what, secs: f.secs }])) }, null, 1));
fs.writeFileSync(path.join(HERE, 'sellers.json'), JSON.stringify(sellers, null, 1));
fs.writeFileSync(path.join(HERE, 'buyers.json'), JSON.stringify(buyers, null, 1));
fs.writeFileSync(path.join(HERE, 'report.json'), JSON.stringify(report, null, 1));
console.log(`supplier ${sellers.length}: fixed ${report.sellers.fixes} issues, flagged ${report.sellers.flags.length} supplier(s)`);
for (const f of report.sellers.flags.slice(0, 15)) console.log('  ', f.id, f.name, f.flags.join(';'));
console.log(`buyer ${buyers.length}: flagged ${report.buyers.flags.length} items`);
for (const f of report.buyers.flags.slice(0, 10)) console.log('  ', f.id, f.flags.join(';'));
console.log('Buyer type:', JSON.stringify(report.buyers.by_type));
console.log('Buyer country:', JSON.stringify(report.buyers.by_country));
if (report.packs) console.log(`Spec pack ${report.packs.have}/${buyers.length}(missing ${report.packs.miss.length}, expired ${report.packs.stale.length}, avg ${report.packs.avg_items}  items)`, JSON.stringify(report.packs.by_form), JSON.stringify(report.packs.by_stage), JSON.stringify(report.packs.src));
if (report.caps) console.log(`Development capability ${report.caps.have}/${sellers.length}`);
console.log('Supplier type:', JSON.stringify(report.sellers.by_type), 'Country:', JSON.stringify(report.sellers.by_country));
