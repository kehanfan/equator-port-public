// Translations on the negotiation page (2026-12-01 second-round report N8): Spanish, French, English and Russian buyers all said "the factory's messages are all in Chinese, I can only trust the agent's summary and cannot check it myself".
// Now: any message on the negotiation page (from the factory, from your agent to the factory, from the platform) that is not in English is translated into English in the background; the original stays one tap away.
//   - Only translated when someone opens the project (nothing is spent on projects nobody looks at); at most 10 messages per call;
//   - The target is always English (the product is English only);
//   - If no model is available nothing is translated, the original shows as usual and the page says the translation is waiting for the model.
import { all, one, run, J, S } from './db.js';
import { complete } from './llm.js';
import { langOf, bump } from './store.js';

const inflight = new Set();          // Projects being translated right now
const failedAt = new Map();          // Project -> time of the last failure (no retry for 5 minutes)

// Does this message need translating into English?
export function needsTr(text) {
  const l = langOf(text);
  return !!l && l !== 'en';
}

function ownerSample(pid) {
  const r = all(`SELECT text FROM chat WHERE project_id=? AND role='owner' AND text NOT LIKE '%→%' ORDER BY seq DESC LIMIT 3`, pid).map(x => x.text).join(' / ');
  return r.slice(0, 300);
}

// Called when a project is opened: translate anything untranslated in the background (does not wait)
export function translateFor(p) {
  if (!p || inflight.has(p.id) || Date.now() - (failedAt.get(p.id) || 0) < 300000) return;
  const rows = all(`SELECT m.seq, m.text, m.tr FROM msgs m JOIN threads t ON t.id=m.thread_id WHERE t.project_id=? ORDER BY m.seq`, p.id)
    .filter(m => !J(m.tr, {}).en && needsTr(m.text)).slice(0, 10);
  if (!rows.length) return;
  inflight.add(p.id);
  run_(p, rows).catch(e => { failedAt.set(p.id, Date.now()); console.error('[translate]', p.id, String(e.message).slice(0, 160)); }).finally(() => inflight.delete(p.id));
}

async function run_(p, rows) {
  const sample = ownerSample(p.id);
  const m = await complete({
    who: 'translate', model: 'party', temperature: 0.1, json: true, maxTokens: 6000,
    messages: [
      { role: 'system', content: `You translate messages in a sourcing negotiation into English so the buyer can check them. \nRules: keep the full meaning, add nothing, remove nothing, no explanations; keep numbers, units, prices, currencies, model numbers, company names and order numbers exactly; business tone. Output JSON only: {"t":[{"id":number,"text":"translation"}]}` },
      { role: 'user', content: JSON.stringify(rows.map(r => ({ id: r.seq, text: r.text }))) },
    ],
  });
  const raw = String(m.content || '');
  let out = null;
  try { out = JSON.parse(raw); } catch { const x = raw.match(/\{[\s\S]*\}/); if (x) try { out = JSON.parse(x[0]); } catch { /* */ } }
  const list = Array.isArray(out) ? out : out?.t || [];
  let n = 0;
  for (const it of list) {
    const r = rows.find(x => x.seq === Number(it.id));
    if (!r || !String(it.text || '').trim()) continue;
    const tr = J(one('SELECT tr FROM msgs WHERE seq=?', r.seq)?.tr, {});
    tr.en = String(it.text).trim().slice(0, 4000);
    run('UPDATE msgs SET tr=? WHERE seq=?', S(tr), r.seq);
    n++;
  }
  if (!n) throw new Error('Could not read the translation');
  bump(p.id);
}
