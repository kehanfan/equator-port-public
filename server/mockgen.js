// Generate test merchants (12-02: "when they test they may need more mockups: add a few buttons so they can generate specific kinds of merchants to test with")
//   Choose: factory / trading company / design house / service provider (inspection, freight...), category, how many (1-5), temperament (easy, tough, big factory, small factory, likely to decline...), city, extra notes
//   With a project open, price lists follow that project (product, specs, quantities match); once added to the network the chat says so and your agent is woken to search again
//   Names always end in "(test)"; the profile format is the same as server/network.json (price tiers, floor price, negotiation limits, sampling, visits, temperament) and the other side's agent plays it
import { one, all, run, now, rid, J, S, need } from './db.js';
import { project, say, party } from './store.js';
import { complete, offline } from './llm.js';
import { TEMPLATES } from './templates.js';
import { SERVICE_NAME } from './network.js';

export const MOCK_TYPES = { factory: 'Factory', trader: 'Trading company', solution: 'Design house (delivers the finished product with a factory)', service: 'Service provider' };
export const MOCK_TRAITS = {
  easy: 'Easy to deal with: gives bigger discounts, floor price far below the quote', tough: 'Tough: hardly any discount, floor price close to the quote', big: 'Big factory: high MOQ, formal RFQs only', small: 'Small factory: takes small orders, low MOQ',
  high: 'Quotes on the high side', low: 'Quotes on the low side', slow_lead: 'Long lead times', partial: 'Does only some of the process steps; the rest must be sourced elsewhere', decline: 'Usually declines (cannot make it / quantity too small)',
  slow_reply: 'Replies slowly, needs chasing', english: 'Communicates in English', vague: 'Vague quotes; details only after follow-up questions',
};
const SVC = Object.keys(SERVICE_NAME).filter(k => !['sample', 'expert'].includes(k));
const num = (x, d) => (Number.isFinite(Number(x)) ? Number(x) : d);
const clampTiers = (t) => (Array.isArray(t) ? t : []).map(x => [Math.max(1, Math.round(num(x?.[0], 0))), +num(x?.[1], 0).toFixed(2)]).filter(x => x[0] > 0 && x[1] > 0).sort((a, b) => a[0] - b[0]);

function brief(pj) {
  if (!pj) return null;
  const f = (k) => pj.fields?.[k]?.value || '';
  return { title: pj.title || '', category: pj.category || '', product: f('product'), quantity: f('quantity'), market: f('market'), specs: Object.values(pj.fields || {}).filter(x => x.value && !x.private).slice(0, 30).map(x => `${x.label}: ${x.value}`).join('; ').slice(0, 1500), lines: (pj.lines || []).map(l => l.title).slice(0, 5) };
}

// Without a model (local test) build from the template; the flow still works
function fallback(o, i) {
  const cat = o.category || 'general', catName = TEMPLATES[cat]?.name || 'General';
  const city = o.city || ['Dongguan', 'Ningbo', 'Yiwu', 'Shenzhen', 'Suzhou'][i % 5];
  if (o.type === 'service') {
    const sv = SVC.includes(o.service) ? o.service : 'inspection';
    return { kind: 'service', name: `${city} ${SERVICE_NAME[sv]} service ${i + 1} (test)`, short: `${city} ${SERVICE_NAME[sv]} ${i + 1} (test)`, city, services: [sv], profile: { type: 'Third-party service provider', cities: [city], rates: { [sv]: { per: 'job', price: 200 + i * 60, days: 3, note: 'Test data' } } } };
  }
  const base = 3 + i * 1.5, prod = o.product || catName;
  return { kind: 'factory', name: `${city} ${['Sunrise', 'Hengda', 'Jinhui', 'Yongsheng', 'Huamei'][i % 5]} ${catName} Co. ${i + 1} (test)`, short: `${city} Test ${i + 1}`, city, categories: [cat],
    profile: { type: o.type === 'trader' ? 'Trading company' : o.type === 'solution' ? 'Design house' : 'Factory', business: `${prod}, OEM / ODM`, intro: 'Test merchant generated from the template.', certs: ['BSCI'],
      catalog: [{ sku: `MK-${i + 1}`, name: prod, spec: {}, moq: 300, tiers: [[300, +base.toFixed(2)], [1000, +(base * 0.92).toFixed(2)], [3000, +(base * 0.86).toFixed(2)]], lead_days: 25, currency: 'USD' }] } };
}

