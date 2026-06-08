import { EMAIL_REGEX, NOREPLY_PATTERNS } from "./constants.js";

export function isNoreplyEmail(email) {
  if (!email || typeof email !== "string") return true;
  const e = email.trim().toLowerCase();
  if (!e.includes("@")) return true;
  return NOREPLY_PATTERNS.some((p) => p.test(e));
}

export function extractEmailsFromText(text) {
  if (!text) return [];
  const found = text.match(EMAIL_REGEX) || [];
  return [...new Set(found.filter((e) => !isNoreplyEmail(e)))];
}

/**
 * Resolve best contact email from multiple sources (priority order).
 */
export function resolveContact({
  profileEmail,
  commitEmail,
  bio,
  blog,
  name,
}) {
  const sources = [];
  const candidates = [];

  if (profileEmail && !isNoreplyEmail(profileEmail)) {
    candidates.push({ email: profileEmail, source: "profile", confidence: 100 });
  }
  if (commitEmail && !isNoreplyEmail(commitEmail)) {
    candidates.push({ email: commitEmail, source: "commit", confidence: 85 });
  }
  for (const e of extractEmailsFromText(bio)) {
    candidates.push({ email: e, source: "bio", confidence: 70 });
  }
  for (const e of extractEmailsFromText(blog)) {
    candidates.push({ email: e, source: "blog", confidence: 65 });
  }

  const seen = new Set();
  for (const c of candidates.sort((a, b) => b.confidence - a.confidence)) {
    const key = c.email.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      sources.push(c);
    }
  }

  const primary = sources[0] || null;
  return {
    email: primary?.email || null,
    emailSource: primary?.source || null,
    allEmails: sources.map((s) => s.email),
    hasEmail: sources.length > 0,
    hasWebsite: !!(blog && blog.trim()),
    github: null,
  };
}

export function buildContactFlags(user) {
  return {
    hasEmail: !!user.email,
    hasWebsite: !!user.blog,
    hasTwitter: !!user.twitter,
    hasBio: !!user.bio,
    github: user.html_url,
  };
}
