// Home page: five sections, one idea each.
// The brand is "Your agent": the first screen keeps that line fixed and rotates the second half through six things it does
// (makes your idea real / turns the vague into a spec / talks to a hundred factories / negotiates the contract / settles goods and money / waits for your yes).
//   0 Idea becomes real: a line drawing condenses into the real object; the pointer reveals its drawing. Plus the input box.
//   1 Split it the way the industry does: the object explodes; who you deal with and which parts each one covers.
//   2 Ask the world: a thousand factories asked at once on a globe, answers coming back in many languages.
//   3 Make it standard: voice, screenshots, PDFs -> one standard brief -> five quotes compared line by line.
//   4 You only decide: the decision card -> both sign -> deposit to the factory -> balance into escrow after inspection -> released after the objection window. Plus a second input box.
import { $, $$, esc, S, I, sleep, go, asset, num, LG } from './core.js';
import { composer, bindComposer, addFiles } from './compose.js';
import { topbar, bindTop, footer, bindFooter, bindGo } from './shell.js';
import { audSwitch, vsTable } from './factory.js';
import { OBJECTS, MODE, img } from './objects.js';
import { TYPES, ROWS } from './suppliers.js';
import { guideModal } from './guide.js';
import { MorphView } from './gl/morph.js';
import { GlobeView, WORLD } from './gl/globe.js';
import { hasGL, reduced, loadTex } from './gl/gl.js';

let views = [], timers = [], ios = [];
export function leaveLanding() {
  for (const v of views) v.dispose(); views = [];
  for (const t of timers) { clearTimeout(t); clearInterval(t); } timers = [];
  for (const o of ios) o.disconnect(); ios = [];
}
const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };
const every = (fn, ms) => { const t = setInterval(fn, ms); timers.push(t); return t; };
const onSee = (el, fn, { once = false, threshold = .25 } = {}) => { const io = new IntersectionObserver(es => { for (const e of es) { fn(e.isIntersecting, e); if (e.isIntersecting && once) io.disconnect(); } }, { threshold }); io.observe(el); ios.push(io); };

const L = (o) => (typeof o === 'string' ? o : o?.en ?? '');
// Examples: a tap types the example into the box (to show what a clear request looks like); it does not start a project
const EXS = () => [
  { chip: 'Plush · 300', text: 'Turn my hamster character into a plush for my fans: 300 units to start, selling in the US, needed within three months', file: 'assets/img/example-hamster.jpg', fname: 'hamster.jpg' },
  { chip: 'AI recorder card · own brand', text: 'A magnetic AI voice-recorder card under my brand: 1,000 units to start, selling in the US, needed by the end of March' },
  { chip: 'Tumblers · 10,000', text: '10,000 units of a 500 ml tumbler with our logo, in Los Angeles by the end of next month' },
  { chip: 'Speaker · 3,000', text: 'A portable Bluetooth speaker: 3,000 units to start, selling in the US and Europe — I have a sketch of the look' },
  { chip: 'Shenzhen factory visit · 2 days', text: 'Next month I’m visiting a few speaker factories in Shenzhen — plan two days and find me an interpreter' },
];
// The row under the first screen: the five things this product does (a tap jumps to that section)
const FIVE = () => [
  ['s1', 'Anything can be made', 'Idea → product'],
  ['s3', 'Non-standard in, standard out', 'One standard brief'],
  ['s2', 'A hundred at once', 'Inquiry · negotiation, agent to agent'],
  ['s4', 'The deal is the contract', 'Dynamic contract · money follows it'],
  ['s5', 'Machines run, people decide', 'Human in the loop · cloud / local'],
];
// Second half of the headline: six things "your agent" does for you, rotating
const ROT = () => [
  ['s1', 'makes your idea real.'],
  ['s3', 'turns the vague into a spec.'],
  ['s2', 'talks to a hundred factories.'],
  ['s4', 'negotiates the contract.'],
  ['s4', 'settles goods and money.'],
  ['s5', 'waits for your yes.'],
];
// Ready-made bases: the hit gadgets people know mostly have a stock design in Shenzhen that can be made your own
// Brand names only describe a category ("like X"), never their logos or images; watches are own-brand only. Timelines are typical industry ranges; no unverified costs.
const TPL = () => [
  ['recorder', 'the Plaud kind', ['Colour', 'Logo', 'Packaging', 'Your app'],
    'A magnetic AI voice-recorder card under my brand, connected to my own app: 1,000 to start, for the US, needed by end of March'],
  ['pendant', 'the Looki / AI Pin kind', ['Look', 'Microphones', 'Your model', 'Packaging'],
    'An AI recording pendant under my brand, running my own model: 1,000 to start, for the US'],
  ['glasses', 'Camera smart glasses', ['Frame', 'Camera', 'Speakers', 'Firmware'],
    'AI glasses with a camera, based on an existing design: 3,000 to start, for the US, FCC needed'],
  ['sring', 'Health rings', ['Sizes', 'Colour', 'Sensors', 'Dock'],
    'A titanium smart ring in 6 sizes, tracking heart rate and sleep: 3,000 to start, for the US'],
  ['earbuds', 'Live-translation earbuds', ['Languages', 'Noise cancelling', 'Case', 'Packaging'],
    'AI translation earbuds under my brand, 40 languages: 5,000 to start, for South-East Asia'],
  ['watch', 'Your own watch brand', ['Movement', 'Case', 'Dial', 'Strap', 'Engraving'],
    'A mechanical watch under my own brand: 40 mm steel, sapphire crystal, Japanese movement, my brand on the dial, 500 to start, for Europe'],
];
// Six questions on the home page (also on the help page)
const HQ = () => [
  ['Do I need an account?', 'No. It works as soon as you open it. Sign up only if you want to continue on another device.'],
  ['Do you charge me?', 'Starting is free: the monthly free allowance covers roughly three simple orders. Buyers pay no platform fee at closing; the deal fee is paid by the seller. Subscribe only if you use more.'],
  ['What’s the minimum, and how long does it take?', 'It depends on the category. White-label runs typically start at a few hundred to a thousand units and take 2–8 weeks. MOQ and timelines for each item are shown above as typical industry ranges.'],
  ['Is my money safe?', 'Funds sit with a licensed escrow institution, and the platform only issues instructions under the contract you signed. The deposit goes to the factory the day it lands; the balance enters escrow only after inspection passes, and you can stop the payout at any time during the 5 business days.'],
  ['Who are the factories? Is this live?', 'This is a demo: the factories and providers in the network are test data, each answered by its own agent, and escrow is a simulated ledger with no real money. The flow is the same as the real version.'],
  ['Which languages? Who do I ask for help?', 'Chinese, English and Russian; replies from factories come with a translation. Inside a project you can tap “Ask a human” at any time.'],
];
// The five steps under the main visual: they light up one by one as each object becomes real
const CHAIN = () => ['Idea', 'Brief', 'Negotiate', 'Contract', 'Settle'];
const chainVals = (o) => ['a sketch', `${(o.need || []).length || 6} lines · ticked`, `${(o.deals || []).length} parties · by item`, 'v3 · both approved', 'paid by milestone'];

