import { resolveAvatarUrl } from "./avatar-url.js";

/** Map Supabase contact row to extension user list item */
export function contactToUser(contact) {
  const login = contact.githubLogin || contact.login || "";
  return {
    login,
    name: contact.name || login,
    company: contact.company || null,
    location: contact.location || null,
    country: contact.country || null,
    bio: contact.description || null,
    email: contact.email || null,
    emailSource: contact.emailSource || null,
    allEmails:
      contact.allEmails?.length > 0
        ? contact.allEmails
        : contact.email
          ? [contact.email]
          : [],
    hasEmail: !!(contact.email || contact.allEmails?.length),
    html_url:
      contact.githubUrl ||
      (login.startsWith("mail-") ? "" : `https://github.com/${login}`),
    avatar: resolveAvatarUrl(contact),
    avatarUrl: contact.avatarUrl || "",
    blog: contact.website || null,
    totalContributions: contact.totalContributions || 0,
    publicContributions: contact.publicContributions || 0,
    addedAt: contact.addedAt,
    outreachStatus: contact.outreachStatus,
    emailReadAt: contact.emailReadAt || null,
    emailsSentCount: contact.emailsSentCount || 0,
    ownerIp: contact.ownerIp || "",
    savedIp: contact.contactIp || contact.savedIp || "",
    fromDatabase: true,
  };
}
