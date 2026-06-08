/** Resolve a display avatar URL for list/detail/compose (never broken GitHub URLs for mail-* logins). */
export function resolveAvatarUrl(contact = {}) {
  const stored = String(contact.avatarUrl || contact.avatar || "").trim();
  if (stored && isUsableAvatarUrl(stored, contact)) {
    return stored;
  }

  const email = String(
    contact.email || contact.allEmails?.[0] || ""
  )
    .trim()
    .toLowerCase();
  if (email && email.includes("@")) {
    return `https://www.gravatar.com/avatar?d=identicon&s=128&email=${encodeURIComponent(email)}`;
  }

  const login = String(contact.githubLogin || contact.login || "").trim();
  if (login && !login.startsWith("mail-")) {
    return `https://github.com/${login}.png`;
  }

  const label = String(contact.name || login || "Contact").trim() || "Contact";
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(label)}&background=1f6feb&color=fff&size=128`;
}

function isUsableAvatarUrl(url, contact) {
  const login = String(contact.githubLogin || contact.login || "").toLowerCase();
  if (login.startsWith("mail-") && url.includes("github.com/")) {
    return false;
  }
  return true;
}