const SYS = `You are creating test merchants for Equator's test network. Create N Chinese factories or service providers as requested. Profiles should look real (company name, city, main business, certifications and prices all plausible), but every name ends with "(test)" and the address says "Test Industrial Park". Write everything in English (company and person names in Hanyu Pinyin).
Output JSON only: {"parties":[...]}. Each one follows the examples below exactly (do not change any field name):
Factory / trading company / design house: {"kind":"factory","name":"... Co., Ltd. (test)","short":"short name","city":"city","categories":["category id"],"profile":{"type":"Factory|Trading company|Design house","business":"main business in one line","intro":"two or three lines: year founded, capacity, main customers","certs":["..."],"address":"... Test Industrial Park ...","catalog":[{"sku":"...","name":"...","spec":{"key spec":"value"},"moq":MOQ,"tiers":[[quantity,USD unit price],... ascending],"lead_days":days,"currency":"USD","certs":["..."]}],"floor":{"sku":floor price (below the lowest tier)},"authority":{"discount_max_pct":max discount %,"payment":["30% deposit, 70% against B/L copy"],"incoterms":["FOB port"],"lead_min_days":shortest lead time,"notes":["..."]},"samples":{"free_per_model":0,"fee_per_model":sample fee USD,"days":days,"logo_ok":true},"visits":{"weekdays":[1,3,5],"slots":[{"start":"10:00","end":"12:00"}],"host":"... (test)","languages":["English"],"fee":"free"},"persona":{"contact":{"name":"... (test)","title":"Sales manager","style":"how they talk"},"quirk":"quirk","negotiation":"negotiation style","response_time":"how fast they reply","weaknesses":["weak spots"]},"caps":{"cannot":["what they cannot do"]}}}
Service provider: {"kind":"service","name":"... (test)","short":"... (test)","city":"city or nationwide","services":["service id"],"profile":{"type":"Third-party service provider","cities":["..."],"rates":{"service id":{"per":"man-day|shipment|job","price":USD price,"days":days,"note":"what is included"}},"cancel":"cancellation rule","persona":{"contact":{"name":"... (test)","title":"...","style":"..."},"negotiation":"...","response_time":"..."}}}
Prices follow the project given to you (product, specs and quantities match) at realistic Chinese export levels. The requested temperament must show in the numbers (discount, floor price, MOQ, lead time, what they cannot do) and in the persona.`;

