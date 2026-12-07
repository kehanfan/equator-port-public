# Equator Port test issue list

First round of internal testing: evening of 2026-12-02 to early morning of 12-04, on the online test build. Compiled on 12-04.
All code locations are relative to the `equator-port/` folder,`file:line`.

## What was tested this round

| items | Count |
|---|---|
| People who tested | 15 (the 5 who left feedback are referred to below as testers A–E) |
| Projects opened | 25 |
| Feedback submitted in the feedback box | 19 items, 13 screenshots (12 included in the package; 1 was left out because it showed a phone number) |
| Page interaction records | 2530 entries |
| model calls | 2182 calls, 0 failures |
| reached the order stage | 4 orders. Only one order from tester D went through the new payment flow: deposit released to factory → Shipment → balance release |
| sellers onboarded successfully | 0 sellers |

In one sentence:**the model made no mistakes. What held everyone back was the process design and the UI**: a project can only hold one type of item, the brief checkbox rules are unclear, too many buttons and labels, no one picks up ask a human, and seller onboarding can’t read licenses online at all.

Issues ranked by severity:

- **P0** blockers
- **P1** usable but hard to use, or the agent did it wrong
- **P2** technical fixes
- the last group is desired new features

For each entry, include: what happened, who ran into it, evidence, cause (mark “checked” for what you verified, “suspected” for what you haven’t confirmed), and where in the code it lives.

---

## P0 cannot proceed

### 1. A project can only hold one thing; switching products overwrites the previous one, and the later one gets blocked by the earlier one

- **What happened**
  - Tester A, in the headphones project session, first mentioned a power bank, set it aside, then asked “if I want to ask about another product, should I open a new chat window?”
  - The agent replied: “No need, just tell me in this session… I’ll create a separate brief for it, so it won’t interfere with the power bank.”
  - In reality, it changed the same project’s brief from power bank to headphones:
    - On the noise-cancelling card, “the system says you’ve already selected it,” and the answers carried over from the power bank.
    - The headphones color box image wouldn’t render, because “the system treated the earlier power bank packaging draft as signed-off.”
  - Tester A asked directly in the session: “should we split this into two unrelated projects?”
- **Who ran into it**: Tester A; someone else in the group said “after my first order got blocked, I opened another one, and the other order also got blocked by the first one” and “I thought I could just tell the agent to start a new project, and it said I could just create a new order in the same chat window, but the first project ended up blocking the second one.”
- **Cause (checked)**
  - A project only has one brief (`projects.fields` / `lines` / `answered` / artwork sign-off record).
  - the agent has no ‘create new project’ tool, and the prompt doesn’t forbid it from saying ‘create a separate one’.
  - the engine queues by project (`server/engine.js:64-89`), two**truly separate**projects won’t block each other. So when people say in the group chat ‘opening another order also got blocked’, it’s usually the agent opening it inside the same session.
- **what needs fixing**
  - `server/brains/buyer.js`: add a tool for starting a new project, or explicitly instruct ‘if the product changes, ask them to click New Project at the top’, and don’t allow agreeing to ‘a separate one’.
  - the New Project button in the top bar needs to be more prominent, see `web2/src/shell.js`.

### 2. ‘I checked everything, yet it still says waiting for your decision’: a purchase item is unconfirmed, but the prompt doesn’t say which one

- **What happened**
  - Tester A (teddy bear project): the standard order showed ‘Ready 97’, with a top banner saying ‘1 purchase item still unconfirmed; it must be confirmed before sign-off’, and he thought he’d checked everything. See screenshot `fb_csx0varo_0.jpg`.
  - the agent hit the same wall: the tool errored ‘brief not yet signed off: 1 item still unchecked ()’, with an empty parenthesis, 4 times in total.
- **Cause (checked)**
  - sign-off requires all three: every item checked, every AI suggestion accepted or dismissed, every**Purchase item**confirmed (`server/fields.js:186-203`).
  - but the ‘what’s still missing’ prompt only lists the first one (`server/deal.js:21-29`,`st.todo` no purchase items or suggestions are present), so the parentheses are empty.
  - the Go to sign off button on the page also does not take the user to that unconfirmed purchase item (`web2/src/flow.js:51`).
