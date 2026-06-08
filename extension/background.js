import { mergeUserFields } from "./lib/cache-users.js";
import { CACHE_TTL_MS, DEFAULT_API_URL, DEFAULT_SERVER_PORT } from "./lib/constants.js";
import { resolveComposeForEmail } from "./lib/email-compose.js";
import { resolveContactHub } from "./lib/contact-actions.js";
import { sanitizeEmailBody } from "./lib/email-deliverability.js";
import { apiFetch } from "./lib/api-fetch.js";
import {
  discoverApiUrl,
  originPattern,
  isLoopbackApiUrl,
} from "./lib/api-discovery.js";
import {
  getPreferredApiBase,
  setPreferredApiBase,
  clearPreferredApiBase,
} from "./lib/api-connection-cache.js";
import { formatConnectionError } from "./lib/connection-error.js";
import { buildContactPayload } from "./lib/contact-payload.js";
import { contactToUser } from "./lib/contact-from-api.js";
import {
  SMTP_LOCAL_KEYS,
  buildSmtpPayloadFromMessage,
  loadSmtpFromStorage,
  smtpStatus,
  validateSmtpRegistration,
  providerConfigError,
} from "./lib/smtp-config.js";
import { validateGmailSecret } from "./lib/credential-input.js";
import { validateSmtpUserForProvider } from "./lib/smtp-auth.js";
import {
  buildGoogleAuthUrl,
  parseOAuthRedirect,
} from "./lib/gmail-oauth.js";

const SENT_LOGINS_KEY = "sentLogins";
const GITHUB_HOME = "https://github.com";

let serverCheckCache = null;
let serverCheckCacheAt = 0;

chrome.runtime.onInstalled.addListener(async (details) => {
  await chrome.storage.sync.set({
    apiUrl: DEFAULT_API_URL,
    apiUrlAuto: true,
    smtpGmailEnabled: true,
    smtpOutlookEnabled: false,
  });
  clearPreferredApiBase();
  if (details.reason === "update" || details.reason === "install") {
    reloadGitHubTabs();
  }
});

chrome.runtime.onStartup.addListener(() => refreshApiUrlAuto());

function reloadGitHubTabs() {
  chrome.tabs.query({ url: ["https://github.com/*"] }, (tabs) => {
    for (const tab of tabs) {
      if (tab.id) chrome.tabs.reload(tab.id).catch(() => {});
    }
  });
}

async function refreshApiUrlAuto() {
  const { apiUrlAuto, apiUrl } = await chrome.storage.sync.get([
    "apiUrlAuto",
    "apiUrl",
  ]);
  const discovered = await discoverApiUrl(DEFAULT_SERVER_PORT, {
    storedApiUrl: apiUrl || "",
  });
  if (discovered) {
    await chrome.storage.sync.set({
      apiUrl: discovered,
      apiUrlAuto: apiUrlAuto !== false,
    });
    await ensureApiPermission(discovered);
    await setPreferredApiBase(discovered);
  }
}

async function ensureApiPermission(apiUrl) {
  const pattern = originPattern(apiUrl);
  if (!pattern) return;
  try {
    const has = await chrome.permissions.contains({ origins: [pattern] });
    if (!has) await chrome.permissions.request({ origins: [pattern] });
  } catch {
    /* optional */
  }
}

async function resolveApiUrl() {
  const { apiUrl, apiUrlAuto } = await chrome.storage.sync.get([
    "apiUrl",
    "apiUrlAuto",
  ]);
  let url = (apiUrl || DEFAULT_API_URL).replace(/\/$/, "");
  if (!url || isLoopbackApiUrl(url)) {
    url = DEFAULT_API_URL.replace(/\/$/, "");
  }
  if (apiUrlAuto === false) {
    await ensureApiPermission(url);
    return url;
  }
  const cached = await getPreferredApiBase();
  if (cached) {
    await ensureApiPermission(cached);
    return cached;
  }
  await ensureApiPermission(url);
  return url;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handleMessage(msg)
    .then((result) => sendResponse(result ?? { ok: true }))
    .catch((err) => sendResponse({ ok: false, error: err.message }));
  return true;
});

