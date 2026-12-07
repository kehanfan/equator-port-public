# Full Equator Port checklist (2026-12-04)

All issues from the two rounds of testing, the current status of each, what was changed today, what is still pending, and the plan going forward.

- **Round 1**: internal beta with 15 colleagues, 12-02 to 12-04. See original quotes and code locations in [`tester-issues.md`](tester-issues.md) (the screenshots are not in the public repository).
- **Round 2**: feedback from an external reviewer on 12-04, with 4 screenshots attached.

Status legend:

- **✅ Fixed**: fixed, tested, and already live.
- **🟡 partial**: partially done, with what remains noted below.
- **⬜ Not done**: Nothing yet — the plan for each is written below.

---

## 1. First round of internal testing: seven blockers (P0)

| # | Issue | Status | How it was fixed |
|---|---|---|---|
| 1 | A project could only hold one thing; switching products overwrote the previous one, and the next one got stuck behind the previous one. | ✅ | The agent gained a ‘start another project’ tool: when the buyer mentions something else, it opens a new project, uses the buyer’s own words as the first line, and shows a ‘Go to New Project’ button in the chat; the original project’s brief stays untouched. The prompt no longer says ‘create a separate brief in this conversation.’ Tested with a real model: saying ‘also make 40,000 power banks’ inside a headphone project automatically opened a new one, and the original project’s name and brief were unchanged. |
| 2 | ‘Everything is checked, still waiting for your decision’: the stuck item was a purchase item, but the prompt showed no name (‘1 item left unchecked ()’). | ✅ | Every ‘left to do’ prompt now lists names — brief items, purchase items, and pending suggestions. The brief header now shows ‘Left before sign-off’: purchase items go to location confirmation, and everything else jumps there on click. |
| 3 | ‘Start sourcing’ was always clickable, and every click failed. | ✅ | The button now follows the state: when N items are left it reads ‘N items left before sourcing’ and clicking takes you to fill them in; when all are checked it reads ‘Sign off and start sourcing’, signing off and sending the message in one click; when there are no purchase items yet it reads ‘List what you want to buy first’. |
| 4 | No sourcing consultant ever picked up, yet ‘within 2 hours’ was promised. | ✅ | We no longer promise a reply time. The card’s ‘Don’t look, leave it’ option now spells out what leaving it means. The agent first says plainly ‘nobody in the network right now’ and explains what it tried, then lets you choose whether to ask a human. |
| 5 | Seller onboarding could not read business licenses, and not a single seller onboarded successfully online. | ✅ | The cause was that the OCR program only runs on Mac, while the online environment is Linux. Now, when OCR fails, a vision model reads it directly (simulated on Linux: full name, license number, address, legal representative, and business scope read in 4 seconds); if it still can’t read, the user is clearly prompted to fill it in manually. |
| 6 | Tried to drag a screenshot into the feedback box, but it fell into the chat instead and couldn’t be undone, wasting a whole agent run. | ✅ | While the feedback box is open, the page-wide ‘just let go’ drop zone doesn’t appear and files don’t go into the conversation. Files dragged or pasted in first attach to the input box (tap × to remove them), and are only handed to the agent when you tap send. Files you pick yourself via the ‘Files’ button are still sent directly as before |
| 7 | Can’t change a wrong tap | ✅ | Below each answered question there’s a ‘Tapped wrong? Fix it’ link that expands the other options for that same question. Once changed, the agent updates the brief based on the new answer and keeps only the new answer. Every question now also has ‘None of the above, I’ll write it myself’ |

---

## 2. First round of internal testing: works but hard to use, or the agent does it wrong (P1)

