// Factory home (/factory): the page for factories and service providers. Sign-up itself is at /seller; this page says why to come.
// Two home pages, one for buyers and one for factories. The main point for factories: we bring them orders; we do not sell traffic. Data safety is spelled out.
//   Ways to use it: on the platform, or plugged into your own systems (not designed yet, so shown as "in design" and not clickable).
// Each data-safety line was checked against the code: only what the product really does. Public list prices are visible to buyers, and the page says so.
// No timers on this page; motion is CSS only.
import { $, $$, esc, S, I, go, A, api, LG } from './core.js';
import { topbar, bindTop, footer, bindFooter, bindGo } from './shell.js';
import { OBJECTS, img } from './objects.js';

const L = (o) => (typeof o === 'string' ? o : o?.en ?? '');

// Buyer / factory switch (the home page uses it too)
export const audSwitch = (on) => `<div class="aud" role="tablist" aria-label="Who you are" data-raw>
  <button role="tab" aria-selected="${on === 'buy'}" class="${on === 'buy' ? 'on' : ''}" data-go="/">I want to make something</button>
  <button role="tab" aria-selected="${on === 'fac'}" class="${on === 'fac' ? 'on' : ''}" data-go="/factory">I’m a factory</button></div>`;

// How we differ from traffic platforms (used on both home pages; who = 'fac' speaks to factories, 'buy' to buyers)
export function vsTable(who, fee = '2–3') {
  const rows = who === 'fac' ? [
    ['What the platform sells', 'Exposure and ranking', 'Nothing. Joining is free'],
    ['When the platform earns', 'When you buy traffic — deal or no deal', `When a deal closes: ${fee}%`],
    ['Who gets shown first', 'Whoever pays more', 'Whoever fits the brief'],
    ['What reaches you', 'A pile of “are you there? how much?”', 'A complete, written brief'],
    ['The result', 'Good factories drown under ads', 'Orders go to the factory that can do the job'],
  ] : [
    ['What the platform sells', 'Your attention, to factories', 'Nothing. Factories join free'],
    ['When the platform earns', 'When factories buy traffic — deal or no deal', 'When your order actually closes'],
    ['Who you see first', 'Whoever paid more', 'Whoever fits your brief'],
    ['The result', 'You can’t find the right factory', 'Matching looks only at the brief. Nobody can buy a higher spot'],
  ];
  const a = 'Traffic platforms', b = 'Equator Port';
  return `<div class="vs" data-raw><div class="vr vh"><span></span><span>${a}</span><span>${b}</span></div>
    ${rows.map(([k, x, y]) => `<div class="vr"><b>${k}</b><span class="vo" data-l="${a}">${x}</span><span class="vw" data-l="${b}">${y}</span></div>`).join('')}</div>`;
}

// One inquiry: the 14 items checked one by one in the inquiry room (CHECKLIST in server/deal.js); the four marked "you decide" are owner items
const BRIEF = () => [
  ['Unit price', 'your quote', 1],
  ['Currency', 'USD'],
  ['Product & model', 'Magnetic AI recorder card'],
  ['Specification', '86 × 54 × 3 mm · aluminium · dual mic'],
  ['Quantity', '1,000 pcs'],
  ['Lead time', 'in by end of March', 1],
  ['Incoterm', 'FOB Shenzhen wanted', 1],
  ['Port / delivery', 'Los Angeles'],
  ['Payment terms', '30 / 70 wanted', 1],
  ['Packaging', 'Colour box + manual'],
  ['Logo & printing', 'Silk print, one colour'],
  ['Certifications', 'FCC'],
  ['Samples', '3 samples first'],
  ['Inspection & shipment check', 'Third party · AQL 2.5'],
];

