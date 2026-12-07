#!/usr/bin/env python3
# Assemble the second version of the report: keep the styling, the round 1 ‘how we tested’ section, and the stuck points from index.html (update statuses to reflect round 2 results), then add the round 2 results and new stuck points.
#   python3 sim/report/build.py   → Overwrite sim/report/index.html (save the old one as index.v1.html first)
import json, os, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
css = open('/tmp/claude-501/report_css.txt').read()
method = open('/tmp/claude-501/report_method.txt').read()
r1 = open('/tmp/claude-501/report_r1.txt').read()
rows = json.load(open('/tmp/claude-501/r2rows.json'))

# Update the status of round 1 stuck points based on round 2 results
REP = [
  ('<h3>Agent says ‘can’t read the PDF, please re-upload’ before it has finished reading the material</h3><span class="c stuck">Stuck</span><span class="c wait">Fixed · pending retest</span>',
   '<h3>Agent says ‘can’t read the PDF, please re-upload’ before it has finished reading the material</h3><span class="c stuck">Stuck</span><span class="c ok">Fixed · 0 occurrences in round 2</span>'),
  ('<h3>Agent replies to an English buyer in Chinese</h3><span class="c stuck">Stuck</span><span class="c wait">Fixed · pending retest</span>',
   '<h3>Agent replies to an English buyer in Chinese</h3><span class="c stuck">Stuck</span><span class="c ok">Replies verified 35 / 38</span><span class="c wait">Names and values are in N3</span>'),
  ('<h3>Asks the same question twice</h3><span class="c odd">awkward</span><span class="c ok">Fixed · unit tested</span>',
   '<h3>Asks the same question twice</h3><span class="c odd">awkward</span><span class="c ok">Verified via click selection</span><span class="c wait">Typed answers are in N4</span>'),
  ('<h3>Agent doesn’t know what its own interface looks like</h3><span class="c odd">awkward</span><span class="c wait">Fixed · pending retest</span>',
   '<h3>Agent doesn’t know what its own interface looks like</h3><span class="c odd">awkward</span><span class="c ok">Verified</span>'),
  ('<h3>All three factories rejected within a minute, then nothing but waiting</h3><span class="c odd">awkward</span><span class="c no">Not done</span>',
   '<h3>All three factories rejected within a minute, then nothing but waiting</h3><span class="c odd">awkward</span><span class="c wait">Fixed · pending retest</span>'),
  ('<dt>To be added</dt><dd>Flow after ‘all rejected’: turn the available relaxation paths into decision cards (each with its trade-offs spelled out); clicking one restarts the search.</dd>',
   '<dt>Files changed under</dt><dd>Give the agent a ‘rejection summary’ (how many factories rejected each purchase item and why); rule: if two or more reject, group the reasons and produce a ‘how to relax’ decision card (each option spells out what to relax and what it costs); once it picks, restart the search. Round 2: all 4 jewelry factories rejected (none can do real 14K gold-filled), and 8 of 10 cosmetics factories rejected — exactly this situation.</dd>'),
  ('<h3>Too many items in the brief are marked TBD, so it’s unclear which ones the agent needs the buyer to fill in now</h3><span class="c odd">awkward</span><span class="c no">Not done</span>',
   '<h3>Too many items in the brief are marked TBD, so it’s unclear which ones the agent needs the buyer to fill in now</h3><span class="c odd">awkward</span><span class="c ok">Done · screenshot in section N</span>'),
  ('<dt>needs to be simplified</dt><dd>At the top of the board, split into two groups: ‘Blocking the next step · needs your decision’ (max 3 items) and ‘To be raised with the factory’; collapse the rest.</dd>',
   '<dt>Files changed under</dt><dd>Below the progress bar, add a line: ‘Next step: request pricing · 2 items still need your decision’, list those items (tap to fill in directly), then say ‘N other items are being raised with the factory or others — no action needed from you’.</dd>'),
  ('<h3>The platform’s own text is still in Chinese</h3><span class="c odd">awkward</span><span class="c no">Not done</span>',
   '<h3>The platform’s own text is still in Chinese</h3><span class="c odd">awkward</span><span class="c ok">Done</span>'),
  ('<dl class="bd"><dt>Scope</dt><dd>The platform-calculated details on the decision card (‘Total… goes into escrow first’), the escrow and release cards, system messages, and the description of each step in the ‘Brain’ (‘3 suppliers:…’ ‘Name “…”, 6 items’). The UI already has English and Russian; these need to match.</dd></dl>',
   '<dl class="bd"><dt>Scope</dt><dd>The platform-calculated details on the decision card (‘Total… goes into escrow first’), the escrow and release cards, system messages, and the description of each step in the ‘Brain’.</dd><dt>Files changed under</dt><dd>Write these in the boss’s language (Chinese / English / Russian; Korean and Japanese follow English). Order milestone names and the connectors inside the brain have been added to the UI glossary. Messages to factories are still in Chinese. The Chinese release-funds card in the second round of screenshots was produced before the change.</dd></dl>'),
  ('<h3>46 model calls used in 10 minutes for one order</h3><span class="c odd">awkward</span><span class="c wait">Main cause fixed · pending retest</span>',
   '<h3>46 model calls used in 10 minutes for one order</h3><span class="c odd">awkward</span><span class="c ok">False-block resend is gone</span><span class="c wait">Token usage still high, see N13</span>'),
  ('<div class="eb">Pain point</div>\n  <h2>Ranked by severity:<em>Stuck</em> the buyer can’t move forward with it,<em>awkward</em> it can be done but not smoothly</h2>',
   '<div class="eb">the bottleneck in round 1 (K / B / X)</div>\n  <h2>Round 1:<em>Stuck</em> the buyer can’t move forward with it,<em>awkward</em> it can be done but not smoothly</h2>'),
]
for a, b in REP:
    assert a in r1, a[:50]
    r1 = r1.replace(a, b)

