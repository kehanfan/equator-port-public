// Hub (/hub): everything happening across all projects, seen and answered here together. The server side is server/hub.js.
// 12-04 user: "a universal place to manage it all ... the other side replies with a lot, and the shared parts can be answered once ... later this is how replies work on phone, calls, WhatsApp and Claude"
// "keep this separate from the agent that clarifies the requirement and does design; do not mix them".
// One page, four blocks: waiting for your reply (the same matter grouped, one reply goes to the ticked suppliers) → asked of you alone → for you to handle (the my to-do list) → recent activity;
// at the bottom, where this will connect later (phone, calls, WhatsApp / WeChat, Claude). Sending takes two taps; no browser dialogs.
import { $, $$, esc, S, api, toast, fail, LG, hm } from './core.js';
import { topbar, bindTop, footer, bindFooter, bindGo } from './shell.js';

const KIND = () => ({ pay: 'To pay', sign: 'To sign', decide: 'Your decision', answer: 'Question', confirm: 'Confirm receipt', window: 'Objection window', change: 'Change request', remedy: 'Needs action', paused: 'Re-inspection' });
const when = (t) => { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? hm(t) : `${d.getMonth() + 1}/${d.getDate()} ${hm(t)}`; };

let poll = null;
const stop = () => { clearInterval(poll); poll = null; };

export async function hubPage(app) {
  stop();
  document.body.className = 'pg-page pg-hub';
  try { S.me = await api('/api/me'); } catch { }
  const shell = (html) => { app.innerHTML = `${topbar(false)}<main class="pgm" id="pgm"><div class="pg-w vt-w hb-w">${html}</div></main>${footer()}`; bindTop(); bindFooter(app); bindGo($('#pgm')); };
  let d;
  try { d = await api('/api/hub'); } catch (e) { shell(`<p class="muted">${esc(e.message || String(e))}</p>`); return; }
  const off = {};          // Rooms unticked within a group: { key: Set(tid) }
  const drafts = {};       // Text not yet sent: { key: text }
  const open = new Set();  // Asked of you alone: the ones with the reply box open
  let listen = false;
  const draw = () => { shell(render(d, off, drafts, open, listen)); bind(); };
  const arm = (b, label, fn) => { if (b.dataset.armed !== '1') { b.dataset.armed = '1'; const was = b.textContent; b.textContent = label; setTimeout(() => { if (b.isConnected && b.dataset.armed === '1') { b.dataset.armed = ''; b.textContent = was; } }, 4000); return; } b.dataset.armed = ''; fn(); };
  const send = async (b, tids, text, after) => {
    b.disabled = true;
    try {
      const r = await api('/api/hub/reply', { method: 'POST', body: { tids, text } });
      const n = r.sent.length + r.relayed.length;
      toast(r.relayed.length ? `Sent to ${n}: ${r.sent.length} direct, ${r.relayed.length} relayed by the project agent` : `Sent to ${n}`);
      after?.(); d = await api('/api/hub'); draw();
    } catch (e) { b.disabled = false; fail(e); }
  };
  const bind = () => {
    $('#hb-listen')?.addEventListener('click', () => { listen = !listen; draw(); });
    $$('[data-t]').forEach(c => c.addEventListener('change', () => { const k = c.dataset.k, s = (off[k] ||= new Set()); c.checked ? s.delete(c.dataset.t) : s.add(c.dataset.t); const g = d.asks.find(x => x.key === k), n = g.rows.filter(r => !s.has(r.tid)).length, b = $(`[data-send="${CSS.escape(k)}"]`); if (b) { b.textContent = `Reply to ${n}`; b.disabled = !n; b.dataset.armed = ''; } }));
    $$('textarea[data-reply]').forEach(t => t.addEventListener('input', () => { drafts[t.dataset.reply] = t.value; }));
    $$('[data-send]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.send, g = d.asks.find(x => x.key === k), tids = g.rows.map(r => r.tid).filter(t => !(off[k] || new Set()).has(t)), text = (drafts[k] || '').trim();
      if (!text) { $(`textarea[data-reply="${CSS.escape(k)}"]`)?.focus(); toast('Write your reply first', true); return; }
      arm(b, `Tap again to send to ${tids.length}`, () => send(b, tids, text, () => { delete drafts[k]; delete off[k]; }));
    }));
    $$('[data-lq]').forEach(b => b.addEventListener('click', () => { const t = b.dataset.lq; open.has(t) ? open.delete(t) : open.add(t); draw(); $(`textarea[data-reply="l:${CSS.escape(t)}"]`)?.focus(); }));
    $$('[data-lsend]').forEach(b => b.addEventListener('click', () => {
      const t = b.dataset.lsend, text = (drafts['l:' + t] || '').trim();
      if (!text) { toast('Write your reply first', true); return; }
      arm(b, 'Tap again to send', () => send(b, [t], text, () => { delete drafts['l:' + t]; open.delete(t); }));
    }));
  };
  draw();
  // Refresh on new messages; do not redraw while a reply is being written
  poll = setInterval(async () => {
    if (location.pathname.replace(/\/+$/, '').slice(-4) !== '/hub') return stop();
    if (document.activeElement?.closest?.('.hb-w textarea') || $$('[data-armed="1"]').length) return;
    try { const n = await api('/api/hub'); if (JSON.stringify(n) !== JSON.stringify(d)) { d = n; draw(); } } catch { }
  }, 15000);
}