async function handleMessage(msg) {
  switch (msg.type) {
    case "LIST_COUNTRIES":
      return listCountries();
    case "LOAD_COUNTRY":
      return loadCountryUsers(msg.country);
    case "LOAD_REPO_COMMITS":
      return {
        error: "Use archive browse by country after server approval.",
        users: [],
      };
    case "GET_USER":
    case "ENRICH_ONE":
      return enrichOne(msg.login, msg.base || {});
    case "CHECK_SERVER":
    case "CHECK_ARCHIVE":
      return checkServer();
    case "REQUEST_SERVER_JOIN":
      return requestServerJoin();
    case "GET_JOIN_STATUS":
      return getJoinStatus();
    case "GET_SETTINGS":
      return getSettings();
    case "SAVE_SETTINGS":
      return saveSettings(msg);
    case "AI_ANALYZE_USER":
      return analyzeUserWithAi(msg);
    case "AI_GENERATE_LETTER":
      return generateAiLetter(msg);
    case "AI_PROVIDER_STATUS":
      return getAiProviderStatus();
    case "AI_USAGE_STATUS":
      return getAiUsageStatus();
    case "REQUEST_OPENAI_ACCESS":
      return requestOpenAiAccess(msg);
    case "GET_OPENAI_ACCESS_STATUS":
      return getOpenAiAccessStatus();
    case "TEST_SMTP":
      return testSmtpAccount(msg);
    case "VALIDATE_GMAIL_SECRET":
      return validateGmailSecret(msg.secret);
    case "GMAIL_OAUTH_CONNECT":
      return gmailOAuthConnect(msg);
    case "GET_COMPOSE_INFO":
      return resolveComposeForEmail((msg.email || "").trim());
    case "GET_CONTACT_HUB":
      return resolveContactHub(msg.user || msg);
    case "SEND_EMAIL":
      return sendEmailDirect(msg);
    case "MARK_EMAIL_SENT":
      return markEmailSent(msg.login);
    case "MARK_EMAIL_READ":
      return markEmailRead(msg.login);
    case "GET_TOKEN_STATUS":
      return { hasToken: false };
    case "DISCOVER_API":
      return discoverApiSettings();
    case "OPEN_GITHUB_PANEL":
      return openGithubWithPanel();
    case "ADD_TO_LIST":
      return addToList(msg.user, msg.context, msg.enrichFirst);
    case "LOAD_SAVED_CONTACTS":
      return loadSavedContacts();
    case "LOAD_EMAIL_CLAIMS":
      return loadEmailClaims();
    case "CHECK_CONTACT_ADD":
      return checkContactAdd(msg);
    case "SAVE_ARCHIVE_ENTRY":
      return saveArchiveEntry(msg);
    case "OPEN_EXTENSION_POPUP":
      try {
        await chrome.action.openPopup();
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    default:
      throw new Error(`Unknown message: ${msg.type}`);
  }
}

async function ensureServerConnection(ttlMs = 15000) {
  if (serverCheckCache?.connected && Date.now() - serverCheckCacheAt < ttlMs) {
    return serverCheckCache;
  }
  const check = await checkServer();
  serverCheckCache = check;
  serverCheckCacheAt = Date.now();
  return check;
}

async function checkServer() {
  try {
    const apiUrl = await resolveApiUrl();
    const { res, base } = await apiFetch(
      "/extension/ping",
      { timeoutMs: 8000, raceBases: true },
      apiUrl
    );
    if (!res.ok) {
      clearPreferredApiBase();
      return {
        connected: false,
        serverConnected: false,
        error: `Server returned HTTP ${res.status} at ${base}`,
      };
    }
    const ping = await res.json().catch(() => ({}));
    const clientIp = ping.clientIp || null;
    if (clientIp) {
      await chrome.storage.local.set({ myOwnerIp: clientIp });
    }

    const { res: statusRes } = await apiFetch(
      "/extension/join/status",
      { timeoutMs: 8000 },
      base
    );
    const join = await statusRes.json().catch(() => ({}));
    const joinStatus = join.status || "none";
    const approved = !!join.approved;

    return {
      connected: true,
      serverConnected: true,
      apiUrl: base,
      clientIp,
      joinStatus,
      approved,
      joinMessage: join.message || "",
      archive: approved,
      oauthReady: !!ping.oauthReady,
      myListApi: Array.isArray(ping.capabilities)
        ? ping.capabilities.includes("myList")
        : true,
    };
  } catch (err) {
    clearPreferredApiBase();
    return { connected: false, serverConnected: false, error: err.message };
  }
}

async function requestServerJoin() {
  const check = await ensureServerConnection(0);
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline" };
  }
  await ensureApiPermission(check.apiUrl);
  const { operatorLabel } = await chrome.storage.sync.get("operatorLabel");
  let res;
  try {
    ({ res } = await apiFetch(
      "/extension/join",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operatorLabel: operatorLabel || "" }),
        timeoutMs: 20000,
      },
      check.apiUrl
    ));
  } catch (err) {
    return { ok: false, error: err.message || "Request failed" };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.detail;
    const msg = Array.isArray(detail)
      ? detail.map((d) => d.msg || d).join(", ")
      : detail || data.error || `HTTP ${res.status}`;
    return { ok: false, error: String(msg) };
  }
  serverCheckCache = null;
  return {
    ok: true,
    status: data.status,
    message: data.message,
    approved: data.status === "approved",
  };
}

