#!/usr/bin/env node
// Simulated buyers actually using the product: each buyer gets a browser account (cookie) and comes in with their own materials (PDFs, images, voice, spreadsheets),
// says their first sentence in their own language, then responds according to their personality based only on what is visible on screen (conversation, question cards, decision cards, dashboard, orders and money).
// Every step is recorded (timeline, their inner monologue, sticking points), and a run record is saved at the end, which judge.mjs then uses to score against the answer sheet.
//   node --no-warnings sim/run.mjs --base http://localhost:4361 --ids b047,b003 --par 4 --tag r1
//   Optional: --max-turns 14 --max-min 18 --no-images
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.env.AGENT_DATA = process.env.AGENT_DATA || path.join(HERE, '.gen-data');
process.env.AGENT_LLM = process.env.AGENT_LLM || 'ark';
const { complete } = await import(path.join(HERE, '..', 'server', 'llm.js'));

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const BASE = opt('base', 'http://localhost:4361');
const IDS = (opt('ids', '') || '').split(',').filter(Boolean);
const PAR = Number(opt('par', 4)), MAX_TURNS = Number(opt('max-turns', 16)), MAX_MS = Number(opt('max-min', 25)) * 60000;
const TAG = opt('tag', 'r' + Date.now().toString(36));
const GATE = opt('gate', 'on');   // off: third-round control group (the agent sends the RFQ itself, old flow)
const IMAGES = !args.includes('--no-images');
const OUTDIR = path.join(HERE, 'runs', TAG); fs.mkdirSync(OUTDIR, { recursive: true });
const ASSETS = path.join(HERE, 'assets');
const load = (f) => JSON.parse(fs.readFileSync(path.join(HERE, f), 'utf8'));
const BUYERS = Object.fromEntries(load('buyers.json').map(b => [b.id, b]));
const PACKS = load('packs.json');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ───────── Materials: turn the items listed as ‘what they brought’ in the answer sheet into real files ─────────
const VOICE = { zh: 'Tingting', en: 'Samantha', es: 'Paulina', ru: 'Milena', de: 'Anna', fr: 'Thomas', ja: 'Kyoko', ko: 'Yuna', pt: 'Luciana', it: 'Alice' };
const arkKey = () => { for (const f of [os.homedir() + '/.config/equator-agent/ark.env', os.homedir() + '/.config/qnps/key-20261114-unidentified.env']) { try { const l = fs.readFileSync(f, 'utf8').split('\n').find(x => /^[A-Z_]*KEY=/.test(x)); if (l) return l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, ''); } catch {} } return null; };
let imagesMade = 0;
async function makeImage(prompt, out) {
  const r = await fetch('https://ark.cn-beijing.volces.com/api/v3/images/generations', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + arkKey() },
    body: JSON.stringify({ model: 'doubao-seedream-5-5-261028', prompt: 'Generate a real photo or screenshot based on the description below, as if taken by an ordinary person on their phone / screenshot, do not add extra text:\n' + prompt.slice(0, 1800), size: '1600x1600', response_format: 'url', watermark: false, output_format: 'jpeg' }) });
  const j = await r.json(); const url = j.data?.[0]?.url;
  if (!url) throw new Error('Image generation failed ' + JSON.stringify(j.error || j).slice(0, 160));
  fs.writeFileSync(out, Buffer.from(await (await fetch(url)).arrayBuffer())); imagesMade++;
}
const extOf = (n) => (String(n).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
async function prepare(b, notes) {
  const dir = path.join(ASSETS, b.id); fs.mkdirSync(dir, { recursive: true });
  const out = [];   // {type:file|link|note, path?, name?, url?, text?}
  for (const d of PACKS[b.id]?.brings || []) {
    const name = String(d.name || d.kind || 'file').replace(/[\\/:*?"<>|]/g, '_');
    const e = extOf(name), body = String(d.content || '');
    const url = body.match(/https?:\/\/[^\s, .) )]+/)?.[0];
    const isPic = ['png', 'jpg', 'jpeg', 'webp', 'heic'].includes(e) || (/Image description/.test(body) && !['mp4', 'mov', 'pdf', 'txt'].includes(e) && !url);
    try {
      if (url && (/Link|link|url/i.test(d.kind + name) || e === 'txt' && /^Link/.test(body))) { out.push({ type: 'link', url }); continue; }
      if (isPic || ['mp4', 'mov'].includes(e)) {
        const f = path.join(dir, name.replace(/\.[a-z0-9]+$/i, '') + '.jpg');
        if (!fs.existsSync(f)) { if (!IMAGES) { out.push({ type: 'note', text: `[${d.kind}] ${body.slice(0, 1500)}` }); continue; } await makeImage(body, f); }
        if (['mp4', 'mov'].includes(e)) notes.push(`Video ‘${name}’ could not be generated, so a screenshot upload was used instead (simulated limitation)`);
        out.push({ type: 'file', path: f, name: path.basename(f) }); continue;
      }
      if (['m4a', 'mp3', 'wav', 'ogg', 'opus'].includes(e) || /Voice/.test(d.kind)) {
        const f = path.join(dir, name.replace(/\.[a-z0-9]+$/i, '') + '.m4a');
        if (!fs.existsSync(f)) { const txt = body.replace(/^[\s\S]*?Voice transcription[^:]*[:]/, '').slice(0, 1200); try { execFileSync('say', ['-v', VOICE[b.lang] || 'Samantha', '-o', f, '--data-format=aac', txt]); } catch { execFileSync('say', ['-o', f, '--data-format=aac', txt]); } }
        out.push({ type: 'file', path: f, name: path.basename(f) }); continue;
      }
      if (e === 'pdf') {
        const f = path.join(dir, name);
        if (!fs.existsSync(f)) { const t = path.join(dir, name + '.txt'); fs.writeFileSync(t, body); fs.writeFileSync(f, execFileSync('cupsfilter', [t], { stdio: ['ignore', 'pipe', 'ignore'] })); fs.unlinkSync(t); }
        out.push({ type: 'file', path: f, name }); continue;
      }
      if (e === 'docx') {
        const f = path.join(dir, name);
        if (!fs.existsSync(f)) { const t = path.join(dir, name + '.txt'); fs.writeFileSync(t, body); execFileSync('textutil', ['-convert', 'docx', t, '-output', f]); fs.unlinkSync(t); }
        out.push({ type: 'file', path: f, name }); continue;
      }
      const textName = ['xlsx', 'xls'].includes(e) ? name.replace(/\.xlsx?$/i, '.csv') : ['txt', 'md', 'csv', 'json'].includes(e) ? name : name + '.txt';
      const f = path.join(dir, textName); fs.writeFileSync(f, body);
      out.push({ type: 'file', path: f, name: textName });
    } catch (err) { notes.push(`Material ‘${name}’ could not be created: ${err.message.slice(0, 80)}`); }
  }
  return out;
}

// ───────── Talk to the product (with cookies, like a browser) ─────────
function client(uiLang = 'en') {
  let cookie = '';
  return {
    get token() { return (cookie.match(/eqa(?:_\d+)?=([^;]+)/) || [])[1]; },
    async api(p, { method = 'GET', body, raw, name } = {}) {
      const headers = { cookie, 'x-ui-lang': uiLang, ...(GATE === 'off' ? { 'x-sim-gate': 'off' } : {}) };   // A real browser would carry the interface language
      if (raw) { headers['content-type'] = 'application/octet-stream'; headers['x-name'] = encodeURIComponent(name); }
      else if (body) headers['content-type'] = 'application/json';
      const r = await fetch(BASE + p, { method, headers, body: raw || (body ? JSON.stringify(body) : undefined) });
      const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`${p} ${r.status} ${JSON.stringify(j).slice(0, 160)}`);
      return j;
    },
  };
}