- **what needs fixing**: show the names of the purchase items and suggestions in the prompt; make Go to sign off scroll to and highlight the first unconfirmed item.

### 3. Start sourcing is always clickable, but clicking it always fails

- **What happened**: Tester C filled in some fields and clicked Start sourcing; it failed every time, and only after scrolling down did they find that the brief must be fully confirmed first. See screenshot `fb_fsldqoqn_0.jpg`.
- **Cause (checked)**
  - the button never turns gray; clicking it just sends a message on their behalf saying I want to start sourcing (`web2/src/board.js:160`, `:213`).
  - the agent then calls the matching tool, which is blocked by the sign-off check. This block occurred 16 times in total in the backend (`propose_sellers` returning brief is not yet signed off).
- **what needs fixing**: when not signed off, label the button Missing N items, and clicking it takes the user directly to the first item (the same applies to Tester C’s own suggestions).

### 4. No one answers the human sourcing advisor, yet it promises within 2 hours

- **What happened**
  - when the agent cannot find a suitable factory, a Talk to an Equator sourcing advisor card appears. After clicking, it says someone will usually reply within 2 hours during working hours.
  - 3 out of 4 tickets never received a reply.
  - someone in the group asked Do we really wait two hours for this? The answer was There is no human sourcing advisor; I am the human sourcing advisor.
  - Tester B: Why do I need to talk to a human sourcing advisor??? Can I skip it?
- **Cause (checked)**
  - that sentence is hardcoded in `server/desk.js:28`.
  - the Hub is `/desk`and needs to be staffed.
  - the network only has 46 simulated factories and service providers (`server/network.json`), so once the category is off-center (power banks, drones, AEDs) nothing matches, and it gets pushed to an advisor.
- **what needs fixing**: during the test period, either someone mans the Hub, or don’t show this card and change it to ‘nothing in the network yet, we’ll note it down’; don’t commit to a timeline.

### 5. Sellers can’t get onboarded because the business license can’t be read (not a single seller onboarded successfully online)

- **What happened**: someone in the group said ‘I can’t test the seller side, the fake business license seems unreadable’. Online `sellers` count is 0.
- **The reason (checked; it’s not because the license is fake)**
  - Reading the license only uses the built-in macOS OCR app (`server/license.js` Use `xcrun swiftc` Edit `server/swift/ocr.swift`).
  - The online server is Linux and doesn’t have this app, so every license is `server/license.js:48` returns ‘OCR failed’.
  - Buyers upload images through a different path (`server/materials.js` + `server/sys.js`), so it is unaffected.
- **what needs fixing**: on Linux, switch to an image-viewing model to read the license directly; if it cannot read it, let the user fill it in manually instead of freezing. Running locally on Mac, it can read it.

### 6. Tried to drag a screenshot into the feedback box, but it fell into the conversation with the agent and cannot be undone.

- **What happened**: every time Tester A dragged a screenshot, it went into the chat box and could not be cancelled, so the agent ran a round for nothing.
- **Cause (checked)**
  - the whole window is catching drop-file events (`web2/src/compose.js:100-103`).
  - the feedback box’s own drop handling did not block the upload (`web2/src/feedback.js:97` only `preventDefault`, no `stopPropagation`), so the same file was received on both sides.
- **what needs fixing**: add `stopPropagation` inside the feedback box; window-level drop only takes effect in the chat area; give a few seconds to ‘undo’ before sending.

### 7. When filling in the brief, if you click the wrong option, it cannot be undone or reselected.

- **What happened**: Tester B clicked the wrong option by accident. Another person in the conversation also asked, ‘I just clicked the wrong option, can I change it?’
- **Cause (suspected)**: once a card is clicked, it is sent and marked as answered, and the front end has no entry to change the answer. The card is in `web2/src/apv.js`, `web2/src/board.js`.
- **what needs fixing**: answered cards can be opened and edited, and the changes are sent to the agent as a new round.

---

## P1 can proceed, but very hard to use, or the agent does it wrong

### Interface: too many buttons, too much text, not knowing where to click

