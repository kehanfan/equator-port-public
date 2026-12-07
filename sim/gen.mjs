#!/usr/bin/env node
// Generate simulated sellers and buyers: the skeleton (distribution) comes from slots.mjs, and Tongyi Qianwen fills in the details within realistic market ranges.
//   node --no-warnings sim/gen.mjs sellers     generate 200 sellers → sim/sellers.json (existing ones are skipped; if it breaks, it can resume)
//   node --no-warnings sim/gen.mjs buyers      generate 200 buyers → sim/buyers.json
//   optional: --batch 5 --par 8 --force
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.env.AGENT_DATA = process.env.AGENT_DATA || path.join(HERE, '.gen-data');
const { complete } = await import(path.join(HERE, '..', 'server', 'llm.js'));
const S = await import(path.join(HERE, 'slots.mjs'));

const args = process.argv.slice(2);
const what = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const BATCH = Number(opt('batch', 5)), PAR = Number(opt('par', 8)), FORCE = args.includes('--force');
const OUT = path.join(HERE, what + '.json');

// ───────── skeleton ─────────
const langOf = (country) => ({ Türkiye: 'Turkish + English', Vietnam: 'Vietnamese + English', Bangladesh: 'Bengali + English', India: 'English + Hindi' }[country] || null);
function sellerSlots() {
  const out = [];
  S.CATEGORIES.forEach((c, ci) => {
    for (let i = 0; i < 7; i++) {
      const [city, prov] = c.cities[i];
      const overseas = langOf(prov);
      const type = overseas ? (i % 2 ? 'trading company' : 'Factory') : S.SELLER_TYPES[i];
      out.push({
        id: 's' + String(ci * 7 + i + 1).padStart(3, '0'), kind: 'factory', category: c.key, category_zh: c.zh,
        city, region: prov, country: overseas ? prov : 'China', type, size: type === 'trading company' ? 'trading company (5–30 people)' : S.SELLER_SIZES[i],
        strength: S.STRENGTHS[(ci * 7 + i) % S.STRENGTHS.length], quirk: S.QUIRKS[(ci * 3 + i * 5) % S.QUIRKS.length], style: S.STYLES[(ci + i * 3) % S.STYLES.length],
        languages: overseas || (i === 5 && /exporting to Central Asia/.test(S.STRENGTHS[(ci * 7 + i) % S.STRENGTHS.length]) ? 'Chinese + Russian' : i % 3 === 0 ? 'Chinese + English' : 'Chinese (English via translation software)'),
        grounding: { skus: c.skus, price_usd: c.price, moq: c.moq, lead_days: c.lead, sample_fee_usd: c.sample, certs: c.certs, notes: c.notes },
      });
    }
  });
  S.SERVICES.forEach(([kind, zh, city], i) => out.push({
    id: 'v' + String(i + 1).padStart(2, '0'), kind: 'service', service: kind, service_zh: zh, city, country: /^[A-Z]/.test(city) ? { 'Los Angeles': 'United States', Duisburg: 'Germany', Almaty: 'Kazakhstan' }[city] : 'China',
    type: kind === 'expert' || kind === 'design' ? 'studio / Individual' : 'service company', quirk: S.QUIRKS[(i * 7) % S.QUIRKS.length], style: S.STYLES[i % S.STYLES.length],
  }));
  return out;
}

function buyerSlots() {
  const r = S.rng(20261130);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const deck = S.spread(S.MARKETS, 200).sort(() => r() - 0.5);
  const find = (name) => S.MARKETS.find(m => m[0] === name);
  const out = [];
  let k = 0;
  for (const t of S.BUYER_TYPES) {
    const roles = [];
    for (const [role, n, rc, rm] of t.roles) for (let i = 0; i < n; i++) roles.push([role, rc, rm]);
    let jt = 0; const jr = {};
    roles.forEach(([role, rc, rm], i) => {
      let m;
      if (/Central Asia|Caucasus/.test(role)) m = find(['Kazakhstan', 'Georgia', 'Uzbekistan', 'Kazakhstan'][i % 4]);
      else if (/Amazon/.test(role)) m = find(['United States', 'United States', 'United Kingdom', 'Germany', 'Japan', 'United States'][i % 6]);
      else if (/Kickstarter/.test(role)) m = find(['United States', 'United Kingdom', 'Australia'][i % 3]);
      else if (/AI sourcing|My own sourcing agent/.test(role)) m = find(['United States', 'Germany', 'Singapore', 'United Arab Emirates', 'United Kingdom'][i % 5]);
      else m = deck.pop() || pick(S.MARKETS);
      const cities = m[1].split(' / ');
      const id = 'b' + String(++k).padStart(3, '0');
      const category = !t.rotate ? t.cats[(i * 5 + k) % t.cats.length] : rc ? rc[(jr[role] = (jr[role] ?? -1) + 1) % rc.length] : t.cats[jt++ % t.cats.length];
      const mats = rm || t.mats;
      out.push({
        id, type: t.key, type_zh: t.zh, role, country: m[0], city: cities[i % cities.length], lang: m[2],
        category, materials: [mats[i % mats.length], ...(r() < 0.45 ? [mats[(i + 2) % mats.length]] : [])],
        twist: S.TWISTS[(k * 7) % S.TWISTS.length], experience: S.EXPERIENCE[Math.floor(r() * S.EXPERIENCE.length)], persona: S.PERSONAS[Math.floor(r() * S.PERSONAS.length)],
      });
    });
  }
  return out;
}

