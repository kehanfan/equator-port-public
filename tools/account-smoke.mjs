// Account smoke test: who you are / whose model / where the data lives, three separate things. No real model calls, no image generation:
//   starts two fake OpenAI-compatible services (one as "our platform model", one as "their own model") and three separate server processes:
//   A cloud edition (allowance squeezed to 2000 tokens) · B local edition (AGENT_EDITION=local) · C cloud edition (no private network, checks the internal-network guard)
//   node --no-warnings tools/account-smoke.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let step = 0, failed = 0;
function ok(cond, what, extra = '') { step++; if (cond) console.log(`✓ ${step}. ${what}`); else { failed++; console.log(`✗ ${step}. ${what} ${extra}`); } }

// Fake model: with a ping tool -> returns one ping call; otherwise returns a sentence; with needKey, a wrong key gets 401
function mock(name, needKey, opts = {}) {   // opts.noStreamOpts: rejects stream_options (400); opts.noStream: ignores stream and always returns plain json
  const hits = [];
  const srv = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    const body = JSON.parse(b || '{}');
    hits.push({ auth: req.headers.authorization || '', body });
    if (needKey && req.headers.authorization !== 'Bearer ' + needKey) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'Invalid API key' } })); }
    const ping = body.tools?.some(t => t.function?.name === 'ping');
    const msg = ping ? { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'ping', arguments: '{"n":1}' } }] } : { role: 'assistant', content: `(${name}) OK, let me take a look.` };
    const usage = { prompt_tokens: 1000, completion_tokens: 50 };
    if (opts.noStreamOpts && body.stream_options) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'unknown field stream_options' } })); }
    if (body.stream && !opts.noStream) {   // The main reply streams (since 2026-12-02): sent chunk by chunk as SSE, the last chunk carries usage
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = msg.tool_calls ? { tool_calls: msg.tool_calls.map((c, index) => ({ index, ...c })) } : { content: msg.content };
      res.write('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ choices: [], usage }) + '\n\n');
      return res.end('data: [DONE]\n\n');
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: msg }], usage }));
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, hits, url: `http://127.0.0.1:${srv.address().port}/v1`, agentHits: () => hits.filter(h => !h.body.tools?.some(t => t.function?.name === 'ping') && h.body.max_tokens !== 2).length })));
}

async function boot(port, env) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eqa-acct-'));
  const p = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server/main.js')], {
    env: { ...process.env, PORT: String(port), AGENT_DATA: data, AGENT_NO_FX: '1', AGENT_VAULT_KEY: 'smoke-vault', AGENT_LLM_ONLY: '1', AGENT_DEV: '', AGENT_EDITION: '', AGENT_TICK_MS: '600000', AGENT_GATHER_MS: '500', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = ''; p.stdout.on('data', d => log += d); p.stderr.on('data', d => log += d);
  for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${port}/api/network`); break; } catch { await sleep(200); } }
  let cookie = '';
  const api = async (u, { method = 'GET', body } = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}${u}`, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    const j = ct.includes('json') ? await r.json() : await r.text();
    return { status: r.status, j, ct, disp: r.headers.get('content-disposition') || '' };
  };
  const db = () => new DatabaseSync(path.join(data, 'agent.db'), { readOnly: true });
  return { p, api, db, data, log: () => log };
}
async function waitChat(api, pid, pred, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const d = (await api(`/api/projects/${pid}`)).j; if (d.chat?.some(pred)) return d; await sleep(300); }
  return (await api(`/api/projects/${pid}`)).j;
}