- **Participants’ own words**
  - Tester B: ‘There are too many buttons, and sometimes I don’t know which one to press. You could add a flashing prompt.’ ‘The board and UI are all text; it makes my eyes go blurry… it’s not simple enough, and I have to read it several times.’
  - Tester C: ‘In the standard brief stage, the left and right panels are both filling in the same information, which is a bit confusing. Consider keeping only the chat box on the left and completing the form on the right through conversation.’ ‘Should the chat box be moved to the right side?’
- **What we saw in the session logs**(pain points picked out of 2530 entries; the full list is in `friction-from-usage-logs.txt`)

| Pain point | Number of times | Notes |
|---|---|---|
| Clicked but nothing happened (what was clicked was not a button) | 47 | Looks clickable but is not: the status tags on the brief, ‘You said’, ‘AI inferred’, ‘Left to the factory’, ‘Not applicable’, ‘See reasoning’; ‘In escrow’ and ‘Released’ on the progress bar; the words ‘Ask a sourcing advisor’ in the conversation |
| Hovered over a button for 3 seconds without clicking | 48 | Hesitation: ‘AI draft’, ‘Not needed yet, go straight to RFQ’, ‘Standard brief ready 71’, ‘New project’, ‘Why fill in the details and sign off first before sourcing?’ |
| Clicked a button but the page did not change | 26 | For example, ‘Send to agent to revise’, ‘Open original file’ ↗” “The sooner the better” |
| Tapped three times | 11 | ” “My to-do” “Brief: 1 suggestion left to handle · Go sign off” “Board: 1 item waiting for you” “Confirm” |
| Waiting on them, but no activity for 60 seconds | 11 | They didn’t see the task assigned to them |
| Switched between 5 segments in 20 seconds | 4 | Looking for something across seven segments |

### Conversation card: single-select only, missing “None of the above” / I’ll fill it in myself’

- Both tester A and tester D raised this.
- The brief item itself supports multi-select (`server/brains/buyer.js:19` of `multi`) but the selection card in the conversation was built as single-select.
- Tester A hit “the system says you already selected the noise-cancelling card” in the headphone project; that’s a knock-on issue from item 1.

### The agent only describes images in text instead of showing them directly; the fix didn’t get it right either

- Tester A: “The agent needs to show images directly instead of describing them in natural language; the customer needs to see the image to decide.” “I asked to change the color, but it wasn’t actually changed.”
- Tester D: “The AI-generated mockups aren’t smart.”
- Backend: image generation was blocked 5 times by the image platform’s moderation (copyright, e.g. existing characters like J-35 or Baymax). After being blocked, the agent didn’t try another approach and only replied with text.

### The agent tells the customer to send WeChat or emails themselves

- Tester A: “No suggestion should require the customer to do it manually, otherwise the whole product has no credibility.”
- Scenario: when the factory isn’t on the network, the agent suggests “send the spec sheet PDF to Manager Zhang via WeChat or email” and provides a copyable inquiry script.
- What needs fixing:`server/brains/buyer.js` the prompt, add handling for off-network factories (platform sends on their behalf / invite them onto the network).

### The factory-side agent doesn’t understand negotiation direction

- Tester A: the buyer says “USD5 each,” and the factory agent replies “we really can’t do 5 bucks… let’s make it easy: US$4.94/each, that’s our rock-bottom price,” which is lower than the buyer’s offer. See screenshot `fb_3arklsx_0.jpg`.
- **Cause (suspected)**:`server/brains/party.js:58` We only told it “if it’s below the floor price, say you can’t do it and give the lowest price”; the platform didn’t check “if the buyer’s offer is already higher than my quote, you should accept.”

### The agent doesn’t understand amounts, relative numbers, or time concepts

- Raised by tester D, no specific example given.
- Tester A’s conversation had similar cases: figures like “30–40 yuan only gets you a basic non-noise-cancelling model” kept shifting.

### After placing an order, there is no entry point for complaints or disputes

- Tester D completed the full order but couldn’t find where to file a complaint or dispute.
- It actually does: the order record `/o/<order number>` has ‘discount’, / rework, / refund’ and ‘edit order’ (`web2/src/orders.js`), but there’s no obvious entry on the project page or in the session.

