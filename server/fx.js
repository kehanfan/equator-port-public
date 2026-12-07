// Exchange rates and currencies (2026-12-01 second-round report N15): a hardware inventor in China said "quotes come in US dollars, I settle in yuan and have to convert myself, and nobody says how the 13% VAT invoice works";
// a Kazakh wholesaler "cannot see the total in tenge". So now:
//   - the project keeps the owner's currency (picked on the board, or inferred by your agent from where they are and the prices they mention); amounts show "≈ local currency" with the date of the rate used;
//   - buyers in China can run a whole order in CNY: the factory quotes CNY including tax and escrow is kept in CNY.
// Rates are fetched every 12 hours from a public API (open.er-api.com, no personal data sent) and stored in data/fx.json; if the fetch fails the last stored rates are used, and with none at all only the original currency is shown.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './db.js';

const FILE = path.join(DATA, 'fx.json');
let cache = null, fetching = null;
try { cache = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* first time */ }

export const CURRENCIES = ['USD', 'CNY', 'EUR', 'GBP', 'GEL', 'KZT', 'RUB', 'AED', 'THB', 'KRW', 'JPY', 'AUD', 'MXN', 'BRL', 'INR', 'VND', 'IDR', 'TRY', 'SAR'];
export const SYMBOL = { USD: '$', CNY: '¥', EUR: '€', GBP: '£', GEL: '₾', KZT: '₸', RUB: '₽', AED: 'AED ', THB: '฿', KRW: '₩', JPY: 'JP¥', AUD: 'A$', MXN: 'MX$', BRL: 'R$', INR: '₹', VND: '₫', IDR: 'Rp ', TRY: '₺', SAR: 'SAR ' };
export const VAT_CN = 0.13;   // China VAT (general taxpayer, special VAT invoice)

export function refresh() {
  if (fetching || process.env.AGENT_NO_FX === '1') return fetching;
  if (cache && Date.now() - cache.at < 12 * 3600e3) return null;
  fetching = (async () => {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch('https://open.er-api.com/v6/latest/USD', { signal: ctl.signal });
      const j = await r.json();
      if (j.result === 'success' && j.rates?.CNY) {
        cache = { at: Date.now(), date: new Date((j.time_last_update_unix || Date.now() / 1000) * 1000).toISOString().slice(0, 10), rates: Object.fromEntries(CURRENCIES.map(c => [c, j.rates[c]]).filter(([, v]) => v)) };
        fs.writeFileSync(FILE, JSON.stringify(cache));
      }
    } catch { /* use the old ones if the fetch fails */ }
    finally { clearTimeout(t); fetching = null; }
  })();
  return fetching;
}
refresh();

// 1 USD = this many units of the currency
export const rate = (cur) => cur === 'USD' ? 1 : cache?.rates?.[cur] || null;
export const fxDate = () => cache?.date || '';
export const toUSD = (amount, cur) => { const r = rate(cur || 'USD'); return r ? amount / r : null; };
export const convert = (amount, from, to) => { const a = rate(from || 'USD'), b = rate(to || 'USD'); return a && b ? amount / a * b : null; };

export function money(amount, cur = 'USD') {
  const n = Number(amount || 0);
  const s = n.toLocaleString('en-US', { maximumFractionDigits: ['KRW', 'JPY', 'KZT', 'VND', 'IDR'].includes(cur) ? 0 : 2 });
  return (SYMBOL[cur] ?? cur + ' ') + s;
}
// For the page: the project currency + the rates it needs
export function fxView(projectCur, extra = []) {
  refresh();
  const need = [...new Set([projectCur, ...extra].filter(c => c && c !== 'USD'))];
  return { cur: projectCur || '', date: fxDate(), rates: Object.fromEntries(need.map(c => [c, rate(c)]).filter(([, v]) => v)), symbols: SYMBOL, vat_cn: VAT_CN };
}
