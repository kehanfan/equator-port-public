#!/usr/bin/env python3
"""HQChip (hqchip.com) brand / company directory crawler. 12-04 the user asked to "crawl every merchant on this site and turn them into mockups".

HQChip is a self-operated in-stock components store; the "merchants" visible on the site are its brand directory (/gongsi.html, about 4,500 companies).
Each company page (/gongsi/<id>.html) has: brand name, website, international / domestic brand, brand intro,
and a SelfJson block (up to 24 self-operated in-stock models: tiered prices, stock, MOQ, packaging, parameters, datasheet).

Approach (complete, without burdening the site):
  1. Lists: all of /gongsi.html + each letter page (A-Z, #, SP) + the authorised-brand page; ids are the union.
  2. Company pages: fetched one by one and parsed on the fly; only parsed results are stored (one line per company, JSONL); raw pages are not kept (4,500 pages is about 1.4 GB).
  3. Brands with fewer than 3 self-operated models: also query the "supplier stock" endpoint the page itself calls (search*.hqchip.com/search/v3/single,
     a page calls it 14 times in a browser), first 3 channels only, at most 12 extra models per brand, marked src=supplier (lead time in the domestic working days the API gives).
  4. Rate limit: 3 concurrent requests, at least 0.45 s between any two requests globally (about 2 a second); back off and retry 4 times on 429 / 5xx.
  5. Resumable: ids already fetched are skipped; failures go to failed.txt and are retried on the next run.
robots.txt is empty (checked 2026-12-04), no disallowed paths. Only public pages, no login, no hammering of the API.

  python3 tools/hqchip/crawl.py            # everything (about 40-60 minutes)
  python3 tools/hqchip/crawl.py --limit 20 # try 20 first
Output: sim/hqchip/ids.json, brands.jsonl, failed.txt, crawl.log
The site is in Chinese: the labels matched on its pages are written as \\u escapes below.
"""
import html, json, os, re, sys, time, random, threading, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

BASE = 'https://www.hqchip.com'
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, '..', '..', 'sim', 'hqchip'))
os.makedirs(OUT, exist_ok=True)
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
WORKERS, GAP = 3, 0.45
LIMIT = int(sys.argv[sys.argv.index('--limit') + 1]) if '--limit' in sys.argv else 0

lock = threading.Lock()
last = [0.0]
def log(*a):
    line = time.strftime('%H:%M:%S ') + ' '.join(str(x) for x in a)
    print(line, flush=True)
    with open(os.path.join(OUT, 'crawl.log'), 'a', encoding='utf8') as f: f.write(line + '\n')

def get(url, tries=5, referer=None):
    for i in range(tries):
        with lock:   # global rate limit: at least GAP seconds between two requests
            wait = last[0] + GAP - time.time()
            if wait > 0: time.sleep(wait)
            last[0] = time.time()
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', 'Accept': 'application/json' if referer else 'text/html', **({'Referer': referer} if referer else {})})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode('utf8', 'ignore')
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
            back = (2 ** i) * (5 if e.code == 429 else 2) + random.random()
            log('HTTP', e.code, url, f'retry in {back:.0f}s')
            time.sleep(back)
        except Exception as e:
            back = (2 ** i) * 2 + random.random()
            log('error', type(e).__name__, url, f'retry in {back:.0f}s')
            time.sleep(back)
    raise RuntimeError('cannot fetch ' + url)

# ── 1. Company ids ──
def list_ids():
    pages = ['/gongsi.html', '/gongsi.html?auth=licensedbrand'] + [f'/gongsi.html?letter={c}' for c in list('ABCDEFGHIJKLMNOPQRSTUVWXYZ') + ['%23', 'SP']]
    ids, names = set(), {}
    for p in pages:
        t = get(BASE + p) or ''
        found = re.findall(r'href="/gongsi/(\d+)\.html"[^>]*>(.*?)</a>', t, re.S)
        for i, n in found:
            ids.add(i)
            n = re.sub(r'<[^>]+>|\s+', ' ', html.unescape(n)).strip()
            if n and i not in names: names[i] = n
        log('list', p, len(set(i for i, _ in found)), 'total', len(ids))
    ids = sorted(ids, key=int)
    json.dump({'ids': ids, 'names': names, 'at': time.strftime('%Y-%m-%d %H:%M')}, open(os.path.join(OUT, 'ids.json'), 'w', encoding='utf8'), ensure_ascii=False)
    return ids

# ── 2. Company page parsing ──
def text_of(s, cls):
    m = re.search(r'class="%s"[^>]*>(.*?)</(?:div|p|span|a)>' % re.escape(cls), s, re.S)
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', html.unescape(m.group(1)))).strip() if m else ''

