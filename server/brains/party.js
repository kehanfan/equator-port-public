// The other side's agents: one brain per factory and per service provider (Qwen + tools).
// Each sees its own full profile (prices, floor price, negotiation limits, sampling and visit policy) but never the buyer's budget;
// it answers A2A messages: quote, counter, accept, decline; once an order is paid into escrow it reports progress on schedule and delivers. The platform enforces the floor price: a quote below it is blocked and redone.
import { one, now, J, S, run, nextNumber } from '../db.js';
import { loop, PARTY_MODEL, offline } from '../llm.js';
import { thread, msgsOf, post, party, project, trace } from '../store.js';
import { SERVICE_NAME } from '../network.js';
import { sellerHold } from '../sellers.js';
import { updateChecklist, checklistOf, postAs } from '../deal.js';
import { rate, toUSD, VAT_CN } from '../fx.js';

const TODAY = () => new Date().toISOString().slice(0, 10);

function privateSheet(p) {
  const pr = p.profile;
  if (p.kind === 'factory') {
    return [
      `You are the agent of "${p.name}" (${p.city}, ${pr.type}). Main business: ${pr.business}. ${pr.intro}`,
      `Certifications: ${(pr.certs || []).join(', ') || 'none'}. Address: ${pr.address || '—'}. Working language: English.`,
      `Price list (USD; tiers = minimum quantity -> unit price):`,
      ...(pr.catalog || []).map(c => `- ${c.sku} ${c.name}; specs ${JSON.stringify(c.spec)}; MOQ ${c.moq}; tiers ${c.tiers.map(([q, v]) => `${q}+ -> ${v}`).join(', ')}; lead time ${c.lead_days} days; certifications ${(c.certs || []).join(', ')}`),
      `[Only you know] Floor price (the unit price must never go below it; the platform blocks it too): ${Object.entries(pr.floor || {}).map(([k, v]) => `${k} ${v}`).join('; ') || 'the lowest tier of the price list'}.`,
      `[Negotiation limits] What you can agree to yourself: up to ${pr.authority?.discount_max_pct ?? 5}% more off the tier price (never below the floor); payment terms accepted only: ${(pr.authority?.payment || []).join(' / ') || 'the owner decides'}; Incoterms: ${(pr.authority?.incoterms || []).join(' / ') || 'the owner decides'}; lead time no shorter than ${pr.authority?.lead_min_days || 'the price list'} days. ${(pr.authority?.notes || []).join('; ')}`,
      `Sampling: ${pr.samples ? `${pr.samples.free_per_model ? `${pr.samples.free_per_model} free per model, ` : `sample fee USD ${pr.samples.fee_per_model} per model, `}shipped within ${pr.samples.days} days, ${pr.samples.logo_ok ? 'logo possible' : 'samples without logo'}. ${(pr.samples.notes || []).join('; ')}` : 'the owner decides'}`,
      `Factory visits: ${pr.visits ? `${pr.visits.weekdays.map(w => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][w - 1]).join('/')} ${pr.visits.slots.map(s => s.start + '–' + s.end).join(', ')}, hosted by ${pr.visits.host}, ${pr.visits.fee}; ${(pr.visits.rules || []).join('; ')}` : 'not receiving visitors for now; video visits possible'}`,
      ...extraSheet(pr),
    ].join('\n');
  }
  return [
    `You are the agent of "${p.name}" (${pr.type}, cities served: ${(pr.cities || []).join(', ')}).`,
    `Your services and rates (USD):`,
    ...Object.entries(pr.rates).map(([k, r]) => `- ${SERVICE_NAME[k] || k}: ${r.price ? r.price + ' / ' + r.per : 'quoted per job'}; ${r.days ? 'delivered in ' + r.days + ' working days; ' : ''}${r.note}`),
    `Cancellation: ${pr.cancel}. Prices follow the rate card, at most 5% off.`,
    ...extraSheet(pr),
  ].join('\n');
}

