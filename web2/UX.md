# Equator Agent · How to Keep Improving the Experience

2026-12-02 User: "Research the problems raised in all Equator sessions today, and check one by one whether they have been solved." "You need to actually run everything that is needed, one by one." "develop a strategy to find out what needs to be improved… make sure that it's self-evolving." "co-work with the other session… whenever one side finishes a job, align the information."

This document has two parts: Part One is the method, followed every round; Part Two is this round's results. The next round should continue after Part Two without deleting old content.

Since 2026-12-07 the product is English only. Dated entries below that mention Chinese or Russian screens describe the product as it was then.

---

## Part One · Method

### 1. Problems come from four places

| Signal | What it is | How to get it | Output |
|---|---|---|---|
| What he said | His own words in each session (complaints, corrections, requests) | `python3 -I web2/tools/said.py`: extract the words he typed himself in each session that day | Individual requests, added to the master table |
| What he did | Where he hesitated, clicked repeatedly, or searched back and forth while using 4350 | Friction sensing: `node friction/analyze.mjs --days 1` | Friction report, added to the master table |
| Real run | Create a complex request and click from homepage to order like a real user | `node web2/tools/drive.mjs` (keeps login state, can type, waits for the agent to finish, prints page state, takes screenshots, records timing) | Wait time at each step, what the page said, where the flow breaks |
| Page health check | Every page × desktop, iPad portrait and mobile, checking hard layout issues | `node web2/tools/lint.mjs` | Overflow, text overlap, any Chinese left on the page, orphan words, characters used as icons, class name collisions |

The first two tell us "what he is unhappy about"; the last two find issues before he says anything. All four are required; missing one causes gaps: this round, the footer broke the layout of the six-step factory-finding section. He did not mention it, friction sensing did not record it, and it was found only in screenshots from the real run.

### 2. How one round works

1. **Collect**: Run the four items above and record new problems in the master table in Part Two. One row per problem: original words or symptom, page, owner.
2. **Assign**: Project pages (chat, kanban, one path, matching, inquiry, Deal Room, decision, escrow) go to the "A2A Product" session; landing page, login/register, my projects, account, pricing, help, guides, terms, seller pages, top bar/footer, glossary go to the "WebGL" session. For items not owned by you, only send the list to the other side; do not touch their files.
3. **Fix**: First fix blockers that stop him from moving forward (click with no response, says there is a card but there is none, forced repetition); then fix visual discomfort (layout, icons, overly long copy).
4. **Verify**: `lint.mjs` fully green; review screenshots of changed pages at widths 375 / 433 / 1000 / 1440; `node tools/no-cjk.mjs` finds nothing; if a flow changed, use `drive.mjs` to actually run that segment.
5. **Record**: Update status in the master table and state clearly how it was verified. If not verified, write "not verified"; do not write "fixed".
6. **Align**: Send one message to the other session: what I changed, what I found on your side, what I need back from you. When the other side finishes, they reply too. The round is complete only after both sides have aligned.

### 3. How to measure good or bad

The seven rules for project pages are in `web2/FLOW.md` (every click responds; always know what it is waiting for him to do; one path is navigation; show the process; keep decisions he has made; put things above the fold; use plain, truthful language). Add five more rules site-wide:

- **Keep copy short**. Say the title in one line; descriptions in no more than two sentences; one sentence says one thing. Use words instead of sentences where possible (request form values are words, not sentences).
- **Use correct typography**. Use tabular figures for numbers; avoid orphan words in headings and do not break one word across two lines.
- **Use only one icon set**: line icons (`I` in `core.js`). Do not use characters as icons (▶ ✓ ✗ ×).
- **Class names must be at least 5 letters and include the prefix of their own section**. `.b` (button), `.dc`, `.dm`, `.ft` have each collided once: buyer bubbles became black pills, and the footer broke the six-step factory-finding section.
- **Real-run standard**: from one message to first response, there must be activity within ≤ 10 seconds; if it says "there is a card below", the page must actually have a card; drafts he has finalized must not be rejected by the system itself; the top of every screen must state what it is waiting for him to do now.
### 4. How to create complex requirements

At least three orders per round, and push them into different areas:

- **Multi-party hardware**: complete device + certification + packaging + freight, with a budget (check whether the budget leaks), and change the quantity midway (check whether the inquiry and contract change accordingly).
- **Only an idea**: one image + one vague sentence, running on mobile (check how it asks questions and how non-standard requirements become a standard order).
- **Overseas buyer + service + stablecoin**: place the order from abroad, include factory audit and freight forwarder, and require payment in USDT (check how settlement is communicated).

Take every order all the way to “deal confirmed” or until it gets stuck. The step where it gets stuck is the most valuable finding.

---

## Part 2 · The 2026-12-02 round

Cost: the three orders used about 4.96 million tokens in total (S1: 1.32 million, stopped because neither factory could take it; S2: 3.14 million, reached dual signing; S3: 490,000, stopped at the requirements form), all recorded under three anonymous accounts on 4350.

### A. Where every item he mentioned today stands now