### Can you only send an RFQ with photos???

- Someone asked in the session. When there’s no appearance image, the agent first asks for an image or an upload, without explaining why.

### Voice input

- Tester A: Typeless doesn’t work on this web page (it works elsewhere); built-in voice input is suggested.
- The activity log has one ‘no microphone permission’ entry: the page’s built-in recording errors out directly when the browser hasn’t granted permission, with no guidance.

---

## P2 should be fixed technically

| Issue | Number of times | Where |
|---|---|---|
| When the agent writes a brief, the tool parameters aren’t complete JSON (the model output is truncated or malformed) and must be resent | 11 | `update_brief`,`server/brains/buyer.js:130` |
| Attempting to match factories before sign-off is blocked | 16 | `propose_sellers`; items 2 and 3 will reduce this a lot once fixed |
| Image generation blocked by review (copyright) | 5 | `server/images.js`, `server/studio.js` |
| Spec sheet generation takes 124 seconds on average, up to 140 seconds | 5 | `make_spec`,`server/engine.js:110-122`, `server/studio.js` |
| Your agent takes an average of 9.7 seconds to reply, with a maximum of 88 seconds | 1547 | Switch to a faster model, or just reply ‘received’ first (already `brain-ack`) |
| Homepage hero image `assets/fx/dust.jpg` didn’t load | 1 | `web2/src/gl/morph.js:60` |
| Page error: ‘Load failed’ | 1 | On mobile, on the arrivals page; cause not yet found |

---

## New features they want (raised by testers)

| What they want | Who raised it |
|---|---|
| Open a separate session per category, with isolated information (same as item 1) | Tester A |
| Integrate WeChat: ‘otherwise, until the network is large enough, users will only treat Equator as an AI assistant’ | Tester A |
| Built-in voice input | Tester A |
| When merchants register, allow a company introduction in addition to the business license / BP | Tester B |
| Wants to see ‘what others are making’ to judge whether they’ve over-complicated their own project | Tester B |
| First help me pick off-the-shelf parts (for the robotic arm: actuator — DMKE, cycloidal, or harmonic), with images and sources, and put together a complete BOM; no need for a Deal Room until the BOM is settled | Tester E (English) |
| Someone in the group has a large amount of real factory-engagement data that can be used to train or calibrate the factory agent | in the group chat |

---

## things the platform simply hasn’t built yet (not uncovered by this round, but testers will run into them)

- **Money is simulated**: both ‘Pay’ and ‘Release payment’ only change status; no bank or payment channel is connected.
- **seller’s service fee**No actual deduction was made.
- **The factory network is simulated**: the 46 factories and service providers are all simulated by the program (`server/network.json`), with ‘(test)’ or ‘(me, simulated)’ marked after their names. So once the category drifts, you can’t find them.
- **No SMS, phone, or WeChat notifications**.
- **OCR, reading PDFs, and extracting video frames**: on Mac, use the built-in system tools; on Linux, use poppler and ImageMagick instead; reading business licenses doesn’t work on Linux (see item 5). Windows was not tested.

---

## additions from the group chat (original wording, names removed)

- ‘Does this really take two hours? I’ll go grab dinner first’ — item 4
- ‘There’s no real sourcing advisor. I’m the real sourcing advisor, and I don’t have time to reply right now’ — item 4
- ‘I can’t test on the merchant side; the fake business license can’t seem to be read’ — item 5
- ‘I’ve pushed it as far as it goes and still can’t get the whole flow through, but I’ve written down every bottleneck I hit’
- ‘How did you manage to test two orders? After my first order got blocked, I started another one, and the other order got blocked by the first one too’ — item 1
- ‘I thought I could just tell the agent to start a new project; after I told it, it said I could just start a new order in the same chat, but the previous project ended up blocking the second one’ — item 1
- ‘I made one complex J-35-style flying aircraft model and one simple plush charm’
- ‘Actually, I have a lot of factory-communication corpus’ — new feature

---

## Appendix 1: all original wording from the feedback box (19 items, in chronological order)