async function getJoinStatus() {
  const check = await ensureServerConnection();
  return {
    ok: check.connected,
    status: check.joinStatus || "none",
    approved: !!check.approved,
    message: check.joinMessage || "",
    clientIp: check.clientIp,
  };
}

async function getSettings() {
  const check = await ensureServerConnection(0);
  const settings = await chrome.storage.sync.get([
    "apiUrl",
    "apiUrlAuto",
    "operatorLabel",
    "smtpGmailEnabled",
    "smtpOutlookEnabled",
  ]);
  const local = await chrome.storage.local.get(SMTP_LOCAL_KEYS);
  const smtp = await loadSmtpFromStorage();
  return {
    ok: true,
    apiUrl: check.apiUrl || settings.apiUrl || DEFAULT_API_URL,
    apiUrlAuto: settings.apiUrlAuto !== false,
    operatorLabel: settings.operatorLabel || "",
    serverConnected: !!check.connected,
    connected: !!check.connected,
    joinStatus: check.joinStatus || "none",
    approved: !!check.approved,
    joinMessage: check.joinMessage || "",
    clientIp: check.clientIp || null,
    smtpGmailUser: local.smtpGmailUser || "",
    smtpOutlookUser: local.smtpOutlookUser || "",
    smtpGmailEnabled: settings.smtpGmailEnabled !== false,
    smtpOutlookEnabled: settings.smtpOutlookEnabled !== false,
    hasGmailPass: !!String(local.smtpGmailPass || "").trim(),
    hasGmailOAuth: !!String(local.gmailOAuthRefresh || "").trim(),
    hasOutlookPass: !!String(local.smtpOutlookPass || "").trim(),
    gmailAuthMethod: (await chrome.storage.sync.get("gmailAuthMethod")).gmailAuthMethod || "app_password",
    oauthReady: !!check.oauthReady,
    smtp,
    hasToken: false,
  };
}

async function saveSettings(msg) {
  const existingLocal = await chrome.storage.local.get(SMTP_LOCAL_KEYS);
  let normalized;
  try {
    normalized = validateSmtpRegistration(msg, existingLocal);
  } catch (err) {
    return { ok: false, error: err.message };
  }

  const patch = {
    apiUrlAuto: msg.apiUrlAuto !== false,
    smtpGmailEnabled: msg.smtpGmailEnabled !== false,
    smtpOutlookEnabled: msg.smtpOutlookEnabled !== false,
  };
  if (msg.operatorLabel !== undefined) {
    patch.operatorLabel = String(msg.operatorLabel || "").trim();
  }
  if (msg.apiUrlAuto !== false) {
    const { apiUrl: prevUrl } = await chrome.storage.sync.get("apiUrl");
    const discovered = await discoverApiUrl(DEFAULT_SERVER_PORT, {
      storedApiUrl: prevUrl || msg.apiUrl || "",
    });
    patch.apiUrl = (discovered || msg.apiUrl || DEFAULT_API_URL).replace(/\/$/, "");
  } else if (msg.apiUrl) {
    patch.apiUrl = String(msg.apiUrl).replace(/\/$/, "");
  }
  await chrome.storage.sync.set(patch);

  const localPatch = {
    smtpGmailUser: normalized.smtpGmailUser || existingLocal.smtpGmailUser || "",
    smtpOutlookUser:
      normalized.smtpOutlookUser || existingLocal.smtpOutlookUser || "",
  };
  if (normalized.smtpGmailPass) localPatch.smtpGmailPass = normalized.smtpGmailPass;
  if (normalized.smtpOutlookPass) localPatch.smtpOutlookPass = normalized.smtpOutlookPass;
  if (msg.gmailOAuthRefresh) {
    localPatch.gmailOAuthRefresh = msg.gmailOAuthRefresh;
    localPatch.gmailOAuthUser = msg.gmailOAuthUser || localPatch.smtpGmailUser || "";
  }
  if (msg.gmailAuthMethod) {
    await chrome.storage.sync.set({ gmailAuthMethod: msg.gmailAuthMethod });
  }
  await chrome.storage.local.set(localPatch);

  const apiUrl = await resolveApiUrl();
  await ensureApiPermission(apiUrl);
  serverCheckCache = null;
  const check = await ensureServerConnection(0);
  const smtp = await loadSmtpFromStorage();
  return {
    ok: true,
    apiUrl,
    serverConnected: !!check.connected,
    connected: !!check.connected,
    joinStatus: check.joinStatus,
    approved: !!check.approved,
    joinMessage: check.joinMessage,
    clientIp: check.clientIp,
    smtpGmailUser: localPatch.smtpGmailUser,
    smtpOutlookUser: localPatch.smtpOutlookUser,
    smtpGmailEnabled: patch.smtpGmailEnabled,
    smtpOutlookEnabled: patch.smtpOutlookEnabled,
    hasGmailPass: !!String(localPatch.smtpGmailPass || existingLocal.smtpGmailPass || "").trim(),
    hasGmailOAuth: !!String(
      localPatch.gmailOAuthRefresh || existingLocal.gmailOAuthRefresh || ""
    ).trim(),
    hasOutlookPass: !!String(localPatch.smtpOutlookPass || existingLocal.smtpOutlookPass || "").trim(),
    oauthReady: !!check.oauthReady,
    smtp,
  };
}

