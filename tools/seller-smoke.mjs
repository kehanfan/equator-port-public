// Seller smoke test (in process, no model calls): seven sign-up steps -> live in the network -> a buyer sends an RFQ -> the seller's own agent quotes through the API (floor price enforced) -> the owner takes over -> free allowance used up goes to the owner -> escrow release minus the fee -> hosted with own AI -> pause
//   node --no-warnings tools/seller-smoke.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.AGENT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'eqa-seller-'));
process.env.AGENT_NO_LLM = '1'; process.env.AGENT_NO_FX = '1'; process.env.AGENT_VAULT_KEY = 'seller-smoke'; process.env.AGENT_GATHER_MS = '600000';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let step = 0, failed = 0;
const ok = (c, what, extra = '') => { step++; if (c) console.log(`✓ ${step}. ${what}`); else { failed++; console.log(`✗ ${step}. ${what} ${extra}`); } };

const { run, one, now } = await import('../server/db.js');
const { SELLER_ROUTES, sellerView, sellerHold } = await import('../server/sellers.js');
const acc = await import('../server/accounts.js');
const { search, publicCard } = await import('../server/network.js');
const store = await import('../server/store.js');
const engine = await import('../server/engine.js');
const R = SELLER_ROUTES(async (req) => req.body, { wakeBuyer: engine.wakeBuyer });
const call = async (m, p, { uid = 'u_s', body, raw, headers = {} } = {}) => {
  const r = R.find(([mm, re]) => mm === m && re.test(p)); const params = p.match(r[1]).slice(1);
  const req = raw ? Object.assign(Readable.from([raw]), { headers }) : { body, headers };
  try { return await r[2](req, new URL('http://x' + p), { id: uid }, params); } catch (e) { return { err: e.code || e.message, msg: e.message }; }
};
for (const [id, name] of [['u_s', 'Owner SELL'], ['u_b', 'Owner BUY']]) run('INSERT INTO users(id,name,created_at) VALUES(?,?,?)', id, name, now());