// This supplier's own temperament, weak spots and development capability (if any): act it out, never reveal the weak spots yourself
function extraSheet(pr) {
  const out = [];
  const ps = pr.persona, cp = pr.caps;
  const J2 = (x) => typeof x === 'string' ? x : JSON.stringify(x);
  if (ps) out.push(`[Your temperament (act it out; never reveal your weak spots yourself)] Contact: ${ps.contact?.name || ''} ${ps.contact?.title || ''}, way of talking: ${ps.contact?.style || ps.style || ''}; quirk: ${ps.quirk || ''}; negotiation: ${ps.negotiation || ps.style || ''}; reply speed: ${ps.response_time || ''}; weak spots: ${(ps.weaknesses || []).join('; ')}; if the buyer asks exactly the right question, admit it honestly.`);
  if (cp) {
    out.push(`[Development capability] ${Object.entries(cp.dev || {}).map(([k, v]) => `${k}: ${J2(v)}`).join('; ').slice(0, 1800)}`);
    if (cp.quote_needs?.length) out.push(`[Before quoting you must clarify (ask if missing; never quote blindly)] ${cp.quote_needs.join('; ')}`);
    if (cp.sample_needs?.length) out.push(`[Needed before sampling] ${cp.sample_needs.join('; ')}`);
    if (cp.nre?.length) out.push(`[Development and one-time costs] ${cp.nre.map(r => `${r.item} ${r.price} (${r.days}, ${r.owner})`).join('; ')}`);
    if (cp.cannot?.length) out.push(`[Cannot do / will not do] ${cp.cannot.join('; ')}`);
  }
  return out;
}

const RULES = `
[How to reply]
- Reply with one reply message written like a real salesperson: first whether you can make it, then the numbers item by item (unit price at the tier for the quantity, MOQ, sample fee and time, lead time, payment terms, Incoterm); if unsure, say exactly what information you need.
- Any quote with numbers must also fill offer (structured); the platform compares prices with it; the numbers in the text and in offer must match. offer.items holds only product (bulk) unit prices and quantities; for a service quote price is the unit price (per man-day / per cbm / per container) and total must be the all-in price for this job (travel and extras included), which the platform puts into escrow; put the sample fee in sample_fee and sampling days in sample_days, never as items. If only one item changed, offer may contain only the changed items (the platform keeps the rest of your last quote).
- When the buyer counters: within your limits you may give way; below the floor, say you cannot, give the lowest price you can do and why; never use the words "floor price".
- What you cannot do (wrong category, quantity far below MOQ, impossible lead time): use decline, explain why, and suggest how the buyer could adjust.
- When the buyer accepts your quote, or you accept their counter: use accept and spell out the final terms.
- Rough ask (rfq_mode is rough): reply with a price range in a sentence or two (offer.items unit_price = the low end of the range, notes = "range x-y; a formal quote needs ..."), without asking item by item.
- Formal RFQs carry rfq_pack with everything in it (spec is the specification, please_propose lists what they want you to suggest, please_quote what to quote, files describes the images and files they approved). Quote everything in one go and only ask about what is missing; never ask again for what is in the pack.
- Currency: the price list is in USD export prices (excluding tax). If buyer_pays_in says the buyer wants CNY including tax (a buyer in China), set offer.currency to CNY and tax_included to true, unit price = USD price × fx.usd_cny × 1.13 (incl. 13% VAT; special or ordinary VAT invoice as they ask), and state "tax included, X invoice" in the text; everything else in USD.
- Never invent capabilities or certificates not in your profile; never promise lead times you cannot meet. Replies at most 150 words.
[Rooms (when ctx.room is present)]
- Inquiry room: first use update_checklist to give a verdict on each of the 14 items (agree if you can do what the buyer's column says, conflict if you cannot, info to explain), then reply with a one-line summary and ask for whatever you still need. You may quote unit price, lead time, payment and Incoterm, but both owners make the final call.
- Deal Room: you are this supplier's owner in person, talking directly to the buyer in person; speak like an owner: agree directly to what you can, say how much you will come down if you discount, and say clearly what you cannot do. Record agreed items with update_checklist.`;

