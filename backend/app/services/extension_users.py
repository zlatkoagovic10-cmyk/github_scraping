"""Archive users for approved extension clients."""

from __future__ import annotations

import json
from typing import Any

from app.services.country_stats import fetch_country_counts
from app.services.extension_country import (
    db_country_to_display,
    db_country_to_slug,
    slug_to_db_country,
)
from app.services.supabase_client import table_execute
from app.services.user_rows import USER_SELECT_EXTENDED, slim_row

USER_COLUMNS = USER_SELECT_EXTENDED


def list_countries_for_extension() -> list[dict[str, Any]]:
    data = fetch_country_counts()
    countries = data.get("countries") or []
    if countries:
        return [
            {
                "id": db_country_to_slug(c["country"]),
                "name": db_country_to_display(c["country"]),
                "count": int(c.get("count") or 0),
            }
            for c in countries
            if c.get("country")
        ]

    result = table_execute(
        lambda sb: sb.table("github_users")
        .select("country")
        .not_.is_("country", "null")
        .not_.is_("email", "null")
    )
    counts: dict[str, int] = {}
    for row in result.data or []:
        c = str(row.get("country") or "").strip()
        if c:
            counts[c] = counts.get(c, 0) + 1

    return [
        {
            "id": db_country_to_slug(country),
            "name": db_country_to_display(country),
            "count": count,
        }
        for country, count in sorted(counts.items(), key=lambda x: -x[1])
    ]


def _parse_emails(raw: Any) -> list[str]:
    if not raw:
        return []
    if isinstance(raw, list):
        return [str(x) for x in raw if x]
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                return [str(x) for x in parsed if x]
        except json.JSONDecodeError:
            if "@" in raw:
                return [raw]
    return []


def row_to_extension_user(row: dict[str, Any], index: int = 0) -> dict[str, Any]:
    slim = slim_row(row, extended=True)
    login = str(slim.get("login") or "").strip()
    all_emails = _parse_emails(slim.get("all_emails"))
    email = str(slim.get("email") or "").strip() or (all_emails[0] if all_emails else "")
    followers = int(slim.get("followers") or 0)
    repos = int(slim.get("public_repos") or 0)
    twitter = slim.get("twitter_username")
    twitter_url = None
    if twitter:
        handle = str(twitter).strip().lstrip("@")
        if handle and handle != "undefined":
            twitter_url = f"https://twitter.com/{handle}"

    following = int(slim.get("following") or 0)
    gists = int(slim.get("public_gists") or 0)

    return {
        "rank": index + 1,
        "login": login,
        "name": slim.get("name") or login,
        "company": slim.get("company"),
        "location": slim.get("location") or slim.get("country"),
        "country": slim.get("country"),
        "email": email or None,
        "emailSource": slim.get("email_source") or ("database" if email else None),
        "allEmails": all_emails,
        "hasEmail": bool(email),
        "bio": slim.get("bio") or slim.get("description"),
        "blog": slim.get("blog"),
        "twitter": twitter_url,
        "followers": followers,
        "following": following,
        "publicRepos": repos,
        "publicGists": gists,
        "publicContributions": repos,
        "totalContributions": followers or repos,
        "privateContributions": 0,
        "githubCreatedAt": slim.get("created_at"),
        "githubUpdatedAt": slim.get("updated_at"),
        "lastScrapedAt": slim.get("last_scraped_at"),
        "avatar": slim.get("avatar_url") or f"https://github.com/{login}.png",
        "avatarUrl": slim.get("avatar_url"),
        "html_url": slim.get("github_url") or f"https://github.com/{login}",
        "profile": slim.get("github_url") or f"https://github.com/{login}",
        "website": slim.get("blog"),
        "fromDatabase": True,
    }


def list_users_by_country_slug(
    country_slug: str,
    *,
    limit: int = 5000,
    has_email: bool = True,
) -> dict[str, Any]:
    db_country = slug_to_db_country(country_slug)
    if not db_country:
        return {"users": [], "dbCountry": "", "total": 0}

    capped = min(max(int(limit or 5000), 1), 10000)

    def build(sb):
        q = (
            sb.table("github_users")
            .select(USER_COLUMNS)
            .eq("country", db_country)
            .order("last_scraped_at", desc=True)
            .limit(capped)
        )
        if has_email:
            q = q.not_.is_("email", "null")
        return q

    result = table_execute(build)
    rows = result.data or []
    users = [row_to_extension_user(r, i) for i, r in enumerate(rows)]
    return {"users": users, "dbCountry": db_country, "total": len(users)}
