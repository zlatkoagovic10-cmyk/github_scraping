import { DEFAULT_API_URL } from "../lib/constants.js";
import { validateGmailPassLocal } from "../lib/credential-input.js";

const apiUrlInput = document.getElementById("apiUrl");
const apiAutoCheck = document.getElementById("apiAuto");
const refreshApiBtn = document.getElementById("refreshApi");
const operatorLabelInput = document.getElementById("operatorLabel");
const requestJoinBtn = document.getElementById("requestJoin");
const saveBtn = document.getElementById("save");
const openPanelBtn = document.getElementById("openPanel");
const statusEl = document.getElementById("status");
const serverLine = document.getElementById("serverLine");
const setupBadge = document.getElementById("setupBadge");
const joinStatusLine = document.getElementById("joinStatusLine");
const clientIpLine = document.getElementById("clientIpLine");
const stepServer = document.getElementById("stepServer");
const stepEmail = document.getElementById("stepEmail");
const gmailUser = document.getElementById("gmailUser");
const gmailPass = document.getElementById("gmailPass");
const gmailEnabled = document.getElementById("gmailEnabled");
const outlookUser = document.getElementById("outlookUser");
const outlookPass = document.getElementById("outlookPass");
const outlookEnabled = document.getElementById("outlookEnabled");
const gmailStatus = document.getElementById("gmailStatus");
const outlookStatus = document.getElementById("outlookStatus");
const gmailPassHint = document.getElementById("gmailPassHint");
const outlookPassHint = document.getElementById("outlookPassHint");
const testGmailBtn = document.getElementById("testGmail");
const testOutlookBtn = document.getElementById("testOutlook");
const connectGoogleBtn = document.getElementById("connectGoogle");

let lastSettings = {};
let serverConnected = false;
let joinApproved = false;

function sendMessage(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res ?? { ok: false, error: "No response" });
    });
  });
}

function setStatus(text, ok) {
  statusEl.textContent = text || "";
  statusEl.className = ok ? "status ok" : "status err";
}

function setApiFieldState() {
  const auto = apiAutoCheck.checked;
  apiUrlInput.readOnly = auto;
  apiUrlInput.classList.toggle("readonly", auto);
}

function buildSaveMessage() {
  const msg = {
    type: "SAVE_SETTINGS",
    operatorLabel: operatorLabelInput?.value.trim() || "",
    apiUrlAuto: apiAutoCheck.checked,
    apiUrl: apiAutoCheck.checked ? undefined : apiUrlInput.value.trim(),
    smtpGmailEnabled: gmailEnabled?.checked,
    smtpOutlookEnabled: outlookEnabled?.checked,
    smtpGmailUser: gmailUser?.value.trim(),
    smtpOutlookUser: outlookUser?.value.trim(),
  };
  const gp = gmailPass?.value.trim();
  const op = outlookPass?.value.trim();
  if (gp) msg.smtpGmailPass = gp;
  if (op) msg.smtpOutlookPass = op;
  return msg;
}

function buildTestMessage(provider) {
  return {
    type: "TEST_SMTP",
    provider,
    smtpGmailEnabled: gmailEnabled?.checked,
    smtpOutlookEnabled: outlookEnabled?.checked,
    smtpGmailUser: gmailUser?.value.trim(),
    smtpGmailPass: gmailPass?.value.trim(),
    smtpOutlookUser: outlookUser?.value.trim(),
    smtpOutlookPass: outlookPass?.value.trim(),
  };
}

function updateGmailPassHint(res = {}) {
  if (!gmailPassHint) return;
  if (res.hasGmailOAuth) {
    gmailPassHint.textContent =
      "Google account connected (OAuth). App Password is optional.";
    gmailPassHint.className = "hint field-hint ok";
    return;
  }
  if (res.hasGmailPass) {
    gmailPassHint.textContent = "App password saved (leave blank to keep)";
    gmailPassHint.className = "hint field-hint ok";
    return;
  }
  gmailPassHint.textContent =
    "Prefer Connect with Google (your existing account), or use a 16-character App Password.";
  gmailPassHint.className = "hint field-hint";
}