function formatHttpError(status, data, fallback) {
  if (status === 404) {
    const detail = data?.detail ?? data?.error;
    if (detail === "Not Found" || !detail) {
      return (
        fallback ||
        "API not found (404). On the server PC restart backend\\start-api.ps1, then reload the extension."
      );
    }
  }
  const detail = data?.detail ?? data?.error;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.map((d) => d.msg || d).join(", ");
  }
  return fallback || `Request failed (${status})`;
}

async function postSmtpTest(check, key, smtp) {
  const paths = ["/api/smtp/test", "/extension/smtp/test"];
  let lastErr = "";
  for (const path of paths) {
    try {
      const { res } = await apiFetch(
        path,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider: key, smtp }),
          timeoutMs: 45000,
        },
        check.apiUrl
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        return { ok: true, data };
      }
      lastErr = formatHttpError(res.status, data, `Test failed (${res.status})`);
      if (res.status !== 404) {
        return { ok: false, error: lastErr };
      }
    } catch (err) {
      lastErr = err.message || "Connection failed";
    }
  }
  return { ok: false, error: lastErr };
}

async function testSmtpAccount(msg = {}) {
  const key = msg.provider === "outlook" ? "outlook" : "gmail";
  let smtp;
  try {
    smtp = await buildSmtpPayloadFromMessage(msg);
  } catch (err) {
    return { ok: false, error: err.message };
  }
  if (!smtp[key]) {
    return {
      ok: false,
      error:
        key === "gmail"
          ? "Gmail: enter @gmail.com and 16-character App Password, click Save configuration, then Test."
          : "Outlook: enter address and App Password, Save, then Test.",
    };
  }
  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline." };
  }
  const result = await postSmtpTest(check, key, smtp);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  return {
    ok: true,
    message: result.data.message,
    provider: key,
    smtp: smtpStatus(smtp),
  };
}

async function getAiProviderStatus() {
  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline", providers: {} };
  }
  let res;
  ({ res } = await apiFetch("/api/ai/status", {}, check.apiUrl));
  if (res.status === 404) {
    ({ res } = await apiFetch("/extension/ai/status", {}, check.apiUrl));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: data.detail || data.error || `HTTP ${res.status}`, providers: {} };
  }
  const p = data.providers || {};
  return {
    ok: true,
    providers: {
      openai: !!p.openaiEnabled,
      openaiKey: !!p.openai,
      gemini: !!p.gemini,
      geminiKey: !!p.gemini,
      openaiRequiresApproval: !!p.openaiRequiresApproval,
      openaiApproved: !!p.openaiApproved,
    },
    openaiAccess: data.openaiAccess || null,
    defaultProvider: data.defaultProvider || "gemini",
    linkedIn: data.linkedIn || {},
  };
}

