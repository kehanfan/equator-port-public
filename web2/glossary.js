// Glossary: jargon on the page (chat, brief, negotiation, decision cards, orders) gets a dotted underline;
// a tap shows a one- or two-line plain explanation, and "All terms" opens the full list.

// [display name, aliases to match (regex fragments), group, explanation]
const G = [
  ["STL","STL","Files","The most common 3D file format — shape only, no colour. Any 3D printer or factory CAD tool opens it."],
  ["OBJ","OBJ","Files","Another universal 3D format; can carry colour textures. Common for passing models between design tools."],
  ["GLB","GLB|glTF","Files","A 3D file with colour and materials that you can spin in a browser or phone. Good for viewing, not for tooling."],
  ["STEP","STEP|STP","Files","Precise engineering 3D format (exact dimensions and surfaces). Needed for injection moulds and CNC; usually drawn by a mechanical engineer."],
  ["PSD","PSD","Files","A layered Photoshop image. The platform converts it to a normal image before reading it."],
  ["Turnaround","turnaround|orthographic views|three-view","Design","Front, side and back (sometimes top) views side by side, without perspective. Factories model from it."],
  ["Render","render|rendering","Design","A photo-like picture of the product used to settle the look and colours — an illustration, not a real photo."],
  ["Blank model","blank model|white model|grey model","Design","An unpainted sample (often 3D-printed) to check shape, size and feel before colour."],
  ["Prototype sample","prototype sample|hand sample|appearance prototype","Design","A few pre-production prototypes (3D print or CNC) to check look and structure without a mould."],
  ["Part split","part split|parting|split into parts","Design","Splitting a shape into separate parts made individually and assembled (e.g. head, body, base) for moulding, painting and strength."],
  ["Exploded view","exploded view|exploded diagram","Design","An image with the parts pulled apart along a line, showing each part and how they fit."],
  ["Spec sheet","spec sheet|tech pack|Tech Pack|PRD","Design","A document stating size, materials, colours, process, packaging and QC; factories quote and sample from it."],
  ["DFM","DFM","Design","Design for Manufacturing review: can this be mass-produced (wall thickness, draft, weak points)? Usually done by an engineer."],
  ["BOM","BOM","Design","Bill of materials: every part and material, with quantities, needed to make the product."],
  ["Pantone","Pantone|colour code|color code","Design","A global colour numbering system so the factory mixes exactly your colour."],
  ["Tolerance","tolerance","Design","Allowed size deviation, e.g. 200 ±1 mm means 199–201 mm passes."],
  ["Tooling","tooling|mould|mold|injection moulding|injection molding","Production","Making a steel/aluminium mould for mass injection or die casting. High one-time cost, low unit cost afterwards."],
  ["NRE","NRE","Production","One-time development cost (moulds, jigs, engineering) that does not depend on quantity."],
  ["Silicone mould","silicone mould|silicone mold|resin casting","Production","Silicone moulds copied from a master, then filled with resin — good for tens to hundreds of pieces (common for figures)."],
  ["Sample","Sample","Production","The factory makes one or two samples to your spec first; mass production starts after you approve."],
  ["Pre-production sample","pre-production sample|PP sample","Production","The last sample made with production materials and process; mass production starts only after you approve it."],
  ["Bulk","Bulk","Production","The actual mass-production order (as opposed to samples)."],
  ["MOQ","MOQ|MOQ","Production","Minimum order quantity: the fewest units the factory will make in one order."],
  ["Lead time","Lead time","Production","Days from order (or sample approval) until goods are ready to ship."],
  ["OEM / ODM","OEM|ODM","Production","OEM: made to your design with your brand. ODM: the factory’s existing design, adapted and branded for you."],
  ["Escrow","Escrow","Money","Money is held by the platform (a licensed provider in production) and paid out only when you confirm each milestone."],
  ["Deposit / balance","deposit|balance payment","Money","Pay part up front (deposit) to start, the rest (balance) after it is done and checked."],
  ["FOB","FOB","Trade terms","The factory gets the goods onto the ship at the Chinese port; freight, insurance and risk after that are yours."],
  ["EXW","EXW","Trade terms","Delivered at the factory door; all transport and formalities after that are yours."],
  ["CIF","CIF","Trade terms","The seller pays freight and insurance to your port; everything after arrival is yours."],
  ["DDP","DDP","Trade terms","The seller delivers to your door with import duties paid."],
  ["T/T","T/T","Money","Bank wire transfer."],
  ["VAT invoice","VAT invoice|VAT special invoice|tax invoice","Money","Chinese VAT invoices: a special invoice lets companies reclaim VAT, an ordinary one does not. VAT-incl. price = net × 1.13."],
  ["AQL","AQL","Quality","Sampling standard: how many units to inspect for a batch size and how many defects are allowed. AQL 2.5 is common."],
  ["Inspection","Inspection","Quality","A third party checks finished goods at the factory before shipping and issues a report for you."],
  ["Factory audit","Factory audit","Quality","A third party audits the factory’s licences, capacity, management and social compliance."],
  ["Bill of lading","bill of lading|B/L|waybill","Logistics","The shipping document issued once goods are on board; needed to collect them and proves they shipped."],
  ["HS code","HS code|HTS","Logistics","The customs classification number; it decides import duty and required certificates."],
  ["CPC / CPSIA","CPC|CPSIA","Compliance","US children’s product safety rules: testing, a CPC certificate and tracking labels."],
  ["ASTM F963","ASTM F963","Compliance","US toy safety standard (mechanical, flammability, heavy metals, etc.)."],
  ["EN71","EN71|EN 71","Compliance","EU toy safety standard, required (with the CE mark) to sell toys in Europe."],
  ["CE / FCC","CE|FCC|RoHS|REACH|UKCA","Compliance","Market-access marks and chemical rules: CE (EU), UKCA (UK), FCC (US electronics), RoHS/REACH (hazardous substances)."],
  ["Resin / PU / PVC","resin|PVC","Files","Common figure materials: resin (hard, detailed, small runs), PU (cast polyurethane), PVC (softer, for moulded mass runs)."],
  ["Readiness","readiness","Platform","How complete your brief is (0–100): 30 for a rough estimate, 70 for formal quotes, 85 for samples, 95 for mass production."],
  ["Finalize","finalize|finalized|final version","Platform","You have ticked every item and locked the brief as a version (v1, v2…). Formal quotes use only the signed-off version; changing an item needs a new sign-off."],
  ["Rough check","rough check|rough quote","Platform","Asking for a price range before the brief is complete. Not a formal quote — factories answer fast, but the range is wide."],
  ["Formal RFQ","Formal RFQ|RFQ","Platform","A complete request based on the signed-off brief; factories reply with a quote you can sign (unit price, lead time, payment, samples)."],
  ["Inquiry pack","inquiry pack|RFQ pack","Platform","The platform bundles your brief, approved images, 3D and spec sheet for the factory, so they don’t have to read the chat. Your budget and target price are never included."],
  ["Draft","AI draft|this draft|previous draft","Platform","Images, 3D models and spec sheets from your agent are drafts until you tap “Use this”; only then are they added and shown to factories."],
  ["Turnkey factory","turnkey|main factory","Platform","One main factory covers labour and materials — it buys the fabric, parts and packaging, and you sign one contract with it. Most products are made this way."],
  ["Designated part","designated part|buys on your behalf","Platform","A part or material you specify by model (a battery cell, a fabric); the main factory buys it for you, so you don’t contract a separate supplier."],
  ["Solution house","solution house|design house","Platform","In electronics, a design house that provides the circuit board and firmware and brings a partner factory to build the finished unit — typical for small Shenzhen gadgets."],
  ["GK","GK","Design","Garage kit: small-run resin figures or statues, usually hand-cast and hand-painted — fine detail, small quantity, high unit price."],
  ["Master","master model|master sculpt","Design","The first physical piece (3D-printed or hand-sculpted); every copy is moulded from it. Fixing the prototype before making moulds saves money."],
  ["3D sculpting","ZBrush|3D sculpting|digital sculpting","Design","Sculpting a model on the computer like clay (usually ZBrush) — how figure faces and folds are made; exported as STL for printing."],
  ["UV","UV","Design","Two meanings: ① in 3D, UV mapping/textures wrap a colour image onto the model; ② in printing, UV coating makes chosen areas glossy."],
  ["EngineeringFiles","EngineeringFiles","Files","Files a factory can produce from directly: dimensioned 3D (STEP/STL), 2D drawings, part breakdown and tolerances."],
  ["3D printing","3D printing|3D print|SLA","Production","Building a model layer by layer. Resin printing (SLA) hardens liquid resin with light — very fine surfaces, the usual choice for figure prototypes; good for one to a few dozen pieces."],
  ["CNC","CNC","Production","A computer-controlled machine cuts the part out of a solid block — precise, good for metal parts and prototypes, no mould needed."],
  ["Painting","painting|spray painting|hand painting","Production","Applying colour: spray painting covers large areas, brush painting adds detail; “fine painting” means detailed hand work (eyes, textures on figures)."],
  ["Weathering","weathering|distressed finish","Production","Deliberately adding wear, weathering and grime so stone or metal looks old — common on statues and dioramas."],
  ["First article","first article|first piece","Production","The first piece off mass production; once you or an inspector approves it, the rest follow it."],
  ["Public / private mould","public mould|public mold|private mould|private mold","Production","Public mould: the factory’s existing mould — change colour or logo, cheap and fast. Private mould: a new mould made for your design, yours only, with a tooling fee."],
  ["PCBA","PCBA|PCB","Production","A circuit board with components mounted — the “brain” of an electronic product. Usually handled by the design house or the assembly factory."],
  ["EVT / DVT / PVT","EVT|DVT|PVT","Production","Three pre-production rounds for electronics: EVT tests function, DVT tests the design and certifications, PVT is a trial run on the production line."],
  ["Tiered price","tiered price|tiered pricing|price tiers","Money","The more you order, the lower the unit price — e.g. $6.80 at 300 pcs, $5.20 at 1,000."],
  ["Floor","Floor","Money","The lowest unit price a factory will accept — known only to its own agent; the platform blocks deals below it."],
  ["Sample fee","sample fee","Money","The fee for making samples; many factories credit it back when you place the main order."],
  ["Polystone","polystone","Files","Resin mixed with stone powder — heavier than pure resin with a stone feel; common for large statues."],
  ["PU / ABS / PP","PU|ABS|PP","Files","Common plastics: PU (polyurethane resin, used for cast figures), ABS (hard and tough, used for housings), PP (softer, chemical-resistant, used for food boxes and lids)."],
  ["304 / 316 stainless steel","304 stainless|316 stainless|SUS304|SUS316","Files","Food-grade stainless steel: 304 is standard; 316 resists corrosion (salt, acid) better and costs more. Cup liners are usually 304."],
  ["Fibreglass","fibreglass|fiberglass|FRP","Files","Fibreglass with resin — light and strong; used for large sculptures and mould shells."],
  ["Plating / anodizing","plating|electroplating|anodizing|anodised|anodized","Files","Surface finishes for metal: plating makes it shine (chrome, gold); anodising colours aluminium and makes it wear-resistant."],
  ["Screen / pad / laser printing","screen printing|screen print|pad printing|pad print|laser engraving|laser marking","Production","Ways to apply a logo: screen printing for flat areas with solid colour; pad printing for small curved areas; laser engraving burns it into the surface and never fades."],
  ["Hot stamping / lamination","hot stamping|foil stamping|lamination","Production","Packaging finishes: hot stamping presses on metallic foil (gold, silver); lamination adds a gloss or matt film that protects the print."],
  ["Embroidery","embroidery|embroidered","Production","Stitching a design or logo with thread — raised and wash-proof; common on plush and clothing; very small text won’t be legible."],
  ["Hang tag / care label","hang tag|care label","Packaging","Hang tags hang outside (brand, price, barcode); care labels are sewn inside (materials, washing, origin) and are mandatory in many countries; a header card is a hanging card pack for shelves."],
  ["Retail box / carton","retail box|colour box|color box|master carton|shipping carton","Packaging","A retail box holds one product (lid-and-base and book-style are premium styles); a shipping carton holds many units for transport."],
  ["Insert","insert|EVA|foam insert","Packaging","A soft insert cut to the product’s shape (EVA, PE foam, sponge) that keeps it from moving or getting knocked."],
  ["Shipping marks","shipping marks|carton marks","Packaging","The markings on a shipping carton — consignee, item, quantity, weight, carton number — so warehouses and customs can identify it."],
  ["Barcode (GTIN)","GTIN|EAN|UPC|barcode","Packaging","The product barcode number (EAN-13/UPC) needed for retail and marketplaces; it must be registered with GS1, not made up."],
  ["Freight","Freight","Logistics","Freight forwarder: books ship or air space, handles customs paperwork and arranges delivery to your destination."],
  ["Sea / air freight","sea freight|air freight|LCL|FCL","Logistics","Sea freight is cheap but slow (China to US West Coast ~3–5 weeks); air is fast but expensive. Small loads share a container (LCL), large ones take a full container (FCL)."],
  ["Export / import clearance","export declaration|customs clearance|customs","Logistics","Export declaration with Chinese customs, then import clearance at your end; missing documents get goods held."],
  ["Import duty","import duty|tariff|duties","Logistics","Tax charged on goods entering your country, by product type and value. Under DDP the seller pays it; under FOB/EXW you do."],
  ["Incoterm","Incoterm|Incoterm|Incoterms","Trade terms","International delivery rules (FOB, EXW, DDP…) that set where freight, insurance, duties and risk pass from seller to buyer."],
  ["3C","3C|CCC","Compliance","China Compulsory Certification — required to sell electrical and electronic goods in China; not needed for export only."],
  ["UN38.3","UN38.3|MSDS","Compliance","Lithium battery transport safety test and data sheet (UN38.3 report + MSDS); goods with batteries can’t ship or fly without them."],
  ["FDA / LFGB","FDA|LFGB","Compliance","Food-contact material rules: FDA (USA), LFGB (Germany/EU). Required for cups, tableware and food containers."],
  ["Prop 65","Prop 65","Compliance","California’s chemical warning law: products containing listed chemicals need a warning label to be sold there."],
  ["BSCI / SEDEX","BSCI|SEDEX","Compliance","Factory social-compliance audits (working hours, wages, safety) that big Western retailers often require."],
  ["ISO 9001","ISO9001|ISO 9001","Compliance","Quality management certification: the factory has a documented quality system — it doesn’t certify any specific product."],
  ["FSC","FSC","Compliance","Certification that paper or wood comes from responsibly managed forests; often asked for eco packaging."],
  ["IP licence","IP licence|IP license|licensed IP","Compliance","IP means someone else’s characters, brands or works (anime, games, films). Using them needs a licence, or factories refuse, customs seize and marketplaces delist. Original designs don’t need one."],
];