function updateAccountPills(smtp) {
  const g = smtp?.gmail;
  const o = smtp?.outlook;
  if (gmailStatus) {
    const label = g?.configured
      ? g.oauth || g.method === "oauth2"
        ? "Google connected"
        : "Ready"
      : "Not set";
    gmailStatus.textContent = label;
    gmailStatus.className = `account-pill ${g?.configured ? "ok" : ""}`;
  }
  if (outlookStatus) {
    outlookStatus.textContent = o?.configured ? "Ready" : "Not set";
    outlookStatus.className = `account-pill ${o?.configured ? "ok" : ""}`;
  }
  if (stepEmail) {
    const emailOn = gmailEnabled?.checked || outlookEnabled?.checked;
    const ready = g?.configured || o?.configured;
    if (!emailOn) {
      stepEmail.textContent = "Skipped";
      stepEmail.className = "step-status ok";
    } else if (ready) {
      stepEmail.textContent = "Ready";
      stepEmail.className = "step-status ok";
    } else {
      stepEmail.textContent = "Configure";
      stepEmail.className = "step-status warn";
    }
  }
}

function renderJoinUi(data = {}) {
  const connected = !!(data.serverConnected ?? data.connected);
  const status = data.joinStatus || "none";
  joinApproved = !!data.approved;
  serverConnected = connected;

  if (connectGoogleBtn) {
    connectGoogleBtn.disabled = data.oauthReady === false;
    connectGoogleBtn.title = data.oauthReady
      ? "Sign in with your existing Google / Gmail account (works with 2FA)"
      : "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to backend/.env";
  }

  if (!connected) {
    serverLine.textContent = data.joinMessage || data.error || "Server offline";
    serverLine.className = "server-line offline";
    if (stepServer) {
      stepServer.textContent = "Offline";
      stepServer.className = "step-status warn";
    }
    joinStatusLine.textContent =
      "Start backend\\start-api.ps1 on the server PC, then click Refresh connection.";
    requestJoinBtn.disabled = true;
    updateSetupBadge();
    return;
  }

  serverLine.textContent = data.apiUrl || "Server connected";
  serverLine.className = "server-line ok";
  clientIpLine.textContent = data.clientIp ? `Your IP: ${data.clientIp}` : "";

  if (joinApproved) {
    if (stepServer) {
      stepServer.textContent = "Approved";
      stepServer.className = "step-status ok";
    }
    joinStatusLine.textContent =
      data.joinMessage || "Approved — open GitHub and use Browse / My List.";
    requestJoinBtn.disabled = true;
    requestJoinBtn.textContent = "Access approved";
  } else if (status === "pending") {
    if (stepServer) {
      stepServer.textContent = "Pending";
      stepServer.className = "step-status warn";
    }
    joinStatusLine.textContent =
      data.joinMessage ||
      "Waiting for admin approval (management app → Program users).";
    requestJoinBtn.disabled = false;
    requestJoinBtn.textContent = "Request sent — resend";
  } else if (status === "rejected") {
    if (stepServer) {
      stepServer.textContent = "Rejected";
      stepServer.className = "step-status warn";
    }
    joinStatusLine.textContent = data.joinMessage || "Request was rejected.";
    requestJoinBtn.disabled = false;
    requestJoinBtn.textContent = "Request access again";
  } else {
    if (stepServer) {
      stepServer.textContent = "Join required";
      stepServer.className = "step-status warn";
    }
    joinStatusLine.textContent =
      'Click "Request server access" so an admin can approve your IP.';
    requestJoinBtn.disabled = false;
    requestJoinBtn.textContent = "Request server access";
  }
  updateSetupBadge();
}

function updateSetupBadge() {
  if (!setupBadge) return;
  const emailOn = gmailEnabled?.checked || outlookEnabled?.checked;
  const emailReady =
    lastSettings.smtp?.gmail?.configured || lastSettings.smtp?.outlook?.configured;
  const ready = serverConnected && joinApproved && (!emailOn || emailReady);
  setupBadge.textContent = ready ? "Ready" : joinApproved ? "Email" : "Setup";
  setupBadge.className = `setup-badge ${ready ? "setup-badge-ok" : "setup-badge-warn"}`;
}

async function loadSettings() {
  const res = await sendMessage({ type: "GET_SETTINGS" });
  lastSettings = res || {};
  if (res?.apiUrl) apiUrlInput.value = res.apiUrl;
  if (res?.apiUrlAuto !== undefined) apiAutoCheck.checked = res.apiUrlAuto;
  if (res?.operatorLabel) operatorLabelInput.value = res.operatorLabel;
  if (res?.smtpGmailUser) gmailUser.value = res.smtpGmailUser;
  if (res?.smtpOutlookUser) outlookUser.value = res.smtpOutlookUser;
  if (res?.smtpGmailEnabled !== undefined) gmailEnabled.checked = res.smtpGmailEnabled;
  if (res?.smtpOutlookEnabled !== undefined) outlookEnabled.checked = res.smtpOutlookEnabled;
  setApiFieldState();
  renderJoinUi(res);
  updateGmailPassHint(res);
  updateAccountPills(res.smtp || {});
  updateSetupBadge();
}