export function landing(app, startProject) {
  leaveLanding();
  document.body.className = 'pg-land';
  const recent = (S.me?.projects || []).slice(0, 3);
  const fac = S.net.filter(x => x.kind === 'factory').length, svc = S.net.filter(x => x.kind === 'service').length;
  const ex = EXS();
  app.innerHTML = `${topbar(false)}
  <main class="land">
    <section class="hero" id="s0">
      <div class="hc">
        <div class="hk0">${audSwitch('buy')}<p class="hk" data-raw>The real-world GPT · your agent for the physical world</p></div>
        <h1 data-raw><span class="h1a">Your agent</span><span class="rot" id="rot" role="button" tabindex="0" aria-live="polite"><em class="on" data-to="${ROT()[0][0]}">${ROT()[0][1]}</em></span></h1>
        <p class="lede" data-raw><span>AI used to build your software.</span><span>Now it builds your product.</span><span>Your agent talks to the factories’ agents. You approve.</span></p>
        <div class="ask" id="ask0">
          ${composer('hero')}
          <div class="paths2" data-raw><a class="pc" href="samples" data-goto="/samples"><span class="pc-h">${I.cube}<b>Get samples from competing factories</b></span><span class="pc-p">Write it up as a brief first; once final, matching factories quote for samples and you choose with them in hand</span><span class="pc-b">Request samples${I.chev}</span></a><a class="pc" href="visit" data-goto="/visit"><span class="pc-h">${I.globe}<b>Visit factories in China</b></span><span class="pc-p">Write the brief first; once final, we line up factories on one route from it, with an interpreter and car</span><span class="pc-b">Book a visit${I.chev}</span></a></div>
          <div class="gs" id="gs" data-raw></div>
        </div>
        <div class="exs" data-raw><span class="exl">Not sure how to put it? Tap one</span>${ex.map((x, i) => `<button class="ex" data-ex="${i}">${esc(x.chip)}</button>`).join('')}</div>
        ${recent.length ? `<div class="resume"><span class="eb">Continue</span>${recent.map(p => `<a href="${p.id}" data-open="${p.id}"><b data-raw>${esc(p.title || 'Untitled')}</b>${I.chev}</a>`).join('')}</div>` : ''}
      </div>
      <figure class="stage">
        <div class="gl-box" id="stage"></div>
        <figcaption><span class="on-name"><b id="oname"></b><span class="kind" id="okind"></span></span></figcaption>
        <ol class="chain" id="chain" data-raw>${CHAIN().map((c) => `<li><b>${c}</b><span></span></li>`).join('')}</ol>
        <div class="odots" id="odots" role="tablist">${OBJECTS.map((o, i) => `<button data-o="${i}" aria-label="${esc(L(o.name))}"></button>`).join('')}</div>
      </figure>
    </section>

    <nav class="five" aria-label="Five things" data-raw>${FIVE().map(([id, h, p], i) => `<a href="#${id}" data-jump="${id}"><span class="mono">0${i + 1}</span><b>${h}</b><i>${p}</i></a>`).join('')}</nav>

    <section class="ch ch-tpl" id="st" data-raw>
      <header class="chh"><span class="kick">Ready-made bases</span><h2>The hit gadgets you’ve seen <em>mostly have a ready design in Shenzhen.</em></h2>
        <p>Pick a base and make it yours: shell, features, app, packaging. Weeks, not years.</p></header>
      <div class="tpl">${TPL().map(([k, like, mods, ask], i) => { const o = OBJECTS.find(x => x.k === k); return o ? `<article><img src="${img(k, 'real')}" alt="" loading="lazy"><div class="tpl-b"><span class="lk2">${like}</span><h3>${esc(L(o.name))}</h3>
          <p class="lt">${esc(L(o.lead))}</p><div class="tpl-m"><span>You can change</span>${mods.map(m => `<i>${m}</i>`).join('')}</div>
          <button class="b sm gh" data-tpl="${i}">Start from this ${I.chev}</button></div></article>` : ''; }).join('')}</div>
      <p class="fine">Brand names only describe the category; we have no connection with those brands. Images are examples; timelines are typical industry ranges.</p>
    </section>

    <section class="ch ch-split" id="s1">
      <header class="chh"><span class="num">01</span><span class="kick" data-raw>Idea → product</span><h2 data-raw>Anything <em>can be made.</em></h2>
        <p data-raw>Robots, AI gadgets, apparel, jewellery, plush — what sells today can be put together in China’s industrial clusters in weeks to months. Your agent splits it the way the trade does: who to sign with and what each covers. If one factory can do it, one factory does.</p></header>
      <div class="sp-pick" id="spick" data-raw>${OBJECTS.map((o, i) => `<button data-so="${i}"><span>${esc(L(o.name))}</span><i>${esc(L(o.kind))}</i></button>`).join('')}</div>
      <div class="split">
        <div class="sp-stage"><div class="gl-box" id="split"></div><div class="pins" id="pins" data-raw></div><p class="sp-hint" id="sphint" data-raw></p></div>
        <div class="sp-list">
          <div class="sp-sum" id="ssum"></div>
          <ol class="parts" id="sparts" data-raw></ol>
          <div class="sp-foot"><button class="lk" data-guide>All supplier types ${I.chev}</button><span class="fine">Example categories, not any brand’s products; timelines and MOQs are typical industry ranges.</span></div>
        </div>
      </div>
    </section>

    <section class="ch ch-std" id="s3">
      <header class="chh"><span class="num">02</span><span class="kick" data-raw>Non-standard → standard</span><h2 data-raw>Non-standard in, <em>standard out.</em></h2>
        <p data-raw>Voice notes, screenshots, sketches, PDFs — any shape coming in. Going out: one standard brief, every line sourced and ticked by you. A hundred factories quote the same sheet, so the quotes compare.</p></header>
      <div class="std" id="std">
        <div class="std-in">
          <span class="eb">What comes in</span>
          <div class="msg voice"><i class="play"></i><span class="wave"></span><b>0:07</b><q>10,000, with my brand, before New Year</q></div>
          <div class="msg shot"><span class="tag">Screenshot</span>Price list:<b>on request</b></div>
          <div class="msg pic"><img src="${img('recorder', 'sketch')}" alt="" loading="lazy"><span>sketch.png</span></div>
          <div class="msg pdf">${I.doc}<span>spec.pdf · 3 pages</span></div>
        </div>
        <div class="std-arrow" aria-hidden="true"><span></span></div>
        <div class="std-out">
          <div class="form">
            <div class="fh"><span class="eb">One standard brief</span><span class="stamp">Signed off v1</span></div>
            ${[['Item', 'AI recorder card · magnetic', 'You said', 'said'], ['Quantity', '10,000', 'You said', 'said'], ['Size', '86 × 54 × 3 mm', 'From file', 'file'], ['Housing', 'Aluminium · anodised', 'AI guess', 'ai'], ['Certification', 'FCC · CE', 'AI guess', 'ai'], ['Delivery', '2027-01-20 · Los Angeles', 'You said', 'said'], ['Payment', '30% / 70% · balance in escrow', 'You chose', 'said']]
              .map(([k, v, s, c], i) => `<div class="fr" style="--i:${i}"><span class="k">${k}</span><span class="v">${v}</span><span class="src s-${c}">${s}</span><span class="ok">${I.check}</span></div>`).join('')}
          </div>
          <div class="quotes">
            <div class="qh"><span class="eb">Five quotes, comparable line by line</span></div>
            <table><thead><tr><th>Who</th><th>Unit price</th><th>MOQ</th><th>Lead time</th></tr></thead><tbody>
              ${[['Zhilu Tech · Shenzhen', '$7.60', '1,000', '25 days', 1], ['Shengzhun Electronics · Dongguan', '$7.95', '2,000', '22 days'], ['Minh An · Hanoi', '$8.10', '3,000', '30 days'], ['Kaya Elektronik · Istanbul', '$9.40', '500', '18 days'], ['Huaxin Solutions · Huaqiangbei', '$8.30', '1,000', '20 days']]
                .map(([w, p, m, d, best], i) => `<tr class="${best ? 'best' : ''}" style="--i:${i}"><td data-raw>${w}</td><td class="n">${p}</td><td class="n">${m}</td><td class="n">${d}</td></tr>`).join('')}
            </tbody></table>
            <p class="fine">Example figures.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="ch ch-world" id="s2">
      <header class="chh"><span class="num">03</span><span class="kick" data-raw>Inquiry · negotiation</span><h2 data-raw>A hundred factories at once. <em>While you sleep.</em></h2>
        <p data-raw>Your agent opens a room with each factory’s agent and aligns 14 items one by one — price, lead time, payment, certification. Mismatches get countered back and forth; only real decisions come to you.</p></header>
      <div class="world">
        <div class="w-globe"><div class="gl-box" id="globe"></div></div>
        <div class="w-side">
          <ol class="funnel" id="funnel">
            <li data-f="0"><b class="n" data-to="1000">0</b><span>read</span><i>Public profiles; nobody is bothered</i></li>
            <li data-f="1"><b class="n" data-to="100">0</b><span>asked</span><i>One standard brief, sent at once</i></li>
            <li data-f="2"><b class="n" data-to="5">0</b><span>Negotiate</span><i data-raw>aligned item by item, countered back and forth</i></li>
            <li data-f="3"><b class="n" data-to="1">0</b><span>signed</span><i>You nod, both sides sign</i></li>
          </ol>
          <div class="nego" id="nego" data-raw>
            <div class="ng-h"><span class="eb">Inquiry room · Zhilu Tech</span><span class="ng-clock" id="wclock"><b id="wtime" class="mono">23:00</b><span class="cs">you sleep, it negotiates</span><span id="wfrom" hidden></span></span></div>
            <div class="ng-cols"><span></span><span>Your agent</span><span>Their agent</span><span></span></div>
            <ol class="ng-list" id="nglist"></ol>
            <p class="ng-sum" id="ngsum"></p>
          </div>
          <div class="limits" data-raw><span class="eb">No longer a limit</span>${['How many', 'Where', 'Language', 'Time zones', 'Jargon', 'Category', 'MOQ', 'Trust'].map(x => `<s>${x}</s>`).join('')}</div>
        </div>
      </div>
      <div class="fair" data-raw><h3>Matching looks only at your brief. <em>Nobody can buy a higher spot.</em></h3>
        <p>Traffic platforms earn by selling exposure, so you first see whoever paid most. We earn only when your order actually closes.</p>
        ${vsTable('buy')}</div>
    </section>

    <section class="ch ch-dc" id="s4" data-raw>
      <header class="chh"><span class="num">04</span><span class="kick">Dynamic contract · settlement</span><h2>What’s negotiated <em>is the contract.</em></h2>
        <p>Every item the two agents align goes straight into one dynamic contract: each clause has a source and takes effect only when both owners approve. Quantity changes, a failed inspection, a delay — a new version is cut.</p></header>
      <div class="dyn" id="dc">
        <div class="dyn-talk"><span class="eb">What was said</span><div class="dyn-msgs" id="dctalk"></div></div>
        <div class="dyn-card">
          <div class="dyn-h"><span class="eb">Dynamic contract</span><b class="mono" id="dcv">v3</b><span class="sp"></span><span class="c ok" id="dcst"></span></div>
          <ol class="dyn-cl" id="dccl"></ol>
          <div class="dyn-try"><span>Change something — the contract follows</span><div><button class="b sm gh" data-dc="qty">Raise quantity to 12,000</button><button class="b sm gh" data-dc="qc">Inspection fails</button><button class="b sm gh" data-dc="usdt" title="where enabled">Pay in USDT</button><button class="lk" data-dc="reset">Reset</button></div></div>
        </div>
        <div class="dyn-pay">
          <span class="eb">Paid out by the contract</span>
          <ol class="dyn-ms" id="dcms"></ol>

        </div>
      </div>
      <div class="payband">
        <div class="pb-h"><h3>The money <em>follows the contract.</em></h3>
          <p>Equator is also a payments company. Funds sit with a licensed escrow institution; Equator instructs each payout exactly as your signed contract says.</p></div>
        <ul class="pb-facts">
          <li><b>VASP + PSP licences in Georgia</b><span>held by our joint venture, supervised by the National Bank of Georgia</span></li>
          <li><b>USD · EUR · GEL · GBP · CNY · USDT</b><span>Settled through banks in Georgia. USDT is enabled market by market; elsewhere, pay by bank wire</span></li>
          <li><b>Sellers in China are paid in CNY</b><span>through licensed Chinese institutions</span></li>
        </ul>
      </div>
      <div class="dyn-both"><div><b>For the buyer</b><p>Inspection fails, no balance due. Object, and the payout stops.</p></div><div><b>For the seller</b><p>The deposit reaches you the day it lands; the balance waits in escrow and releases itself when the conditions are met.</p></div></div>
      <p class="fine">Demo. This build does: versioned terms → approval by both owners → PO / PI signed by both → deposit → inspection report sent directly → balance into escrow → B/L check → 5-business-day objection period → automatic release → telex release. Changes after signing, what happens after a failed re-check, real payments and stablecoin settlement are not wired in yet; escrow is a simulated ledger.</p>
    </section>

    <section class="ch ch-hitl" id="s5">
      <header class="chh" data-raw><span class="num">05</span><span class="kick">Human in the loop</span><h2>Machines do the legwork. <em>People decide.</em></h2>
        <p>Information moves between you, your agent, their agent and their owner — anyone can add or remove, and every change is attributed. Whatever goes out, gets signed or gets paid waits for your click; payouts follow the conditions you signed, and you can stop one any time.</p></header>
      <div class="hl-loop" data-raw aria-hidden="true">${[['You', 'say, change, approve'], ['Your agent', 'fills in, asks, negotiates'], ['Their agent', 'answers, quotes, counters'], ['Their owner', 'confirms, signs']].map(([a, b], i) => `<div class="nd n${i}"><b>${a}</b><span>${b}</span></div>${i < 3 ? '<span class="wire"><i></i><i></i></span>' : ''}`).join('')}</div>
      <div class="hl">
        <div class="hl-brief" data-raw><span class="eb">The brief keeps changing</span><ul class="hl-chips" id="hlb"></ul><p class="hl-log" id="hllog"></p></div>
        <div class="apv demo" id="dapv">
          <div class="ah"><span class="eb">Your decision <i class="dm">Demo</i></span><b>Who should make the AI recorder card?</b></div>
          <p>Of the five, Zhilu has the lowest unit price, a reachable MOQ of 1,000, and 25 days makes January.</p>
          <div class="ao">
            <button class="rec" data-d="0"><b>Zhilu Tech · Shenzhen<em class="rt">Recommended</em></b><span class="amt">$76,000</span><span>10,000 × $7.60 · 30% deposit, balance after inspection</span></button>
            <button data-d="1"><b>Shengzhun Electronics · Dongguan</b><span class="amt">$79,500</span><span>MOQ 2,000 · 22 days</span></button>
            <button data-d="2"><b>Not yet</b><span>One more counter-offer</span></button>
          </div>
          <div class="dres" id="dres" aria-live="polite" hidden></div>
        </div>
        <div class="hl-run" data-raw><span class="eb">Runs where you need it</span>
          <div class="hr"><b>Online</b><p>Open and go; pick up on any device.</p></div>
          <div class="hr"><b>Local</b><p>The whole system on your servers, with your own models; your files stay in. Only RFQs, orders and payment instructions go out — each one logged.</p></div>
          <button class="lk" data-goto="/pricing">See pricing ${I.chev}</button></div>
      </div>
      <div class="hq" data-raw><h3>You might be wondering</h3>
        ${HQ().map(([q, a2]) => `<details><summary><span>${q}</span>${I.chev}</summary><p>${a2}</p></details>`).join('')}</div>
      <div class="end">
        <h2>Now, <em>say what you want made.</em></h2>
        ${composer('end')}
      </div>
    </section>
  </main>
  ${footer()}`;

  bindTop(); bindFooter(app); bindComposer('hero'); bindComposer('end'); bindGo($('#s0 .hk0'));
  document.title = 'Equator Port · Your agent for the physical world';
  guide(ex);
  $$('[data-jump]').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); jump(a.dataset.jump); }));
  $$('[data-goto]').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); go(a.dataset.goto); }));
  $$('[data-open]').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); go('/p/' + a.dataset.open); }));
  setTimeout(() => { if (innerWidth > 760) $('#ta-hero')?.focus({ preventScroll: true }); }, 60);
  nego(); contract(); hitl(); sign(); rotate();
  $$('[data-tpl]').forEach(b => b.addEventListener('click', () => {
    const ta = $('#ta-hero'); if (!ta) return;
    ta.value = TPL()[+b.dataset.tpl][3]; ta.dispatchEvent(new Event('input', { bubbles: true }));
    $('#ask0').scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
    later(() => { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); }, reduced ? 0 : 500);
  }));

  if (!hasGL()) { document.body.classList.add('no-gl'); staticFallback(); return; }
  hero(); split(); world(); standard();
}

