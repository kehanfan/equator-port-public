# Project Page End-to-End Flow: Core Respect for Users

2026-12-02 User's exact words: "None of these damn things are clickable." "Nothing happens after I click find factory." "There is no screening before entering the deal room. This logic flow needs to be fully shown clearly." "What I asked you to upgrade and change is the entire UX/UI flow... You are giving users zero core respect."

The project page, from idea to delivery, belongs to the "A2A Product (Buyer Flow)" session (UI + backend); the landing page, WebGL effects, account, and seller side belong to the WebGL session and account session. Read this before changing the project page.

## Seven Rules (Check Each One After Every Change)

1. **Every click gets a response.** Any button, once pressed, must immediately change state in place ("Got it, working on it..." → "✓ Result"), and tell the user where to follow up. Do not rely only on a toast that disappears in two seconds. Do not make a card vanish when clicked.
2. **Always know what is waiting on the user right now.** At the top of the page, show "Waiting on you · N", one item per line, one button each; clicking goes directly to where that action can be done. If nothing is pending, say "Nothing needs your action right now", then add one line on what the agent is doing.
3. **One path is the navigation.** Idea → requirements sheet → find factory → negotiate price → decision → escrow → delivery. Every step is clickable; clicking shows that section below, and the selected step is clearly visible. Separate styles for in-progress steps, steps waiting on the user ("Waiting on you"), and completed steps. Do not add another separate row of tabs.
4. **Show the process; do not hide it.** Factory sourcing must show: how many suppliers reviewed in the network → screening (whether each passed and why) → user decision → who was contacted → who replied and what they said → price comparison → negotiation. Write out who the agent picked and why.
5. **Keep the decisions the user has made.** Every decision the user clicks stays in the conversation as a card: "You decided: ...". The "Decision" section keeps the full record.
6. **Put the essentials on the first screen.** Decorations (globe, large images) must not block what the user needs to see or do; same on mobile.
7. **Speak plainly and truthfully.** Explain jargon (hover / tap); do not claim something is done if it is not; label test data as "Test".

## What Goes in Each Section

| Section | What to put |
|---|---|
| Idea | User's exact words, materials provided by the user, drafts produced by the agent (waiting for review / confirmed / rejected) |
| Requirements sheet | Readiness, each item and reasoning, checkboxes, finalization |
| Find factory | One line per procurement item: network search → screening → decision → sent out → replies → price comparison · negotiation; label procurement items as "to sign / service / specified part · main factory proxy procurement" |
| Negotiate price | Side-by-side quote comparison, conversation with each supplier (deal room) |
| Decision | Open cards first; keep a record of past decisions |
| Escrow | Money in escrow, release conditions |
| Delivery | Orders, milestones, deliverables, confirm release |

## Data (Backend)

- `project.funnel`: one entry per procurement item / service, `search / screen / decide / asked / replies / offers / orders / now` (server/sourcing.js `funnelOf`).
- Platform messages after clicking "Send": `meta.sourcing = { key, mode, approval_id, thread_ids }`.
- `approvals[].meta.screen`: screening at the moment the card is issued.
- Procurement item `deal`: sign / service / specified; `separate`: core / owner / other.
- `project.live`: tools currently being called and progress ("Complete requirements sheet · Item 4: material"), streaming replies.