// ───────── Prompt ─────────
const SELLER_SYS = `You are testing a cross-border B2B sourcing platform and generating realistic simulated supplier profiles.
Rules:
- Company and person names must be entirely fictional: no real companies, brands, or people. Chinese legal names follow the format ‘city + trade name + industry + Co., Ltd. (simulated)’; make up the trade name and avoid clashing with well-known companies. English names must be fictional as well.
- Everything else must reflect the real market as of 2026: industrial clusters, processes and equipment, materials, price tiers (USD FOB, lower unit price at higher quantities), MOQ, lead time, sampling fees and days, certifications, payment terms, Incoterms, and factory visit hours. Use the grounding given in the skeleton as the scope; do not go off the rails.
- The type, scale, strengths, flaws, negotiation style, and language given in the skeleton must all be reflected in the profile (flaws must be specific and realistic, e.g., slow replies, expired certificates, a trading company posing as a factory).
- Do not name real big-brand clients (you can say ‘we have done orders for European and American supermarket chains’).
Output only a JSON array, in skeleton order, one object per item:
{"id","name","short","en_name","city","region","country","type","founded","staff","capacity","export_share","main_markets":[],"certs":[{"name","note"}],
 "contact":{"name","title","age","languages":[],"style"},
 "intro":"2–3 sentences, like an Alibaba store description but more down-to-earth",
 "products":[{"sku","name","spec":{},"material","moq","tiers":[[Quantity, unit price],...3–4 tiers],"lead_days","sample_fee","sample_days","custom":"What can be customized","certs":[]}] 2–4 items,
 "floor":{"sku":Floor price},"payment":[],"incoterms":[],
 "sample_policy","visit_policy","strengths":[],"weaknesses":[],"negotiation","response_time","red_flags":[],"test_notes":"What this supplier is good for testing on the platform"}
service provider (kind=service) uses the same company / contact fields, replace products with "services":[{"name","price","unit","days","covers","cancel"}]without floor.`;

const BUYER_SYS = `You are testing a cross-border B2B sourcing platform, generating realistic simulated buyer profiles. Each buyer will be role-played by another AI to converse with the platform’s sourcing agents, so write them as a specific real person.
Rules:
- All names and company names must be fictional (not real people, companies, influencer accounts, or brands); names should fit the country and culture.
- Everything else should be realistic: the actual business scale of this type of role in that country, sales channels, budget, level of familiarity with sourcing from China, compliance requirements (what certifications are needed for where the goods are sold), and way of speaking.
- The type, role, category, materials brought, twist, experience, and personality from the skeleton must all be realized. The brief must be specific (product, specs, quantity, target price, delivery time, delivery destination), and the numbers should sound like something a real person would say (they can be unrealistic, but must fit the twist).
- The opening is the first message they type in the chat box: in their own language (lang: en English, de German, fr French, es Spanish, pt Portuguese, it Italian, ru Russian, ja Japanese, ko Korean, zh Chinese), colloquial, like a real person, possibly with typos, possibly very short, possibly saying a lot at once.
- hidden is what they know but only say when asked (their real budget ceiling, past pitfalls, what they truly care about, hidden constraints).
Output only a JSON array, in skeleton order, one object per item:
{"id","person":{"name","age","gender","title","languages":[],"style"},"company":{"name","kind":"Individual / small team / Company","size","channels":[],"about"},
 "need":{"product","details":[],"quantity","target_price","budget_total","deadline","ship_to","incoterm","compliance":[]},
 "materials":[{"kind","desc"}],"opening","hidden":[],"decision","pain_points":[],"tests":[],"expected_friction"}
tests pick 3–6 from these: complete the brief, read materials, multilingual, find someone, compare prices, negotiate, decide, escrow, sampling, factory visit, inspection, testing, freight forwarder, overseas warehouse, reorder, switch factory, agent integration, handle multiple projects, presale, IP risk, reconciliation, chase progress.`;

