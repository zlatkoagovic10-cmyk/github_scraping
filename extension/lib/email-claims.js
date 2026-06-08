import { NOREPLY_PATTERNS } from "./constants.js";

/** Shared email normalization for global uniqueness checks. */

export function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

export function isValidEmailFormat(email) {
  const n = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(n);
}

/** GitHub noreply addresses are shared by many users — never treat as unique. */
export function isNoReplyEmail(email) {
  const e = normalizeEmail(email);
  if (!e || !e.includes("@")) return true;
  return NOREPLY_PATTERNS.some((p) => p.test(e));
}

/** Real contact emails that can be owned by one list entry. */
export function isClaimableEmail(email) {
  return isValidEmailFormat(email) && !isNoReplyEmail(email);
}

/** Same person may appear as @login or mail-login archive key. */
export function loginsMatch(a, b) {
  const x = String(a || "").trim().toLowerCase();
  const y = String(b || "").trim().toLowerCase();
  if (!x || !y) return false;
  if (x === y) return true;
  const strip = (l) => l.replace(/^mail-/, "");
  return strip(x) === strip(y) || x === `mail-${y}` || y === `mail-${x}`;
}

/** Collect unique valid emails from a contact row or API body. */
export function collectEmailsFromContact(record, { claimableOnly = false } = {}) {
  const seen = new Set();
  const out = [];
  const add = (raw) => {
    const n = normalizeEmail(raw);
    if (!n || !isValidEmailFormat(n) || seen.has(n)) return;
    if (claimableOnly && !isClaimableEmail(n)) return;
    seen.add(n);
    out.push(n);
  };
  if (!record) return out;
  add(record.email);
  const list = record.allEmails || record.all_emails;
  if (Array.isArray(list)) {
    for (const e of list) add(e);
  }
  return out;
}

export function collectClaimableEmails(record) {
  return collectEmailsFromContact(record, { claimableOnly: true });
}
