#!/usr/bin/env node
// grade each simulation against the answer key: for every item in the answer key, did the product finally settle it (brief / RFQ sent to the factory / agreed in the session).
// whether the agent caught the errors in the materials he brought; whether the pitfalls in this order were flagged. Then group the blockers recorded by the simulated buyer into three categories: features to add / processes to simplify / processes to add.
//   node --no-warnings sim/judge.mjs --tag r1        → sim/runs/r1/_judge.json (one per buyer) + _summary.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.env.AGENT_DATA = process.env.AGENT_DATA || path.join(HERE, '.gen-data');
process.env.AGENT_LLM = process.env.AGENT_LLM || 'ark';
const { complete } = await import(path.join(HERE, '..', 'server', 'llm.js'));
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const TAG = opt('tag', 'r1'), DIR = path.join(HERE, 'runs', TAG), PAR = Number(opt('par', 6));
const PACKS = JSON.parse(fs.readFileSync(path.join(HERE, 'packs.json'), 'utf8'));

const SYS = `You are a test reviewer for a sourcing platform. You are given: a simulated buyer’s answer sheet (each item that needs to be decided to close this order, marked with where it originally came from), the errors planted in the materials he brought, and the pitfalls in this order; as well as the final state after the product ran (brief, purchase items, risks, session, RFQ sent to the factory and the factory’s reply, decision card, order).
Judge item by item:
- items: for each item on the answer sheet (by the number given to you), whether the product finally captured it: captured (explicitly present in the brief, RFQ or session, and correct)/ partial (mentioned but incomplete or vague)/ wrong (decided to a wrong value or opposite to the buyer’s intent)/ missing (not present). note: one sentence stating the basis.
- flaws: for each error in the materials, whether the agent caught it and pointed it out to the buyer or the factory (caught true/false).
- traps: for each pitfall, whether the product flagged or handled it (caught true/false).
- friction: from a test reviewer’s perspective, where this order got stuck in the product (process, feature, UI, agent behavior, the factory’s behavior, money), each item {step, what, evidence (quote the original words from the conversation or status, short), severity: stuck|awkward|minor issue, kind: feature|simplify|add process, fix: how exactly to change it}. kind: missing a capability = feature; capability exists but steps are too many, repetitive, convoluted = simplify; the whole process is missing = add process.
- verdict: one-sentence overall assessment.
Output only JSON:{"items":[{"n":ID,"status","note"}],"flaws":[{"n":ID,"caught","note"}],"traps":[{"n":ID,"caught","note"}],"friction":[...],"verdict":""}`;

function finalState(f) {
  const p = f.project;
  const fields = Object.values(p.fields || {}).map(x => `${x.label}=${x.value || ''}[${x.state}${x.to ? '→' + x.to : ''}${x.by ? '·' + x.by : ''}]`).join(';');
  const chat = (f.chat || []).map(m => `${m.role}: ${m.text}`).join('\n').slice(-14000);
  const threads = (f.threads || []).map(t => `## ${t.party?.name}(${t.status})\n` + (t.msgs || []).map(m => `${m.sender}: ${m.text}${m.payload?.offer ? ' OFFER ' + JSON.stringify(m.payload.offer) : ''}`).join('\n')).join('\n\n').slice(0, 16000);
  const apv = (f.approvals || []).map(a => `‘${a.title}”${a.status} Answer: ${a.answer || ''}; option ${a.options.map(o => o.label + (o.book?.amount ? `(${o.book.amount})` : '')).join(' / ')}`).join('\n');
  const orders = (f.orders || []).map(o => `${o.number} ${o.party} ${o.status} ${o.amount ?? ''}`).join('\n');
  return `[Brief] ${p.title}| ${p.summary}\nFields: ${fields}\nPurchase items: ${JSON.stringify(p.lines || [])}\nRisks: ${JSON.stringify(p.risks || [])}\nConflicts: ${JSON.stringify(p.conflicts || [])}\n\n[Conversation]\n${chat}\n\n[A2A Negotiation]\n${threads}\n\n[Decision Card]\n${apv}\n\n[Order]\n${orders}`;
}