// No WebGL: show the real-object image
function staticFallback() {
  for (const [id, v] of [['stage', 'real'], ['split', 'exploded']]) { const el = $('#' + id); if (el) el.innerHTML = `<img src="${img(OBJECTS[0].k, v)}" alt="">`; }
  $('#oname').textContent = L(OBJECTS[0].name);
  const v = chainVals(OBJECTS[0]); $$('#chain li').forEach((li, k) => { li.classList.add('on'); $('span', li).textContent = v[k]; });
}

// 0 · Idea becomes real
function hero() {
  const stage = $('#stage'), box = stage.closest('.stage');
  const mv = new MorphView(stage, { lens: true, tilt: true, pad: .02 }); views.push(mv);
  // After leaving the page or redrawing, mv is disposed and pending show() calls resolve at once: check it still exists after every await
  const gone = () => mv.disposed || !stage.isConnected;
  let i = 0, paused = 0, busy = false;
  const dots = $$('#odots button');
  const pre = (k) => { for (const v of ['sketch', 'real']) { const im = new Image(); im.src = img(OBJECTS[k].k, v); } };
  const steps = $$('#chain li');
  let run = 0;
  async function show(n, first = false) {
    if (gone()) return;
    busy = true; i = n; const o = OBJECTS[n]; const my = ++run;
    $('#oname').textContent = L(o.name); $('#okind').textContent = L(o.kind);
    const vals = chainVals(o);
    steps.forEach((li, k) => { li.classList.remove('on'); $('span', li).textContent = vals[k]; });
    steps[0]?.classList.add('on');
    dots.forEach((d, j) => d.classList.toggle('on', j === n));
    box.classList.remove('real');
    if (first) { await mv.show(img(o.k, 'sketch'), { dur: 0 }); await sleep(reduced ? 0 : 280); }
    else { await mv.show(img(o.k, 'sketch'), { dur: .85, dir: [-.6, .8] }); await sleep(reduced ? 0 : 420); }
    if (gone()) return;
    mv.lens(img(o.k, 'sketch'));
    // drawing appears -> brief; starts turning real -> negotiate; halfway -> contract; done -> settle
    const lit = (k) => { if (my === run) steps[k]?.classList.add('on'); };
    lit(1);
    const real = mv.show(img(o.k, 'real'), { dur: 1.25, dir: [.72, .69] });
    later(() => lit(2), reduced ? 0 : 250); later(() => lit(3), reduced ? 0 : 750);
    await real; if (gone()) return; lit(2); lit(3);
    box.classList.add('real');
    await sleep(reduced ? 0 : 200); if (gone()) return; lit(4);
    pre((n + 1) % OBJECTS.length);
    busy = false;
  }
  show(0, true);
  every(() => { if (busy || gone() || Date.now() < paused || !mv.visible || document.hidden) return; show((i + 1) % OBJECTS.length); }, 6200);
  dots.forEach((d, j) => d.addEventListener('click', () => { paused = Date.now() + 20000; if (!busy) show(j); }));
}