// ───────── run ─────────
function parseArray(raw) {
  const s = String(raw || '').replace(/```(?:json)?/g, '');
  const i = s.indexOf('['), j = s.lastIndexOf(']');
  if (i < 0 || j <= i) throw new Error('no array');
  return JSON.parse(s.slice(i, j + 1));
}

async function genBatch(sys, slots) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const taken = TAKEN.size ? '\n\nThese names are already taken — do not use them (and do not use same-name variants):' + [...TAKEN].join(', ') : '';
      const m = await complete({ who: 'sim', messages: [{ role: 'system', content: sys }, { role: 'user', content: 'skeleton (JSON):\n' + JSON.stringify(slots) + taken + '\n\nGenerate per the rules; output only a JSON array.' }], temperature: 0.85, timeout: 240000 });
      const arr = parseArray(m.content);
      const byId = Object.fromEntries(arr.map(x => [x.id, x]));
      const out = slots.map(s => byId[s.id] ? { ...s, ...byId[s.id], slot: s } : null).filter(Boolean);
      if (out.length < slots.length) throw new Error(`only replied ${out.length}/${slots.length}`);
      return out;
    } catch (e) { console.error(`  Retry ${slots[0].id}…(${e.message.slice(0, 80)})`); }
  }
  return [];
}

const slots = what === 'sellers' ? sellerSlots() : what === 'buyers' ? buyerSlots() : null;
if (!slots) { console.log('usage: node sim/gen.mjs sellers|buyers'); process.exit(1); }
let have = !FORCE && fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : [];
// --redo idea,know_who: redo these types in bulk; the buyer will also redo the later one of duplicate names, and redo skeletons whose category does not match the record.
const REDO = (opt('redo', '') || '').split(',').filter(Boolean);
if (what === 'buyers' && have.length) {
  const bySlot = Object.fromEntries(slots.map(s => [s.id, s]));
  const seen = new Set();
  have = have.filter(x => {
    const nm = x.person?.name;
    const keep = !REDO.includes(x.type) && bySlot[x.id]?.category === x.category && !(nm && seen.has(nm));
    if (keep && nm) seen.add(nm);
    return keep;
  });
}
const TAKEN = new Set(have.map(x => x.person?.name || x.contact?.name).filter(Boolean));
const done = new Set(have.map(x => x.id));
const todo = slots.filter(s => !done.has(s.id)).slice(0, Number(opt('limit', 1e9)));
if (args.includes('--dry')) {
  const c = {}; for (const x of todo) c[x.type || x.category] = (c[x.type || x.category] || 0) + 1;
  console.log(`to redo ${todo.length}:`, JSON.stringify(c));
  if (what === 'buyers') { const cc = {}; for (const x of slots) if (REDO.includes(x.type)) cc[x.type + ':' + x.category] = (cc[x.type + ':' + x.category] || 0) + 1; console.log(JSON.stringify(cc)); }
  process.exit(0);
}
const batches = [];
for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
console.log(`${what}total ${slots.length}existing ${have.length}to generate ${todo.length}(${batches.length} batches, concurrency ${PAR})`);
const results = [...have];
const t0 = Date.now();
let next = 0;
await Promise.all(Array.from({ length: PAR }, async () => {
  while (next < batches.length) {
    const b = batches[next++];
    const got = await genBatch(what === 'sellers' ? SELLER_SYS : BUYER_SYS, b);
    for (const g of got) { const nm = g.person?.name || g.contact?.name; if (nm) TAKEN.add(nm); }
    results.push(...got);
    fs.writeFileSync(OUT, JSON.stringify(results.sort((a, c) => a.id.localeCompare(c.id)), null, 1));
    console.log(`  ${b[0].id}–${b[b.length - 1].id} ${got.length ? 'done' : 'failed'}(${results.length}/${slots.length}, ${Math.round((Date.now() - t0) / 1000)}s)`);
  }
}));
console.log(`done: ${results.length}/${slots.length} → ${OUT}`);
