/**
 * Local contact hub (no service worker) — used when GET_CONTACT_HUB is unavailable.
 */
(function () {
  const NOREPLY_PATTERNS = [
    /noreply\.github\.com$/i,
    /users\.noreply\.github\.com$/i,
    /@users\.noreply\.github\.com$/i,
  ];

  const GMAIL_RE = /@(gmail\.com|googlemail\.com)$/i;
  const OUTLOOK_RE =
    /@(outlook\.(com|co\.uk|fr|de|es|it)|hotmail\.(com|co\.uk|fr|de|es|it)|live\.(com|co\.uk|fr|de)|msn\.com)$/i;
  const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

  function norm(e) {
    return String(e || "").trim().toLowerCase();
  }

  function isNoReply(email) {
    const e = norm(email);
    if (!e || !e.includes("@")) return true;
    return NOREPLY_PATTERNS.some((p) => p.test(e));
  }

  function isClaimable(email) {
    const e = norm(email);
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !isNoReply(e);
  }

  function loginsMatch(a, b) {
    const x = norm(a);
    const y = norm(b);
    if (!x || !y) return false;
    if (x === y) return true;
    const strip = (l) => l.replace(/^mail-/, "");
    return strip(x) === strip(y) || x === `mail-${y}` || y === `mail-${x}`;
  }

  function collectEmails(user) {
    const pool = [];
    const seen = new Set();
    const add = (raw) => {
      const e = norm(raw);
      if (!e || !e.includes("@") || seen.has(e)) return;
      seen.add(e);
      pool.push(e);
    };
    add(user.email);
    if (Array.isArray(user.allEmails)) user.allEmails.forEach(add);
    const text = [user.bio, user.description, user.blog, user.website].filter(Boolean).join(" ");
    const found = text.match(EMAIL_RE) || [];
    found.forEach(add);
    const gmail = [];
    const outlook = [];
    const other = [];
    for (const e of pool) {
      if (GMAIL_RE.test(e)) gmail.push(e);
      else if (OUTLOOK_RE.test(e)) outlook.push(e);
      else other.push(e);
    }
    return [...gmail, ...outlook, ...other];
  }

  function detectProvider(email) {
    if (GMAIL_RE.test(email)) return "gmail";
    if (OUTLOOK_RE.test(email)) return "outlook";
    return null;
  }

  function shortLabel(email) {
    const [local, domain] = email.split("@");
    const show = local.length > 12 ? `${local.slice(0, 10)}…` : local;
    return `${show}@${domain}`;
  }

  function gmailCompose(email, sub, body) {
    const p = new URLSearchParams({ view: "cm", fs: "1", to: email });
    if (sub) p.set("su", sub);
    if (body) p.set("body", body);
    return `https://mail.google.com/mail/?${p}`;
  }

  function outlookCompose(email, sub, body) {
    const p = new URLSearchParams({ to: email });
    if (sub) p.set("subject", sub);
    if (body) p.set("body", body);
    return `https://outlook.live.com/mail/0/deeplink/compose?${p}`;
  }

  function buildActions(provider, email, name, login) {
    if (provider === "gmail") {
      const meetBody = [
        `${name} is inviting you to join a video call happening now.`,
        "",
        "Join: https://meet.google.com/new",
        "",
        "— GitHub Contact Explorer",
      ].join("\n");
      return {
        sendMail: gmailCompose(email, "", ""),
        message: `https://mail.google.com/mail/u/0/#chat/dm/${encodeURIComponent(email)}`,
        videoMeet: "https://meet.google.com/new",
        videoMeetNew: "https://meet.google.com/new",
        videoInvite: gmailCompose(
          email,
          `Video call invitation — ${name}`,
          meetBody
        ),
        addContact: `https://contacts.google.com/search/${encodeURIComponent(email)}`,
        calendar: `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(`Meeting with ${name}`)}&add=${encodeURIComponent(email)}`,
      };
    }
    return {
      sendMail: outlookCompose(email, "", ""),
      message: `https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(email)}`,
      videoMeet: `https://teams.microsoft.com/l/meeting/new?subject=${encodeURIComponent(`Call with ${name}`)}&attendees=${encodeURIComponent(email)}`,
      videoInvite: outlookCompose(
        email,
        `Meeting — ${name}`,
        `You're invited to a call with ${name}.`
      ),
      addContact: `https://outlook.live.com/people/0/?q=${encodeURIComponent(email)}`,
      calendar: `https://outlook.live.com/calendar/0/deeplink/compose?path=/calendar/action/compose&rru=addevent&to=${encodeURIComponent(email)}`,
    };
  }

  window.GHCE_resolveContactHub = function (user) {
    const pool = collectEmails(user || {});
    const gmail = pool.find((e) => GMAIL_RE.test(e));
    const primary = norm(user.email);
    const email = gmail || primary || pool[0] || null;
    const provider = gmail ? "gmail" : detectProvider(email);
    if (!email) {
      return { ok: false, error: "No email on file. Open Info to scan profile and commits." };
    }
    if (!provider) {
      return {
        ok: false,
        error: `Only Gmail and Outlook are supported (${email}).`,
        email,
      };
    }
    const login = (user.login || user.githubLogin || "").trim();
    const displayName = (user.name || login || email.split("@")[0] || "").trim();
    const sendEmail = gmail || email;
    const actions = buildActions(provider, sendEmail, displayName, login);
    return {
      ok: true,
      email: sendEmail,
      gmail: gmail || (provider === "gmail" ? sendEmail : null),
      gmailExtracted: !!gmail && gmail !== primary,
      gmailFirst: !!gmail,
      provider,
      providerLabel: provider === "gmail" ? "Gmail" : "Outlook",
      displayName,
      login,
      shortEmail: shortLabel(sendEmail),
      fullEmail: sendEmail,
      actions,
      meetPreview:
        provider === "gmail"
          ? `${displayName || login} is inviting you to join a video call happening now`
          : `${displayName || login} is inviting you to a Teams meeting`,
      avatar:
        user.avatar || user.avatarUrl || `https://github.com/${login}.png`,
    };
  };

  window.GHCE_EMAIL = { isNoReply, isClaimable, loginsMatch, norm };
})();
