import {
  normalizeAppPassword,
  normalizeSmtpUser,
  validateSmtpUserForProvider,
} from "./smtp-auth.js";
import { resolveCredentialSecret, classifyCredentialInput, credentialInputError } from "./credential-input.js";

/** chrome.storage.local keys — secrets stay local */
export const SMTP_LOCAL_KEYS = [
  "smtpGmailUser",
  "smtpGmailPass",
  "smtpOutlookUser",
  "smtpOutlookPass",
  "gmailOAuthRefresh",
  "gmailOAuthUser",
];

export const SMTP_SYNC_KEYS = [
  "smtpGmailEnabled",
  "smtpOutlookEnabled",
  "gmailAuthMethod",
];

export function maskEmail(email) {
  const e = String(email || "").trim();
  if (!e || !e.includes("@")) return "";
  const [local, domain] = e.split("@");
  const show = local.length <= 2 ? "*" : local.slice(0, 2) + "***";
  return `${show}@${domain}`;
}

function buildProviderBlock(provider, user, pass, enabled) {
  if (enabled === false) return null;
  const u = (user || "").trim();
  if (!u) return null;

  try {
    const normalizedUser = validateSmtpUserForProvider(provider, u);
    if (!pass?.trim()) return null;
    const normalizedPass = resolveCredentialSecret(pass, provider);
    return { user: normalizedUser, pass: normalizedPass };
  } catch {
    return null;
  }
}

function buildGmailOAuthBlock(local, sync) {
  if (sync.smtpGmailEnabled === false) return null;
  const refresh = local.gmailOAuthRefresh?.trim();
  const user = normalizeSmtpUser(local.gmailOAuthUser || local.smtpGmailUser);
  if (!refresh || !user) return null;
  try {
    validateSmtpUserForProvider("gmail", user);
  } catch {
    return null;
  }
  return {
    user,
    oauth: { refreshToken: refresh },
    authMethod: "oauth2",
  };
}

/** Build SMTP payload for API from extension storage */
export async function loadSmtpFromStorage() {
  const local = await chrome.storage.local.get(SMTP_LOCAL_KEYS);
  const sync = await chrome.storage.sync.get(SMTP_SYNC_KEYS);
  return buildSmtpPayload(local, sync);
}

/** Build from save/test message + existing storage */
export async function buildSmtpPayloadFromMessage(msg = {}) {
  const local = await chrome.storage.local.get(SMTP_LOCAL_KEYS);
  const sync = await chrome.storage.sync.get(SMTP_SYNC_KEYS);

  const merged = {
    ...local,
    smtpGmailUser:
      msg.smtpGmailUser !== undefined ? msg.smtpGmailUser : local.smtpGmailUser,
    smtpGmailPass: msg.smtpGmailPass || local.smtpGmailPass,
    smtpOutlookUser:
      msg.smtpOutlookUser !== undefined
        ? msg.smtpOutlookUser
        : local.smtpOutlookUser,
    smtpOutlookPass: msg.smtpOutlookPass || local.smtpOutlookPass,
  };

  return buildSmtpPayload(merged, {
    smtpGmailEnabled: msg.smtpGmailEnabled ?? sync.smtpGmailEnabled,
    smtpOutlookEnabled: msg.smtpOutlookEnabled ?? sync.smtpOutlookEnabled,
    gmailAuthMethod: msg.gmailAuthMethod ?? sync.gmailAuthMethod,
  });
}

export function buildSmtpPayload(local = {}, sync = {}) {
  const oauthGmail = buildGmailOAuthBlock(local, sync);
  const appGmail = buildProviderBlock(
    "gmail",
    local.smtpGmailUser,
    local.smtpGmailPass,
    sync.smtpGmailEnabled
  );

  return {
    gmail: oauthGmail || appGmail,
    outlook: buildProviderBlock(
      "outlook",
      local.smtpOutlookUser,
      local.smtpOutlookPass,
      sync.smtpOutlookEnabled
    ),
  };
}

/** Validate before persisting (throws with clear message) */
export function validateSmtpRegistration(msg, existing = {}) {
  const gmailEnabled = msg.smtpGmailEnabled !== false;
  const outlookEnabled = msg.smtpOutlookEnabled !== false;
  const authMethod = msg.gmailAuthMethod || existing.gmailAuthMethod || "app_password";

  const gmailUser = (
    msg.smtpGmailUser !== undefined ? msg.smtpGmailUser : existing.smtpGmailUser
  )?.trim();
  const gmailPassRaw = msg.smtpGmailPass || "";
  const hasStoredPass = !!(existing.smtpGmailPass || "").trim();
  const hasOAuth = !!(existing.gmailOAuthRefresh || msg.gmailOAuthRefresh || "").trim();

  const outlookUser = (
    msg.smtpOutlookUser !== undefined
      ? msg.smtpOutlookUser
      : existing.smtpOutlookUser
  )?.trim();
  const outlookPassRaw = msg.smtpOutlookPass || "";
  const hasStoredOutlookPass = !!(existing.smtpOutlookPass || "").trim();

  if (gmailEnabled && gmailUser) {
    validateSmtpUserForProvider("gmail", gmailUser);
    if (authMethod === "oauth2" && hasOAuth) {
      /* oauth already linked */
    } else if (gmailPassRaw.trim()) {
      resolveCredentialSecret(gmailPassRaw, "gmail");
    }
    /* address-only save allowed — Test Gmail / Connect when ready */
  }

  if (outlookEnabled && outlookUser) {
    validateSmtpUserForProvider("outlook", outlookUser);
    if (outlookPassRaw.trim()) {
      resolveCredentialSecret(outlookPassRaw, "outlook");
    }
  }

  const result = {
    smtpGmailUser: gmailEnabled ? normalizeSmtpUser(gmailUser) : "",
    smtpOutlookUser: outlookEnabled ? normalizeSmtpUser(outlookUser) : "",
    gmailAuthMethod: authMethod,
  };

  if (gmailPassRaw.trim()) {
    result.smtpGmailPass = resolveCredentialSecret(gmailPassRaw, "gmail");
  } else if (hasStoredPass) {
    result.smtpGmailPass = existing.smtpGmailPass;
  }

  if (outlookPassRaw.trim()) {
    result.smtpOutlookPass = resolveCredentialSecret(outlookPassRaw, "outlook");
  } else if (hasStoredOutlookPass) {
    result.smtpOutlookPass = existing.smtpOutlookPass;
  }

  return result;
}

export function smtpStatus(payload, meta = {}) {
  return {
    gmail: {
      configured: !!payload.gmail,
      user: payload.gmail?.user ? maskEmail(payload.gmail.user) : "",
      method: payload.gmail?.authMethod || meta.gmailAuthMethod || "app_password",
      oauth: !!payload.gmail?.oauth,
    },
    outlook: {
      configured: !!payload.outlook,
      user: payload.outlook?.user ? maskEmail(payload.outlook.user) : "",
    },
  };
}

export function providerConfigError(provider, payload) {
  if (provider === "gmail" && !payload.gmail) {
    return "Gmail not configured. Extension → Configuration → App Password (16 chars) or Connect with Google → Test Gmail.";
  }
  if (provider === "outlook" && !payload.outlook) {
    return "Outlook not configured. Add Outlook address + App Password, then Test Outlook.";
  }
  return null;
}

export { classifyCredentialInput, credentialInputError };