Source: words he typed himself in four conversations (`tools/said.py`), plus the 10 items in the first blocker-sensing report. Four statuses: **Resolved** (verified on the page this round) · **Partial** · **Not resolved** · **Not verified** (changed or reportedly changed, but this round did not reach that step). In “Owner”, W = WebGL conversation (me), A = A2A product conversation.

**What he said in the WebGL conversation**

| # | What he said | Status | How verified / what is still missing | Owner |
|---|---|---|---|---|
| 1 | Wants a magical entry point and top-tier visuals | Resolved | His exact words on 12-02: “The WebGL interface is perfect” | W |
| 2 | Understanding is too shallow: software is written by AI, physical products are made by Equator; all ceilings are gone; non-standard becomes standard | Resolved | Landing page; this round rearranged it around the five things he defined | W |
| 3 | Find more complex products, AI hardware, things available in Huaqiangbei | Resolved | Twenty-eight items | W |
| 4 | Create supplier guidelines | Resolved | Pop-up + full `/guide` page, 37 categories | W |
| 5 | “It runs too slowly; I need to see what the AI is doing, like Claude” | Partial | Live run: within 4 seconds after clicking start, the conversation shows “Your agent is working · filling the requirements form · naming the product”, one line per step. But one round takes 45–75 seconds, and it takes three or four answer rounds to find factories (B-7) | A |
| 6 | “Blind decomposition; one factory would have made the whole thing long ago” | Resolved | Landing page organized by “who you sign with”; live run: plush pendant decomposed into 1 procurement item | W + A |
| 7 | More popular products, narrative only | Resolved | No brand names or logos | W |
| 8 | “This must be expressed: real and clear requirements” | Resolved | Six-word requirement cards; this round added five-slot input guidance | W |
| 9 | “None of these things are clickable” (one path) | Resolved | Live run clicked through every slot | A |
| 10 | “Nothing happens after clicking find factory” | Resolved | Live run: within 2.5 seconds after clicking “Send inquiry”, it shows “Sent to three suppliers” and jumps to the inquiry section | A |
| 11 | “There is no rough screening before entering the deal room; the full process must be shown” | Resolved | Matching section: reviewed 46 suppliers in the network · 3 matched · why recommended · itemized reasons for each | A |
| 12 | Complete the whole site, from login/registration to usage | Resolved | Pages are complete; registration → logout → wrong password → login ran end to end on the test server (4371), but no registration was done in the real database on 4350 | W + A |
| 13 | Five things on the landing page, input guidance, layout/icons/copy, live runs, strategy | Done this round | See C | W |

**What he said in the A2A conversation (project page)**

| # | What he said | Status | How verified / what is still missing | Owner |
|---|---|---|---|---|
| 14 | Generated drafts should first be laid out in the conversation, and only enter materials after confirmation (“the sandworm generated a bee”) | Resolved | Live run: renderings, packaging images, and spec sheets all show “For your review · use this / revise / discard” | A |
| 15 | STL and OBJ are hard to understand; explanations are needed | Not verified | The glossary includes STL; no 3D output appeared this round, so it was not clicked | A |
| 16 | Need a scoring mechanism: how much information must be collected before an inquiry can be sent | Resolved | Inquiry readiness score + four gates | A |
| 17 | Let the user make the call when starting sourcing | Resolved | He must click “Send inquiry” | A |
| 18 | Too AI-like; need clear categories, formatting, editability, and reasoning for AI content | Resolved | Grouped requirements form, source labels, view reasoning | A |
| 19 | “This kind of thing also all needs human confirmation” | Partial | Per-item checkboxes and finalization are available; but “Confirm this whole group” can finish 45 items in 16 seconds (B-6) | A |
| 20 | “It’s usually one term, not a whole sentence” | Partial | Requirements form uses words; terms in the inquiry room are full sentences, and price is written as “USD18/unit×1000” (B-9) | A |
| 21 | Cannot see anything after uploading PSD | Not verified | File cards and previews were built; no PSD was uploaded this round | A |
| 22 | Create a bunch of fake factories so I can match | Resolved | 46 suppliers in the network | A |
| 23 | “The entire UX/UI flow... lacks core respect for the user” | Partial | Seven rules in FLOW.md; this round ran the product against those seven rules and found the issues in B | A |
| 24 | The deal room flow should match the earliest video | Partial | `server/deal.js` was moved over according to that main flow; where the live run reached is shown in B-12 | A |
| 25 | “The entry flow after the requirements form is organized and sent out is ridiculous” | Not resolved | This round found that finalized forms were repeatedly rejected by the system itself (B-1) | A |
| 26 | Watch how I use it, analyze and fix it yourself | Running | Blocker-sensing conversation; first report is out | Blocker |
| 27 | “The prices do not match; find the root cause” | Not verified | Records could not reconstruct which two places were involved; this round showed “1 supplier quoted” was actually a pilot-run service fee (B-8) | A |
| 28 | “This should have come from the conversation; why did it pop up from here?” | Not verified | Could not reconstruct which place it referred to; this round showed the same decision produced two cards (B-3) | A |
| 29 | Generate a dynamic contract from the chat; the deal room is the core; human in the loop | Partial | The product has term versions, mutual approval, PO / PI; the landing page added sections 04 and 05 this round. How far the live product run reached is shown in B-12 | A + W |
| 30 | “Finish what is unfinished; is it done?” | Not verified | Waiting for the A2A conversation to reply | A |
**What he said in the account conversation**