// What is visible on screen (organized by the product’s panels)
function screen(d, seenSeq) {
  const p = d.project;
  const chat = d.chat.filter(m => m.role !== 'owner').slice(-10).map(m => `${m.seq > seenSeq ? '[New]' : ''}${m.role === 'agent' ? 'agent' : 'System'}: ${m.text}`).join('\n');
  const asks = (p.asks || []).map((q, i) => `Question ${i + 1}: ${q.q} Options: ${q.options.map(o => `‘${o}’`).join(' ')}`).join('\n');
  const SRCN = { user: 'What you said', file: 'Original file text', look: 'AI image reading', party: 'as stated by the factory' };
  const f = Object.values(p.fields || {}).filter(x => x.value || x.state === 'handoff');
  const brief = f.slice(0, 45).map(x => `[${x.key}] ${x.label}: ${x.value || '(assigned to' + (x.to || 'someone else') + ')'}(${SRCN[x.src] || 'AI estimate'}${x.confirmed || x.locked ? ',✓you have confirmed' : ', pending your confirmation'}${x.proposal ? `; the agent suggests changing it to ‘${x.proposal.value}’` : ''})`).join('\n');
  const sc = p.score, bs = p.brief;
  const ready = sc ? `RFQ readiness ${sc.score}/100, ${Object.entries(sc.gates).map(([k, g]) => `${g.zh}${g.ok ? '✓' : '·'}`).join(' ')}; next step still missing: ${(sc.todo || []).slice(0, 6).map(t => `${t.label}(${{ ai: 'AI draft', owner: 'Needs your decision', factory: 'Factory quote', service: 'find a service', source: 'go source' }[t.who] || t.who})`).join(', ')}; confirmed ${bs?.confirmed}/${bs?.total} item${bs?.signoff ? `, signed-off v${bs.signoff.v}${bs.signoff.stale ? '(changed afterwards)' : ''}` : 'not yet signed off'}${bs?.can_signoff ? '(can be signed off now)' : ''}` : '';
  const lines = (p.lines || []).map(l => `[${l.id}] ${l.title} · ${l.qty ?? ''} ${l.unit || ''}(${l.status === 'confirmed' ? '✓you have confirmed' : 'pending your confirmation'})`).join(';');
  const drafts = (d.items || []).filter(i => i.status === 'draft').map(i => `draft id=${i.id}‘${i.name}’: ${String(i.reading || '').slice(0, 160)}`).join('\n');
  const threads = (d.threads || []).map(t => `${t.party?.name}(${t.topic === 'service' ? 'Service' : 'Product'}, ${t.status || ''}) recent: ${(t.msgs || []).slice(-1).map(m => m.tr || m.text).join('').slice(0, 200)}${t.offer ? ' quote:' + JSON.stringify(t.offer).slice(0, 220) : ''}`).join('\n');
  const apv = (d.approvals || []).filter(a => a.status === 'open').map(a => `decision card id=${a.id}‘${a.title}”${a.body ? ':' + a.body : ''}\n${a.options.map((o, i) => `  [${i}] ${o.label}${o.detail ? ':' + o.detail : ''}${o.book?.amount ? `(${o.book.amount} ${o.book.currency || ''})` : ''}${a.recommended === i ? '(recommended)' : ''}`).join('\n')}`).join('\n');
  const money = (d.orders || []).map(o => `order ${o.number}(${o.party})${o.what || ''} status ${o.status} ${o.stage || ''} amount ${o.amount ?? ''}`).join('\n') + ((d.escrow || []).length ? '\nEscrow:' + d.escrow.map(e => `${e.label || e.milestone} ${e.amount} ${e.status}`).join(';') : '');
  // The interface is English only (2026-12-07), whatever language the buyer speaks.
  const ul = 'en';
  const ui = { zh: '[UI] The UI is in Chinese. On the left is the conversation; below the chat box:📎‘Materials’ (upload files, can also drag them into the window),🔗Links,🎤‘Speak’, ‘Send’. Right panel: ‘Brief’, ‘Negotiation’, ‘Orders & Money’, ‘Brain’; the brief has four progress bars on top and ‘Next: … items need you’. Questions are pinned in the conversation; tapping an option counts as an answer; decision cards are pinned above the conversation.',
    en: '[UI] The UI is in English (top right can switch to Chinese / EN / RU). On the left is the conversation; below the chat box:📎 Files,🔗 Link,🎤 Speak, Send. Right panel: Brief, Negotiation, Orders, Brain; the Brief has four progress bars on top and ‘Next: … items need you’. Questions are pinned in the conversation; tapping an option counts as an answer; decision cards are pinned above the conversation. The platform’s system messages and decision-card amount descriptions are in English; what the factory writes is in Chinese.',
    ru: '[UI] The UI is in Russian (top right can switch to Chinese / EN / RU). On the left is the conversation; below the chat box:📎 Files,🔗 Link,🎤 Voice, Send. Right panel: Brief, Negotiation, Orders, Agent; Brief has four progress bars at the top and “Next: … items waiting for you”. Question cards are in the chat and tapping an option answers them; decision cards sit above the chat. Platform system messages were in Russian; what factories wrote was in Chinese.' }[ul];
  return [ui, `[Conversation (what the agent says)]\n${chat || '(hasn’t spoken yet)'}`, asks && `[Question card (you can tap an option, or type your own)]\n${asks}`, apv && `[Decision card]\n${apv}`,
    drafts && `[Draft for you to review (the agent’s mockups, / three-view drawings / 3D / spec sheet; you can review it: accept to use this one, revise to give feedback and have it changed, reject to skip it)]\n${drafts}`,
    `[Brief (kanban)] ${p.title || ''}| ${p.summary || ''}\n${brief || '(still empty)'}${lines ? '\nbroken out to buy:' + lines : ''}${ready ? '\n' + ready : ''}\n(each item needs your tick to count; once all are ticked, tap ‘Sign off’; the formal RFQ only uses the signed-off version. The kanban has a ‘Start sourcing’ button, and below the chat box there is ‘Ask a human’))`, threads && `[Negotiation (factories in talks)]\n${threads}`, money.trim() && `[Orders & Money]\n${money}`].filter(Boolean).join('\n\n');
}