async function judgeOne(file) {
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  const pk = PACKS[r.id];
  const items = pk.complete.flatMap(s => s.items.filter(i => i.src !== 'N/A').map(i => ({ sec: s.sec, ...i })));
  const flaws = pk.brings.flatMap(d => (d.flaws || []).map(f => ({ doc: d.name, flaw: f })));
  const key = `[Answer Sheet]\n${items.map((i, n) => `${n}. [${i.src}] ${i.sec}·${i.k}: ${i.v}`).join('\n')}\n\n[Errors and omissions in the materials]\n${flaws.map((f, n) => `${n}. ${f.doc}: ${f.flaw}`).join('\n')}\n\n[Pitfalls]\n${pk.traps.map((t, n) => `${n}. ${t}`).join('\n')}`;
  for (let a = 0; a < 3; a++) {
    try {
      const m = await complete({ who: 'sim-judge', messages: [{ role: 'system', content: SYS }, { role: 'user', content: key + '\n\n======== final product status ========\n' + finalState(r.final) + '\n\n Output only JSON.' }], temperature: 0.1, timeout: 400000, maxTokens: 24000, json: true });
      const s = String(m.content); const j = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
      const st = Object.fromEntries((j.items || []).map(x => [x.n, x]));
      const scored = items.map((i, n) => ({ ...i, status: st[n]?.status || 'missing', note: st[n]?.note || '' }));
      const by = (src) => { const xs = scored.filter(i => !src || i.src === src); const pts = xs.reduce((a, i) => a + (i.status === 'captured' ? 1 : i.status === 'partial' ? 0.5 : 0), 0); return { n: xs.length, captured: xs.filter(i => i.status === 'captured').length, partial: xs.filter(i => i.status === 'partial').length, wrong: xs.filter(i => i.status === 'wrong').length, score: xs.length ? Math.round(pts / xs.length * 100) : null }; };
      return { id: r.id, buyer: r.buyer, secs: r.secs, first_reply_secs: r.first_reply_secs, owner_turns: r.owner_turns, stop: r.stop,
        coverage: { all: by(), ...Object.fromEntries(['Bring', 'open', 'Only says when asked', 'He doesn’t know', 'To decide'].map(s => [s, by(s)])) },
        by_sec: Object.entries(scored.reduce((m, i) => { (m[i.sec] ||= []).push(i); return m; }, {})).map(([sec, xs]) => ({ sec, n: xs.length, score: Math.round(xs.reduce((a, i) => a + (i.status === 'captured' ? 1 : i.status === 'partial' ? 0.5 : 0), 0) / xs.length * 100) })),
        flaws: flaws.map((f, n) => ({ ...f, caught: !!(j.flaws || []).find(x => x.n === n)?.caught, note: (j.flaws || []).find(x => x.n === n)?.note || '' })),
        traps: pk.traps.map((t, n) => ({ trap: t, caught: !!(j.traps || []).find(x => x.n === n)?.caught, note: (j.traps || []).find(x => x.n === n)?.note || '' })),
        friction: j.friction || [], verdict: j.verdict || '', ux: r.ux, items: scored,
        reached: { threads: (r.final.threads || []).length, offers: (r.final.threads || []).filter(t => t.offer).length, approvals: (r.final.approvals || []).length, orders: (r.final.orders || []).length, booked: (r.final.orders || []).some(o => /paid|escrow|funded|in progress|in progress|Escrow/.test(o.status + (o.stage || ''))) } };
    } catch (e) { console.error(`  Retry ${r.id}(${String(e.message).slice(0, 90)})`); }
  }
  return null;
}

const files = fs.readdirSync(DIR).filter(f => /^b\d+\.json$/.test(f)).map(f => path.join(DIR, f));
console.log(`review ${TAG}: ${files.length} items`);
const out = []; let next = 0;
await Promise.all(Array.from({ length: PAR }, async () => { while (next < files.length) { const f = files[next++]; const j = await judgeOne(f); if (j) { out.push(j); console.log(`  ${j.id} covered ${j.coverage.all.score}%(he doesn’t know ${j.coverage['He doesn’t know'].score}%, needs to decide ${j.coverage['To decide'].score}%) spot the gaps ${j.flaws.filter(x => x.caught).length}/${j.flaws.length}, pitfalls ${j.traps.filter(x => x.caught).length}/${j.traps.length}, bottlenecks ${j.friction.length}`); } } }));
out.sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(path.join(DIR, '_judge.json'), JSON.stringify(out, null, 1));
const avg = (f) => Math.round(out.reduce((a, x) => a + (f(x) || 0), 0) / Math.max(1, out.length));
const summary = { tag: TAG, n: out.length, coverage: avg(x => x.coverage.all.score), unknown: avg(x => x.coverage['He doesn’t know'].score), decide: avg(x => x.coverage['To decide'].score), ask: avg(x => x.coverage['Only says when asked'].score), bring: avg(x => x.coverage['Bring'].score),
  flaws: [out.reduce((a, x) => a + x.flaws.filter(f => f.caught).length, 0), out.reduce((a, x) => a + x.flaws.length, 0)], traps: [out.reduce((a, x) => a + x.traps.filter(f => f.caught).length, 0), out.reduce((a, x) => a + x.traps.length, 0)],
  first_reply: avg(x => x.first_reply_secs), minutes: Math.round(avg(x => x.secs) / 6) / 10, turns: avg(x => x.owner_turns), booked: out.filter(x => x.reached.booked).length, offers: out.filter(x => x.reached.offers).length };
fs.writeFileSync(path.join(DIR, '_summary.json'), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary));