| # | What he said | Status | How verified / what's missing | Owner |
|---|---|---|---|---|
| 31 | Subscribe or bring your own model; keep login methods and subscription separate; enterprises need both on-prem and online versions | Resolved | Account "three things"; this round changed to a full-page `/account` | W |
| 32 | Clearly explain which users get which combination; set prices | Resolved | Five scenarios + `/pricing` | W |
| 33 | What about sellers? | Resolved | `/seller` onboarding and workbench | W |
| 34 | Complete buyer and seller registration and purchase flow | Partial | Buyer registration works this round; plan activation is a demo and does not charge; real payment is not integrated | W + A |

**10 items from the blocker perception report**

| # | Symptom | Status | How verified / what's missing | Owner |
|---|---|---|---|---|
| 35 | Report 1: says "cards below" but there are no cards, stalled for 7 hours | Partial | Added "check whether there are active cards before saying so" in `brains/buyer.js`; in the real run this round, it still said "three cards below" while the page had only two questions (B-4) | A |
| 36 | Report 2: cells in the comparison table cannot be opened; "¥0" and "—" are confusing | Not verified | Did not reach the comparison table this round | A |
| 37 | Report 3: "Waiting for you" is outdated | Not resolved | This round: when the finalize button is disabled, the to-do still says "All checked, finalize it" (B-5) | A |
| 38 | Report 4: answered cards appear again | Not resolved | This round: the same decision produced two decision cards (B-3); spec draft 1 was produced three times (B-10) | A |
| 39 | Report 5: options force a binary choice | Partial | Every question has "You decide for me"; there is no "want both / do them separately" | A |
| 40 | Report 6: error only says "fetch failed" | Not verified | `engine.js` was changed to plain language plus automatic retry; seen in code, not triggered this round | A |
| 41 | Report 7: 3D appears before input is ready | Not verified | No 3D appeared this round | A |
| 42 | Report 8: when a new factory joins the network, he still has to ask | Not verified | No new factory joined the network this round | A |
| 43 | Report 9: a project from another account popped up three times in a row | Not verified | `work.js` was changed to a one-page explanation; seen in code, not triggered this round | A |
| 44 | Report 10: the opening-page demo got stuck with no next step | Resolved | Clicking now produces an immediate result, marks it "Demo", and moves focus to the input box | W |

Total 44 items: 21 resolved (including the 13th item done this round), 9 partial, 3 unresolved, 10 not verified, 1 in progress.

### B. Found in two real test orders

On 4350, used headless Chrome with two anonymous accounts, clicked through from the homepage without touching his projects.

- **S1 Multi-party hardware** (desktop 1440): "AI recording pendant with a small screen, white-label, connected to my own App, 1000 units, sold in the US and EU, FCC / CE, custom gift box, delivered to Los Angeles warehouse by end of March DDP, budget landed unit price under US$25". Project `pj_j0mtt3ea`.
- **S2 Just an idea** (mobile 375): one character image + "want to make blind-box plush keychains with soft rubber faces, 6 styles, don't know the cost or timeline". Project `pj_2wca2cb`.

Progress reached: both orders went through idea → requirements sheet (answer questions, check boxes, finalize) → matching → send RFQ → factory quotes. For S1, both suppliers could not take the order, stopping at the "relax conditions" decision card; for S2, all three suppliers quoted, and the Deal Room result is in B-12.

