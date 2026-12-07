// Models: Alibaba Cloud Model Studio (Qwen) and Volcano Engine Ark (Doubao), both OpenAI-compatible. Keys are read only from local env files, never printed or written into any output.
//   Your agent (the brain): qwen4-max / doubao-seed-2-1-pro; the factory / service-provider agents use the same; vision: qwen3-vl-plus / Doubao.
import fs from 'node:fs';
import os from 'node:os';
import { run, now } from './db.js';
// Route by account (2026-12-01): calls for your side -> our quota / your own model; the other side's agents (party:*) always use the platform. See accounts.js
import { routeFor, quotaGuard, logCall, callByo, usesByo, ACCOUNT_CODES } from './accounts.js';

// Two providers in turn: AGENT_LLM=ark uses Volcano Engine Ark (Doubao) first; the default is Qwen first. When one is in arrears or the key is wrong, it is marked "unavailable for now" and the other is used;
// when neither works, the top bar shows "agent offline", a probe runs every 3 minutes, and queued work resumes once one is back (2026-12-01: both accounts went into arrears one after the other and buyers only saw "cannot connect").
const P = {
  qwen: { base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', brain: 'qwen4-max', party: 'qwen4-max', vision: 'qwen3-vl-plus', fast: 'qwen-flash', name: 'Qwen',
    files: ['/.config/equator-agent/llm.env', '/.config/equator-port/llm.env', '/.config/qnps/dashscope.env'] },
  // fast: for the first "got it" line (2026-12-02: doubao-seed-2-1-lite gives the first token in 1.3 s, finishes in 1.6 s)
  ark: { base: 'https://ark.cn-beijing.volces.com/api/v3', brain: 'doubao-seed-2-1-pro-260915', party: 'doubao-seed-2-1-pro-260915', vision: 'doubao-seed-2-1-pro-260915', fast: 'doubao-seed-2-1-lite-260915', name: 'Doubao',
    files: ['/.config/equator-agent/ark.env', '/.config/qnps/key-20261114-unidentified.env'] },
};
const FIRST = process.env.AGENT_LLM === 'ark' ? 'ark' : 'qwen';
if (process.env.AGENT_LLM_BASE) P[FIRST].base = process.env.AGENT_LLM_BASE;
for (const r of ['brain', 'party', 'vision']) { const v = process.env['AGENT_' + r.toUpperCase() + '_MODEL']; if (v) P[FIRST][r] = v; }
const ORDER = process.env.AGENT_LLM_ONLY ? [FIRST] : [FIRST, FIRST === 'ark' ? 'qwen' : 'ark'];
export const PROVIDER = FIRST;
// Callers pass a role; which provider and model is decided below
export const BRAIN_MODEL = 'brain', PARTY_MODEL = 'party', VISION_MODEL = 'vision', FAST_MODEL = 'fast';
// Thinking mode is off by default (slow); AGENT_THINK=1 turns it on and the model's thinking streams into project.live.think
const THINK = process.env.AGENT_THINK === '1';

const keys = {};
function keyOf(pv) {
  if (pv in keys) return keys[pv];
  let k = null;
  if (pv === FIRST && process.env.AGENT_LLM_KEY) k = process.env.AGENT_LLM_KEY;
  for (const f of P[pv].files) {
    if (k) break;
    try {
      const line = fs.readFileSync(os.homedir() + f, 'utf8').split('\n').find(l => /^[A-Z_]*API_KEY=/.test(l));
      if (line) k = line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
    } catch { /* no such file */ }
  }
  return (keys[pv] = k);
}
export const llmKey = () => keyOf(FIRST);
const down = new Map();          // Which provider is unavailable for now: { until, reason }
const usable = (pv) => keyOf(pv) && !(down.get(pv)?.until > Date.now());
const current = () => ORDER.find(usable) || null;
export const offline = () => process.env.AGENT_NO_LLM === '1' || (!ORDER.some(keyOf) && !usesByo());
// Account problems (arrears, wrong key): switching provider helps, retrying does not
const ACCOUNT = /overdue|arrearage|good standing|insufficient|quota|InvalidApiKey|invalid api key|unauthori[sz]ed|AuthenticationError|AccessDenied/i;
function markDown(pv, reason) { down.set(pv, { until: Date.now() + 10 * 60000, reason }); console.error(`[llm] ${P[pv].name} unavailable for now (${reason}), ${current() ? 'switching to ' + P[current()].name : 'no provider available'}`); watchRecovery(); }

