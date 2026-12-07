// Accounts: three things decided separately, not tied to each other (2026-12-01: "design sign-in and the subscription model separately... different plans for different kinds of users...
//   companies care more about sensitive data; make sure their data stays local and offer a local version and an online version")
//   1. Who you are (identity / sign-in): individual / company. Entry is still one click (cookie; the owner decided "no sign-in forms"); companies add a company name.
//   2. Whose model (subscription): our quota (tokens per month: trial / subscription) or your own model (your key, your endpoint, your intranet model; tokens counted on your own account).
//   3. Where data lives (deployment): online / local. Local = this software runs on your own machine (AGENT_EDITION=local) with the database, files and keys on it;
//      the only things leaving the machine are RFQs and messages to the other side and calls to the model you chose; each is logged in the outbound record, exportable for compliance.
// Changing identity leaves the model and data settings alone; changing the model leaves identity alone.
// Only calls for your side (your agent, reading materials for you, translating, writing specs) use the account's route; the other side's agents (who = party:*) are their own brains: they do not use your model or your quota.

import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db, one, all, run, now, ROOT, DATA, Fail, need, nextNumber, rid, S, J } from './db.js';
import { readStream } from './llm.js';   // Your own model also streams its thinking (llm.js and this file import each other: used only at call time, not at load time)

export const EDITION = process.env.AGENT_EDITION === 'local' ? 'local' : 'cloud';
// The local version does not use our models by default (prompts would leave the machine); a company that explicitly agrees starts with AGENT_LOCAL_PLATFORM_MODEL=1
const LOCAL_PLATFORM = process.env.AGENT_LOCAL_PLATFORM_MODEL === '1';
// Quotas are enforced only on the real service; the simulation test server (AGENT_DEV=1) does not by default so tests do not break. AGENT_QUOTA=on / off forces it
const QUOTA_ON = process.env.AGENT_QUOTA ? process.env.AGENT_QUOTA === 'on' : process.env.AGENT_DEV !== '1';
// The online version does not allow your own model's address to point at an intranet / localhost (so our server cannot be used to probe internal networks); the local version is meant to reach intranet models
const ALLOW_PRIVATE = EDITION === 'local' || process.env.AGENT_ALLOW_PRIVATE_BYO === '1';

const PLANS = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/plans.json'), 'utf8'));
if (process.env.AGENT_TRIAL_TOKENS) for (const k of ['personal', 'enterprise']) PLANS[k].tiers[0].tokens = Number(process.env.AGENT_TRIAL_TOKENS);

db.exec(`
CREATE TABLE IF NOT EXISTS accounts (user_id TEXT PRIMARY KEY, kind TEXT DEFAULT 'personal', org TEXT DEFAULT '', tier TEXT DEFAULT '', model_mode TEXT DEFAULT 'platform', residency TEXT DEFAULT 'cloud', created_at INTEGER, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS byo_models (user_id TEXT PRIMARY KEY, provider TEXT, base TEXT, model TEXT, vision TEXT DEFAULT '', key_enc TEXT DEFAULT '', key_tail TEXT DEFAULT '',
  ok INTEGER DEFAULT 0, tools_ok INTEGER DEFAULT 0, vision_ok INTEGER DEFAULT 0, tested_at INTEGER, note TEXT DEFAULT '', updated_at INTEGER);
CREATE TABLE IF NOT EXISTS egress (seq INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, project_id TEXT DEFAULT '', kind TEXT, dest TEXT, summary TEXT DEFAULT '', bytes INTEGER DEFAULT 0, created_at INTEGER);
CREATE INDEX IF NOT EXISTS egress_u ON egress(user_id, seq);
`);
for (const sql of [`ALTER TABLE llm_log ADD COLUMN user_id TEXT DEFAULT ''`, `ALTER TABLE llm_log ADD COLUMN route TEXT DEFAULT 'platform'`]) { try { db.exec(sql); } catch { /* already there */ } }
try { db.exec(`CREATE INDEX IF NOT EXISTS llm_u ON llm_log(user_id, created_at)`); } catch { /* */ }
// Plan activation bills (demo: nothing is charged), switching back to free takes effect next month, identity checks split into individual / company (2026-12-02, wired into the WebGL interface)
db.exec(`CREATE TABLE IF NOT EXISTS bills (id TEXT PRIMARY KEY, user_id TEXT, number TEXT, plan TEXT, plan_name TEXT, kind TEXT, amount REAL, currency TEXT, method TEXT, invoice TEXT DEFAULT '{}', status TEXT, period TEXT DEFAULT '', created_at INTEGER);
CREATE INDEX IF NOT EXISTS bills_u ON bills(user_id, created_at);`);
for (const sql of [`ALTER TABLE accounts ADD COLUMN pending_tier TEXT DEFAULT ''`, `ALTER TABLE accounts ADD COLUMN pending_at INTEGER DEFAULT 0`, `ALTER TABLE kyc ADD COLUMN kind TEXT DEFAULT 'person'`]) { try { db.exec(sql); } catch { /* already there */ } }

