# Equator Port

**Equator Port is "your agent" for getting physical things made.** Tell it what you want made and it will:
- complete the brief with you, item by item;
- find factories and service providers in the network;
- ask each factory's agent for quotes and negotiate with it.

You only make the decisions. Once both sides have signed the PO / PI, you pay the deposit, wait for inspection and release the balance according to the signed payment plan.

This repository is the full source code, plus the issue lists and change notes from two rounds of testing. Read this page first, then [`docs/testing/full-checklist.md`](docs/testing/full-checklist.md).

## What is in the repository

| Path | What it is |
|---|---|
| [`docs/testing/full-checklist.md`](docs/testing/full-checklist.md) | **Read this first.** The status of every issue from both test rounds (fixed / partly / not done), what changed, and what comes next |
| [`docs/testing/tester-issues.md`](docs/testing/tester-issues.md) | Detailed record of the first internal test: symptom, evidence, cause and code location for each issue, plus 19 pieces of tester feedback |
| `docs/testing/friction-from-usage-logs.txt` | Friction points picked from 2,530 recorded page actions |
| everything else | Source code. Node.js, no third-party dependencies. See the last section for the layout |

**Not in the repository:**
- the live database and testers' conversations
- model API keys
- original design images, tester screenshots, and test files whose content is not in English
- the deployment scripts for the hosted test server
- the raw HQChip crawl (the test merchants built from it are in `server/network-hqchip.json`)

## 1. Run it (10 minutes)

You need **Node 22.13 or newer**:

```bash
node --version
```

**macOS** is recommended. Reading text in images, PDFs and video frames uses built-in macOS features (install the Xcode command line tools).
- **Linux**: also install `poppler-utils`, `ImageMagick` and `chromium`. Business licences are then read by a vision model.
- **Windows**: not tested.

### 1.1 Add a model key (pick one)

**Qwen** (Alibaba Cloud Model Studio) is the default:

```bash
mkdir -p ~/.config/equator-agent && echo 'DASHSCOPE_API_KEY=your-key' > ~/.config/equator-agent/llm.env
```

**Doubao** (Volcano Engine Ark). To use it, put `AGENT_LLM=ark` in front of the start command:

```bash
mkdir -p ~/.config/equator-agent && echo 'ARK_API_KEY=your-key' > ~/.config/equator-agent/ark.env
```

These models are set in the code, so your account needs access to them:

| | Main model | Other |
|---|---|---|
| Doubao | `doubao-seed-2-1-pro-260915` | quick acknowledgements use `doubao-seed-2-1-lite-260915` |
| Qwen | `qwen4-max` | images use `qwen3-vl-plus` |

To use other models, set `AGENT_BRAIN_MODEL`, `AGENT_PARTY_MODEL` and `AGENT_VISION_MODEL`.

Two notes:
- **Image generation** only works through Ark. Without an Ark key there are no generated images; everything else works.
- **The pages open without any key**; the agent just does not answer, and the top bar shows "Brain offline".

### 1.2 Get the code and start

```bash
git clone https://github.com/kehanfan/equator-port-public.git
```

```bash
cd equator-port-public
```

```bash
AGENT_DEFAULT_TIER=internal npm start
```

Open <http://localhost:4350>.

- An account is created automatically on first visit; no sign-up needed.
- `AGENT_DEFAULT_TIER=internal` gives the account no usage limit. Without it you get the trial allowance and will be stopped after a while.
- All data lives in `data/` (not in the repository). To start over, stop the server and delete that folder.
- The first start loads the test network into the database: the original 46 factories and service providers plus 4,547 electronic-component brands from HQChip. This takes a few seconds. To skip the component brands, start with `AGENT_NETWORK_EXTRA=off`.

### 1.3 The back office

1. On start the terminal prints `Equator staff desk: http://127.0.0.1:4350/desk?t=...`. Open that link first.
2. Then open <http://localhost:4350/desk/admin>.

There you can see:
- what each account did and asked
- everything sent through the feedback drawer
- one-click generation of test merchants

## 2. Suggested tests (5–15 minutes each)

1. **Make one thing, all the way to sign-off.**
   - For example "10,000 Bluetooth earbuds for 10 stores in the US, delivered before next March".
   - Answer the agent's question cards, then tap "Confirm all and sign off" in the chat.
2. **Mention a second thing in the same chat.**
   - For example "I also want 40,000 power banks".
   - The agent should open a separate project and show a "Go to ..." button in the chat; the original project is unchanged.
3. **Answer a question wrongly on purpose.**
   - Under your answer, tap "Wrong tap? Change it".
   - Also try "None of these, I'll write it".
4. **Find components.**
   - Make something with a circuit, for example "AI voice recorder card".
   - Ask the agent for specific parts, for example "STM32 main controller with a Type-C port".
   - It searches the HQChip component brands and quotes in-stock prices.
5. **Negotiate.** Bargain with a factory's agent in its room and see whether it holds its floor price and understands which way a counter-offer should go (a known issue).
6. **Finish a payment.**
   - After the PO / PI are signed by both sides, pay the deposit, wait for inspection and release the balance as the payment plan says.
   - In the demo, one working "day" is one minute.
7. **Seller onboarding.**
   - Open <http://localhost:4350/seller> and upload a screenshot of a business licence (a fake one is fine). Check what it reads and whether you can fill it in by hand.