async function getOpenAiAccessStatus() {
  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline", status: "none" };
  }
  if (!check.approved) {
    return {
      ok: false,
      error: check.joinMessage || "Server join not approved",
      status: "none",
    };
  }
  let res;
  ({ res } = await apiFetch("/api/ai/access/status", {}, check.apiUrl));
  if (res.status === 404) {
    ({ res } = await apiFetch("/extension/ai/access/status", {}, check.apiUrl));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      error: formatHttpError(res.status, data, `HTTP ${res.status}`),
      status: "none",
    };
  }
  return data;
}

async function requestOpenAiAccess(msg) {
  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline" };
  }
  if (!check.approved) {
    return {
      ok: false,
      error: check.joinMessage || "Approve server access first in Program users.",
    };
  }
  const body = JSON.stringify({
    operatorLabel: String(msg?.operatorLabel || "").slice(0, 120),
  });
  let res;
  ({ res } = await apiFetch(
    "/api/ai/access/request",
    { method: "POST", headers: { "Content-Type": "application/json" }, body },
    check.apiUrl
  ));
  if (res.status === 404) {
    ({ res } = await apiFetch(
      "/extension/ai/access/request",
      { method: "POST", headers: { "Content-Type": "application/json" }, body },
      check.apiUrl
    ));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      error: formatHttpError(res.status, data, `Request failed (${res.status})`),
    };
  }
  return data;
}

async function getAiUsageStatus() {
  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline" };
  }
  const { res } = await apiFetch("/extension/ai/usage", {}, check.apiUrl);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: data.detail || data.error || `HTTP ${res.status}` };
  }
  return data;
}

async function analyzeUserWithAi(msg) {
  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline" };
  }
  const provider = msg.provider === "openai" ? "openai" : "gemini";
  const opts = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, user: msg.user || {} }),
    timeoutMs: 180000,
  };
  let res = await apiFetch("/api/ai/analyze", opts, check.apiUrl).then((r) => r.res);
  if (res.status === 404) {
    res = (await apiFetch("/extension/ai/analyze", opts, check.apiUrl)).res;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      error: formatHttpError(res.status, data, `AI analysis failed (${res.status})`),
    };
  }
  return data;
}

async function generateAiLetter(msg) {
  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline" };
  }
  const provider = msg.provider === "openai" ? "openai" : "gemini";
  const opts = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider,
      user: msg.user || {},
      analysis: msg.analysis || "",
    }),
    timeoutMs: 180000,
  };
  let res = await apiFetch("/api/ai/generate-letter", opts, check.apiUrl).then((r) => r.res);
  if (res.status === 404) {
    res = (await apiFetch("/extension/ai/generate-letter", opts, check.apiUrl)).res;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: data.detail || data.error || `Letter failed (${res.status})` };
  }
  return data;
}

async function discoverApiSettings() {
  const { apiUrl } = await chrome.storage.sync.get("apiUrl");
  const discovered = await discoverApiUrl(DEFAULT_SERVER_PORT, {
    storedApiUrl: apiUrl || DEFAULT_API_URL,
    timeoutMs: 20000,
  });
  if (discovered) {
    await chrome.storage.sync.set({ apiUrl: discovered, apiUrlAuto: true });
    await ensureApiPermission(discovered);
    return { ok: true, apiUrl: discovered, automatic: true };
  }
  return {
    ok: false,
    error: formatConnectionError(
      new Error("timeout"),
      apiUrl && !isLoopbackApiUrl(apiUrl) ? apiUrl : DEFAULT_API_URL
    ),
  };
}

function dedupeCountries(list) {
  const seen = new Set();
  const out = [];
  for (const c of list || []) {
    const id = String(c.id || "")
      .trim()
      .toLowerCase();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: String(c.name || id.replace(/-/g, " ")).trim(),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

async function addToList(user, context = {}, enrichFirst = false) {
  const check = await ensureServerConnection();
  if (!check.connected) {
    throw new Error(check.error || "Server offline");
  }
  if (!check.approved) {
    throw new Error(
      check.joinMessage || "Server join not approved. Request access in the extension popup."
    );
  }

  let record = { ...user };
  if (enrichFirst && !record.email) {
    try {
      record = await enrichOne(record.login, record);
    } catch {
      /* save with available fields */
    }
  }

  const payload = buildContactPayload(record, context);
  const { res } = await apiFetch(
    "/extension/contacts",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      timeoutMs: 30000,
    },
    check.apiUrl
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 404) {
      throw new Error(
        "My List API not found. Stop and restart the management API (backend\\start-api.ps1), then reload the extension."
      );
    }
    const detail = data.detail;
    const msg = Array.isArray(detail)
      ? detail.map((d) => d.msg || d).join(", ")
      : detail || data.error || `HTTP ${res.status}`;
    throw new Error(String(msg));
  }

  chrome.runtime.sendMessage({ type: "SAVED_LIST_UPDATED" }).catch(() => {});
  serverCheckCache = null;
  return {
    ok: true,
    contact: data.contact,
    created: data.created,
  };
}