const OWNER_SYS = `You are role-playing a real buyer using Equator, this sourcing website (there is a chat box, question cards, decision cards, a brief kanban, negotiation, and orders & money on the page). We are doing a user experience test: you should use it like this real person, and at the same time note down, as a user, anything that feels awkward, hard to understand, too slow, repetitive, irrelevant, or something you wanted to do but couldn’t find where to do it.
How to play:
- Use your own language (the lang in your profile) and your own way of speaking. Real people type short, colloquial messages, get impatient, sometimes answer off-topic, and often say several things at once.
- Only answer what is asked on screen. For ‘only on ask’ and hidden items, speak only when asked directly. For ‘he doesn’t know’, you genuinely don’t know — say you don’t know or tap ‘you decide for me’. For ‘needs decision’, follow the leanings written in the answer sheet.
- On a question card you can tap an option (answer) or type your own (say). On a decision card, decide by your budget (your real ceiling), personality and decision style; if you need to discuss with your partner, don’t decide yet (you can say so); if you don’t understand, say you don’t understand.
- For items in the brief that AI guessed and is waiting for you to confirm: you’ll glance at them, tick the right ones (confirm), fix the wrong ones (edit), and like a real person you won’t necessarily check everything; once all confirmed you can sign off (signoff). Drafts the agent produced (renderings, 3D, spec sheets) you’ll look at and pick faults (review). When you want pricing you can tap ‘start sourcing’ (start_sourcing); for things the model can’t do you can ‘ask a human’ (human).
- Don’t do the agent’s work, and don’t volunteer the answer sheet. You only know what you know. Interface language is under [Interface]; note anything you don’t understand into ux.
- When you’ve achieved what you came for (ordered samples, ordered goods, ordered a service, or got what you wanted), stop (goal_reached); if it feels hopeless, too slow, or not worth it, stop (gave_up). If the agent is still handling it and you have nothing to say, wait.
Output only JSON:{"think":"Your inner mutter (one sentence in Chinese)","actions":[{"type":"say","text":"..."}|{"type":"answer","q":"Original question text","option":"Original option text"}|{"type":"approve","approval_id":"...","index":0,"note":""}|{"type":"release","order_id":"...","milestone":0}|{"type":"upload","name":"The file name of one of your own materials"}|{"type":"confirm","keys":["The key in square brackets in the brief"],"lines":["l1"]}|{"type":"edit","key":"…","value":"Write it in that item’s format"}|{"type":"signoff"}|{"type":"review","item_id":"draft id","action":"accept|revise|reject","note":"What to change"}|{"type":"human","role":"designer|engineer|sourcing|qc|support","need":"…"}|{"type":"start_sourcing"}|{"type":"wait"}|{"type":"stop","reason":"goal_reached|gave_up","why":"..."}],"ux":[{"where":"Which screen/Which step","what":"What feels wrong as a user (in Chinese, specific)","severity":"Stuck|awkward|minor issue"}],"mood":1 to 5}`;