def row(x):
    lang = {'en': 'English', 'es': 'Spain', 'fr': 'France', 'it': 'Italy', 'ru': 'Russia', 'ko': 'South Korea', 'zh': 'China'}.get(x['lang'], x['lang'])
    form = {'hardware': 'Hardware', 'hard_goods': 'tooling item', 'soft': 'Soft goods', 'furniture': 'Furniture', 'craft': 'crafts', 'formula': 'formula', 'service': 'service only'}.get(x['form'], x['form'])
    who = x['who'].replace('(domestic brand)', '').replace('already in progress (switching', 'repeat order / switch factory').replace('only one service item', 'service only')
    esc = f"${int(x['escrow'])}" if x['orders'] else '—'
    return f"<tr><td>{who}<span class=\"sub\">{x['id']}</span></td><td>{lang} · {form}</td><td class=\"n\">{x['first']} sec</td><td class=\"n\">{x['lang_ok']} / {x['agent_msgs']}</td><td class=\"n\">{x['threads']} / {x['offers']} / {x['declined']}</td><td class=\"n\">{x['blocked'] or '0'}</td><td class=\"n\">{esc}</td><td class=\"n\">{x['offline']}</td><td class=\"n\">{x['ux']}<span class=\"sub\">Stuck {x['stuck']}</span></td></tr>"

T = lambda k: sum((x[k] or 0) for x in rows)
fig = lambda src, cap, kind='ph', tag='bf', lab='before': f'<figure class="{kind}"><span class="noimg" style="display:block;padding:18px;border:1px dashed #bbb;color:#888;font:13px/1.4 system-ui">Screenshot not included in the public repository</span><figcaption><b class="{tag}">{lab}</b>{cap}</figcaption></figure>'
AF = lambda src, cap, kind='ph': fig(src, cap, kind, 'af', 'after')
BF = lambda src, cap, kind='ph': fig(src, cap, kind, 'bf', 'Round 2')

def card(id_, cls, title, sev, st, body, shots=''):
    sevc = {'Stuck': 'stuck', 'awkward': 'odd', 'minor issue': 'minor'}[sev]
    chips = ''.join(f'<span class="c {c}">{t}</span>' for c, t in st)
    return f'''<article class="f {cls}"><div class="hd"><span class="id">{id_}</span><h3>{title}</h3><span class="c {sevc}">{sev}</span>{chips}</div><dl class="bd">{body}</dl>{f'<div class="shots">{shots}</div>' if shots else ''}</article>'''