Testers are identified by code names; names and emails are not included. The screenshots are not in the public repository.

### fb_yexryui5 · Tester B · 12-02 19:42
Project: J-35 appearance flying drone prototype Stage: standard order Device: phone 377×649

> 1. When the agent is supplementing the brief, if I accidentally tap the wrong button, I can’t undo it or reselect.


### fb_p3bqie47 · Tester B · 12-02 20:08
Project: J-35 appearance flying drone prototype Stage: standard order Device: phone 377×649

> 2. Why do I have to ask a real sourcing advisor??? Can I skip it?


### fb_qeuahf4 · Tester B · 12-02 20:16
Project: J-35 appearance flying drone prototype Stage: standard order Device: phone 377×649

> 3. There are too many buttons; sometimes I don’t know which one to press. Could you add a blinking highlight to indicate which one to press?

Screenshot:`fb_qeuahf4_0.jpg`

### fb_2cwm0ufe · Tester B · 12-02 20:32
Project: J-35 appearance flying drone prototype Stage: decision Device: phone 377×649

> I made a flying drone model of the J-35, but I’m not sure if I overcomplicated it. Are other people’s products this complex too? I also want to know what others are doing. Looking at this kanban and the UI design so far, it makes my eyes glaze over. It’s all text, and sometimes I don’t know which button to click. It’s not intuitive enough, and a lot of the time I don’t understand it and have to read it several times.


### fb_zbabzox · Tester B · 12-02 20:38
Project: custom plush charm with Shiba Inu photo Stage: standard brief Device: mobile 377×649

> Mainly, there are too many buttons. Could we, for example, move the quantity...


### fb_lkbxs15p · Tester B · 12-02 23:00
Project: project list page Stage: arrived Device: mobile 377×649

> 6. When merchants register, besides the business license, they could also submit a company introduction or business plan.


### fb_u2qxfmkk · Tester E · 12-02 23:27
Project: Robot arm (i2rt style) Stage: RFQ · negotiation Device: desktop 1680×956 (submitted on the local version, moved to the online backend on 12-03)

> so when i put the idea of the arms. im looking for companies, im looking for off the shelf arms. what arms? there's lots of information around the arms, such as the type of actuator (damiao? cycloidal? harmonic drives?), i would appreciate having the images sourced as well so i can look at a full BOM. there's no need for a deal room until i can decide what materials could make up my BOM, which then means i have to decide which thing it is.


### fb_1e2l0tmv · Tester C · 12-03 09:51
Project: Wi-Fi sound-mimicking AI toy Stage: standard brief Device: desktop 1710×901

> During the brief stage, both the left and right panels are filling in the same information, which is a bit confusing. Maybe users should only see the left chat box and complete the form on the right through conversation.

Screenshot:`fb_1e2l0tmv_0.jpg`

### fb_o86jtid · Tester C · 12-03 09:59
Project: Wi-Fi sound-mimicking AI toy Stage: standard brief Device: desktop 1710×901

> Minor suggestion — should the chat box be moved to the right side? The left side feels a bit awkward.

Screenshot:`fb_o86jtid_0.jpg`

### fb_fsldqoqn · Tester C · 12-03 10:05
Project: Wi-Fi sound-mimicking AI toy Stage: standard brief Device: desktop 1710×901

> Some user guidance is needed. For example, the Start sourcing button can be pressed at any time. I filled in some info and clicked it, but it failed every time. I clicked it several times and only after scrolling down did I realize that I need to confirm everything on the brief below on the right before sourcing can actually start. Add some clear step-by-step instructions. For example, if the button is clicked before confirmation, it should jump directly to the brief below and guide the user to confirm.

Screenshot:`fb_fsldqoqn_0.jpg`

### fb_n9rrfhvp · Tester A · 12-03 11:13
Project: ANC noise-canceling TWS Bluetooth earphones 10,000 units (US 10 stores) Stage: decision Device: desktop 1470×797