def parse(bid, s):
    out = {'id': bid, 'url': f'{BASE}/gongsi/{bid}.html', 'title': (re.search(r'<title>(.*?)</title>', s, re.S) or [None, ''])[1].strip()}
    out['name'] = text_of(s, 'brand_name')
    out['website'] = re.sub('^\u54c1\u724c\u7f51\u5740[:\uff1a]\\s*', '', text_of(s, 'brand_url'))   # "brand website:" label
    out['attr'] = text_of(s, 'brand_attr_text')
    m = re.search(r'class="introduce_info"[^>]*>(.*?)</div>', s, re.S)
    out['intro'] = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', html.unescape(m.group(1)))).strip()[:1500] if m else ''
    goods = []
    j = s.find('var $urls = ')
    if j >= 0:
        try: out['_urls'] = json.JSONDecoder().raw_decode(s[j + len('var $urls = '):])[0][:3]
        except Exception: out['_urls'] = []
    i = s.find('SelfJson : ')
    if i >= 0:
        try:
            obj, _ = json.JSONDecoder().raw_decode(s[i + len('SelfJson : '):])
            pb = (obj.get('PB') or [{}])[0]
            out['count'] = int(pb.get('count') or 0)
            for g in obj.get('PD') or []:
                tiers = [[int(t[0]), round(float(t[1]), 5)] for t in (g.get('TieredPrice') or g.get('Tiered') or []) if len(t) > 1 and t[1]]
                stock = (g.get('Stock') or ['0'])[0]
                attrs = {k: v for k, v in (g.get('attr') or {}).items() if v and v != '-'}
                goods.append({'model': g.get('ModelName') or g.get('goods_name'), 'goods_id': g.get('GoodsId') or g.get('goods_id'), 'desc': g.get('Desc') or g.get('goods_desc') or '',
                              'cat': g.get('cat_name1') or g.get('cat_name') or '', 'cat2': g.get('cat_name2') or '', 'attrs': attrs, 'tiers': tiers,
                              'stock': int(re.sub(r'\D', '', str(stock)) or 0), 'moq': int(g.get('min_buynum') or 1), 'spq': g.get('SPQ') or '', 'package': g.get('package') or '',
                              'batch': g.get('batch_number') or '', 'ship': g.get('CDT') or '', 'doc': ('https:' + g['DocUrl']) if str(g.get('DocUrl') or '').startswith('//') else (g.get('DocUrl') or ''),
                              'url': g.get('ModelNameUrl') or '', 'brand_attr': g.get('brand_attr') or ''})
        except Exception as e:
            out['parse_error'] = str(e)[:120]
    out['goods'] = goods
    # Country of origin: the most common "country of origin" in the product parameters
    ORIGIN = '\u539f\u4ea7\u56fd\u5bb6'   # "country of origin" parameter on the page
    cs = [g['attrs'].get(ORIGIN) for g in goods if g['attrs'].get(ORIGIN)]
    out['origin'] = max(set(cs), key=cs.count) if cs else ''
    cats = {}
    for g in goods:
        k = g['cat2'] or g['cat']
        if k: cats[k] = cats.get(k, 0) + 1
    out['cats'] = sorted(cats, key=lambda k: -cats[k])
    out['crawled_at'] = time.strftime('%Y-%m-%d %H:%M')
    return out

def main():
    idf = os.path.join(OUT, 'ids.json')
    ids = json.load(open(idf, encoding='utf8'))['ids'] if os.path.exists(idf) and '--relist' not in sys.argv else list_ids()
    bf = os.path.join(OUT, 'brands.jsonl')
    done = set()
    if os.path.exists(bf):
        for l in open(bf, encoding='utf8'):
            try: done.add(json.loads(l)['id'])
            except Exception: pass
    todo = [i for i in ids if i not in done]
    if LIMIT: todo = todo[:LIMIT]
    log(f'{len(ids)} companies, {len(done)} fetched already, fetching {len(todo)} now')
    failed, n, t0 = [], [0], time.time()
    def one(bid):
        try:
            s = get(f'{BASE}/gongsi/{bid}.html')
            if s is None: return ('404', bid)
            rec = parse(bid, s)
            urls = rec.pop('_urls', []) or []
            if len(rec['goods']) < 3 and urls:
                seen = {g['model'] for g in rec['goods']}
                for u in urls:
                    if len(rec['goods']) >= 15: break
                    try: d = json.loads(get(u, tries=3, referer=rec['url']) or '{}')
                    except Exception: continue
                    for g in ((d.get('result') or {}).get('purchasingList') or []):
                        m = g.get('modelName')
                        if not m or m in seen: continue
                        tiers = [[int(t[0]), round(float(t[3] or t[1]), 5)] for t in (g.get('tiered') or []) if len(t) > 3 and (t[3] or t[1])]
                        dl = g.get('delivery') or {}
                        rec['goods'].append({'model': m, 'goods_id': g.get('goodsId'), 'desc': g.get('desc') or '', 'cat': '', 'cat2': '', 'attrs': {}, 'tiers': tiers,
                                             'stock': int((g.get('stock') or [0])[0] or 0), 'moq': int((g.get('stock') or [0, 1])[1] or 1) if len(g.get('stock') or []) > 1 else 1,
                                             'spq': '', 'package': '', 'batch': g.get('batchNumber') or '', 'ship': ' '.join(x for x in (g.get('deliveryDate') or []) if x and not x.endswith('\uff1a')),
                                             'lead_days': [dl.get('minCn') or 0, dl.get('maxCn') or 0], 'doc': g.get('docUrl') or '', 'url': g.get('modelNameUrl') or '', 'src': 'supplier', 'channel': g.get('supplierMark') or ''})
                        seen.add(m)
                        if len(rec['goods']) >= 15: break
            with lock:
                with open(bf, 'a', encoding='utf8') as f: f.write(json.dumps(rec, ensure_ascii=False) + '\n')
                n[0] += 1
                if n[0] % 50 == 0: log(f'progress {n[0]}/{len(todo)}, {(time.time() - t0) / 60:.1f} min, latest: {rec["name"]} ({len(rec["goods"])} models)')
            return ('ok', bid)
        except Exception as e:
            return ('fail', bid + ' ' + str(e)[:80])
    with ThreadPoolExecutor(WORKERS) as ex:
        for st, x in ex.map(one, todo):
            if st != 'ok': failed.append(f'{st} {x}')
    open(os.path.join(OUT, 'failed.txt'), 'w', encoding='utf8').write('\n'.join(failed))
    log(f'done: {n[0]} companies fetched, {len(failed)} failed, {(time.time() - t0) / 60:.1f} min')

if __name__ == '__main__':
    main()