8. **Workbench.**
   - Once there is a spec sheet, tap "Workbench" in the top bar (address `/p/<project id>/bench`).
   - Look at the parts list, edit a few cells and produce a drawing pack.
   - Tap "Use this" in the chat.
9. **Factory visits** (address `/visit`).
   - Say which days, which city and what you want to see (for example "Shenzhen · Bluetooth speakers").
   - Tick the recommended factories; you can add your own too.
   - Look at the itinerary and the on-site question list; record a score and photos for one factory.
   - Tap "Ask them to quote and sample" for the ones you like.
10. **Sample tenders** (address `/samples`).
    - Describe the product clearly (at least 20 characters) with a rough quantity.
    - Compare each factory's sample fee, days to ship, indicative bulk price and MOQ.
    - Pay sample fees to a few (simulated, no money moves), review the samples when they arrive and pick one for bulk.
11. **Use it freely.** Drag files in, switch sections back and forth, press Back, resize the chat column, and see where it gets stuck.

## 3. How to report problems

- **The "Feedback" drawer on the right of every page**: text, screenshots, audio and video all work.
- **Zip up `data/` when you are done and send it back**: it holds your feedback, your conversations with the agent and the page action log. `tools/ux-watch.mjs` picks friction points out of the action log.
- **Check [`docs/testing/full-checklist.md`](docs/testing/full-checklist.md) first**: no need to report known issues. Anything missing from it, or anything you think it gets wrong, is the most useful.

## 4. Automated checks of the platform rules (no key needed)

Each test uses its own temporary data folder and port and cleans up after itself.

```bash
node --no-warnings tools/unit.mjs
```

```bash
node --no-warnings tools/smoke.mjs
```

```bash
node --no-warnings tools/pay-smoke.mjs
```

```bash
node --no-warnings tools/testing-smoke.mjs
```

```bash
node --no-warnings web2/tools/bench-smoke.mjs
```

| Test | What it checks |
|---|---|
| `unit.mjs` | Unit checks, 20 items |
| `smoke.mjs` | Smoke test, 20 steps: the budget is never sent out, the floor price cannot be broken, only the owner can decide, escrow release... |
| `pay-smoke.mjs` | Payment flow, 17 steps |
| `testing-smoke.mjs` | Feedback drawer, test merchants, back office, 6 steps |
| `web2/tools/bench-smoke.mjs` | Workbench (parts list, editing cells, drawing pack), 31 steps |

`node tools/no-cjk.mjs` checks that the repository contains no Chinese, Japanese, Korean or Cyrillic text (the product is English only).

## 5. Things to know while testing

- **Money is simulated.** Payments and releases only change status; no bank is connected.
- **All factories are simulated.** Their names carry "(test)", "(simulated)" or "(HQChip · simulated)".
- **The HQChip set**: prices are the real public list prices on the day they were collected; negotiation is simulated. Use them for testing only, never as real quotes.
- **One thing per project.** The agent opens new projects by itself; you can also tap "New project" at the top.

## 6. Deployment

The deployment scripts for the hosted test server are not part of this public repository. To run your own copy, follow section 1; on Linux, install the tools listed there with your package manager.

## 7. Where to start reading the code

| Path | Contents |
|---|---|
| `server/main.js` | Entry point |
| `server/api.js` | All API routes |
| `server/engine.js` | Waking agents and queueing (one queue per project, so projects never block each other) |
| `server/brains/buyer.js` | Your agent: prompt and tools, including "open another project" (added 12-04) |
| `server/brains/party.js` | The factory's agent on the other side |
| `server/fields.js` | The brief, ticking, sign-off, and "what is still missing" |
| `server/deal.js` | Inquiry room → Deal Room → terms → PO / PI double signing |
| `server/pay.js`, `server/payapi.js` | Payment plan, escrow, release, remedies, change requests |
| `server/license.js` | Reading business licences |
| `server/visits.js`, `web2/src/visit.js` | Factory visits: factories on one route, booking, itinerary, on-site records, written back to factory files (12-04) |
| `server/samples.js`, `web2/src/samples.js` | Sample tenders: send the request, factories quote sample prices, pay sample fees (released only once shipped), review, award (12-04) |
| `server/bench.js`, `web2/src/bench.js` | Workbench: parts list (six cells per part) and drawing pack (12-04) |
| `server/hub.js`, `web2/src/hub.js` | Hub: everything across your projects in one place; answer the same matter once |
| `server/network.js`, `server/network.json`, `server/network-hqchip.json` | Test network: the original 46, plus 4,547 from HQChip |
| `tools/hqchip/` | HQChip crawler (`crawl.py`) and test-merchant builder (`build.py`) |
| `tools/translate-data.mjs`, `tools/translate-text.mjs` | The one-off machine translation used to turn the project's test data and notes into English |
| `web2/` | The interface. `web2/src/` holds the pages; `web2/WORKBENCH-PLAN.md` is the parts-tree workbench plan |
| `web/` | Back-office pages (staff desk, admin) |
| `sim/` | 200 simulated buyers and sellers, batch-run scripts and reports |
| [`docs/TECHNICAL.md`](docs/TECHNICAL.md) | Earlier technical notes (from when it was called Equator Agent), including the environment variable table |