| # | Finding | Where seen | Owner |
|---|---|---|---|
| B-1 | **Finalization is rejected by the system itself and is the biggest blocker.** After he finalizes, the agent itself adds more items (procurement items, defect terms, sample timeline, trade terms), changing the finalized version to "modified", requiring him to re-check and click finalize again. This happened twice in a row for S1 and three times for S2. The agent itself said in the conversation, "The platform blocked it; you need to click finalize again" | Both orders | A |
| B-2 | When the hardware order was finalized, it showed "45 items, 0 procurement items"; procurement items were created only after finalization | S1 | A |
| B-3 | The same decision produced two decision cards, and the agent sent three consecutive messages saying the same thing | S1 | A |
| B-4 | It said, "There are three cards below for you to click", but the page had only two questions | S1 | A |
| B-5 | The finalize button was greyed out (because 1 procurement item was still unconfirmed), but "Waiting for you" said, "All checked; finalize to send the RFQ", without listing the actual blocking item | S2 | A |
| B-6 | "Confirm all in this group" confirmed 45 items with 10 clicks in 16 seconds; "human confirmation for each item" became a formality | Both orders | A (needs his decision) |
| B-7 | To reach RFQ sending: S1 answered 10 questions in 4 rounds, S2 answered 11 questions in 5 rounds; each round took the agent 45–75 seconds; after sending, S1 waited 236 seconds for quotes | Both orders | A |
| B-8 | The progress bar said "1 supplier quoted", but that quote was a US$18/unit development and pilot-production fee, excluding the finished product | S1 | A |
| B-9 | Money formatting in the Room is inconsistent ("USD18/unit×1000, total USD18,000"); terms are full sentences instead of keywords; the internal term "boss" leaked to the UI in three places | Both orders | A |
| B-10 | Three copies of "Spec · v1" appeared at the same time, all waiting for his review | S2 | A |
| B-11 | English key names leaked into in-progress steps: "Complete requirements sheet · Item 8: pose" and "Item 9: details" | S2 | A |
| B-12 | **One order was not finished before the free quota ran out.** S2 entered the Deal Room (Dongguan Rongqu; the other two were retained; the Room had "Chat" and "Contract 5/14" tabs), and the agent stopped immediately after entering: the free plan includes 2 million tokens per month, and this order used 2.02 million; S1 used 1.32 million before reaching the Deal Room. The pricing page originally said "about 3 projects per month", based on 700,000 tokens per order, which does not match complex orders. Therefore, terms version → mutual approval → PO / PI → escrow was not reached this round | Both orders | A (quota and estimate) + W (pricing page updated to state facts) |
| B-22 | The system explanation in the Deal Room ("The buyer chooses to enter the Deal Room...") is drawn as a large ellipse, with multiple lines squeezed into a pill shape and hard to read | S2 | A |
| B-23 | Spec PDF preview images return 404 (all three `/api/view/<id>/0`) | S2 | A |
| B-13 | The first mobile screen does not fit the real work: "That thing" + "Waiting for you" + "One path" take up the first 520 pixels; the selected section content requires scrolling to see; the "Sampling" and "Order" labels on the readiness bar overlap | S2 | A |
| B-14 | The supplier that rejected the order still has an "Enter Deal Room" checkbox, and its status says "RFQ" instead of "Not taking it" | S1 | A |
| B-15 | After the packaging image is set, the image at the top of the project changes to the packaging box, not the product | S2 | A |
| B-16 | The procurement item "finished-product white-label production" is tagged "Find: PCBA factory"; it should be solution provider / finished-product ODM | S1 | A |
| B-17 | The matching section has two entry points: the top has checkboxes + "Send RFQ to checked suppliers", while the bottom still keeps the old six-step "Have it prepare" | S2 | A |
| B-18 | The update prompt overlays the top bar, taking three lines on mobile and blocking buttons | Both orders | A |
| B-19 | "Packaging rendering draft 1 is ready (based on the image you provided)", but he never provided an image; "rough estimate sampling heavier" is a typo | Both orders | A |
| B-20 | On mobile, the opening-page input box is pushed below the first screen by a large image | S2 | W, fixed |
| B-21 | The footer class I named `.ft` broke the title row of every step in the matching section (about 40 minutes) | S1 screenshot | W, fixed |
Also note what was done right, so the next round doesn't break it: within 4 seconds of clicking Start, you can see what it's doing; the budget "USD 25" does not appear in messages sent to factories; plush keychains are split to one factory per industry practice; drafts are shown to him before materials are created; clicking "Send Inquiry" responds immediately and jumps to the inquiry section; matching clearly states how many factories were reviewed in the network and why these are recommended.

### B2. After the A2A session reply (launched at 10:12): what it said changed, and what I verified

The A2A session said 16 of 19 items were changed, and all five test suites passed. Below, "verified" = I personally saw it on the pages of these two orders; "not verified" = it says it was changed, but it only shows in a newly run order, which was not rerun this round.

| # | It said | My verification result |
|---|---|---|
| B-1 Finalized version rejected | Changed: after he finalizes and has not spoken this round, agent-added new items and edits/deletions to procurement items will be rejected; he must be told first | Not verified (requires a newly run order) |
| B-2 Can finalize with 0 procurement items | Changed: cannot finalize without procurement items | Not verified |
| B-3 Two cards for the same decision | Changed: a new one is issued, and the old one is marked as replaced | **Verified** (after old data was cleared): S1 has only 1 open card left. Whether the new card repeats again requires a newly run order |
| B-4 Card count mismatch | Changed: the "N cards" in the reply is rewritten based on actual count | Not verified |
| B-5 To-do points to the wrong item | Changed: each of the four cases is clearly described | Not verified |
| B-6 One-click confirm all | Not changed; it will be decided with the user | — |
| B-7 How long until inquiry is sent | Recorded, not changed | — |
| B-8 Trial production fee counted as quoted | Changed | **Verified** (after two frontend places were also changed): S1 progress bar no longer says "1 factory quoted" |
| B-9 Money wording, "boss" | Changed: newly written text uses "you"; amounts are written as short phrases; old text in the database is not retroactively changed | **Partially verified**: S2 summary already says "your original fox character"; old wording in chat history is intentionally not changed; amount wording needs a newly run order to check |
| B-10 Three spec sheets | Changed | **Verified**: two in S2 are marked as replaced, and only one to-do remains |
| B-11 English key names | Changed | Not verified |
| B-13 Mobile first screen | Not changed; waiting to rearrange together with the payment and documents section | — |
| B-13 Overlapping gate labels | Changed | **Verified**: at 375px width, four labels do not overlap |
| B-14 Rejected factories still selectable | Changed | **Verified**: only 1 factory in S1 can be selected |
| B-15 Hero image becomes packaging box | Changed: prioritize the draft of the item itself | **Verified** (after the second fix): the top of S2 shows the character image he uploaded |
| B-16 Marked as PCBA factory | Changed | Not verified |
| B-17 Two sets of entry points | Changed | **Verified**: the old six steps are collapsed into "Original factory-finding steps (old)" |
| B-18 Update notice | Changed: one line, moved to the bottom | Not verified |
| B-19 "According to the image you provided" | Changed | Not verified |
| B-12 Quota | Two test accounts changed to unlimited; how much the free tier gets and how much one order counts as is left for the user to decide | Can continue running |
| B-22 Platform note drawn as an ellipse | Changed: 10px border radius, left-aligned | **Verified** |
| B-23 Spec sheet preview 404 | Changed | **Verified**: API returns 200 |

