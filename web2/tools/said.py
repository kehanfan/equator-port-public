# -*- coding: utf-8 -*-
# Pull the lines the user typed themselves out of today's session logs (no tool results, system notes or messages relayed from other sessions)
import json, os, sys, glob, re, datetime
D = '~/.claude/projects/-Users-user-Equator-Website-Design/'
since = datetime.datetime(2026, 12, 1, 0, 0).timestamp()
out = []
for f in sorted(glob.glob(D + '*.jsonl'), key=os.path.getmtime):
    if os.path.getmtime(f) < since: continue
    sid = os.path.basename(f)[:8]
    msgs = []
    with open(f, encoding='utf-8', errors='replace') as fh:
        for line in fh:
            if '"type":"user"' not in line[:400] and '"type": "user"' not in line[:400]: continue
            try: d = json.loads(line)
            except Exception: continue
            if d.get('type') != 'user' or d.get('isMeta') or d.get('isSidechain'): continue
            c = (d.get('message') or {}).get('content')
            texts = []
            if isinstance(c, str): texts = [c]
            elif isinstance(c, list):
                if any(isinstance(x, dict) and x.get('type') == 'tool_result' for x in c): continue
                texts = [x.get('text', '') for x in c if isinstance(x, dict) and x.get('type') == 'text']
            t = '\n'.join(texts).strip()
            t = re.sub(r'<system-reminder>.*?</system-reminder>', '', t, flags=re.S).strip()
            if not t or t.startswith('<cross-session-message') or t.startswith('<local-command') or t.startswith('<command-') or t.startswith('This session is being continued') or t.startswith('[SYSTEM') or t.startswith('<task-notification') or t.startswith('<side-sessions-event') or t.startswith('Caveat:'): continue
            if 'cross-session-message' in t[:200] or 'Another Claude session sent a message' in t[:80]: continue
            ts = d.get('timestamp', '')
            if ts < '2026-12-01': continue
            msgs.append((ts[5:16], t))
    if msgs: out.append((sid, msgs))
kw = re.compile(sys.argv[1]) if len(sys.argv) > 1 else None
for sid, msgs in out:
    eq = sum(1 for _, t in msgs if re.search(r'equator|agent|A2A|landing|RFQ|inquir|factor|brief|escrow|sign.?in|sign.?up', t, re.I))
    print(f'\n##### {sid}  ({len(msgs)} msgs, equator-ish {eq})  first: {msgs[0][1][:60]!r}')
    if kw and not kw.search(sid): continue
    if eq < 2 and not kw: continue
    for ts, t in msgs:
        print(f'[{ts}] {t[:700]}')
