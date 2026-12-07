#!/usr/bin/env python3
# check at a glance while running: where each project stands (boss language / agent reply language / first reply / blocked inquiries / how many in negotiation / Decision cards / Order / dropped)
#   python3 sim/live.py sim/.run-data-r2
import sqlite3, sys, json, re
db = sqlite3.connect(sys.argv[1] + '/agent.db')
def lang(t):
    t = t or ''
    if re.search(r'[\u0400-\u04ff]', t): return 'ru'
    if re.search(r'[\uac00-\ud7af]', t): return 'ko'
    if len(re.findall(r'[\u4e00-\u9fff]', t)) > len(re.findall(r'[A-Za-z]', t)) / 3: return 'zh'
    return 'lat'
rows = db.execute("select id, substr(title,1,26), lang, category, busy, fails, created_at from projects order by created_at").fetchall()
for pid, title, plang, cat, busy, fails, created in rows:
    own = db.execute("select text, created_at from chat where project_id=? and role='owner' order by seq", (pid,)).fetchall()
    ag = db.execute("select text, created_at from chat where project_id=? and role='agent' order by seq", (pid,)).fetchall()
    fr = round((ag[0][1] - own[0][1]) / 1000) if ag and own else None
    langs = ''.join(sorted(set(lang(t) for t, _ in ag)))
    blocked = db.execute("select count(*) from trace where project_id=? and kind='error' and name='send_inquiry'", (pid,)).fetchone()[0]
    errs = db.execute("select count(*) from trace where project_id=? and kind='error'", (pid,)).fetchone()[0]
    th = db.execute("select count(*), sum(case when offer is not null and offer != 'null' then 1 else 0 end), sum(case when status='declined' then 1 else 0 end) from threads where project_id=?", (pid,)).fetchone()
    ap = db.execute("select count(*), sum(case when status='answered' then 1 else 0 end) from approvals where project_id=?", (pid,)).fetchone()
    od = db.execute("select count(*) from orders where project_id=?", (pid,)).fetchone()[0]
    asks = db.execute("select answered from projects where id=?", (pid,)).fetchone()[0]
    print(f"{pid} {title:<26} {plang or '-':>3} {cat:<12} first reply{str(fr)+'s' if fr is not None else '—':>6} reply{langs or '-':<5} boss{len(own):>2} agent{len(ag):>2} replied{len(json.loads(asks or '[]')):>2} block{blocked:>2} error{errs:>2} negotiate{th[0] or 0}/quote{th[1] or 0}/decline{th[2] or 0} stuck{ap[0]}/{ap[1] or 0} order{od} {'busy' if busy else ''}{' drop' + str(fails) if fails else ''}")
print(db.execute("select count(*), round(sum(prompt_tokens)/1e6,2), round(sum(completion_tokens)/1e6,3), sum(1-ok) from llm_log").fetchone(), 'call / input M / output M / failed')
