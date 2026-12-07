// The product is English only. This module is a small stub so existing imports keep working;
// callers can drop it whenever they like.
export const getLang = () => 'en';
export function setLang() { if (typeof document !== 'undefined') document.documentElement.lang = 'en'; }
export const tr = () => null;
export function translate() { }
export function watch() { }
export function pickLang() { return 'en'; }
export function extend() { }
