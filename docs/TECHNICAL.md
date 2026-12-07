# Equator Agent · You say it, it gets it done

forked from equator-port’s brief entry (`/start`)**standalone new version**: doesn’t touch Port, doesn’t touch `/start`, its own service, its own data, its own network.
The core is**a real brain**: connected to Alibaba Cloud Bailian (Tongyi Qianwen).

- **Your agent**(`qwen4-max` + 12 tools): read materials → fill in the brief (every item accounted for)→ make a plan → find factories and service providers in the network → send RFQs, follow up, and counter-offer → compare prices, → put out a decision card for you to decide → remember your preferences → tell you the result.
- **the agent on the other side**: each factory and each service provider in the network has a mind of its own (same model), carrying its own price list, floor price, authorization limits, sampling and factory visit policies; quoting, counter-offering, accepting, rejecting in A2A conversations; after the order is paid into escrow, reporting progress and delivering according to the schedule.
- **platform rules are written in code, not handed to the model**: the budget must not be sent to the other side; quotes must not break the floor price; money only moves when you click the decision card, and the amount is calculated based on the other side’s quote; first payment is verified with one click (demo); money goes into escrow first, pre-production sample / at delivery, the platform issues a release card, and it is only released after you confirm; if the same conversation goes back and forth too many times, your agent must stop; without your involvement, it can run on its own at most 8 times.

## run it

requires Node 22.13+, macOS (reading image text, PDF, video frames uses the system’s built-in Vision / PDFKit / AVFoundation, compiled on first use `.cache/`). No third-party dependencies.

```bash
cd "~/work/equator-agent"
```

```bash
npm start
```

Open <http://localhost:4350>. Not logged in: the first time you open it, an account is created for this browser.

Model key read from this machine (not printed, not written to any file):`~/.config/equator-agent/llm.env`, if missing, read `~/.config/equator-port/llm.env`, `~/.config/qnps/dashscope.env`(`DASHSCOPE_API_KEY=...`). Image generation (Seedream) key read from `~/.config/equator-agent/ark.env` or `~/.config/qnps/key-20261114-unidentified.env`.

Adjustable environment variables:

| Variable | Default | Notes |
|---|---|---|
| `PORT` | 4350 | Port |
| `AGENT_DATA` | `data/` | Data directory (database, uploaded files, generated images, accounting) |
| `AGENT_BRAIN_MODEL` | `qwen4-max` | Your agent |
| `AGENT_PARTY_MODEL` | `qwen4-max` | The agent on the other side (swap it if you want speed `qwen3.8-flash`) |
| `AGENT_VISION_MODEL` | `qwen3-vl-plus` | View images, video frames, drawings |
| `AGENT_TICK_MS` | 20000 | How often order progress advances a step (timelines are compressed for the demo) |
| `AGENT_GATHER_MS` | 7000 | When the other side replies in dribs and drabs, how long to wait before batching them and waking your agent |
| `AGENT_MAX_AUTO` | 8 | When you are not involved, the maximum number of times your agent can run on its own |
| `AGENT_IMAGE_LIMIT` | 12 | Max images per project (approx. ¥0.13 / image) |
| `AGENT_NO_LLM` | — | Set to 1: no model tuning, no image generation (for testing) |

## Page

- **Landing page**: one box — say a sentence or drag in any material (images, sketches, PDFs, drawings, STL, / STEP / DXF, Excel BOM, Word, PPT, videos, links); four example prompts that run on click.
- **Workspace**(two columns, switchable on mobile):
  - Left: chat with your agent; its questions (tap an option to answer, one question at a time);**Decision cards**(which supplier, whether to pay, whether to release funds); a bottom bar showing what it is doing right now.
  - Four pages on the right:**Brief**(materials + the gaps it filled in; tap any item to edit directly, and it will leave your edits alone) · **Negotiation**(one per purchase item / one comparison sheet per service; expand it to see your agent’s and the other side agent’s exact words and structured quotes) · **Orders and money**(progress, milestones, escrow ledger; release payment directly when the time comes) · **brain**(its plan, what was done at each step, what it remembers about you, and which model it used).