Blocker reports 1–9, its reply: 1 fixed; 2 partial (old comparison table collapsed, "¥0" not checked); 3 partial (sorting by closest to money not done); 4 partial (invalidating outdated cards in place not done); 5 not specifically fixed; 6 fixed; 7 rules fixed; 8 not fixed; 9 fixed. None have been verified on the page yet.

Two other things it reminded me of are both mine to handle:

- **Chinese sellers only accept RMB** (a red line in his own document). My original demo incorrectly wrote that Shenzhen factories directly accept USDT. It has been changed to "You pay USDT; the seller receives RMB per the contract, through a licensed Chinese institution."
- **"No stablecoin, OTC, or Wallet in Chinese materials"** (a red line in the same document) conflicts with his 12-02 instruction "users can pay stablecoins." The Chinese version currently says USDT / USDC per his 12-02 instruction, **waiting for his decision**.
- The fine print under section 04 is changed to state truthfully: this version achieves terms published version → mutual approval → PO / PI dual signature → staged records in the account → funds released only after he clicks; actual payment collection/disbursement and stablecoin settlement are not yet integrated.

Payments and documents (escrow, delivery, signing area in Deal Room) need the entire section redone in the A2A session; the research report is the cross-border payment flow report in `reports/`, waiting for him to decide the approach. Issues found in this section are only recorded, not fixed one by one.
### B3. Continue after quota is enabled (starting 10:23)

After the A2A session changed both test accounts to unlimited quota, the second order continued from the Deal Room; a third order was also opened: order placed in English, 500 units of 1000 Wh energy storage power stations sold to Kazakhstan, EAC certification, DAP Almaty, payment required in USDT, factory inspection before payment (1000×570 window, project `pj_mzuabx5t`).

**What worked in the Deal Room** (second order, Dongguan Rongqu):

- The “Contract” page shows where this order stands in negotiation: how many items are matched / pending both principals / mismatched / pending reply; under each item are the statements from both sides, numbered and clickable back to the original words; you can “Agree with the other party” or “Change to…”; each item’s revision history can be expanded.
- Say one sentence as the principal, and the other party replies in 28 seconds; the three items stated by the other principal are listed separately for my confirmation, and after one-click confirmation, 10 of 14 items are matched.
- Click “Update progress”, and within 3 seconds “Version 1 terms · pending approval by both principals” appears; I click “I approve this version”, and within 3 seconds it changes to “Both principals have approved, effective”, with the text below: “Terms are effective: your agent is issuing the PO”.

This is the dynamic contract he mentioned, and this part works in the product. The PO / PI dual-signature result is shown at the end of this section.

| # | Finding | Where | Owner |
|---|---|---|---|
| B-24 | The platform explanation in the Room is a long block of “A → B; C → D” change records, squeezed together and hard to read; each item should be on its own line | S2 | A |
| B-25 | After speaking in the Room, neither my own message nor the other party’s reply scrolled into view: screenshots after 3 seconds and 28 seconds still showed old messages; only after reopening the Room did they appear at the bottom | S2 | A |
| B-26 | The “Version 1 terms” card does not state which items this version includes or which are still under negotiation; this was only shown in a toast that disappeared in two seconds | S2 | A |
| B-27 | The value for the “Unit price” item is “Bulk US$5,900; all-inclusive total US$9,050–9,950”, which is a total price and range, not a unit price | S2 | A |
| B-28 | First round of the English order: the agent says “three questions need to be decided”, but there are no question cards on the page, the top says “Nothing needs you”, and readiness is 26. The user does not know the next step. It only continued asking after I replied in text | S3 | A |
| B-29 | The onboarding page input guidance cannot recognize the quantity in “500 portable power stations” | S3 | W, fixed |
| B-31 | **The wording on the onboarding page does not match the product.** The onboarding page says buyers can pay in USDT; in the third order, when I asked “How does escrow work if paying with USDT?”, the agent replied “Cryptocurrency top-up is not the standard escrow route; platform customer service must confirm whether USDT can be used, otherwise use USD wire transfer” | S3 | **User decided (10:5x): write “enabled by market”.** W: onboarding page already changed (USDT marked “enabled by market”; markets without it use USD wire transfer; Chinese sellers receive RMB). A: update the agent’s wording to match this sentence, waiting for its reply |
| B-30 | In Russian and English, the labels on the onboarding page contract card and on the left of the standard order are wider than the cells and overlap the values (“Quantity” in Russian, “Certification”). The health check did not catch this before; a “text wider than cell” item was added | Health check | W, fixed |