// 1 · Split it the way the industry does: who you deal with (one turnkey factory / a solution house with its factory / an assembler plus core-part makers) and which parts each covers
function card(type) {
  const t = TYPES[type]; if (!t) return '';
  return `<dl class="sup">${ROWS.map(([k, lab]) => `<div><dt>${esc(L(lab))}</dt><dd>${esc(L(t[k]))}</dd></div>`).join('')}</dl>`;
}
const JOIN = { en: ', ' };
const DEALS = { en: (n) => `<em>${n}</em> parties to deal with` };
const COVERS = { en: 'Covers' };
const NEEDL = { en: 'A clear, real brief' };
const LEADL = { en: 'Typical timeline' };
function split() {
  const box = $('#split'); const mv = new MorphView(box, { lens: false, tilt: true, pad: .02, glow: .9 }); views.push(mv);
  const wrap = box.closest('.split'), pins = $('#pins'), parts = $('#sparts'), pk = $('#spick');
  let cur = -1, seen = false, open = 0, on = -1, run = 0;
  const picks = $$('#spick button');
  const lg = () => 'en';
  const O = () => OBJECTS[cur];
  // Right side: one row per supplier; the parts it covers are listed, numbered the same as the pins on the image
  function list(o) {
    parts.innerHTML = o.deals.map((d, j) => `<li style="--i:${j}" data-d="${j}" class="m-${d.mode} ${j === open ? 'open' : ''}">
      <button class="prow"><span class="pi">${String(j + 1).padStart(2, '0')}</span><span class="pn">${esc(L(d.role))}</span><span class="pt">${esc(L(MODE[d.mode]))}</span>${I.chev}</button>
      ${d.covers.length ? `<div class="pcov"><span class="cl">${COVERS[lg()]}</span>${d.covers.map(i => `<button class="cp" data-p="${i}"><b>${i + 1}</b>${esc(L(o.parts[i].name))}</button>`).join('')}</div>` : ''}
      <div class="pcard">${card(d.t)}</div></li>`).join('');
  }
  // On the image: one numbered pin per part; hovering shows its name (pins on the right show the name to the left)
  function dots(o) {
    pins.innerHTML = o.parts.map((p, j) => p.at ? `<i data-p="${j}" class="${p.at[0] > .6 ? 'l' : ''}" style="left:${p.at[0] * 100}%;top:${p.at[1] * 100}%;--i:${j}" role="button" tabindex="0" aria-label="${j + 1} ${esc(L(p.name))}"><b>${j + 1}</b><em>${esc(L(p.name))}</em></i>` : '').join('');
  }
  // Only three pieces of state: which supplier is open (its parts are filled), which part is picked (name stays on), and which one is hovered
  function paint() {
    const o = O(); if (!o) return;
    const mine = new Set(o.deals[open]?.covers || []);
    $$('li', parts).forEach(li => li.classList.toggle('open', +li.dataset.d === open));
    $$('i', pins).forEach(x => { x.classList.toggle('hi', mine.has(+x.dataset.p)); x.classList.toggle('on', +x.dataset.p === on); });
    $$('.cp', parts).forEach(x => x.classList.toggle('on', +x.dataset.p === on));
  }
  const hover = (j) => { $$('i', pins).forEach(x => x.classList.toggle('hv', +x.dataset.p === j)); $$('.cp', parts).forEach(x => x.classList.toggle('hv', +x.dataset.p === j)); };
  // Picking a part opens the supplier it belongs to
  function choose(j) {
    const o = O(); if (!o) return;
    on = on === j ? -1 : j;
    if (on >= 0 && !(o.deals[open]?.covers || []).includes(on)) { const d = o.deals.findIndex(x => x.covers.includes(on)); if (d >= 0) open = d; }
    paint();
    if (on >= 0 && innerWidth <= 900) $(`.cp[data-p="${on}"]`, parts)?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }
  // Switching objects: load the image first, then swap image, text and pins together. Rapid taps keep only the last one
  async function pick(n, first = false) {
    if (n === cur && !first) return;
    const my = ++run, prev = cur, o = OBJECTS[n];
    picks.forEach((b, j) => b.classList.toggle('on', j === n));
    if (!first && Date.now() > jumping) pk.scrollTo({ left: picks[n].offsetLeft - pk.clientWidth / 2 + picks[n].offsetWidth / 2, behavior: reduced ? 'auto' : 'smooth' });
    wrap.classList.add('ld');
    const url = img(o.k, 'exploded');
    try { await Promise.all([loadTex(url), first ? loadTex(img(o.k, 'real')) : null, mv.queue]); }
    catch { if (my === run) { wrap.classList.remove('ld'); picks.forEach((b, j) => b.classList.toggle('on', j === prev)); $('#sphint').textContent = 'That image didn’t load. Tap it again.'; } return; }
    if (my !== run || mv.disposed) return;
    cur = n; open = 0; on = -1;
    const nDeal = o.deals.filter(d => d.mode === 'contract' || d.mode === 'service').length;
    $('#ssum').innerHTML = `<b>${esc(L(o.name))}</b>
      <div class="need"><span class="eb">${NEEDL[lg()]}</span><span class="chips">${(o.need || []).map(x => `<i>${esc(L(x))}</i>`).join('')}</span></div>
      <span class="dn">${DEALS[lg()](nDeal)}${o.lead ? ` · <span class="lt">${LEADL[lg()]} ${esc(L(o.lead))}</span>` : ''}</span><span class="ds">${esc(L(o.sum))}</span>`;
    list(o); dots(o); paint();
    $('#sphint').textContent = HINT();
    pins.classList.remove('in'); parts.classList.remove('in');
    wrap.classList.remove('ld');
    requestAnimationFrame(() => parts.classList.add('in'));
    if (first) { await mv.show(img(o.k, 'real'), { dur: 0 }); await sleep(reduced ? 0 : 350); if (my !== run || mv.disposed) return; }
    await mv.show(url, { dur: first ? 1.2 : .55, dir: [0, 1] });
    if (my !== run || mv.disposed) return;
    pins.classList.add('in');
    const nx = OBJECTS[(n + 1) % OBJECTS.length]; loadTex(img(nx.k, 'exploded')).catch(() => { });   // preload the next one
  }
  const HINT = () => 'Numbers on the picture match the parts in the list. Tap either.';
  parts.addEventListener('click', (e) => {
    const cp = e.target.closest('.cp'); if (cp) { e.stopPropagation(); return choose(+cp.dataset.p); }
    const li = e.target.closest('li'); if (!li || !e.target.closest('.prow')) return;
    open = +li.dataset.d === open ? -1 : +li.dataset.d; on = -1; paint();
  });
  pins.addEventListener('click', (e) => { const x = e.target.closest('i'); if (x) choose(+x.dataset.p); });
  pins.addEventListener('keydown', (e) => { const x = e.target.closest('i'); if (x && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(+x.dataset.p); } });
  for (const el of [pins, parts]) {
    el.addEventListener('pointerover', (e) => { const x = e.target.closest('[data-p]'); if (x && e.pointerType !== 'touch') hover(+x.dataset.p); });
    el.addEventListener('pointerleave', () => hover(-1));
  }
  pins.addEventListener('pointerout', (e) => { if (e.target.closest('i')) hover(-1); });
  parts.addEventListener('pointerout', (e) => { if (e.target.closest('.cp')) hover(-1); });
  picks.forEach((b, j) => { b.addEventListener('click', () => pick(j)); b.addEventListener('pointerenter', () => loadTex(img(OBJECTS[j].k, 'exploded')).catch(() => { }), { passive: true }); });
  $('[data-guide]').addEventListener('click', () => guideModal());
  onSee($('#s1'), (vis) => { if (vis && !seen) { seen = true; pick(0, true); } }, { threshold: .2 });
  // Pins must line up with the image, which is placed with contain
  const fit = () => { const r = box.getBoundingClientRect(); const z = Math.min(r.width, r.height) * .96; pins.style.width = z + 'px'; pins.style.height = z + 'px'; };
  const ro = new ResizeObserver(fit); ro.observe(box); ios.push(ro); fit();
}