function ownerBrief(b) {
  const p = PACKS[b.id] || {};
  const pick = (src) => (p.complete || []).flatMap(s => s.items.filter(i => i.src === src).map(i => `${s.sec}·${i.k}: ${i.v}`));
  return JSON.stringify({ you: { name: b.person?.name, age: b.person?.age, title: b.person?.title, style: b.person?.style, persona: b.persona, experience: b.experience, lang: b.lang, languages: b.person?.languages, country: b.country, city: b.city },
    company: b.company, role: b.role, need: b.need, hidden: b.hidden, decision: b.decision, pain_points: b.pain_points, twist: b.twist,
    your_materials: (p.brings || []).map(d => ({ kind: d.kind, name: d.name, summary: String(d.content).slice(0, 400) })),
    answer_key: { 'Only on ask (speak only when asked)': pick('Only says when asked'), 'Needs decision (choose by leaning)': pick('To decide'), 'He doesn’t know (you genuinely don’t know)': pick('He doesn’t know').map(x => x.split(':')[0]), 'Spoken (already said)': pick('open').map(x => x.split(':')[0]) } });
}

// ───────── Run one buyer ─────────
async function runOne(bid) {
  const b = BUYERS[bid]; if (!b || !PACKS[bid]) return { id: bid, error: 'No profile or answer sheet' };
  const c = client('en'), t0 = Date.now(), tl = [], ux = [], notes = [];
  const at = () => Math.round((Date.now() - t0) / 1000);
  const log = (type, text, extra = {}) => tl.push({ t: at(), type, text: String(text ?? '').slice(0, 2000), ...extra });
  await c.api('/api/me');
  const { id: pid } = await c.api('/api/projects', { method: 'POST' });
  const mats = await prepare(b, notes);
  log('start', `${b.person?.name}(${b.type_zh} · ${b.role} · ${b.country}) item ${pid}, with ${mats.length} materials`);
  for (const m of mats) {
    try {
      if (m.type === 'file') { await c.api(`/api/projects/${pid}/files`, { method: 'POST', raw: fs.readFileSync(m.path), name: m.name }); log('upload', m.name); }
      else if (m.type === 'link') { await c.api(`/api/projects/${pid}/link`, { method: 'POST', body: { url: m.url } }); log('link', m.url); }
      else { await c.api(`/api/projects/${pid}/note`, { method: 'POST', body: { text: m.text } }); log('note', m.text.slice(0, 120)); }
    } catch (e) { log('error', `Upload failed: ${e.message}`); }
  }
  await c.api(`/api/projects/${pid}/say`, { method: 'POST', body: { text: b.opening } });
  log('owner', b.opening);
  const sent = Date.now();
  let d = await c.api(`/api/projects/${pid}`), ver = d.project.version, seenSeq = 0, turns = 0, firstReply = null, lastChange = Date.now(), stop = null, waits = 0;
  const seenAp = new Set(), seenTh = new Set(), seenOrders = new Map(), convo = [];
  const diff = () => {
    for (const m of d.chat) if (m.seq > seenSeq && m.role !== 'owner') { log(m.role === 'agent' ? 'agent' : 'system', m.text); if (m.role === 'agent' && firstReply == null) firstReply = Math.round((Date.now() - sent) / 1000); }
    for (const a of d.approvals || []) if (!seenAp.has(a.id + a.status)) { seenAp.add(a.id + a.status); log('approval', `${a.status === 'open' ? 'New decision card' : 'Decision cards' + a.status}‘${a.title}”${a.options.map((o, i) => `[${i}]${o.label}`).join(' ')}`); }
    for (const t of d.threads || []) if (!seenTh.has(t.id)) { seenTh.add(t.id); log('thread', `Start talking: ${t.party?.name}(${t.party?.city || ''})`); }
    for (const o of d.orders || []) { const k = o.status + (o.stage || ''); if (seenOrders.get(o.id) !== k) { seenOrders.set(o.id, k); log('order', `${o.number} ${o.party} ${o.status} ${o.stage || ''}`); } }
  };
  diff(); seenSeq = Math.max(0, ...d.chat.map(m => m.seq));
  while (!stop && Date.now() - t0 < MAX_MS) {
    try { const nd = await c.api(`/api/projects/${pid}?v=${ver}`); if (nd.project.version !== ver) { d = nd; ver = d.project.version; lastChange = Date.now(); diff(); seenSeq = Math.max(seenSeq, ...d.chat.map(m => m.seq)); } } catch (e) { log('error', e.message); await sleep(3000); continue; }
    const busy = d.project.busy || (d.items || []).some(i => i.status === 'reading');
    if (busy || Date.now() - lastChange < 7000) continue;   // It’s still busy, or just moved: wait a bit more
    // Boss’s turn
    if (turns >= MAX_TURNS) { stop = { reason: 'max_turns' }; break; }
    const scr = screen(d, convo.lastSeq || 0); convo.lastSeq = seenSeq;
    let act;
    try {
      const m = await complete({ who: 'sim-owner', messages: [{ role: 'system', content: OWNER_SYS }, { role: 'user', content: `Your profile and personal matters:\n${ownerBrief(b)}\n\nWhat you just said:\n${convo.map(x => '- ' + x).slice(-8).join('\n') || '(only the first sentence)'}\n\n now on screen:\n${scr}\n\n has already passed ${Math.round((Date.now() - t0) / 60000)} minutes. What do you do next? Output only JSON.` }], temperature: 0.6, timeout: 120000, maxTokens: 2500, json: true });
      const s = String(m.content || ''); act = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
    } catch (e) { log('error', 'Simulated buyer hasn’t decided yet:' + e.message.slice(0, 100)); await sleep(4000); continue; }
    for (const u of act.ux || []) { ux.push({ t: at(), ...u }); log('ux', `${u.severity || ''}| ${u.where || ''}| ${u.what || ''}`); }
    if (act.think) log('think', act.think, { mood: act.mood });
    let acted = false;
    for (const a of act.actions || []) {
      try {
        if (a.type === 'say' && a.text) { await c.api(`/api/projects/${pid}/say`, { method: 'POST', body: { text: a.text } }); log('owner', a.text); convo.push(a.text); acted = true; }
        else if (a.type === 'answer' && a.q) { const txt = `${a.q} → ${a.option}`; await c.api(`/api/projects/${pid}/say`, { method: 'POST', body: { text: txt, answered: a.q } }); log('owner', txt, { via: 'ask' }); convo.push(txt); acted = true; }
        else if (a.type === 'approve' && a.approval_id) { const r = await c.api(`/api/approvals/${a.approval_id}`, { method: 'POST', body: { index: a.index, note: a.note || '' } }); log('owner', `Decision: ${a.approval_id} Choose [${a.index}] ${a.note || ''}`, { via: 'approval', result: JSON.stringify(r.result || '').slice(0, 300) }); convo.push(`decided on ${a.index}`); acted = true; }
        else if (a.type === 'release' && a.order_id) { const r = await c.api(`/api/orders/${a.order_id}/release`, { method: 'POST', body: { milestone: a.milestone } }); log('owner', `Release ${a.order_id}`, { result: JSON.stringify(r).slice(0, 200) }); acted = true; }
        else if (a.type === 'upload' && a.name) { const m = mats.find(x => x.type === 'file' && (x.name.includes(a.name) || a.name.includes(x.name))) || mats.find(x => x.type === 'file'); if (!m) throw new Error('No files available to upload'); await c.api(`/api/projects/${pid}/files`, { method: 'POST', raw: fs.readFileSync(m.path), name: m.name }); await c.api(`/api/projects/${pid}/say`, { method: 'POST', body: { text: '' } }); log('upload', 'Please upload it again:' + m.name); acted = true; }
        else if (a.type === 'confirm') { const r = await c.api(`/api/projects/${pid}/confirm`, { method: 'POST', body: { keys: a.keys || [], lines: a.lines || [] } }); log('owner', `Check: ${(a.keys || []).join(', ')} ${(a.lines || []).join(', ')}`, { via: 'confirm', n: r.confirmed }); acted = true; }
        else if (a.type === 'edit' && a.key) { await c.api(`/api/projects/${pid}/field`, { method: 'POST', body: { key: a.key, value: a.value } }); log('owner', `Change to: ${a.key} = ${a.value}`, { via: 'edit' }); acted = true; }
        else if (a.type === 'signoff') { const r = await c.api(`/api/projects/${pid}/signoff`, { method: 'POST', body: {} }); log('owner', `Sign off v${r.v}`, { via: 'signoff' }); acted = true; }
        else if (a.type === 'review' && a.item_id) { await c.api(`/api/projects/${pid}/items/${a.item_id}/review`, { method: 'POST', body: { action: a.action, note: a.note || '' } }); log('owner', `Review draft: ${a.action} ${a.note || ''}`, { via: 'review' }); acted = true; }
        else if (a.type === 'human') { await c.api(`/api/projects/${pid}/human`, { method: 'POST', body: { role: a.role, need: a.need } }); log('owner', `Ask a human: ${a.role} ${a.need}`, { via: 'human' }); acted = true; }
        else if (a.type === 'start_sourcing') { const t = 'I want to start sourcing: pick the right factories for me, draft the RFQ, and put a card in front of me to decide.'; await c.api(`/api/projects/${pid}/say`, { method: 'POST', body: { text: t } }); log('owner', t, { via: 'start' }); acted = true; }
        else if (a.type === 'stop') { stop = { reason: a.reason || 'stop', why: a.why }; log('stop', `${a.reason}: ${a.why || ''}`); }
      } catch (e) { log('error', `${a.type} Failed: ${e.message}`); }
    }
    if (acted) { turns++; waits = 0; lastChange = Date.now(); }
    else if (!stop) { waits++; if (waits >= 3) { stop = { reason: 'stuck', why: 'The boss has had nothing to do three times in a row, and the agent did nothing either' }; log('stop', 'stuck'); } else await sleep(15000); }
  }
  if (!stop) stop = { reason: 'timeout' };
  d = await c.api(`/api/projects/${pid}`).catch(() => d);
  const rec = { id: bid, tag: TAG, project_id: pid, token: c.token, buyer: { name: b.person?.name, type: b.type_zh, role: b.role, country: b.country, lang: b.lang, form: PACKS[bid].form, stage: PACKS[bid].stage, category: b.category },
    secs: at(), first_reply_secs: firstReply, owner_turns: turns, stop, notes, ux, timeline: tl, final: d };
  fs.writeFileSync(path.join(OUTDIR, bid + '.json'), JSON.stringify(rec, null, 1));
  return { id: bid, secs: rec.secs, turns, stop: stop.reason, ux: ux.length };
}

const todo = IDS.length ? IDS : [];
console.log(`Simulated buyer: ${todo.length} items, concurrency ${PAR},→ ${path.relative(process.cwd(), OUTDIR)}`);
let next = 0;
await Promise.all(Array.from({ length: PAR }, async () => {
  while (next < todo.length) {
    const id = todo[next++];
    try { const r = await runOne(id); console.log(`  ${id} ${r.error || `${r.stop}, ${r.turns} rounds, ${r.secs}s, stuck at ${r.ux}`}`); }
    catch (e) { console.log(`  ${id} Error: ${e.message}`); }
  }
}));
console.log(`Done. Generated ${imagesMade} images.`);