> View the screenshots in order:
> 1. There is no option for None of the above, let the user fill it in themselves.
>
>
> 2. The Agent should provide images directly instead of describing them in natural language, because customers still need to see images to make a decision.
>
>
>
> 3. I asked to change the color, but it wasn’t actually changed. The AI’s image generation ability still needs improvement.
>
> 4. The Agent’s proposed solution should not include asking me, the customer, to manually send the spec sheet to Manager Zhang via WeChat or email. No suggestion should ask the customer to perform any manual operation, otherwise our entire product loses credibility.

Screenshot:`fb_n9rrfhvp_0.jpg`, `fb_n9rrfhvp_1.jpg`, `fb_n9rrfhvp_2.jpg`
(The 4th screenshot contains a phone number and was not included in the package. The content is that after the agent noted the phone number of an off-network factory, it suggested that he send the spec sheet to Manager Zhang via WeChat or email.)

### fb_pf9nqyls · Tester A · 12-03 11:26
Project: ANC noise-canceling TWS Bluetooth earphones 10,000 units (US 10 stores) Stage: decision Device: desktop 1470×797

> There should be a feature to take a screenshot and drag it into this test chat box. Every time I drag, it goes straight into my chat box with the Agent and can’t be canceled, causing the Agent to run a useless task.


### fb_sitve5k7 · Tester A · 12-03 11:27
Project: ANC noise-canceling TWS Bluetooth earphones 10,000 units (US 10 stores) Stage: decision Device: desktop 1470×797

> There needs to be WeChat integration. Otherwise, until our network is large enough, users will still only use Equator as an AI assistant.

Screenshot:`fb_sitve5k7_0.jpg`

### fb_uqiyzidv · Tester A · 12-03 11:35
Project: ANC noise-canceling TWS Bluetooth earphones 10,000 units (US 10 stores) Stage: decision Device: desktop 1470×797

> I suggest adding an option to create a new chat box. As a buyer, I may have different category needs, so I suggest having a separate chat box for each category to keep information isolated and organized.

Screenshot:`fb_uqiyzidv_0.jpg`

### fb_tgjs5xu2 · Tester A · 12-03 11:39
Project: ANC noise-canceling TWS Bluetooth earphones 10,000 units (US 10 stores) Stage: decision Device: desktop 1470×797

> typeless doesn’t work in this portal. I tested it elsewhere and it works fine, but somehow our portal isn’t compatible. I suggest building a voice input feature directly into the portal, and agents could also learn the buyer’s language habits.


### fb_umhwetol · Tester A · 12-03 12:20
Project: ANC noise-canceling TWS Bluetooth earphones 10,000 units (US 10 stores) Stage: decision Device: desktop 1470×797

> Because two products were inquired about in the same chat window, the inquiry process for the second product was blocked by the first one.

Screenshot:`fb_umhwetol_0.jpg`

### fb_csx0varo · Tester A · 12-03 15:07
Project: 10,000 pink teddy bear plush toys Stage: standard order Device: computer 1470×797

> It says it can only be confirmed after I make a decision, but I’ve already checked everything. It’s stuck in a bug.

Screenshot:`fb_csx0varo_0.jpg`

### fb_3arklsx · Tester A · 12-03 15:39
Project: 10,000 pink teddy bear plush toys Stage: RFQ · Negotiation Device: Desktop 1470×797

> The other party’s agent can’t really understand the deal when talking to us. For example, he says he really can’t do it at $5, then immediately cuts his own price to $4.94

Screenshot:`fb_3arklsx_0.jpg`

### fb_mzkexcdn · Tester D · 12-03 17:44
Project: Custom three-color alpaca plush toys Stage: Arrived Device: Desktop 1536×695

> 1. The options in the agent chat box are single-choice, but multiple choice is expected, plus a free-text other option
> 2. The AI-generated mockups are not smart enough
> 3. The agent is unclear about amounts, number sizes, and time concepts
> 4. After closing the order, I couldn’t find options for complaints, disputes, etc.

---

## Appendix 2: Operation log pain points

See `friction-from-usage-logs.txt`: out of 2530 online page operation records, 157 were selected by rule (hesitation, repeated clicks, clicks with no response, searching back and forth, page errors, swearing or asking ‘how’ in the chat), one per line, with time, project number, which stage it was in, and screen width. The tool is `equator-port/tools/ux-watch.mjs`.