N = [
 card('N1', 'k', 'service order went into escrow at a per-person-day rate: agreed all-in $771, but escrow only took $268', 'Stuck', [('wait', 'fixed · pending retest')],
  '<dt>evidence</dt><dd>the Dubai inspection buyer chose Chengheng (all-in USD 771), the platform order said ‘268 USD into escrow’, and the release card also said ‘confirm, release 268 USD’. When the buyer made the decision, they wrote:<q>Approved ONLY on the written basis of fixed all-in USD 771 (not USD 268 shown on the button)</q>. The domestic hardware buyer’s order was the same: the card said ‘total 300 USD’, while the description said 300 + 620.</dd><dt>Reason</dt><dd>the service quote has only one price field, and the other side filled in the unit price (per person-day); the all-in total was written in the notes, and the platform charged based on price.</dd><dt>Files changed under</dt><dd>add a total (all-in total) field to the service quote, which the counterparty agent must fill in; the platform takes total into escrow, and if there is no total it uses unit price × quantity; the negotiation page compares by total and shows both total and unit price on two lines.</dd>',
  BF('r2-02-b157-deal-desk.jpg', 'Dubai inspection: the negotiation page said $771 agreed, but the order and money showed $268 in escrow, and the bottom-left release card said ‘release 268 USD’ (in Chinese, produced before the platform copy was changed)', 'dk')),
 card('N2', 'k', 'the budget leak guard blocked another false positive: target price ‘max $11’, and the inquiry was blocked 7 times', 'Stuck', [('ok', 'Fixed · unit tested')],
  '<dt>evidence</dt><dd>Korean hardware buyer (magnetic power bank), target price written as ‘$9.5, max $11’; inquiries containing ‘11’ (such as iPhone 11, November) were blocked 7 times, and the first reply was delayed to 494 seconds.</dd><dt>Files changed under</dt><dd>integers below 100 are only blocked when written as money ($11, 11 USD, 11 dollars); decimals and large numbers are still blocked as whole words. Added 2 unit checks.</dd>'),
 card('N3', 'b', 'the reply is now in their language, but the brief’s names, item names, and values are still in Chinese', 'awkward', [('wait', 'Fixed · pending retest')],
  '<dt>evidence</dt><dd>Thai buyer: the reply is in English, but the item name is ‘SW-SP20 private-mold portable Bluetooth speaker’, and the item names are ‘first order quantity’ and ‘three-color quantity split’. Australian buyer:<q>Agent switches between fluent English and Chinese-only status updates</q>.</dd><dt>Files changed under</dt><dd>when writing briefs, question cards, and decision cards for non-Chinese-speaking bosses, fields with too high a proportion of Chinese are directly rejected by the tool, requiring them to be rewritten in their language (factory names and model numbers may stay in the original); if the last paragraph is still in Chinese, it is automatically rewritten into their language before sending. 3 unit checks.</dd>'),
 card('N4', 'k', 'the buyer typed an answer, but the question card is still hanging there, and the agent asks again', 'Stuck', [('wait', 'Fixed · pending retest')],
  '<dt>evidence</dt><dd>all 7 buyers mentioned it. Kazakh LED wholesaler:<q>I already replied: different factories, only a valid EAC in hand. Continue.</q>(I already answered, continue). Italian furniture buyer: the question was already answered in a long message, but the card is still there.</dd><dt>Reason</dt><dd>only clicking a card option counts as ‘answered’; typed answers do not.</dd><dt>Files changed under</dt><dd>tell the agent ‘the boss typed an answer while question cards were still open’, with the rule: first check which ones he has already answered, remove those from the cards and write them into the brief; the question cards can be closed as a group.</dd>',
  BF('r2-05-b132-chat-ru-375.jpg', 'Kazakh LED wholesaler (Russian interface): was asked to answer again after already answering two questions; the disconnection prompt was in Russian')),
 card('N5', 'b', 'the factory’s raw error (429) is displayed directly on the negotiation page', 'awkward', [('ok', 'Fixed')],
  '<dt>evidence</dt><dd>5 buyers saw it <q>ModelAccountTpmRateLimitExceeded</q> one type of raw text,<q>looks like a broken website</q>.</dd><dt>Files changed under</dt><dd>when the counterparty agent errors out, only send ‘the other side hasn’t responded yet, the platform is automatically retrying’, with automatic retries after 1, 2, and 4 minutes; raw errors go only into the brain.</dd>'),
 card('N6', 'b', '76 RFQs sent, 52 rejected: I didn’t check their MOQ and core business before sending', 'awkward', [('wait', 'Fixed · pending retest')],
  '<dt>evidence</dt><dd>Precision pump collars for a cosmetics order were sent to a filling plant and a toy injection molder (both rejected). Many rejections said ‘MOQ 5,000, you only want 3,000’ or ‘we don’t do cleansers’ — all of which were already in their public profiles.</dd><dt>Files changed under</dt><dd>Rule: before sending, check their MOQ, core categories and products; don’t send when there’s an obvious mismatch. If there’s no suitable factory in the network, tell the boss directly and suggest an engineering or service provider. The network is indeed missing precision injection molding and packaging tooling factories (a distribution issue in the simulated merchants).</dd>'),
 card('N7', 'b', 'Rejected and still-in-talks inquiries are mixed together, so I can’t tell which one still has a chance', 'awkward', [('ok', 'Fixed · Screenshot')],
  '<dt>evidence</dt><dd>US jewelry buyer:<q>All four supplier threads are declined, but the tab still presents them like active negotiations</q>.</dd><dt>Files changed under</dt><dd>Rejected inquiries are moved to the bottom of the negotiation page, and the conversations are collapsed into ‘N suppliers declined · tap to see why’.</dd>',
  BF('r2-04-b097-deal-desk.jpg', 'Before: all 4 rejected, displayed the same way as the ones still in talks', 'dk') + AF('r2after-01-b097-deal-375.jpg', 'After: rejected ones are collapsed, tap to see the reason')),
 card('N8', 'k', 'Factory replies are all in Chinese, so foreign buyers can’t understand them or check details themselves', 'Stuck', [('no', 'Not done')],
  '<dt>evidence</dt><dd>Spanish, French, English and Russian buyers all mentioned this:<q>Supplier messages are in Chinese even though I only read English, so I have to rely on the agent summary and cannot independently verify</q>The Dubai buyer who asked for ‘everything in writing’ cared about this most.</dd><dt>To add</dt><dd>On the negotiation page, show a translation in the buyer’s language next to each supplier message (or a one-line status per supplier: what they quoted, where it’s stuck).</dd>'),
 card('N9', 'k', 'They asked me to confirm release of payment on delivery, but I can’t see the deliverable (inspection report)', 'Stuck', [('no', 'Not done')],
  '<dt>evidence</dt><dd>Domestic hardware buyer:<q>The order shows Delivered, awaiting confirmation, but on the current screen I don’t see an obvious View attachment / PDF entry</q>; the Dubai inspection order’s release card doesn’t have the report attached either.</dd><dt>To be added</dt><dd>Milestone with deliverables: the supplier must attach files (report, photos, bill of lading) when they deliver; the release card opens them directly, and no release card appears if nothing is attached.</dd>'),
 card('N10', 'b', 'The buyer changed their mind, but the brief still shows the old values', 'awkward', [('wait', 'Fixed · pending retest')],
  '<dt>evidence</dt><dd>Australian buyer: the date is void, yet the board still says arrives at warehouse Sept 20,<q>I have to mentally correct it myself before forwarding to Ashwin</q>; Kazakhstan wholesaler: the old PO’s $5.20 / $3.80 is shown on the board as if it were the new target price, and the old quantity is treated as the default option; US jewelry buyer: the agent already said 925 silver plated with 3 microns GF is not viable, but the brief still records it.</dd><dt>Files changed under</dt><dd>Rule: once they change their mind or the brief is found to be wrong or outdated, fix the old values in this round; the old PO / PI figures are for reference only, not as defaults for the new order.</dd>'),
 card('N11', 'x', 'questions cut off mid-sentence; “Decide for me” (in Russian) appeared twice', 'minor issue', [('ok', 'Fixed')],
  '<dt>evidence</dt><dd>French, Italian, English and Russian buyers all saw questions cut off mid-sentence (they used to be cut at 120 characters); the Russian options showed “Decide for me” twice.</dd><dt>Files changed under</dt><dd>Relax the limit to 220 characters and cut at word boundaries; recognize “you decide for me” across languages and stop adding it repeatedly.</dd>'),
 card('N12', 'b', 'Same PDF read 14 times; the agent never said “received it,” so the buyer uploaded it again', 'awkward', [('wait', 'Fixed · pending retest')],
  '<dt>evidence</dt><dd>On the Thailand speaker brief, the agent read the same spec sheet 14 times across several rounds. Its first line was “I\'ll read the full spec first,” so the buyer thought the upload failed and sent another copy.</dd><dt>Files changed under</dt><dd>In a single round, each piece of material is read only once. Rule: once materials are uploaded, the first sentence must state which ones were received and what key points were read out.</dd>'),
 card('N13', 'b', 'Too many tokens; sending everything at once triggers rate limits: 12 buyers burned 11.6M input tokens in 25 minutes, and half the calls failed', 'awkward', [('wait', 'Partially fixed')],
  '<dt>evidence</dt><dd>Of 1,217 calls in round two, 585 were rate-limited by Ark (429), and buyers saw 35 “disconnected” alerts in total. Every wake-up of the agent carried the full current state (about 10k tokens on average), so it snowballed step by step.</dd><dt>Files changed under</dt><dd>On rate limit, retry a few more times (3, 6, 12, 24, 30 seconds) before counting it as a failure; web search returns only the top 8 results and specs are truncated.</dd><dt>Still to do</dt><dd>Slim down the context: only give the full text of materials needed for this round and the last few turns of conversation; before launch, queue by concurrency level and account quota.</dd>'),
 card('N14', 'x', 'Every time the server restarts, factory replies and boss messages still in the queue are lost', 'minor issue', [('ok', 'Fixed')],
  '<dt>Files changed under</dt><dd>On restart, re-wake sessions that haven’t replied to the buyer yet, and projects where the boss has spoken but the agent hasn’t replied.</dd>'),
 card('N15', 'b', 'Amounts only in USD: domestic buyers need CNY and tax invoices, and buyers in Kazakhstan need tenge', 'awkward', [('no', 'Not done')],
  '<dt>evidence</dt><dd>Domestic hardware inventor:<q>The quote is in dollars only. I’m a small domestic brand settling in RMB, so I have to convert it myself, and it doesn’t say how the 13% tax invoice will be issued later.</q>; Kazakhstan ceramics wholesaler:<q>I don’t see the total in tenge</q>(No total in tenge is shown).</dd><dt>To add</dt><dd>Show both the quote and the decision card in the buyer’s home currency (converted at the day’s rate, with a note that it’s a conversion); domestic buyers go the RMB, tax-inclusive invoicing route.</dd>'),
]

