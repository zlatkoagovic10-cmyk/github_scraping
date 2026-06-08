import { resolveAvatarUrl } from "./avatar-url.js";

/** Build Supabase-ready payload from extension user object */
export function buildContactPayload(user, context = {}) {
  const login = (user.login || "").trim();
  const key = login.toLowerCase();
  const emails =
    user.allEmails?.length > 0
      ? user.allEmails
      : user.email
        ? [user.email]
        : [];
  const avatarUrl =
    String(user.avatarUrl || user.avatar || "").trim() ||
    resolveAvatarUrl({ ...user, login: key, allEmails: emails });

  return {
    githubLogin: key,
    login,
    name: user.name || login,
    company: user.company || "",
    description: user.bio || user.description || "",
    email: user.email || emails[0] || "",
    allEmails: emails,
    location: user.location || user.country || context.country || "",
    country: user.country || context.country || "",
    githubUrl:
      user.html_url ||
      user.profile ||
      (key.startsWith("mail-") ? "" : `https://github.com/${login}`),
    avatarUrl,
    website: user.website || user.blog || "",
    emailSource: user.emailSource || (key.startsWith("mail-") ? "manual" : ""),
    totalContributions: user.totalContributions || 0,
    publicContributions: user.publicContributions || 0,
    addedAt: new Date().toISOString(),
  };
}