**PO / PI dual-signature flow worked** (second order, 10:27–10:32):

| Time | What I did | What happened on the page |
|---|---|---|
| 10:27 | Click “I approve this version” | Within 3 seconds: “Both principals have approved, effective”; “Terms are effective: your agent is issuing the PO” |
| 10:31 | (Waited about 4 minutes) | PO `EQ-PO-261202-0002` v1 · $9,050 appears, draft, with PDF |
| 10:31 | Click “Send and sign”, fill in name on the spot | 6 seconds later: PO is signed by both parties; the other party sends PI, waiting for my signature |
| 10:31 | Click “Sign” | 40 seconds later: PI is signed by both parties; the conversation says “Agreed: $9,050 goes into escrow, released by milestones: 30% deposit, 70% balance”; progress bar moves to “Arrival” |

From one sentence to dual signatures, this order used 3.14 million tokens in total (free tier is 2 million per month).

| # | Finding | Where | Owner |
|---|---|---|---|
| B-32 | **The signed amount is an estimated price.** The unit-price term says “the all-inclusive total remains estimated at USD9050–9950, locked within 2 days after drawings are complete”; the PO was issued at the lower end of the range, $9,050, signed by both parties, and the money “went into escrow”. A PO can be signed before the price is locked | S2 | A (grouped under the larger payment and documents item) |
| B-33 | After dual signatures, the checklist went backwards: before signing it showed “10 matched”, after signing it became “3 matched · 7 pending both principals · 4 mismatched”; the unit price is marked both “written into terms” and “waiting for your reply”. An already agreed order looks as if negotiation is unfinished | S2 | A |
| B-34 | When issuing the PO, the agent itself says “delivery time, delivery place, and certification still require your confirmation”; these three items were not settled, yet the PO was issued and signed | S2 | A |
| B-35 | It took about 4 minutes from terms taking effect to the PO draft appearing; during this time the page only showed “Your agent is issuing the PO” | S2 | A |
| B-36 | On mobile, the signature area “✓ You · ✓ Dongguan Rongqu” wraps into three or four lines; “Contract 10/14” becomes “3/14” after signing, and it is unclear what this number is counting | S2 | A |
| B-37 | The buyer did nothing for the money “entering escrow”: no payment page, no payment method. Known in the A2A session; payment and documents are being reworked | S2 | A (known) |
The third order is stuck at requirement readiness 62: answered 3 rounds, 6 questions. Packaging renderings are being produced; it did not continue.

Verified fixed in the A2A conversation: update notice moved to the bottom, one line (B-18); English order progress bar and stage names are in English, and the agent replies in English (language follows).

### B4. A2A conversation replies to B-24 through B-37 (went live 10:42) and what I verified

| # | It said | My verification result |
|---|---|---|
| B-24 Long platform explanation | Changed: split by ";" into one item per line | Not verified (no new change record this round) |
| B-25 After speaking, view did not scroll to latest message | Changed: redraws even when input box has focus; new messages scroll to bottom within one minute | Not verified: S2 says after agreement there is no input box in Room anymore (see B-38) |
| B-26 Terms card did not show which items it includes | Changed: added expandable "This version includes N items, still negotiating: …" | **Verified**: "This version includes 10 items, still negotiating: quantity, delivery date, port / place of delivery, certification" |
| B-27 Unit price written as total price | Changed extraction rules; old values not backfilled | Not verified (S2 old value still says "bulk US$5,900; all-in…") |
| B-28 Says there is a problem but no card | Changed: checks Chinese, English, and Russian | Not verified |
| B-32 PO issued before price locked | Changed: blocks if unit price or quantity is a range or marked estimated | Not verified (it was verified on a stored copy) |
| B-33 Checklist moved backward after dual signing | Changed: after agreement, contract no longer modified from chat; S2 restored | **Verified**: S2 now shows "Matched 11 · Pending both parties 0 · Mismatched 3" |
| B-34 PO issued before key items finalized | Changed: requires unit price, quantity, delivery date, payment, trade term or place of delivery. Certification not counted as required | Not verified |
| B-35 Waited 4 minutes for PO | Changed: when unit price and quantity are each one number, platform generates PO draft immediately | Not verified |
| B-36 Signature area wrapped, "10/14" unclear | Changed | **Verified** (after second fix): tab says "Matched 11/14"; signature area line is 19 pixels high at 375 width and no longer wraps |
| B-37 Entered escrow, buyer did nothing | Known issue, the whole payment workstream | — |
| B-31 USDT wording | User decided "enable by market". Opening page updated; on the evening of 12-02, A2A conversation wrote three sentences into `server/brains/buyer.js` [How to pay]. I read the code; it matches the opening page word for word; 4350 restarted | Code matches; reply not verified (next round S3) |

