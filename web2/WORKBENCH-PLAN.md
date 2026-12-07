# Equator Port Workbench Plan

2026-12-04 · Written after research. Logic first, details later.

> **Where we are now (on 12-04)**: After reading the plan, the user said "just build it and embed it in the product," and said about Genpire and similar companies, "research clearly how they do it, but ours needs to be way more simpler," "Simpler, but more efficient." So the first version is simpler than this plan:
> **One image + one parts list + one button** (`/p/:id/bench`). Each cell has only two states (filled / blank = factory decides). There is no "three lines" or "three-state cell-by-cell confirmation"; after exporting the drawing pack, click "use this" on the spot.
> Already live. How it was built and what was skipped is in the "Workbench" section of `web2/README.md`. The plan below remains the basis for the next steps (category packs, follow-up loop, expert drawing review).

## One-page Summary

- **What we are building**: Turn any idea into a package that lets a factory quote and prototype without coming back with questions.
- **Core design**: One record, two faces. The record is a parts tree; both the human-facing image and the factory-facing drawing pack come from this record.
- **Generality comes from three layers**: an unchanging core, category packs added one by one, and on-the-fly generation for unseen categories followed by human confirmation.
- **Usable by anyone through three things**: choose a route first (existing product / modified product / brand new), every cell can say "don't know," and questions only go as deep as the next step requires.
- **Gets more complete with use**: Every factory follow-up question means a missing cell in the pack. Fill it, and the next person won't be asked again.

---

## Part 1 · Logic

### 1. The Problem to Solve

The user has something in mind. The factory needs a package it can quote from and build from. Today, that translation in the middle depends on an expert going back and forth with dozens of questions. The workbench handles that translation.

**There is only one test: how many rounds of follow-up questions the factory asks after receiving the package.** If it can quote in the first round, we got it right.

### 2. What the Research Found, and How It Changed the Plan

| Finding | What the plan does because of it |
|---|---|
| Every industry already has a fixed set of factory-readable documents. In apparel it is the tech pack: style sketch, bill of materials, size chart with tolerances, construction method, colorways, labels, packaging. In hardware it is the quote package: one 2D drawing plus one 3D model per custom part, bill of materials, tolerances, surface finish, quantities by stage, first-article inspection | Don't invent a new format. **Use our own core, but output in the industry's existing formats**, so the factory sees something it recognizes |
| A furniture factory said in their own words: missing information must be written down and clarified, **never silently guessed**; colors and hardware must be **named or sampled**—if you write "pull-out pants rack," the factory will use the one it usually buys | Two rules: undecided cells are listed separately on a "please fill in, factory" sheet; every cell should use a **reference** whenever possible (color code, material grade, model number, standard number, location on the drawing), not adjectives |
| Factory quotes and sealed samples are tied to **version numbers**. Version mismatch is a common cause of prototype rework | Every change to the drawing pack creates a new version, with a note on what changed in that version; the factory's quote records which version it is for |
| AI-generated editable engineering models are reliable only for simple parts today; tolerances and geometric dimensioning still require a person | **Depth only goes as far as "enough to quote, enough to prototype."** Tooling drawings are left to the factory's engineers |
| Several 2026 papers cover AI automatically splitting 3D models into parts, but no mature off-the-shelf service was found | The first version edits by pointing **on the image** (numbered points; section 01 on the homepage is already done). The record structure is designed first, so part-aware 3D can be dropped in later |
| Someone already offers "sketch → tech pack → connect with suppliers" (Genpire). It says it mainly handles soft goods like apparel, shoes, bags, and toys; complex products with moving parts are future work, and generated output still needs human review | What it doesn't do is exactly what we are building: **hardware and complex products** (through the parts tree and reference routes), **an agent on the factory side that reads and asks on the spot**, and **contracting and settlement connected downstream** |
| The other category is fully manual: designers plus a factory network, charged by project milestone (Gembah) | Experts are valuable, but every order shouldn't start from scratch. **What they correct should be retained and turned into rules** |

### 3. Core Design: One Record, Two Faces

This is how the product works today: the request form is a flat table, parts only appear in the spec-sheet PDF written by AI, and the user can only say "use this" or "change it."
Turn the workbench upside down:

