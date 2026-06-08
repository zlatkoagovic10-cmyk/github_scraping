/**
 * Parse gayanvoice country markdown table from page DOM or raw markdown.
 */
export function parseCountryMarkdown(markdown) {
  const users = [];
  const rowRegex =
    /<tr>\s*<td>(\d+)<\/td>\s*<td>[\s\S]*?href="https:\/\/github\.com\/([^"]+)"[\s\S]*?<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\d,]+)<\/td>\s*<td>([\d,]+)<\/td>\s*<\/tr>/gi;

  let m;
  while ((m = rowRegex.exec(markdown)) !== null) {
    const login = m[2].trim();
    const nameBlock = m[0].match(/<\/a><br\/>\s*([^<]+)/);
    const displayName = nameBlock ? nameBlock[1].trim() : login;
    users.push({
      rank: parseInt(m[1], 10),
      login,
      name: displayName,
      company: cleanCell(stripHtml(m[3])),
      twitter: parseTwitter(m[4]),
      location: stripHtml(m[5]).trim() || null,
      publicContributions: parseNum(m[6]),
      totalContributions: parseNum(m[7]),
    });
  }
  return users;
}

export function parseCountryFromPage() {
  const table = document.querySelector("table");
  if (!table) return [];

  const rows = [...table.querySelectorAll("tr")].slice(1);
  const users = [];

  for (const row of rows) {
    const cells = row.querySelectorAll("td");
    if (cells.length < 7) continue;

    const link = cells[1].querySelector('a[href^="https://github.com/"]');
    if (!link) continue;

    const href = link.getAttribute("href") || "";
    const login = href.replace("https://github.com/", "").split("/")[0];
    const nameLine = cells[1].textContent?.replace(login, "").trim() || login;

    users.push({
      rank: parseInt(cells[0].textContent, 10) || users.length + 1,
      login,
      name: nameLine,
      company: cleanCell(cells[2].textContent),
      twitter: cells[3].querySelector("a")?.getAttribute("href") || null,
      location: cleanCell(cells[4].textContent),
      publicContributions: parseNum(cells[5].textContent),
      totalContributions: parseNum(cells[6].textContent),
    });
  }
  return users;
}

export function detectPageContext() {
  const path = location.pathname;
  const countryMatch = path.match(
    /top-github-users\/blob\/[^/]+\/markdown\/[^/]+\/([^/.]+)\.md/
  );
  if (countryMatch) {
    return {
      mode: "country",
      country: countryMatch[1],
      metric: path.includes("total_contributions")
        ? "total_contributions"
        : path.includes("public_contributions")
          ? "public_contributions"
          : "followers",
    };
  }

  const repoMatch = path.match(/^\/([^/]+)\/([^/]+)/);
  if (repoMatch && !["settings", "orgs", "marketplace"].includes(repoMatch[1])) {
    return {
      mode: "repo",
      owner: repoMatch[1],
      repo: repoMatch[2].replace(/\.git$/, ""),
    };
  }
  return { mode: "unknown" };
}

function stripHtml(s) {
  return (s || "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ");
}

function parseTwitter(cell) {
  const m = (cell || "").match(/href="([^"]+)"/);
  return m ? m[1] : null;
}

function parseNum(s) {
  return parseInt(String(s).replace(/,/g, ""), 10) || 0;
}

function cleanCell(text) {
  const t = (text || "").trim();
  if (!t || t === "No Company" || t === "No Twitter Username") return null;
  return t;
}
