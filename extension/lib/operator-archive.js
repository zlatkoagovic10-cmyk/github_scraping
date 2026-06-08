import { SMTP_LOCAL_KEYS } from "./smtp-config.js";

export function buildOperatorProfileBody(sync, local, apiUrl, operatorLabel = "") {
  const label =
    operatorLabel ||
    sync.operatorLabel ||
    (local.smtpGmailUser || local.gmailOAuthUser || "").split("@")[0] ||
    "";

  return {
    operatorLabel: label,
    apiUrl: (apiUrl || sync.apiUrl || "").replace(/\/$/, ""),
    apiUrlAuto: sync.apiUrlAuto !== false,
    githubToken: sync.githubToken || "",
    gmailUser: local.smtpGmailUser || local.gmailOAuthUser || "",
    gmailEnabled: sync.smtpGmailEnabled !== false,
    gmailAuthMethod: sync.gmailAuthMethod || "app_password",
    outlookUser: local.smtpOutlookUser || "",
    outlookEnabled: sync.smtpOutlookEnabled !== false,
    secrets: {
      smtpGmailPass: local.smtpGmailPass || "",
      smtpOutlookPass: local.smtpOutlookPass || "",
      gmailOAuthRefresh: local.gmailOAuthRefresh || "",
      gmailOAuthUser: local.gmailOAuthUser || local.smtpGmailUser || "",
    },
  };
}

/** Apply archived profile into extension storage (for this or another PC). */
export async function applyOperatorProfile(profile) {
  if (!profile) return false;

  const syncPatch = {
    operatorLabel: profile.operatorLabel || "",
    apiUrlAuto: profile.apiUrlAuto !== false,
    smtpGmailEnabled: profile.gmailEnabled !== false,
    smtpOutlookEnabled: profile.outlookEnabled !== false,
    gmailAuthMethod: profile.gmailAuthMethod || "app_password",
  };
  if (profile.apiUrl) syncPatch.apiUrl = profile.apiUrl.replace(/\/$/, "");
  if (profile.githubToken) syncPatch.githubToken = profile.githubToken;

  await chrome.storage.sync.set(syncPatch);

  const secrets = profile.secrets || {};
  const localPatch = {};
  if (profile.gmailUser) localPatch.smtpGmailUser = profile.gmailUser;
  if (profile.outlookUser) localPatch.smtpOutlookUser = profile.outlookUser;
  if (secrets.smtpGmailPass) localPatch.smtpGmailPass = secrets.smtpGmailPass;
  if (secrets.smtpOutlookPass) localPatch.smtpOutlookPass = secrets.smtpOutlookPass;
  if (secrets.gmailOAuthRefresh) {
    localPatch.gmailOAuthRefresh = secrets.gmailOAuthRefresh;
    localPatch.gmailOAuthUser =
      secrets.gmailOAuthUser || profile.gmailUser || "";
  }
  if (Object.keys(localPatch).length) {
    await chrome.storage.local.set(localPatch);
  }
  return true;
}

export function profileSummary(profile) {
  if (!profile) return null;
  return {
    ownerIp: profile.ownerIp,
    operatorLabel: profile.operatorLabel,
    apiUrl: profile.apiUrl,
    gmailUser: profile.gmailUser,
    outlookUser: profile.outlookUser,
    updatedAt: profile.updatedAt,
  };
}