async function loadSavedContacts() {
  const check = await ensureServerConnection();
  if (!check.connected) {
    return { connected: false, users: [], error: check.error };
  }
  if (!check.approved) {
    return { connected: false, users: [], error: check.joinMessage };
  }

  const { res } = await apiFetch(
    "/extension/contacts?limit=500",
    { timeoutMs: 30000 },
    check.apiUrl
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      formatHttpError(
        res.status,
        data,
        "My List API not found. Restart backend\\start-api.ps1 on the server PC."
      )
    );
  }

  const users = (data.contacts || []).map(contactToUser);
  return {
    connected: true,
    apiUrl: check.apiUrl,
    myOwnerIp: data.ownerIp || check.clientIp || null,
    users,
    total: users.length,
  };
}

async function loadEmailClaims() {
  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, claims: {}, error: check.error };
  }
  if (!check.approved) {
    return { ok: false, claims: {}, error: check.joinMessage };
  }

  const { res } = await apiFetch(
    "/extension/emails/claims",
    { timeoutMs: 30000 },
    check.apiUrl
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      claims: {},
      error: data.detail || data.error || `HTTP ${res.status}`,
    };
  }

  return {
    ok: true,
    claims: data.claims || {},
    loginOwners: data.loginOwners || {},
    myOwnerIp: data.myOwnerIp || check.clientIp || null,
  };
}

async function checkContactAdd(msg) {
  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, allowed: false, error: check.error || "Server offline" };
  }
  const payload = buildContactPayload(msg.user || msg, msg.context || {});
  const { res } = await apiFetch(
    "/extension/contacts/check",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      timeoutMs: 20000,
    },
    check.apiUrl
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, allowed: false, error: data.detail || data.error };
  }
  return data;
}

async function saveArchiveEntry(msg) {
  const user = msg.user || msg;
  const context = msg.context || {};
  return addToList(user, context, false);
}

async function listCountries() {
  const check = await ensureServerConnection();
  if (!check.connected) {
    throw new Error(check.error || "Server offline");
  }
  if (!check.approved) {
    throw new Error(
      check.joinMessage ||
        "Server join not approved yet. Request access and wait for admin approval."
    );
  }

  const cacheKey = "countries:server:v1";
  const cached = await getCache(cacheKey, 1000 * 60 * 15);
  if (cached?.length) {
    return { countries: dedupeCountries(cached), fromDatabase: true };
  }

  const { res } = await apiFetch(
    "/extension/countries",
    { timeoutMs: 30000 },
    check.apiUrl
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || err.error || `HTTP ${res.status}`);
  }
  const data = await res.json();
  const countries = dedupeCountries(data.countries || []);
  if (!countries.length) {
    throw new Error("No countries in archive. Run the scraper in the admin app.");
  }
  await setCache(cacheKey, countries);
  return { countries, fromDatabase: true };
}

async function loadCountryUsers(country) {
  const slug = String(country || "").trim().toLowerCase();
  if (!slug) throw new Error("Country is required");

  const check = await ensureServerConnection();
  if (!check.connected) {
    throw new Error(check.error || "Server offline");
  }
  if (!check.approved) {
    throw new Error(
      check.joinMessage || "Waiting for admin to approve your server join request."
    );
  }

  const cacheKey = `country:server:${slug}`;
  const cached = await getCache(cacheKey, 1000 * 60 * 15);
  if (cached?.length) {
    return {
      users: cached.map(toBasicUser),
      fromCache: true,
      fromDatabase: true,
    };
  }

  const qs = new URLSearchParams({
    country: slug,
    has_email: "true",
    limit: "5000",
  });
  const { res } = await apiFetch(
    `/extension/users?${qs}`,
    { timeoutMs: 60000 },
    check.apiUrl
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || err.error || `HTTP ${res.status}`);
  }
  const data = await res.json();
  const users = (data.users || []).map(toBasicUser);
  if (!users.length) {
    throw new Error(`No archived users with email for "${slug}".`);
  }
  await setCache(cacheKey, users);
  return { users, fromCache: false, fromDatabase: true };
}