- **Records are the single source of truth.** It is a parts tree, and each part has a fixed set of fields.
- **The face for people to see**: renderings, three-view drawings, exploded views, 3D. The number on each drawing corresponds to a part.
- **The face for the factory to read**: drawing package. It is only a printout of the record, not a separately written document.
- **The way to sync is versions, not pretending to be real-time.** Each drawing records which version it was drawn from. When the record changes, affected drawings are marked "Outdated," stating what differs (for example, "Two changes: color and height"), and are only redrawn when the user clicks. Redrawing costs money and time and should not happen secretly.
- **When drawings and numbers do not match, the numbers prevail.** Every drawing states this sentence. AI-drawn images are not to scale.

### 4. Three layers to make it universal

**Layer 1 · Core, unchanged across categories**

| The whole item answers seven questions | Each part answers six fields |
|---|---|
| What it is, what it is used for | Material |
| Which route to take (existing model / modified model / brand-new) | Process |
| Packaging and labeling | Surface (color, treatment) |
| Standards and certifications to pass | Key dimensions and tolerances |
| Quantity, target price, lead time, delivery destination | How it connects with other parts |
| How to determine acceptance | Indicators this part must meet |
| Which parts it consists of (parts tree) | |

**Layer 2 · Category packages, added one package at a time**

Each category defines only four things: the options available for each field, default values, what to check, and what the drawing package looks like. The product already has ten category playbooks (electronics and small home appliances, plush toys, apparel and merchandise, furniture, insulated bottles and water cups, printing and packaging, plastic hardware and daily hard goods, figurines and crafts, cosmetics and personal care, others), and they are the foundation for category packages.

**Layer 3 · Unseen categories**

AI breaks down the parts tree and the fields to ask on the spot, marks them as "AI decomposed," and the user or an expert confirms them. After several orders of the same type, they are solidified into an official package.

### 5. Three things to make it usable by anyone

1. **Choose the route first.** Most people want an existing model with private labeling or a modified model. On this route, the factory already has the foundation, and the user only needs to say **which fields were changed**. Only brand-new design requires filling out the full parts tree.
2. **Three ways to fill in each field.** I know · You suggest (AI provides one, with reasons, waiting for confirmation) · Leave it to the factory (goes into the "Please factory to fill in" sheet).
3. **Only ask to the depth needed for the next step.** Three lines: enough for inquiry → enough for sampling → enough for ordering. Each category package specifies which fields must be finalized at each line. The workbench always tells the user only one thing: **how many fields are still missing before the next step**.

Item 3 solves a problem seen in actual use: on a 45-item requirement sheet, users clicked "Confirm all" 10 times in 16 seconds and passed it, making confirmation a formality. After dividing into three lines, they only need to seriously finalize those few fields at the moment.

### 6. Humans in the loop: what each of the three roles manages
| Who | Manages what | How it works on the workbench |
|---|---|---|
| The user | What it looks like, how much it costs, whether to proceed | Revise by pointing at the image; tick each cell; nothing is sent externally until clicked |
| Experts (engineers, pattern makers, merchandisers) | Whether the product can be made, which cells are filled incorrectly | Comment on parts, edit cells, and changes are recorded under their name; changes take effect only after user approval |
| Factory | The cells marked “Please ask the factory to fill in”; suggestions on production methods | Fill in cells; submit “Suggest changing to… because…”; takes effect only after user approval |

Changes made by experts can be turned into a rule, for example, “Plush toys with hard eyes must include a pull test.” Once reviewed, it goes into the category pack and is automatically applied to future orders of the same type.

### 7. Follow-up loop: How it becomes more complete over time

1. The factory (or its agent) asks something not covered in the drawing pack.
2. The platform records this question as a gap and links it to the corresponding part and cell.
3. The answer is filled back into the record, with the source marked “Asked by the factory.”
4. When the same question appears several times in the same category, the platform proposes adding that cell as a required field in the category pack; it is added only after review.

This means there is no need to design every category completely at the start. Begin with a general version, then refine it through real inquiries.

### 8. Boundaries