// Used by the top bar and the agent page
export function health() {
  const pv = current();
  return { ok: !!pv && !offline(), provider: pv, name: pv ? P[pv].name : '', brain: pv ? P[pv].brain : '', party: pv ? P[pv].party : '',
    down: [...down.entries()].filter(([, d]) => d.until > Date.now()).map(([k, d]) => ({ provider: P[k].name, reason: d.reason })) };
}
// Called when a provider is back (engine registers it: resume queued work)
const recoverFns = [];
export const onRecover = (fn) => recoverFns.push(fn);
let watching = null, allDown = false;
function watchRecovery() {
  if (!current()) allDown = true;
  if (watching) return;
  watching = setInterval(async () => {
    for (const pv of ORDER) if (keyOf(pv) && down.has(pv)) { down.delete(pv); await probe(pv); }
    if (!current()) return;
    if (!down.size) { clearInterval(watching); watching = null; }
    if (allDown) { allDown = false; console.error('[llm] model back: ' + P[current()].name); for (const f of recoverFns) try { f(); } catch { /* */ } }
  }, Number(process.env.AGENT_PROBE_MS || 180000));
  watching.unref?.();   // Does not keep the process alive (scripts exit as usual)
}
// Probe whether this provider works (a few-character request, costs next to nothing)
export async function probe(pv = current() || FIRST) {
  if (!keyOf(pv)) return false;
  try {
    const body = { model: P[pv].brain, messages: [{ role: 'user', content: 'ok' }], max_tokens: 2 };
    if (pv === 'ark') body.thinking = { type: 'disabled' }; else body.enable_thinking = false;
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
    const r = await fetch(P[pv].base + '/chat/completions', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + keyOf(pv) }, body: JSON.stringify(body) }).finally(() => clearTimeout(t));
    if (r.ok) { down.delete(pv); return true; }
    const j = await r.json().catch(() => ({}));
    const msg = JSON.stringify(j.error || j);
    if (ACCOUNT.test(msg) || [401, 403].includes(r.status)) markDown(pv, /overdue|arrearage|good standing|insufficient|quota/i.test(msg) ? 'account in arrears' : 'wrong key');
    return false;
  } catch { return true; }   // A network hiccup does not mean the provider is down
}
export async function probeAll() { for (const pv of ORDER) if (keyOf(pv)) await probe(pv); return health(); }