## File

```
server/
  main.js        Entry: static pages, APIs, network, order progress
  api.js         APIs (no login: account via cookie)
  db.js          SQLite tables: projects / items / chat / trace / parties / threads / msgs / approvals / orders / escrow / memory / kyc / llm_log
  llm.js         Qwen: tool-calling loop, retries, bookkeeping; image understanding
  store.js       Read/write for projects, materials, conversations, thought traces, and threads
  engine.js      Scheduling: wake whoever needs to be woken; wake your agent only after the other side’s replies are merged; order progress; run cap
  money.js       Money and decisions (platform rules): calculate amounts from quotes, escrow, milestones, release-payment cards, refunds on cancellation, one-click verification
  network.js     Network: 38 members (27 factories + 11 service providers), public info (no floor prices) and search
  network.json   Network data (migrated from equator-port demo sellers and the factories and service providers in the brief entry; all test data)
  templates.js   Category templates (forked from the brief entry): ten field groups, default values, which items are needed at each step, certifications, what factories will ask
  materials.js   read materials (forked from the brief entry)
  images.js      generate images (forked from the brief entry)
  brains/buyer.js  your agent: system prompt, 12 tools, current-state snapshot, guardrails (budget not shared, turn limit, locked items unchanged)
  brains/party.js  the other side’s agent: its own profile sheet, quote / Accept / rejection, floor-price check, progress reports
  swift/         video frame extraction, PDF page rendering, OCR, PDF text layer
web/             index.html, app.css, app.js (no build), examples/(example character images bundled with the demos)
tools/smoke.mjs  smoke test
```

## Test

```bash
node --no-warnings tools/smoke.mjs
```

13 steps, no model calls, no image generation, isolated data directory, port 4359, tests the platform’s rules: account exists even without login, projects visible only to you, materials read out, locked items, one question answered at a time, budget not shared, floor-price check, decision card amount, only you can decide, one-click verification, escrow, release, cancel and refund, one card per event.

a full run with real models (2026-11-30, in the browser): plush toy example (one sentence + character image)→ filled in 20+ missing items, split into 3 purchase items → found 3 plush factories online and sent RFQs → 3 agents quoted, one explicitly declined 300 units → followed up on shipping and sample-fee credit → negotiated, Lemeng 6.8 → 6.5 → asked the boss three questions → produced the decision card (recommended Lemeng sample at 115 USD)→ confirmed and moved to escrow → Lemeng’s agent reported progress up to shipment → your agent noticed the size and date they wrote didn’t match, told the boss not to release payment yet → platform release card → don’t release yet → later released payment in the order → it detected a conflict with ‘don’t release yet’ and raised an exception card.

## Account: who you are · whose model you use · where your data lives (2026-12-01)

panel named ‘Account & Plan’, three items:① under whose name (personal / company)② whose AI to use (use Equator’s AI / bring your own AI)③ where the system and data live (Equator cloud / private deployment). At the top of the panel are five common scenarios under ‘Which one fits you’ → (one-click apply), and ‘See all pricing’ at the bottom. The copy, prices and five scenarios are all in `server/plans.json`(including pricing rationale).

Prices (CNY / USD, rounded separately, not converted): Individual Free (about 3 projects/month) · Individual Pro ¥199 / $29 (about 21) · Individual Bring Your Own AI ¥69 / $9 (unlimited) · Team Free (3 people, about 7) · Team ¥699 / $99 (5 people, about 71, +¥139 per extra person) · Enterprise ¥8,500 / $1,200 per month billed annually (25 people, about 714) · Company Bring Your Own AI ¥349 / $49 (5 people, unlimited) · Private deployment from ¥200,000 / $28,000 per year (50 people) + optional: install open-source models from ¥50,000, connect cloud AI ¥14 / 100 per million tokens. Beyond that ¥14 / 1 million tokens. Buyers pay no platform fee when a deal closes.

