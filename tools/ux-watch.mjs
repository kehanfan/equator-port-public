#!/usr/bin/env node
// Watch how the user uses the product (2026-12-02 user: "watch how I use this product, see where I hesitate and where things go wrong, then analyse and fix it yourself").
// Reads ux_events (actions recorded by web2/src/ux.js) and the chat, picks out friction by rules, and prints one per line (for Monitor: each line is one notification).
//   node --no-warnings tools/ux-watch.mjs [--data data] [--since minutes] [--once]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const DATA = path.resolve(arg('data', path.join(HERE, '..', 'data')));
const db = new DatabaseSync(path.join(DATA, 'agent.db'), { readOnly: true });
const ONCE = process.argv.includes('--once');
const hm = (t) => new Date(t).toLocaleTimeString('zh-CN', { hour12: false });
const has = (t) => { try { db.prepare(`SELECT 1 FROM ${t} LIMIT 1`).get(); return true; } catch { return false; } };

let lastEv = 0, lastChat = 0;
const since = Date.now() - Number(arg('since', '0')) * 60000;
if (has('ux_events')) lastEv = Number(arg('since', '0')) ? (db.prepare('SELECT COALESCE(MIN(id),1)-1 n FROM ux_events WHERE created_at>=?').get(since).n) : (db.prepare('SELECT COALESCE(MAX(id),0) n FROM ux_events').get().n);
lastChat = Number(arg('since', '0')) ? (db.prepare('SELECT MIN(seq)-1 n FROM chat WHERE created_at>=?').get(since).n ?? db.prepare('SELECT COALESCE(MAX(seq),0) n FROM chat').get().n) : db.prepare('SELECT COALESCE(MAX(seq),0) n FROM chat').get().n;   // With no chat in the window, start from the latest (12-02: old early-morning messages were once reported as new)

const seen = new Map();   // The same kind of friction is reported at most once per 2 minutes
const say = (key, line) => { const t = seen.get(key); if (t && Date.now() - t < 120000) return; seen.set(key, Date.now()); console.log(line); };
const uploads = new Map(), stages = [];
// They swear / ask "how" / say they cannot find something in the chat: include where they were at the time
const ANGRY = /fuck|shit|wtf|rubbish|garbage|useless|nonsense|ridiculous|can't click|cannot click|nothing happens|doesn't work|not working|can't see|can't find|cannot find|don't understand|wrong|how (?:do|does|come|to)|why|\?{2,}|stuck|too slow|stupid|confusing/i;

function tick() {
  if (has('ux_events')) {
    const evs = db.prepare('SELECT * FROM ux_events WHERE id>? ORDER BY id').all(lastEv);
    for (const e of evs) {
      lastEv = e.id;
      const d = (() => { try { return JSON.parse(e.data || '{}'); } catch { return {}; } })();
      const at = `${hm(e.t)} ${e.project_id || ''} in "${e.stage || e.m || '?'}"${e.w ? ` (${e.w} wide)` : ''}`;
      if (e.type === 'click' && d.interactive === false && !d.changed && e.label && e.label.length < 40) say('dead:' + e.label, `Clicked with no response (not a button): "${e.label}" ${e.sel} · ${at}`);
      else if (e.type === 'click' && d.interactive && !d.changed) say('nochange:' + e.label, `Clicked a button and the page did not change: "${e.label}" ${e.sel} · ${at}`);
      else if (e.type === 'rage') say('rage:' + e.label, `Clicked three times in a row: "${e.label}" ${e.sel} · ${at}`);
      else if (e.type === 'hover') say('hover:' + e.label, `Hovered on a button for ${Math.round((d.ms || 3000) / 1000)} s without clicking: "${e.label}" ${e.sel} · ${at}`);
      else if (e.type === 'friction') {   // States judged by the friction model (friction.js)
        const st = String(e.label || '').split(' ')[0];
        if (/^(frustrated|lost)/.test(st)) say('fr:' + st + e.sel, `Model says "${st === 'lost' ? 'lost' : 'frustrated'}": ${e.label} ${e.sel}${d.why ? ' · ' + d.why : ''} · ${at}`);
        else if (/^confused/.test(st)) { const k = 'cf:' + e.sel, n = (uploads.get(k) || []).filter(t => e.t - t < 120000); n.push(e.t); uploads.set(k, n); if (n.length >= 2) say(k, `Model says "confused" (${n.length} times on the same block in 2 minutes): ${e.label} ${e.sel}${d.why ? ' · ' + d.why : ''} · ${at}`); }
        else if (/^normal/.test(st) && /frustrated|lost|confused/.test(String(d.from || '')) && (d.ms || 0) > 3000) say('ok:' + e.sel + Math.round(e.t / 60000), `Recovered (stuck in ${d.from} for ${Math.round(d.ms / 1000)} s): ${e.sel} · ${at}`);
      }
      else if (e.type === 'error' || e.type === 'jserror') say('err:' + e.label, `${e.type === 'jserror' ? 'Page script error' : 'Page error'}: ${e.label} ${e.sel || ''} · ${at}`);
      else if (e.type === 'idle_wait') say('idle:' + e.project_id, `${d.n} things are waiting for them but they have not moved for 60 s: ${e.label} · ${at}`);
      else if (e.type === 'upload') {
        const k = e.project_id + '|' + e.label, n = (uploads.get(k) || []).filter(t => e.t - t < 180000);
        n.push(e.t); uploads.set(k, n);
        if (n.length >= 2) say('up:' + k, `The same file uploaded ${n.length} times in 3 minutes: ${e.label} · ${at}`);
      } else if (e.type === 'stage') {
        stages.push(e.t); while (stages.length && e.t - stages[0] > 20000) stages.shift();
        if (stages.length >= 5) say('ping:' + e.project_id, `Switched section ${stages.length} times in 20 s (looking for something?): ${e.label} · ${at}`);
      }
    }
  }
  const msgs = db.prepare(`SELECT * FROM chat WHERE seq>? AND role='owner' ORDER BY seq`).all(lastChat);
  for (const m of msgs) {
    lastChat = Math.max(lastChat, m.seq);
    if (ANGRY.test(m.text) && !/^📎/.test(m.text)) {
      const ev = has('ux_events') ? db.prepare(`SELECT stage, m, w FROM ux_events WHERE project_id=? ORDER BY id DESC LIMIT 1`).get(m.project_id) : null;
      say('chat:' + m.seq, `They said in the chat (${hm(m.created_at)} ${m.project_id}${ev ? ` in "${ev.stage || ev.m}"` : ''}): ${m.text.replace(/\s+/g, ' ').slice(0, 160)}`);
    }
  }
  const c2 = db.prepare('SELECT COALESCE(MAX(seq),0) n FROM chat').get().n; if (c2 > lastChat) lastChat = c2;
}
tick();
if (!ONCE) setInterval(tick, 4000);