// 2 · A thousand factories, asked at once
const HOMES = [[34.05, -118.24, 'Los Angeles'], [53.55, 9.99, 'Hamburg'], [43.24, 76.89, 'Almaty'], [-23.55, -46.63, 'São Paulo'], [25.2, 55.27, 'Dubai'], [40.71, -74.0, 'New York']];
function hello(lat, lon) {
  if (lon > 97 && lon < 123 && lat > 18 && lat < 42) return ['Can do · MOQ 500', 'Yes, 25 days to ship', 'Sample 7 days'];
  if (lon > 102 && lon < 110 && lat > 8 && lat < 22) return ['Có thể làm · MOQ 300'];
  if (lon > 25 && lon < 45 && lat > 36 && lat < 42) return ['Evet · 12 gün'];
  if (lon > 60 && lon < 90 && lat > 40) return ['Yes · 20 days'];
  if (lon > 30 && lon < 60 && lat > 50) return ['Yes, we can'];
  if (lon < -30 && lat < 33) return ['Sí · 15 días'];
  if (lon > 68 && lon < 90 && lat < 30) return ['Yes · 18 days'];
  if (lon > 125 && lon < 130 && lat > 33) return ['Yes, possible'];
  if (lon > 130 && lat > 30) return ['We can do it'];
  if (lon > -10 && lon < 25 && lat > 35) return ['Ja · 3 Wochen', 'Oui · 4 semaines', 'Sì · 20 giorni'];
  return ['Can do · 10 days'];
}
function world() {
  const gv = new GlobeView($('#globe'), { focus: [30, 60], radius: .4, spin: .05 }); views.push(gv);
  // A thousand factories: scatter a few around each manufacturing city
  const rnd = (a) => (Math.random() - .5) * a;
  const pts = []; let id = 0;
  for (const [la, lo] of WORLD) { const n = la > 18 && la < 42 && lo > 100 && lo < 123 ? 14 : 6; for (let k = 0; k < n; k++) pts.push({ id: id++, lat: la + rnd(k ? 4 : 0), lon: lo + rnd(k ? 5 : 0), state: 'idle', scale: .8 + Math.random() * .4 }); }
  gv.setPoints(pts.map(p => ({ ...p, state: 'hide' })));
  const N = (el, to, dur = 900) => { const t0 = performance.now(); const f = () => { const k = Math.min(1, (performance.now() - t0) / dur); el.textContent = num(Math.round(to * (1 - Math.pow(1 - k, 3)))); if (k < 1) requestAnimationFrame(f); }; f(); };
  const fl = $$('#funnel li');
  let run = 0, homeI = 0, active = false;
  async function show() {
    const my = ++run; const alive = () => my === run && active;
    const home = HOMES[homeI++ % HOMES.length];
    fl.forEach(l => { l.classList.remove('on', 'done'); $('.n', l).textContent = '0'; });
    $('#wfrom').textContent = 'From' + home[2] + '';
    $$('.limits s').forEach(s => s.classList.remove('x'));
    gv.focus(home[0] * .6, home[1], false);
        const homeP = { id: 'home', lat: home[0], lon: home[1], state: 'home', tag: `<b>You</b> · ${home[2]}` };
    gv.setPoints([...pts.map(p => ({ ...p, state: 'hide', tag: '' })), homeP]);
    // read
    await sleep(350); if (!alive()) return;
    fl[0].classList.add('on'); N($('.n', fl[0]), 1000, 1300);
    gv.points.forEach(p => { if (p.id !== 'home') p.state = 'idle'; }); gv.paint();
    clock(23, 1.4);
    await sleep(1500); if (!alive()) return;
    fl[0].classList.replace('on', 'done');
    // ask
    fl[1].classList.add('on'); N($('.n', fl[1]), 100, 2600);
    const china = pts.filter(p => p.lon > 100 && p.lon < 123 && p.lat > 18 && p.lat < 42), rest = pts.filter(p => !china.includes(p));
    const asked = [...shuffle(china).slice(0, 62), ...shuffle(rest).slice(0, 38)];
    gv.focus(26, 100, false);
    asked.forEach((p, j) => later(() => { if (!alive()) return; gv.fly(home, p.id, { dur: 1.1, stay: 2.4, onArrive: () => alive() && gv.set(p.id, { state: 'asked' }) }); }, j * 26));
    strike(0, 4);
    clock(2, 2.6);
    await sleep(2900); if (!alive()) return;
    fl[1].classList.replace('on', 'done');
    // answer
    const replied = shuffle(asked).slice(0, 40);
    const tagged = new Set(); const byRegion = new Map();
    replied.forEach((p, j) => later(() => {
      if (!alive()) return;
      const h = hello(p.lat, p.lon); const key = h[0];
      let tag = '';
      if (tagged.size < 7 && !byRegion.has(key)) { byRegion.set(key, 1); tagged.add(p.id); tag = h[Math.floor(Math.random() * h.length)]; }
      gv.set(p.id, { state: 'replied', tag });
    }, j * 45));
    strike(4, 7);
    await sleep(2300); if (!alive()) return;
    // negotiate
    fl[2].classList.add('on'); N($('.n', fl[2]), 5, 700);
    const five = replied.filter(p => p.lon > 100 && p.lon < 123).slice(0, 3).concat(replied.filter(p => !(p.lon > 100 && p.lon < 123)).slice(0, 2));
    const prices = ['$7.60', '$7.95', '$8.10', '$8.30', '$9.40'];
    gv.points.forEach(p => { if (p.tag && !five.includes(p)) p.tag = ''; }); gv.syncTags();
    five.forEach((p, j) => gv.set(p.id, { state: 'quoted', tag: `<b>${prices[j]}</b>` }));
    clock(6, 1.6);
    await sleep(2000); if (!alive()) return;
    fl[2].classList.replace('on', 'done');
    // sign
    fl[3].classList.add('on'); N($('.n', fl[3]), 1, 300);
    const win = five[0];
    five.slice(1).forEach(p => gv.set(p.id, { state: 'replied', tag: '' }));
    gv.set(win.id, { state: 'signed', tag: `<b>✓ Agreed $7.60</b> · signed by both` });
    gv.focus(win.lat, win.lon, false);
    strike(7, 8);
    clock(8, 1);
    await sleep(5200); if (!alive()) return;
    fl[3].classList.replace('on', 'done');
    show();
  }
  function strike(a, b) { $$('.limits s').slice(a, b).forEach((s, j) => later(() => s.classList.add('x'), j * 280)); }
  let ck = 0;
  function clock(to, secs) {
    const from = ck, span = ((to - from + 24) % 24) || 0; const t0 = performance.now(); const el = $('#wtime');
    const f = () => { const k = Math.min(1, (performance.now() - t0) / (secs * 1000)); const h = (from + span * k) % 24; ck = h; el.textContent = String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.floor((h % 1) * 60)).padStart(2, '0'); const cs = $('#wclock .cs'); if (cs) cs.textContent = h >= 7 && h < 22 ? 'you wake up — it is done' : 'you sleep, it negotiates'; if (k < 1 && active) requestAnimationFrame(f); };
    f();
  }
  onSee($('#s2'), (vis) => { const was = active; active = vis; if (vis && !was) { ck = 23; show(); } if (!vis) run++; }, { threshold: .15 });
}
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