export const TERMS = G.map(([name, re, group, en]) => ({ name, re, group, en }));
export const explain = (t) => t.en;
export const findTerm = (s) => TERMS.find(t => t.name === s || new RegExp(`^(?:${t.re})$`, 'i').test(s));

// Whole-word matching (STL must not match STLX)
const parts = TERMS.flatMap(t => t.re.split('|').map(a => ({ a, t }))).sort((x, y) => y.a.length - x.a.length);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const RE = new RegExp(parts.map(({ a }) => /^[\x00-\x7f]+$/.test(a) ? `(?<![A-Za-z0-9])${esc(a)}(?![A-Za-z0-9])` : esc(a)).join('|'), 'gi');
const byAlias = new Map(parts.map(({ a, t }) => [a.toLowerCase(), t]));

const SCOPE = '.m .bd, .fr .v, .a2a .tx, .apv p, .rd, .qs .qt, .sum, .risk, .od .oh, .ms, .lst, .sup dd, .dc .dl';
// Underline terms in these places; each area (chat, board, decision cards, dialogs) marks a term only once, so the screen isn't covered in underlines
export function markTerms(root = document.body) {
  for (const area of root.querySelectorAll('#msgs, #pnl, #apvs, #modal, .land')) {
  const seen = new Set([...area.querySelectorAll('abbr.gl')].map(a => a.dataset.g));
  for (const box of area.querySelectorAll(SCOPE)) {
    if (box.closest('textarea, input, [contenteditable="true"]')) continue;
    const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
    for (const n of nodes) {
      if (n.parentElement.closest('abbr.gl, button, a, textarea, input, details.og > summary')) continue;
      const s = n.nodeValue; RE.lastIndex = 0;
      let m, last = 0, frag = null;
      while ((m = RE.exec(s))) {
        const t = byAlias.get(m[0].toLowerCase()); if (!t || seen.has(t.name)) continue;
        seen.add(t.name);
        frag ||= document.createDocumentFragment();
        frag.append(s.slice(last, m.index));
        const ab = document.createElement('abbr'); ab.className = 'gl'; ab.dataset.g = t.name; ab.textContent = m[0]; ab.tabIndex = 0;
        frag.append(ab); last = m.index + m[0].length;
      }
      if (frag) { frag.append(s.slice(last)); n.replaceWith(frag); }
    }
  }
  }
}