export async function makeMockSellers(user, b = {}) {
  const type = MOCK_TYPES[b.type] ? b.type : 'factory';
  const count = Math.max(1, Math.min(5, Math.round(num(b.count, 2))));
  const traits = (Array.isArray(b.traits) ? b.traits : []).filter(t => MOCK_TRAITS[t]).slice(0, 5);
  const pj = /^pj_\w+$/.test(String(b.project_id || '')) ? project(b.project_id) : null;
  if (b.project_id) need(pj && pj.user_id === user.id, 'no_project', 'No such project', 404);
  const category = TEMPLATES[b.category] ? b.category : (pj?.category && TEMPLATES[pj.category] ? pj.category : 'general');
  const service = SVC.includes(b.service) ? b.service : 'inspection';
  const o = { type, category, service, city: String(b.city || '').slice(0, 20), product: pj?.fields?.product?.value || '' };
  let list = [];
  // The model sometimes returns only one: ask again if short (at most two rounds), then fill from the template
  for (let round = 0; round < 2 && !offline() && list.length < count; round++) {
    const want = count - list.length;
    try {
      const ask = { count: want, rule: `Exactly ${want} entries in parties, all with different names${list.length ? ', none named like these: ' + list.map(x => x.name).join(', ') : ''}`, type: type === 'service' ? `Service provider: ${SERVICE_NAME[service]} (service id ${service})` : `${MOCK_TYPES[type]}, category id ${category} (${TEMPLATES[category].name})`, temperament: traits.map(t => MOCK_TRAITS[t]), city: o.city || 'Pick from this category\'s industrial cluster', note: String(b.note || '').slice(0, 300), project: brief(pj) };
      const r = await complete({ who: 'brain', model: 'brain', json: true, temperature: 0.7, maxTokens: 12000, timeout: 120000, messages: [{ role: 'system', content: SYS }, { role: 'user', content: JSON.stringify(ask) }] });
      const txt = String(r?.content ?? r?.choices?.[0]?.message?.content ?? '');   // complete() returns the message itself
      let j; try { j = JSON.parse(txt); } catch { j = JSON.parse((txt.match(/[\[{][\s\S]*[\]}]/) || ['{}'])[0]); }
      // The model does not always reply {"parties":[...]}: an array, renamed keys, or a single entry are all accepted
      const got = (Array.isArray(j) ? j : j.parties || Object.values(j).find(v => Array.isArray(v) && v.some(x => x && typeof x === 'object')) || (j.kind || j.name ? [j] : [])).filter(x => x && typeof x === 'object');
      if (!got.length) console.error('[mockgen] model reply not in the expected format: ', txt.slice(0, 300));
      list.push(...got.slice(0, want));
    } catch (e) { console.error('[mockgen]', e.message); break; }
  }
  while (list.length < count) list.push(fallback(o, list.length));
  const made = [];
  list.forEach((d, i) => {
    const kind = type === 'service' ? 'service' : 'factory';
    const pr = { ...(d.profile || {}) };
    let name = String(d.name || '').trim() || fallback(o, i).name; if (!/\(test\)|TEST/i.test(name)) name += ' (test)';
    let short = String(d.short || '').trim() || name.replace(/Co\.,? Ltd\.?|\(test\)/g, '').slice(0, 8);
    if (kind === 'factory') {
      pr.type = type === 'trader' ? 'Trading company' : type === 'solution' ? 'Design house' : (pr.type || 'Factory');
      pr.catalog = (pr.catalog || []).map((c, k) => ({ sku: String(c.sku || `MK${i}${k}`).slice(0, 24), name: String(c.name || o.product || 'Product').slice(0, 60), spec: typeof c.spec === 'object' && c.spec ? c.spec : {}, moq: Math.max(1, Math.round(num(c.moq, 500))), tiers: clampTiers(c.tiers), lead_days: Math.max(3, Math.round(num(c.lead_days, 25))), currency: 'USD', certs: c.certs || [] })).filter(c => c.tiers.length).slice(0, 4);
      if (!pr.catalog.length) pr.catalog = fallback(o, i).profile.catalog;
      // Temperament turned into numbers (the model is not trusted blindly)
      const low = (c) => c.tiers[c.tiers.length - 1][1];
      const mul = (f) => pr.catalog.forEach(c => { c.tiers = c.tiers.map(([q, v]) => [q, +(v * f).toFixed(2)]); });
      if (traits.includes('high')) mul(1.25); if (traits.includes('low')) mul(0.82);
      if (traits.includes('big')) pr.catalog.forEach(c => { c.moq = Math.max(c.moq, 3000); if (c.tiers[0][0] < c.moq) c.tiers[0][0] = c.moq; c.tiers = c.tiers.filter(([q]) => q >= c.moq); if (!c.tiers.length) c.tiers = [[c.moq, low(c)]]; });
      if (traits.includes('small')) pr.catalog.forEach(c => { c.moq = Math.min(c.moq, 100); c.tiers = [[c.moq, +(c.tiers[0][1] * 1.15).toFixed(2)], ...c.tiers.filter(([q]) => q > c.moq)]; });
      if (traits.includes('slow_lead')) pr.catalog.forEach(c => { c.lead_days = Math.max(c.lead_days, 55); });
      pr.authority = { discount_max_pct: 5, payment: ['30% deposit, 70% against B/L copy'], incoterms: ['FOB'], lead_min_days: Math.min(...pr.catalog.map(c => c.lead_days)), notes: [], ...(pr.authority || {}) };
      const fl = traits.includes('easy') ? 0.85 : traits.includes('tough') ? 0.99 : 0.93;
      pr.floor = Object.fromEntries(pr.catalog.map(c => [c.sku, Math.min(num(pr.floor?.[c.sku], Infinity), +(low(c) * fl).toFixed(2))]));
      if (traits.includes('easy')) pr.authority.discount_max_pct = 12; if (traits.includes('tough')) pr.authority.discount_max_pct = 1;
      if (traits.includes('big')) { pr.min_score = 70; pr.accept_rough = false; }
      pr.caps = { ...(pr.caps || {}) };
      if (traits.includes('partial')) pr.caps.cannot = [...new Set([...(pr.caps.cannot || []), 'Does only some of the process steps: the rest (for example packaging, electronics, certification) must be sourced by the buyer'])];
      if (traits.includes('decline')) pr.caps.cannot = [...new Set([...(pr.caps.cannot || []), 'Declines orders that are too small or off-category outright, and says why'])];
      pr.samples = pr.samples || { free_per_model: 0, fee_per_model: 30, days: 7, logo_ok: true };
    }
    pr.persona = { ...(pr.persona || {}) };
    if (traits.includes('slow_reply')) pr.persona.response_time = 'Replies slowly, one or two days later, needs chasing';
    if (traits.includes('vague')) pr.persona.quirk = [pr.persona.quirk, 'Gives a rough price first without saying whether packaging and freight are included; details only after follow-up'].filter(Boolean).join('; ');
    if (traits.includes('tough')) pr.persona.negotiation = 'Hardly any discount; stresses quality and lead time';
    if (traits.includes('easy')) pr.persona.negotiation = 'Easy to deal with; discounts for volume, happy to sample first';
    pr.mock = { by: user.id, at: now(), type, traits, note: String(b.note || '').slice(0, 300), project_id: pj?.id || '' };
    const id = 'pt_mk' + rid('x').slice(2);
    const services = kind === 'service' ? [service] : ['sample', 'vvisit', 'visit_slot'];
    run('INSERT INTO parties(id,kind,name,short,city,country,lang,categories,services,profile,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      id, kind, name.slice(0, 90), short.slice(0, 30), String(d.city || o.city || 'Dongguan').slice(0, 20), 'China', 'en', S(kind === 'factory' ? [category] : []), S(services), S(pr), now());
    made.push({ id, name: name.slice(0, 60), short, kind, type, city: d.city || o.city, category: kind === 'factory' ? category : '', service: kind === 'service' ? service : '', traits, catalog: (pr.catalog || []).map(c => `${c.name}: MOQ ${c.moq}, ${c.tiers.map(([q, v]) => `${q}+ $${v}`).join(' / ')}`).slice(0, 2), rates: kind === 'service' ? pr.rates : undefined });
  });
  return { made, project_id: pj?.id || '' };
}
export const mockList = (user) => all(`SELECT id, kind, name, short, city, categories, services, profile, created_at FROM parties WHERE id LIKE 'pt_mk%' ORDER BY created_at DESC LIMIT 60`)
  .map(p => { const pr = J(p.profile, {}); return { id: p.id, kind: p.kind, name: p.name, short: p.short, city: p.city, type: pr.mock?.type, traits: pr.mock?.traits || [], mine: pr.mock?.by === user.id, created_at: p.created_at, category: J(p.categories, [])[0] || '', service: J(p.services, [])[0] || '' }; });
