"""Legacy /api/* routes used by the Chrome extension (reference extension parity)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from app.routers.extension import (
    AiAnalyzeBody,
    AiLetterBody,
    JoinBody,
    SendEmailBody,
    SmtpTestBody,
    client_ip,
    extension_send_email,
)
from app.services.ai_analysis import (
    analyze_user_with_ai,
    generate_outreach_letter,
    get_ai_config,
    get_ai_usage_snapshot,
)
from app.services.extension_ai_access import (
    get_openai_access_status,
    submit_openai_access_request,
)
from app.services.extension_join import require_approved
from app.services.mail_send import run_smtp_test

router = APIRouter(prefix="/api", tags=["outreach"])


@router.post("/smtp/test")
async def api_smtp_test(_request: Request, body: SmtpTestBody) -> dict:
    try:
        return await run_smtp_test(body.model_dump())
    except ValueError as exc:
        raise HTTPException(400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, detail=str(exc) or "SMTP test failed") from exc


@router.post("/send-email")
async def api_send_email(request: Request, body: SendEmailBody) -> dict:
    return await extension_send_email(request, body)


@router.get("/ai/status")
async def api_ai_status(request: Request) -> dict:
    return get_ai_config(client_ip(request))


@router.get("/ai/usage")
async def api_ai_usage(_request: Request) -> dict:
    return get_ai_usage_snapshot()


@router.get("/ai/access/status")
async def api_openai_access_status(request: Request) -> dict:
    require_approved(client_ip(request))
    return get_openai_access_status(client_ip(request))


@router.post("/ai/access/request")
async def api_request_openai_access(
    request: Request, body: JoinBody | None = None
) -> dict:
    require_approved(client_ip(request))
    label = (body.operatorLabel if body else "") or ""
    return submit_openai_access_request(client_ip(request), label)


@router.post("/ai/analyze")
async def api_ai_analyze(request: Request, body: AiAnalyzeBody) -> dict:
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
async def api_ai_letter(request: Request, body: AiLetterBody) -> dict:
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
