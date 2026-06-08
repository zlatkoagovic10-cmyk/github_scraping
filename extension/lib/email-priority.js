import { isNoreplyEmail } from "./contact.js";

const GMAIL_DOMAINS = ["gmail.com", "googlemail.com"];
const PROVIDER_BOOST = [
  { test: (d) => GMAIL_DOMAINS.includes(d), score: 100, label: "gmail" },
  { test: (d) => d === "outlook.com" || d.endsWith(".outlook.com"), score: 85, label: "outlook" },
  { test: (d) => d === "hotmail.com" || d.endsWith(".hotmail.com"), score: 82, label: "hotmail" },
  { test: (d) => d === "yahoo.com", score: 78, label: "yahoo" },
  { test: (d) => d === "proton.me" || d === "protonmail.com", score: 75, label: "proton" },
  { test: (d) => d === "icloud.com", score: 72, label: "icloud" },
];

/**
 * Fast single-pass scan of commits: score emails, return best match for target user.
 */
export function pickBestEmailFromCommits(commits, targetLogin) {
  if (!commits?.length || !targetLogin) return null;

  const login = targetLogin.toLowerCase();
  const scores = new Map();

  for (const c of commits) {
    const authorLogin = c.author?.login?.toLowerCase();
    const isTarget =
      authorLogin === login ||
      (c.commit?.author?.name || "").toLowerCase().includes(login);

    if (!isTarget && authorLogin && authorLogin !== login) continue;

    const candidates = [
      c.commit?.author?.email,
      c.commit?.committer?.email,
    ].filter(Boolean);

    for (const raw of candidates) {
      const email = raw.trim().toLowerCase();
      if (isNoreplyEmail(email)) continue;

      const prev = scores.get(email) || 0;
      const next = prev + scoreEmail(email, login);
      scores.set(email, next);
    }
  }

  if (!scores.size) {
    for (const c of commits) {
      for (const raw of [c.commit?.author?.email, c.commit?.committer?.email]) {
        if (!raw || isNoreplyEmail(raw)) continue;
        const email = raw.trim().toLowerCase();
        scores.set(email, (scores.get(email) || 0) + scoreEmail(email, login) * 0.5);
      }
    }
  }

  let best = null;
  let bestScore = -1;
  for (const [email, score] of scores) {
    if (score > bestScore) {
      bestScore = score;
      best = email;
    }
  }

  if (!best) return null;
  const domain = best.split("@")[1] || "";
  const tier = PROVIDER_BOOST.find((p) => p.test(domain));
  return {
    email: best,
    source: tier ? `commit:${tier.label}` : "commit",
    confidence: bestScore,
    allEmails: [...scores.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([e]) => e),
  };
}

function scoreEmail(email, login) {
  const domain = (email.split("@")[1] || "").toLowerCase();
  const local = (email.split("@")[0] || "").toLowerCase();
  let score = 40;

  for (const rule of PROVIDER_BOOST) {
    if (rule.test(domain)) {
      score += rule.score;
      break;
    }
  }

  if (local.includes(login) || login.includes(local)) score += 25;
  if (GMAIL_DOMAINS.includes(domain)) score += 15;

  return score;
}