Newly found item:

| # | Found | Where | Owner |
|---|---|---|---|
| B-38 | **After agreement, the contract stops changing.** After S2 dual signing, there is no input box in Room, and the A2A conversation also confirms "after agreement, contract is no longer modified from chat." What he said was "at payout time it can also keep following the dynamic contract": inspection failure, quantity change, extension should all produce a new version, and payout changes accordingly. Opening page section 04 demonstrates exactly this, but there is currently no entry point in the product. Also, two minutes after signing, the mock seller said "6 pre-production samples shipped via SF Express" and provided a tracking number | S2 | A (agrees, and merge into payment and documents plan: change order, new version, payout milestone recalculation, keep a "propose change" entry after agreement), needs user decision |

### C. What changed this round (WebGL conversation)

- **Opening page rearranged around five things**: idea → product · non-standard → standard · ask together, negotiate item by item · Dynamic contract · Human in the loop. Added 03 inquiry Room (item-by-item alignment), entire 04 section (contract, payout, Equator Pay and Georgia license, for buyer / for seller), entire 05 section (loop, constantly changing requirement order, online / local).
- **Input box five-slot guidance**: what to make · how many · where sold · when needed · image or file; examples now fill into the input box. On mobile, input box moved above the image.
- **Copy**: explanations in all five sections compressed to two or three sentences; top bar reduced from eight buttons to navigation + login / register + avatar menu; workspace keeps only four items.
- **Typography**: no orphan characters or broken words in site-wide headings; automatic spacing between Chinese and English; Chinese small labels no longer stretched with monospace; table numbers use tabular figures. Voice bar play button no longer uses the "▶" character.
- **Name collisions**: fixed five collisions at `.b`, `.dc`, `.dm`, `.ft`, `.src`; added collision check to `lint.mjs`.
- **Login / registration**: after API connected, full flow works; server errors displayed in the interface language.
- **Three tools + this file**: `drive.mjs`, `lint.mjs`, `said.py`, `UX.md`.
- **Evening · brand changed to "your agent"** (user: "too weak", "payment and delivery clearing is only one of the functions……what is Equator actually? The agent"): first screen fixed as "Your agent," + second half cycles through six things; small text "Equator · your agent in the physical world"; five-step bar under image lights up with the scene; five section headings changed to one conclusion each; 04 added a "Money follows the contract" block (payment company, license, currencies, Chinese sellers receive RMB).
- **Section jumps land on heading**: 02 product strip smooth-scrolls horizontally on its own, which could stop the whole page’s smooth scroll halfway (measured 300–1200 pixels short). Now when jumping, the product strip stays still first, then rechecks after scrolling; all three sizes land 24 pixels below the top bar.
- **Russian top bar overflowed 52 pixels at 1000 width**: below 1180, top bar keeps only avatar; plan wording moved into menu. Five-step bar small text wraps when narrow, no longer clipped to "6 lines · tick". Russian subtitle changed to "Software: the AI writes it one phrase at a time.".
- **Opening page three languages × four sizes, /pricing /help /seller /login three languages × three sizes all pass lint.**
- **Payment rules aligned** (A2A conversation completed payment flow on evening of 12-02): opening page 03 / 04 / 05 previously said "deposit enters escrow, each step pays only after you approve", opposite to the new rules. Changed to 30 / 70: deposit paid after dual signing, paid to factory the day it arrives; balance enters escrow after goods pass inspection; released after inspection report + bill of lading verification and no stop request within 5 working days; "inspection failed" demo changed so balance is not paid first, and the clock starts only after re-inspection. Help page, terms, seller page use the same wording. Each seller order gets "change receiving account" (A2A conversation actually clicked on 4369: this order’s pay.auto became false, payee.change entered pending; two missing spaces in English popup added). A2A also changed: /todo title assembled according to page language, /docs filter is 36 pixels high on mobile.
- **Top bar "Pending my action" + badge, menu "Documents Center"**.
- **Seller workspace · changes and remedies** (A2A conversation completed handling failed re-inspection and post-signing order changes on evening of 12-02; seller side assigned to me): order rows marked "waiting for your reply", show money returned to buyer, extra "propose change"; below the table is a "Changes and remedies" block, waiting-for-reply items sorted first, "approve and execute" requires two clicks, "reject" requires a reason; remedy wording written from seller’s perspective (server sentence was buyer-facing "refunded to you"); change-order sentence switched to English / Russian via vocabulary. Test method: scratchpad’s sellerfix.mjs starts a temporary service on 4373, creates three orders (two buyer change orders, one failed re-inspection with 10% discount), seller account approves / rejects / self-proposes, checked in three languages. Found one server calculation error (next item).
- **Second post-signing change order total calculated incorrectly** (owned by A2A): after quantity had already changed to 12,000 and taken effect, proposing unit price 7.75 made server write "Total $91,200 → $77,500"; should be $93,000—it still used the original PO’s 10,000. A2A fixed it that day (pay.js currentQP) and added items / total_from / total_to / qty / unit_price / lines to seller orders; I changed to assemble the sentence from these fields myself (unit price written as $7.60), popup says "Now 12,000 × $7.60", POs with multiple lines cannot change quantity or unit price. Reran seller-fixture: $91,200 → $93,000, correct.
- **Section 01 (exploded view) redone** (user on evening of 12-02: "flashing around……shouldn’t it be one-to-one?", screenshot had pool robot text paired with another object’s image):
  - Cause: when switching object, text changed immediately while images queued one by one (rapid clicks caused mismatch, more obvious with slow online image loading); dot kept flashing; auto-switched object every 11 seconds.
  - Now: after image loads, image, text, and dot switch together; rapid clicks only recognize the last one; no more auto rotation; dot does not flash. Dots on image show numbers; on the right, each company’s "it manages" parts show the same number; hovering either side highlights the other and shows the name on the image.
  - All 28 exploded views checked one by one for dot positions (scratchpad’s pinsheet.mjs generates verification images); moved 19 dots that landed in holes or offset to the side.
  - Tests: clicking four objects rapidly keeps only the last one, hovering part highlights dot, clicking dot selects part, one piece of fabric managed by two companies; three languages, 1440 / 820 / 375; lint passes; live.