Activation and verification (2026-12-02 integrated into the WebGL interface web2, the old interface /v1 uses the same account.js): clicking a paid plan opens the Activate page (payment methods: Alipay / WeChat / bank card / international card (USD)/ company plus corporate transfer; invoices: personal standard invoice, company standard or VAT special invoice (special invoice requires company verification first and a 15–20 digit tax ID), USD issues an Invoice; enterprise plan is paid annually ×12)→ confirm payment (demo: no money is charged, recorded in the `bills` table, billing number EQ-SUB-…)→ takes effect immediately; switching back to free is scheduled for the 1st of next month (can be revoked); switching to an individual / or company name returns to that free tier; those connecting their own AI and owing platform fees should only activate after the integration passes testing (`/api/account/byo` upload `activate:false`) and then switch. Identity is verified before the first payment `/api/account/verify`(person / company, one-click in demo); when clicking an option with an amount on the decision card, web2 prompts for verification first.

Seller pricing (user decided on 2026-12-02 to go with the suggestion, in plans.json’s `seller`, not yet integrated into code): free onboarding (escrow agent automatically handles 30 RFQs per month, 3% transaction fee) · Pro ¥999 / $139 (unlimited RFQs, 5 sales reps, 2% transaction fee) · connect your own agent ¥499 / $69 (API / MCP, 2% transaction fee) · private deployment from ¥200,000 / per year (2% transaction fee). Transaction fee is calculated on the payment, includes escrow settlement, and is deducted proportionally on each disbursement; we do not sell rankings. Full process page: https://claude.ai/artifact/VmX1tkYHvYjtfRSgZuvQ1e (docs/flows.html).

The three things are decided separately; changing one does not affect the other two. Click your name in the top bar to open ‘Account and Models’. Code:`server/accounts.js`(tables, routes, quotas, key encryption, egress logs, interfaces),`server/plans.json`(tiers and pricing),`web/account.js` / `account.css`.

| | options | Notes |
|---|---|---|
| ① Who you are (login) | Individual / Enterprise | Onboarding is still one click; Enterprise adds a company name. It only decides how to log in and who can see what, not the model |
| ② Whose model to use (subscription) | our quota / bring your own model | Plans give AI usage by calendar month (pricing below). Once used up, the agent stops and says so; after upgrading or switching to bring-your-own, it picks up where it left off. Bring your own: Qwen, Doubao, DeepSeek, any OpenAI-compatible endpoint, intranet Ollama / vLLM; on save, it is tested first (connectivity, tool calling) before switching; keys are AES-GCM encrypted, the master key is in `~/.config/equator-agent/vault.key`(or `AGENT_VAULT_KEY`), the page shows only the last digits; if their model goes down**do not switch back to**our |
| ③ Where the data lives (deployment) | Cloud version / On-prem version | On-prem version = `AGENT_EDITION=local AGENT_ORG="Company name" npm start`: enterprise only, by default our models are not allowed (only allowed with`AGENT_LOCAL_PLATFORM_MODEL=1` ), no image generation; in the cloud version, bring-your-own model endpoints may not point to the intranet (to prevent intranet probing) |

