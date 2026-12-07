#!/usr/bin/env node
// Round 3 comparison: the same group of buyers, split into ‘with gate’ (new flow: checkbox, sign off, only sent after the boss approves, inquiry pack) and ‘without gate’ (old flow: agent sends it themselves).
//   node --no-warnings sim/compare.mjs [--data sim/.run-data-r3g] [--g r3g] [--n r3n]
// Read the simulated server’s database (grouped by the project’s sim_gate) and sim/runs/<tag>/*.json (the buyer-recorded blockers and rounds), and produce sim/runs/r3-compare.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const db = new DatabaseSync(path.resolve(arg('data', path.join(HERE, '.run-data-r3g')), 'agent.db'), { readOnly: true });
const J = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const cols = db.prepare(`PRAGMA table_info(llm_log)`).all().map(c => c.name);

function arm(tag) {
  const runs = fs.existsSync(path.join(HERE, 'runs', tag)) ? fs.readdirSync(path.join(HERE, 'runs', tag)).filter(f => f.endsWith('.json')).map(f => J(fs.readFileSync(path.join(HERE, 'runs', tag, f), 'utf8'), null)).filter(Boolean) : [];
  const out = { tag, buyers: runs.length, rows: [] };
  for (const r of runs) {
    const pid = r.project_id, p = db.prepare('SELECT * FROM projects WHERE id=?').get(pid);
    if (!p) continue;
    const threads = db.prepare('SELECT * FROM threads WHERE project_id=?').all(pid);
    let quoted = 0, declined = 0, firstQuote = null, rounds = [], readChars = [];
    for (const t of threads) {
      const ms = db.prepare('SELECT * FROM msgs WHERE thread_id=? ORDER BY seq').all(t.id).map(m => ({ ...m, payload: J(m.payload, null) }));
      if (t.status === 'declined') declined++;
      let n = 0;
      for (const m of ms) { if (m.sender === 'party') { n++; if (m.payload?.offer) { quoted++; rounds.push(n); if (!firstQuote || m.created_at < firstQuote) firstQuote = m.created_at; break; } } }
      // How many words the factory has to read each time (approximate context given to the other side by partyRespond): with an inquiry pack = pack + the latest 6 messages; without one = public brief + the latest 12 messages
      const pkg = ms.find(m => m.sender === 'buyer' && m.payload?.package)?.payload.package;
      const fields = J(p.fields, {});
      const brief = Object.values(fields).filter(f => !f.private && f.value).map(f => `${f.label}: ${f.value}`).join(';');
      readChars.push(pkg ? JSON.stringify(pkg).length + ms.slice(-6).reduce((s, m) => s + Math.min(600, m.text.length), 0) : brief.length + (p.summary || '').length + ms.slice(-12).reduce((s, m) => s + m.text.length, 0));
    }
    const brain = cols.includes('user_id') ? db.prepare(`SELECT COUNT(*) n, SUM(prompt_tokens) pin FROM llm_log WHERE who='brain' AND user_id=?`).get(p.user_id) : null;
    const booked = db.prepare(`SELECT COUNT(*) n FROM orders WHERE project_id=?`).get(pid).n;
    const conf = Object.values(J(p.fields, {})).filter(f => f.confirmed || f.locked).length, total = Object.keys(J(p.fields, {})).length;
    out.rows.push({ id: r.id, inquiries: threads.length, declined, quoted, first_quote_min: firstQuote ? +((firstQuote - p.created_at) / 60000).toFixed(1) : null,
      rounds_to_quote: rounds.length ? +(rounds.reduce((a, b) => a + b, 0) / rounds.length).toFixed(2) : null, factory_read_chars: readChars.length ? Math.round(readChars.reduce((a, b) => a + b, 0) / readChars.length) : null,
      booked, owner_turns: r.owner_turns, stop: r.stop?.reason, ux: (r.ux || []).length, ux_stuck: (r.ux || []).filter(u => /Stuck/.test(u.severity || '')).length,
      confirmed: `${conf}/${total}`, signoff: J(p.signoff, null)?.v || 0, score_secs: r.secs, brain_calls: brain?.n ?? null, brain_tokens: brain?.pin ?? null });
  }
  const R = out.rows, sum = (k) => R.reduce((s, x) => s + (x[k] || 0), 0), avg = (k) => { const v = R.map(x => x[k]).filter(x => x != null); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; };
  out.total = { inquiries: sum('inquiries'), declined: sum('declined'), quoted: sum('quoted'), decline_rate: sum('inquiries') ? Math.round(sum('declined') / sum('inquiries') * 100) + '%' : '—',
    first_quote_min: avg('first_quote_min'), rounds_to_quote: avg('rounds_to_quote'), factory_read_chars: avg('factory_read_chars'), booked: sum('booked'), ux: sum('ux'), ux_stuck: sum('ux_stuck'), brain_tokens: sum('brain_tokens') || null };
  return out;
}
const res = { at: new Date().toISOString(), gate: arm(arg('g', 'r3g')), nogate: arm(arg('n', 'r3n')) };
fs.writeFileSync(path.join(HERE, 'runs', 'r3-compare.json'), JSON.stringify(res, null, 1));
for (const k of ['gate', 'nogate']) { console.log(`\n== ${k === 'gate' ? 'With gate' : 'Without gate'}(${res[k].buyers} buyers)`, JSON.stringify(res[k].total)); for (const r of res[k].rows) console.log('  ', JSON.stringify(r)); }