// 3 · Make it standard
function standard() { onSee($('#s3'), (vis) => { if (vis) $('#std').classList.add('in'); }, { once: true, threshold: .25 }); }

// ───── Guidance under the input box: it needs to be very intuitive and lead to a real, clear request ─────
// Five slots under the box: what · how many · sold where · by when · image or file. A slot lights up once mentioned; tapping a missing one offers ready phrases that append to the sentence.
// Examples are typed into the box (no project starts) so people see what a clear request looks like and can tweak it.
const RX = {
  qty: /\d[\d,.]*\s*k?\s*(?:pcs|pieces|units?|sets?|pairs?)\b|\b\d{2,}[\d,]*\s*(?:of|x|×)\b|\b\d{2,}[\d,]*\s+(?!wh\b|w\b|mm\b|cm\b|ml\b|kg\b|g\b|v\b|mah\b|hz\b|days?\b|weeks?\b|months?\b)[a-z]{3,}/i,
  market: /\b(?:US|USA|EU|UK|Japan|Korea|Europe|Canada|Australia|Middle East|Southeast Asia|Kazakhstan|Russia|Germany|Georgia|China|LA|Los Angeles)\b/i,
  // Times are often spelled out ("within three months"), so number words count too
  when: /\d+\s*(?:days?|weeks?|months?)|asap|no rush|\bby\s+(?:the\s+)?(?:end\s+of\s+)?[A-Za-z]+|\b(?:within|in)\s+(?:a|an|one|two|three|four|five|six|a\s+few|\d+)\s+(?:days?|weeks?|months?)\b|\bnext\s+(?:week|month)\b/i,
};
const SLOTS = () => [
  ['what', 'What', null],
  ['qty', 'How many', ['300 units to start', '1,000 units to start', '10,000 units', 'a sample first']],
  ['market', 'Sold where', ['selling in the US', 'selling in the EU', 'selling in Japan', 'selling in China']],
  ['when', 'By when', ['needed within a month', 'needed within three months', 'no rush']],
  ['file', 'Image or file', null],
];
function guide(ex) {
  const ta = $('#ta-hero'), box = $('#gs'); if (!ta || !box) return;
  let open = '';
  const found = () => { const v = ta.value; const m = (k) => (v.match(RX[k]) || [])[0]; return { what: v.replace(RX.qty, '').replace(RX.market, '').replace(RX.when, '').replace(/[\s,.]/g, '').length >= 3 ? '✓' : '', qty: m('qty'), market: m('market'), when: m('when'), file: S.pend.length ? String(S.pend.length) : '' }; };
  const draw = () => {
    const f = found(), n = Object.values(f).filter(Boolean).length;
    box.innerHTML = `<div class="gs-row">${SLOTS().map(([k, label, opts]) => `<button type="button" class="g ${f[k] ? 'ok' : ''} ${open === k ? 'open' : ''}" data-g="${k}" aria-expanded="${open === k}">${f[k] ? I.check : I.plus}<span>${label}</span></button>`).join('')}</div>
      ${open && SLOTS().find(s => s[0] === open)?.[2] ? `<div class="gs-opts">${SLOTS().find(s => s[0] === open)[2].map(o => `<button type="button" data-add="${esc(o)}">${esc(o)}</button>`).join('')}</div>` : ''}
      <p class="gs-tip">${n >= 4 ? 'Clear enough — go ahead.' : n ? 'You can start with gaps — it will ask for what’s missing.' : 'The clearer the brief, the sharper the quotes. One sentence is enough to start.'}</p>
      <ol class="nx3"><li class="t">After you start</li><li><b>1</b>it asks a few questions and completes the brief</li><li><b>2</b>nothing reaches factories until you click</li><li><b>3</b>factories quote; items are aligned one by one</li></ol>`;
    $$('[data-g]', box).forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.g;
      if (k === 'what') { open = ''; ta.focus(); draw(); return; }
      if (k === 'file') { open = ''; $('#file-hero')?.click(); return; }
      open = open === k ? '' : k; draw();
    }));
    $$('[data-add]', box).forEach(b => b.addEventListener('click', () => {
      ta.value = ta.value.trim() ? ta.value.trim().replace(/[,.\s]+$/, '') + ', ' + b.dataset.add : b.dataset.add;
      open = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus();
    }));
    $('.cmp', $('#ask0'))?.classList.toggle('ready', n >= 2);
  };
  ta.addEventListener('input', draw);
  const mo = new MutationObserver(draw); const pend = $('#pend-hero'); if (pend) { mo.observe(pend, { childList: true }); ios.push(mo); }
  draw();
  // Examples: typed in letter by letter, left in the box
  let typing = 0;
  $$('[data-ex]').forEach(b => b.addEventListener('click', async () => {
    const x = ex[+b.dataset.ex], my = ++typing;
    $$('[data-ex]').forEach(e => e.classList.toggle('on', e === b));
    if (x.file && !S.pend.length) { try { addFiles([new File([await (await fetch(asset(x.file))).blob()], x.fname, { type: 'image/jpeg' })], 'hero'); } catch { } }
    ta.focus({ preventScroll: true }); ta.value = '';
    const step = reduced ? x.text.length : Math.max(1, Math.round(x.text.length / 28));
    for (let i = step; my === typing; i += step) { ta.value = x.text.slice(0, i); ta.dispatchEvent(new Event('input', { bubbles: true })); if (i >= x.text.length) break; await sleep(16); }
    ta.setSelectionRange(ta.value.length, ta.value.length);
    if (innerWidth <= 760) $('#ask0').scrollIntoView({ block: 'center', behavior: 'smooth' });
  }));
}