async function refreshConnection() {
  setStatus("Checking server…", true);
  const res = await sendMessage({ type: "CHECK_SERVER" });
  renderJoinUi(res);
  setStatus(
    res.connected ? "Server reachable." : res.error || "Offline",
    !!res.connected
  );
}

async function requestJoin() {
  setStatus("Saving & sending join request…", true);
  const saveRes = await sendMessage(buildSaveMessage());
  if (!saveRes.ok) {
    setStatus(saveRes.error || "Save failed", false);
    return;
  }
  const res = await sendMessage({ type: "REQUEST_SERVER_JOIN" });
  if (!res.ok) {
    setStatus(res.error || "Request failed", false);
    return;
  }
  setStatus(res.message || "Join request sent.", true);
  const check = await sendMessage({ type: "GET_SETTINGS" });
  lastSettings = check;
  renderJoinUi(check);
}

async function saveAll() {
  const needsPass =
    gmailEnabled?.checked &&
    !lastSettings.hasGmailPass &&
    !lastSettings.hasGmailOAuth;
  const gmailCheck = validateGmailPassLocal(gmailPass?.value || "", {
    required: needsPass,
  });
  if (!gmailCheck.ok) {
    setStatus(gmailCheck.error, false);
    if (gmailPassHint) {
      gmailPassHint.textContent = gmailCheck.error;
      gmailPassHint.className = "hint field-hint err";
    }
    return;
  }
  setStatus("Saving…", true);
  const res = await sendMessage(buildSaveMessage());
  if (!res.ok) {
    setStatus(res.error || "Save failed", false);
    return;
  }
  lastSettings = res;
  renderJoinUi(res);
  updateGmailPassHint(res);
  updateAccountPills(res.smtp || {});
  updateSetupBadge();
  setStatus("Configuration saved.", true);
}

async function testProvider(provider) {
  const btn = provider === "gmail" ? testGmailBtn : testOutlookBtn;
  const prev = btn?.textContent;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Testing…";
  }
  setStatus(`Saving & testing ${provider}…`, true);
  const saveRes = await sendMessage(buildSaveMessage());
  if (!saveRes.ok) {
    setStatus(saveRes.error || "Save failed — fix fields above", false);
    if (btn) {
      btn.disabled = false;
      btn.textContent = prev;
    }
    return;
  }
  lastSettings = saveRes;
  updateGmailPassHint(saveRes);
  const res = await sendMessage(buildTestMessage(provider));
  setStatus(res.ok ? res.message || "OK" : res.error || "Failed", !!res.ok);
  if (btn) {
    btn.disabled = false;
    btn.textContent = prev;
  }
  if (res.smtp) updateAccountPills(res.smtp);
}

connectGoogleBtn?.addEventListener("click", async () => {
  const u = gmailUser?.value.trim();
  if (!u || !/^[^\s@]+@(gmail\.com|googlemail\.com)$/i.test(u)) {
    setStatus("Enter your @gmail.com address first, then Connect with Google.", false);
    return;
  }
  connectGoogleBtn.disabled = true;
  setStatus("Opening Google sign-in for your existing account…", true);
  const res = await sendMessage({
    type: "GMAIL_OAUTH_CONNECT",
    smtpGmailUser: u,
  });
  connectGoogleBtn.disabled = lastSettings.oauthReady === false;
  if (res?.ok) {
    lastSettings = { ...lastSettings, ...res, hasGmailOAuth: true };
    if (res.email) gmailUser.value = res.email;
    updateGmailPassHint({ hasGmailOAuth: true });
    if (res.smtp) updateAccountPills(res.smtp);
    setStatus(
      res.test?.ok
        ? res.message || "Google account connected and tested."
        : `${res.message || "Connected."} ${res.test?.error || "Run Test Gmail."}`,
      !!res.test?.ok
    );
    return;
  }
  setStatus(res?.error || "Google sign-in failed", false);
});

apiAutoCheck.addEventListener("change", setApiFieldState);
refreshApiBtn.addEventListener("click", refreshConnection);
requestJoinBtn.addEventListener("click", requestJoin);
saveBtn.addEventListener("click", saveAll);
openPanelBtn.addEventListener("click", async () => {
  const res = await sendMessage({ type: "OPEN_GITHUB_PANEL" });
  if (res?.error) setStatus(res.error, false);
});
testGmailBtn?.addEventListener("click", () => testProvider("gmail"));
testOutlookBtn?.addEventListener("click", () => testProvider("outlook"));

loadSettings().then(refreshConnection);