function toBasicUser(u) {
  return {
    ...u,
    avatar: u.avatar || u.avatarUrl || `https://github.com/${u.login}?s=96`,
    profile: u.profile || `https://github.com/${u.login}`,
    html_url: u.html_url || `https://github.com/${u.login}`,
    fromDatabase: true,
  };
}

async function enrichOne(login, base = {}) {
  return mergeUserFields({ login, ...base, fromDatabase: true }, base);
}

async function sendEmailDirect(msg) {
  const address = (msg.email || msg.to || "").trim();
  const login = (msg.login || "").trim().toLowerCase();
  const subject = (msg.subject || "").trim();
  const body = sanitizeEmailBody(msg.body || msg.text || "");

  if (!address) {
    return { ok: false, error: "No email address for this contact." };
  }
  if (!login) {
    return { ok: false, error: "githubLogin is required." };
  }

  const resolved = resolveComposeForEmail(address, { subject, body });
  if (!resolved.ok) {
    return { ok: false, error: resolved.error, domain: resolved.domain };
  }

  const smtp = await loadSmtpFromStorage();
  /** Prefer Gmail SMTP when configured (default send path). */
  const sendProvider = smtp?.gmail ? "gmail" : resolved.provider;
  const cfgErr = providerConfigError(sendProvider, smtp);
  if (cfgErr) {
    return {
      ok: false,
      error: cfgErr,
      needsConfiguration: true,
      browserFallback: true,
      composeUrl: resolved.url,
    };
  }

  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline." };
  }

  const { operatorLabel } = await chrome.storage.sync.get("operatorLabel");
  const payload = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      githubLogin: login,
      to: address,
      subject,
      body,
      fromName: operatorLabel || smtp?.gmail?.user?.split("@")[0] || "",
      provider: sendProvider,
      smtp,
    }),
    timeoutMs: 120000,
  };
  let res;
  let data = {};
  const sendPaths = ["/api/send-email", "/extension/send-email"];
  let lastSendErr = "";
  for (const path of sendPaths) {
    try {
      ({ res } = await apiFetch(path, payload, check.apiUrl));
      data = await res.json().catch(() => ({}));
      if (res.ok) break;
      lastSendErr = formatHttpError(res.status, data, `Send failed (${res.status})`);
      if (res.status !== 404) break;
    } catch (err) {
      lastSendErr = err.message || "Send failed";
    }
  }

  if (!res?.ok) {
    const errText = lastSendErr || formatHttpError(res?.status, data, "Send failed");
    return {
      ok: false,
      error: typeof errText === "string" ? errText : JSON.stringify(errText),
      needsConfiguration: /not configured|authenticator|app password|oauth/i.test(
        String(errText)
      ),
      browserFallback: true,
      composeUrl: resolved.ok ? resolved.url : null,
    };
  }

  chrome.runtime.sendMessage({ type: "SAVED_LIST_UPDATED" }).catch(() => {});
  const count = data.emailsSentCount ?? data.contact?.emailsSentCount ?? 0;
  return {
    ok: true,
    provider: data.provider || resolved.provider,
    providerLabel: resolved.providerLabel,
    email: address,
    login,
    emailsSentCount: count,
    contact: data.contact ? contactToUser(data.contact) : null,
  };
}