- Only calls on your side (your agent, reading materials, translation, writing specs) go through the account line; the other side’s agent (`party:*`) always goes through the platform and doesn’t count against your quota.
- Outbound log: inquiries your agent sends to the other side, / messages, calls to non-local models, image generation — each entry shows where it went, how large, and a summary; exportable as CSV.
- Accounts that existed before the account feature went live (based on the go-live time recorded in the database `account_meta.epoch`) are internal (unlimited), so internal demos won’t be throttled; browsers newly opened after that start on the trial tier. Existing accounts already set to the trial tier in the first version and never changed will be automatically moved to internal when read.
- `AGENT_DEV=1`(simulated test server) does not throttle quota by default;`AGENT_QUOTA=on|off` forced.`AGENT_TRIAL_TOKENS` Change experience-tier quota (for testing).
- Preview: launch `equator-agent-acct`(4363, production build, no model changes),`equator-agent-local`(4367, local build).
- Testing:`node --no-warnings tools/account-smoke.mjs`(36 steps: two mock model services + three service processes, quota exhausted / Continue with the upgrade / Bring-your-own-model key wrong or right / Keys are not exposed / Model crashed without switching back / Local version stops if no model connected / Local version produces no images / Online version must not connect to the internal network / The other side does not use your route).
- Not yet done: enterprise members and roles (invite colleagues, who handles it, who decides, who releases payment), enterprise email / SSO; real payment collection (right now clicking just switches modes); Claude as a bring-your-own-model option (needs separate integration via the official SDK); moving online projects to the local version; the local version installer and the gateway for connecting to the Equator network (right now the other side’s agent is simulated in the same process); English for the account panel / Russian.

## Seller onboarding and seller workspace (/seller, 2026-12-02)

Top bar ‘I am a seller’ (on mobile, in the account panel)→ `/seller`. Code:`server/sellers.js`(tables, seven steps, go-live, RFQ, replies from me, my own agent interface, orders and payments),`server/license.js`(business license recognition, copied from Port),`web2/src/seller.js` + `web2/seller.css`; hook:`brains/party.js` of `sellerHold`, `accounts.js` routeFor (escrow but with own AI),`main.js` to `/seller` out the page.

- Seven-step onboarding:① Company (upload business license, on-device OCR pre-fills, person verifies; sellers can only be companies, account name switched to company as well)② Verification (legal rep ID stores last digits only, actual controller; demo one-click pass)③ Your agent (platform-hosted / escrow but with own AI / own agent via API, one API Key given)④ Listing (factory: category, products, tiered pricing, MOQ, lead time, sampling, factory visit; service provider: services and price list, cities)⑤ Authorization boundary (floor price per product, max discount, payment terms, Incoterms, shortest lead time)⑥ Plan (free onboarding 3% / Pro 2% / connect own agent 2%; paid plans go through activation, demo doesn’t charge)⑦ Receiving account (corporate, last digits only, account name must match license)→ Go live.
- Go live = written into parties table, same format as network.json (profile multiple `seller_uid`), buyer’s agent still finds it, sends RFQs, other side’s agent still quotes by floor price; pause = category and services cleared (not searchable, existing conversations and orders continue normally).
- Two cases platform doesn’t reply on behalf (in party.js `sellerHold`): selected own agent; free onboarding from the 31st inquiry this month. Platform says one line in conversation, workbench marks ‘needs your action’.
- Interface for seller’s own agent (`Authorization: Bearer eqs_…`):`GET /api/seller-agent/inbox`, `POST /api/seller-agent/threads/<id>/reply {action, text, offer}`; below floor price blocked. Seller replying personally in workbench can break their own floor price.
- Orders and payments: success fee and payout calculated per escrow release (demo: not actually deducted).
- Testing:`node --no-warnings tools/seller-smoke.mjs`(29 steps, in-process, no model calls).
- Not done: upload price list for agent to auto-list; interface for own agent to report progress and upload deliverables (order progress still reported by platform now); actual success fee deduction, withdrawal; Equator compliance manual review backend; seller members and roles.

## Not yet done

- post-release claims and clawbacks (your agent will suggest this; the platform does not have it yet); dispute adjudication.
- The full path for bulk orders exists only in code (30% deposit released after pre-production sample sign-off, 70% balance released after inspection and against B/L); the real model has never run through a bulk order end to end.
- Escrow is a simulated ledger; identity verification passes in one click; the counterparty agent’s lead time is compressed by a timer.
- The network is test data; the counterparty agents all run on the platform, and real factory agents (Port’s connector suite) are not yet connected.
- Chinese only; recordings are stored but not transcribed (voice input is available in the chat box).