const plat = await mock('platform model');
const own = await mock('own model', 'good-key-1234');
const procs = [];
try {
  // ───── A: cloud edition ─────
  const A = await boot(4364, { AGENT_LLM_BASE: plat.url, AGENT_LLM_KEY: 'platform-key', AGENT_TRIAL_TOKENS: '2000', AGENT_QUOTA: 'on', AGENT_ALLOW_PRIVATE_BYO: '1' });
  procs.push(A.p);
  let a = (await A.api('/api/account')).j;
  ok(a.identity.kind === 'personal' && a.model.mode === 'platform' && a.model.tier === 'p_trial' && a.edition === 'cloud', 'One tap in gives personal · our allowance (trial tier) · cloud edition');
  let r = await A.api('/api/account/identity', { method: 'POST', body: { kind: 'enterprise' } });
  ok(r.status === 400 && r.j.error === 'no_org', 'Switching to enterprise needs a company name');
  r = await A.api('/api/account/identity', { method: 'POST', body: { kind: 'enterprise', org: 'Greige Home (test)' } });
  ok(r.j.identity.kind === 'enterprise' && r.j.model.mode === 'platform' && r.j.model.tier === 'e_trial', 'Switch to enterprise: identity changes, the model route stays (the allowance tier becomes the enterprise equivalent)');
  ok((await A.api('/api/me')).j.user.name === 'Greige Home (test)', 'The company name replaces the default "Owner XXXX"');

  const pid = (await A.api('/api/projects', { method: 'POST' })).j.id;
  await A.api(`/api/projects/${pid}/say`, { method: 'POST', body: { text: 'I want to make 300 plush figures to sell in the US' } });
  let d = await waitChat(A.api, pid, m => m.role === 'agent' && m.text.includes('platform model'));
  ok(d.chat.some(m => m.role === 'agent' && m.text.includes('platform model')), 'On our allowance: your agent uses the platform model');
  let row = null;
  for (let i = 0; i < 40 && !row; i++) { row = A.db().prepare(`SELECT user_id, route FROM llm_log WHERE who='brain' ORDER BY id DESC LIMIT 1`).get(); if (!row) await sleep(300); }
  ok(row?.user_id && row.route === 'platform', 'This call is logged under this account (route=platform)');
  a = (await A.api('/api/account')).j;
  ok(a.usage.platform.tokens >= 1050 && a.model.status === 'quota', 'Platform usage this month exceeds the trial tier (squeezed to 2000: the quick first line and the main reply are about 1050 each), status becomes allowance used up', JSON.stringify(a.usage.platform));
  const before = plat.agentHits();
  await A.api(`/api/projects/${pid}/say`, { method: 'POST', body: { text: 'Carry on' } });
  d = await waitChat(A.api, pid, m => m.role === 'system' && m.meta?.account === 'quota');
  ok(d.chat.some(m => m.role === 'system' && m.meta?.account === 'quota' && m.text.includes('used up')), 'Allowance used up: it stops and tells the owner to go to "Account & model"');
  ok(plat.agentHits() === before, 'The platform model was not called again after the allowance ran out');
  a = (await A.api('/api/account/model', { method: 'POST', body: { mode: 'platform', tier: 'e_team' } })).j;
  ok(a.model.tier === 'e_team' && a.model.status === 'ok' && a.identity.kind === 'enterprise', 'Upgrade to the team plan: allowance restored, identity unchanged');
  d = await waitChat(A.api, pid, m => m.role === 'agent' && m.seq > Math.max(...d.chat.map(x => x.seq)));
  ok(plat.agentHits() > before, 'After the upgrade the paused project carries on by itself');

  // Own model: wrong key -> no switch; right key -> switch only after the test passes
  r = await A.api('/api/account/byo', { method: 'POST', body: { provider: 'openai', base: own.url, model: 'my-model', key: 'wrong-key' } });
  ok(r.j.test && !r.j.test.ok && r.j.account.model.mode === 'platform', 'Wrong key for their own model: the test fails, no switch', JSON.stringify(r.j.test || r.j));
  r = await A.api('/api/account/byo', { method: 'POST', body: { provider: 'openai', base: own.url, model: 'my-model', vision: '', key: 'good-key-1234' } });
  ok(r.j.test?.ok && r.j.test.tools && r.j.account.model.mode === 'byo', 'Right key and it can call tools: connected, switched to their own model');
  const raw = JSON.stringify((await A.api('/api/account')).j) + JSON.stringify((await A.api('/api/me')).j);
  ok(!raw.includes('good-key-1234') && raw.includes('"key_tail":"1234"'), 'The page only gets the last digits, never the key');
  const enc = A.db().prepare('SELECT key_enc FROM byo_models').get().key_enc;
  ok(enc && !enc.includes('good-key'), 'The key in the database is encrypted');
  a = (await A.api('/api/account')).j;
  ok(a.identity.kind === 'enterprise' && a.identity.org === 'Greige Home (test)', 'Changing the model does not change identity');
  const pBefore = plat.agentHits(), oBefore = own.agentHits(), platTok = (await A.api('/api/account')).j.usage.platform.tokens;
  await A.api(`/api/projects/${pid}/say`, { method: 'POST', body: { text: 'Carry on with my own model' } });
  d = await waitChat(A.api, pid, m => m.role === 'agent' && m.text.includes('own model'));
  ok(d.chat.some(m => m.role === 'agent' && m.text.includes('own model')) && own.agentHits() > oBefore && plat.agentHits() === pBefore, 'Your agent now uses their own model; the platform model was not called once');
  ok(own.hits.at(-1).auth === 'Bearer good-key-1234' && own.hits.at(-1).body.model === 'my-model', 'The request carries their key and their model name');
  row = A.db().prepare(`SELECT route FROM llm_log WHERE who='brain' ORDER BY id DESC LIMIT 1`).get();
  a = (await A.api('/api/account')).j;
  ok(row.route === 'byo' && a.usage.byo.tokens >= 1050 && a.usage.platform.tokens === platTok, 'Own-model tokens are logged under byo and do not count against the platform allowance', JSON.stringify(a.usage));
  // Their model is down: no switch back to the platform
  own.srv.closeAllConnections?.();
  await new Promise(r => own.srv.close(r));
  const p2 = plat.agentHits();
  await A.api(`/api/projects/${pid}/say`, { method: 'POST', body: { text: 'Again' } });
  const t20 = Date.now(); d = await waitChat(A.api, pid, m => m.role === 'system' && m.meta?.account === 'byo', 90000);
  ok(d.chat.some(m => m.meta?.account === 'byo') && plat.agentHits() === p2, 'Their model cannot be reached: it stops and explains, without quietly switching back to the platform model');
  r = await A.api('/api/account/egress?csv=1');
  ok(r.status === 200 && r.disp.includes('attachment') && r.ct.startsWith('text/csv') && String(r.j).replace(/^﻿/, '').startsWith('Time,Project'), 'The outbound log can be exported as CSV');
  r = await A.api('/api/account/byo/delete', { method: 'POST', body: {} });
  ok(r.j.model.mode === 'platform' && !r.j.model.byo, 'Remove the own model: back to our allowance');

  // ───── B: local edition ─────
  const own2 = await mock('local model');
  const B = await boot(4365, { AGENT_EDITION: 'local', AGENT_ORG: 'Test Factory', AGENT_LLM_BASE: plat.url, AGENT_LLM_KEY: 'platform-key' });
  procs.push(B.p);
  let b = (await B.api('/api/account')).j;
  ok(b.edition === 'local' && b.identity.kind === 'enterprise' && b.identity.org === 'Test Factory' && b.model.mode === 'byo' && b.model.status === 'unset' && b.data.dir, 'Local edition: enterprise · own model by default · data folder on this machine');
  r = await B.api('/api/account/model', { method: 'POST', body: { mode: 'platform' } });
  ok(r.status === 400 && r.j.error === 'local_no_platform', 'The local edition does not allow our model by default');
  r = await B.api('/api/account/identity', { method: 'POST', body: { kind: 'personal' } });
  ok(r.status === 400, 'The local edition is enterprise only');
  const bp = (await B.api('/api/projects', { method: 'POST' })).j.id;
  const p3 = plat.agentHits();
  await B.api(`/api/projects/${bp}/say`, { method: 'POST', body: { text: 'Make a batch of vacuum flasks' } });
  let bd = await waitChat(B.api, bp, m => m.meta?.account === 'unset');
  ok(bd.chat.some(m => m.meta?.account === 'unset') && plat.agentHits() === p3, 'No model connected yet: it stops and explains, not a word sent to the platform model');
  r = await B.api('/api/account/byo', { method: 'POST', body: { provider: 'local', base: own2.url, model: 'qwen3:32b' } });
  ok(r.j.test?.ok && r.j.account.model.mode === 'byo' && r.j.account.model.byo.local, 'Connect a local model (no key needed)');
  bd = await waitChat(B.api, bp, m => m.role === 'agent' && m.text.includes('local model'));
  ok(bd.chat.some(m => m.role === 'agent' && m.text.includes('local model')) && plat.agentHits() === p3, 'Once connected, the paused project carries on, all on the local model');
  b = (await B.api('/api/account')).j;
  ok((b.data.egress.by_kind.model || 0) === 0, 'Local model calls do not count as outbound');
  await B.api(`/api/projects/${bp}/draw`, { method: 'POST', body: { prompt: 'Vacuum flask rendering' } });
  bd = await waitChat(B.api, bp, m => m.role === 'system' && m.text.includes('Local version: images'));
  ok(bd.chat.some(m => m.text.includes('Local version: images')), 'The local edition makes no images (descriptions and reference images are not sent out)');
  own2.srv.close();

  // ───── C: the cloud edition cannot reach private networks ─────
  const C = await boot(4366, { AGENT_LLM_BASE: plat.url, AGENT_LLM_KEY: 'platform-key' });
  procs.push(C.p);
  r = await C.api('/api/account/byo', { method: 'POST', body: { provider: 'openai', base: 'http://127.0.0.1:9/v1', model: 'x', key: 'k' } });
  ok(r.status === 400 && r.j.error === 'private_base', 'Cloud edition: an own-model address cannot be localhost / a private network');
  r = await C.api('/api/account/byo', { method: 'POST', body: { provider: 'openai', base: 'http://api.example.com/v1', model: 'x', key: 'k' } });
  ok(r.status === 400 && r.j.error === 'plain_http', 'Cloud edition: public addresses must use https');
  r = await C.api('/api/account/byo', { method: 'POST', body: { provider: 'local', base: 'http://10.0.0.5:11434/v1', model: 'x' } });
  ok(r.status === 400, 'Cloud edition: private-network model presets are unavailable');
  ok(!(await C.api('/api/account')).j.model.providers.local.usable, 'The cloud edition page marks private-network models as "local edition only"');

  // ───── In process: the other side's agent does not use your route; what your agent sends them is logged as outbound ─────
  process.env.AGENT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'eqa-acct-in-'));
  process.env.AGENT_VAULT_KEY = 'smoke-vault';
  const acc = await import('../server/accounts.js');
  const st = await import('../server/store.js');
  const { run, now } = await import('../server/db.js');
  run('INSERT INTO users(id,name,created_at) VALUES(?,?,?)', 'u_x', 'Owner', now());
  run('INSERT INTO projects(id,user_id,created_at,updated_at) VALUES(?,?,?,?)', 'p_x', 'u_x', now(), now());
  run(`INSERT INTO parties(id,kind,name,short,created_at) VALUES('f_x','factory','Test Factory','Test Factory',?)`, now());
  run(`INSERT INTO threads(id,project_id,party_id,created_at,updated_at) VALUES('th_x','p_x','f_x',?,?)`, now(), now());
  const pr = acc.runAs('u_x', () => acc.routeFor('party:Test Factory'));
  ok(pr.kind === 'platform' && !pr.uid, 'The other side\'s agent (party:*) uses the platform even in your context and does not count against your allowance');
  // Accounts that existed before the account feature (the user's own demos): unlimited, never blocked even with heavy use; new accounts start on the trial tier
  run('INSERT INTO users(id,name,created_at) VALUES(?,?,?)', 'u_old', 'Owner OLD', 1);
  const vo = acc.accountView('u_old');
  for (let i = 0; i < 3; i++) run(`INSERT INTO llm_log(who,model,secs,prompt_tokens,completion_tokens,ok,created_at,user_id,route) VALUES('brain','m',1,9000000,0,1,?,'u_old','platform')`, now());
  let blocked = false; try { acc.quotaGuard({ kind: 'platform', uid: 'u_old' }); } catch { blocked = true; }
  ok(vo.model.tier === 'internal' && vo.usage.unlimited && !blocked && acc.accountView('u_old').model.status === 'ok', 'Accounts from before launch: internal and unlimited, not blocked even after 27 million tokens');
  // The first version created old accounts on the trial tier (never changed by them): moved to internal when read; ones that chose a tier themselves stay
  run('INSERT INTO users(id,name,created_at) VALUES(?,?,?)', 'u_old2', 'Owner OLD2', 2);
  run(`INSERT INTO accounts(user_id,kind,tier,model_mode,residency,created_at,updated_at) VALUES('u_old2','personal','p_trial','platform','cloud',5,5)`);
  run('INSERT INTO users(id,name,created_at) VALUES(?,?,?)', 'u_old3', 'Owner OLD3', 3);
  run(`INSERT INTO accounts(user_id,kind,tier,model_mode,residency,created_at,updated_at) VALUES('u_old3','personal','p_trial','platform','cloud',5,9)`);
  ok(acc.account('u_old2').tier === 'internal' && acc.account('u_old3').tier === 'p_trial', 'Old accounts the first version put on the trial tier move to internal automatically; ones changed by the user stay');
  ok(acc.accountView('u_x').model.tier === 'p_trial' && !acc.accountView('u_x').model.tiers.some(t => t.id === 'internal'), 'Accounts opened after launch: trial tier, "internal" cannot be chosen');
  // Subscribe (demo payment), downgrade to free takes effect next month, switching identity clears the pending change, special VAT invoices need company verification, verification before paying
  const R = acc.ACCOUNT_ROUTES(async (req) => req.body, { wakeBuyer() {} });
  const post = async (path, body, uid = 'u_x') => { const r = R.find(([m, re]) => m === 'POST' && re.test(path)); try { return await r[2]({ body }, new URL('http://x' + path), { id: uid }, []); } catch (e) { return { err: e.code }; } };
  let s1 = await post('/api/account/subscribe', { plan: 'p_pro', method: 'wechat', invoice: { type: 'normal', title: 'Jane Doe' } });
  ok(s1.bill?.number?.startsWith('EQ-SUB-') && s1.bill.amount === 199 && s1.account.model.tier === 'p_pro' && s1.account.billing.bills.length === 1, 'Personal Pro: one CNY 199 bill, effective immediately');
  let s2 = await post('/api/account/subscribe', { plan: 'p_trial' });
  ok(s2.pending && s2.account.model.tier === 'p_pro' && s2.account.billing.pending?.tier === 'p_trial', 'From paid back to free: this month as usual, effective on the 1st of next month');
  let s3 = await post('/api/account/identity', { kind: 'enterprise', org: 'Test Company' });
  ok(s3.model?.tier === 'e_trial' && !s3.billing?.pending, 'Switch to a company: back to the company free tier, the pending downgrade is cleared (the plan must be re-subscribed as the company)');
  ok((await post('/api/account/subscribe', { plan: 'e_team', method: 'transfer', invoice: { type: 'special', title: 'Test Company', tax_id: '91330000MA2ABCDE1X' } })).err === 'need_kyb', 'Special VAT invoices need company verification first');
  ok((await post('/api/account/verify', { kind: 'company' })).verify?.kind === 'company', 'Company verification (one-tap demo)');
  let s4 = await post('/api/account/subscribe', { plan: 'e_ent', method: 'transfer', invoice: { type: 'special', title: 'Test Company', tax_id: '91330000MA2ABCDE1X' } });
  ok(s4.bill?.amount === 102000 && s4.bill.period === 'one year' && s4.account.model.tier === 'e_ent', 'Enterprise paid yearly: CNY 8,500 × 12 = CNY 102,000');
  ok((await post('/api/account/subscribe', { plan: 'byo', method: 'alipay' })).err === 'byo_not_ready', 'Own AI cannot be subscribed before its test passes');
  // Own models also talk while thinking: streaming callbacks; drop stream_options and retry if rejected; fall back to a plain reply if streaming is unsupported
  const byoCall = async (m) => { const ds = []; const msg = await acc.callByo({ kind: 'byo', uid: 'u_x', pid: '', base: m.url, model: 'my-model', key: '', provider: 'openai', ok: 1 }, { who: 'brain', role: 'brain', messages: [{ role: 'user', content: 'Hello' }], onDelta: (d) => ds.push(d) }); return { msg, ds, hits: m.hits.length }; };
  const mA = await mock('streaming'), mB = await mock('no params', null, { noStreamOpts: true }), mC = await mock('no streaming', null, { noStream: true });
  let sa = await byoCall(mA);
  ok(sa.msg.content.includes('streaming') && sa.ds.length > 0 && mA.hits[0].body.stream === true, 'Own model streaming: callbacks while it talks, reply as usual', JSON.stringify(sa.ds));
  let sb = await byoCall(mB);
  ok(sb.msg.content.includes('no params') && sb.hits === 2 && !mB.hits[1].body.stream_options && sb.ds.length > 0, 'The other side rejects stream_options: dropped and retried once, still streaming');
  let sc = await byoCall(mC);
  ok(sc.msg.content.includes('no streaming') && sc.ds.length === 0 && sc.hits === 1, 'The other side does not support streaming: plain reply read as usual, no callbacks');
  for (const m of [mA, mB, mC]) m.srv.close();
  st.post('th_x', 'buyer', 'Please quote for 300 pcs', { kind: 'rfq' });
  st.post('th_x', 'party', 'OK');
  const v = acc.accountView('u_x');
  ok(v.data.egress.by_kind.rfq === 1 && !v.data.egress.by_kind.message, 'RFQs sent by your agent are logged as outbound; what the other side sends is not');
} catch (e) {
  failed++; console.error('Error: ', e);
} finally {
  for (const p of procs) p.kill();
  plat.srv.close(); own.srv.close?.();
}
console.log(failed ? `\n${failed} steps failed` : `\n${step} steps all passed`);
process.exit(failed ? 1 : 0);