r2 = f'''
<section class="s"><div class="w">
  <div class="eb">Round 2 · after the first batch of fixes</div>
  <h2>Run the same batch of buyers again,<em>plus service-only and repeat-order factory switching</em></h2>
  <p class="lede">Re-run the 9 buyers from round 1 as-is, plus 3 new types (Kazakhstan LED wholesaler repeat order, Australian brand adding a second factory, Dubai inspection-only), 25 minutes each. At 12 concurrent sessions, half of the Ark account’s calls were rate-limited, so first replies were slower and disconnect prompts appeared more often; these were caused by account limits, not by this batch of changes.</p>
  <div class="tbl"><table>
    <thead><tr><th>What to watch</th><th>Round 1</th><th>Round 2</th></tr></thead>
    <tbody>
      <tr><td>Agent replies in the buyer’s language</td><td class="n">Thailand order 0 / 6</td><td class="n">35 / 38</td></tr>
      <tr><td>Inquiry wrongly blocked by the platform</td><td class="n">17 times</td><td class="n">7 times (all on the Korean order’s $11, fixed)</td></tr>
      <tr><td>said ‘PDF can’t be read, please re-upload’</td><td class="n">2 briefs</td><td class="n">0</td></tr>
      <tr><td>the raw error appeared in the session</td><td class="n">present on every disconnect</td><td class="n">0 (still present on the negotiation page; fixed in N5)</td></tr>
      <tr><td>RFQ sent / quote received / rejected</td><td class="n">3 / 0 / 3</td><td class="n">{T('threads')} / {T('offers')} / {T('declined')}</td></tr>
      <tr><td>reached escrow</td><td class="n">0</td><td class="n">3 briefs (sampling $115, inspection $300, verification $268)</td></tr>
      <tr><td>first reply (median)</td><td class="n">58 seconds (1 brief)</td><td class="n">112 seconds (12 concurrent, half of calls rate-limited)</td></tr>
    </tbody></table></div>

  <div class="tbl"><table>
    <thead><tr><th>Buyer</th><th>Language · format</th><th>first reply</th><th>reply language pairs</th><th>RFQ / Quote / decline</th><th>wrongly blocked</th><th>entered escrow</th><th>disconnect prompt</th><th>the blockers they noted</th></tr></thead>
    <tbody>{''.join(row(x) for x in rows)}</tbody></table></div>
  <p class="lede" style="margin-top:14px">the simulator itself also had one error: in round 2 the interface description given to the buyer still said ‘the interface is all in Chinese’ (the real page was already in English / Russian, see screenshot), so part of their complaints about ‘can’t understand the interface’ and ‘the dashboard is a wall of text’ came from the simulator and were not counted in the blockers below; the simulator has now been aligned with the real pages.</p>
</div></section>

<section class="s"><div class="w">
  <div class="eb">new blockers in round 2 (N)</div>
  <h2>after the first batch was fixed,<em>that popped up again</em></h2>
  <p class="lede">the 123 blockers noted by buyers, after deduplication, are the 15 below. The code and unit checks for ‘fixed · pending retest’ have passed, but they only count once the model account is restored and the same batch of buyers runs again (round 3 had just started when it was stopped for insufficient balance).</p>
  {''.join(N)}
  <article class="f b"><div class="hd"><span class="id">B6</span><h3>the dashboard now shows ‘how many items still need your decision for the next step’</h3><span class="c odd">awkward</span><span class="c ok">Done</span></div>
    <dl class="bd"><dt>effect</dt><dd>Thailand speaker brief: below the progress bar it says which stage is next and which items still need his decision (tap to fill in directly), plus how many items are left to the factory and don’t need his attention.</dd></dl>
    <div class="shots">{AF('r2after-02-b047-nextup-375.jpg', 'Thailand speaker brief (English interface)')}{AF('r2after-03-b132-board-ru-375.jpg', 'Kazakh wholesaler (Russian interface)')}</div></article>
</div></section>
'''