// ───────── Presets for your own model (all OpenAI-compatible; Claude needs the official SDK and is wired separately, not here) ─────────
export const PROVIDERS = {
  qwen: { name: 'Qwen (Alibaba Cloud Model Studio)', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen4-max', vision: 'qwen3-vl-plus' },
  ark: { name: 'Doubao (Volcano Engine Ark)', base: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-2-1-pro-260915', vision: 'doubao-seed-2-1-pro-260915' },
  deepseek: { name: 'DeepSeek', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', vision: '' },
  openai: { name: 'OpenAI-compatible API (Azure, private deployment, other providers)', base: 'https://api.openai.com/v1', model: '', vision: '' },
  local: { name: 'Intranet / local model (Ollama, vLLM)', base: 'http://127.0.0.1:11434/v1', model: '', vision: '', nokey: true, local_only: true },
};

// ───────── Keys are stored encrypted (AES-256-GCM); the master key lives outside the database: ~/.config/equator-agent/vault.key (0600), or AGENT_VAULT_KEY ─────────
let VK = null;
function vk() {
  if (VK) return VK;
  if (process.env.AGENT_VAULT_KEY) return (VK = crypto.createHash('sha256').update(process.env.AGENT_VAULT_KEY).digest());
  const f = path.join(os.homedir(), '.config/equator-agent/vault.key');
  try { const b = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'base64'); if (b.length === 32) return (VK = b); } catch { /* first time */ }
  const k = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, k.toString('base64'), { mode: 0o600 });
  return (VK = k);
}
function seal(s) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', vk(), iv);
  const enc = Buffer.concat([c.update(String(s), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
function unseal(s) {
  if (!s) return '';
  try { const [iv, tag, enc] = s.split('.').map(x => Buffer.from(x, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', vk(), iv); d.setAuthTag(tag); return Buffer.concat([d.update(enc), d.final()]).toString('utf8'); }
  catch { return ''; }   // The master key changed: treat it as no key and ask them to enter it again
}

// ───────── Who is calling: API requests, each round of your agent, reading materials and drafts all run inside "this person's account" ─────────
const ctx = new AsyncLocalStorage();
export const runAs = (uid, fn, pid = '') => uid ? ctx.run({ uid, pid }, fn) : fn();
export const ownerOf = (pid) => one('SELECT user_id FROM projects WHERE id=?', pid)?.user_id || '';

// Accounts that existed before this account system went live (the one the owner demoed on 4350, with lots of projects): "internal (unlimited)", so quotas never block their own demos.
// The go-live time is stored in the database (account_meta.epoch); only browsers opened after it start on the trial tier.
db.exec(`CREATE TABLE IF NOT EXISTS account_meta (k TEXT PRIMARY KEY, v TEXT)`);
run(`INSERT OR IGNORE INTO account_meta(k,v) VALUES('epoch',?)`, String(now()));
const EPOCH = Number(one(`SELECT v FROM account_meta WHERE k='epoch'`).v);
const INTERNAL = { id: 'internal', name: 'Internal (unlimited)', tokens: 0, unlimited: true, price: { CNY: 0, USD: 0 }, unit: 'month', note: 'Accounts from before the account system: internal demos, no quota' };
const isOld = (uid) => (one('SELECT created_at FROM users WHERE id=?', uid)?.created_at ?? Infinity) < EPOCH;

const tiersOf = (kind) => PLANS[kind]?.tiers || PLANS.personal.tiers;
// Online private beta (decided 12-02): with AGENT_DEFAULT_TIER=internal, new accounts are unlimited straight away, and those still on trial tiers are moved over
const ALL_UNLIMITED = process.env.AGENT_DEFAULT_TIER === 'internal';
export function account(uid) {
  let a = one('SELECT * FROM accounts WHERE user_id=?', uid);
  if (!a) {
    const kind = EDITION === 'local' ? 'enterprise' : 'personal';
    run('INSERT OR IGNORE INTO accounts(user_id,kind,org,tier,model_mode,residency,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)', uid, kind, process.env.AGENT_ORG || '', isOld(uid) || ALL_UNLIMITED ? INTERNAL.id : tiersOf(kind)[0].id,
      EDITION === 'local' && !LOCAL_PLATFORM ? 'byo' : 'platform', EDITION, now(), now());
    a = one('SELECT * FROM accounts WHERE user_id=?', uid);
    if (a.org) run('UPDATE users SET name=? WHERE id=? AND name LIKE ?', a.org.slice(0, 30), uid, 'Owner %');   // The local version stored the company name at install time
  }
  // The first version did not single out old accounts: those from before go-live, still on a trial tier and never changed by their owner are moved to "internal" (2026-12-01: the owner's own account with 6 projects had been created on the trial tier this way)
  if (['p_trial', 'e_trial'].includes(a.tier) && a.updated_at === a.created_at && isOld(uid)) { run(`UPDATE accounts SET tier='internal' WHERE user_id=?`, uid); a.tier = 'internal'; }
  if (ALL_UNLIMITED && ['p_trial', 'e_trial'].includes(a.tier)) { run(`UPDATE accounts SET tier='internal' WHERE user_id=?`, uid); a.tier = 'internal'; }
  if (EDITION === 'local' && a.residency !== 'local') { run(`UPDATE accounts SET residency='local' WHERE user_id=?`, uid); a.residency = 'local'; }
  // Switching back to free: takes effect on the 1st of next month
  if (a.pending_tier && a.pending_at && now() >= a.pending_at) { run(`UPDATE accounts SET tier=?, pending_tier='', pending_at=0 WHERE user_id=?`, a.pending_tier, uid); a.tier = a.pending_tier; a.pending_tier = ''; }
  return a;
}
const tierOf = (a) => a.tier === INTERNAL.id ? INTERNAL : tiersOf(a.kind).find(t => t.id === a.tier) || tiersOf(a.kind)[0];
const tierChoices = (uid, kind) => [...(isOld(uid) ? [INTERNAL] : []), ...tiersOf(kind)];
function byoOf(uid, withKey = false) {
  const b = one('SELECT * FROM byo_models WHERE user_id=?', uid);
  if (!b) return null;
  const { key_enc, ...rest } = b;
  return withKey ? { ...rest, key: unseal(key_enc) } : { ...rest, has_key: !!key_enc };
}
const platformAllowed = () => EDITION === 'cloud' || LOCAL_PLATFORM;
const hostOf = (u) => { try { return new URL(u).host; } catch { return String(u || '').slice(0, 60); } };
const isLocalHost = (u) => { try { const h = new URL(u).hostname.replace(/^\[|\]$/g, ''); return /^(localhost|127\.|::1$|0\.0\.0\.0$)/.test(h) || h.endsWith('.localhost'); } catch { return false; } };
function isPrivateHost(u) {
  let h; try { h = new URL(u).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { return true; }
  return isLocalHost(u) || /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|f[cd][0-9a-f]{2}:|fe80:)/.test(h) || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.');
}

// Which route this call takes
//   platform: our model account (counted against this account's quota; background calls with no account context count against nobody)
//   byo: their own model; unset: they chose their own / local but have not set it up (we never quietly switch back to our model)
export function routeFor(who = '') {
  if (String(who).startsWith('party')) {
    // A seller who chose "hosted with your own AI": that seller's agent calls use the seller's own model (logged in the seller's byo usage, not anyone's platform quota)
    try {
      const sl = one(`SELECT s.user_id FROM sellers s JOIN parties p ON p.id=s.party_id WHERE p.short=? AND s.agent_mode='hosted_byo' AND s.live=1`, String(who).slice(6));
      const b = sl && byoOf(sl.user_id, true);
      if (b?.ok) return { kind: 'byo', uid: sl.user_id, pid: '', ...b };
    } catch { /* no sellers table yet */ }
    return { kind: 'platform', uid: '' };
  }
  const st = ctx.getStore();
  if (!st?.uid) return { kind: 'platform', uid: '' };
  const a = account(st.uid);
  if (a.model_mode === 'byo') {
    const b = byoOf(st.uid, true);
    if (!b?.base || !b?.model) return { kind: 'unset', uid: st.uid, pid: st.pid, why: EDITION === 'local' ? 'The private deployment has no AI connected yet' : 'You chose to connect your own AI but have not finished setting it up' };
    return { kind: 'byo', uid: st.uid, pid: st.pid, ...b };
  }
  if (!platformAllowed()) return { kind: 'unset', uid: st.uid, pid: st.pid, why: 'Private deployments do not use Equator\'s AI by default (data would leave the company)' };
  return { kind: 'platform', uid: st.uid, pid: st.pid, tier: a.tier };
}
export const usesByo = () => routeFor('brain').kind === 'byo';

// ───────── Usage and quota (calendar month) ─────────
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
export function usage(uid) {
  const q = (route) => one(`SELECT COUNT(*) calls, COALESCE(SUM(prompt_tokens),0) pin, COALESCE(SUM(completion_tokens),0) pout FROM llm_log WHERE user_id=? AND route=? AND created_at>=? AND ok=1`, uid, route, monthStart());
  const p = q('platform'), b = q('byo');
  return { platform: { calls: p.calls, tokens: p.pin + p.pout, pin: p.pin, pout: p.pout }, byo: { calls: b.calls, tokens: b.pin + b.pout, pin: b.pin, pout: b.pout } };
}
const fmtTok = (n) => n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
export function quotaGuard(rt) {
  if (!QUOTA_ON || rt.kind !== 'platform' || !rt.uid) return;
  const t = tierOf(account(rt.uid));
  if (t.unlimited) return;
  if (usage(rt.uid).platform.tokens >= t.tokens) throw Object.assign(new Error(`The "${t.name}" AI quota for this month is used up (${fmtTok(t.tokens)} tokens)`), { code: 'quota' });
}

// Every model call is logged (used by llm.js and by your own model below); calls leaving this machine go into the outbound record (only where, how many tokens and how big; never the content)
export function logCall({ rt = null, who, model, secs, pin = 0, pout = 0, ok, error = '', base = '', bytes = 0 }) {
  const uid = rt?.uid || '', route = rt?.kind === 'byo' ? 'byo' : 'platform';
  run('INSERT INTO llm_log(who,model,secs,prompt_tokens,completion_tokens,ok,error,created_at,user_id,route) VALUES(?,?,?,?,?,?,?,?,?,?)', who, model, secs, pin, pout, ok ? 1 : 0, error, now(), uid, route);
  if (uid && base && !isLocalHost(base)) egress(uid, rt.pid || '', 'model', `${route === 'byo' ? 'Your model' : 'Platform model'} · ${hostOf(base)}`, `${who} · ${model} · ${pin + pout} tokens${ok ? '' : ' · failed ' + error}`, bytes);
}
function egress(uid, pid, kind, dest, summary, bytes) {
  try { run('INSERT INTO egress(user_id,project_id,kind,dest,summary,bytes,created_at) VALUES(?,?,?,?,?,?,?)', uid, pid || '', kind, dest, String(summary || '').slice(0, 300), bytes || 0, now()); } catch { /* a logging failure never blocks the work */ }
}
// RFQs / messages your agent sends to the other side (called in store.post): the part of A2A that has to leave the machine
export function recordOutbound(thread_id, text, payload) {
  try {
    const t = one('SELECT t.project_id, p.user_id, pa.short FROM threads t JOIN projects p ON p.id=t.project_id LEFT JOIN parties pa ON pa.id=t.party_id WHERE t.id=?', thread_id);
    if (!t) return;
    const bytes = Buffer.byteLength(String(text)) + (payload ? Buffer.byteLength(JSON.stringify(payload)) : 0);
    egress(t.user_id, t.project_id, payload?.kind === 'rfq' ? 'rfq' : 'message', `Equator network -> ${t.short || 'the other side'}`, String(text).replace(/\s+/g, ' ').slice(0, 160), bytes);
  } catch { /* */ }
}
// Image generation sends the description to the image service: not in the local version (platform models off)
export function imagesAllowed(pid) {
  const a = account(ownerOf(pid) || '_');
  return !(a.residency === 'local' && !LOCAL_PLATFORM);
}
export function recordImage(pid, prompt, host = 'ark.cn-beijing.volces.com') {
  const uid = ownerOf(pid); if (uid) egress(uid, pid, 'image', `Image service · ${host}`, String(prompt || '').slice(0, 160), Buffer.byteLength(String(prompt || '')));
}

// ───────── Your own model: calls and tests ─────────
// onDelta: passed in when streaming is wanted; only a real text/event-stream reply is read as a stream (readStream rebuilds one normal reply); a plain JSON reply is read as usual without callbacks
async function post(b, body, timeout, onDelta = null) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  const payload = JSON.stringify(body), t0 = Date.now();
  try {
    const r = await fetch(b.base.replace(/\/+$/, '') + '/chat/completions', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', ...(b.key ? { authorization: 'Bearer ' + b.key } : {}) }, body: payload });
    const sse = onDelta && r.ok && /text\/event-stream/i.test(r.headers.get('content-type') || '');
    const j = sse ? await readStream(r, onDelta) : await r.json().catch(() => ({}));
    return { status: r.status, ok: r.ok, j, secs: (Date.now() - t0) / 1000, bytes: payload.length };
  } finally { clearTimeout(t); }
}
function bodyFor(b, model, { messages, tools, temperature, maxTokens, json }) {
  const body = { model, messages, temperature };
  if (maxTokens) body.max_tokens = maxTokens; else if (b.provider === 'ark') body.max_tokens = 16384;
  if (tools?.length) body.tools = tools;
  if (json && ['ark', 'openai', 'deepseek'].includes(b.provider)) body.response_format = { type: 'json_object' };
  if (b.provider === 'ark') body.thinking = { type: 'disabled' };
  if (b.provider === 'qwen' && !/vl|omni/.test(model)) body.enable_thinking = false;
  return body;
}
// Errors from your model: we never quietly switch back to ours (people bring their own model precisely to keep their data from us); tell them directly
export async function callByo(rt, { who, role, messages, tools, temperature = 0.3, timeout = 180000, maxTokens, json = false, onDelta = null }) {
  const model = role === 'vision' ? rt.vision : rt.model;
  if (!model) throw Object.assign(new Error('Your model has no vision model configured'), { code: 'novision' });
  const body = bodyFor(rt, model, { messages, tools, temperature, maxTokens, json });
  // Streaming (the owner wants to "see what the AI is doing"): first ask for usage with stream_options; if they return 400, drop stream_options and retry; another 400 means no streaming
  let stream = onDelta ? 2 : 0, lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    let fatal = false;
    try {
      const req = stream ? { ...body, stream: true, ...(stream === 2 ? { stream_options: { include_usage: true } } : {}) } : body;
      const r = await post(rt, req, timeout, stream ? onDelta : null);
      if (!r.ok && r.status === 400 && stream) { stream--; attempt--; continue; }   // Streaming parameters not accepted: step down and retry; does not count as a retry
      const u = r.j.usage || {};
      logCall({ rt, who, model, secs: r.secs, pin: u.prompt_tokens || 0, pout: u.completion_tokens || 0, ok: r.ok, error: r.ok ? '' : String(r.status), base: rt.base, bytes: r.bytes });
      if (r.ok) { if (!rt.ok) run('UPDATE byo_models SET ok=1, note=? WHERE user_id=?', '', rt.uid); return r.j.choices?.[0]?.message || {}; }
      lastErr = Object.assign(new Error(`Your model (${hostOf(rt.base)}) returned ${r.status}: ${JSON.stringify(r.j.error || r.j).slice(0, 200)}`), { code: 'byo' });
      fatal = r.status !== 429 && r.status < 500;
    } catch (e) {
      lastErr = Object.assign(new Error(`Cannot reach your model (${hostOf(rt.base)}): ${e.name === 'AbortError' ? 'timed out' : e.cause?.code || e.message}`), { code: 'byo' });
    }
    if (fatal) break;
    await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
  }
  run('UPDATE byo_models SET ok=0, note=? WHERE user_id=?', lastErr.message.slice(0, 300), rt.uid);
  throw lastErr;
}

const PING = { type: 'function', function: { name: 'ping', description: 'Connection test: send the number back unchanged', parameters: { type: 'object', properties: { n: { type: 'integer' } }, required: ['n'] } } };
export async function testByo(uid) {
  const b = byoOf(uid, true);
  need(b?.base && b?.model, 'no_byo', 'Fill in the model address and model name first');
  const rt = { ...b, uid, kind: 'byo', pid: '' };
  const out = { chat: false, tools: false, vision: null, secs: 0, note: '' };
  try {
    const r = await post(b, bodyFor(b, b.model, { messages: [{ role: 'user', content: 'This is a connection test. Call the ping tool with n = 1; no need to say anything.' }], tools: [PING], temperature: 0, maxTokens: 200 }), 60000);
    const u = r.j.usage || {};
    logCall({ rt, who: 'byo-test', model: b.model, secs: r.secs, pin: u.prompt_tokens || 0, pout: u.completion_tokens || 0, ok: r.ok, error: r.ok ? '' : String(r.status), base: b.base, bytes: r.bytes });
    out.secs = r.secs;
    if (!r.ok) out.note = `Returned ${r.status}: ${JSON.stringify(r.j.error || r.j).slice(0, 200)}`;
    else {
      out.chat = true;
      const call = r.j.choices?.[0]?.message?.tool_calls?.[0];
      out.tools = call?.function?.name === 'ping';
      if (!out.tools) out.note = 'It can chat but did not call the tool. Your agent works through tools (sending RFQs, showing decision cards), so this model cannot be used. Switch to a model that supports function calling.';
    }
  } catch (e) { out.note = `Cannot connect: ${e.name === 'AbortError' ? 'no reply in 60 seconds' : e.cause?.code || e.message}`; }
  if (out.chat && b.vision) {
    try {
      const img = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(ROOT, 'web/examples/hamster-dango.jpg')).toString('base64');
      const r = await post(b, bodyFor(b, b.vision, { messages: [{ role: 'user', content: [{ type: 'text', text: 'What is in the image? Five words at most.' }, { type: 'image_url', image_url: { url: img } }] }], temperature: 0, maxTokens: 30 }), 60000);
      const u = r.j.usage || {};
      logCall({ rt, who: 'byo-test', model: b.vision, secs: r.secs, pin: u.prompt_tokens || 0, pout: u.completion_tokens || 0, ok: r.ok, error: r.ok ? '' : String(r.status), base: b.base, bytes: r.bytes });
      out.vision = r.ok && !!r.j.choices?.[0]?.message?.content;
      if (!out.vision) out.note = (out.note ? out.note + '; ' : '') + `Vision model unavailable (${r.status}): images in materials are read by on-device OCR only`;
    } catch (e) { out.vision = false; out.note = (out.note ? out.note + '; ' : '') + 'Cannot reach the vision model: images in materials are read by on-device OCR only'; }
  }
  const ok = out.chat && out.tools;
  run('UPDATE byo_models SET ok=?, tools_ok=?, vision_ok=?, tested_at=?, note=? WHERE user_id=?', ok ? 1 : 0, out.tools ? 1 : 0, out.vision ? 1 : 0, now(), out.note.slice(0, 300), uid);
  return { ok, ...out };
}

// ───────── For the page ─────────
const STAYS = ['The brief (every item, the reasoning, every signed-off version)', 'The material you upload: drawings, photos, PDFs, videos, and what was read from them', 'Your whole conversation with the agent, its plan and every step it took', 'Preferences the agent remembers (delivery address, payment terms, floor price)', 'Keys for AI accounts (stored encrypted)'];
const LEAVES = ['RFQs and messages to factories: only signed-off content is sent, and private items such as budget and floor price are blocked by the system first', 'Orders and payment instructions: money goes through escrow at a licensed institution', 'Calls to the AI you chose: with an intranet model nothing leaves the company'];
const kindView = (k) => ({ label: PLANS[k].label, desc: PLANS[k].desc, fit: PLANS[k].fit, login: PLANS[k].login, pay: PLANS[k].pay });
export function accountView(uid) {
  const a = account(uid), t = tierOf(a), u = usage(uid), b = byoOf(uid), rt = runAs(uid, () => routeFor('brain'));
  const per = PLANS.per_project || 700000;
  const left = t.unlimited ? Infinity : Math.max(0, t.tokens - u.platform.tokens);
  const eg = one(`SELECT COUNT(*) n, COALESCE(SUM(bytes),0) bytes FROM egress WHERE user_id=?`, uid);
  const byKind = Object.fromEntries(all(`SELECT kind, COUNT(*) n FROM egress WHERE user_id=? GROUP BY kind`, uid).map(r => [r.kind, r.n]));
  const status = rt.kind === 'unset' ? 'unset' : rt.kind === 'byo' ? (b?.ok ? 'ok' : b?.tested_at ? 'byo_err' : 'untested') : (QUOTA_ON && left <= 0 ? 'quota' : 'ok');
  return {
    edition: EDITION, platform_allowed: platformAllowed(), quota_on: QUOTA_ON, allow_private: ALLOW_PRIVATE,
    identity: { kind: a.kind, org: a.org, ...kindView(a.kind) },
    kinds: { personal: kindView('personal'), enterprise: kindView('enterprise') },
    // How to choose (five common situations -> combinations), the price list and unavailable combinations all come from plans.json
    catalog: { presets: PLANS.presets, not_offered: PLANS.not_offered, overage: PLANS.overage, per_project: PLANS.per_project,
      personal: { label: PLANS.personal.label, tiers: PLANS.personal.tiers, byo: PLANS.personal.byo },
      enterprise: { label: PLANS.enterprise.label, tiers: PLANS.enterprise.tiers, byo: PLANS.enterprise.byo, local: PLANS.enterprise.local } },
    model: {
      mode: a.model_mode, tier: t.id, status, why: rt.why || '',
      tiers: tierChoices(uid, a.kind).map(x => ({ ...x, projects: x.unlimited ? null : Math.round(x.tokens / per) })),
      byo_plan: PLANS[a.kind].byo, local_plan: PLANS[a.kind].local || null,
      byo: b ? { provider: b.provider, provider_name: PROVIDERS[b.provider]?.name || b.provider, base: b.base, model: b.model, vision: b.vision, has_key: b.has_key, key_tail: b.key_tail, ok: !!b.ok, tools_ok: !!b.tools_ok, vision_ok: !!b.vision_ok, tested_at: b.tested_at, note: b.note, local: isLocalHost(b.base) } : null,
      providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { ...v, usable: !v.local_only || ALLOW_PRIVATE }])),
      showing: rt.kind === 'byo' ? { name: PROVIDERS[rt.provider]?.name || rt.provider, brain: rt.model, vision: rt.vision || '' } : null,
    },
    usage: t.unlimited ? { month: new Date().toISOString().slice(0, 7), ...u, unlimited: true, allowance: null, left: null, pct: 0, projects_left: null, per_project: per }
      : { month: new Date().toISOString().slice(0, 7), ...u, allowance: t.tokens, left, pct: t.tokens ? Math.min(100, Math.round(u.platform.tokens / t.tokens * 100)) : 0, projects_left: Math.floor(left / per), per_project: per },
    data: { residency: a.residency, dir: EDITION === 'local' ? DATA : '', stays: STAYS, leaves: LEAVES, egress: { total: eg.n, bytes: eg.bytes, by_kind: byKind } },
    verify: (() => { const k = one('SELECT status, kind FROM kyc WHERE user_id=?', uid); return k ? { status: k.status, kind: k.kind || 'person' } : null; })(),
    billing: {
      pending: a.pending_tier ? { tier: a.pending_tier, name: tierChoices(uid, a.kind).find(x => x.id === a.pending_tier)?.name || '', at: a.pending_at } : null,
      bills: all('SELECT number, plan, plan_name, kind, amount, currency, method, invoice, status, created_at FROM bills WHERE user_id=? ORDER BY created_at DESC LIMIT 8', uid).map(x => ({ ...x, invoice: J(x.invoice, {}) })),
    },
  };
}

// The account changed (quota topped up, model connected): projects that stopped because of the model carry on
function resume(uid, wakeBuyer, why) {
  for (const p of all(`SELECT id FROM projects WHERE user_id=? AND fails>0`, uid)) {
    run('UPDATE projects SET fails=0 WHERE id=?', p.id);
    wakeBuyer(p.id, { type: 'owner_message', text: why }, { owner: true, delay: 1200 });
  }
}

// What to tell the owner when it stops (used by buyer.js catch)
const DOWN = {
  quota: { en: 'This month’s AI allowance in your plan is used up, so your agent has paused. Use the buttons below to upgrade or connect your own AI; it resumes right away.' },
  byo: { en: 'Your own AI is not responding, so your agent has paused (we did not switch to Equator’s AI; your data was not sent anywhere): ' },
  unset: { en: 'No AI is connected yet, so your agent has paused: ' },
};
export function downText(e) {
  const d = DOWN[e.code]; if (!d) return '';
  return e.code === 'quota' ? d.en : d.en + e.message + '. Open the avatar menu at the top right -> "Account & plan" to check.';
}
export const ACCOUNT_CODES = ['quota', 'byo', 'unset', 'novision'];

// ───────── Routes (merged into the route table by api.js) ─────────
const cleanStr = (s, n) => String(s ?? '').trim().slice(0, n);
export const ACCOUNT_ROUTES = (json, { wakeBuyer }) => [
  ['GET', /^\/api\/account$/, async (req, u, user) => accountView(user.id)],
  // Who you are: changes identity only, not model or data settings (the quota tier moves to the matching tier of that kind)
  ['POST', /^\/api\/account\/identity$/, async (req, u, user) => {
    const { kind, org } = await json(req);
    need(['personal', 'enterprise'].includes(kind), 'bad_kind', 'Individual or company?');
    need(EDITION !== 'local' || kind === 'enterprise', 'local_enterprise', 'Private deployments are for companies');
    if (kind === 'enterprise') need(cleanStr(org, 60), 'no_org', 'Add the company name');
    setIdentity(user.id, kind, org);
    return accountView(user.id);
  }],
  // Whose model: our quota (choose a tier) / your own model
  ['POST', /^\/api\/account\/model$/, async (req, u, user) => {
    const { mode, tier } = await json(req);
    const a = account(user.id);
    if (mode === 'platform') {
      need(platformAllowed(), 'local_no_platform', 'Private deployments do not use Equator\'s AI by default (data would leave the company). Turning it on needs your written consent and is done by us at deployment');
      const t = tier ? tierChoices(user.id, a.kind).find(x => x.id === tier) : tierOf(a);
      need(t, 'bad_tier', 'No such tier');
      run(`UPDATE accounts SET model_mode='platform', tier=?, pending_tier='', pending_at=0, updated_at=? WHERE user_id=?`, t.id, now(), user.id);   // Also used to cancel "switch back to free next month"
    } else if (mode === 'byo') {
      run(`UPDATE accounts SET model_mode='byo', updated_at=? WHERE user_id=?`, now(), user.id);
    } else need(false, 'bad_mode');
    resume(user.id, wakeBuyer, '(The account\'s model settings are updated: carrying on with what was left)');
    return accountView(user.id);
  }],
  // Your own model: save -> test at once (connected and able to call tools means set up) -> switch to it once set up
  ['POST', /^\/api\/account\/byo$/, async (req, u, user) => {
    const { provider, base, model, vision = '', key, activate = true } = await json(req);   // activate=false: save and test only; activation goes through the plan step (as the web page does)
    const pv = PROVIDERS[provider]; need(pv, 'bad_provider', 'Pick a provider');
    const b = cleanStr(base || pv.base, 300).replace(/\/+$/, '');
    need(/^https?:\/\/[^\s/]+/.test(b), 'bad_base', 'The address must start with http:// or https://');
    need(ALLOW_PRIVATE || !isPrivateHost(b), 'private_base', 'The cloud version cannot reach your intranet addresses. To use an intranet model, choose private deployment (the whole system installed on your own servers)');
    need(!/^http:/.test(b) || isPrivateHost(b), 'plain_http', 'Public addresses must use https (keys must not cross the network in plain text)');
    const m = cleanStr(model, 120); need(m, 'no_model', 'Fill in the model name');
    const prev = one('SELECT key_enc, key_tail FROM byo_models WHERE user_id=?', user.id);
    const k = key == null ? null : cleanStr(key, 400);
    need(pv.nokey || k || prev?.key_enc, 'no_key', 'Fill in the key (API key)');
    const enc = k ? seal(k) : k === '' ? '' : prev?.key_enc || '', tail = k ? k.slice(-4) : k === '' ? '' : prev?.key_tail || '';
    run(`INSERT INTO byo_models(user_id,provider,base,model,vision,key_enc,key_tail,ok,tools_ok,vision_ok,tested_at,note,updated_at) VALUES(?,?,?,?,?,?,?,0,0,0,NULL,'',?)
      ON CONFLICT(user_id) DO UPDATE SET provider=excluded.provider, base=excluded.base, model=excluded.model, vision=excluded.vision, key_enc=excluded.key_enc, key_tail=excluded.key_tail, ok=0, tools_ok=0, vision_ok=0, tested_at=NULL, note='', updated_at=excluded.updated_at`,
      user.id, provider, b, m, cleanStr(vision, 120), enc, tail, now());
    const test = await testByo(user.id);
    if (test.ok && activate) { run(`UPDATE accounts SET model_mode='byo', updated_at=? WHERE user_id=?`, now(), user.id); resume(user.id, wakeBuyer, '(Your model is connected: carrying on with what was left)'); }
    return { test, account: accountView(user.id) };
  }],
  // Plan activation: choose a tier -> payment method -> invoice -> confirm payment (demo: nothing charged, a bill is recorded). Paid plans take effect at once; switching from paid back to free takes effect on the 1st of next month
  ['POST', /^\/api\/account\/subscribe$/, async (req, u, user) => {
    const { plan, method = '', invoice = {} } = await json(req);
    const a = account(user.id), isByo = plan === 'byo', bp = PLANS[a.kind].byo;
    const t = isByo ? null : tierChoices(user.id, a.kind).find(x => x.id === plan);
    need(isByo || t, 'bad_plan', 'No such plan');
    if (isByo) need(byoOf(user.id)?.ok, 'byo_not_ready', 'Connect your own AI first (and test it), then activate');
    else need(platformAllowed(), 'local_no_platform', 'Private deployments do not use Equator\'s AI by default (data would leave the company)');
    const price = isByo ? bp.price : t.price, paid = (price?.CNY || 0) > 0;
    const cur = tierOf(a), curPaid = a.model_mode === 'platform' && (cur.price?.CNY || 0) > 0;
    if (!paid) {
      if (curPaid) {   // Already paid this month: used until month end, changed from the 1st of next month
        const d = new Date(), at = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
        run(`UPDATE accounts SET pending_tier=?, pending_at=?, updated_at=? WHERE user_id=?`, t.id, at, now(), user.id);
        return { pending: true, account: accountView(user.id) };
      }
      run(`UPDATE accounts SET model_mode=?, tier=?, pending_tier='', pending_at=0, updated_at=? WHERE user_id=?`, isByo ? 'byo' : 'platform', isByo ? a.tier : t.id, now(), user.id);
      resume(user.id, wakeBuyer, '(Your plan is updated: carrying on with what was left)');
      return { account: accountView(user.id) };
    }
    const METHODS = { alipay: 'Alipay', wechat: 'WeChat Pay', card: 'Bank card', intl_card: 'International credit card (USD)', transfer: 'Bank transfer' };
    need(METHODS[method], 'bad_method', 'Pick a payment method');
    if (method === 'transfer') need(a.kind === 'enterprise', 'transfer_company', 'Bank transfer is for companies only');
    const inv = { type: ['none', 'normal', 'special', 'intl'].includes(invoice.type) ? invoice.type : 'none', title: cleanStr(invoice.title, 80), tax_id: cleanStr(invoice.tax_id, 30).toUpperCase() };
    if (inv.type === 'normal' || inv.type === 'intl') need(inv.title, 'no_title', 'Add the invoice title');
    if (inv.type === 'special') {
      need(a.kind === 'enterprise', 'special_company', 'Special VAT invoices are only issued to companies');
      need(one(`SELECT 1 FROM kyc WHERE user_id=? AND kind='company' AND status='verified'`, user.id), 'need_kyb', 'Complete company verification before a special VAT invoice');
      need(inv.title && /^[0-9A-Z]{15,20}$/.test(inv.tax_id), 'bad_tax_id', 'Add the company name and a 15-20 character tax ID');
    }
    const usd = method === 'intl_card', months = !isByo && t.annual ? 12 : 1;
    const amount = (usd ? price.USD : price.CNY) * months, currency = usd ? 'USD' : 'CNY';
    const number = nextNumber('SUB'), name = isByo ? bp.name : t.name;
    run('INSERT INTO bills(id,user_id,number,plan,plan_name,kind,amount,currency,method,invoice,status,period,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
      rid('bill'), user.id, number, plan, name, months === 12 ? 'annual' : 'monthly', amount, currency, METHODS[method], S(inv), 'paid_demo', months === 12 ? 'one year' : 'one month', now());
    run(`UPDATE accounts SET model_mode=?, tier=?, pending_tier='', pending_at=0, updated_at=? WHERE user_id=?`, isByo ? 'byo' : 'platform', isByo ? a.tier : t.id, now(), user.id);
    resume(user.id, wakeBuyer, '(Your plan is active: carrying on with what was left)');
    return { bill: { number, amount, currency, plan_name: name, method: METHODS[method], invoice: inv, period: months === 12 ? 'one year' : 'one month' }, account: accountView(user.id) };
  }],
  // Identity check before the first payment (demo: one click): individual ID / company verification
  ['POST', /^\/api\/account\/verify$/, async (req, u, user) => {
    const { kind } = await json(req);
    need(['person', 'company'].includes(kind), 'bad_kind', 'Individual ID or company verification?');
    const a = account(user.id);
    if (kind === 'company') need(a.kind === 'enterprise' && a.org, 'need_org', 'Under "Using it as", choose company and fill in the company name first');
    const name = kind === 'company' ? a.org : one('SELECT name FROM users WHERE id=?', user.id)?.name || '';
    run(`INSERT INTO kyc(user_id,name,status,created_at,kind) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name, status=excluded.status, kind=excluded.kind`, user.id, name, 'verified', now(), kind);
    return { verify: { status: 'verified', kind }, account: accountView(user.id) };
  }],
  ['POST', /^\/api\/account\/byo\/test$/, async (req, u, user) => {
    const test = await testByo(user.id);
    if (test.ok && account(user.id).model_mode === 'byo') resume(user.id, wakeBuyer, '(Your model is connected: carrying on with what was left)');
    return { test, account: accountView(user.id) };
  }],
  ['POST', /^\/api\/account\/byo\/delete$/, async (req, u, user) => {
    run('DELETE FROM byo_models WHERE user_id=?', user.id);
    if (platformAllowed()) run(`UPDATE accounts SET model_mode='platform', updated_at=? WHERE user_id=?`, now(), user.id);
    return accountView(user.id);
  }],
  // Outbound record: latest 200; ?csv=1 exports
  ['GET', /^\/api\/account\/egress$/, async (req, u, user) => {
    const rows = all(`SELECT e.seq, e.project_id, p.title, e.kind, e.dest, e.summary, e.bytes, e.created_at FROM egress e LEFT JOIN projects p ON p.id=e.project_id WHERE e.user_id=? ORDER BY e.seq DESC LIMIT ?`, user.id, u.searchParams.get('csv') ? 100000 : 200);
    if (!u.searchParams.get('csv')) return { rows };
    const q = (s) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
    const csv = '﻿Time,Project,Type,Destination,Summary,Bytes\n' + rows.reverse().map(r => [new Date(r.created_at).toLocaleString('en-GB', { hour12: false }), r.title || r.project_id, r.kind, r.dest, r.summary, r.bytes].map(q).join(',')).join('\n');
    const dir = path.join(DATA, 'exports'); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `egress-${user.id}.csv`); fs.writeFileSync(f, csv);
    return { stream: f, mime: 'text/csv; charset=utf-8', name: `outbound-record-${new Date().toISOString().slice(0, 10)}.csv`, download: true };
  }],
];

// Individual or company (also used at sign-up). Individual and company are two different contracts: changing it moves the plan back to that kind's free tier; re-activate under the new name if needed (internal accounts unchanged)
export function setIdentity(uid, kind, org) {
  const a = account(uid);
  const tier = a.tier === INTERNAL.id ? INTERNAL.id : kind === a.kind ? a.tier : tiersOf(kind)[0].id;
  run(`UPDATE accounts SET kind=?, org=?, tier=?, pending_tier='', pending_at=0, updated_at=? WHERE user_id=?`, kind, kind === 'enterprise' ? cleanStr(org, 60) : '', tier, now(), uid);
  if (kind === 'enterprise') run('UPDATE users SET name=? WHERE id=? AND name LIKE ?', cleanStr(org, 30), uid, 'Owner %');
}