try {
  // 1 Company
  // A blank 1x1 PNG: nothing readable on it, so the owner types the fields in (the label rules for real licenses are covered in tools/unit.mjs)
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  let r = await call('POST', '/api/seller/license', { raw: PNG, headers: { 'x-name': encodeURIComponent('license.png') } });
  ok(r.read && !r.err && !r.seller.license?.confirmed, 'Upload the business license: read on device (with nothing readable, the owner fills the fields in)', JSON.stringify(r).slice(0, 200));
  r = await call('POST', '/api/seller/license/confirm', { body: { legal_name: 'Yongkang Chengchuan Cups Co., Ltd. (test)', license_no: '91330784MA2ABCDE1X', reg_address: 'No. 1 Test Road, Yongkang, Zhejiang', legal_rep: 'Chen Chengchuan (test)', kind: 'factory', city: 'Yongkang' } });
  ok(r.steps?.[0].done && r.account.kind === 'enterprise' && r.account.org.includes('Chengchuan'), 'The owner checks and confirms: sellers can only be companies, and the account identity switches to this company');
  // 2 Verification
  ok((await call('POST', '/api/seller/kyb', { body: { rep_id: '330784199001011234', ubo: [] } })).err === 'need_ubo', 'Verification needs the beneficial owners');
  r = await call('POST', '/api/seller/kyb', { body: { rep_id: '330784199001011234', ubo: [{ name: 'Chen Chengchuan (test)', pct: 80 }] } });
  ok(r.kyb?.status === 'approved' && r.kyb.rep_id_tail === '1234' && !JSON.stringify(r).includes('330784199001011234'), 'Verified (one-tap demo); only the last digits of the representative\'s ID are kept');
  // 3 Your agent: your own agent, which gets an API key (shown once)
  r = await call('POST', '/api/seller/agent', { body: { mode: 'own_agent' } });
  const KEY = r.key;
  ok(KEY?.startsWith('eqs_') && r.seller.api_key_tail === KEY.slice(-4) && !JSON.stringify(r.seller).includes(KEY), 'Choose "your own agent": the API key is shown once, then only its last digits');
  ok((await call('POST', '/api/seller/agent', { body: { mode: 'hosted_byo' } })).err === 'byo_not_ready', '"Hosted with your own AI" needs your own AI connected first');
  // 4 Listing
  r = await call('POST', '/api/seller/profile', { body: { short: 'Chengchuan Cups', city: 'Yongkang', type: 'factory', business: '304 stainless steel vacuum flasks', categories: ['vacuum_flask'], certs: ['LFGB'],
    catalog: [{ sku: 'CC-500', name: '500ml straight vacuum flask', spec: '304 inner and outer walls, keeps hot 12 hours', moq: 1000, tiers: [[3000, 3.7], [1000, 3.9]], lead_days: 30 }],
    samples: { free_per_model: 2, days: 5, logo_ok: true }, visits: { weekdays: [1, 3], slots: [{ start: '10:00', end: '12:00' }], host: 'Manager Chen' } } });
  ok(r.steps?.[3].done && r.profile.catalog[0].tiers[0][0] === 1000, 'Listing: products, tiered prices (sorted by quantity automatically), sampling, factory visits');
  // 5 Negotiation limits
  ok((await call('POST', '/api/seller/bounds', { body: { floor: { 'CC-500': 4.2 }, payment: ['30% deposit, 70% before shipment'] } })).err === 'floor_high', 'The floor price cannot be above the lowest list tier');
  r = await call('POST', '/api/seller/bounds', { body: { floor: { 'CC-500': 3.5 }, discount_max_pct: 5, payment: ['30% deposit, 70% before shipment'], incoterms: ['FOB'], lead_min_days: 25 } });
  ok(r.steps?.[4].done, 'Negotiation limits: floor price, at most 5% off, payment terms, Incoterm, shortest lead time');
  // Cannot go live with two steps missing
  r = await call('POST', '/api/seller/live', { body: { on: true } });
  ok(r.err === 'not_ready' && /Plan/.test(r.msg) && /Receiving account/.test(r.msg), 'Cannot go live without a plan and a receiving account (and it says what is missing)', r.msg);
  // 6 Plan, 7 Receiving account
  r = await call('POST', '/api/seller/plan', { body: { plan: 's_free' } });
  ok(r.seller?.plan === 's_free' && r.seller.fee_pct === 3, 'Free plan: 3% transaction fee');
  ok((await call('POST', '/api/seller/payout', { body: { bank: 'Yongkang Rural Commercial Bank', name: 'Another company', account: '6228480402564890018' } })).err === 'name_mismatch', 'The account name must match the business license');
  r = await call('POST', '/api/seller/payout', { body: { bank: 'Yongkang Rural Commercial Bank', account: '6228 4804 0256 4890 018' } });
  ok(r.payout?.verified && r.payout.tail === '0018' && !JSON.stringify(r).includes('6228480402564890018'), 'Company receiving account: only the last digits kept, demo check passed');
  // Go live
  r = await call('POST', '/api/seller/live', { body: { on: true } });
  const PID = r.party_id;
  ok(r.live && PID?.startsWith('pt_s'), 'All seven steps done: live');
  const found = search({ kind: 'factory', category: 'vacuum_flask' }).results.find(x => x.id === PID);
  ok(found && !JSON.stringify(found).includes('3.5') && found.products[0].list_price === 3.9, 'In the network: the buyer\'s agent finds it by category; the public profile has no floor price');
  // The buyer sends an RFQ -> own-agent mode: the platform does not reply for them
  const pj = store.newProject('u_b'); store.saveProject(pj.id, { title: '3000 pcs 500ml vacuum flasks' });
  engine.startSourcing(pj.id, { party_ids: [PID], mode: 'formal', text: 'RFQ: 3000 pcs 500ml vacuum flasks, printed logo, FOB Ningbo' });
  await sleep(3200);
  const th = one('SELECT id FROM threads WHERE party_id=?', PID).id;
  ok(store.msgsOf(th).some(m => m.sender === 'platform' && /its own agent/.test(m.text)), 'The buyer\'s RFQ arrives: the seller uses its own agent and the platform does not reply (the chat says so)');
  let v = sellerView('u_s');
  ok(v.inbox.threads[0]?.needs_me && v.inbox.needs_me === 1, 'Seller workspace: this one is marked "needs you"');
  // The seller's own agent uses the API
  const ag = (m, p, body, key = KEY) => call(m, p, { body, headers: { authorization: 'Bearer ' + key } });
  ok((await ag('GET', '/api/seller-agent/inbox', null, 'eqs_wrong')).err === 'bad_key', 'API: wrong key refused');
  r = await ag('GET', '/api/seller-agent/inbox');
  ok(r.threads?.[0]?.id === th && r.threads[0].msgs.some(m => m.sender === 'buyer'), 'API: the own agent gets the RFQs to answer');
  r = await ag('POST', `/api/seller-agent/threads/${th}/reply`, { text: '3000 pcs can do 3.4', offer: { items: [{ sku: 'CC-500', name: '500ml straight vacuum flask', qty: 3000, unit_price: 3.4 }] } });
  ok(r.err === 'below_floor', 'Own agent quotes below the floor: blocked by the platform', JSON.stringify(r));
  r = await ag('POST', `/api/seller-agent/threads/${th}/reply`, { text: '3000 pcs at USD 3.7, FOB Ningbo, lead time 30 days', offer: { items: [{ sku: 'CC-500', name: '500ml straight vacuum flask', qty: 3000, unit_price: 3.7, lead_days: 30 }], incoterm: 'FOB Ningbo', sample_fee: 0 } });
  ok(r.status === 'quoted' && store.thread(th).offer?.items?.[0]?.unit_price === 3.7, 'Own agent quotes above the floor: the buyer receives a structured quote');
  r = await call('POST', `/api/seller/threads/${th}/reply`, { body: { text: 'Owner\'s special approval: 3.45, this order only', offer: { items: [{ sku: 'CC-500', name: '500ml straight vacuum flask', qty: 3000, unit_price: 3.45 }] } } });
  ok(r.status === 'quoted' && store.msgsOf(th).at(-1).payload.by === 'owner', 'The owner takes over: the owner can go below their own floor (recorded as the owner\'s quote)');
  const det = await call('GET', `/api/seller/threads/${th}`);
  ok(det.msgs?.length >= 3 && det.title === '3000 pcs 500ml vacuum flasks', 'Workspace: everything in one RFQ');
  // Free allowance: switch to platform-hosted; the 31st RFQ this month goes to the owner
  await call('POST', '/api/seller/agent', { body: { mode: 'hosted' } });
  for (let i = 0; i < 30; i++) run('INSERT INTO threads(id,project_id,party_id,status,created_at,updated_at) VALUES(?,?,?,?,?,?)', 'th_fill' + i, pj.id, PID, 'open', now() - 1000, now() - 1000);
  const pj2 = store.newProject('u_b');
  engine.startSourcing(pj2.id, { party_ids: [PID], mode: 'formal', text: 'RFQ: 1000 pcs 500ml' });
  await sleep(3200);
  const th2 = one('SELECT id FROM threads WHERE party_id=? AND project_id=?', PID, pj2.id).id;
  ok(store.msgsOf(th2).some(m => /used this month's automatic replies/.test(m.text)) && !store.msgsOf(th2).some(m => m.sender === 'party'), 'Free plan: over 30 RFQs this month, the platform does not reply and passes it to the owner');
  ok(sellerHold({ id: 'x', created_at: 0 }, store.party('pt_hengbei') || { profile: {} }) === false, 'The simulated network (no seller_uid) is unaffected');
  // Escrow release minus the transaction fee (3% on the free plan)
  const oid = 'od_test1';
  run('INSERT INTO orders(id,project_id,thread_id,party_id,kind,title,terms,amount,currency,status,milestones,number,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', oid, pj.id, th, PID, 'goods', 'Bulk order', '{}', 10350, 'USD', 'in_progress', '[]', 'EQ-PO-TEST-0001', now(), now());
  run(`INSERT INTO escrow(id,project_id,order_id,milestone,payee,amount,currency,status,created_at,released_at) VALUES('es1',?,?,0,'Chengchuan Cups',3105,'USD','released',?,?)`, pj.id, oid, now(), now());
  run(`INSERT INTO escrow(id,project_id,order_id,milestone,payee,amount,currency,status,created_at) VALUES('es2',?,?,1,'Chengchuan Cups',7245,'USD','held',?)`, pj.id, oid, now());
  v = sellerView('u_s');
  const t = v.money.totals.USD;
  ok(t && t.released === 3105 && t.held === 7245 && Math.abs(t.fee - 93.15) < 0.01 && Math.abs(t.net - 3011.85) < 0.01, 'Orders and payouts: $3,105 released, 3% fee $93.15, net $3,011.85; $7,245 in escrow', JSON.stringify(t));
  // Hosted with own AI: the other side's agent calls use the seller's own model
  run(`INSERT INTO byo_models(user_id,provider,base,model,ok,updated_at) VALUES('u_s','openai','https://api.example.com/v1','my-model',1,?)`, now());
  await call('POST', '/api/seller/agent', { body: { mode: 'hosted_byo' } });
  const rt = acc.routeFor('party:Chengchuan Cups');
  ok(rt.kind === 'byo' && rt.uid === 'u_s' && rt.model === 'my-model', '"Hosted with your own AI": this supplier\'s agent calls use the seller\'s own model');
  ok(acc.routeFor('party:Shenzhen Hengbei').kind === 'platform', 'The simulated network still uses the platform');
  // Pause
  r = await call('POST', '/api/seller/live', { body: { on: false } });
  ok(!r.live && !search({ kind: 'factory', category: 'vacuum_flask' }).results.some(x => x.id === PID) && store.party(PID), 'Pause: no longer found in search; existing conversations and orders stay');
} catch (e) { failed++; console.error('Error: ', e); }
console.log(failed ? `\n${failed} steps failed` : `\n${step} steps all passed`);
process.exit(failed ? 1 : 0);
