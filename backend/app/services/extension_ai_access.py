"""Extension OpenAI access requests (admin approves before GPT analysis)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException
from postgrest.exceptions import APIError

from app.services.supabase_client import table_execute

_MISSING_TABLE_MSG = (
    "Table extension_ai_access_requests is missing. "
    "Run schema/extension_ai_access_requests.sql in the Supabase SQL editor."
)

TABLE = "extension_ai_access_requests"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _is_missing_table(exc: BaseException) -> bool:
    if isinstance(exc, APIError):
        payload = exc.args[0] if exc.args else {}
        if isinstance(payload, dict) and payload.get("code") == "PGRST205":
            return True
    return TABLE in str(exc).lower() and (
        "pgrst205" in str(exc).lower() or "could not find" in str(exc).lower()
    )


def _run_query(build):
    try:
        return table_execute(build)
    except Exception as exc:
        if _is_missing_table(exc):
            raise HTTPException(503, detail=_MISSING_TABLE_MSG) from exc
        raise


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


def _public_row(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row.get("id"),
        "ownerIp": row.get("owner_ip"),
        "operatorLabel": row.get("operator_label") or "",
        "status": row.get("status"),
        "requestedAt": row.get("requested_at"),
        "reviewedAt": row.get("reviewed_at"),
        "reviewedBy": row.get("reviewed_by"),
        "notes": row.get("notes") or "",
    }


def _status_message(status: str, row: dict[str, Any]) -> str:
    if status == "approved":
        return "Approved — you can use OpenAI (GPT) in AI Analysis."
    if status == "rejected":
        return row.get("notes") or "OpenAI access request was rejected."
    return "Waiting for admin approval for OpenAI access."


def get_request_by_ip(owner_ip: str) -> dict[str, Any] | None:
    ip = str(owner_ip or "").strip()
    if not ip:
        return None
    try:
        result = _run_query(
            lambda sb: sb.table(TABLE)
            .select("*")
            .eq("owner_ip", ip)
            .maybe_single()
        )
    except HTTPException as exc:
        if exc.status_code == 503:
            return None
        raise
    return _single_row(result)


def is_openai_approved(owner_ip: str) -> bool:
    row = get_request_by_ip(owner_ip)
    return bool(row and (row.get("status") or "") == "approved")


def require_openai_approved(owner_ip: str) -> dict[str, Any]:
    row = get_request_by_ip(owner_ip)
    if not row:
        raise HTTPException(
            403,
            detail=(
                "OpenAI access not requested. In the extension, open AI Analysis "
                "and click “Request OpenAI access”, or use Gemini if enabled."
            ),
        )
    status = row.get("status") or "pending"
    if status == "pending":
        raise HTTPException(
            403,
            detail=(
                "OpenAI access is pending. An admin must approve your request in "
                "the management app → AI access."
            ),
        )
    if status == "rejected":
        raise HTTPException(
            403,
            detail=row.get("notes") or "Your OpenAI access request was rejected.",
        )
    if status != "approved":
        raise HTTPException(403, detail=f"OpenAI access status: {status}")
    return row


def get_openai_access_status(owner_ip: str) -> dict[str, Any]:
    ip = str(owner_ip or "").strip()
    row = get_request_by_ip(ip)
    if not row:
        return {
            "ok": True,
            "status": "none",
            "approved": False,
            "message": "Request OpenAI access from AI Analysis in the extension.",
        }
    status = row.get("status") or "pending"
    return {
        "ok": True,
        "status": status,
        "approved": status == "approved",
        "message": _status_message(status, row),
        "request": _public_row(row),
    }


def submit_openai_access_request(owner_ip: str, operator_label: str = "") -> dict[str, Any]:
    ip = str(owner_ip or "").strip()
    if not ip:
        raise HTTPException(400, detail="Could not determine client IP")

    existing = get_request_by_ip(ip)
    label = str(operator_label or "").strip()[:120]

    if existing and existing.get("status") == "approved":
        return {
            "ok": True,
            "status": "approved",
            "message": "Already approved for OpenAI access.",
            "request": _public_row(existing),
        }

    if existing and existing.get("status") == "rejected":
        raise HTTPException(
            403,
            detail=existing.get("notes")
            or "Your OpenAI request was rejected. Contact an administrator.",
        )

    now = _now_iso()
    payload = {
        "owner_ip": ip,
        "operator_label": label or (existing or {}).get("operator_label") or "",
        "status": "pending",
        "requested_at": (existing or {}).get("requested_at") or now,
    }

    result = _run_query(
        lambda sb: sb.table(TABLE).upsert(payload, on_conflict="owner_ip").select("*")
    )
    row = _first_row(result)
    if not row:
        raise HTTPException(500, detail="Failed to save OpenAI access request")

    return {
        "ok": True,
        "status": "pending",
        "message": (
            "OpenAI access request sent. An admin must approve it in the "
            "management app (AI access)."
        ),
        "request": _public_row(row),
    }


def list_all_requests(status: str | None = None) -> list[dict[str, Any]]:
    def build(sb):
        q = sb.table(TABLE).select("*").order("requested_at", desc=True)
        if status:
            q = q.eq("status", status)
        return q

    result = _run_query(build)
    rows = getattr(result, "data", None) if result is not None else None
    return [_public_row(r) for r in (rows or [])]


def review_request(
    request_id: str,
    *,
    approve: bool,
    reviewed_by: str,
    notes: str = "",
) -> dict[str, Any]:
    result = _run_query(
        lambda sb: sb.table(TABLE)
        .select("*")
        .eq("id", request_id)
        .maybe_single()
    )
    row = _single_row(result)
    if not row:
        raise HTTPException(404, detail="OpenAI access request not found")

    patch = {
        "status": "approved" if approve else "rejected",
        "reviewed_at": _now_iso(),
        "reviewed_by": str(reviewed_by or "").strip()[:200],
        "notes": str(notes or "").strip()[:500],
    }
    updated = _run_query(
        lambda sb: sb.table(TABLE).update(patch).eq("id", request_id).select("*")
    )
    out = _first_row(updated)
    if not out:
        raise HTTPException(500, detail="Failed to update request")
    return _public_row(out)