- Scope ends at prototyping. Mold-opening drawings, circuit board routing, and pattern grading are left to factories and professionals.
- No regulated products: medical devices, vehicle safety parts, and similar categories.
- No counterfeit brands. It is okay to say “the Plaud type,” but not to copy another brand.

---

## Part 2 · Details

### 9. What the workbench looks like

One screen, four blocks. On mobile, they stack from top to bottom:

| Block | Contents | Actions |
|---|---|---|
| Left · View | Renderings, three-view drawings, exploded views, 3D, with several tabs | Click a number on the image to select a part; drag a dimension line on the three-view drawing and enter a value; click anywhere to leave a comment |
| Right · Define | Part tree; the selected part expands into six cells | For each cell, choose “I know / You suggest / Let the factory decide”; tick it; view the source and reason for that cell |
| Top · Progress | Progress along three lines: ready for inquiry → ready for prototyping → ready for order | Click “3 cells remaining” to jump directly to those cells |
| Bottom · Talk | Conversation with the agent | Say something, and it updates the record; the changed cells are highlighted immediately |

Two established rules remain unchanged: AI-generated images are shown to the user first and count only after confirmation; nothing is sent to the factory until the user clicks.
### 10. The package for the factory

Each package includes:

1. Cover: product name, version number, date, and changes in this version.
2. Appearance drawings with part numbers.
3. Dimension drawings, with tolerances on key dimensions, stating "drawings are not to scale; dimensions govern."
4. Parts list: number, name, quantity, material, process, finish.
5. Color and material chart: every area with a color code or material grade.
6. Packaging and labeling.
7. Required tests and certifications.
8. Acceptance criteria.
9. **To be filled by the factory**: fields left for the factory to decide, listed one by one.
10. **Not yet decided**: items the user has not decided, with who will decide them.

In plain English, using factory terms. Also attach a machine-readable data file for the agent on the factory side.

Categories differ in items 3 and 4:

| Category | Dimension drawings | Extra items in parts list |
|---|---|---|
| Apparel | Style drawing + size chart (measurement method, tolerances, each size) | Fabric, trims, stitching method, label placement |
| Furniture | Three-view drawing + cross-sections | Panels, hardware list (down to specific model), paint and gloss level, assembly method |
| Hardware | External three-view drawing + exploded view | Enclosure, mainboard, battery, etc.; for off-the-shelf designs, state which base model is used and what was changed |
| Plush toys | Front/back/side views + dimensions of each part | Fabric color swatches, stuffing, embroidery artwork, hard small parts |

### 11. Which three categories to do first

Pick the three that differ most, and run them through the same core:

| Category | Why pick it | What it tests about the core |
|---|---|---|
| AI hardware · modified off-the-shelf model | The homepage is already telling this story | The "which fields were changed" path; electronic components, certifications |
| Furniture | Specifically requested by the user; dimensions, materials, and hardware all need to be named | Dimension lines, fill-by-reference, assembly/disassembly |
| Plush toys | Has already actually reached dual sign-off | How to break soft goods into parts; colors relying on swatches |

None of the three requires changing the core; it is generic. If any one requires a change, that means the core is still missing something.

### 12. What exists now, and what needs to change
| What exists now | Where | What to change it to |
|---|---|---|
| Requirement form: fixed items, fixed format, each item has a source, AI guesses with reasons, humans check boxes | `server/fields.js` | Keep it, turn it into "seven things about the whole item"; add a parts tree |
| Ten category playbooks: routes, specs to ask, where the look comes from | `server/skills/` | Turn into category packs: add required fields for each route, check items, drawing pack format |
| Spec sheet: AI writes content, platform lays out PDF; content already includes dimensions, materials, colors, parts, process, what is missing and who fills it in | `server/studio.js` | Reverse it: the parts list is a record editable cell by cell, and the PDF is its printout; add version number and "please have the factory fill in" |
| Renderings, three-view drawings, exploded views, 3D | `server/studio.js`, `server/mesh.js` | Each image records which version it was drawn from; add numbers and dimension lines to images |
| Numbers on images correspond one-to-one with parts | Homepage section 01, `web2/src/landing.js` | Move into the workspace and make editable |
| Inquiry readiness, four gates | Project page | Turn into three lines: ready to inquire / ready to prototype / ready to order |
| Inquiry Room 14 items aligned one by one, terms published as versions | `server/deal.js` | Factory follow-up questions are linked back to parts and cells; quotes record the drawing pack version |
| Find a real person | Service desk | Add "have an industry expert review it": comments, cell edits, rule proposals |