lists = '''
<section class="s"><div class="w">
  <div class="eb">Three lists</div>
  <h2>For future upgrades: <em>Add, simplify, fill in</em> of</h2>
  <div class="lists">
    <div><h3>Features to add</h3><ul>
      <li><span class="c ok">Done</span><span>English and Russian interfaces; platform copy in the boss’s language</span></li>
      <li><span class="c ok">Done</span><span>Full readiness checklists and readiness criteria for hardware, tooled parts, furniture, crafts, and cosmetics</span></li>
      <li><span class="c ok">Done</span><span>Dashboard: ‘X items still need your decision’</span></li>
      <li><span class="c no">Not done</span><span>Translate factory messages into the buyer’s language on the negotiation page (N8)</span></li>
      <li><span class="c no">Not done</span><span>Local currency display: RMB with tax invoice, tenge, peso (N15)</span></li>
      <li><span class="c no">Not done</span><span>Transcribe voice materials (integrate on-device FunASR)</span></li>
      <li><span class="c no">Not done</span><span>Issue cards support selecting a specific date</span></li>
    </ul></div>
    <div><h3>processes to simplify</h3><ul>
      <li><span class="c ok">Done</span><span>Already asked questions won’t be asked again; disconnection is reported only once with automatic retry</span></li>
      <li><span class="c ok">Done</span><span>Rejected factories are collapsed</span></li>
      <li><span class="c wait">Pending retest</span><span>Typing a reply also counts as an answer (N4)</span></li>
      <li><span class="c wait">Pending retest</span><span>Check MOQ and main products before sending, reduce misaligned outreach (N6)</span></li>
      <li><span class="c wait">partial</span><span>Slim down the status summary on each wake-up to use fewer tokens and reduce wait time (N13)</span></li>
    </ul></div>
    <div><h3>Processes to add</h3><ul>
      <li><span class="c ok">Fixed</span><span>RFQs no longer incorrectly blocked (K1, N2)</span></li>
      <li><span class="c wait">Pending retest</span><span>Services go into escrow at a lump-sum total price (N1)</span></li>
      <li><span class="c wait">Pending retest</span><span>After all factories reject, show a relaxation options card (B5)</span></li>
      <li><span class="c wait">Pending retest</span><span>If the buyer changes their mind, the brief updates accordingly (N10)</span></li>
      <li><span class="c no">Not done</span><span>Deliverables visible before releasing payment (N9)</span></li>
      <li><span class="c no">Not done</span><span>Three buyer types not yet covered: proxy buyers, pre-sales, and buyers with their own agent</span></li>
    </ul></div>
  </div>
</div></section>
'''