| Issue | Who raised it | Status | Notes |
|---|---|---|---|
| Too many buttons, too much text, don’t know where to tap | Testers B and C | 🟡 | Done today: one-tap confirm in the conversation, ‘still missing’ changed to icons, sourcing start button changes by status, and ‘still missing before sign-off’ listed directly. Overall simplification is in section 7 |
| The left and right panels of the standard brief stage are filling in the same information | Tester C | 🟡 | The one-tap confirm card moves ‘go to the right and tick’ into the conversation. A full merge depends on the part-tree workbench plan written in the UI session |
| Put the chat box on the right | Tester C | ⬜ | You can now drag to resize its width; whether to swap left and right will be decided together in section 7 |
| Options are single-select only, missing ‘None of the above / I’ll fill it in myself’ | Testers A and D | 🟡 | ‘Write it yourself’ is already added; multi-select is not done yet |
| The agent only describes in text and does not provide images directly | Tester A | ⬜ | The timing of image generation needs to be changed: generate a sketch first when describing the appearance |
| Requested a color change, but it was not changed | Tester A | ⬜ | An issue with the image generation model; need to add a comparison check of ‘what was changed’ |
| Image generation was blocked by platform review (copyright: items like J-35 and Big White) | 5 times in the backend | ⬜ | After being blocked, it should re-generate with different wording, or explain why |
| The agent tells the customer to send WeChat or emails themselves | Tester A | 🟡 | Instructions like ‘go to the right and check the box’ are already prohibited. For off-network factories, cases like ‘send it to Manager Zhang yourself’ have not been changed yet; the platform should send it on their behalf or invite them to join the network |
| The factory agent on the other side does not understand the direction of bargaining: the buyer offered $5, but it said it could not do it and quoted $4.94 | Tester A | ⬜ | The platform needs to add a hard rule: if the buyer’s offer is not lower than its own quote, it can only accept |
| The agent is unclear about amounts, numerical magnitudes, and time concepts | Tester D | ⬜ | Hard to look up without examples |
| After placing an order, there is no entry point for complaints or disputes | Tester D | ⬜ | The feature already exists (discount in the order file, / rework, / refund, / order change), but the entry point is too deep; build it together with the living contract in Section 8 |
| Can you only send an RFQ with photos??? | In the conversation, | ⬜ | the agent should explain why it needs photos first, or allow pricing inquiries without photos |
| Typeless doesn’t work; built-in voice input is recommended | Tester A | 🟡 | There is already a speak button on desktop, but it uses the browser’s built-in speech recognition, which is unstable in China and also reports no microphone permission. We should switch to our own speech recognition |

---

## III. First round of internal testing: technical issues (P2)

| Issue | Number of times | Status |
|---|---|---|
| When the agent writes a brief, the tool parameters are not complete JSON and must be resent | 11 | ⬜ |
| Attempting to match factories before sign-off is blocked | 16 | ✅ This issue will decrease significantly after items 2 and 3 are fixed; the blocking prompt now also shows the name |
| Spec sheet generation takes an average of 124 seconds | 5 | ⬜ |
| Your agent takes an average of 9.7 seconds to reply, with a maximum of 88 seconds | 1547 | ⬜ |
| The homepage hero image failed to load, and a Load failed error appeared once on mobile | 1 each | ⬜ |

---

## IV. First round: new features testers want

| Wanted | Status |
|---|---|
| Open a separate conversation for each category | ✅ Item 1: currently one item per project, and the agent opens another conversation on its own |
| Integrate WeChat | ⬜ |
| Built-in voice input | 🟡 See Section 2 |
| Merchants can attach a company introduction when registering / BP | ⬜ |
| See what others have done (reference cases) | ⬜ |
| For complex hardware, start with off-the-shelf parts, include images and sources, and assemble a complete BOM; do not open a Deal Room until the BOM is locked (robotic arm). | 🟡 Today we turned Huaqiu Mall’s 4,500+ component brands into test suppliers (Section 6), so the agent can find parts by model or category and get spot prices. The flow of ‘build the BOM first, then negotiate’ is not built yet. |
| Use the real corpus he has from working with factories to calibrate the factory agent. | ⬜ Wait for him to send over the corpus. |

---

## V. Second-round feedback (12-04)

