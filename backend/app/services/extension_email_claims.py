"""Email/login uniqueness for extension My List."""

from __future__ import annotations

import re
from typing import Any

from fastapi import HTTPException

from app.services.supabase_client import get_supabase, table_execute

NOREPLY_PATTERNS = [
    re.compile(r"noreply\.github\.com$", re.I),
    re.compile(r"users\.noreply\.github\.com$", re.I),
    re.compile(r"@users\.noreply\.github\.com$", re.I),
]


class ContactClaimError(HTTPException):
    def __init__(self, message: str, *, code: str = "CLAIM_CONFLICT", **details: Any) -> None:
        super().__init__(status_code=409, detail=message)
        self.code = code
        self.details = details


def normalize_email(email: str) -> str:
    return str(email or "").strip().lower()


def is_valid_email_format(email: str) -> bool:
    n = normalize_email(email)
    return bool(re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", n))


def is_no_reply_email(email: str) -> bool:
    e = normalize_email(email)
    if not e or "@" not in e:
        return True
    return any(p.search(e) for p in NOREPLY_PATTERNS)


def is_claimable_email(email: str) -> bool:
    return is_valid_email_format(email) and not is_no_reply_email(email)


def logins_match(a: str, b: str) -> bool:
    x = str(a or "").strip().lower()
    y = str(b or "").strip().lower()
    if not x or not y:
        return False
    if x == y:
        return True
    strip = lambda l: l.replace("mail-", "", 1) if l.startswith("mail-") else l
    return strip(x) == strip(y) or x == f"mail-{y}" or y == f"mail-{x}"


def collect_claimable_emails(record: dict[str, Any]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []

    def add(raw: Any) -> None:
        n = normalize_email(str(raw or ""))
        if not n or not is_claimable_email(n) or n in seen:
            return
        seen.add(n)
        out.append(n)

    add(record.get("email"))
    for e in record.get("allEmails") or record.get("all_emails") or []:
        add(e)
    return out


def _single_row(result: Any) -> dict[str, Any] | None:
    if result is None:
        return None
    data = getattr(result, "data", None)
    if isinstance(data, dict):
        return data
    if isinstance(data, list) and data:
        return data[0]
    return None


def get_contact_by_login(github_login: str) -> dict[str, Any] | None:
    login = str(github_login or "").strip().lower()
    if not login:
        return None
    result = table_execute(
        lambda sb: sb.table("extension_contacts")
        .select("*")
        .eq("github_login", login)
        .maybe_single()
    )
    return _single_row(result)


def find_contacts_with_email(email: str) -> list[dict[str, Any]]:
    e = normalize_email(email)
    if not e or not is_claimable_email(e):
        return []
    result = table_execute(
        lambda sb: sb.table("extension_contacts")
        .select("github_login, owner_ip, email, all_emails, name")
        .eq("email", e)
    )
    rows = list(getattr(result, "data", None) or [])
    result2 = table_execute(
        lambda sb: sb.table("extension_contacts")
        .select("github_login, owner_ip, email, all_emails, name")
        .contains("all_emails", [e])
    )
    for row in getattr(result2, "data", None) or []:
        if row not in rows:
            rows.append(row)
    return rows


def assert_login_available(github_login: str, owner_ip: str) -> None:
    login = str(github_login or "").strip().lower()
    if not login:
        return
    existing = get_contact_by_login(login)
    if not existing:
        return
    owner = str(existing.get("owner_ip") or "").strip()
    requester = str(owner_ip or "").strip()
    if owner and requester and owner != requester:
        raise ContactClaimError(
            f"@{login} is already on another operator's list.",
            code="LOGIN_CLAIMED",
            githubLogin=login,
            ownerIp=owner,
        )


def assert_emails_available(
    emails: list[str],
    *,
    exclude_github_login: str = "",
    owner_ip: str = "",
) -> None:
    exclude = str(exclude_github_login or "").strip().lower()
    requester = str(owner_ip or "").strip()
    normalized = list({normalize_email(e) for e in emails if is_claimable_email(e)})
    if not normalized:
        return

    conflicts: list[dict[str, Any]] = []
    for email in normalized:
        for row in find_contacts_with_email(email):
            login = str(row.get("github_login") or "").lower()
            if exclude and logins_match(login, exclude):
                continue
            row_owner = str(row.get("owner_ip") or "").strip()
            if not row_owner:
                continue
            if requester and row_owner != requester:
                conflicts.append(
                    {
                        "email": email,
                        "githubLogin": login,
                        "ownerIp": row_owner,
                        "scope": "other_operator",
                    }
                )
            elif requester and row_owner == requester:
                conflicts.append(
                    {
                        "email": email,
                        "githubLogin": login,
                        "ownerIp": row_owner,
                        "scope": "same_operator",
                    }
                )

    by_email: dict[str, dict[str, Any]] = {}
    for c in conflicts:
        by_email.setdefault(c["email"], c)
    if not by_email:
        return

    first = next(iter(by_email.values()))
    if first["scope"] == "other_operator":
        msg = (
            f"Email {first['email']} is already on another operator's list "
            f"(@{first['githubLogin']})."
        )
    elif len(by_email) == 1:
        msg = (
            f"Email {first['email']} is already on your list for @{first['githubLogin']}."
        )
    else:
        msg = f"These emails are already on your list: {', '.join(by_email.keys())}."
    raise ContactClaimError(msg, code="EMAIL_CLAIMED", conflicts=list(by_email.values()))


def assert_contact_save_allowed(body: dict[str, Any], owner_ip: str) -> None:
    login = str(body.get("githubLogin") or "").strip().lower()
    assert_login_available(login, owner_ip)
    emails = collect_claimable_emails(
        {"email": body.get("email"), "allEmails": body.get("allEmails") or []}
    )
    if emails:
        assert_emails_available(emails, exclude_github_login=login, owner_ip=owner_ip)


def build_contact_registry() -> dict[str, Any]:
    result = table_execute(
        lambda sb: sb.table("extension_contacts").select(
            "github_login, owner_ip, email, all_emails, name"
        )
    )
    rows = getattr(result, "data", None) or []
    claims: dict[str, dict[str, Any]] = {}
    login_owners: dict[str, str] = {}
    for row in rows:
        login = str(row.get("github_login") or "").lower()
        owner = str(row.get("owner_ip") or "").strip()
        if login and owner:
            login_owners[login] = owner
        for email in collect_claimable_emails(
            {"email": row.get("email"), "all_emails": row.get("all_emails")}
        ):
            if email not in claims:
                claims[email] = {
                    "githubLogin": row.get("github_login"),
                    "ownerIp": owner,
                    "name": row.get("name") or "",
                }
    return {"claims": claims, "loginOwners": login_owners}