// ───── Jump to a section: land on its heading ─────
// The product strip in section 01 smooth-scrolls on its own, and Chrome stops the page scroll halfway when another smooth scroll starts.
// So the strip holds still while jumping, and the position is checked and corrected after the scroll ends.
let jumping = 0;
function jump(id) {
  const sec = $('#' + id); if (!sec) return;
  const el = $('.chh', sec) || sec;
  const y = () => Math.max(0, el.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top')) || 56) - 24);
  jumping = Date.now() + 2200;
  scrollTo({ top: y(), behavior: reduced ? 'auto' : 'smooth' });
  const fix = () => { if (Math.abs(y() - scrollY) > 4) scrollTo({ top: y() }); };
  if (reduced) return; let done = 0; const end = () => { if (!done++) fix(); };
  addEventListener("scrollend", end, { once: true }); later(end, 2000);
}

// ───── Rotate the second half of the headline; a tap jumps to that section ─────
function rotate() {
  const box = $('#rot'); if (!box) return;
  const list = ROT(); let i = 0;
  const go = () => { const to = $('em.on', box)?.dataset.to; if (to) jump(to); };
  box.addEventListener('click', go); box.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  if (reduced) return;
  every(() => {
    if (document.hidden || box.matches(':hover')) return;
    i = (i + 1) % list.length;
    const old = $('em.on', box), em = document.createElement('em');
    em.className = 'on'; em.dataset.to = list[i][0]; em.textContent = list[i][1];
    if (old) { old.classList.remove('on'); old.classList.add('out'); later(() => old.remove(), 600); }
    box.appendChild(em);
  }, 2600);
}

// ───── 03 · Item by item: both agents go through the checklist in the inquiry room (14 items in the product, 5 shown here) ─────
function nego() {
  const list = $('#nglist'), sum = $('#ngsum'); if (!list) return;
  const ok = 'Agreed', own = 'For both owners', open = 'Aligning';
  const rows = [
    { k: 'Unit price', a: 'quote for 10,000', b: ['$7.90', '$7.75', '$7.60'], end: own },
    { k: 'Quantity', a: '10,000 pcs', b: ['OK'], end: ok },
    { k: 'Lead time', a: 'need 25 days', b: ['30 days', 'extra line: 25 days'], end: own },
    { k: 'Payment', a: '30 / 70, balance into escrow after inspection', b: ['Agreed'], end: own },
    { k: 'Certs', a: 'FCC · CE', b: ['reports on file'], end: ok },
  ];
  list.innerHTML = rows.map((r, i) => `<li data-i="${i}"><b>${r.k}</b><span class="a">${r.a}</span><span class="sv"></span><em class="st"></em></li>`).join('');
  let run = 0, on = false;
  async function play() {
    const my = ++run; const alive = () => my === run && on;
    $$('li', list).forEach(li => { li.className = ''; $('.sv', li).textContent = ''; $('.st', li).textContent = ''; });
    sum.textContent = '';
    for (let i = 0; i < rows.length; i++) {
      const li = list.children[i], r = rows[i]; await sleep(reduced ? 0 : 500); if (!alive()) return;
      li.classList.add('on'); $('.st', li).textContent = open;
      for (const v of r.b) { await sleep(reduced ? 0 : 650); if (!alive()) return; const b = $('.sv', li); b.textContent = v; b.classList.remove('tick'); void b.offsetWidth; b.classList.add('tick'); }
      await sleep(reduced ? 0 : 450); if (!alive()) return;
      li.classList.replace('on', r.end === ok ? 'ok' : 'own'); $('.st', li).textContent = r.end;
    }
    sum.textContent = '11 of 14 items agreed; 3 wait for both owners.';
    await sleep(5200); if (alive()) play();
  }
  onSee($('#nego'), (vis) => { const was = on; on = vis; if (vis && !was) play(); if (!vis) run++; }, { threshold: .3 });
}

// ───── 04 · Dynamic contract: clauses come from what both sides said; a change cuts a new version; payouts follow its milestones ─────
function contract() {
  const el = $('#dc'); if (!el) return;
  const usd = (n) => '$' + Math.round(n).toLocaleString('en-US');
  const fresh = () => ({ v: 3, qty: 10000, price: 7.6, lead: 25, coin: 'USD', qc: '', pending: false, hot: '', talk: [
    ['ba', 'Your agent', '10,000 pcs — quote the volume tier.'],
    ['s', 'Zhilu’s agent', '$7.60 each, 25 days, 30 / 70.'],
    ['me', 'You', 'Fine. Third-party inspection, AQL 2.5.'],
  ] });
  let st = fresh(), timer = 0;
  const pay = () => st.coin === 'USDT' ? 'you pay USDT, seller gets CNY' : 'USD wire';
  const amt = (n) => usd(n);   // milestone amounts are in the contract currency; how you pay and what the seller receives is in the Payment clause
  const draw = () => {
    const total = st.qty * st.price;
    const cl = [
      ['price', 'Unit price', '$' + st.price.toFixed(2), 'quoted by seller’s agent, approved by both owners'],
      ['qty', 'Quantity', st.qty.toLocaleString('en-US') + ' pcs', 'you said'],
      ['lead', 'Lead time', st.lead + ' days' + (st.qc ? ' (incl. 5 days rework)' : ''), st.qc ? 'triggered by the inspection report' : 'aligned by both agents'],
      ['qc', 'Inspection', 'AQL 2.5 · ' + 'third party', 'you said; seller agreed'],
      ['pay', 'Payment', '30 / 70 · ' + pay(), st.coin === 'USDT' ? 'you changed it; settled by Equator Pay' : 'approved by both owners'],
    ];
    $('#dccl').innerHTML = cl.map(([k, a, b, c]) => `<li class="${st.hot.includes(k) ? 'hot' : ''}"><span class="k">${a}</span><b class="v">${b}</b><span class="from">${c}</span></li>`).join('');
    $('#dcv').textContent = 'v' + st.v;
    const s = $('#dcst'); s.className = 'c ' + (st.pending ? 'warn' : 'ok'); s.textContent = st.pending ? 'New version · awaiting both' : 'Approved by both';
    const ms = [
      ['Deposit 30%', total * .3, 'you pay once both sign; it goes to the factory the day it lands', 'ok'],
      ['Balance 70%', total * .7, st.qc ? 'inspection failed: not due until the re-inspection passes' : 'you pay it into escrow once inspection passes', st.qc ? 'hold' : ''],
      ['Release', total * .7, st.qc ? 'the clock starts after the re-inspection passes' : 'inspection report + B/L check, then released unless you object within 5 business days', ''],
    ];
    $('#dcms').innerHTML = ms.map(([a, n, c, cls]) => `<li class="${cls} ${st.hot.includes('ms') ? 'hot' : ''}"><i></i><b>${a}</b><span class="mono am">${amt(n)}</span><span class="cond">${c}</span></li>`).join('');
    $('#dctalk').innerHTML = st.talk.slice(-4).map(([w, who, t], i, a) => `<div class="tk ${w} ${i === a.length - 1 && st.hot ? 'new' : ''}"><span>${who}</span><p>${t}</p></div>`).join('');
  };
  const bump = (talk, hot, apply) => {
    clearTimeout(timer);
    st.talk.push(...talk); apply(); st.v++; st.pending = true; st.hot = hot; draw();
    timer = later(() => { st.pending = false; st.hot = ''; draw(); }, reduced ? 0 : 1900);
  };
  const acts = {
    qty: () => { if (st.qty === 12000) return; bump([['me', 'You', 'Make it 12,000 pcs.'], ['s', 'Zhilu’s agent', 'At 12,000 we can do $7.45.']], 'qty price ms', () => { st.qty = 12000; st.price = 7.45; }); },
    qc: () => { if (st.qc) return; bump([['x', 'Inspector', '3% defects in the sample — above AQL 2.5.'], ['s', 'Zhilu’s agent', 'Rework in 5 days, then re-inspect.']], 'lead ms', () => { st.qc = 'fail'; st.lead += 5; }); },
    usdt: () => { if (st.coin === 'USDT') return; bump([['me', 'You', 'I’ll pay in USDT.'], ['ep', 'Equator Pay', 'Your market is enabled, so yes. You pay in USDT; Zhilu is paid in CNY under the contract.']], 'pay ms', () => { st.coin = 'USDT'; }); },
    reset: () => { clearTimeout(timer); st = fresh(); draw(); },
  };
  $$('[data-dc]', $('#s4')).forEach(b => b.addEventListener('click', () => acts[b.dataset.dc]()));
  draw();
}

// ───── 05 · Human in the loop: the brief keeps changing, and every change says who made it ─────
function hitl() {
  const ul = $('#hlb'), log = $('#hllog'); if (!ul) return;
  const base = () => [['AI recorder card', ''], ['10,000 pcs', ''], ['US market', ''], ['FCC · CE', ''], ['Gift box', '']];
  const steps = [
    (c) => { c.push(['IPX4', 'add']); return ['me', 'You added: IPX4']; },
    (c) => { c[1] = ['12,000 pcs', 'chg']; return ['me', 'You changed quantity to 12,000']; },
    (c) => { c.push(['25-day lead time', 'add p']); return ['p', 'The factory added: 25-day lead time']; },
    (c) => { const i = c.findIndex(x => /Gift/.test(x[0])); if (i >= 0) c[i][1] = 'del'; return ['me', 'You removed: gift box']; },
    (c) => { c.push(['Battery size?', 'ask']); return ['ai', 'Your agent asks: what battery size?']; },
    (c) => { const i = c.findIndex(x => x[1] === 'ask'); if (i >= 0) c[i] = ['300 mAh battery', 'add']; return ['me', 'You answered: 300 mAh']; },
  ];
  let chips = base(), i = 0, on = false;
  const draw = (who, text) => {
    ul.innerHTML = chips.map(([t, s]) => `<li class="${s}">${t}</li>`).join('');
    log.className = 'hl-log ' + (who || ''); log.textContent = text || 'You, your agent and the factory can all add to it — every change is attributed.';
  };
  draw();
  every(() => {
    if (!on || document.hidden) return;
    if (i >= steps.length) { i = 0; chips = base(); draw(); return; }
    chips = chips.filter(c => c[1] !== 'del').map(c => [c[0], c[1] === 'ask' ? 'ask' : '']);
    const [who, text] = steps[i++](chips); draw(who, text);
  }, reduced ? 4000 : 2300);
  onSee($('.hl-brief'), (vis) => { on = vis; }, { threshold: .3 });
}

// ───── 05 · You decide (demo card): a tap shows the result on the spot, marked as a demo, with the next step ─────
function sign() {
  const card = $('#dapv'); if (!card) return;
  onSee(card, (vis) => { if (vis) card.classList.add('in'); }, { once: true, threshold: .2 });
  const PICK = [['Zhilu Tech · Shenzhen', 76000], ['Shengzhun Electronics · Dongguan', 79500]];
  const next = `<div class="dnx"><span class="c dash">Demo · no money moved</span><button class="b sm" data-gonext>Now tell it what you want made ${I.chev}</button></div>`;
  $$('#dapv [data-d]').forEach(b => b.addEventListener('click', () => {
    const k = +b.dataset.d;
    $$('#dapv [data-d]').forEach(x => x.classList.toggle('picked', x === b));
    const r = $('#dres'); r.hidden = false; r.classList.remove('in'); void r.offsetWidth; r.classList.add('in');
    if (k === 2) r.innerHTML = `<p><b>OK, not yet.</b> <span>Your agent will negotiate one more round and come back with a new card. No money moved.</span></p>${next}`;
    else {
      const [who, amt] = PICK[k], dep = Math.round(amt * .3);
      r.innerHTML = `<p><b>${I.check}<span>You decided:</span></b> <span>${who}</span> · <span class="mono">$${num(amt)}</span></p>
        <p class="small"><span>Next, both sides sign the PO / PI. The deposit of</span> <span class="mono">$${num(dep)}</span> <span>is paid after signing and goes to the factory the day it lands; the balance goes into escrow after inspection and is released unless you object within 5 business days.</span></p>${next}`;
    }
    $('[data-gonext]', r).addEventListener('click', () => {
      const end = $('#s5 .end'); end.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      setTimeout(() => $('#ta-end')?.focus({ preventScroll: true }), reduced ? 0 : 650);
    });
  }));
}