### 13. Build order

| Step | What to do | Definition of done |
|---|---|---|
| 1 | Core + workspace UI + one category (AI hardware reference-design modification) | Enter the workspace from "make it like this" on the homepage, edit three cells, and produce a drawing pack with a version number |
| 2 | Connect the same core to furniture and plush toys | All three categories work without changing the core |
| 3 | Follow-up question loop + three lines | Every follow-up question from the factory agent is linked to a cell; the number of follow-up rounds per order is visible |
| 4 | Industry expert review + rules added to category packs | One expert change becomes a rule and is automatically applied to the next order |
| 5 | Generate unseen categories on the spot | Name any item outside the ten categories, and the system can break it into a parts tree and move it to inquiry |

Suggested split between the two sessions: the workspace lives in the project page, with data and drawing packs owned by the A2A session; the point-and-edit-on-image part (numbers, dimension lines, 3D viewing) is owned by the WebGL session, moving the homepage code over directly.

### 14. How to know it is done right

| What to measure | Now | Target |
|---|---|---|
| After an order is sent out, how many rounds of factory follow-up questions | Not measured | Start measuring at step 3; quote available in the first round |
| How many questions users must answer before they can inquire | Two real runs: 4 rounds / 10 questions, 5 rounds / 11 questions | Within 5 questions for the modification route |
| For the same item, difference in follow-up questions between sending chat to the factory and sending a drawing pack to the factory | Not compared | Send both to several real factories once each and count |

The third row matters most, and only you can arrange it: several real factories are needed.

### 15. Uncertainties and what I need from you

- **I have not seen your field research.** How factories actually read materials and what they most often ask about should be based on what you saw. Send me notes or photos, and I will revise this plan against them.
- **Most competitor claims come from their own websites** and have not been independently verified.
- **Lead times and MOQs for watches and furniture** come from online purchasing guides and are fairly rough.
- **AI-generated images not matching the numbers** will definitely happen. The approach in this plan is to treat numbers as authoritative and mark images with versions; whether to add another automatic check should be decided after step 1.
---

## Sources

- [Shopify · How to create a tech pack](https://www.shopify.com/blog/how-to-create-a-tech-pack)
- [Makers Row · What is a Tech Pack? (2026)](https://makersrow.com/blog/what-is-a-tech/)
- [Fictiv · Preparing your request for quote package](https://www.fictiv.com/articles/preparing-your-request-for-quote-package)
- [PCBCart · RFQ checklist](https://www.pcbcart.com/article/content/rfq-checklist-hmlv-pcba-quote)
- [NewBuyingAgent · What a Chinese furniture manufacturer needs to quote](https://www.newbuyingagent.com/resources/what-a-chinese-furniture-manufacturer-needs-to-quote)
- [ChiuChiu · Shop drawings for custom furniture](https://chiuchiufurniture.com/blogs/chiu-blog/from-design-intent-to-production-ready-furniture)
- [ExamineChina · Golden sample in China](https://www.examinechina.com/golden-sample-in-china/)
- [QualityInspection.org · Pre-production: describing what you want](https://qualityinspection.org/pre-production-requirements_china/)
- [RapidDirect · Best 8 AI CAD tools 2026](https://www.rapiddirect.com/blog/best-ai-cad-tools-review/)
- [Superkind · The best AI tools for mechanical design and CAD in 2026](https://superkind.ai/blog/ai-cad-tools)
- [Seg3DParts · arXiv 2609.36918](https://arxiv.org/abs/2609.36918)
- [Genpire · AI tech pack platform](https://www.genpire.com/ai-techpack-platform)
- [The AI Way · Genpire review](https://theaiway.net/products/genpire/)
- [Gembah · How Gembah works](https://gembah.com/how-gembah-works/)
