#!/usr/bin/env python3
"""Turn the crawled HQChip brands (sim/hqchip/brands.jsonl) into simulated merchants for the test network: server/network-hqchip.json.

Same format as server/network.json; the other side's agent plays them:
  name      "<brand> (HQChip · simulated)"; category is components only (found when searching for components, not mixed in with finished-product factories)
  prices    HQChip list price (CNY incl. tax) -> minus 13% tax, converted to a USD export price (the platform checks floor prices in USD); the original price is kept in the spec
  floor     95% of the top tier price; negotiation limits: at most 3% off, payment before shipment, delivery in Shenzhen
  lead time 2 days for in-stock self-operated items; supplier channels use the domestic working days the API gives, x1.4 for calendar days
  brands without list prices are made too: empty catalog, and the rules say "no specific price, reply that the manufacturer must be asked", never invent prices
  at most 12 models per brand (priced and in-stock first)
Brand intros and category names come from the crawled (Chinese) pages: run tools/translate-data.mjs afterwards so the output is English.

  python3 tools/hqchip/build.py [--fx 6.6775]
"""
import gzip, json, os, re, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(ROOT, 'sim', 'hqchip', 'brands.jsonl')
OUT = os.path.join(ROOT, 'server', 'network-hqchip.json')
FX = float(sys.argv[sys.argv.index('--fx') + 1]) if '--fx' in sys.argv else 6.6775   # USD rate given by the HQChip API on 12-04
VAT = 1.13
COUNTRY = {'America': 'United States', 'USA': 'United States', 'Korea': 'South Korea', 'UK': 'United Kingdom', 'Czech': 'Czech Republic'}   # normalise the crawl's English country names

def usd(cny): return round(cny / VAT / FX, 4)
def short_of(name): return re.sub(r'\s+', ' ', name).strip()[:24] or 'Brand'

def sku_of(g, i):
    tiers = [[max(1, int(q)), usd(p)] for q, p in (g.get('tiers') or []) if p and p > 0]
    tiers = sorted({q: p for q, p in tiers}.items())
    spec = dict(list((g.get('attrs') or {}).items())[:6])
    if g.get('package'): spec['Packaging'] = g['package']
    if g.get('batch'): spec['Batch'] = g['batch']
    if g.get('tiers'): spec['HQChip list price'] = f"CNY {g['tiers'][0][1]:g} ({g['tiers'][0][0]}+, incl. tax)"
    if g.get('url'): spec['Link'] = g['url']
    if g.get('doc'): spec['Datasheet'] = g['doc']
    if g.get('src') == 'supplier':
        ld = g.get('lead_days') or [0, 0]; lead = max(3, round((ld[1] or ld[0] or 10) * 1.4))
    else:
        lead = 2 if (g.get('stock') or 0) > 0 else 21
    name = ' '.join(x for x in [g.get('cat') or g.get('cat2') or '', (g.get('desc') or '')[:60]] if x).strip() or g['model']
    return {'sku': str(g['model'])[:40], 'name': name, 'spec': spec, 'moq': int(g.get('moq') or 1), 'tiers': [[q, p] for q, p in tiers], 'lead_days': lead, 'currency': 'USD', 'certs': []}

def main():
    recs = {}
    src = open(SRC, encoding='utf8') if os.path.exists(SRC) else gzip.open(SRC + '.gz', 'rt', encoding='utf8')   # the repository only has the compressed file
    for l in src:
        try: r = json.loads(l); recs[r['id']] = r
        except Exception: pass
    out, priced = [], 0
    for bid, r in sorted(recs.items(), key=lambda kv: int(kv[0])):
        name = r.get('name') or re.sub('\u516c\u53f8\u4ecb\u7ecd.*$', '', r.get('title') or '').strip()   # page titles end in "company intro"
        if not name: continue
        goods = sorted(r.get('goods') or [], key=lambda g: (not g.get('tiers'), g.get('src') == 'supplier', -(g.get('stock') or 0)))[:12]
        cat = [sku_of(g, i) for i, g in enumerate(goods)]
        cat = [c for c in cat if c['sku']]
        has = [c for c in cat if c['tiers']]
        if has: priced += 1
        country = COUNTRY.get(r.get('origin') or '', r.get('origin') or '') or ('China' if '\u56fd\u4ea7' in (r.get('attr') or '') else '')   # attr says "domestic brand"
        cats = (r.get('cats') or [])[:5]
        intro = re.sub(r'\s+', ' ', r.get('intro') or '').strip()
        out.append({
            'slug': 'hq' + bid, 'kind': 'factory', 'name': f'{name} (HQChip · simulated)', 'short': short_of(name), 'city': 'Shenzhen', 'country': country, 'lang': 'en',
            'categories': ['components'], 'services': ['sample'],
            'profile': {
                'type': 'Electronic component brand (HQChip stock · simulated)', 'business': 'Electronic components' + (': ' + ', '.join(cats) if cats else ''),
                'intro': (intro[:260] + ('…' if len(intro) > 260 else '')) or f'{name}, {r.get("attr") or "component brand"}.',
                'certs': [], 'address': '', 'website': r.get('website') or '', 'brand_attr': r.get('attr') or '',
                'source': r.get('url'), 'crawled_at': r.get('crawled_at'),
                'catalog': cat,
                'floor': {c['sku']: round(c['tiers'][-1][1] * 0.95, 4) for c in has},
                'authority': {'discount_max_pct': 3, 'payment': ['Shipment upon payment', 'Payment terms negotiable (large orders)'], 'incoterms': ['Delivery in Shenzhen', 'EXW Shenzhen'], 'lead_min_days': 1,
                              'notes': ["Prices are from HQChip's public list prices (see crawled_at for the crawl date); negotiation is simulated", 'Ships in full packaging (SPQ); partial quantities quoted separately'] +
                                       ([] if has else ['No in-stock price listed in the catalog: do not quote a specific price, reply "need to ask the manufacturer / agent, will reply within 3 business days", never invent a price'])},
                'samples': {'free_per_model': 0, 'fee_per_model': 0, 'days': 2, 'logo_ok': False, 'notes': ['Components are sampled by MOQ; no standalone sampling']},
                'visits': None, 'accept_rough': True, 'min_score': 0,
                'persona': {'contact': {'name': 'In-stock sales (simulated)', 'title': 'Component sales', 'style': 'Brief, talks in model numbers and quantities'}, 'quirk': 'Models outside the price list need a stock check before quoting; no on-the-spot quotes',
                            'negotiation': 'Small batches at list price; a little off only for full packs or large orders', 'response_time': 'Fast during working hours',
                            'weaknesses': ['Not the manufacturer; lead time follows upstream supply', 'Models outside the catalog and custom parts are not available'] + ([] if has else ['No in-stock price listed in the catalog'])},
            },
        })
    json.dump(out, open(OUT, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    print(f'Made {len(out)} merchants ({priced} with list prices), written to {os.path.relpath(OUT, ROOT)}, {os.path.getsize(OUT) / 1e6:.1f} MB')

if __name__ == '__main__':
    main()