| Feedback | Status | Notes |
|---|---|---|
| The website and the product are mixed together; they should be separated: the website shows information, and clicking jumps into the product’s web app (see MiniMax). | ⬜ | The website and home page belong to the UI session; you need to set the direction (see Section 7). |
| Core: make it cleaner (good-looking) and simpler (easy to understand). | 🟡 | See the approach in Section 7. |
| Too much information; how does a new person get started? | ⬜ | Show a three-step guide when entering a project for the first time (see Section 7). |
| Width can be adjusted by dragging. | ✅ | On desktop, the chat and the board can be dragged apart; the width is remembered, and double-click restores it; not available on mobile. |
| Replace statuses with icons (AI, human). | ✅ | the “needs your decision” items in “Still pending” / AI draft / Factory quote / find a service / replace “go source” with an icon, with the text shown in the hover tooltip |
| add “Other: user enters their own” to the options (screenshot 3) | ✅ | every question has “None of these, I’ll write my own” |
| the agent makes the user go to the right side to tick items one by one and click sign off (screenshot 4) | ✅ | show a “confirm all” card in the chat: list the items already filled in, mark AI-suggested ones with “AI”, and add a single button “Confirm all and sign off”. The agent no longer tells the user to go look on the right side |
| support user customization | ⬜ | need concrete examples (custom brief fields? custom agent tone?) |
| change the agent’s prompt to structured output | ⬜ | plan to make each agent reply fixed into three blocks: “what was done” / what needs your decision / next step”, with the UI displaying them by block |
| page navigation logic (back, drill-down) | ✅ | Switching between the seven board sections now pushes browser history, so Back returns to the previous section instead of reloading the whole page; Room already supported Back. |

---

## VI. Added today: Huaqiu Mall component test network

- **What it is**: All companies in the brand directory of Huaqiu Mall (hqchip.com), 4,547 in total, were scraped and turned into test merchants; all went live on the test server on 12-04. Every name carries ‘(Huaqiu · simulated)’.
- **Numbers**: 42,649 part numbers were captured in total, of which 17,234 were backfilled from supplier channels. 2,555 merchants have listed prices. 1,873 merchants have not a single part on sale at Huaqiu: they were still made into merchants, but no prices may be invented. The crawl took 112 minutes, with not a single failure.
- **What each merchant has**:
  - Brand, official website, whether it is an international or domestic brand, and an introduction.
  - Up to 12 part numbers each: Huaqiu’s spot price (RMB including tax, converted to a USD export price; the original price is written in the parameters), stock, MOQ, packaging, parameters, and a datasheet link.
  - For brands with no in-stock items, part numbers were backfilled from the supplier inventory API that the page itself calls; lead times are calculated in domestic working days as given by the API.
- **How the agent acts**:
  - Quotes from the catalog, gives at most 3% off, payment before shipment, delivery from Shenzhen.
  - Brands without listed prices must not have prices invented; the agent only replies ‘need to inquire with the original manufacturer’.
- **How to use them**:
  - A standalone category ‘electronic components (components)’. They are only searched when the agent looks for parts such as chips, connectors, or sensors, and at least one keyword must match before anything is returned (looking up STM32F103C8T6 returns ST and Wildfire, no padding).
  - They are excluded from general searches for finished-product factories, from coarse screening, and from the network on the page, so they will not crowd out other factories. Tested: searching for connectors returns 3M, HARTING, LEMO, etc.; searching for Bluetooth speaker factories still returns the original two.
- **How it was scraped**:
  - robots.txt is empty, with no disallowed paths.
  - Only public pages were fetched; rate limited to about 2 requests per second; resumable from breakpoints.
  - The code is at `tools/hqchip/`:`crawl.py` Crawl,`build.py` Generate `server/network-hqchip.json`.
- **Things to note**: Prices are the public list prices on the day of scraping, and the negotiation behavior is simulated. These are real brand names, for testing only; do not show them to outsiders as real quotes.

---

## VII. Making the whole product smoother and simpler: how

### Already done (today)

- One-tap confirm in the conversation.
- Direct jump from ‘still missing’.
- Start sourcing changes according to status.
- Statuses changed to icons.
- ‘Write it yourself’ and ‘edit the answer’.
- Drag to resize width, Back no longer reloads.
- One thing per project.

### Next, ranked by impact:

**1. Three-step onboarding for first-time project users**

- Step 1: Share your idea.
- Step 2: Confirm the brief in the conversation.
- Step 3: Decide.

Show it only once, pointing at the real button in each step.

**2. Agent replies fixed into three blocks**

- What I did: one line.
- What needs your decision: turned into a card.
- Next step: one line.

Cut the word count in half; move long explanations into View reasoning. This is structured output.

**3. Compress the seven-stage board into three**

- Prep (idea + standard brief)
- Negotiate (match + RFQ + decision)
- ‘Delivery (escrow + arrival)’

and the three tracks in the UI session plan — ‘enough for RFQ, / enough for sampling, / enough for ordering’ — done together.

**4. Things that look like buttons but can’t be clicked**