async function markEmailSent(login) {
  const key = String(login || "").trim().toLowerCase();
  if (!key) return { ok: false, error: "login required" };

  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline" };
  }

  try {
    const { res } = await apiFetch(
      `/extension/contacts/${encodeURIComponent(key)}/outreach`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outreachStatus: "sent" }),
        timeoutMs: 20000,
      },
      check.apiUrl
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.detail || data.error || `Failed (${res.status})` };
    }
    chrome.runtime.sendMessage({ type: "SAVED_LIST_UPDATED" }).catch(() => {});
    const contact = data.contact ? contactToUser(data.contact) : null;
    return {
      ok: true,
      contact,
      emailsSentCount: contact?.emailsSentCount ?? data.contact?.emailsSentCount ?? 0,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function markEmailRead(login) {
  const key = String(login || "").trim().toLowerCase();
  if (!key) return { ok: false, error: "login required" };

  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline" };
  }

  try {
    const { res } = await apiFetch(
      `/extension/contacts/${encodeURIComponent(key)}/outreach`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outreachStatus: "read" }),
        timeoutMs: 20000,
      },
      check.apiUrl
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.detail || data.error || `Failed (${res.status})` };
    }
    chrome.runtime.sendMessage({ type: "SAVED_LIST_UPDATED" }).catch(() => {});
    return { ok: true, contact: data.contact ? contactToUser(data.contact) : null };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function openGithubWithPanel() {
  const tabs = await chrome.tabs.query({ url: ["https://github.com/*"] });
  const tab = tabs[0];
  if (tab?.id) {
    await chrome.tabs.update(tab.id, { active: true });
    chrome.tabs.sendMessage(tab.id, { type: "SHOW_PANEL" }).catch(() => {});
    return { ok: true, tabId: tab.id };
  }
  const created = await chrome.tabs.create({ url: GITHUB_HOME });
  return { ok: true, tabId: created.id, opened: true };
}

async function getCache(key, ttl = CACHE_TTL_MS) {
  const data = await chrome.storage.local.get(key);
  const entry = data[key];
  if (!entry) return null;
  if (Date.now() - entry.ts > ttl) {
    await chrome.storage.local.remove(key);
    return null;
  }
  return entry.users ?? entry.data ?? entry;
}

async function setCache(key, value) {
  await chrome.storage.local.set({
    [key]: { ts: Date.now(), users: value, data: value },
  });
}

async function gmailOAuthConnect(msg = {}) {
  const gmailUserInput = (msg.smtpGmailUser || "").trim();
  if (gmailUserInput) {
    try {
      validateSmtpUserForProvider("gmail", gmailUserInput);
      await chrome.storage.local.set({
        smtpGmailUser: gmailUserInput.toLowerCase(),
      });
      await chrome.storage.sync.set({ smtpGmailEnabled: true });
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  const check = await ensureServerConnection();
  if (!check.connected) {
    return { ok: false, error: check.error || "Server offline." };
  }
  if (!check.oauthReady) {
    return {
      ok: false,
      error:
        "Google sign-in is not configured on the server. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to backend/.env, or use an App Password.",
    };
  }

  let cfgRes;
  ({ res: cfgRes } = await apiFetch("/api/oauth/google/config", {}, check.apiUrl));
  const cfg = await cfgRes.json().catch(() => ({}));
  if (!cfgRes.ok || !cfg.ok) {
    return {
      ok: false,
      error: cfg.error || "Google OAuth not configured on server. Use App Password.",
    };
  }

  const redirectUri = chrome.identity.getRedirectURL();
  const authUrl = buildGoogleAuthUrl(cfg.clientId, redirectUri);

  const redirectUrl = await new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow(
      { url: authUrl, interactive: true },
      (responseUrl) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!responseUrl) {
          reject(new Error("Google sign-in was cancelled."));
          return;
        }
        resolve(responseUrl);
      }
    );
  });

  const code = parseOAuthRedirect(redirectUrl);

  let tokenRes;
  ({ res: tokenRes } = await apiFetch(
    "/api/oauth/google/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, redirectUri }),
    },
    check.apiUrl
  ));
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData.ok) {
    const detail = tokenData.detail || tokenData.error;
    return {
      ok: false,
      error: detail || "OAuth token exchange failed",
    };
  }

  const local = await chrome.storage.local.get(["smtpGmailUser"]);
  const email = tokenData.email || local.smtpGmailUser || "";
  if (email) {
    await chrome.storage.local.set({
      smtpGmailUser: String(email).toLowerCase(),
      gmailOAuthRefresh: tokenData.refreshToken,
      gmailOAuthUser: String(email).toLowerCase(),
    });
  } else {
    await chrome.storage.local.set({
      gmailOAuthRefresh: tokenData.refreshToken,
      gmailOAuthUser: local.smtpGmailUser || "",
    });
  }
  await chrome.storage.sync.set({
    gmailAuthMethod: "oauth2",
    smtpGmailEnabled: true,
  });

  const smtp = await loadSmtpFromStorage();
  const test = await testSmtpAccount({ provider: "gmail" });

  return {
    ok: true,
    email,
    smtp: smtpStatus(smtp, { gmailAuthMethod: "oauth2" }),
    test,
    hasGmailOAuth: true,
    message: "Your existing Google account is connected (OAuth).",
  };
}
