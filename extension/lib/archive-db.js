import { getSupabaseConfig } from "./supabase-config.js";
import {
  dbCountryToDisplayName,
  dbCountryToSlug,
  slugToDbCountry,
} from "./country-slug.js";

const USER_COLUMNS =
  "login,name,location,company,email,bio,blog,twitter_username,github_url,avatar_url," +
  "public_repos,followers,country,email_source,all_emails,description";

function parseEmails(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean).map(String);
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(Boolean).map(String) : [];
    } catch {
      return raw.includes("@") ? [raw] : [];
    }
  }
  return [];
}

function twitterHref(username) {
  const u = String(username || "").trim().replace(/^@/, "");
  if (!u || u === "undefined") return null;
  return `https://twitter.com/${u}`;
}

export function rowToArchiveUser(row, index = 0) {
  const login = String(row.login || "").trim();
  const allEmails = parseEmails(row.all_emails);
  const email = String(row.email || allEmails[0] || "").trim() || null;
  const followers = Number(row.followers) || 0;
  const repos = Number(row.public_repos) || 0;

  return {
    rank: index + 1,
    login,
    name: row.name || login,
    company: row.company || null,
    location: row.location || row.country || null,
    country: row.country || null,
    email,
    emailSource: row.email_source || (email ? "database" : null),
    allEmails,
    hasEmail: !!email,
    bio: row.bio || row.description || null,
    blog: row.blog || null,
    twitter: twitterHref(row.twitter_username),
    followers,
    publicContributions: repos,
    totalContributions: followers || repos,
    privateContributions: 0,
    avatar: row.avatar_url || `https://github.com/${login}.png`,
    avatarUrl: row.avatar_url || null,
    html_url: row.github_url || `https://github.com/${login}`,
    profile: row.github_url || `https://github.com/${login}`,
    website: row.blog || null,
    fromDatabase: true,
  };
}

async function rest(path, options = {}) {
  const { url, key } = await getSupabaseConfig();
  if (!url || !key) {
    throw new Error("Supabase URL and anon key are required in extension settings.");
  }

  const res = await fetch(`${url}/rest/v1/${path}`, {
    method: options.method || "GET",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let message = text || `Supabase HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text);
      message = parsed.message || parsed.error || message;
    } catch {
      /* use text */
    }
    if (/permission denied|row-level security|42501/i.test(message)) {
      message +=
        " Run schema/extension_anon_read.sql in Supabase to allow read access.";
    }
    throw new Error(message);
  }

  if (res.status === 204) return null;
  return res.json();
}

export async function checkArchiveConnection() {
  try {
    const { url } = await getSupabaseConfig();
    await rest("github_users?select=id&limit=1");
    return { connected: true, supabaseUrl: url };
  } catch (err) {
    return { connected: false, error: err.message };
  }
}

export async function listArchiveCountries() {
  try {
    const stats = await rest(
      "github_user_country_stats?select=country,user_count&order=user_count.desc"
    );
    if (Array.isArray(stats) && stats.length) {
      return stats
        .filter((r) => r.country)
        .map((r) => ({
          id: dbCountryToSlug(r.country),
          name: dbCountryToDisplayName(r.country),
          count: Number(r.user_count) || 0,
        }));
    }
  } catch {
    /* fall through */
  }

  const rows = await rest(
    "github_users?select=country&country=not.is.null&email=not.is.null"
  );
  const counts = new Map();
  for (const row of rows || []) {
    const c = String(row.country || "").trim();
    if (!c) continue;
    counts.set(c, (counts.get(c) || 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([country, count]) => ({
      id: dbCountryToSlug(country),
      name: dbCountryToDisplayName(country),
      count,
    }));
}

export async function listArchiveUsersByCountry(countrySlug, limit = 5000) {
  const dbCountry = slugToDbCountry(countrySlug);
  if (!dbCountry) return [];

  const capped = Math.min(Math.max(Number(limit) || 5000, 1), 10000);
  const countryEq = encodeURIComponent(`"${dbCountry.replace(/"/g, "")}"`);
  const rows = await rest(
    `github_users?select=${USER_COLUMNS}` +
      `&country=eq.${countryEq}` +
      `&email=not.is.null` +
      `&order=last_scraped_at.desc` +
      `&limit=${capped}`
  );

  return (rows || []).map((row, i) => rowToArchiveUser(row, i));
}
