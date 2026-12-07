#!/usr/bin/env node
// Unit checks that need no model: the places that went wrong in the 2026-12-01 simulation (budget-leak false positives, repeated questions, language checks)
//   node --no-warnings tools/unit.mjs
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
process.env.AGENT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'eqa-unit-'));
process.env.AGENT_NO_LLM = '1';
const { leakCheck, similar, langGuard } = await import('../server/brains/buyer.js');
const { langOf } = await import('../server/store.js');
let ok = 0, bad = 0;
const t = (name, f) => { try { f(); ok++; console.log('  ✓', name); } catch (e) { bad++; console.log('  ✗', name, '—', e.message); } };
const blocks = (pj, text) => { try { leakCheck(pj, text); return false; } catch { return true; } };
const pj = { fields: {
  target_price: { label: 'Budget', private: true, value: 'Total budget AUD 68,000, of which goods about AUD 55,000; serum AUD 4.20-5.50 per bottle' },
  qty: { label: 'Quantity', value: '3 SKUs, 3000 pcs each' },
} };
t('Ingredient name "Montanov 68" is not a leak (used to be blocked)', () => { if (blocks(pj, 'Moisturiser with Montanov 68 and Olivem 1000, 3000 pcs')) throw new Error('blocked'); });
t('Quantity 3000 is not a leak (the "000" used to match)', () => { if (blocks(pj, '3000 pcs each, please quote tiers at 5000 pcs')) throw new Error('blocked'); });
t('Budget 68,000 written as 68000 is blocked', () => { if (!blocks(pj, 'the client budget is 68000 Australian dollars')) throw new Error('not blocked'); });
t('Budget written as 68,000 is blocked', () => { if (!blocks(pj, 'budget is AUD 68,000')) throw new Error('not blocked'); });
t('Budget written as 68k is blocked', () => { if (!blocks(pj, 'budget around 68k')) throw new Error('not blocked'); });
t('Target unit price 4.20 is blocked', () => { if (!blocks(pj, 'target price 4.20 per unit')) throw new Error('not blocked'); });
const p11 = { fields: { tp: { label: 'Target unit price', private: true, value: 'FOB about $9.5 per piece, at most about $11' } } };
t('Target $11: "iPhone 11" and "November 11" are not leaks', () => { if (blocks(p11, 'MagSafe compatible with iPhone 11-16, samples by November 11')) throw new Error('blocked'); });
t('Target $11: written as $11 is blocked', () => { if (!blocks(p11, 'Please keep the target at $11 or below')) throw new Error('not blocked'); });
t('The same question reworded counts as a repeat', () => { if (!similar('The PDF text came through blank. How do you want to handle the spec details for suppliers quotes?', 'The PDF text came through blank. How do you want to handle the spec details for supplier quotes?')) throw new Error('not recognised'); });
t('Different questions are not repeats', () => { if (similar('Which market will the first batch mainly sell into?', 'What IPX7 evidence and test level must the RFQ require?')) throw new Error('false match'); });
// Non-Latin samples are written as escapes so the repository itself stays English-only
const CN = '\u4f60\u597d\u5440\uff5e\u6211\u662f\u4e0a\u6d77\u8fd9\u8fb9\u7684', RU = '\u0417\u0434\u0440\u0430\u0432\u0441\u0442\u0432\u0443\u0439\u0442\u0435', KO = '\uc548\ub155\ud558\uc138\uc694';
t('Language detection: English / Russian / Korean / Chinese', () => { const r = [langOf('Hi, I want make bluetooth speaker'), langOf(RU), langOf(KO), langOf(CN)].join(','); if (r !== 'en,ru,ko,zh') throw new Error(r); });
const rejects = (pieces) => { try { langGuard({ lang: 'en' }, pieces); return false; } catch { return true; } };
t('Chinese titles and labels are sent back for rewriting in English', () => { if (!rejects([['title', 'SW-SP20 ' + CN + ' (20W / IPX7)'], ['qty.label', CN]])) throw new Error('not sent back'); });
t('A Chinese factory name inside English text is fine', () => { if (rejects([['summary', 'Sent RFQ to \u9e23\u9614\u58f0\u5b66 and two other Shenzhen factories for 1,000 pcs']])) throw new Error('sent back by mistake'); });
t('Any project: Chinese text is sent back (the product is English only)', () => { if (!rejects([['title', CN + CN]])) throw new Error('not sent back'); });
// Other suppliers' names and quotes are never passed on (decided 12-02)
{
  const { rivalCheck } = await import('../server/brains/buyer.js');
  const { run, now, S } = await import('../server/db.js');
  run(`INSERT OR REPLACE INTO parties(id,kind,name,short,city,categories,services,profile) VALUES('pt_ua','factory','Dongguan Alpha Toys Co. (test)','Alpha','Dongguan','[]','[]','{}')`);
  run(`INSERT OR REPLACE INTO parties(id,kind,name,short,city,categories,services,profile) VALUES('pt_ub','factory','Ningbo Beta Industrial Co. (test)','Beta','Ningbo','[]','[]','{}')`);
  run(`INSERT INTO threads(id,project_id,party_id,status,offer,created_at,updated_at) VALUES('th_ua','pj_unit','pt_ua','quoted',?,?,?)`, S({ currency: 'USD', items: [{ unit_price: 5.2, qty: 1000 }], sample_fee: 30 }), now(), now());
  run(`INSERT INTO threads(id,project_id,party_id,status,offer,created_at,updated_at) VALUES('th_ub','pj_unit','pt_ub','quoted',?,?,?)`, S({ currency: 'USD', items: [{ unit_price: 6.8, qty: 1000 }] }), now(), now());
  const rp = { id: 'pj_unit', fields: {} };
  const rb = (text) => { try { rivalCheck(rp, ['pt_ub'], text); return false; } catch { return true; } };
  t('Telling Beta "Alpha quoted $5.2" is blocked', () => { if (!rb('Alpha quoted $5.2, can you match it?')) throw new Error('not blocked'); });
  t("Telling Beta another supplier's full name is blocked", () => { if (!rb('We are also talking to Dongguan Alpha Toys Co. (test)')) throw new Error('not blocked'); });
  t('Telling Beta "someone quoted USD 5.2 / pc" is blocked (even unnamed)', () => { if (!rb('One supplier came in at 5.2 USD / pc, your 6.8 is high')) throw new Error('not blocked'); });
  t("Telling Beta its own 6.8 is fine", () => { if (rb('Your $6.8 is above market, please sharpen the price')) throw new Error('blocked by mistake'); });
  t('"Above market, others are lower" is fine', () => { if (rb('This price is above market and others are lower; can you reach $6.0?')) throw new Error('blocked by mistake'); });
  t('Quantity 1000 and a 30-day lead time are not quotes', () => { if (rb('1000 pcs, 30-day lead time, plus 30 spares')) throw new Error('blocked by mistake'); });
}
console.log(`${ok} passed, ${bad} failed`);
fs.rmSync(process.env.AGENT_DATA, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