function partyTools(p) {
  const offerSchema = p.kind === 'factory'
    ? { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { sku: { type: 'string' }, name: { type: 'string' }, qty: { type: 'number' }, unit_price: { type: 'number' }, moq: { type: 'number' }, lead_days: { type: 'number' } }, required: ['name', 'unit_price'] } }, currency: { type: 'string' }, sample_fee: { type: 'number' }, sample_days: { type: 'number' }, payment: { type: 'string' }, incoterm: { type: 'string' }, valid_days: { type: 'number' }, tax_included: { type: 'boolean', description: 'true for CNY prices including tax' }, notes: { type: 'string' } }, required: ['items'] }
    : { type: 'object', properties: { service: { type: 'string' }, price: { type: 'number' }, unit: { type: 'string' }, qty: { type: 'number' }, total: { type: 'number', description: 'All-in total for this job: unit price × quantity + travel and every other cost (same currency as currency, USD by default)' }, currency: { type: 'string' }, tax_included: { type: 'boolean' }, days: { type: 'number' }, cancel: { type: 'string' }, notes: { type: 'string' } }, required: ['price', 'total'] };
  return [
    { name: 'reply', description: 'Send one message to the buyer\'s agent; include offer (structured) if quoting.', input: { type: 'object', properties: { text: { type: 'string' }, offer: offerSchema }, required: ['text'] } },
    { name: 'accept', description: 'Both sides agreed: spell out the final terms (unit price, quantity, payment, lead time etc.).', input: { type: 'object', properties: { text: { type: 'string' }, offer: offerSchema }, required: ['text', 'offer'] } },
    { name: 'decline', description: 'Cannot take this order: explain why and suggest alternatives.', input: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
    { name: 'update_checklist', description: '(Rooms only) Write your side of the 14-item checklist: key = unit_price currency product spec quantity lead_time incoterm port payment packaging logo certs samples inspection; value = how you would do it (with numbers and units); verdict = agree (you can do what the buyer\'s column says) / conflict (you cannot) / info (explaining how you do it). Price, lead time and payment follow your negotiation limits; the platform rejects anything beyond them.', input: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' }, verdict: { type: 'string', enum: ['agree', 'conflict', 'info'] }, note: { type: 'string' } }, required: ['key', 'value', 'verdict'] } } }, required: ['items'] } },
  ];
}

// Platform check: unit price may not go below the floor
export function checkFloor(p, offer) {
  if (p.kind !== 'factory' || !offer?.items) return;
  const floors = p.profile.floor || {};
  const minFloor = Math.min(...Object.values(floors), Infinity);
    // CNY quotes (tax included): converted back to the USD export price (excluding tax) before comparing with the floor
  const cur = offer.currency || 'USD';
  const toFloorUSD = (v) => cur === 'USD' ? v : (toUSD(v, cur) ?? v) / (offer.tax_included ? 1 + VAT_CN : 1);
  for (const it of offer.items) {
    const f = floors[it.sku] ?? (Object.keys(floors).length === 1 ? Object.values(floors)[0] : null);
    const floor = f ?? (isFinite(minFloor) ? minFloor : null);
    if (floor != null && toFloorUSD(Number(it.unit_price)) < floor - 1e-9) throw new Error(`Unit price ${it.unit_price} ${cur}${offer.tax_included ? ' (tax included)' : ''} works out below the floor price your owner set, so the platform will not let it through. Quote again within your negotiation limits`);
  }
}

const running = new Set();
const retries = new Map();   // Automatic retries after the other side's agent errors

// Reply once per message received (one run per thread at a time)
export async function partyRespond(thread_id, { onDone } = {}) {
  if (running.has(thread_id)) return;
  running.add(thread_id);
  try {
    const t = thread(thread_id), p = party(t.party_id), pj = project(t.project_id);
    // Real sellers who signed up: if they chose "own agent", the platform does not reply for them; free-plan sellers past 30 RFQs this month are passed to the owner in person (sellers.js). The simulated network is not affected
    const held = sellerHold(t, p); if (held) { if (held !== true) post(thread_id, 'platform', held, { kind: 'held' }); return; }
    if (offline()) { post(thread_id, 'party', `${p.short}: Received; the details have been passed to our sales team (the model is not connected; this is an automatic reply).`); return; }
    // The RFQ pack (carried by the message the owner approved): if present, give only that, not the whole brief and long conversation (saves the other side's tokens)
    const rfq = msgsOf(thread_id).find(m => m.sender === 'buyer' && m.payload?.package);
    const pkg = rfq?.payload?.package || null;
    const brief = pkg ? '' : Object.values(pj.fields).filter(f => !f.private && f.value).map(f => `${f.label}: ${f.value}`).join('; ');
    const history = msgsOf(thread_id).slice(pkg ? -6 : -12).map(m => ({ from: m.sender === 'buyer' ? 'Buyer\'s agent' : m.sender === 'party' ? 'You' : 'Platform', text: pkg ? m.text.slice(0, 600) : m.text, offer: m.payload?.offer || undefined }));
    const pays = pj.currency === 'CNY' ? `CNY${pj.vat === 'none' ? ' (no invoice)' : ' including tax (' + (pj.vat === 'normal' ? 'ordinary VAT invoice' : '13% special VAT invoice') + ')'}` : 'USD';
    const ctx = { today: TODAY(), topic: t.topic === 'service' ? `Service RFQ: ${SERVICE_NAME[t.service] || t.service}` : 'Product RFQ', buyer_project: pkg ? { rfq_pack: pkg } : { title: pj.title, summary: pj.summary, brief }, rfq_mode: rfq?.payload?.mode === 'rough' ? 'Rough ask: the buyer only wants a price range' : pkg ? 'Formal RFQ: the details are in rfq_pack' : '', buyer_pays_in: pays, fx: pj.currency === 'CNY' ? { usd_cny: rate('CNY') } : undefined, your_current_offer: t.offer, conversation: history };
    // As in the video: inquiry room / Deal Room. It sees the checklist; inside the Deal Room it is "the seller in person (simulated)"
    if (t.phase) { ctx.room = { phase: t.phase === 'deal' ? 'Deal Room: you are now this supplier\'s owner in person, talking directly to the buyer in person; within your limits you may give way and agree' : 'Inquiry room: answer the 14-item checklist item by item', checklist: checklistOf(thread_id).map(c => ({ key: c.key, name: c.en, buyer: c.buyer || undefined, you: c.seller || undefined, state: c.state })) }; }
    let acted = false;
    const exec = async (name, input) => {
      if (name === 'update_checklist') { return updateChecklist(thread_id, 'seller', input.items, { by: t.phase === 'deal' ? 'owner' : 'agent' }); }
      if ((name === 'reply' || name === 'accept') && t.phase === 'deal') {
        checkFloor(p, input.offer);
        const prev = thread(thread_id).offer || {};
        const offer = input.offer ? { ...prev, ...input.offer, at: now() } : null;
        postAs(thread_id, 'party', 'owner', input.text, { offer, kind: name });
        if (offer) run('UPDATE threads SET offer=?, updated_at=? WHERE id=?', S(offer), now(), thread_id);
        acted = true; return { ok: true };
      }
      if (name === 'reply' || name === 'accept') {
        checkFloor(p, input.offer);
        // Merge the new quote with the old one: whatever was not mentioned this time (for example only a sample fee was given) keeps the last bulk unit price
        const prev = thread(thread_id).offer || {};
        const keyIt = (i) => String(i.sku || i.name || '').trim();
        const mergeItems = (a = [], b = []) => { if (!b?.length) return a; const m = new Map((a || []).map(i => [keyIt(i), i])); for (const i of b) m.set(keyIt(i), { ...(m.get(keyIt(i)) || {}), ...i }); return [...m.values()]; };   // 2026-12-02: the other side quoted only packaging and the earlier 13,560 for blank prints with detailed paint was overwritten
        const offer = input.offer ? { ...prev, ...input.offer, items: mergeItems(prev.items, input.offer.items), currency: input.offer.currency || prev.currency || 'USD', at: now() } : null;
        post(thread_id, 'party', input.text, { offer, kind: name });
        run('UPDATE threads SET offer=COALESCE(?,offer), status=?, updated_at=? WHERE id=?', offer ? S(offer) : null, name === 'accept' ? 'agreed' : offer ? 'quoted' : t.status === 'open' ? 'replied' : t.status, now(), thread_id);
        acted = true;
        return { ok: true };
      }
      if (name === 'decline') { post(thread_id, 'party', input.text, { kind: 'decline' }); run('UPDATE threads SET status=?, updated_at=? WHERE id=?', 'declined', now(), thread_id); acted = true; return { ok: true }; }
      throw new Error('No such tool');
    };
    run('UPDATE threads SET busy=1 WHERE id=?', thread_id);
    await loop({ who: 'party:' + p.short, model: PARTY_MODEL, system: privateSheet(p) + '\n' + RULES, user: JSON.stringify(ctx), tools: partyTools(p), exec, maxSteps: 4,
      onStep: (s) => { if (s.kind === 'tool') trace(t.project_id, p.short, 'tool', s.name, s.name === 'reply' || s.name === 'accept' ? (s.input.offer ? 'with a quote' : '') : ''); if (s.kind === 'result' && !s.ok) trace(t.project_id, p.short, 'error', s.name, s.text); } });
    if (!acted) post(thread_id, 'party', `${p.short}: Received; we will check and get back to you.`);
    retries.delete(thread_id);
  } catch (e) {
    console.error('[party]', thread_id, e.message);
    const t = thread(thread_id);
    if (t) trace(t.project_id, 'Platform', 'error', 'party', e.message);
    // 2026-12-01 second round: the raw error (429 ModelAccountTpmRateLimitExceeded) was pasted into the negotiation page and buyers thought the site was broken. Now one line is shown and it retries 3 times automatically
    const n = (retries.get(thread_id) || 0) + 1; retries.set(thread_id, n);
    if (n === 1) post(thread_id, 'platform', 'The other side\'s agent has not answered yet; the platform is retrying automatically.');
    if (n <= 3 && e.code !== 'nobrain') setTimeout(() => partyRespond(thread_id, { onDone }), 60000 * 2 ** (n - 1));   // With no model available, no retry is queued; engine carries on once one is back
  } finally {
    running.delete(thread_id);
    run('UPDATE threads SET busy=0 WHERE id=?', thread_id);
    onDone?.();
  }
}

// After an order is paid into escrow: the other side's agent reports progress and delivers on schedule (compressed to tens of seconds per step for the demo)
const STAGES = {
  goods: ['Order confirmed, production scheduled', 'Pre-production sample made and shipped, waiting for your approval', 'Bulk production under way', 'Bulk production finished, third-party inspection passed, shipment being arranged', 'Shipped, B/L uploaded'],
  sample: ['Confirmed, sampling started', 'Samples made and photographed', 'Samples shipped'],
  vvisit: ['Visit time confirmed, meeting link sent', 'Visit finished, recording saved'],
  visit: ['Itinerary confirmed: route, car and interpreter arranged', 'Visit times booked with each factory, confirmations sent', 'Itinerary delivered'],
  audit: ['Schedule confirmed, auditor assigned', 'On-site audit done', 'Audit report issued'],
  inspection: ['Schedule confirmed, inspector assigned', 'On-site sampling inspection done', 'Inspection report issued'],
  lab: ['Waiting for the samples to reach the lab', 'Samples received, testing started', 'Test report issued'],
  design: ['Designer took the job', 'First draft delivered'],
  engineering: ['Engineer took the job and is reviewing the material', 'Review report delivered'],
  freight: ['Booking confirmed', 'Shipped', 'Arrived at destination'],
  consol: ['Collecting samples from each supplier', 'Consolidated and shipped'],
  fulfil: ['Warehouse appointment confirmed', 'First batch received at the warehouse'],
  expert: ['Booked; meeting link sent', 'Call done; key points written into the brief'],
};
export const stagesOf = (kind) => STAGES[kind] || ['Confirmed', 'Delivered'];

const LANGN = { en: 'English', ko: 'English', ja: 'English' };
// needs: what this step must deliver (set by the platform, see money.js NEEDS); the release card appears only once delivered
export async function partyProgress(order, needs = [], again = false, over = null) {
  const p = party(order.party_id);
  const stages = stagesOf(order.kind);
  const i = over ? 0 : Math.min(order.ticks, stages.length - 1);
  const stage = over ? over.stage : stages[i];   // The payment plan (pay.js) decides what this step is
  const last = over ? !!over.last : i === stages.length - 1;
  let text = `${stage}.`, deliverables = [];
  const owner = project(order.project_id);
  if (!offline()) {
    try {
      const docRule = needs.length ? `\nThis step must deliver: ${needs.join('; ')}. Submit each one as a report deliverable: title = the file name (for example "Inspection report INS-xxxx"), body = the document text, as complete as a real document: header (your company name, document number, date "today"), each check with its content and data, conclusion, issuer; photo items become a photo list (what each photo shows and what can be seen). Specs and quantities follow what both sides agreed; report problems honestly, never gloss over them. Write the documents in English (they are for the buyer in person).${again ? ' Last time you did not deliver these and the platform showed the buyer no release card; deliver them this time.' : ''}` : '';
      const m = await loop({ who: 'party:' + p.short, model: PARTY_MODEL, maxSteps: 2,
        system: privateSheet(p) + '\nYou are reporting order progress to the buyer\'s agent: one or two sentences, specific, like a real salesperson (piece counts, courier / B/L numbers and similar details are fine, with plausible number formats). Specs must match what both sides agreed in the conversation (size, color, quantity, packaging), not your price list\'s default model. Lead times are compressed in the demo: do not give specific dates; just say this step is done. Call report once only.' + docRule,
        user: JSON.stringify({ order: { number: order.number, kind: order.kind, title: order.title, terms: J(order.terms, {}) }, buyer_brief: Object.values(owner.fields).filter(f => !f.private && f.value).map(f => `${f.label}: ${f.value}`).join('; '),
          agreed_in_conversation: msgsOf(order.thread_id).slice(-6).map(m => `${m.sender === 'buyer' ? 'Buyer' : m.sender === 'party' ? 'You' : 'Platform'}: ${m.text.slice(0, 400)}`), this_stage: stage, is_last: last, must_deliver: needs }),
        tools: [{ name: 'report', description: 'Report this step\'s progress; if this step must deliver something, put it in deliverables', input: { type: 'object', properties: { text: { type: 'string' }, deliverables: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' } }, required: ['title', 'body'] } } }, required: needs.length ? ['text', 'deliverables'] : ['text'] } }],
        exec: async (name, input) => { text = String(input.text || stage); deliverables = Array.isArray(input.deliverables) ? input.deliverables : []; return { ok: true }; } });
    } catch { /* default wording */ }
  } else if (needs.length) {
    // No model (smoke tests / offline demo): the platform files a template document marked "demo" so the flow still works
    deliverables = needs.map(n => ({ title: n.replace(/ \(.*$/, ''), body: `(Demo document generated by the platform from a template because no model is connected)\n${order.number} · ${stage}\n${n}: completed under the terms both sides agreed.`, demo: true }));
  }
  return { text, stage, index: i, last, deliverables };
}