// One completion (with tools), retried on failure; each call is logged (time, tokens) and visible on the agent page
// onDelta: if given, stream (2026-12-02 "I want to see what the AI is doing"); called on every chunk with { text, think, tool } (full text so far)
export async function complete({ who = 'brain', model = BRAIN_MODEL, messages, tools, temperature = 0.3, timeout = 180000, maxTokens, json = false, onDelta = null }) {
  const role = ['brain', 'party', 'vision', 'fast'].includes(model) ? model : null;
  // Their own model: use their endpoint (no fallback to ours on error); own / local model chosen but not set up: stop and tell them; ours: check this month's quota first
  const rt = routeFor(who);
  if (rt.kind === 'byo') return callByo(rt, { who, role: role || 'brain', messages, tools, temperature, timeout, maxTokens, json, onDelta });   // Their own model streams too (readStream inside callByo)
  if (rt.kind === 'unset') throw Object.assign(new Error(rt.why), { code: 'unset' });
  quotaGuard(rt);
  let lastErr;
  for (let attempt = 0, hops = 0; attempt < 7; attempt++) {
    const pv = current();
    if (!pv) throw Object.assign(new Error(offline() ? 'No model key: put DASHSCOPE_API_KEY=... in ~/.config/equator-agent/llm.env' : 'Both model accounts are unavailable for now (' + health().down.map(d => d.provider + d.reason).join(', ') + ')'), { code: 'nobrain' });
    if (attempt >= 3 && !/429/.test(String(lastErr?.message))) break;   // Only rate limits (429) get extra waits; other errors at most 3 tries
    const ARK = pv === 'ark', mdl = role ? P[pv][role] : model;
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
    const t0 = Date.now();
    try {
      const body = { model: mdl, messages, temperature };
      if (maxTokens || ARK) body.max_tokens = maxTokens || 16384;   // Ark's default output is short; long JSON gets cut off
      if (json && ARK) body.response_format = { type: 'json_object' };   // Ark's strict JSON (Qwen's JSON mode often returns only an array, so only for Ark)
      const think = THINK && role === 'brain';
      if (ARK) body.thinking = { type: think ? 'enabled' : 'disabled' };
      else if (!/vl|omni/.test(mdl)) body.enable_thinking = think;
      if (tools?.length) { body.tools = tools; body.parallel_tool_calls = true; }
      if (onDelta) { body.stream = true; body.stream_options = { include_usage: true }; }
      const r = await fetch(P[pv].base + '/chat/completions', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + keyOf(pv) }, body: JSON.stringify(body) });
      const j = onDelta && r.ok ? await readStream(r, onDelta) : await r.json().catch(() => ({}));
      const u = j.usage || {};
      logCall({ rt, who, model: mdl, secs: (Date.now() - t0) / 1000, pin: u.prompt_tokens || 0, pout: u.completion_tokens || 0, ok: r.ok, error: r.ok ? '' : String(r.status), base: P[pv].base, bytes: JSON.stringify(body).length });
      if (r.ok) return j.choices?.[0]?.message || {};
      const msg = JSON.stringify(j.error || j);
      lastErr = new Error(`Model error ${r.status}: ${msg.slice(0, 240)}`);
      // Arrears / wrong key: disable this provider for now and switch at once (does not count as a retry)
      if ([401, 403].includes(r.status) || (r.status === 400 && ACCOUNT.test(msg))) { markDown(pv, /overdue|arrearage|good standing|insufficient|quota/i.test(msg) ? 'account in arrears' : 'wrong key'); if (hops++ < 2) { attempt--; continue; } throw lastErr; }
      if (r.status < 500 && r.status !== 429) throw lastErr;
    } catch (e) { lastErr = e; if (/Model error 4\d\d/.test(e.message) && !/429/.test(e.message)) throw e; }
    finally { clearTimeout(t); }
    await new Promise(r => setTimeout(r, /429/.test(String(lastErr?.message)) ? Math.min(30000, 3000 * 2 ** attempt) : 2500 * (attempt + 1)));   // Rate limit: 3, 6, 12, 24, 30 seconds
  }
  throw lastErr;
}

// Read the whole stream (SSE) and rebuild one normal reply: content, reasoning_content, tool_calls (arguments joined by index); usage comes in the last chunk
export async function readStream(r, onDelta) {
  const rd = r.body.getReader(), dec = new TextDecoder();
  let buf = '', text = '', think = '', usage = null;
  const calls = [];
  const emit = () => { const c = calls[calls.length - 1]; try { onDelta({ text, think, tool: c ? c.function.name : '', args: c ? c.function.arguments : '' }); } catch { /* a display error does not stop the work */ } };
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const d = line.slice(5).trim();
      if (!d || d === '[DONE]') continue;
      let j; try { j = JSON.parse(d); } catch { continue; }
      if (j.usage) usage = j.usage;
      if (j.error) throw new Error('Model error stream: ' + JSON.stringify(j.error).slice(0, 240));
      const dl = j.choices?.[0]?.delta; if (!dl) continue;
      let changed = false;
      if (dl.content) { text += dl.content; changed = true; }
      if (dl.reasoning_content) { think += dl.reasoning_content; changed = true; }
      for (const tc of dl.tool_calls || []) {
        const k = tc.index ?? calls.length;
        const c = calls[k] || (calls[k] = { id: '', type: 'function', function: { name: '', arguments: '' } });
        if (tc.id) c.id = tc.id;
        if (tc.function?.name) { c.function.name += tc.function.name; changed = true; }
        if (tc.function?.arguments) { c.function.arguments += tc.function.arguments; changed = true; }
      }
      if (changed) emit();
    }
  }
  const tool_calls = calls.filter(Boolean).map((c, n) => ({ ...c, id: c.id || 'call_' + n }));
  return { usage: usage || {}, choices: [{ message: { role: 'assistant', content: text, ...(think ? { reasoning_content: think } : {}), ...(tool_calls.length ? { tool_calls } : {}) } }] };
}