mods = '''
<section class="s"><div class="w">
  <div class="eb">What changed</div>
  <h2>Change log</h2>
  <div class="tbl"><table>
    <thead><tr><th>File</th><th>What changed</th><th>Corresponding</th></tr></thead>
    <tbody>
      <tr><td><code>server/brains/buyer.js</code></td><td>Budget leak-prevention check rewritten twice (thousands separators, whole-word matching, only block amounts under 100 written as money); rules added for language, interface, materials, issue cards, buyer changing their mind, typed replies, post-rejection, misaligned human requests, and pre-send MOQ check; language control (fields with too much Chinese sent back for rewriting, last sentence auto-rewritten); deduplicate answered questions; read each material only once per round; rejection summary; errors changed to a single system message plus automatic retry</td><td class="n">K1 K4–K6 B2–B5 N2–N4 N6 N10–N12</td></tr>
      <tr><td><code>server/brains/party.js</code></td><td>Service quotes must include a lump-sum total price; errors no longer paste original text, auto-retry 3 times; include the factory’s temperament, weaknesses, and development capabilities</td><td class="n">N1 N5</td></tr>
      <tr><td><code>server/money.js</code></td><td>Services collected into escrow at a lump-sum total price; decision cards, order confirmation, payment release, cancellation, verification, and delivery confirmation cards written in the boss’s language</td><td class="n">N1 B7</td></tr>
      <tr><td><code>server/i18n.js</code>(new)</td><td>platform message to the boss: Chinese / English / Russia</td><td class="n">B7</td></tr>
      <tr><td><code>server/engine.js</code></td><td>wait while materials are being read; wait long enough before retrying and then queue; on restart, clear ‘thinking’ and re-request queued replies</td><td class="n">K4 K5 X1 N14</td></tr>
      <tr><td><code>server/templates.js</code> · <code>network.js</code></td><td>added 4 hardware items, 4 new templates, expanded apparel to shoes, socks and bags; ask a human to confirm fine categories; reply with only the first 8 suppliers in search results, shorten specs</td><td class="n">B1 N13</td></tr>
      <tr><td><code>server/llm.js</code></td><td>can switch to Ark; wait longer when rate-limited; Ark output limit and strict JSON</td><td class="n">N13</td></tr>
      <tr><td><code>server/materials.js</code> · <code>api.js</code> · <code>db.js</code> · <code>store.js</code></td><td>material summaries in the boss’s language; remember language, answered questions, disconnect count; upload files first in the UI language; test with account switching (only in AGENT_DEV=) on the test server for 1</td><td class="n">K3 K6 B2</td></tr>
      <tr><td><code>web/i18n.js</code>(new) · <code>app.js</code> · <code>app.css</code></td><td>English and Russian UIs; mobile chat bar width; language toggle; ‘how many steps left before next’; collapse rejected factories; services shown and compared by total price</td><td class="n">K2 K3 B6 N1 N7</td></tr>
      <tr><td><code>tools/unit.mjs</code>(new)</td><td>14 checks that don’t call the model</td><td class="n">K1 N2 N3 B2</td></tr>
      <tr><td><code>sim/</code></td><td>Merchant network transfer, simulated buyer (UI description aligned with the real page, with UI language), scoring, backend screenshots, live status while running (live.py)</td><td class="n">Test</td></tr>
    </tbody></table></div>
</div></section>

<section class="s"><div class="w">
  <div class="eb">How it was verified</div>
  <h2>Everything verifiable without calling the model was verified</h2>
  <div class="tbl"><table>
    <thead><tr><th>Verification</th><th>Result</th></tr></thead>
    <tbody>
      <tr><td>Unit checks <code>node tools/unit.mjs</code></td><td>14 / 14 passed: false positives (Montanov 68, 3000 pcs, iPhone 11, November) are not blocked, real leaks (68000, 68,000, 68k, 4.20, $11) are still blocked; duplicate questions recognized; language detection; Chinese names of non-Chinese owners rejected, English with Chinese factory names not rejected</td></tr>
      <tr><td>Existing smoke tests <code>node tools/smoke.mjs</code></td><td>13 / 13 passed (run after every change)</td></tr>
      <tr><td>Second round of live verification</td><td>Reply language 35 / 38; ‘PDF unreadable’ 0 times; questions already tapped were not asked again; the agent tells him to tap 📎; the round-one ‘000’ false block happened 0 times</td></tr>
      <tr><td>phone 375 wide</td><td>English and Russian UIs, ‘how many steps left on next’, rejected ones collapsed, screen by screen, no horizontal scrolling</td></tr>
      <tr><td>not verified</td><td>N1, N3, N4, N6, N10, N12 and B5: code and unit checks passed; once the model account is restored, rerun with the same batch of buyers</td></tr>
    </tbody></table></div>
</div></section>

<section class="s"><div class="w">
  <div class="eb">next step</div>
  <h2>after the account is restored,<em>round three runs only what needs verification</em></h2>
  <ol class="next">
    <li><span>Top up Alibaba Cloud Bailian or Volcano Ark. Round 2 usage as reference: 12 buyers, 25 minutes each, about 11.6M input + 260K output tokens (half of calls were retried due to rate limiting; normal usage would be much lower). Round 3 is recommended with 6 concurrent sessions.</span></li>
    <li><span>Round 3’s 11 buyers are already lined up: one each for escrow-only, freight forwarder, bring-your-own agent, proxy, and pre-sale, plus the 6 from round 2 that surfaced new blockers (Korea $11, Thailand Chinese name, jewelry all rejected, cosmetics mismatch, Dubai inspection lump-sum price, Kazakhstan typed answers). Once they run, score against the answer sheet.</span></li>
    <li><span>Do the four items marked ‘not done’: negotiation page translation (N8), reviewing deliverables before releasing payment (N9), local currency display (N15), and streamlining the current state (N13).</span></li>
    <li><span>Finish the answer sheets for the remaining 71 buyers (currently 129 / 200).</span></li>
  </ol>
</div></section>
</main>
<footer><div class="w">Data and programs:<code>equator-agent/sim/</code>(runs/r1 and runs/r2 are the full timelines for each buyer and the blockers they recorded; the original screenshots are not in the public repository) · Test server <code>equator-agent-sim</code>(4361) · The first version of the report is saved as index.v1.html</div></footer>
'''

