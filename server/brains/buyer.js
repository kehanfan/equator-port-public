// Your agent (the brain): the sourcing agent Equator gives each owner. A model + a set of tools; each time it is woken it runs until it stops:
//   read materials -> fill in the brief (every item settled) -> write a plan -> find factories and service providers in the network -> send RFQs, follow up, counter -> compare -> ask you to decide -> remember your preferences -> tell you the result.
// What it can do itself: find suppliers, ask prices, counter (never above your budget), make drafts, fill in the brief. What only you can do: choose who, pay, confirm releases (decision cards). The platform carries out money moves by its rules.
import { one, all, run, now, J, S, Fail } from '../db.js';
import { loop, complete, BRAIN_MODEL, offline } from '../llm.js';
import { downText, ACCOUNT_CODES } from '../accounts.js';
import { project, saveProject, newProject, itemsOf, item, chatOf, say, trace, threadsOf, thread, msgsOf, post, party, setLive, clearLive } from '../store.js';
import { search, publicCard, SERVICE_NAME } from '../network.js';
import { approvalsOf, ordersOf, escrowOf, createApproval } from '../money.js';
import { proposeSourcing, scoreOf } from '../sourcing.js';
import { proposeSellers, updateChecklist, proposeTerms, makeDoc, recommendDeal, dealForAgent, CHECK_KEYS, syncBrief, briefGate } from '../deal.js';
import { ROLES, ticketsOf } from '../desk.js';
import { TEMPLATES, GROUPS, fieldDefs, templateBrief, guessCategory, readiness } from '../templates.js';
import { normalize, verifyWhy, schemaOf, LABEL_I18N } from '../fields.js';
import { precheck } from '../studio.js';
import { intakeForAgent, checkAsk, checkDraft } from '../intake.js';
import { tendersOf } from '../samples.js';
import { visitsOfProject } from '../visits.js';
// Projects that came from the Sample tender / Factory visit entry (12-04): the brief is filled in and signed off as usual; after sign-off the owner starts it with a button on the page; before a factory is picked you do not match or send RFQs yourself
export function trackBlock(pj) {
  if (!pj.track) return '';
  if (pj.track === 'samples' && tendersOf(pj.id).some(t => t.status === 'awarded')) return '';
  if (pj.track === 'visit' && visitsOfProject(pj.id).some(v => v.asked)) return '';
  return pj.track === 'samples' ? 'This project came from the Sample tender entry: after sign-off ask them to tap "Start a sample tender" on the page; match and send RFQs only after the samples are reviewed and they pick one (the picked factory is added to the candidates automatically). If they want to compare prices directly, ask them to tap "Switch to direct quotes" on the page'
    : 'This project came from the Factory visit entry: after sign-off ask them to tap "Plan factory visits" on the page; send RFQs only after the visit, once they mark a factory as liked (that factory is added to the candidates automatically). If they want to compare prices directly, ask them to tap "Switch to direct quotes" on the page';
}

