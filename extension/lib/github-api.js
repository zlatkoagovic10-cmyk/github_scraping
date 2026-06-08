import {
  GITHUB_API,
  COMMITS_PER_PAGE,
  MAX_COMMIT_PAGES,
  USER_BATCH_SIZE,
  USER_BATCH_DELAY_MS,
  MAX_REPOS_TO_TRY,
  COMMITS_PAGES_PER_REPO,
} from "./constants.js";
import { isNoreplyEmail, resolveContact } from "./contact.js";
import { pickBestEmailFromCommits } from "./email-priority.js";
import { mergeUserFields, cleanField } from "./cache-users.js";

export class GitHubApi {
  constructor(getToken) {
    this.getToken = getToken;
  }

  async fetch(path, opts = {}) {
    const token = await this.getToken();
    const headers = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...opts.headers,
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${GITHUB_API}${path}`, { ...opts, headers });
    if (res.status === 403) {
      const remaining = res.headers.get("X-RateLimit-Remaining");
      throw new Error(
        remaining === "0"
          ? "GitHub API rate limit exceeded. Add a token in extension settings."
          : `GitHub API error ${res.status}`
      );
    }
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`GitHub API ${res.status}: ${path}`);
    }
    return res.json();
  }

  async listCountries() {
    const data = await this.fetch(
      "/repos/gayanvoice/top-github-users/contents/markdown/total_contributions"
    );
    if (!Array.isArray(data)) return [];
    return data
      .filter((f) => f.name?.endsWith(".md"))
      .map((f) => ({
        id: f.name.replace(/\.md$/, ""),
        name: f.name.replace(/\.md$/, "").replace(/-/g, " "),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getCommits(owner, repo, maxPages = MAX_COMMIT_PAGES) {
    const all = [];
    for (let page = 1; page <= maxPages; page++) {
      const batch = await this.fetch(
        `/repos/${owner}/${repo}/commits?per_page=${COMMITS_PER_PAGE}&page=${page}`
      );
      if (!Array.isArray(batch) || !batch.length) break;
      all.push(...batch);
      if (batch.length < COMMITS_PER_PAGE) break;
    }
    return all;
  }

  async getUserRepos(username) {
    const data = await this.fetch(
      `/users/${encodeURIComponent(username)}/repos?per_page=30&sort=pushed&type=owner`
    );
    if (!Array.isArray(data)) return [];
    return data
      .filter((r) => !r.fork && !r.archived)
      .sort((a, b) => new Date(b.pushed_at) - new Date(a.pushed_at));
  }

  /**
   * Strategy: user repos → first project's commits → priority email scan.
   */
  async getEmailFromUserCommits(username) {
    const repos = await this.getUserRepos(username);
    const allEmails = [];
    let best = null;

    for (const repo of repos.slice(0, MAX_REPOS_TO_TRY)) {
      try {
        const commits = await this.getCommits(
          username,
          repo.name,
          COMMITS_PAGES_PER_REPO
        );
        if (!commits.length) continue;

        const picked = pickBestEmailFromCommits(commits, username);
        if (picked) {
          if (!best || picked.confidence > best.confidence) best = picked;
          allEmails.push(...picked.allEmails);
          if (picked.source?.includes("gmail")) break;
        }
      } catch {
        /* try next repo */
      }
    }

    return best
      ? {
          email: best.email,
          emailSource: best.source,
          allEmails: [...new Set(allEmails.length ? allEmails : best.allEmails)],
        }
      : null;
  }

  extractUsersFromCommits(commits) {
    const map = new Map();
    for (const c of commits) {
      const login = c.author?.login;
      if (!login || c.author?.type === "Bot") continue;

      const commitEmail = c.commit?.author?.email;
      const existing = map.get(login);
      if (!existing) {
        map.set(login, {
          login,
          avatar: c.author.avatar_url,
          profile: c.author.html_url,
          commitEmail: isNoreplyEmail(commitEmail) ? null : commitEmail,
          commitCount: 1,
        });
      } else {
        existing.commitCount++;
        if (!existing.commitEmail && commitEmail && !isNoreplyEmail(commitEmail)) {
          existing.commitEmail = commitEmail;
        }
      }
    }
    return [...map.values()];
  }

  async getUser(username) {
    const data = await this.fetch(`/users/${encodeURIComponent(username)}`);
    return data || {};
  }

  async enrichUser(base, options = {}) {
    const { deep = false } = options;
    let profile = {};
    try {
      profile = await this.getUser(base.login);
    } catch {
      profile = {};
    }

    let commitResult = null;
    if (deep) {
      commitResult = await this.getEmailFromUserCommits(base.login);
    }

    const contact = resolveContact({
      profileEmail: profile.email,
      commitEmail: commitResult?.email || base.commitEmail,
      bio: profile.bio,
      blog: profile.blog,
      name: profile.name || base.name,
    });

    if (commitResult?.email && !contact.email) {
      contact.email = commitResult.email;
      contact.emailSource = commitResult.emailSource;
      contact.hasEmail = true;
      contact.allEmails = [
        ...new Set([...commitResult.allEmails, ...contact.allEmails]),
      ];
    } else if (commitResult?.allEmails?.length) {
      contact.allEmails = [
        ...new Set([...contact.allEmails, ...commitResult.allEmails]),
      ];
    }

    const merged = mergeUserFields(base, {
      login: base.login,
      name: profile.name || base.name || base.login,
      avatar: profile.avatar_url || base.avatar || base.avatarUrl,
      html_url:
        profile.html_url || base.profile || `https://github.com/${base.login}`,
      company: cleanField(profile.company),
      location: cleanField(profile.location),
      bio: profile.bio || base.bio || null,
      blog: profile.blog || base.blog || null,
      twitter: profile.twitter_username
        ? `https://twitter.com/${profile.twitter_username}`
        : base.twitter,
      followers: profile.followers ?? base.followers,
      public_repos: profile.public_repos,
      email: contact.email,
      emailSource: contact.emailSource,
      allEmails: contact.allEmails,
      hasEmail: contact.hasEmail,
      commitEmail: commitResult?.email || base.commitEmail,
      enrichedAt: Date.now(),
    });

    return merged;
  }

  async enrichUserDeep(base) {
    return this.enrichUser(base, { deep: true });
  }

  async enrichUsersBatch(users, onProgress, deep = false) {
    const result = [];
    for (let i = 0; i < users.length; i += USER_BATCH_SIZE) {
      const chunk = users.slice(i, i + USER_BATCH_SIZE);
      const enriched = await Promise.all(
        chunk.map((u) => this.enrichUser(u, { deep }))
      );
      result.push(...enriched);
      onProgress?.(result.length, users.length);
      if (i + USER_BATCH_SIZE < users.length) {
        await sleep(USER_BATCH_DELAY_MS);
      }
    }
    return result;
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
