const UNDEFINED = "undefined value";

export function normalizeCacheUser(row) {
  const company = cleanField(row.company);
  const location = cleanField(row.location);
  const twitter =
    row.twitterUsername &&
    row.twitterUsername !== UNDEFINED &&
    !row.twitterUsername.startsWith("undefined")
      ? row.twitterUsername.startsWith("http")
        ? row.twitterUsername
        : `https://twitter.com/${row.twitterUsername}`
      : null;

  return {
    login: row.login,
    name: row.name || row.login,
    avatar: row.avatarUrl || `https://github.com/${row.login}.png`,
    avatarUrl: row.avatarUrl,
    company,
    location,
    twitter,
    followers: row.followers ?? null,
    publicContributions: row.publicContributions ?? 0,
    privateContributions: row.privateContributions ?? 0,
    totalContributions:
      (row.publicContributions || 0) + (row.privateContributions || 0),
    html_url: `https://github.com/${row.login}`,
    profile: `https://github.com/${row.login}`,
  };
}

export function mergeUserFields(base, patch) {
  return {
    ...base,
    ...patch,
    name: patch.name || base.name,
    company: cleanField(patch.company) || cleanField(base.company) || null,
    location: cleanField(patch.location) || cleanField(base.location) || null,
    avatar: patch.avatar || base.avatar,
    twitter: patch.twitter || base.twitter,
    publicContributions:
      patch.publicContributions ?? base.publicContributions,
    totalContributions:
      patch.totalContributions ?? base.totalContributions,
    privateContributions:
      patch.privateContributions ?? base.privateContributions,
  };
}

export function cleanField(value) {
  if (value == null) return null;
  const t = String(value).trim();
  if (!t || t === UNDEFINED || t === "No Company" || t === "No Twitter Username") {
    return null;
  }
  return t;
}
