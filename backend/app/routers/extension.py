"""Chrome extension: join request + approved archive browse."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.config import get_settings
from app.dependencies import require_admin
from app.services.extension_ai_access import (
    get_openai_access_status,
    list_all_requests as list_ai_access_requests,
    review_request as review_ai_access_request,
    submit_openai_access_request,
)
from app.services.extension_join import (
    get_join_status,
    list_all_requests,
    require_approved,
    review_request,
    submit_join_request,
)
from app.services.ai_analysis import (
    analyze_user_with_ai,
    generate_outreach_letter,
    get_ai_config,
    get_ai_usage_snapshot,
)
from app.services.extension_contacts import (
    check_can_add,
    get_contact_for_owner,
    list_contacts_for_owner,
    update_contact_outreach,
    upsert_contact,
)
from app.services.mail_send import run_smtp_test, send_contact_email
from app.services.smtp_utils import detect_email_provider, normalize_smtp_body
from app.services.extension_email_claims import build_contact_registry
from app.services.extension_users import list_countries_for_extension, list_users_by_country_slug

router = APIRouter(prefix="/extension", tags=["extension"])


class JoinBody(BaseModel):
    operatorLabel: str = Field(default="", max_length=120)


class ContactBody(BaseModel):
    githubLogin: str = Field(..., min_length=1, max_length=120)
    name: str = Field(default="", max_length=200)
    company: str = Field(default="", max_length=200)
    description: str = Field(default="", max_length=2000)
    email: str = Field(default="", max_length=320)
    allEmails: list[str] = Field(default_factory=list)
    location: str = Field(default="", max_length=200)
    country: str = Field(default="", max_length=120)
    githubUrl: str = Field(default="", max_length=500)
    avatarUrl: str = Field(default="", max_length=500)
    website: str = Field(default="", max_length=500)
    emailSource: str = Field(default="", max_length=80)
    totalContributions: int = Field(default=0, ge=0)
    publicContributions: int = Field(default=0, ge=0)


class ReviewBody(BaseModel):
    notes: str = Field(default="", max_length=500)


class SendEmailBody(BaseModel):
    githubLogin: str = Field(..., min_length=1)
    to: str = Field(default="")
    email: str = Field(default="")
    subject: str = Field(default="")
    body: str = Field(default="")
    text: str = Field(default="")
    provider: str = Field(default="")
    fromName: str = Field(default="")
    smtp: dict = Field(default_factory=dict)


class SmtpTestBody(BaseModel):
    provider: str = Field(default="gmail")
    smtp: dict = Field(default_factory=dict)


class OutreachPatchBody(BaseModel):
    outreachStatus: str = Field(default="sent")


class AiAnalyzeBody(BaseModel):
    provider: str = Field(default="gemini")
    user: dict = Field(default_factory=dict)


class AiLetterBody(BaseModel):
    provider: str = Field(default="gemini")
    user: dict = Field(default_factory=dict)
    analysis: str = Field(default="")


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return ""


@router.get("/ping")
async def extension_ping(request: Request) -> dict:
    """Lightweight ping for extension auto-discovery (same role as Node /health/ping)."""
    ip = client_ip(request)
    settings = get_settings()
    oauth_ready = bool(
        (settings.google_client_id or "").strip()
        and (settings.google_client_secret or "").strip()
    )
    return {
        "ok": True,
        "apiUrl": str(request.base_url).rstrip("/"),
        "clientIp": ip,
        "oauthReady": oauth_ready,
        "capabilities": [
            "join",
            "browse",
            "myList",
            "emailClaims",
            "sendEmail",
            "ai",
            "openaiAccess",
        ],
    }


@router.post("/join")
async def request_join(request: Request, body: JoinBody | None = None) -> dict:
    """Extension: submit server join request (pending until admin approves)."""
    ip = client_ip(request)
    label = body.operatorLabel if body else ""
    return submit_join_request(ip, label)


@router.get("/join/status")
async def join_status(request: Request) -> dict:
    """Extension: poll approval status for this client IP."""
    return get_join_status(client_ip(request))


@router.get("/countries")
async def extension_countries(request: Request) -> dict:
    """Extension: list countries (approved clients only)."""
    require_approved(client_ip(request))
    countries = list_countries_for_extension()
    return {"countries": countries, "fromDatabase": bool(countries)}


@router.get("/users")
async def extension_users(
    request: Request,
    country: str = Query(..., min_length=1),
    limit: int = Query(5000, ge=1, le=10000),
    has_email: bool = Query(True),
) -> dict:
    """Extension: users for a country slug (approved clients only)."""
    require_approved(client_ip(request))
    result = list_users_by_country_slug(country, limit=limit, has_email=has_email)
    return {
        "users": result["users"],
        "dbCountry": result["dbCountry"],
        "total": result["total"],
        "fromDatabase": result["total"] > 0,
    }


@router.get("/contacts")
async def extension_list_contacts(
    request: Request,
    limit: int = Query(500, ge=1, le=1000),
) -> dict:
    """Extension: operator My List contacts."""
    require_approved(client_ip(request))
    owner = client_ip(request)
    contacts = list_contacts_for_owner(owner, limit=limit)
    return {
        "contacts": contacts,
        "ownerIp": owner,
        "filteredByOwner": bool(owner),
    }


@router.post("/contacts")
async def extension_save_contact(request: Request, body: ContactBody) -> dict:
    """Extension: add or update a contact in My List."""
    require_approved(client_ip(request))
    return upsert_contact(body.model_dump(), client_ip(request))


@router.post("/contacts/check")
async def extension_check_contact(request: Request, body: ContactBody) -> dict:
    """Extension: validate add-to-list without saving."""
    require_approved(client_ip(request))
    return check_can_add(body.model_dump(), client_ip(request))


@router.get("/emails/claims")
async def extension_email_claims(request: Request) -> dict:
    """Extension: global email/login claims for duplicate prevention."""
    require_approved(client_ip(request))
    reg = build_contact_registry()
    return {
        "claims": reg["claims"],
        "loginOwners": reg["loginOwners"],
        "myOwnerIp": client_ip(request),
    }


@router.post("/send-email")
async def extension_send_email(request: Request, body: SendEmailBody) -> dict:
    """Send email via SMTP immediately (inbox-friendly formatting)."""
    require_approved(client_ip(request))
    owner = client_ip(request)
    login = body.githubLogin.strip().lower()
    to = (body.to or body.email or "").strip()
    if not to:
        raise HTTPException(400, detail="Recipient email is required")

    contact_row = get_contact_for_owner(login, owner) or get_contact_for_owner(login, "")
    if not contact_row:
        raise HTTPException(404, detail="Contact not in My List. Add to list first.")

    smtp = normalize_smtp_body(body.model_dump())
    if smtp.get("gmail"):
        provider = "gmail"
    elif body.provider in ("gmail", "outlook"):
        provider = body.provider
    else:
        provider = detect_email_provider(to)
    if not provider:
        raise HTTPException(400, detail="Only Gmail and Outlook addresses are supported.")

    if provider == "gmail" and not smtp.get("gmail"):
        raise HTTPException(
            400,
            detail="Gmail not configured. Extension popup → App Password → Save → Test Gmail.",
        )
    if provider == "outlook" and not smtp.get("outlook"):
        raise HTTPException(400, detail="Outlook not configured in extension settings.")

    await asyncio.to_thread(
        send_contact_email,
        to=to,
        subject=body.subject,
        body=body.body or body.text,
        provider=provider,
        smtp=smtp,
        from_name=body.fromName,
    )
    public = update_contact_outreach(login, owner, increment_sent=True)
    return {
        "ok": True,
        "provider": provider,
        "emailsSentCount": public.get("emailsSentCount", 0),
        "contact": public,
    }


@router.post("/smtp/test")
async def extension_smtp_test(_request: Request, body: SmtpTestBody) -> dict:
    """SMTP test — no join approval required (popup email setup)."""
    try:
        return await run_smtp_test(body.model_dump())
    except ValueError as exc:
        raise HTTPException(400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, detail=str(exc) or "SMTP test failed") from exc


@router.patch("/contacts/{login}/outreach")
async def extension_patch_outreach(
    request: Request, login: str, body: OutreachPatchBody
) -> dict:
    require_approved(client_ip(request))
    status = (body.outreachStatus or "sent").strip().lower()
    if status not in ("pending", "queued", "sent", "read", "replied"):
        raise HTTPException(400, detail="Invalid outreach status")
    public = update_contact_outreach(
        login,
        client_ip(request),
        outreach_status=status,
        increment_sent=False,
    )
    return {"ok": True, "contact": public}


@router.get("/ai/status")
async def extension_ai_status(request: Request) -> dict:
    require_approved(client_ip(request))
    return get_ai_config(client_ip(request))


@router.get("/ai/usage")
async def extension_ai_usage(request: Request) -> dict:
    require_approved(client_ip(request))
    return get_ai_usage_snapshot()


@router.get("/ai/access/status")
async def extension_openai_access_status(request: Request) -> dict:
    require_approved(client_ip(request))
    return get_openai_access_status(client_ip(request))


@router.post("/ai/access/request")
async def extension_request_openai_access(
    request: Request, body: JoinBody | None = None
) -> dict:
    require_approved(client_ip(request))
    label = (body.operatorLabel if body else "") or ""
    return submit_openai_access_request(client_ip(request), label)


@router.post("/ai/analyze")
async def extension_ai_analyze(request: Request, body: AiAnalyzeBody) -> dict:
    ip = client_ip(request)
    require_approved(ip)
    if not body.user:
        raise HTTPException(400, detail="user object is required")
    provider = "openai" if body.provider == "openai" else "gemini"
    try:
        return analyze_user_with_ai(body.user, provider, owner_ip=ip)
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, detail=str(exc) or "AI analysis failed") from exc


@router.post("/ai/generate-letter")
async def extension_ai_letter(request: Request, body: AiLetterBody) -> dict:
    ip = client_ip(request)
    require_approved(ip)
    if not body.user:
        raise HTTPException(400, detail="user object is required")
    provider = "openai" if body.provider == "openai" else "gemini"
    try:
        return generate_outreach_letter(
            body.user, provider, analysis=body.analysis or None, owner_ip=ip
        )
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, detail=str(exc) or "Letter generation failed") from exc


@router.get("/join/requests")
async def admin_list_requests(
    status: str | None = Query(None),
    _user=Depends(require_admin),
) -> dict:
    return {"requests": list_all_requests(status)}


@router.post("/join/requests/{request_id}/approve")
async def admin_approve(
    request_id: str,
    body: ReviewBody,
    user=Depends(require_admin),
) -> dict:
    email = (user.get("email") or user.get("sub") or "admin") if user else "admin"
    row = review_request(
        request_id, approve=True, reviewed_by=str(email), notes=body.notes
    )
    return {"ok": True, "request": row}


@router.post("/join/requests/{request_id}/reject")
async def admin_reject(
    request_id: str,
    body: ReviewBody,
    user=Depends(require_admin),
) -> dict:
    email = (user.get("email") or user.get("sub") or "admin") if user else "admin"
    row = review_request(
        request_id, approve=False, reviewed_by=str(email), notes=body.notes
    )
    return {"ok": True, "request": row}


@router.get("/ai/access/requests")
async def admin_list_ai_access(
    status: str | None = Query(None),
    _user=Depends(require_admin),
) -> dict:
    return {"requests": list_ai_access_requests(status)}


@router.post("/ai/access/requests/{request_id}/approve")
async def admin_approve_ai_access(
    request_id: str,
    body: ReviewBody,
    user=Depends(require_admin),
) -> dict:
    email = (user.get("email") or user.get("sub") or "admin") if user else "admin"
    row = review_ai_access_request(
        request_id, approve=True, reviewed_by=str(email), notes=body.notes
    )
    return {"ok": True, "request": row}


@router.post("/ai/access/requests/{request_id}/reject")
async def admin_reject_ai_access(
    request_id: str,
    body: ReviewBody,
    user=Depends(require_admin),
) -> dict:
    email = (user.get("email") or user.get("sub") or "admin") if user else "admin"
    row = review_ai_access_request(
        request_id, approve=False, reviewed_by=str(email), notes=body.notes
    )
    return {"ok": True, "request": row}
