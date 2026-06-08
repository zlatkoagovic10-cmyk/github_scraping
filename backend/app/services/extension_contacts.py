"""Extension My List — operator contacts in Supabase."""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException
from postgrest.exceptions import APIError

from app.services.extension_email_claims import (
    ContactClaimError,
    assert_contact_save_allowed,
    assert_emails_available,
    get_contact_by_login,
)
from app.services.extension_users import row_to_extension_user
from app.services.supabase_client import table_execute
from app.services.user_rows import USER_SELECT_EXTENDED

_MISSING_TABLE_MSG = (
    "Table extension_contacts is missing. "
    "Run schema/extension_contacts.sql in the Supabase SQL editor."
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def derive_contact_ip(login: str) -> str:
    s = str(login or "").lower().strip()
    if not s:
        return ""
    h = hashlib.blake2b(s.encode(), digest_size=4).digest()
    return f"10.{10 + h[0] % 200}.{h[1]}.{h[2]}"


def _is_missing_table(exc: BaseException) -> bool:
    if isinstance(exc, APIError):
        payload = exc.args[0] if exc.args else {}
        if isinstance(payload, dict) and payload.get("code") == "PGRST205":
            return True
    return "extension_contacts" in str(exc).lower()


def _single_row(result: Any) -> dict[str, Any] | None:
    if result is None:
        return None
    data = getattr(result, "data", None)
    if isinstance(data, dict):
        return data
    if isinstance(data, list) and data:
        return data[0]
    return None


def _first_row(result: Any) -> dict[str, Any] | None:
    if result is None:
        return None
    rows = getattr(result, "data", None) or []
    return rows[0] if rows else None


def _enrich_public_from_archive(
    public: dict[str, Any], profile: dict[str, Any]
) -> dict[str, Any]:
    """Merge github_users profile fields into a My List contact for detail view."""
    if not profile:
        return public
    for key in (
        "githubCreatedAt",
        "githubUpdatedAt",
        "lastScrapedAt",
        "followers",
        "following",
        "publicRepos",
        "publicGists",
        "twitter",
        "country",
        "location",
        "company",
    ):
        val = profile.get(key)
        if val is not None and val != "":
            public[key] = val
    if not public.get("description") and profile.get("bio"):
        public["description"] = profile["bio"]
    if not public.get("website") and profile.get("blog"):
        public["website"] = profile["blog"]
    return public


def _fetch_archive_profiles(logins: list[str]) -> dict[str, dict[str, Any]]:
    keys = sorted({str(x).lower().strip() for x in logins if x})
    if not keys:
        return {}
    try:
        result = table_execute(
            lambda sb: sb.table("github_users")
            .select(USER_SELECT_EXTENDED)
            .in_("login", keys)
        )
    except Exception:
        return {}
    out: dict[str, dict[str, Any]] = {}
    for i, row in enumerate(result.data or []):
        user = row_to_extension_user(row, i)
        login = str(user.get("login") or "").lower()
        if login:
            out[login] = user
    return out


def row_to_public(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row.get("id"),
        "githubLogin": row.get("github_login"),
        "name": row.get("name") or "",
        "company": row.get("company") or "",
        "description": row.get("description") or "",
        "email": row.get("email") or "",
        "allEmails": row.get("all_emails") or [],
        "location": row.get("location") or "",
        "country": row.get("country") or "",
        "githubUrl": row.get("github_url") or "",
        "avatarUrl": row.get("avatar_url") or "",
        "website": row.get("website") or "",
        "emailSource": row.get("email_source") or "",
        "totalContributions": row.get("total_contributions") or 0,
        "publicContributions": row.get("public_contributions") or 0,
        "ownerIp": row.get("owner_ip") or "",
        "contactIp": row.get("contact_ip") or row.get("saved_ip") or "",
        "savedIp": row.get("saved_ip") or row.get("contact_ip") or "",
        "emailsSentCount": row.get("emails_sent_count") or 0,
        "outreachStatus": row.get("outreach_status") or "pending",
        "emailReadAt": row.get("email_read_at"),
        "repliedAt": row.get("replied_at"),
        "addedAt": row.get("added_at"),
        "updatedAt": row.get("updated_at"),
    }


def _payload_to_row(body: dict[str, Any], owner_ip: str, existing: dict[str, Any] | None) -> dict[str, Any]:
    login = str(body.get("githubLogin") or "").strip().lower()
    contact_ip = (
        (existing or {}).get("contact_ip")
        or (existing or {}).get("saved_ip")
        or derive_contact_ip(login)
    )
    now = _now_iso()
    all_emails = body.get("allEmails") or []
    if not all_emails and body.get("email"):
        all_emails = [body["email"]]

    return {
        "github_login": login,
        "name": body.get("name") or login,
        "company": body.get("company") or "",
        "description": body.get("description") or "",
        "email": body.get("email") or (all_emails[0] if all_emails else ""),
        "all_emails": all_emails,
        "location": body.get("location") or body.get("country") or "",
        "country": body.get("country") or "",
        "github_url": body.get("githubUrl") or "",
        "avatar_url": body.get("avatarUrl") or "",
        "website": body.get("website") or "",
        "email_source": body.get("emailSource") or "",
        "total_contributions": int(body.get("totalContributions") or 0),
        "public_contributions": int(body.get("publicContributions") or 0),
        "owner_ip": (existing or {}).get("owner_ip") or owner_ip or "",
        "contact_ip": contact_ip,
        "saved_ip": contact_ip,
        "emails_sent_count": (existing or {}).get("emails_sent_count") or 0,
        "outreach_status": (existing or {}).get("outreach_status") or "pending",
        "email_read_at": (existing or {}).get("email_read_at"),
        "added_at": (existing or {}).get("added_at") or now,
        "updated_at": now,
    }


def list_contacts_for_owner(owner_ip: str, limit: int = 500) -> list[dict[str, Any]]:
    capped = min(max(int(limit or 500), 1), 1000)
    ip = str(owner_ip or "").strip()

    def build(sb):
        q = (
            sb.table("extension_contacts")
            .select("*")
            .order("added_at", desc=True)
            .limit(capped)
        )
        if ip:
            q = q.eq("owner_ip", ip)
        return q

    try:
        result = table_execute(build)
    except Exception as exc:
        if _is_missing_table(exc):
            raise HTTPException(503, detail=_MISSING_TABLE_MSG) from exc
        raise

    rows = getattr(result, "data", None) or []
    if ip:
        rows = [
            r
            for r in rows
            if r.get("owner_ip") == ip
            or (
                not r.get("owner_ip")
                and str(r.get("saved_ip") or "") == ip
            )
        ]
    contacts = [row_to_public(r) for r in rows]
    logins = [c.get("githubLogin") for c in contacts if c.get("githubLogin")]
    profiles = _fetch_archive_profiles(logins)
    if not profiles:
        return contacts
    return [
        _enrich_public_from_archive(
            c, profiles.get(str(c.get("githubLogin") or "").lower(), {})
        )
        for c in contacts
    ]


def upsert_contact(body: dict[str, Any], owner_ip: str) -> dict[str, Any]:
    try:
        assert_contact_save_allowed(body, owner_ip)
    except ContactClaimError:
        raise

    login = str(body.get("githubLogin") or "").strip().lower()
    if not login:
        raise HTTPException(400, detail="githubLogin is required")

    existing = get_contact_by_login(login)
    row = _payload_to_row(body, owner_ip, existing)

    try:
        result = table_execute(
            lambda sb: sb.table("extension_contacts")
            .upsert(row, on_conflict="github_login")
            .select("*")
        )
    except Exception as exc:
        if _is_missing_table(exc):
            raise HTTPException(503, detail=_MISSING_TABLE_MSG) from exc
        raise

    doc = _first_row(result)
    if not doc:
        raise HTTPException(500, detail="Failed to save contact")
    public = row_to_public(doc)
    profiles = _fetch_archive_profiles([login])
    public = _enrich_public_from_archive(
        public, profiles.get(login, {})
    )
    return {"ok": True, "created": not existing, "contact": public}


def get_contact_for_owner(login: str, owner_ip: str) -> dict[str, Any] | None:
    key = str(login or "").strip().lower()
    if not key:
        return None
    row = get_contact_by_login(key)
    if not row:
        return None
    ip = str(owner_ip or "").strip()
    if ip:
        owner = row.get("owner_ip") or ""
        saved = str(row.get("saved_ip") or row.get("contact_ip") or "")
        if owner and owner != ip and saved != ip:
            return None
    return row


def update_contact_outreach(
    login: str,
    owner_ip: str,
    *,
    outreach_status: str | None = None,
    increment_sent: bool = False,
) -> dict[str, Any]:
    key = str(login or "").strip().lower()
    if not key:
        raise HTTPException(400, detail="githubLogin is required")

    existing = get_contact_for_owner(key, owner_ip) or get_contact_by_login(key)
    if not existing:
        raise HTTPException(404, detail="Contact not in My List.")

    now = _now_iso()
    count = int(existing.get("emails_sent_count") or 0)
    if increment_sent:
        count += 1

    status = outreach_status or existing.get("outreach_status") or "pending"
    if increment_sent and status == "pending":
        status = "sent"

    patch = {
        "emails_sent_count": count,
        "outreach_status": status,
        "updated_at": now,
    }
    if outreach_status == "read":
        patch["email_read_at"] = now
    if outreach_status == "replied":
        patch["replied_at"] = now

    try:
        result = table_execute(
            lambda sb: sb.table("extension_contacts")
            .update(patch)
            .eq("github_login", key)
            .select("*")
        )
    except Exception as exc:
        if _is_missing_table(exc):
            raise HTTPException(503, detail=_MISSING_TABLE_MSG) from exc
        raise

    doc = _first_row(result)
    if not doc:
        raise HTTPException(500, detail="Failed to update contact")
    public = row_to_public(doc)
    profiles = _fetch_archive_profiles([key])
    return _enrich_public_from_archive(public, profiles.get(key, {}))


def check_can_add(body: dict[str, Any], owner_ip: str) -> dict[str, Any]:
    try:
        assert_contact_save_allowed(body, owner_ip)
        return {"ok": True, "allowed": True}
    except ContactClaimError as exc:
        return {
            "ok": True,
            "allowed": False,
            "error": str(exc.detail),
            "code": exc.code,
        }
