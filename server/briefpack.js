// The signed brief -> the copy that sample tenders and factory visits use (12-04: "what is the sample even of? Isn't this the same process as the brief?" "Factory visits too: get the brief clear first").
// Rule: every entry point goes through the same brief first (same agent, same category playbook, ticked item by item); nothing goes out before sign-off; results come back to the same project.
// Private items (budget, target price) are never sent out.
import { need } from './db.js';
import { project, say } from './store.js';
import { briefGate } from './deal.js';
import { fieldDefs } from './templates.js';
import { LABEL_I18N } from './fields.js';

export const TRACKS = ['samples', 'visit'];
export const L = (pj, en) => en;   // English only

// It is my project and the brief is signed off (a brief changed after sign-off does not count)
export function signedProject(user, pid, what) {
  const pj = project(pid);
  need(pj && pj.user_id === user.id, 'no_project', 'No such project', 404);
  const g = briefGate(pj);
  need(g.ok, 'brief_not_signed', String(g.msg).replace(/Sign it off before sending requests for quotes or negotiating$/, `Sign it off before you can ${what}`));
  return { pj, v: g.v };
}

export function briefPack(pj) {
  const defs = fieldDefs(pj.category || 'general'), F = pj.fields || {};
  const rows = Object.values(F).filter(f => f && f.key && f.state !== 'na' && !(defs[f.key]?.private || f.private)).map(f => ({
    key: f.key, label: f.label || defs[f.key]?.label || f.key, en: LABEL_I18N.en?.[f.key] || '',
    value: f.state === 'handoff' ? '' : String(f.value ?? '').slice(0, 300), handoff: f.state === 'handoff',
    details: (f.details || []).filter(d => d && d.label).map(d => `${d.label}: ${d.value ?? ''}`),
  }));
  const v = (k) => (F[k] && !['na', 'handoff'].includes(F[k].state) ? String(F[k].value ?? '') : '');
  const date = (k) => (v(k).match(/\d{4}-\d{2}-\d{2}/) || [''])[0];
  const lines = (pj.lines || []).map(l => [l.title, l.qty && `${l.qty}${l.unit ? ' ' + l.unit : ''}`].filter(Boolean).join(' · ')).filter(Boolean);
  const hand = rows.filter(r => r.handoff).map(r => r.label);
  const detail = [
    ...rows.filter(r => !r.handoff && r.value).map(r => `${r.label}: ${r.value}${r.details.length ? ` (${r.details.join('; ')})` : ''}`),
    ...(hand.length ? [`Please quote these too: ${hand.join(', ')}`] : []),
    ...(lines.length ? [`Items to buy: ${lines.join('; ')}`] : []),
  ].join('\n').slice(0, 4000);
  return { title: String(pj.title || v('product') || '').slice(0, 80), detail, rows, lines, hand,
    qty: v('quantity').slice(0, 60), due: date('sample_by'), ship_to: v('ship_to').slice(0, 120), market: v('market').slice(0, 60), certs: v('certs').slice(0, 120),
    category: pj.category && pj.category !== 'general' ? pj.category : '' };
}
// Snapshot of the brief kept with the sample tender / factory visit (later brief changes do not change what was sent)
export const briefRows = (bp) => bp.rows.map(r => ({ key: r.key, label: r.label, en: r.en, value: r.value, handoff: r.handoff }));

// Leave a line in the project chat, with a button to open it
export function note(pid, text, link) { say(pid, 'system', text, link ? { link } : {}); }