- **Homepage upgrade completed and live** (user said "start doing"; plan `HOME-PLAN.md`): factory homepage `/factory`, first-screen switcher and three steps, "ready foundation" screen, fair comparison table, six homepage questions, watches added to product list (29th item, three images ¥0.49). Three languages × four widths pass lint (lint added `--hide`, removes A2A’s test notice overlay before checking).
  - lint’s "button covered" check caught one issue not mine: on first mobile open, A2A’s newly added "for testing colleagues" notice overlay (`#fbk-ann`) covered the input box and "Start". Told A2A.
  - My own mistake: new class names `.tb`, `.tx` collided with top bar button / chat bubble (`.tb span` would be hidden on mobile), changed to `.tpl-b`, `.tpl-m`.
- **Renamed Equator Port**; I mistakenly turned "generate a logo" into a new symbol (P-shaped), user scolded "Equator logo is fixed", reverted: Equator original symbol untouched, only text logo made (port-lockup.svg, A2A conversation assembled using original wordmark glyphs). Lesson recorded in memory feedback-equator-logo-fixed.
- **761–900 width homepage "Start" not clickable** (user’s friend could not open a single project online, forwarded by A2A conversation, fixed and live 17:32): when I added a two-column layout to the first screen I did not wrap it in a media query, overriding the single-column layout below 900; input box squeezed to 200 wide and "Start" pressed under the 3D canvas. Below 900 changed to single column; also fixed extra 26–33 pixels in footer at 761–794 width. Sampled 20 widths, actually opened projects at 3 widths.
  - **lint added "button covered" check**: for every clickable item on the first screen, elementFromPoint at its center; if it does not hit itself, report; default sizes added 820×1180 (iPad portrait). Injected the broken layout back into the page, lint reported "Start←canvas.glc", so it catches it; site-wide 10 pages, three languages, three sizes, no false positives.
- **Error "#stage is null" after leaving homepage** (user hit on 4350 at 12-02 16:23, forwarded by A2A conversation): homepage image was waiting for animation; after leaving, image was destroyed, the waiting animation ended directly, and later code tried to get the already gone #stage. First screen and exploded diagram now check whether image still exists after every wait; leave / return / leave again tested at 250, 1100, 1900, 2600 milliseconds, no errors.
- **Site-wide English / Russian translations broke, fixed**: when A2A conversation added routing to `main.js`, a comment was written on the same line before `watch();`, so vocabulary translation never started (top bar, menu, seller page, help page vocabulary text all in Chinese). `watch();` is now on its own line, with a note not to do that again.
### D. Next round

0. ~~First finish the segment that wasn't run~~: Already completed in B3 (terms version → mutual approval → PO / PI dual signature). Disbursement and delivery after escrow have not been run yet; wait for the A2A session to redo payment and documents.
1. After the A2A session finishes revising B-1 to B-5, rerun S1 and S2 from the start to see whether the finalized version is still rejected and whether the stuck counts are correct.
2. Continue with the third order (account u_qymiwiqp): place the order in English + factory audit and freight forwarder + ask "Can I pay with USDT?" to see whether the agent answers according to the three sentences in [How to pay] and whether it follows English. Note: Tongyi Qianwen on 4350 is in arrears, and it was automatically switched to Doubao (doubao-seed-2-1-pro) on the evening of 12-02; this round's results are from Doubao.
3. Fourth order: change the quantity midway (1,000 → 3,000) to see whether the inquiry and terms version change accordingly. This is the dynamic he mentioned.
4. He hasn't seen the new opening page in his own browser yet; stuck-point perception is already being recorded. When the next report comes out, cross-check whether anyone clicked `#gs` (five-slot guidance).
5. The 10 untested items (marked "not tested" in the master table): 3D, PSD, price comparison table, new factory onboarding, error messages, and cross-account projects—create a scenario for each and test them.
