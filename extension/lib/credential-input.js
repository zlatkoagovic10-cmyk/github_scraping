import { normalizeAppPassword } from "./smtp-auth.js";

/**
 * Classify what the user pasted in the password field.
 * @returns {"app_password"|"authenticator_totp"|"backup_code"|"normal_password"|"empty"|"invalid"}
 */
export function classifyCredentialInput(raw) {
  const normalized = normalizeAppPassword(raw);
  if (!normalized) return "empty";

  if (/^\d{6}$/.test(normalized)) {
    return "authenticator_totp";
  }
  if (/^\d{8}$/.test(normalized) || /^\d{4}\s?\d{4}$/.test(String(raw).trim())) {
    return "backup_code";
  }
  if (normalized.length >= 16 && /^[a-z0-9]+$/i.test(normalized)) {
    return "app_password";
  }
  if (normalized.length >= 8 && normalized.length < 16) {
    return "invalid";
  }
  if (normalized.length > 20) {
    return "app_password";
  }
  return "normal_password";
}

export function credentialInputError(type, provider = "gmail") {
  const label = provider === "outlook" ? "Outlook" : "Gmail";
  switch (type) {
    case "authenticator_totp":
      return [
        "That is a 6-digit Authenticator code — it cannot be used for sending email.",
        "",
        `With Google Authenticator enabled, create a ${label} App Password instead:`,
        "1. Open https://myaccount.google.com/apppasswords",
        "2. Create password for “Mail” → copy 16 characters",
        "3. Paste here (not your Authenticator code)",
      ].join("\n");
    case "backup_code":
      return [
        "That looks like an 8-digit backup sign-in code — it only works once in a browser.",
        "",
        "For this extension, use a 16-character App Password:",
        "https://myaccount.google.com/apppasswords",
      ].join("\n");
    case "normal_password":
      return [
        `Your normal ${label} password cannot be used here.`,
        "",
        "Create a dedicated App Password (works with 2FA / Authenticator):",
        "https://myaccount.google.com/apppasswords",
      ].join("\n");
    case "invalid":
      return `${label} App Password must be 16 characters (letters only, spaces removed).`;
    case "empty":
      return `${label} App Password is required, or connect with Google OAuth.`;
    default:
      return null;
  }
}

/** Short hint for popup (no background message required). */
export function validateGmailPassLocal(raw, { strict = false } = {}) {
  const p = String(raw || "").trim();
  if (!p) return { ok: true, pending: true };

  const type = classifyCredentialInput(p);
  if (type === "authenticator_totp" || type === "backup_code" || type === "normal_password") {
    const full = credentialInputError(type, "gmail");
    return { ok: false, error: full.split("\n")[0], detail: full, credentialType: type };
  }

  const normalized = normalizeAppPassword(p);
  if (normalized.length < 16) {
    if (strict) {
      return {
        ok: false,
        error: `Gmail App Password must be 16 characters (${normalized.length} entered).`,
        credentialType: type,
      };
    }
    return {
      ok: true,
      pending: true,
      hint: `${16 - normalized.length} more character(s) needed.`,
      credentialType: type,
    };
  }

  if (type === "invalid") {
    return {
      ok: false,
      error: credentialInputError("invalid", "gmail"),
      credentialType: type,
    };
  }

  return { ok: true, credentialType: type };
}

export function resolveCredentialSecret(raw, provider = "gmail") {
  const type = classifyCredentialInput(raw);
  const err = credentialInputError(type, provider);
  if (err) {
    const e = new Error(err);
    e.credentialType = type;
    throw e;
  }
  return normalizeAppPassword(raw);
}

/** Used by background service worker (VALIDATE_GMAIL_SECRET message). */
export function validateGmailSecret(secret) {
  const type = classifyCredentialInput(secret || "");
  const err = credentialInputError(type, "gmail");
  if (err) return { ok: false, error: err, credentialType: type };
  return { ok: true, credentialType: type };
}
