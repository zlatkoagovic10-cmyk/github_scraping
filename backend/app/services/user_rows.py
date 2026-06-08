"""Normalize DB rows and handle missing Supabase columns gracefully."""

from __future__ import annotations

import logging
from typing import Any

from app.services.country_cache import invalidate_country_cache
from app.services.supabase_client import table_execute

log = logging.getLogger(__name__)

# Original table columns (always safe)
BASE_COLUMNS = {
    "id",
    "login",
    "name",
    "location",
    "company",
    "email",
    "bio",
    "public_repos",
    "followers",
    "following",
    "created_at",
    "updated_at",
    "last_scraped_at",
    "country",
}

EXTENDED_COLUMNS = BASE_COLUMNS | {
    "blog",
    "twitter_username",
    "github_url",
    "public_gists",
    "avatar_url",
    "email_source",
    "description",
    "all_emails",
    "social_links",
    "profile_data",
}

USER_SELECT_BASE = ",".join(sorted(BASE_COLUMNS))
USER_SELECT_EXTENDED = ",".join(sorted(EXTENDED_COLUMNS))


def slim_row(row: dict[str, Any], extended: bool = True) -> dict[str, Any]:
    allowed = EXTENDED_COLUMNS if extended else BASE_COLUMNS
    return {k: v for k, v in row.items() if k in allowed}


def upsert_user_rows(rows: list[dict[str, Any]], *, require_email: bool = True) -> None:
    if not rows:
        return
    if require_email:
        rows = [r for r in rows if r.get("email")]
    if not rows:
        return
    extended_rows = [slim_row(r, extended=True) for r in rows]
    try:
        table_execute(
            lambda sb: sb.table("github_users").upsert(extended_rows, on_conflict="login")
        )
    except Exception as exc:
        msg = str(exc).lower()
        if "column" not in msg and "42703" not in msg:
            raise
        log.warning("Extended columns missing — upserting base columns only. Run github_users_enrichment.sql")
        base_rows = [slim_row(r, extended=False) for r in rows]
        table_execute(
            lambda sb: sb.table("github_users").upsert(base_rows, on_conflict="login")
        )
    invalidate_country_cache()