function render(d, off, drafts, open, listen) {
  const c = d.counts;
  const howto = `<ol class="hb-how">
      <li><b>${'Answer once'}</b><span>${'Questions several factories are waiting on (payment, lead time, samples…) are grouped. Write once; every ticked factory gets it.'}</span></li>
      <li><b>${'How it gets there'}</b><span>${'Deal Rooms get it directly in your name; inquiry rooms get it relayed word for word by that project’s agent. Each project keeps a record.'}</span></li>
      <li><b>${'Separate from the project agent'}</b><span>${'The hub only gathers and relays. It never edits a brief or makes drafts — that stays with each project’s agent.'}</span></li>
    </ol>`;
  const head = `<header class="vt-hd"><span class="eb">${'Hub'}</span>
      <h1>${'Everything across your projects, in one place'}</h1>
      <p class="muted">${`${c.projects} projects · ${c.asks} waiting for your answer · ${c.todo} to handle`}</p></header>
    ${howto}
    <section class="card hb-listen"><div class="hb-lh"><b>${'Today in one paragraph'}</b><button class="lk" id="hb-listen">${listen ? 'Hide' : 'Read it'}</button></div>
      ${listen ? `<p class="hb-txt" data-raw>${esc(d.text)}</p><p class="small muted">${'This is what a phone call, WhatsApp, WeChat or Claude will read to you later.'}</p>` : `<p class="small muted">${'Everything happening now, in one paragraph.'}</p>`}</section>`;
  const asks = `<section class="vt-day"><h3>${'Waiting for your answer'}${c.groups ? ` <span class="small muted">${`${c.groups} topics · ${c.asks} rooms`}</span>` : ''}</h3>
      ${d.asks.length ? d.asks.map(g => { const s = off[g.key] || new Set(), n = g.rows.filter(r => !s.has(r.tid)).length; return `<article class="card hb-g">
        <div class="hb-gh"><b data-raw>${esc(g.label)}</b><span class="c warn">${`${g.rows.length} waiting`}</span></div>
        <div class="hb-rows">${g.rows.map(r => `<label class="hb-r"><input type="checkbox" data-k="${esc(g.key)}" data-t="${esc(r.tid)}" ${s.has(r.tid) ? '' : 'checked'}><span class="hb-rb"><span class="hb-rt"><b data-raw>${esc(r.party)}</b><em class="hb-ph ${r.phase}">${r.phase === 'deal' ? 'Deal Room' : 'Inquiry'}</em><button class="lk" data-path="/p/${esc(r.project)}" data-raw>${esc(r.project_title || 'Untitled')}</button></span><span class="hb-rv">${'Them: '}<span data-raw>${esc(r.theirs || 'not stated')}</span>${r.yours ? `<span class="muted"> · ${'You: '}<span data-raw>${esc(r.yours)}</span></span>` : ''}</span></span></label>`).join('')}</div>
        <textarea data-reply="${esc(g.key)}" rows="2" placeholder="${esc(`One reply on “${g.label}” for every ticked factory`)}">${esc(drafts[g.key] || '')}</textarea>
        <div class="hb-acts"><button class="b ac sm" data-send="${esc(g.key)}" ${n ? '' : 'disabled'}>${`Reply to ${n}`}</button></div></article>`; }).join('') : `<p class="empty">${'Nothing is waiting for your answer.'}</p>`}</section>`;
  const loose = d.loose.length ? `<section class="vt-day"><h3>${'Asked just you'}</h3>
      ${d.loose.map(r => `<div class="card hb-q"><div class="hb-rt"><b data-raw>${esc(r.party)}</b><em class="hb-ph ${r.phase}">${r.phase === 'deal' ? 'Deal Room' : 'Inquiry'}</em><button class="lk" data-path="/p/${esc(r.project)}" data-raw>${esc(r.project_title || '')}</button><span class="sp"></span><span class="small muted mono">${when(r.at)}</span></div>
        <p data-raw>${esc(r.text)}</p>
        ${open.has(r.tid) ? `<textarea data-reply="l:${esc(r.tid)}" rows="2" placeholder="${esc('Your reply')}">${esc(drafts['l:' + r.tid] || '')}</textarea><div class="hb-acts"><button class="lk" data-lq="${esc(r.tid)}">${'Not now'}</button><button class="b ac sm" data-lsend="${esc(r.tid)}">${'Send'}</button></div>` : `<div class="hb-acts"><button class="b gh sm" data-lq="${esc(r.tid)}">${'Reply'}</button></div>`}</div>`).join('')}</section>` : '';
  const todo = `<section class="vt-day"><h3>${'For you to handle'}</h3>
      ${d.todo.length ? `<div class="hb-list">${d.todo.slice(0, 12).map(x => `<button class="hb-li" data-path="${esc(x.go || '/p/' + x.project)}"><em class="hb-k ${x.kind}">${KIND()[x.kind] || esc(x.kind)}</em><span data-raw>${esc(x.title)}</span><span class="muted small" data-raw>${esc(x.project_title || '')}</span></button>`).join('')}</div>${d.todo.length > 12 ? `<p class="small"><button class="lk" data-path="/todo">${`${d.todo.length - 12} more`}</button></p>` : ''}` : `<p class="empty">${'Nothing to pay, sign or decide.'}</p>`}</section>`;
  const feed = `<section class="vt-day"><h3>${'Latest'}</h3>
      ${d.feed.length ? `<ol class="hb-feed">${d.feed.map(f => `<li><span class="mono small muted">${when(f.at)}</span><span class="hb-fb">${f.project_title ? `<button class="lk" data-path="/p/${esc(f.project)}" data-raw>${esc(f.project_title)}</button>` : ''}<span data-raw>${f.who ? `<b>${esc(f.who)}</b>: ` : ''}${esc(f.text)}</span>${f.link?.path ? ` <button class="lk" data-path="${esc(f.link.path)}">${esc(f.link.en || '')} ›</button>` : ''}</span></li>`).join('')}</ol>` : `<p class="empty">${'Nothing yet.'}</p>`}</section>`;
  const ch = [
    ['Phone (web)', 'Works now: open this page on your phone and add it to the home screen.', true],
    ['Phone call', 'A daily call reads “Today in one paragraph”; say a sentence and it goes to the right factories.', false],
    ['WhatsApp / WeChat', 'Hub updates arrive in chat; replying there is the same as replying here.', false],
    ['Claude', 'As a connector: ask “what’s new today” or “reply to these three”.', false],
  ];
  const channels = `<section class="vt-day"><h3>${'Where it will reach you'}</h3><p class="small muted">${'All channels read the same paragraph and use the same “reply to these factories”.'}</p>
      <div class="hb-ch">${ch.map(([n, t, on]) => `<div class="card"><div class="hb-gh"><b>${n}</b><span class="c ${on ? 'ok' : 'dash'}">${on ? 'Works now' : 'Not yet'}</span></div><p class="small muted">${t}</p></div>`).join('')}</div></section>`;
  return head + asks + loose + todo + feed + channels;
}