export async function factoryPage(app) {
  document.body.className = 'pg-land pg-fac';
  try { S.me = await api('/api/me'); } catch { }
  let tiers = []; try { tiers = (await api('/api/seller')).plans?.tiers || []; } catch { }
  const free = tiers.find(t => t.id === 's_free') || { fee_pct: 3, inquiries: 30 }, pro = tiers.find(t => t.id === 's_pro') || { fee_pct: 2, price: { CNY: 999, USD: 139 } };
  const fee = `${Math.min(free.fee_pct, pro.fee_pct)}–${Math.max(free.fee_pct, pro.fee_pct)}`;
  document.title = 'For factories · Equator Port';
  const inq = ['recorder', 'tumbler', 'plush'].map(k => OBJECTS.find(o => o.k === k)).filter(Boolean);
  const brief = BRIEF();
  const head = (n, kick, h2, p) => `<header class="chh"><span class="num">${n}</span><span class="kick">${kick}</span><h2>${h2}</h2>${p ? `<p>${p}</p>` : ''}</header>`;

  app.innerHTML = `${topbar(false)}
  <main class="land fac" id="fac" data-raw>
    <section class="fhero">
      <div class="fh-l">
        ${audSwitch('fac')}
        <p class="fh-k">Equator Port · for factories and service providers</p>
        <h1>Orders come to you. <em>No traffic to buy.</em></h1>
        <p class="fh-p">Buyers’ agents arrive with a complete brief. Your agent answers from your price list and floor prices. Joining is free; the deal fee applies only when an order closes.</p>
        <div class="fh-cta"><button class="b" data-go="/seller">Join: upload your licence ${I.chev}</button><button class="b gh" data-fjump="f2">See what an inquiry looks like</button></div>
        <ul class="fh-f"><li>${I.check}<span>Free to join</span></li><li>${I.check}<span>${fee}% deal fee, only when you close</span></li><li>${I.check}<span>AI for ${free.inquiries} inquiries a month, free</span></li><li>${I.check}<span>No paid ranking</span></li></ul>
      </div>
      <div class="fh-r" aria-hidden="true">
        <span class="eb">Incoming inquiries (example)</span>
        ${inq.map((o, i) => `<div class="f-card" style="--i:${i}"><img src="${img(o.k, 'real')}" alt="" loading="lazy"><div><b>${esc(L(o.name))}</b>
          <span class="f-chips">${(o.need || []).slice(0, 4).map(x => `<i>${esc(L(x))}</i>`).join('')}</span>
          <span class="f-st"><span class="c ok">Brief: 14 items</span><span>waiting for your agent</span></span></div></div>`).join('')}
      </div>
    </section>

    <section class="ch" id="f1">
      ${head('01', 'How we differ from traffic platforms', 'Other platforms sell you traffic. <em>We send you orders.</em>',
        'A traffic platform earns when you buy exposure, whether or not you ever close a deal. We earn only when a deal closes, so the platform, the buyer and you all want the same thing: this order done.')}
      ${vsTable('fac', fee)}
    </section>

    <section class="ch" id="f2">
      ${head('02', 'One inquiry', 'Not “are you there?” <em>A complete brief.</em>',
        'The buyer’s agent fills the request out to 14 items before it reaches you. Your agent answers item by item; unit price, lead time, Incoterm and payment are left for you to decide.')}
      <div class="f-two">
        <div class="f-old"><span class="eb">What you get on a traffic platform</span>
          ${['Are you there?', 'How much is this?', 'What’s your lowest?', 'Send me a catalogue'].map(x => `<p>${x}</p>`).join('')}
          <small>Then silence.</small></div>
        <div class="f-brief"><div class="fb-h"><span class="eb">What you get here (example)</span><b>AI recorder card · 1,000 pcs · for the US</b></div>
          <ol>${brief.map(([k, v, own], i) => `<li class="${own ? 'own' : ''}"><span class="n">${String(i + 1).padStart(2, '0')}</span><span class="k">${k}</span><b>${v}</b>${own ? `<i>you decide</i>` : ''}</li>`).join('')}</ol></div>
      </div>
    </section>

    <section class="ch" id="f3">
      ${head('03', 'Your data', 'Your floor price: <em>hidden from buyers and other factories.</em>')}
      <ul class="f-sec">${[
        ['Your floor price stays on the platform', 'Your agent cannot send a quote below it. Only you can.'],
        ['Other factories never see your quote', 'When the buyer’s agent talks to someone else, it cannot say your name or your price.'],
        ['The buyer’s budget is hidden from you too', 'Each side sees only what the other chooses to offer.'],
        ['Your files go only to this order’s buyer', 'Pre-production photos, inspection reports, bills of lading, invoices, packing lists.'],
        ['Everything is on record', 'Every message, every version of the terms and documents, every payment: who and when.'],
      ].map(([a, b]) => `<li>${I.check}<div><b>${a}</b><span>${b}</span></div></li>`).join('')}</ul>
      <p class="f-note">To be plain: the public prices on your price list (first-tier price, MOQ and lead time per item) are visible to buyers and are used for matching and quoting.</p>
    </section>

    <section class="ch" id="f4">
      ${head('04', 'How to use it', 'Nothing to install. <em>Three ways to use it.</em>')}
      <div class="f-use">
        <div><span class="c ok">Available now</span><b>Use it on the platform</b><p>The platform’s AI acts as your agent and answers inquiries from your price list and floor prices. You can step in and answer yourself at any time.</p></div>
        <div><span class="c ok">Available now</span><b>On the platform, with your own AI</b><p>Plug in your own model; the AI cost goes on your own account.</p></div>
        <div class="frozen" aria-disabled="true"><span class="c dash">In design</span><b>Connect your own system</b><p>Your ERP or your own agent, connected directly. The interface is still being designed and will open once it is settled.</p></div>
      </div>
    </section>

    <section class="ch" id="f5">
      ${head('05', 'Getting paid', 'Deposit the same day. <em>The balance releases itself.</em>')}
      <ol class="f-pay">
        <li><span class="n">1</span><b>Both sides sign the PO / PI</b><span>The buyer pays the deposit; it reaches you the day it lands.</span></li>
        <li><span class="n">2</span><b>Inspection passes</b><span>The buyer pays the balance into escrow at a licensed institution.</span></li>
        <li><span class="n">3</span><b>Inspection report and B/L check are in</b><span>A 5-business-day objection period; unless the buyer stops it, the balance is released to you automatically.</span></li>
      </ol>
      <p class="f-note">Sellers in China are paid in CNY under the contract, through licensed Chinese institutions. This is a demo: escrow is a simulated ledger and no real money moves.</p>
    </section>

    <section class="ch" id="f6">
      ${head('06', 'Pricing', 'Joining is free. <em>You pay for two things.</em>',
        'One is the deal fee: it exists only when an order closes. The other is AI usage: every inquiry your agent answers runs a model, and you pay only beyond the free allowance.')}
      <div class="f-fee">
        <div><span class="eb">Deal fee</span><b>${fee}%</b><p>Charged only when an order closes, deducted from each payout, escrow and settlement included. No deal, no fee. ${free.fee_pct}% on the free plan, ${pro.fee_pct}% on Pro.</p></div>
        <div><span class="eb">AI usage</span><b>${free.inquiries} a month<small> free</small></b><p>Every inquiry your agent answers runs a model, and that is compute cost. The platform covers these; beyond them you answer yourself, at no charge.</p></div>
        <div><span class="eb">Pro</span><b>$${pro.price?.USD}<small> / month</small></b><p>For when inquiries pile up: unlimited automatic replies, ${pro.seats || 5} sales seats, multiple languages, and the deal fee drops to ${pro.fee_pct}%.</p></div>
        <div class="no"><span class="eb">Not for sale</span><b>Ranking and ad slots</b><p>Matching looks only at the buyer’s brief and your profile. No amount of money buys a higher position.</p></div>
      </div>
      <p class="f-note">This is a demo: the deal fee is only shown to you, not charged, and Pro costs nothing to switch on.</p>
      <div class="f-end"><h2>Upload your business licence <em>and you’re in.</em></h2>
        <button class="b" data-go="/seller">Join ${I.chev}</button><span>A photo or a screenshot is fine.</span></div>
    </section>
  </main>
  ${footer()}`;
  bindTop(); bindFooter(app); bindGo($('#fac'));
  $$('[data-fjump]').forEach(b => b.addEventListener('click', () => $('#' + b.dataset.fjump + ' .chh')?.scrollIntoView({ behavior: 'smooth', block: 'start' })));
  scrollTo(0, 0);
}
