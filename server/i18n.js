// Lines the platform itself writes to the owner (decision card details, booked, released, cancelled, identity check, delivery cards, image ready).
// The product is English only, so every line has a single English version.

const P = {
  how_sample: { en: (fee, n, ship) => `sample fee ${fee} × ${n} + courier ~${ship}` },
  how_goods: { en: (parts) => parts },
  how_service: { en: (a) => a },
  total: { en: (a, how) => `Total ${a} (${how}), held in escrow first` },
  vat_in: { en: () => ', incl. 13% Chinese VAT' },
  decided: { en: (t, l, n) => `Decision: ${t} → ${l}${n ? ' (' + n + ')' : ''}` },
  kyc: { en: () => 'First payment: identity check passed in one click (demo; in production a licensed provider verifies). ' },
  booked: { en: (p, t, no, a) => `Booked ${t.toLowerCase()} with ${p} (${no}); ${a} is in escrow.` },
  released: { en: (s, p, no, done) => `Released ${s} from escrow to ${p} (${no}${done ? ', order settled' : ''}).` },
  cancelled: { en: (no, s) => `Cancelled ${no}; ${s} refunded from escrow.` },
  card_pp: { en: (no) => `${no} pre-production sample: approve?` },
  card_done: { en: (no, t) => `${no} delivered: confirm?` },
  card_body: { en: (p, at) => `${p} reports “${at}”. Confirm and escrow pays them; otherwise the money stays in escrow.` },
  card_files: { en: (n) => `They sent: ${n.join(', ')} (open them on this card before you decide).` },
  card_yes: { en: (h) => `Confirm, release ${h}` },
  card_no: { en: () => 'Not yet — hold the money' },
  card_no_d: { en: () => 'Your agent tells them what to fix' },
  image_ready: { en: (r) => `The image is ready and added to your brief's files (illustration${r ? ', based on your images' : ''}).` },
};

export function t(lang, key, ...args) { return P[key].en(...args); }