hero = '''
<header class="hero"><div class="w">
  <div class="eb">Equator Agent · Features and UI/UX Check · 2026-12-01 · Version 2</div>
  <h1>Simulated buyers have run two rounds:<em>Where they got stuck, what was changed</em></h1>
  <p>200 simulated merchants are connected to the product network, with buyers played by AI: they come in with their own PDFs, photos, voice messages, and spreadsheets, speak in their own language, only look at what’s on screen, respond according to their own personality, and note where they get stuck. Round 1 had 9 buyers; after fixing the blockers from round 1, round 2 had 12 buyers (adding service-only and repeat-purchase factory-switch cases), each running for 25 minutes.</p>
  <div class="kpis">
    <div><span class="eb">Buyer</span><b>12</b><span>7 languages · 7 brief formats</span></div>
    <div><span class="eb">Pain point</span><b>33</b><span>18 in round 1 · 15 new in round 2</span></div>
    <div><span class="eb">Fixed</span><b>28</b><span>7 of these are pending retest once the model is restored · 5 not done</span></div>
    <div><span class="eb">Test</span><b>27 / 27</b><span>14 unit tests + 13 smoke test steps</span></div>
  </div>
  <div class="block"><b>Both model accounts ran out of credit again.</b>
    <p>After topping up Volcano Ark, round 2 ran (about 11.6M input tokens, with half of calls retried due to rate limiting at 12 concurrent sessions) and then ran out of credit again; round 3 (to verify round 2 fixes) stopped as soon as it started. Alibaba Cloud Bailian has been out of credit the whole time. So the issues found in round 2 have been fixed and unit checks have passed, but they can only be truly verified once the accounts are restored and another run is done; scoring against the answer sheet has not been run yet either.</p></div>
</div></header>
<main>'''

shutil.copy(os.path.join(HERE, 'index.html'), os.path.join(HERE, 'index.v1.html'))
css2 = css.replace('<title>Equator Agent Field Test Report</title>', '<title>Equator Agent Field Test Report</title>')
open(os.path.join(HERE, 'index.html'), 'w').write(css2 + hero + method + r2 + r1 + lists + mods)
print('ok', len(css2 + hero + method + r2 + r1 + lists + mods))