This type of thing was clicked 47 times in the action log. Either make them clickable, or remove the button look.

**5. Separate the marketing site from the product**

- Marketing site: explain clearly what it is, with one ‘Get started’.
- Product: a clean web app.

Reference MiniMax. This item belongs to the UI session and needs your sign-off.

**6. Parts tree workspace**

The plan written in the UI session (`web2/WORKBENCH-PLAN.md`):

- One record, two faces.
- Every cell can say ‘I don’t know’.
- Factory follow-ups are pinned back to the card.

This is what solves brief left-right duplication at the root.

---

## 8. Dynamic contracts: how to make them stronger and smoother

### What we already have (the skeleton)

1. **Item-by-item alignment**: 14 items aligned one by one in the Room, with each side’s values and who changed what all recorded.
2. **Versioning**: Terms are versioned; both sides must approve before it counts.
3. **dual-signed**: PO / PI signed by both sides.
4. **Payment schedule generated automatically after signing**:
   - Payment schedule parsed from the terms, with each payment tied to a release condition: funds received, inspection report uploaded directly by the inspection agency, bill of lading verified with the shipping line, arrival at port.
   - Once a condition is met, a 5-business-day objection period starts; if no one calls a stop, funds are released automatically.
   - Receiving account locked at signing.
5. **Amendments after signing**: quantity, unit price, lead time; once both sides agree, recalculate the unpaid installments.
6. **Remedy**: if something goes wrong, there are price deductions, rework, and refunds.

### Where it is still not dynamic enough

1. **Only money moves automatically; obligations do not.**
   - When the lead time passes, nobody follows up.
   - If inspection fails, a person has to manually start the remedy.
2. **Every change requires people on both sides to click.** Order changes and remedies both rely on cards.
3. **Contracts are scattered across four places.** The Room’s item list, clause versions, PO/PI, order records.
4. **Terms are the same for everyone.** It does not look at how this factory has performed in the past.

### Plan to do it this way (in order)

**1. Terms engine**

Each term =Trigger (date or event) + evidence + consequence (how the money changes). Written into the PO at signing, it executes on its own when the time comes — no one has to click anything. Start with the three most common ones:

- **Late-delivery penalty**: After the agreed shipment date, a set percentage is deducted per day, capped, and taken from the balance payment.
- **Failed inspection**:
  - First time: the seller reworks it, and the seller pays the reinspection fee.
  - Second time: the buyer can cancel the order and the deposit is refunded.
- **Quantity over/under shipment**: Within the agreed range, the balance payment is automatically adjusted based on the actual shipped quantity.

**2. Authorization boundaries**

You set them once in advance, for example:

- If the delivery is delayed by up to 7 days and the discount is 1% or more per week, it can be approved directly.
- If the unit price changes by up to 2%, it can be approved directly.

For order changes within the boundaries, both agents close the deal directly, keep a record, and notify both parties; cards are only sent when the boundaries are exceeded. This is the key to making it smooth.

**3. A living contract**

- One page listing all terms, one per line in the format if… then…
- Next to each term is its current status (not yet due, / triggered, / executed), along with the next event and its date.
- Amended terms can be compared across versions.
- The entry point for complaints and disputes is also placed on this page (the one tester D couldn’t find in Section 2).

**4. Fulfillment history shapes the terms**

- Each factory’s on-time rate, first-inspection pass rate, and number of disputes determine the default terms for the next order.
- Factories with a good record get a lower deposit, less retention on the balance, and faster release; new factories get the opposite.

**5. More external events**

- Logistics milestones (container tracking).
- Exchange-rate band clause: when the contract currency and payment currency differ, exchange-rate movements outside the agreed band are shared as agreed.

### Numbers for you to decide

| items | Suggested defaults |
|---|---|
| Late-delivery penalty | 0.5% per day, capped at 5%, with a 2-day grace period |
| More or less clause | ±3% |
| Failed inspection | As above: first rework, second time you can terminate |
| Authorization scope | None by default; you set it yourself |

---

## 9. Things the platform hasn’t built yet

- **Money is simulated**: Payments and releases only change status; no bank is connected.
- **Seller fee**No actual deduction was made.
- **The factory network is simulated**: the original 46, plus today’s 4,547 Huaqiu component brands.
- **No SMS, phone, or WeChat notifications**.
- **Not tested on Windows**.