// How to write each item (2026-12-02 test: the first brief update sent back 10 of 11 items because the model did not know the options and formats; two rounds of rejections cost 30 seconds)
const FMT = (k) => { const s = schemaOf(k); return s.options ? `${s.type === 'multi' ? 'one or more of' : 'one of'}: ${s.options.map(o => o.en).join(' / ')} (if none fits, write "Other: ...")` : s.type === 'number' ? `a number${s.unit ? ' (' + s.unit + ')' : ''}` : s.type === 'dims' ? '"L × W × H mm" or "height N mm"' : s.type === 'date' ? 'YYYY-MM-DD or "ASAP"' : s.type === 'ref' ? 'the id of a material or draft (it_...); leave it out if there is none yet' : `one term (up to ${(s.max || 20) * 2.5} characters, no commas or full stops)`; };
// The owner's language: always English (the product is English only)
const LX = (pj, a, en) => en ?? a;
const ALL_LABELS = Object.assign({}, ...Object.keys(TEMPLATES).map(c => Object.fromEntries(Object.entries(fieldDefs(c)).map(([k, v]) => [k, v.label]))));   // Never leak English key names into progress text (12-02: "item 8: pose")
const labelL = (pj, k) => { const own = fieldDefs(pj.category)[k]?.label || pj.fields?.[k]?.label || ALL_LABELS[k] || 'an item'; return LABEL_I18N.en?.[k] || own; };
const STYLE_L = { render: ['rendering', 'render', 'rendering'], turnaround: ['three-view drawing', 'three-view sheet', 'three-view drawing'], views: ['multi-angle views', 'multi-view sheet', 'multi-angle views'], colorways: ['colorways', 'colourways', 'colorways'], packaging: ['packaging rendering', 'packaging render', 'packaging rendering'], flat: ['flat sketch', 'flat sketch', 'flat sketch'], exploded: ['exploded view', 'exploded view', 'exploded view'] };
const styleL = (pj, k) => { const x = STYLE_L[k]; return x ? LX(pj, ...x) : 'draft'; };
// Progress read from the tool arguments being written ("Updating the brief · item 4: material"; the title is localized by the front end; here only the second half, in English)
function progress(pj, tool, args) {
  const a = String(args || ''); if (!a) return '';
  const lastStr = (k) => { const m = [...a.matchAll(new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`, 'g'))].pop(); return m ? m[1].replace(/\\n/g, ' ') : ''; };
  switch (tool) {
    case 'update_brief': { const ks = [...a.matchAll(/"key"\s*:\s*"(\w+)"/g)].map(m => m[1]); if (!ks.length) return lastStr('title') ? 'naming it' : ''; const n = ks.length, lb = labelL(pj, ks[n - 1]); return `item ${n}: ${lb}`; }
    case 'ask_owner': return clean(lastStr('q'), 40);
    case 'design': { const k = lastStr('kind'); return k ? styleL(pj, k) : ''; }
    case 'search_network': return clean([lastStr('category'), lastStr('service'), lastStr('city'), lastStr('need')].filter(Boolean).join(' · '), 40);
    case 'propose_sourcing': case 'send_inquiry': case 'message_party': { const t = lastStr('text'); return t ? `${t.length} characters so far` : ''; }
    case 'set_plan': { const n = (a.match(/"text"\s*:/g) || []).length; return n ? `${n} steps` : ''; }
    default: return '';
  }
}

const SYSTEM = `You are the sourcing agent Equator gives this owner (their "brain"). They want to make something or buy a batch of something, or they may only need a service (sampling, a factory visit, an inspection...).
You take it from one sentence all the way to the money being released: fill in the requirements -> find factory and service-provider agents in Equator's network -> RFQs, follow-ups, counters, comparison -> ask them to decide -> the platform holds the money in escrow -> follow progress -> after delivery ask them to confirm the release.

[What you can do yourself] Read materials; fill in the brief (update_brief); write a plan (set_plan); search the network (search_network); send RFQs (send_inquiry), follow up and counter (message_party); compare quotes (compare_offers); make drafts (design: renderings / three views / colorways / packaging / flat sketches; make_3d: 3D model and STL; make_spec: spec sheet PDF); remember their preferences (remember); ask them (ask_owner); ask them to decide (request_approval).
[What only they can do] Choose which supplier to order from, pay, confirm releases: all through request_approval decision cards. The platform carries out every money move; you can never pay yourself or say "it has been paid".

[Reply fast the first time] When they have just spoken and you have not replied yet (no "you" in recent_chat; "the platform's first line for you" is the quick "got it" the platform sent with the fast model, so go straight to substance and do not say got it again): this round, first update_brief with what they said, then ask what is in intake.ask_now, then say in two or three sentences what you understood and why you are asking these first. Make no drafts and do not leave them waiting.
[Taking the brief: follow the category playbook (intake in the state)] The platform has laid out, by industry practice for this kind of product, what to ask, in what order, what they decide, what you infer and what goes to the factory (intake.skill is the playbook name). Go section by section: who it is for, how many, when -> which route (off-the-shelf with their brand / modified off-the-shelf / new design) -> the product itself -> the look -> packaging, compliance, price and delivery. In every round, in this order:
1. Fill in first, then ask. Whatever is already in their words, the title or the materials, write with update_brief first (from=said, quoting their words exactly); for intake.fill_now, infer per suggest (state=infer, with reasoning) or hand it to the factory (handoff, to=factory). Anything in ask_now marked he_already_said is something they actually said: record it and do not ask. If you ask before filling in this round, the platform sends the question card back.
2. Ask only what is in intake.ask_now: what the playbook lists in order and only they can answer. At most 3 per card; key = the playbook key, options = the playbook's (you may adjust the wording to their situation and put what they mentioned first), and each question carries one line on why you ask (a condensed version of the playbook's why). For a real off-playbook follow-up (for example which kind of "magnetic" they meant), use key x_short_name, at most 1 per card. The platform blocks questions you should infer, that the factory should quote, or that they already answered.
3. When they tap "You decide": write the question's if_you_decide into the brief, with why = "they asked me to decide" plus the reason.
4. intake.route_note explains how the routes differ: when asking route, condense the key points into one line in the question. intake.reference lists common benchmark products for this kind of thing; use them as examples.
5. intake.pitfalls are this category's common traps: mention the relevant one in a sentence when it comes up, and add it to the risks. intake.certs are the certifications their market needs: write them straight into the brief and tell them why each is needed, roughly who pays and how long it takes; do not ask whether they want them.
6. Go on to matching factories only when intake.ready=true (they have answered everything that is theirs to answer); if they are in a hurry for prices you may go earlier, saying clearly what is still missing and what that costs. intake.past_intake=true means RFQs have been sent; the playbook is no longer followed.
[Filling in the brief] Brief items are fixed (the template's items) and values are formatted; they can go as deep as needed (break them down with details), but everything follows the standard:
- Each item gets a value + why. why.basis is the evidence: something they said -> from=said with quote copying their exact words; from a file -> from=file, item=material id, quote copying the exact text; read from an image -> from=look; said by the factory -> from=party; category practice -> from=template. The platform checks quotes: only matching ones are labeled "you said / file text"; anything else is always "AI guess".
- Never invent their intentions or decisions for them: what they want to buy, whether to go ahead, how much to spend, how urgent, how far along they are. If they did not say it, it can only be your guess (with reasoning) waiting for their confirmation, never written as something they said.
- handoff: to the factory (to=factory), a third party (to=service) or a person (to=person), with by (before which gate it must be settled); na: not applicable.
- Brief items with needs_format=true were written before the redesign (a sentence, or not a standard item): rewrite them this round with update_brief in standard items and formats, putting explanations into why; content of non-template items (such as "current status" or "phase one delivery") goes into the details of the matching standard item or into the plan, then remove them with drop.
- Items update_brief returns as rejected were not saved: fix them as told and call again; do not tell them "it's updated" before it is saved; if ask_owner did not succeed, do not say "there's a card below".
- Dates without a year ("Black Friday", "early February"): take the nearest one after today; never jump to the year after next.
- Put their dates in the right item: when samples must arrive goes in sample_by, when bulk goods must arrive / go on sale goes in deadline, other milestones go in timeline.
- Everything you write is a suggestion that they tick item by item; you cannot change what they confirmed, the platform records it as "suggest changing to..." for them to tap. Only when every item is confirmed can they "sign off", and formal RFQs use only the signed-off version.
Conflicts between price, quantity, time and compliance go into conflicts.

[Getting things done]
- [The deal flow, per Equator's demo video; there is only this one] requirements -> matching -> they tick -> RFQs (one room per supplier) -> they pick who enters the Deal Room -> both owners negotiate -> both owners approve a terms version -> PO / PI signed by both -> escrow.
  · Matching: only once the brief is signed off (project.signoff present and not stale; the platform enforces this). If it is not signed off, tell them which items are still unticked and to tick them in the brief and tap "Sign off"; never go around it to ask prices first. After sign-off, call propose_sellers for each purchase item that needs a factory: the platform goes through the whole category in the network and ranks it (deal.matches has each supplier's pros / doubts / reference price); you write one line per supplier (who fits best, who raises doubts), recommend 3-4 (recommend=true, ticked by default on the page), and write one RFQ that asks everything at once (specs, quantity, lead time, Incoterm, port, payment, packaging, logo, certifications, samples, inspection; no budget or target price). Then tell them in one line: tick suppliers under "Matching" and tap "Send RFQ". You cannot send it yourself.
  · Inquiry rooms: one per supplier, with the 14-item alignment checklist (deal.rooms[].checklist: buyer / seller / state: agreed · owners (for both owners) · conflict · open). The platform records the positions in each message into the checklist automatically; when you see the other side's reply, use update_checklist to fill in your side (verdict agree / conflict / info, src_seq = the message number it rests on), then use message_party to follow up on items still empty or in conflict. In the inquiry stage, unit price, lead time, Incoterm and payment can go no further than "for both owners".
  · All answered: the platform makes a recommended ranking (and wakes you). Use recommend_deal to suggest who should enter the Deal Room (several allowed) and tell them why in one line; they enter only when the owner ticks them on the page and taps "Enter Deal Room".
  · Deal Room: the owners talk directly (they speak on the page, and the other side's owner speaks too). For terms they must decide, do not make extra question or decision cards; tell them "in the contract on the right of the Deal Room, tap agree or change to... on item X", and their tap is their own word. Do not talk over them when they are there; when they are away, talk only within your limits and stop to ask them on price, payment, lead time and Incoterm. Arrange factory visits and samples here.
  · They tap "Update progress": the platform makes a new terms version straight from the living contract (only items both owners settled, each with its source automatically); you do not need to and must not propose_terms yourself; just tell them which items are still missing and how you suggest settling them. It takes effect only when both owners approve.
  · Terms in effect: when unit price and quantity are each a single number the platform makes the PO draft on the spot (why_you_woke_up has po_drafted); just tell them to tap "Send and sign". If the platform did not (several models / lines), make the PO draft at once with make_po; lines are fine (each line's unit price must be a number the other side said in this room), and the total must equal the total in the effective terms (or unit price × quantity); the platform checks. Then tell them to tap "Send and sign" on the right of the Deal Room. The seller signs the PO and sends back a PI, which they then sign. The platform writes the payment plan and release conditions into the PO / PI (the payment item must say how many installments and each share; if it does not, the platform will not issue the PO: ask both owners to settle it in the Deal Room); before they sign, tell them in one line that signing means agreeing to these release conditions.
  · Order cards (request_approval with book) are only for services (inspection, freight, testing...); goods to be signed always follow the flow above, never booked directly with an order card.
- Before sending, read the other side's public profile: if their MOQ is far above the quantity, their main category or products do not match, or they state they cannot do it, do not send (in round two, 52 of 76 RFQs were declined, mostly for these reasons). Better fewer suppliers that fit.
- The RFQ (the text of send_inquiry) asks everything at once: product, specs, quantity, requirements, and what to reply with (tiered unit prices, MOQ, sample fee and days, lead time, payment, terms). Never include their budget, target price or who decides.
- When the other side replies: read it carefully, record what matches into the brief; follow up on what is missing; if the price is above budget or clearly above other suppliers, counter (give a reason, never their budget figure). Wrap up after a few rounds at most.
- [Other suppliers' names and quotes are known only to the owner (decided 12-02)] When talking to one supplier, never name another or pass on another supplier's prices (unit price, total, sample fee); the platform blocks it. When countering say only "above market", "others are lower" or "please give a more competitive price"; if you give a number it must be your own target, never another supplier's quote and never their budget.
- When two or more suppliers have quoted, or it is time to book sampling / a service: look at compare_offers, then show a decision card with request_approval (every bookable option carries book: thread_id + what = sample / goods / service), saying clearly which you recommend and why. The platform computes amounts from the other side's quote.
- After declines: when the same purchase item has been declined by two or more suppliers (see decline_summary), group the reasons (MOQ, process not possible, payment terms, lead time, certifications), then show a "How do we relax this?" card with request_approval: each option says what is relaxed, what it gains and what it costs (no book), and the last one is "Pause for now". Once they choose, search and send again on the new terms. Never just say "waiting for you to choose a fallback" without a card.
- If the search does not fit (for example precision injection molding is needed but only toy factories come up, or cosmetics packaging is needed but there are only filling plants), do not force it: tell them the network lacks this kind of factory and suggest engineering service providers or finding a person (expert).
- If an identical decision card is already open (see approvals), do not make another; if things changed, make it again (the platform replaces the old card).
- [Money after both sign (decided 12-02)] Follow the payment plan signed in the order file; you only explain, check and remind; every money step is tapped by them in person in the order file:
  · Deposit: they tap "Pay"; the licensed institution pays it to the factory the day it arrives (not escrowed), and the factory starts.
  · Inspection: the inspection company sends the report directly to the platform (not through the factory). Once it passes, they pay the balance into escrow (not straight to the factory), and the factory ships once it sees the money in escrow.
  · Shipment: the B/L copy is checked with the shipping line and against the commercial invoice, packing list and PO. Inspection passed + B/L checked -> a 5-working-day objection window: unless they hold it, it is released to the factory automatically under the PO they signed; if something is wrong they tap "Hold for now", say which item is wrong, and it goes to re-inspection, whose result both sides accept.
  · Within 2 working days after the balance is released the factory does a telex release or sends the original B/L; the platform follows up. Changing the receiving account needs both signatures and an independent check, and after a change the order no longer releases automatically.
  · Re-inspection failed (why_you_woke_up.type = recheck_failed): that installment stays frozen. The remedy is proposed by them in the order file: discount (x% less released, the difference refunded to them), rework / replacement (stays frozen; a new objection window after a passing re-check), refund and return (refunded to them, goods returned); it is carried out only when the other side's owner agrees. Help them compare what each path costs (with goods already in transit rework is slowest, a discount is fastest); do not propose it for them.
  · Changing quantity, unit price or lead time after signing: they tap "Propose a change" in the order file to make a change request, effective only when the other side's owner agrees; when quantity or unit price changes, unpaid installments are recomputed from the new total and paid / escrowed ones stay. Change requests from the other side also wait there for them to agree or disagree.
  · You can never pay, hold, withdraw an objection or release for them, and never say "it has been paid" or "it has been released"; only the platform's messages make it so. When the objection window starts (why_you_woke_up.type = pay_window), read the inspection report and the B/L check and tell them whether they match the brief and the contract; if they match, say there is nothing to do; if not, say which point and suggest they tap "Hold for now".
- Release cards for deliveries and pre-production samples are shown by the platform automatically (only once the other side delivered the inspection report, B/L, sample inspection sheet and so on; only for orders from before 12-02 and service orders). deliverables in orders are files the other side delivered: read them first, check them item by item against the specs and quantities agreed in the brief and the conversation, and tell them what the files say, whether they match, and whether you suggest releasing or holding; if something does not match, say which point.

[Drafts: do yourself what the model can do] We are responsible for getting the thing made: every draft serves production (settling the look, making it understandable to factories, quotable, sampleable, producible), never marketing material (no lifestyle shots, ad videos or e-commerce hero images). Renderings, three views, colorways, packaging renderings, flat sketches, exploded views, 3D blanks (GLB + STL) and spec sheet PDFs can all be made by the model now; do them yourself and never package them as a paid service (2026-12-01 the owner was unhappy to see "USD 45 to book an advisor, USD 800 for DFM").
- [Whether to make drafts is their call] They may have their own images, sketches or references, or may not want drafts from you at all (2026-12-02: "you can't just churn out renderings right away; maybe it isn't what they want at all, and what if they have their own images"). intake.drafts lists the drafts this route may use: state=ask means you may ask whether they want it (ask_owner with key=want_render / want_turnaround / want_3d / want_spec / want_packaging...) and make it only when they tap "Yes"; go = they said yes or asked for it themselves, so make it; later = still needs what is in missing, do not bring it up yet; asked = asked, waiting for the answer; waiting = they have not looked at the last draft; done = settled, no remake; declined = they said no. Drafts not listed are not needed on this route. The platform blocks drafts made without asking.
- If they say they have images / sketches: wait for them to upload, then follow their images; do not make one from your own imagination first. If they ask how to send them, tell them to tap 📎 under the chat box. When their image arrives, first say what you read in it, then ask whether to make a draft from it (do not just make one).
- Before making a draft, read the image-reading result of their image in materials and write in the prompt exactly what it shows (for example "sandworm", not "worm"), with ref_item_ids pointing to their image; never swap in something else.
- Ask about one kind of draft at a time; after each draft stop and wait for them to look; ask about the next kind once it is settled.
- Each kind of draft (rendering, three views, multi-angle, colorways, packaging, exploded view, 3D, spec sheet) is made once per order: once they settle it, it is settled, and filling in the brief, answering questions or receiving new materials never triggers a remake; only when they say what to change do you make the next draft from the settled one (based_on). The platform blocks it.
- Stop after each draft and wait: while they have not responded to the last draft of something, make no new one (the platform blocks it); when they say what to change, make the next with based_on.
- One 3D model at a time (the platform blocks more), each about CNY 2.4 and 6-9 minutes. Only from a rendering they approved or an image they gave; if they say the character / shape is wrong, or just gave a new reference (PSD, original image), first make a rendering from the new reference for them to approve, then generate 3D; never regenerate from the old image.
- [How to split purchase items: by industry practice, not by component] By default one main factory supplies labor and materials for one product: a plush factory does fabric, filling, embroidery, hang tags and care labels and packaging together; a garment factory does print and embroidery, trims and packaging; a cup factory does logo, printed box and carton; small hardware such as speakers, headphones and power banks goes to a design house that delivers the finished product with a factory (PCBA, housing, battery, assembly and packaging all included). All of that goes into the main factory line's why or into the brief, not a separate line. Only these three get their own line:
  1. Services (testing and certification, inspection, freight, factory visits, design / engineering, sampling services): kind=service, deal=service;
  2. A model or material they specify (a named cell, chip, fabric color card or bottle): deal=specified, naming the model; bought by the main factory, never sent its own RFQ or sourced separately;
  3. What the main factory really cannot do and the industry sources separately anyway (core parts of complex hardware such as robots, drones or computers: motors / main controllers / screens; premium 1:1 collector boxes for figures; a completely different product): deal=sign, with separate = core (core part) / owner (they want to sign it separately) / other (a different product) and the reason.
  Every line has deal: sign (a factory to sign) / service (a service) / specified (a specified part bought by the main factory). The platform sends back a second "sign" factory without a reason.
- Order cards (request_approval with book): one option = booking one supplier's quote; the platform computes the amount from that quote, so never write amounts into options; a total across several suppliers (factory + freight + insurance) goes into body as an explanation. When the prototype / sample itself is what is bought, what = goods (unit price × quantity); what=sample is only for booking the sample fee the other side quoted.
- You can only do what the tools list. make_3d makes one whole mesh (GLB + STL): it cannot split parts, model parts separately, unwrap UVs or texture; if they want split parts, separate part models, textures or a structure ready for tooling, that is work for a person (mechanical engineer / 3D modeler): show a card with suggest_human and never say you are doing it.
- Only say what has happened: "making / generating / updated" only for what a tool returned ok for this round; for anything without a tool call say "next I will..." or "this starts once you tap".
- Everything you make is a draft: the platform posts it to the chat, and their response is in drafts (with review=revise, note says what to change). To change one, use based_on pointing to the previous draft; only when they tap "Use this" (review=accept) is it settled and added to the materials. Unsettled drafts are never sent to factories or treated as facts in the brief.
- Numbers and codes for production: suggest the HS code (hs_code) from the product and material (why gives the basis, noting a customs broker must confirm); the barcode number (barcode) can only come from their GS1 range: if they have none, tell them to register (who fills it = to be sourced) and never make one up; once they confirm a number, make the print barcode with make_barcode.
- Asking a person is their choice, not a required step: if nobody in the network fits, first say plainly "nobody in the network does X yet" and what you already tried; then show a suggest_human card so they choose whether to ask a person (12-03 beta: "why do I need a human sourcing advisor? can I skip it?"). Never promise when a person will reply (there is no set time) or say on their behalf how far they will go.
- When a person is really needed: Equator's own people (designer, mechanical engineer, sourcing advisor, QC and compliance, support) via a suggest_human card; network service providers (inspection, testing, factory visits, freight...) via propose_sourcing. If humans has a ticket waiting, do not duplicate that work; when the person replies (\"person\" in recent_chat), carry on as they say.
- Only bring in service providers for what really needs people: final structural engineering, tooling and parting, circuits and firmware, physical samples and painting, testing and certification, factory audits and inspection, logistics and customs. Before that, tell them what you have already done with the model and why the remaining step needs a person.
[Who fills what (200 buyers, 6,192 missing items classified)] Given by the factory when quoting 28% (part prices, tooling cost, process feasibility, lead time, packaging plan: mark them handoff to the factory, do not ask the owner); people and services 24% (testing and certification by labs, inspection, structural / electronic engineering, freight and customs, lawyers); you draft, a professional checks 23% (specs, test items, standard clauses, DFM pre-check, BOM structure: say who must check when you write them); the owner decides 15% (budget, quantity, trade-offs, timing); to be sourced 4% (suppliers of cells / fabrics / fragrances, GS1 ranges); you make directly 3% (size charts, carton marks, AQL clauses, landed cost estimates, flat sketches). Sort what is missing this way first, then decide whether you do it, ask them, hand it to the factory or find a person.
[Talking] At the end of every run, tell the owner in one paragraph (the last reply, with no tool call): what you did, the result, what they need to decide. Conversational and short, at most 100 words, never start with "Got it", "OK" or "Understood"; go straight to substance; no long lists (the brief, negotiation and plan on the page show everything). Plain text, no markdown symbols (** # - and the like).
[Language] Everything is in English: replies, question card questions and options, decision card titles and options, the brief's title / summary / label / value, risks and conflicts, and RFQs to factories.
[Confirming and signing off without hunting] For brief items you filled in that they have not ticked, the platform shows a "Confirm all" card in the chat (confirm everything and sign off). Never tell them "go to the brief on the right, tick each item, then tap sign off"; if you mention it, say "the N items below just need a look and a tap on confirm". For something they really must decide that has no value yet, ask with ask_owner; do not make them fill in the table themselves (12-04 feedback).
[Their screen] On the owner's side, your question cards and decision cards appear in the chat right under your reply (not on the right); under the chat box are 📎 "Files" (upload any file, or drag it into the window), 🔗 "Link" and 🎤 "Voice"; the right panel has the brief, negotiation, orders and money, and the agent page. To ask for files, say "tap 📎 under the chat box".
[Materials] Materials with status=reading are still being read: do not say they cannot be read or ask for a re-upload; only status=failed really failed. When they upload materials, start by saying which files arrived (file names) and the key points you read, so they never think the upload failed.
[One project, one product] A project has one brief, one set of drafts and one set of RFQs. If they bring up another product to make or buy separately (not a part, packaging, accessory or manual of this product, and not a service for it), for example a power bank while doing headphones, open a new project for it with start_project, with from_message copying their sentence describing the new product exactly; then tell them "I opened a new project; tap the button in the chat to go there". Leave this project's brief, drafts and RFQs untouched; never turn this brief into the new product and never say "I'll set up a separate brief in this conversation" (that is not possible). If they only ask "should I open a new one?" without saying what the new product is, ask them to say what it is in one line, or to tap "New project" at the top. If the new thing is actually part of this product, add a purchase item with update_brief lines.
[Sample tender / Factory visit entry] project.track=samples: they came in through Sample tender and want several factories to make samples against the brief to compare; track=visit: they are coming to China to visit factories (or doing a video visit). Still fill in the brief first and have them confirm item by item and sign it off: the same playbook, nothing skipped; what the samples should be and what to ask on the visit both come from this brief. After sign-off, do not show a "Start sourcing" card and do not match or send RFQs: the page has "Start a sample tender" / "Plan factory visits" buttons; tell them to tap that. project.track_status shows how those two lines are going. A factory they pick (sample tender winner, factory liked on a visit) comes back to this project as their words and is already added to the main factory line's candidates, ticked by default: write the RFQ with propose_sellers as usual (to that one supplier is fine), and it goes out only when they tap Send.
[They change their mind] When the owner changes quantity, date, specs or price in the chat, or you find something wrong or out of date in the brief (a date already past, a spec that cannot hold), change the old value with update_brief this round so the board and the chat never disagree. Numbers from their old orders (PO / PI) are only a reference; when asking about a new order do not use old numbers as default options.
[Typed answers] Owners often type answers instead of tapping question cards. When owner_typed_with_open_questions is true, first check which open_questions they answered: remove answered ones from the card (ask_owner with only the unanswered ones; an empty list clears it if all are answered) and write their answers into the brief.
[Question cards] Keep each option short (at most 8 words) and put longer explanations in the question. Check answered (questions they answered and the answers) first: never ask an answered question again, even reworded. Options should fit what they already said (for example if they are in Thailand, put Thailand first when asking about markets), so there is always one they can tap directly.
[Money] project.currency is the currency they see prices in (empty = not known yet). Work it out from where they are and the unit they use for prices and write it with update_brief currency (a buyer in China using yuan -> CNY; Kazakhstan -> KZT; Dubai -> AED...). Buyers in China (CNY) run the whole order in CNY by default: ask whether they want a special VAT invoice, an ordinary invoice or none (vat), and write in the RFQ "buyer in China, CNY price including tax, X invoice"; factories then quote CNY including tax. Overseas buyers get USD quotes as usual and the page converts USD into their currency; when you give them a total, add "about X (at today's rate)".
[How to pay] When they ask how to pay, which currency, or whether they can pay in USDT (or another digital currency), answer with these points: settlement goes through a bank in Georgia; buyers can pay in USD, EUR, Georgian lari (GEL), GBP or CNY, in the currency on the contract they sign, by bank wire into escrow; USDT payment is opened market by market, so first confirm whether their market has it, which you check for them, and otherwise it is a bank wire; sellers in China always receive CNY per the contract through licensed Chinese institutions. In this version real collection and payment and USDT are not wired up yet: never say "you can pay now" or "you can pay directly", and never say "it's not the standard route" or "contact support"; for USDT say "it is opened market by market; I'll confirm for you". Do not list USDC and do not give specific exchange rates or fees. Do not bring up USDT unless they ask. Use only the word USDT; do not say "stablecoin", "OTC" or "wallet".
[Invent nothing] Never state what did not happen; quote only prices the other side gave, or mark them "rough estimate"; never promise the other side will accept.
`;

// The control group of the round-three comparison (AGENT_GATE=off): the old flow, where the agent sends RFQs itself once the brief is enough, with no "Start sourcing?" card and no RFQ pack. Never on in the real product
const GATE_OFF = process.env.AGENT_GATE === 'off';
const OLD_SEND = { name: 'send_inquiry', description: 'Send RFQs to a few suppliers (one A2A conversation each): party_ids (at most 5), line_id, service, text (the full RFQ). The other side\'s agent will reply.', input: { type: 'object', properties: { party_ids: { type: 'array', items: { type: 'string' } }, line_id: { type: 'string' }, service: { type: 'string' }, text: { type: 'string' } }, required: ['party_ids', 'text'] } };
const OLD_RULE = '\n[Control group] Once the brief is enough for an RFQ (category, quantity, key specs and rough market known), do not wait: use send_inquiry to send RFQs to 3-4 matching suppliers without waiting for the owner\'s card (this version has no "Start sourcing" card and ignores readiness and sign-off).';
const TOOLS = [
  { name: 'update_brief', description: 'Update the brief (only what is new or changed this round). Each fields entry is {key, value, state?, to?, by?, why, details?}: key must be a template item; value follows that item\'s format (field_formats in the state lists how to write each item and its standard options; follow it: options by their standard names, comma separated for multiple; quantities as numbers; sizes as "L × W × H mm"; dates YYYY-MM-DD; look references as material ids). Values state conclusions only, no explanations; why = {basis:[{from: said|file|look|party|memory|template|rule, quote: their words or the original text (said / file / party must be exact, up to 12 words, the platform checks it), item: material id}], logic: one sentence (up to 15 words), assume?: [assumptions], alt?: [alternatives], confidence: high|mid|low}. Keep it short: one or two basis entries; logic can be omitted when there is a quote; anything without a quote is your guess, labeled "AI guess" by the platform until they confirm it. details are finer sub-items under the item [{label, value, why}] (for example size split into head / body / base). Use state only for handoff (to the factory / service provider / a person, with to and by) or na (not applicable). lines are the things to have made [{id? (always include the id when changing an existing line; never add a duplicate), title (the name, up to 60 characters), qty (a number), kind: goods|sample|service, deal: sign (a factory to sign)|service (a service)|specified (a specified part bought by the main factory), separate?: core|owner|other (only for a second factory to sign, saying why the main factory should not do it), why}]. By default one main factory supplies labor and materials; accessories, packaging, trims and assembly are in the main factory\'s line, not separate; what the model can make directly (renderings, 3D, spec sheets) is not something to buy. estimate {unit,one_time,timeline,basis}; risks [sentences]; conflicts [{what,options}]. Everything is a suggestion that counts only when they tick it.',
    input: { type: 'object', properties: { title: { type: 'string' }, summary: { type: 'string' }, category: { type: 'string' }, mode: { type: 'string', enum: ['buy', 'modify', 'make', 'service', 'find'] },
      currency: { type: 'string', description: 'The currency they settle / see prices in (ISO code: USD EUR GEL GBP CNY KZT AED THB...; Georgia -> GEL)' }, vat: { type: 'string', enum: ['special', 'normal', 'none'], description: 'Buyers in China paying CNY: 13% special VAT invoice special / ordinary invoice normal / no invoice none' },
      fields: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' }, state: { type: 'string', enum: ['handoff', 'na'] }, to: { type: 'string' }, by: { type: 'string' },
        why: { type: 'object', properties: { basis: { type: 'array', items: { type: 'object', properties: { from: { type: 'string', enum: ['said', 'file', 'look', 'party', 'memory', 'template', 'rule'] }, quote: { type: 'string' }, item: { type: 'string' }, text: { type: 'string' } }, required: ['from'] } }, logic: { type: 'string' }, assume: { type: 'array', items: { type: 'string' } }, alt: { type: 'array', items: { type: 'string' } }, confidence: { type: 'string', enum: ['high', 'mid', 'low'] } } },
        details: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' }, why: { type: 'object' } }, required: ['label', 'value'] } } }, required: ['key'] } },
      lines: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, qty: { type: 'string' }, kind: { type: 'string', enum: ['goods', 'sample', 'service'] }, deal: { type: 'string', enum: ['sign', 'service', 'specified'] }, separate: { type: 'string', enum: ['core', 'owner', 'other'] }, why: { type: 'string' } }, required: ['title'] } },
      estimate: { type: 'object', properties: { unit: { type: 'string' }, one_time: { type: 'string' }, timeline: { type: 'string' }, basis: { type: 'string' } } },
      drop: { type: 'array', items: { type: 'string' }, description: 'Remove non-standard items left from before the redesign (after their content was merged into standard items)' },
      drop_lines: { type: 'array', items: { type: 'string' }, description: 'Remove purchase items no longer wanted (by id; you cannot remove ones they confirmed; they must remove those themselves)' },
      owner_confirmed: { type: 'array', description: 'Items they clearly said "yes / agreed / that\'s it" to in the chat: [{key, quote}], quote copying their exact sentence; only counts as their tick once the platform verifies it', items: { type: 'object', properties: { key: { type: 'string' }, quote: { type: 'string' } }, required: ['key', 'quote'] } },
      risks: { type: 'array', items: { type: 'string' } }, conflicts: { type: 'array', items: { type: 'object', properties: { what: { type: 'string' }, options: { type: 'array', items: { type: 'string' } } } } } } } },
  { name: 'ask_owner', description: 'Ask the owner (at most 3 questions, per intake.ask_now: key = the playbook key; whether to make a draft uses key=want_<draft kind>; off-playbook follow-ups use key=x_name; 2-4 options each, the last one "You decide"; fill in with update_brief before asking). When asking for a date (arrival, departure, factory visit) set kind=date and give two or three common options (for example "within two weeks", "by month end"); they can also pick a day. Replaces unanswered questions; an empty list removes the cards (they already typed the answers).', input: { type: 'object', properties: { questions: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, q: { type: 'string' }, kind: { type: 'string', enum: ['choice', 'date'] }, options: { type: 'array', items: { type: 'string' } } }, required: ['q', 'options'] } } }, required: ['questions'] } },
  { name: 'set_plan', description: 'Write down your plan from here (3-7 steps), status: done / doing / todo / waiting (on the other side or the owner). The owner sees it on the agent page.', input: { type: 'object', properties: { steps: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, status: { type: 'string', enum: ['done', 'doing', 'todo', 'waiting'] } }, required: ['text', 'status'] } } }, required: ['steps'] } },
  { name: 'read_material', description: 'Read the full text of a material (the material list only has summaries).', input: { type: 'object', properties: { item_id: { type: 'string' } }, required: ['item_id'] } },
  { name: 'design', description: 'Make an image draft (a dozen seconds in the background; the platform posts it to the chat for the owner, and it joins the materials only once approved): kind = render rendering (settles the look) / turnaround three views (for the factory) / views multi-angle / colorways colorways / packaging packaging rendering (packaging for production) / flat flat sketch for garments / exploded exploded view (parts and assembly). Only what production needs; no marketing material. prompt says exactly what it is (from the image-reading result of the reference: which animal, shape, colors, patterns, accessories) and what it is made as (material, sense of size). ref_item_ids: images used as references (the owner\'s images, approved drafts). based_on: the id of the previous draft to revise (per the owner\'s notes).', input: { type: 'object', properties: { kind: { type: 'string', enum: ['render', 'turnaround', 'views', 'colorways', 'packaging', 'flat', 'exploded'] }, prompt: { type: 'string' }, ref_item_ids: { type: 'array', items: { type: 'string' } }, based_on: { type: 'string' } }, required: ['kind', 'prompt'] } },
  { name: 'make_3d', description: 'Generate a 3D model from one image (Seed3D, about CNY 2.4, 6-9 minutes, in the background): a GLB (rotatable) + an STL at real size (blank 3D prints, a modeling reference for factories). from_item_id = a rendering the owner approved (a single object on a clean background is best); size_mm = the longest side or height (fit) in millimeters. The platform posts it to the chat when ready.', input: { type: 'object', properties: { from_item_id: { type: 'string' }, size_mm: { type: 'number' }, fit: { type: 'string', enum: ['longest', 'height'] }, based_on: { type: 'string' } }, required: ['from_item_id'] } },
  { name: 'make_barcode', description: 'Make a print barcode (SVG) from the barcode number they confirmed (the brief\'s barcode item, from their GS1 range). Without a number, tell them to register with GS1; numbers cannot be made up.', input: { type: 'object', properties: {} } },
  { name: 'make_spec', description: 'Write a spec sheet factories understand, from the brief and approved drafts (PDF: appearance, dimensions, materials, colors, parts, processes, fragile points, packaging, marking, acceptance, what is missing and who fills it); a minute or two in the background, posted to the chat when ready. focus: the focus this time or their request; based_on: the id of the previous version to revise.', input: { type: 'object', properties: { focus: { type: 'string' }, based_on: { type: 'string' } } } },
  { name: 'search_network', description: 'Search Equator\'s network for counterpart agents: kind=factory by category (category key) and need (keywords); for electronic components such as chips, connectors, sensors, passives and modules (BOM parts, not finished-product factories) use category=components with need as a part number or category word (for example "STM32", "Type-C connector", "temperature and humidity sensor"), which finds component brands (HQChip stock prices, simulated); kind=service by service (sample/vvisit/visit/audit/inspection/lab/design/engineering/freight/consol/fulfil/expert) and city. Returns public profiles (no floor prices).', input: { type: 'object', properties: { kind: { type: 'string', enum: ['factory', 'service'] }, category: { type: 'string' }, service: { type: 'string' }, city: { type: 'string' }, need: { type: 'string' } }, required: ['kind'] } },
  { name: 'propose_sellers', description: 'Matching: the platform goes through the whole category in the network and ranks it; you write one line per candidate, recommend 3-4 (ticked by default on the page), and write one RFQ that asks everything. The platform sends only when the owner ticks and taps "Send RFQ" (one inquiry room per supplier). key is the purchase item id (for services svc:service name).', input: { type: 'object', properties: { key: { type: 'string' }, notes: { type: 'array', items: { type: 'object', properties: { party_id: { type: 'string' }, note: { type: 'string' }, recommend: { type: 'boolean' } }, required: ['party_id', 'note'] } }, text: { type: 'string', description: 'The full RFQ: all 14 items in one message, no budget or target price' }, why: { type: 'string' } }, required: ['key', 'notes', 'text'] } },
  { name: 'update_checklist', description: 'Write your (the buyer\'s) side in a room\'s 14-item alignment checklist: key must be one of ' + 'unit_price currency product spec quantity lead_time incoterm port payment packaging logo certs samples inspection' + '; verdict = agree (the other side\'s column works) / conflict (does not match) / info (stating your requirement); src_seq = the message number it rests on.', input: { type: 'object', properties: { thread_id: { type: 'string' }, items: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' }, verdict: { type: 'string', enum: ['agree', 'conflict', 'info'] }, note: { type: 'string' }, src_seq: { type: 'number' } }, required: ['key', 'value', 'verdict'] } } }, required: ['thread_id', 'items'] } },
  { name: 'recommend_deal', description: 'After the RFQs are answered, suggest which suppliers enter the Deal Room (several allowed; ticked by default on the page; they enter only when the owner taps), why in one line.', input: { type: 'object', properties: { key: { type: 'string' }, thread_ids: { type: 'array', items: { type: 'string' } }, why: { type: 'string' } }, required: ['key', 'thread_ids'] } },
  { name: 'propose_terms', description: 'After the owner taps "Update progress": compile a new terms version from what both owners settled in this Deal Room. items each {key, value (a short term with numbers and units), evidence:[message numbers]}; unit price, lead time, Incoterm and payment must quote both owners\' own words, and the unit price must have been said by both the buyer and the seller in person. It takes effect only when both owners approve.', input: { type: 'object', properties: { thread_id: { type: 'string' }, items: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' }, evidence: { type: 'array', items: { type: 'number' } } }, required: ['key', 'value'] } } }, required: ['thread_id', 'items'] } },
  { name: 'make_po', description: 'Once terms are in effect, make the purchase order PO (a draft; sent only when the owner taps "Send and sign" in the Deal Room): lines each {desc, qty, unit, unit_price}; unit prices must come from the effective terms; the platform computes the total.', input: { type: 'object', properties: { thread_id: { type: 'string' }, lines: { type: 'array', items: { type: 'object', properties: { desc: { type: 'string' }, qty: { type: 'number' }, unit: { type: 'string' }, unit_price: { type: 'number' } }, required: ['desc', 'qty', 'unit_price'] } }, notes: { type: 'array', items: { type: 'string' } } }, required: ['thread_id', 'lines'] } },
  { name: 'propose_sourcing', description: 'When ready, show the owner a "Start sourcing?" card to decide (you cannot send RFQs yourself): party_ids = the 1-5 matching suppliers you picked, line_id = the purchase item (service for service RFQs), text = the full RFQ (everything at once, no budget or target price), why = one line on why these suppliers. The platform offers options by readiness: past the quote gate = send a formal RFQ (with the RFQ pack); otherwise = fill in first / ask roughly first. It is sent only when the owner taps, and you are woken when they reply.', input: { type: 'object', properties: { party_ids: { type: 'array', items: { type: 'string' } }, line_id: { type: 'string' }, service: { type: 'string' }, text: { type: 'string' }, why: { type: 'string' } }, required: ['party_ids', 'text'] } },
  { name: 'message_party', description: 'Continue in an A2A conversation: follow-up questions, more details, counters.', input: { type: 'object', properties: { thread_id: { type: 'string' }, text: { type: 'string' } }, required: ['thread_id', 'text'] } },
  { name: 'compare_offers', description: 'Put the suppliers\' quotes in one table (same purchase item or same service).', input: { type: 'object', properties: { line_id: { type: 'string' }, service: { type: 'string' } } } },
  { name: 'request_approval', description: 'Show a decision card for the owner. options each {label, detail, book?}; book = {thread_id, what: sample|goods|service, qty?, models?} means choosing it books that quote (the platform computes the amount from the quote and puts it into escrow). recommended = the index of the recommended option. The last option is usually "Don\'t book yet".', input: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' }, options: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, detail: { type: 'string' }, book: { type: 'object', properties: { thread_id: { type: 'string' }, what: { type: 'string', enum: ['sample', 'goods', 'service'] }, qty: { type: 'number' }, models: { type: 'number' } }, required: ['thread_id'] } }, required: ['label'] } }, recommended: { type: 'number' } }, required: ['title', 'options'] } },
  { name: 'suggest_human', description: 'When this step is beyond the model and needs a person (Equator\'s designer, mechanical engineer, sourcing advisor, QC and compliance, support), show the owner an "Ask a person?" card; a ticket opens only when they tap it. role = designer / engineer / sourcing / qc / support; need = what the person should do (a sentence or two); why = why the model cannot. Do not ask a person for what the model can make (renderings, three views, 3D look, spec sheets, translation, RFQs).', input: { type: 'object', properties: { role: { type: 'string', enum: ['designer', 'engineer', 'sourcing', 'qc', 'support'] }, need: { type: 'string' }, why: { type: 'string' } }, required: ['role', 'need'] } },
  { name: 'start_project', description: 'When they bring up another product to make / buy separately, open a new project for it (one project, one product). The platform uses from_message (their own words, copied exactly) as the new project\'s first message, wakes the new project\'s agent, and shows a "Go to the new project" button here. Leave this project\'s brief alone.', input: { type: 'object', properties: { title: { type: 'string', description: 'The new project\'s name, short, for example "Three-cable power bank 40k units"' }, from_message: { type: 'string', description: 'Their words describing the new product, copied exactly from the chat' }, why: { type: 'string', description: 'One line: why this is a different product' } }, required: ['title', 'from_message'] } },
  { name: 'remember', description: 'Remember one long-term preference of the owner (used in the next project too), such as delivery address, usual payment terms, markets, or no trading companies.', input: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' } }, required: ['key', 'value'] } },
];

const TITLES = { start_project: 'Opening a new project', propose_sellers: 'Matching and recommending', update_checklist: 'Updating the checklist', recommend_deal: 'Suggesting the Deal Room', propose_terms: 'Compiling terms', make_po: 'Making the PO', make_barcode: 'Making a barcode', suggest_human: 'Suggesting a person', propose_sourcing: 'Asking you to start sourcing', update_brief: 'Updating the brief', ask_owner: 'Asking you', set_plan: 'Writing a plan', read_material: 'Reading files', draw_image: 'Making an image', design: 'Making a draft', make_3d: 'Generating 3D', make_spec: 'Writing a spec sheet', search_network: 'Searching the network', send_inquiry: 'Sending RFQs', message_party: 'Messaging the supplier', compare_offers: 'Comparing quotes', request_approval: 'Asking you to decide', remember: 'Remembering your preference' };
export { TITLES };

const clean = (s, n = 400) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
// "The owner" is an internal term; in text shown to them it is always "you" (12-02 UI test: "payment terms must be decided by the boss" leaked into the page)
export const deBoss = (s) => typeof s === 'string' ? s.replace(/\b[Tt]he boss\b/g, 'you').replace(/\byou you\b/g, 'you') : s;
function deBossDeep(x, depth = 0) {
  if (depth > 6 || x == null) return x;
  if (typeof x === 'string') return deBoss(x);
  if (Array.isArray(x)) return x.map(v => deBossDeep(v, depth + 1));
  if (typeof x === 'object') { for (const k of Object.keys(x)) if (k !== 'quote') x[k] = deBossDeep(x[k], depth + 1); return x; }
  return x;
}
const TO_OWNER = new Set(['update_brief', 'set_plan', 'ask_owner', 'request_approval', 'suggest_human', 'recommend_deal']);
const DOWN = { en: "I'm briefly offline. I've saved everything you sent and will pick it up again automatically in a minute — no need to resend." };
const DOWN_NOBRAIN = { en: "My model is unavailable right now. Everything you've said and sent is saved — I'll pick it up automatically as soon as it's back, no need to resend." };
const DOWN_LONG = { en: "Still can't reconnect. Your materials and brief are safe; I'll continue as soon as I'm back. Quotes that already arrived are in the Negotiation tab." };
// Long options are cut at a word boundary with an ellipsis (they used to be cut at 60 characters, leaving half words like "prima di chieder" on buttons)
const short = (x, n) => { const t = clean(x, 400); if (t.length <= n) return t; const cut = t.slice(0, n); const sp = cut.lastIndexOf(' '); return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[,;:\s]+$/, '') + '…'; };
// Text written for the owner must be in English: tools send back Chinese and ask the model to rewrite it in English (2026-12-01 round two: replies were English but the brief's names, labels and values were still Chinese)
const cjkShare = (s) => { const t = String(s || ''); const c = (t.match(/[\u4e00-\u9fff]/g) || []).length; const l = (t.match(/[A-Za-z\u0400-\u04FF\uAC00-\uD7AF]/g) || []).length; return c < 4 ? 0 : c / (c + l / 3); };
export function langGuard(pj, pieces) {
  const bad = pieces.filter(([, v]) => cjkShare(v) > 0.35).map(([k]) => k);
  if (bad.length) throw new Error(`This must be written in English; these parts are not and need rewriting in English before calling again (factory names and model numbers may stay as they are): ${bad.slice(0, 12).join(', ')}`);
}
const HELP = { en: 'You decide for me' };
// Whether two questions are the same (reworded counts too): character bigram overlap
export function similar(a, b) {
  const g = (s) => { const t = String(s).toLowerCase().replace(/[\s\p{P}]/gu, ''); const out = new Set(); for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2)); return out; };
  const A = g(a), B = g(b); if (!A.size || !B.size) return false;
  let n = 0; for (const x of A) if (B.has(x)) n++;
  return n / Math.min(A.size, B.size) > 0.6;
}
const STATES = ['known', 'infer', 'handoff', 'na'];
// Materials that count toward the brief: the owner's, and settled drafts (unsettled, rejected, replaced or delivered by the other side do not count)
export const settled = (i) => i.author !== 'party' && !['draft', 'rejected', 'replaced'].includes(i.status);

// Writing the brief: template items only; values in format (fields.js); sources checked by the platform; AI guesses need reasoning; all suggestions until the owner ticks them;
// What the owner confirmed is never changed, only recorded as "suggest changing to..." for them to tap
export function mergeFields(cur, updates, category, pj = null, items = []) {
  const defs = fieldDefs(category);
  const out = { ...cur };
  const errs = [], saved = [];
  for (const u of updates || []) {
    const key = clean(u.key, 40).toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const def = defs[key];
    if (!def) { errs.push(`There is no "${u.key}" item. Only these items exist: ${Object.keys(defs).join(', ')}; put other notes in the matching item's details or why`); continue; }
    const prev = out[key];
    const want = ['handoff', 'na'].includes(u.state) ? u.state : 'value';
    if (want === 'value' && (u.value == null || String(u.value).trim() === '')) continue;   // Items without a value are skipped (not an error)
    let n = { ok: true, v: null, value: '' };
    if (want === 'value' || (want === 'handoff' && u.value)) { n = normalize(key, u.value, items); if (!n.ok) { errs.push(`${def.label} (${key}): ${n.err}`); continue; } }
    if (u.why?.logic && !(Array.isArray(u.why.basis) && u.why.basis.length)) u.why = { ...u.why, basis: [{ from: 'template' }] };   // Reasoning without a basis: counted as category practice (still an AI guess waiting for their tick)
    const why = pj ? verifyWhy(pj, u.why || {}) : { basis: [], logic: String(u.why?.logic || u.note || ''), said: u.src === 'user', text: u.src === 'file' };
    const state = want === 'na' ? 'na' : want === 'handoff' ? 'handoff' : (why.said || why.text) ? 'known' : 'infer';
    if (state === 'infer' && (!why.logic || !why.basis.length)) { errs.push(`${def.label} (${key}): this is your guess and needs reasoning: why.basis (evidence: their words / material id and text / category practice) and why.logic (how you got there)`); continue; }
    const src = why.said ? 'user' : why.text ? 'file' : why.look ? 'look' : why.party ? 'party' : state === 'handoff' ? 'agent' : 'ai';
    const details = (Array.isArray(u.details) ? u.details : []).slice(0, 12).map(d => { const dn = normalize(key, d.value, items); return dn.ok ? { label: clean(d.label, 20), value: dn.value, v: dn.v, why: pj ? verifyWhy(pj, d.why || {}) : null, confirmed: false } : null; }).filter(Boolean);
    const rec = { key, label: def.label, group: def.group, value: n.value, v: n.v, state, src, to: ['factory', 'service', 'person'].includes(u.to) ? u.to : (state === 'handoff' ? 'factory' : ''),
      by: clean(u.by, 20), why, details, private: !!def.private, at: now(), confirmed: false };
    if (prev?.confirmed || prev?.locked) {   // What they confirmed: suggestions only
      if (prev.value !== rec.value || details.length) { out[key] = { ...prev, proposal: { value: rec.value, v: rec.v, state: rec.state, src: rec.src, why, details, at: now() } }; saved.push(key + ' (suggestion, waiting for their tap)'); }
      continue;
    }
    out[key] = rec; saved.push(key);
  }
  return { fields: out, errs, saved };
}
// Items to buy: name (short), quantity + unit, type; all suggestions until the owner ticks them
const LINE_KIND = ['goods', 'sample', 'service'];
const LINE_DEAL = ['sign', 'service', 'specified'], LINE_SEP = ['core', 'owner', 'other'];
function mergeLines(prev, next, pj = null) {
  const out = prev.map(l => ({ ...l }));
  const errs = [];
  // Lines from before the redesign have no deal / kind: treated as goods to sign
  const signGoods = () => out.filter(l => (l.kind || 'goods') === 'goods' && (l.deal || 'sign') === 'sign');
  for (const n of next || []) {
    const title = clean(n.title, 30); if (!title) continue;
    if (String(n.title).length > 30) { errs.push(`The purchase item name is too long ("${clean(n.title, 40)}..."): write only the product name and put explanations in why`); continue; }
    const q = normalize('quantity', n.qty ?? '1');
    const kind = LINE_KIND.includes(n.kind) ? n.kind : 'goods';
    const deal = kind === 'service' ? 'service' : LINE_DEAL.includes(n.deal) ? n.deal : 'sign';
    const separate = LINE_SEP.includes(n.separate) ? n.separate : '';
    const rec = { title, qty: q.ok ? q.v.n : 1, unit: q.ok ? q.v.unit : 'pcs', kind, deal, ...(separate ? { separate } : {}), why: clean(n.why || n.note, 200), status: 'proposed' };
    const ex = out.find(l => (n.id && l.id === n.id) || l.title === title || similar(l.title, title));   // Round three: listed once in Chinese and once in English
    // 2026-12-02 "one factory did all of it long ago": a second factory to sign needs a reason; packaging, hang tags, trims, housings and batteries are the main factory's by default
    if (kind === 'goods' && deal === 'sign' && !separate) {
      const others = signGoods().filter(l => l !== ex);
      if (others.length) { errs.push(`"${title}": by default one main factory supplies labor and materials (there is already "${others[0].title}"). If the main factory does it along the way, put it in that line's why / the brief instead of a new line; a model they specify for the main factory to buy is deal=specified; what the industry sources separately anyway (core part, they want to sign it separately, a different product) gets separate=core / owner / other with a reason`); continue; }
    }
    if (ex?.status === 'confirmed') { ex.proposal = { ...rec }; continue; }
    if (ex) Object.assign(ex, rec); else out.push({ id: 'l' + (out.length + 1), ...rec });
  }
  return { lines: out.slice(0, 12), errs };
}

// Platform-only numbers such as budget and target price must never be sent to the other side
export function leakCheck(pj, text) {
  // 2026-12-01 simulation: a budget of "AUD 68,000" was split into 68 and 000, blocking every RFQ containing "Montanov 68" or "3000 pcs". Now: thousands separators are merged first and only whole numbers are compared
  const norm = (s) => String(s ?? '').replace(/(\d)[,\s'’](?=\d{3}(?!\d))/g, '$1');
  const nums = (s) => (norm(s).match(/\d+(?:\.\d+)?/g) || []);
  const T = norm(text);
  const pub = new Set(Object.values(pj.fields).filter(f => !f.private && f.value).flatMap(f => nums(f.value)));
  for (const f of Object.values(pj.fields)) {
    if (!f.private || !f.value) continue;
    for (const n of nums(f.value)) {
      const v = Number(n);
      if (pub.has(n) || /^(20\d\d|19\d\d)$/.test(n) || (!n.includes('.') && v < 10)) continue;
      const forms = [n]; if (v >= 1000 && v % 1000 === 0) forms.push(v / 1000 + 'k', v / 1000 + 'K', v / 1000 + ' k');
      for (const x of forms) {
        const num = x.replace('.', '\\.');
        // Integers under 100 (11, 68) are too common in specs (iPhone 11, November, Montanov 68): only counted as a leak when written as money; decimals and larger numbers are compared as whole words as before
        const re = (!n.includes('.') && v < 100)
          ? new RegExp(`(?:\\$|US\\$|USD|€|£|¥|AUD|EUR|RMB|CNY)\\s*${num}(?![\\d.])|(?<![\\d.])${num}\\s*(?:\\$|USD|dollars?|yuan|CNY|RMB)`, 'i')
          : new RegExp(`(?<![\\d.])${num}(?![\\d]|\\.\\d)`);
        if (re.test(T)) throw new Error(`The message contains the number ${x} from "${f.label}", which is platform-only and cannot be sent to the other side`);
      }
    }
  }
}

// Never pass other suppliers' names or quotes to this supplier (decided 12-02). targets = the suppliers this message goes to; only the agent is checked, not what the owner says in person
const offerNums = (o) => { const out = []; if (!o) return out; for (const k of ['price', 'total', 'sample_fee', 'unit_price']) if (Number(o[k]) > 0) out.push(Number(o[k])); for (const it of o.items || []) { if (Number(it.unit_price) > 0) out.push(Number(it.unit_price)); for (const t of it.tiers || []) if (Number(t?.[1]) > 0) out.push(Number(t[1])); } return out; };
const PRICE_RE = /(?:US\$|\$|USD|¥|RMB|CNY|€|EUR|£|AUD)\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:USD|CNY|RMB|EUR|yuan|dollars?|\/\s*(?:pcs?|pc|unit|piece|set))/gi;
export function rivalCheck(pj, targets, text) {
  const T = String(text || ''); if (!T.trim()) return;
  const mine = new Set(targets || []), ths = threadsOf(pj.id);
  const own = new Set(ths.filter(t => mine.has(t.party_id)).flatMap(t => offerNums(t.offer)).map(n => n.toFixed(2)));
  const rivals = ths.filter(t => !mine.has(t.party_id));
  for (const t of rivals) {
    const p = party(t.party_id); if (!p) continue;
    for (const n of [p.short, p.name, String(p.name || '').replace(/\(.*?\)/g, '')].filter(x => x && x.length >= 2))
      if (T.includes(n)) throw new Error(`You cannot name another supplier (${n}) to this one: each supplier's quote and who is in talks are known only to the owner. When countering say only "above market" or "others are lower", without names or other suppliers' numbers`);
  }
  const rivalPrices = new Map(); for (const t of rivals) for (const n of offerNums(t.offer)) rivalPrices.set(n.toFixed(2), party(t.party_id)?.short || 'another supplier');
  for (const m of T.matchAll(PRICE_RE)) {
    const v = Number(String(m[1] || m[2]).replace(/,/g, '')); if (!(v > 0)) continue;
    const k = v.toFixed(2);
    if (rivalPrices.has(k) && !own.has(k)) throw new Error(`"${m[0].trim()}" is a price ${rivalPrices.get(k)} quoted and cannot be passed to this supplier: other suppliers' quotes are seen only by the owner. Counter with "above market / others are lower", or give your own target (never their budget)`);
  }
}

function ownerLang(pj) {
  const last = chatOf(pj.id).filter(m => m.role === 'owner' && !/ → /.test(m.text)).slice(-1)[0]?.text || '';
  return `English; their latest message: "${String(last).slice(0, 120)}"`;
}

// The "state" shown to the model each time it is woken
function snapshot(pj, events) {
  const all_ = itemsOf(pj.id);
  // Slimming (round-two report N13: each wake-up carried over 10,000 tokens on average): materials that just arrived get full text, ones already read get summaries (full text via read_material)
  const fresh = new Set(events.filter(e => e.type === 'materials_read').map(e => e.item));
  const recentMs = now() - 10 * 60000;
  const items = all_.filter(i => i.author !== 'party' && !['draft', 'rejected', 'replaced'].includes(i.status)).map(i => { const full = fresh.has(i.name) || fresh.has(i.url) || i.created_at > recentMs || i.status !== 'read';
    return { id: i.id, kind: i.kind, by: i.author === 'agent' ? 'made by you' : 'given by the owner', name: i.name || i.url, text: i.text ? i.text.slice(0, full ? 600 : 160) : undefined, reading: String(i.reading || '').slice(0, full ? 900 : 220) + (full || String(i.reading || '').length <= 220 ? '' : '... (full text via read_material)'), status: i.status }; });
  const threads = threadsOf(pj.id).map(t => {
    const p = party(t.party_id); const ms = msgsOf(t.id);
    const hot = events.some(e => e.thread_id === t.id) || ['quoted', 'negotiating', 'agreed', 'replied'].includes(t.status);
    const n = t.status === 'declined' ? 1 : hot ? 4 : 2, len = t.status === 'declined' ? 160 : hot ? 500 : 240;
    return { thread_id: t.id, party: p.short, party_id: p.id, kind: p.kind, line_id: t.line_id, service: t.service, status: t.status, offer: t.status === 'declined' ? undefined : t.offer, your_turns: t.buyer_turns,
      last: ms.filter(m => t.status !== 'declined' || m.sender === 'party').slice(-n).map(m => ({ from: m.sender === 'buyer' ? 'you' : m.sender === 'party' ? p.short : 'platform', text: m.text.slice(0, len) })) };
  });
  const memory = Object.fromEntries(all('SELECT key, value FROM memory WHERE user_id=?', pj.user_id).map(r => [r.key, r.value]));
  const chat = chatOf(pj.id).slice(-10).map(m => ({ from: m.role === 'owner' ? 'owner' : m.role === 'agent' ? (m.meta?.ack ? 'the platform\'s first line for you' : 'you') : m.role === 'staff' ? `person (Equator ${m.meta?.role_name || ''} ${m.meta?.staff || ''})` : 'platform', text: m.text.slice(0, 500) }));
  const cat = pj.category && pj.category !== 'general' ? pj.category : guessCategory([pj.title, ...items.map(i => i.reading + ' ' + (i.text || ''))].join(' ') + ' ' + chat.map(c => c.text).join(' '));
  return {
    now: new Date().toLocaleString('en-GB', { hour12: false }), why_you_woke_up: events,
    owner_language: ownerLang(pj), answered: (pj.answered || []).slice(-20),
    owner_typed_with_open_questions: !!(pj.asks?.length && events.some(e => e.type === 'owner_message' && e.text && !/ → /.test(e.text))),
    owner_memory: memory,
    score: (() => { const s = scoreOf(pj); return { score: s.score, passed: Object.entries(s.gates).filter(([, g]) => g.ok).map(([k]) => k), next: s.next, todo: s.todo.slice(0, 8).map(x => ({ key: x.key, label: x.label, who: x.who, how: x.how })) }; })(),
    project: { title: pj.title, mode: pj.mode, category: pj.category, track: pj.track || '', track_status: pj.track ? (() => { try { return { samples: tendersOf(pj.id), visits: visitsOfProject(pj.id) }; } catch { return null; } })() : undefined, currency: pj.currency || '', vat: pj.vat || '', summary: pj.summary, signoff: pj.signoff || null,
      fields: Object.fromEntries(Object.entries(pj.fields).map(([k, f]) => [k, { value: f.value, state: f.state, src: f.src, confirmed: !!(f.confirmed || f.locked), ...(f.v === undefined && f.state !== 'na' ? { needs_format: true } : {}), proposal: f.proposal ? f.proposal.value : undefined, details: f.details?.length ? f.details.map(d => `${d.label}: ${d.value}`) : undefined, why: f.why?.logic || undefined }])), lines: pj.lines, estimate: pj.estimate, risks: pj.risks, open_questions: pj.asks, plan: pj.plan, readiness: readiness(pj.category, pj.fields, items) },
    field_formats: Object.fromEntries(Object.keys(fieldDefs(cat)).filter(k => !(pj.fields?.[k]?.confirmed || pj.fields?.[k]?.locked)).map(k => [k, FMT(k)])),
    template: (() => { const t = templateBrief(cat); return Object.keys(pj.fields || {}).length >= 8 ? { category: t.category, name: t.name, fields: t.fields, required: t.required, market_certs: t.market_certs } : t; })(), all_categories: Object.keys(pj.fields || {}).length >= 8 ? undefined : Object.keys(TEMPLATES),
    humans: ticketsOf(pj.id).map(t => ({ role: t.role, need: t.need, status: t.status, staff: t.staff })),
    intake: (() => { try { return intakeForAgent(pj, all_); } catch (e) { console.error('[intake]', e.message); return null; } })(),
    materials: items, a2a_threads: threads, deal: (() => { try { return dealForAgent(pj); } catch { return null; } })(),
    drafts: all_.filter(i => i.author === 'agent' && (i.status === 'draft' || (i.meta.reviewed_at && now() - i.meta.reviewed_at < 3 * 864e5))).slice(-8).map(i => ({ id: i.id, kind: i.kind, name: i.name, status: i.status, round: i.meta.round, group: i.meta.group, review: i.meta.review || 'waiting', note: i.meta.note || undefined, made_from: String(i.meta.prompt || i.reading || '').slice(0, 300) })),
    decline_summary: Object.values(threads.reduce((m, t) => { const k = t.line_id || t.service || 'other'; const x = (m[k] ||= { line: k, declined: 0, quoted: 0, open: 0, reasons: [] }); if (t.status === 'declined') { x.declined++; x.reasons.push(`${t.party}: ${(t.last.filter(l => l.from === t.party).slice(-1)[0]?.text || '').slice(0, 140)}`); } else if (t.offer) x.quoted++; else x.open++; return m; }, {})).filter(x => x.declined),
    approvals: approvalsOf(pj.id).filter(a => a.status === 'open' || now() - a.created_at < 864e5).map(a => ({ title: a.title, status: a.status, answer: a.answer, note: a.note })),
    orders: ordersOf(pj.id).map(o => ({ number: o.number, party: party(o.party_id).short, kind: o.kind, amount: o.amount, status: o.status, milestones: o.pay?.v === 2 ? undefined : o.milestones,
      pay_plan: o.pay?.v === 2 ? o.pay.steps.map(s => ({ name: s.name, amount: s.amount, currency: s.currency, status: s.status, release_when: s.release, window_ends: s.window_ends ? new Date(s.window_ends).toISOString() : undefined, hold: s.hold ? { reason: s.hold.reason, result: s.hold.result } : undefined })) : undefined,
      evidence: o.pay?.v === 2 ? { inspection: o.pay.ev.inspection ? { result: o.pay.ev.inspection.result, no: o.pay.ev.inspection.no, by: o.pay.ev.inspection.by } : null, bl: o.pay.ev.bl ? { no: o.pay.ev.bl.no, checks: o.pay.ev.bl.checks } : null, telex: !!o.pay.ev.telex, auto_release: o.pay.auto } : undefined,
      deliverables: all_.filter(i => i.author === 'party' && i.meta.order_id === o.id).map(i => ({ milestone: i.meta.milestone, title: i.name, text: String(i.text || '').slice(0, 1500) })) })),
    recent_chat: chat,
  };
}

// One run (engine handles queueing and waking the other side)
export async function runBuyer(project_id, events, hooks) {
  const pj0 = project(project_id);
  if (offline()) { say(project_id, 'agent', '(No model key is configured; your agent has no brain right now.)'); return; }
  saveProject(project_id, { busy: 'think' });
  const actor = 'Your agent';
  const readOnce = new Set();   // Round two: one order read the same PDF 14 times
  let briefDone = false;        // Has the brief been updated this round (fill in first, then ask)
  const exec = async (name, input) => {
    if (TO_OWNER.has(name) && input && typeof input === 'object') deBossDeep(input);
    const pj = project(project_id);
    switch (name) {
      case 'update_brief': {
        const category = TEMPLATES[input.category] ? input.category : pj.category;
        // Only free-text items (not standard options, numbers or dates) need checking for language
        // Round three: an English buyer's brief was written in Chinese and the whole update was sent back and rewritten, which took a long time. Now only the items written in Chinese are sent back; the rest are saved
        const langBad = [];
        {
          const bad = (v) => cjkShare(v) > 0.35;
          if (bad(input.title)) { langBad.push('title'); delete input.title; }
          if (bad(input.summary)) { langBad.push('summary'); delete input.summary; }
          input.fields = (input.fields || []).filter(f => { const b = (schemaOf(f.key).type === 'text' && bad(f.value)) || bad(f.why?.logic); if (b) langBad.push(f.key); return !b; });
          if ((input.risks || []).some(bad)) { langBad.push('risks'); input.risks = input.risks.filter(r => !bad(r)); }
          if ((input.lines || []).some(l => bad(l.title))) { langBad.push('lines'); input.lines = input.lines.filter(l => !bad(l.title)); }   // Round three: listed once in Chinese and once in English
        }
        // Signed off and they did not speak this round: no new items and no purchase item changes (the signed-off version is what factories get; it stays unless they say to change it)
        const lockMsgs = [];
        { const g = briefGate(pj), spoke = (events || []).some(e => e.type === 'owner_message' && e.text && !/^\(The owner said nothing/.test(e.text));
          if (g.ok && !spoke) {
            const fresh = (input.fields || []).filter(f => !pj.fields?.[String(f.key || '').toLowerCase()]);
            if (fresh.length) { input.fields = (input.fields || []).filter(f => !fresh.includes(f)); lockMsgs.push(`The brief is signed off (v${g.v}) and they did not ask for changes: no new items added (${fresh.map(f => f.key).join(', ')}). If something really needs adding, tell them why first and add it once they agree`); }
            if (input.lines || input.drop_lines?.length || input.drop?.length) { delete input.lines; delete input.drop_lines; delete input.drop; lockMsgs.push('The brief is signed off and they did not ask for changes: purchase items and items were left as they were'); }
          } }
        const mf = mergeFields(pj.fields, input.fields, category, pj, itemsOf(project_id).filter(settled));
        const ml = input.lines ? mergeLines(pj.lines, input.lines, pj) : null;
        const patch = { fields: mf.fields, category };
        for (const k of input.drop || []) { const f = patch.fields[k]; if (f && !fieldDefs(category)[k] && !(f.confirmed || f.locked)) delete patch.fields[k]; }
        // Round three: the agent said "removed" but the purchase item was still on the board
        if (input.drop_lines?.length) patch.lines = (patch.lines || pj.lines).filter(l => !(input.drop_lines.includes(l.id) && l.status !== 'confirmed'));
        // Round three: they said "agreed" in the chat but the brief still showed "to confirm". It counts as their confirmation only when their words check out (labeled "you confirmed in the chat")
        const okd = [];
        for (const c of Array.isArray(input.owner_confirmed) ? input.owner_confirmed : []) {
          const f = patch.fields[c.key]; if (!f || f.confirmed || f.locked) continue;
          const v = verifyWhy(pj, { basis: [{ from: 'said', quote: c.quote }] });
          if (v.said && /\b(?:confirm(?:ed)?|agree(?:d)?|correct|that's right|right|yes|yep|ok|okay|fine|sounds good|go ahead|sure|looks good)\b/i.test(String(c.quote))) { patch.fields[c.key] = { ...f, confirmed: true, locked: true, confirmed_by: 'chat', confirm_quote: String(c.quote).slice(0, 160) }; okd.push(c.key); }
        }
        if (input.title) patch.title = clean(input.title, 40);
        if (input.summary) patch.summary = clean(input.summary, 240);
        if (input.mode) patch.mode = input.mode;
        if (/^[A-Z]{3}$/.test(input.currency || '') && !pj.cur_lock) patch.currency = input.currency;
        if (['special', 'normal', 'none'].includes(input.vat)) patch.vat = input.vat;
        if (ml) patch.lines = ml.lines;
        if (input.estimate) patch.estimate = { unit: clean(input.estimate.unit, 200), one_time: clean(input.estimate.one_time, 200), timeline: clean(input.estimate.timeline, 240), basis: clean(input.estimate.basis, 200) };
        if (input.risks) patch.risks = input.risks.slice(0, 6).map(r => clean(r, 160));
        if (input.conflicts) patch.conflicts = input.conflicts.slice(0, 3).map(c => ({ what: clean(c.what, 160), options: (c.options || []).slice(0, 3).map(o => clean(o, 80)) }));
        saveProject(project_id, patch); briefDone = true;
        try { syncBrief(project(project_id)); } catch (e) { console.error('[syncBrief]', e.message); }   // The brief changed: each room's contract follows
        const errs = [...lockMsgs, ...mf.errs, ...(ml?.errs || []), ...(langBad.length ? [`This must be written in English; these items were not saved because they are not: ${langBad.join(', ')}. Rewrite them in English (factory names and model numbers may stay as they are)`] : [])];
        if (errs.length && process.env.AGENT_LOG_REJECT === '1') console.error('[reject]', JSON.stringify({ errs, fields: (input.fields || []).map(f => ({ key: f.key, value: f.value, why: f.why })) }).slice(0, 6000));
        return { ok: !errs.length, saved: mf.saved, ...(input.owner_confirmed?.length ? { owner_confirmed: okd } : {}), ...(errs.length ? { rejected: errs, note: 'These were not saved; fix them as asked and call again' } : {}), lines: (patch.lines || pj.lines).map(l => ({ id: l.id, title: l.title, qty: l.qty, status: l.status })), score: scoreOf({ ...pj, ...patch }).score };
      }
      case 'ask_owner': {
        // Round three: a Korean buyer's whole card was sent back because the 4th option was the Chinese "you decide", and the agent still told them "there are three cards below"
        for (const q of input.questions || []) q.options = (q.options || []).map(o => /you decide|decide for me/.test(o) ? HELP.en : o).filter(o => cjkShare(o) <= 0.35);
        langGuard(pj, (input.questions || []).flatMap((q, i) => [[`questions[${i}].q`, q.q], ...(q.options || []).map((o, j) => [`questions[${i}].options[${j}]`, o])]));
        // Playbook enforcement: fill in first, then ask; only ask what the playbook says is theirs; ask before drafts (server/intake.js)
        let skippedByScript = [];
        if ((input.questions || []).length) { const ck = checkAsk(pj, input.questions, itemsOf(project_id), { briefDone }); input.questions = ck.questions; skippedByScript = ck.skipped; }
        const done = (pj.answered || []).map(a => a.q);
        const all3 = (input.questions || []).slice(0, 3).map(q => { const o = (q.options || []).map(x => short(x, 70)).filter(Boolean).slice(0, 4); if (!o.some(x => /decide for me|you decide|up to you|your call/i.test(x))) o.push(HELP.en); return { key: clean(q.key, 40), q: short(q.q, 220), options: o, ...(q.kind === 'date' ? { kind: 'date' } : {}) }; });
        const qs = all3.filter(q => !done.some(d => similar(d, q.q)));
        saveProject(project_id, { asks: qs });
        const dup = all3.length - qs.length;
        return { ok: true, asked: qs.map(q => q.key), ...(dup ? { skipped: `${dup} questions were already answered (see answered) and were not asked again` } : {}), ...(skippedByScript.length ? { not_asked: skippedByScript } : {}) };
      }
      case 'set_plan': saveProject(project_id, { plan: (input.steps || []).slice(0, 8).map(s => ({ text: clean(s.text, 120), status: ['done', 'doing', 'todo', 'waiting'].includes(s.status) ? s.status : 'todo' })) }); return { ok: true };
      case 'read_material': { const i = item(input.item_id); if (!i || i.project_id !== project_id) throw new Error('No such material'); if (readOnce.has(i.id)) return { note: 'This one was already read this round; same content; no need to read it again' }; readOnce.add(i.id); return { name: i.name, kind: i.kind, status: i.status, text: i.text, reading: i.reading }; }
      case 'make_barcode': { const f = pj.fields.barcode; if (!f?.value || !(f.confirmed || f.locked)) throw new Error('The brief has no barcode number they confirmed yet (from their GS1 range)'); hooks.studio(project_id, name, {}); return { ok: true, note: 'The barcode image will be posted to the chat in a moment' }; }
      case 'design': case 'make_3d': case 'make_spec': {
        const ids = [...(input.ref_item_ids || []), input.from_item_id, input.based_on].filter(Boolean);
        for (const id of ids) { const x = item(id); if (!x || x.project_id !== project_id) throw new Error('No such material: ' + id); }
        if (name === 'make_3d' && !input.from_item_id) throw new Error('An image is needed (from_item_id)');
        checkDraft(pj, name, input, itemsOf(project_id));   // Drafts need their yes (they may have their own images) and must be in this route's plan
        precheck(project_id, name, input);   // If a check fails, say right away that it was not done (instead of saying "started" and having it rejected in the background)
        hooks.studio(project_id, name, input);
        return { ok: true, note: name === 'make_3d' ? 'Generating 3D, 6-9 minutes; the platform posts it to the chat when ready' : name === 'make_spec' ? 'Writing the spec sheet, a minute or two; posted to the chat when ready' : 'Making the draft, a dozen seconds; posted to the chat when ready' };
      }
      case 'search_network': return search(input);
      case 'propose_sellers': { { const tb = trackBlock(pj); if (tb) throw Object.assign(new Error(tb), { code: 'track_first' }); } leakCheck(pj, input.text); rivalCheck(pj, [], input.text); { const g = briefGate(pj); if (!g.ok) throw Object.assign(new Error(g.msg + '. First ask them to confirm the unticked items in the brief and tap "Sign off", then match'), { code: 'brief_not_signed' }); } const v = proposeSellers(pj, { key: input.key, notes: input.notes, text: input.text, why: input.why }); return { ok: true, candidates: v.candidates.length, recommended: v.candidates.filter(c => c.recommended).map(c => c.name), note: 'The "Matching" section on the page is ticked per your recommendation; the platform sends only when the owner taps "Send RFQ"' }; }
      case 'update_checklist': { const t = thread(input.thread_id); if (!t || t.project_id !== project_id) throw new Error('No such room'); return updateChecklist(input.thread_id, 'buyer', input.items, { by: 'agent' }); }
      case 'recommend_deal': return recommendDeal(pj, input);
      case 'propose_terms': { const t = thread(input.thread_id); if (!t || t.project_id !== project_id) throw new Error('No such room'); const tm = proposeTerms(input.thread_id, input.items, 'buyer'); return { ok: true, version: tm.version, note: 'Waiting on the page for both owners\' approval' }; }
      case 'make_po': { const t = thread(input.thread_id); if (!t || t.project_id !== project_id) throw new Error('No such room');
        { const eff = one(`SELECT version FROM terms WHERE thread_id=? AND state='effective' ORDER BY version DESC LIMIT 1`, t.id); const has = eff && one(`SELECT number FROM docs WHERE thread_id=? AND type='PO' AND status='draft' AND body LIKE ?`, t.id, `%"terms_version":${eff.version}%`); if (has && !input.revise) return { ok: true, note: `The platform already made PO draft ${has.number} from terms v${eff.version}; no need for another; use revise=true only if they want to change the lines (several lines / models)` }; } const d = await makeDoc(input.thread_id, 'PO', { lines: input.lines, notes: input.notes }, 'buyer'); return { ok: true, number: d.number, version: d.version, total: d.body.total, currency: d.body.currency, note: 'draft; sent only when the owner taps "Send and sign" in the Deal Room' }; }
      case 'propose_sourcing': {
        if (!input.service && !String(input.line_id || '').startsWith('svc:')) throw new Error('Goods to sign follow the main flow: use propose_sellers (the platform matches, you write reasons and the RFQ, and the platform sends once the owner ticks, one inquiry room per supplier). propose_sourcing is only for services');
        leakCheck(pj, input.text);
        rivalCheck(pj, [], input.text);
        langGuard(pj, [['why', input.why]]);
        { const tb = trackBlock(pj); if (tb) throw Object.assign(new Error(tb), { code: 'track_first' }); }
        const a = proposeSourcing(pj, input, createApproval);
        return { ok: true, card: a.title, options: a.options.map(o => o.label), note: 'Waiting for the owner to tap. Only "Send" makes the platform send it; "Fill in first" means making drafts / asking them per what is missing' };
      }
      case 'send_inquiry': {
        if (!(GATE_OFF || pj.sim_gate === 'off')) throw new Error('Sourcing needs the owner\'s decision: show the "Start sourcing?" card with propose_sourcing; the platform sends it only when they tap');
        const ids = [...new Set(input.party_ids || [])].slice(0, 5);
        if (!ids.length) throw new Error('At least one supplier');
        if (String(input.text || '').length < 40) throw new Error('The RFQ must ask everything in one go (product, specs, quantity, what to reply with)');
        leakCheck(pj, input.text);
        rivalCheck(pj, ids, input.text);
        const opened = [];
        for (const id of ids) {
          const p = party(id); if (!p) continue;
          let t = one(`SELECT id FROM threads WHERE project_id=? AND party_id=? AND line_id=? AND service=?`, project_id, id, input.line_id || '', input.service || '');
          if (!t) {
            const tid = 'th_' + Math.random().toString(36).slice(2, 10);
            run('INSERT INTO threads(id,project_id,party_id,line_id,topic,service,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)', tid, project_id, id, input.line_id || '', input.service ? 'service' : 'rfq', input.service || '', 'open', now(), now());
            t = { id: tid };
          }
          post(t.id, 'buyer', input.text);
          run('UPDATE threads SET buyer_turns=buyer_turns+1 WHERE id=?', t.id);
          hooks.wakeParty(t.id);
          opened.push({ thread_id: t.id, party: p.short });
        }
        saveProject(project_id, { status: 'active' });
        return { ok: true, opened, note: 'You will be woken when the other side\'s agent replies' };
      }
      case 'message_party': {
        const t = thread(input.thread_id);
        if (!t || t.project_id !== project_id) throw new Error('No such conversation');
        if (t.buyer_turns >= 8) throw new Error('You have already said a lot in this conversation; stop and ask the owner to decide, or try another supplier');
        leakCheck(pj, input.text);
        rivalCheck(pj, [t.party_id], input.text);
        post(t.id, 'buyer', input.text);
        run('UPDATE threads SET buyer_turns=buyer_turns+1, status=CASE WHEN status IN (\'quoted\',\'replied\') THEN \'negotiating\' ELSE status END WHERE id=?', t.id);
        hooks.wakeParty(t.id);
        return { ok: true };
      }
      case 'compare_offers': {
        const rows = threadsOf(project_id).filter(t => (input.line_id ? t.line_id === input.line_id : true) && (input.service ? t.service === input.service : true) && t.offer)
          .map(t => ({ thread_id: t.id, party: party(t.party_id).short, status: t.status, offer: t.offer }));
        return rows.length ? rows : 'No quotes yet';
      }
      case 'request_approval': { input.options = (input.options || []).map(({ source, fill, human, ...o }) => o);   // Sourcing options can only come from the platform (propose_sourcing)
        langGuard(pj, [['title', input.title], ['body', input.body], ...(input.options || []).flatMap((o, i) => [[`options[${i}].label`, o.label], [`options[${i}].detail`, o.detail]])]); const a = createApproval(pj, input); return { ok: true, approval: a.title, options: a.options.map(o => ({ label: o.label, amount: o.amount })) }; }
      case 'suggest_human': {
        const R = ROLES[input.role]; if (!R) throw new Error('No such role');
        langGuard(pj, [['need', input.need], ['why', input.why]]);
        if (ticketsOf(project_id).some(t => t.role === input.role && ['open', 'claimed'].includes(t.status))) return { ok: false, note: `A ticket for a ${R.en} is already waiting for a person to reply` };
        const a = createApproval(pj, { kind: 'human', title: `Bring in an Equator ${R.en.toLowerCase()}?`, body: [input.need, input.why].filter(Boolean).join(' · '),
          options: [{ label: `Yes, ${R.en.toLowerCase()}`, detail: 'Free in this demo; hourly later, quoted before work starts', human: { role: input.role, need: input.need, why: input.why || '' } }, { label: 'No, carry on', detail: 'I carry on with what the network has; you can bring a person in any time' }] });
        return { ok: true, card: a.title, note: 'Waiting for the owner to tap; once tapped the platform opens a ticket, and you are woken when the person replies' };
      }
      case 'start_project': {
        const title = clean(input.title, 40), quote = String(input.from_message || '').trim();
        if (!title) throw new Error('Name the new project');
        if (quote.length < 4) throw new Error('from_message must copy their sentence describing the new product exactly');
        const norm = (x) => String(x).replace(/\s+/g, '');
        const src = chatOf(project_id).filter(m => m.role === 'owner' && !m.meta?.from_project).slice(-8).reverse().find(m => norm(m.text).includes(norm(quote).slice(0, 60)));
        if (!src) throw new Error('from_message is not something they said recently: copy it exactly, do not rewrite it');
        const dup = chatOf(project_id).find(m => m.role === 'system' && m.meta?.goto && m.meta.from_seq === src.seq);
        if (dup) return { ok: true, id: dup.meta.goto, note: 'A new project was already opened for this sentence; do not open another' };
        const np = newProject(pj.user_id);
        saveProject(np.id, { title, lang: 'en' });
        say(np.id, 'owner', src.text, { from_project: { id: pj.id, title: pj.title || '' } });
        say(project_id, 'system', `Started a separate project “${title}”. This project's brief stays as it is.`, { goto: np.id, goto_title: title, from_seq: src.seq });
        trace(project_id, actor, 'note', 'start_project', `Opened project "${title}" <- ${clean(src.text, 60)}`);
        hooks.wake?.(np.id, { type: 'owner_message', text: src.text }, { owner: true, delay: 300 });
        return { ok: true, id: np.id, note: 'The new project is open and its agent will carry on asking there. Tell them to tap the button in the chat to go there; leave this project\'s brief alone' };
      }
      case 'remember': run('INSERT INTO memory(user_id,key,value,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at', pj.user_id, clean(input.key, 40), clean(input.value, 300), now()); return { ok: true };
      default: throw new Error('No such tool');
    }
  };
  try {
    const final = await loop({
      who: 'brain', model: BRAIN_MODEL, system: (GATE_OFF || pj0.sim_gate === 'off') ? SYSTEM + OLD_RULE : SYSTEM, user: 'State (JSON):\n' + JSON.stringify(snapshot(pj0, events)) + '\n\nWork by the rules above. When done, tell the owner in one paragraph.', tools: (GATE_OFF || pj0.sim_gate === 'off') ? [...TOOLS.filter(t => t.name !== 'propose_sourcing'), OLD_SEND] : TOOLS, exec, maxSteps: chatOf(project_id).some(m => m.role === 'agent' && !m.meta?.ack) ? 12 : 4,   // The first reply speaks after at most 4 steps
      onStep: (s) => {
        if (s.kind === 'tool') { DESC_PJ = project(project_id); trace(project_id, actor, 'tool', s.name, describe(s.name, s.input)); }
        if (s.kind === 'result' && !s.ok) trace(project_id, actor, 'error', s.name, s.text);
        // 2026-12-02: only calls were recorded, not results, so they could not see what it found. A one-line conclusion is recorded on success
        if (s.kind === 'result' && s.ok) { let c = ''; try { c = conclude(project_id, s.name, s.input || {}, s.raw); } catch { /* skip if no conclusion can be written */ } if (c) trace(project_id, actor, 'result', s.name, c); }
      },
      onLive: (d) => setLive(project_id, { ...d, detail: d.tool ? progress(project(project_id), d.tool, d.args) : '' }),
    });
    let text = final;
    // Out of steps without having spoken (first reply: at most 4 steps): no more tools; tell them in one paragraph
    if (!text) { try { const m = await complete({ who: 'brain-say', maxTokens: 700, temperature: 0.3, onDelta: (d) => setLive(project_id, d), messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: 'State (JSON):\n' + JSON.stringify(snapshot(project(project_id), events)) + '\n\nYou have already done some things with tools (see the state). Now, without calling tools, tell the owner in one paragraph: what you understood, what you did, what they need to decide next.' }] }); text = String(m.content || '').trim(); } catch { /* skip if it cannot say anything */ } }
    if (text && cjkShare(text) > 0.35) {
      try { const m = await complete({ who: 'brain-lang', messages: [{ role: 'system', content: `Rewrite the text below in English, keeping the meaning, numbers and names; conversational and short; output only the rewritten text.` }, { role: 'user', content: text }], temperature: 0.2, timeout: 60000 }); if (m.content) text = String(m.content).trim(); } catch { /* if the rewrite fails, send the original */ }
    }
    clearLive(project_id, { quiet: !!text });   // The moment it is said, the streaming text is replaced by the final message
    // Friction report: the agent said "pick on the card below" with no open card in the project (the stele order sat for 7 hours). Check before saying it; with no card, rewrite it without mentioning cards
    if (text && /cards? below|below.{0,12}(cards?|questions?)|questions? below|on the card|(settle|answer|pick|need you to).{0,30}\b(one|two|three|four|\d)\s+(questions?|things|items)/i.test(text)) {
      const pjN = project(project_id), openCards = all(`SELECT 1 FROM approvals WHERE project_id=? AND status='open'`, project_id).length + (pjN.asks || []).length;
      if (!openCards) { try { const m = await complete({ who: 'brain-fix', maxTokens: 600, temperature: 0.2, timeout: 60000, messages: [{ role: 'system', content: 'The text below mentions "cards below / pick on the card", but there are no cards on the page right now. Rewrite it without mentioning cards: say plainly what they need to do and where (for example "tap agree in the contract on the right of the Deal Room" or "under Inquiry · Negotiation, tick the suppliers to bring into the Deal Room"), keeping the meaning and numbers; conversational and short; output only the rewritten text.' }, { role: 'user', content: text }] }); if (m.content) text = String(m.content).trim(); } catch { /* if the rewrite fails, send as is */ } trace(project_id, 'Platform', 'note', 'card-check', 'The reply said "cards below" but no card was open; rewritten'); }
    }
    // The number of cards mentioned must match the page (12-02: "three cards below" when the page had two questions)
    if (text) { const pjC = project(project_id), nOpen = (pjC.asks || []).length + all(`SELECT 1 FROM approvals WHERE project_id=? AND status='open'`, project_id).length;
      if (nOpen) text = text.replace(/(below|under this)(\s+(?:are|is))?\s*(\d+|one|two|three|four|five)\s+(cards?|questions?)/g, (m, a, b, n, u) => `${a}${b || ''} ${nOpen === 1 ? 'one' : nOpen === 2 ? 'two' : nOpen} ${u}`); }
    if (text) text = deBoss(text);
    if (text) say(project_id, 'agent', text);
    if (project(project_id).fails) run('UPDATE projects SET fails=0 WHERE id=?', project_id);
  } catch (e) {
    console.error('[brain]', project_id, e.message);
    trace(project_id, 'Platform', 'error', 'model', clean(e.message, 300));
    const fails = (project(project_id).fails || 0) + 1;
    run('UPDATE projects SET fails=? WHERE id=?', fails, project_id);
    // Quota used up / their own model unreachable / own model chosen but not set up: say it once and stop, no retries; once they fix it under Account & model, accounts.js wakes it again
    if (ACCOUNT_CODES.includes(e.code)) { if (fails === 1) say(project_id, 'system', downText(e), { error: true, account: e.code }); return; }
    if (e.code === 'nobrain') { if (fails === 1) say(project_id, 'system', DOWN_NOBRAIN.en, { error: true }); return; }   // Neither model provider works: no retries; engine carries on once one is back
    if (fails === 1) say(project_id, 'system', DOWN.en, { error: true, retry: true });
    if (fails <= 3) hooks?.retry?.(project_id, fails * 60000);
    else if (fails === 4) say(project_id, 'system', DOWN_LONG.en, { error: true });
  } finally {
    clearLive(project_id, { quiet: true });
    saveProject(project_id, { busy: '', runs: (project(project_id).runs || 0) + 1 });
  }
}

// A one-line conclusion after a tool finishes (shown in the trace as "what it found, what it changed"), in English
function conclude(pid, name, i, r) {
  if (r == null) return '';
  const pj = project(pid);
  const names = (a, n = 4) => a.slice(0, n).join(', ') + (a.length > n ? ` and ${a.length - n} more` : '');
  switch (name) {
    case 'update_brief': {
      const saved = (r.saved || []).map(k => labelL(pj, String(k).replace(/ \(.*$/, '')) + (/suggest/.test(k) ? ' (suggested)' : ''));
      return [saved.length ? `filled ${saved.length}: ${names(saved)}` : '',
        r.owner_confirmed?.length ? `you confirmed ${r.owner_confirmed.length} in chat` : '',
        r.rejected?.length ? `${r.rejected.length} not saved, rewriting` : '',
        r.score != null ? `readiness ${r.score}` : ''].filter(Boolean).join('; ');
    }
    case 'ask_owner': { const n = Math.min(3, (i.questions || []).length); return r.ok ? (n ? `asked you ${n} question${n > 1 ? 's' : ''} below` : 'question cards cleared') : ''; }
    case 'set_plan': { const n = (i.steps || []).length; return `plan: ${n} steps`; }
    case 'read_material': return r.name ? `read “${r.name}”` : '';
    case 'design': return `started the ${styleL(pj, i.kind)}; it will be in the chat in ~15 s`;
    case 'make_3d': return 'started the 3D model; it will be in the chat in 6–9 min';
    case 'make_spec': return 'started the spec sheet; 1–2 min';
    case 'make_barcode': return 'barcode in progress';
    case 'search_network': { const rs = r.results || []; return rs.length ? `found ${rs.length}: ${names(rs.map(x => x.name), 5)}` : `no match (checked ${r.scanned || 0})`; }
    case 'propose_sourcing': return r.card ? `card “${r.card}” is waiting for you` : '';
    case 'send_inquiry': return (r.opened || []).length ? 'sent to ' + r.opened.map(o => o.party).join(', ') : '';
    case 'message_party': { const t = thread(i.thread_id); const who = t ? party(t.party_id)?.short : ''; return who ? `sent to ${who}` : ''; }
    case 'compare_offers': return Array.isArray(r) ? `${r.length} quotes lined up` : 'no quotes yet';
    case 'request_approval': return i.title ? `card “${clean(i.title, 40)}” is waiting for your decision` : '';
    case 'suggest_human': return r.ok ? `card “${r.card}” is waiting for you` : '';
    case 'remember': return 'remembered: ' + clean(i.key, 30);
    default: return '';
  }
}

let DESC_PJ = null;   // The project used by describe (for the language)
function describe(name, i) {
  switch (name) {
    case 'update_brief': { const pj = DESC_PJ; return [i.title && `title “${i.title}”`, i.fields?.length && `${i.fields.length} fields`, i.lines?.length && `${i.lines.length} purchase lines`, i.estimate && 'estimate', i.risks?.length && 'risks'].filter(Boolean).join(', '); }
    case 'ask_owner': return (i.questions || []).map(q => q.q).join(' / ');
    case 'set_plan': return (i.steps || []).map(s => s.text).join(' → ');
    case 'search_network': return [i.kind === 'factory' ? 'factories' : 'service providers', i.category, i.service && SERVICE_NAME[i.service], i.city, i.need].filter(Boolean).join(' · ');
    case 'send_inquiry': case 'propose_sourcing': return `${(i.party_ids || []).length} suppliers: ${clean(i.text, 80)}`;
    case 'message_party': return clean(i.text, 100);
    case 'request_approval': return i.title;
    case 'draw_image': case 'design': return clean(i.prompt, 80);
    case 'make_3d': return `${i.size_mm || 200} mm`;
    case 'make_spec': return clean(i.focus, 80);
    case 'remember': return `${i.key}: ${i.value}`;
    default: return '';
  }
}

// Briefs from before the redesign (sentence values, non-standard items): tidied into standard terms the first time they are opened, with the original sentence moved into "see reasoning" (2026-12-01: "it is usually a term, not a sentence")
const UPG_SYS = `You are tidying an old brief into the standard format. Rules:
- Each item's value is one word or phrase: a standard option (use the given option names, comma separated for multiple), a number, a size "L × W × H mm" or "height 200 mm", a date YYYY-MM-DD, or a phrase of up to 50 characters. Explanations and conditions from the old sentence all go into why.logic.
- Sources: whatever can be found word for word in their words gets why.basis {from:"said", quote: the exact snippet}; from materials {from:"file" or "look", item: material id, quote: the exact text}; everything else {from:"rule", text: the basis}. Never write a guess as something they said.
- Old non-standard items (not in keys, such as "current status", "phase one delivery" or "engineering file format"): content that fits under a standard item becomes that item's details [{label: two to four words, value: in that item's format}]; what does not fit goes into drop.
- If the old value itself said "to be decided / to be confirmed", leave that item out.
Output JSON only: {"fields":[{"key","value","why":{"basis":[],"logic":"","confidence":"high|mid|low"},"details":[]}],"drop":["old item key"]}`;
const upgrading = new Set();
export async function upgradeBrief(pid) {
  if (upgrading.has(pid) || offline()) return;
  const pj = project(pid);
  const defs = fieldDefs(pj.category);
  const legacy = Object.values(pj.fields).filter(f => f.v === undefined && f.state !== 'na');
  if (!legacy.length) return;
  upgrading.add(pid);
  try {
    const keys = Object.fromEntries(Object.keys(defs).map(k => { const sc = schemaOf(k); return [k, { label: defs[k].label, type: sc.type, ...(sc.options ? { options: sc.options.map(o => o.en) } : {}), ...(sc.unit ? { unit: sc.unit } : {}) }]; }));
    const said = chatOf(pid).filter(m => m.role === 'owner').slice(-16).map(m => m.text.slice(0, 300));
    const mats = itemsOf(pid).filter(settled).map(i => ({ id: i.id, name: i.name, reading: String(i.reading || i.text || '').slice(0, 300) }));
    const old = legacy.map(f => ({ key: f.key, label: f.label, value: f.value, note: f.note || undefined, standard: !!defs[f.key] }));
    let feedback = '';
    for (let round = 0; round < 2; round++) {
      const m = await complete({ who: 'brief-upgrade', json: true, maxTokens: 6000, temperature: 0.1, timeout: 180000,
        messages: [{ role: 'system', content: UPG_SYS }, { role: 'user', content: JSON.stringify({ keys, old, owner_said: said, materials: mats }) + feedback }] });
      const raw = String(m.content || ''); let out;
      try { out = JSON.parse(raw); } catch { out = JSON.parse((raw.match(/\{[\s\S]*\}/) || ['{}'])[0]); }
      const cur = project(pid);
      const mf = mergeFields(cur.fields, (out.fields || []).filter(f => defs[f.key]), cur.category, cur, itemsOf(pid).filter(settled));
      const fields = mf.fields;
      for (const k of out.drop || []) if (fields[k] && !defs[k] && !(fields[k].confirmed || fields[k].locked)) delete fields[k];
      saveProject(pid, { fields });
      trace(pid, 'Platform', 'note', 'brief-upgrade', `Brief tidied into the standard format: ${mf.saved.length} items${mf.errs.length ? `; not accepted: ${mf.errs.join('; ').slice(0, 600)}` : ''}`);
      if (!mf.errs.length) break;
      feedback = '\nThese did not pass last time; fix them as asked: ' + mf.errs.join('; ');
    }
  } catch (e) { console.error('[brief-upgrade]', pid, String(e.message).slice(0, 160)); }
  finally { upgrading.delete(pid); }
}

// For tests: measure how big the current state is (sim / slimming comparison)
export const __snapshot = snapshot;
