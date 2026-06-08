import { detectEmailProvider, buildComposeUrl, getProviderLabel } from "./email-compose.js";
import { extractEmailsFromText, isNoreplyEmail } from "./contact.js";

const GMAIL_RE = /@(gmail\.com|googlemail\.com)$/i;

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function pushEmail(pool, seen, raw) {
  const e = normalizeEmail(raw);
  if (!e || !e.includes("@") || isNoreplyEmail(e) || seen.has(e)) return;
  seen.add(e);
  pool.push(e);
}

/** Collect every email stored on a contact record. */
export function collectContactEmails(user = {}) {
  const pool = [];
  const seen = new Set();

  pushEmail(pool, seen, user.email);
  if (Array.isArray(user.allEmails)) {
    for (const e of user.allEmails) pushEmail(pool, seen, e);
  }
  for (const e of extractEmailsFromText(user.bio || user.description || "")) {
    pushEmail(pool, seen, e);
  }
  for (const e of extractEmailsFromText(user.blog || user.website || "")) {
    pushEmail(pool, seen, e);
  }

  return sortEmailsGmailFirst(pool);
}

/** Gmail addresses first, then Outlook, then others. */
export function sortEmailsGmailFirst(emails = []) {
  const gmail = [];
  const outlook = [];
  const other = [];
  for (const e of emails) {
    if (GMAIL_RE.test(e)) gmail.push(e);
    else if (detectEmailProvider(e) === "outlook") outlook.push(e);
    else other.push(e);
  }
  return [...gmail, ...outlook, ...other];
}

/** Prefer @gmail.com from stored contact data (profile, commits, bio, etc.). */
export function extractGmailFromContact(user = {}) {
  const pool = collectContactEmails(user);
  return pool.find((e) => GMAIL_RE.test(e)) || null;
}

function shortEmailLabel(email) {
  const e = normalizeEmail(email);
  const [local, domain] = e.split("@");
  if (!domain) return e;
  const showLocal = local.length > 12 ? `${local.slice(0, 10)}…` : local;
  return `${showLocal}@${domain}`;
}

function buildGmailActions(email, displayName, login) {
  const name = displayName || login || email;
  const meetInviteBody = [
    `${name} is inviting you to join a video call.`,
    "",
    "Join now: https://meet.google.com/new",
    "",
    "— Sent via GitHub Contact Explorer",
  ].join("\n");

  return {
    sendMail: buildComposeUrl(email, "gmail", {}),
    message: `https://mail.google.com/mail/u/0/#chat/dm/${encodeURIComponent(email)}`,
    videoMeet: "https://meet.google.com/new",
    videoMeetNew: "https://meet.google.com/new",
    videoInvite: buildComposeUrl(email, "gmail", {
      subject: `Video call invitation — ${name}`,
      body: meetInviteBody,
    }),
    addContact: `https://contacts.google.com/search/${encodeURIComponent(email)}`,
    calendar: `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(`Meeting with ${name}`)}&add=${encodeURIComponent(email)}`,
  };
}

function buildOutlookActions(email, displayName, login) {
  const name = displayName || login || email;
  const teamsBody = encodeURIComponent(
    `${name} invited you to connect.\n\n— GitHub Contact Explorer`
  );

  return {
    sendMail: buildComposeUrl(email, "outlook", {}),
    message: `https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(email)}`,
    videoMeet: `https://teams.microsoft.com/l/meeting/new?subject=${encodeURIComponent(`Call with ${name}`)}&attendees=${encodeURIComponent(email)}`,
    videoInvite: buildComposeUrl(email, "outlook", {
      subject: `Meeting invitation — ${name}`,
      body: `You're invited to a call with ${name}.\n\nOpen Teams to join.`,
    }),
    addContact: `https://outlook.live.com/people/0/?q=${encodeURIComponent(email)}`,
    calendar: `https://outlook.live.com/calendar/0/deeplink/compose?path=/calendar/action/compose&rru=addevent&to=${encodeURIComponent(email)}&subject=${encodeURIComponent(`Meeting with ${name}`)}`,
  };
}

/**
 * Resolve contact hub: extract Gmail when possible, build action URLs.
 * @param {object} user
 */
export function resolveContactHub(user = {}) {
  const allEmails = collectContactEmails(user);
  const gmail = allEmails.find((e) => GMAIL_RE.test(e)) || null;
  const primary = normalizeEmail(user.email);
  const email = gmail || primary || allEmails[0] || null;

  if (!email) {
    return {
      ok: false,
      error: "No email on file. Open Info to scan commits and profile.",
    };
  }

  /** Any Gmail on file wins — Send Email always targets Gmail first. */
  const provider = gmail ? "gmail" : detectEmailProvider(email);
  if (!provider) {
    return {
      ok: false,
      error: `Only Gmail and Outlook addresses are supported (found ${email}).`,
      email,
      allEmails,
    };
  }

  const sendEmail = gmail || email;
  const displayName = (user.name || user.login || sendEmail.split("@")[0] || "").trim();
  const login = (user.login || user.githubLogin || "").trim();
  const actions =
    provider === "gmail"
      ? buildGmailActions(sendEmail, displayName, login)
      : buildOutlookActions(sendEmail, displayName, login);

  const meetPreview =
    provider === "gmail"
      ? `${displayName || login} is inviting you to join a video call.`
      : `${displayName || login} is inviting you to a meeting.`;

  return {
    ok: true,
    email: sendEmail,
    gmail: gmail || (provider === "gmail" ? sendEmail : null),
    gmailExtracted: !!gmail && gmail !== primary,
    gmailFirst: !!gmail,
    provider,
    providerLabel: getProviderLabel(provider),
    displayName,
    login,
    shortEmail: shortEmailLabel(sendEmail),
    fullEmail: sendEmail,
    allEmails,
    actions,
    meetPreview,
    avatar:
      user.avatar ||
      user.avatarUrl ||
      (login.startsWith("mail-")
        ? `https://www.gravatar.com/avatar?d=identicon&s=128&email=${encodeURIComponent(sendEmail)}`
        : `https://github.com/${login}.png`),
  };
}