export const fnDef = (t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input } });

// Run with tools until it stops: the model calls a tool -> the platform runs it -> the result goes back -> until no more tool calls (or out of steps)
// onLive: each step calls back { text, think, tool } as the model speaks (once empty at the start of each step)
export async function loop({ who, model, system, user, tools, exec, onStep = () => {}, onLive = null, maxSteps = 10 }) {
  const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
  const defs = tools.map(fnDef);
  let final = '';
  for (let step = 0; step < maxSteps; step++) {
    if (onLive) onLive({ text: '', think: '', tool: '', step });
    const m = await complete({ who, model, messages, tools: defs, ...(onLive ? { onDelta: (d) => onLive({ ...d, step }) } : {}) });
    const calls = m.tool_calls || [];
    messages.push({ role: 'assistant', content: m.content || '', ...(calls.length ? { tool_calls: calls } : {}) });
    if (m.content?.trim()) { final = m.content.trim(); onStep({ kind: 'text', text: final }); }
    if (!calls.length) break;
    const results = [];
    for (const c of calls) {            // Run in order: a later tool may depend on an earlier result
      const name = c.function?.name; let input = {};
      let bad = '';
      try { input = JSON.parse(c.function?.arguments || '{}'); } catch (e) { bad = e.message; if (process.env.AGENT_LOG_REJECT === '1') console.error('[badargs]', name, (c.function?.arguments || '').length, JSON.stringify((c.function?.arguments || '').slice(0, 200)), '…', JSON.stringify((c.function?.arguments || '').slice(-200))); }
      // Arguments are not complete JSON (cut off / garbled): do not run with empty arguments; tell the model to resend (2026-12-02: an English buyer's whole first brief run was wasted)
      if (bad || !name) { const text = 'Not done: the tool arguments were not complete JSON (' + (bad || 'no tool name') + '); send the whole call again'; onStep({ kind: 'result', name, input: {}, ok: false, text }); results.push({ role: 'tool', tool_call_id: c.id, content: text }); continue; }
      onStep({ kind: 'tool', name, input });
      let text, ok = true, raw = null;
      try { const r = await exec(name, input); raw = r; text = typeof r === 'string' ? r : JSON.stringify(r).slice(0, 16000); }
      catch (e) { ok = false; text = 'Not done: ' + e.message; }
      onStep({ kind: 'result', name, input, ok, text, raw });
      results.push({ role: 'tool', tool_call_id: c.id, content: text });
    }
    messages.push(...results);
  }
  return final;
}

// Vision: one or more images, returns a short bullet list in English
export async function look(files, prompt, toDataUrl) {
  if (offline()) return '';
  // Their own model has no vision / is not set up: skip images; materials are read only by on-device OCR (never sent to our vision model behind their back)
  const rt = routeFor('vision');
  if (rt.kind === 'unset' || (rt.kind === 'byo' && !rt.vision)) return '';
  const content = [{ type: 'text', text: prompt }];
  for (const f of files.slice(0, 6)) content.push({ type: 'image_url', image_url: { url: await toDataUrl(f) } });
  try {
    const m = await complete({ who: 'vision', model: VISION_MODEL, messages: [{ role: 'user', content }], temperature: 0.1, timeout: 120000 });
    return String(m.content || '').trim();
  } catch (e) { if (ACCOUNT_CODES.includes(e.code)) return ''; throw e; }
}
