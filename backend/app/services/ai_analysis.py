"""AI contact analysis and outreach letters (OpenAI / Gemini)."""

from __future__ import annotations

import os
from typing import Any

import httpx

from app.config import get_settings


def ai_providers_configured() -> dict[str, bool]:
    s = get_settings()
    return {
        "openai": bool((s.openai_api_key or "").strip()),
        "gemini": bool((s.gemini_api_key or "").strip()),
    }


def get_ai_config(owner_ip: str | None = None) -> dict:
    from app.services.extension_ai_access import get_openai_access_status, is_openai_approved

    providers = ai_providers_configured()
    openai_access = get_openai_access_status(owner_ip or "") if owner_ip else None
    openai_ok = bool(providers["openai"]) and (
        is_openai_approved(owner_ip) if owner_ip else False
    )
    providers_out = {
        "openai": providers["openai"],
        "gemini": providers["gemini"],
        "openaiEnabled": openai_ok,
    }
    if owner_ip and providers["openai"]:
        providers_out["openaiRequiresApproval"] = True
        providers_out["openaiApproved"] = is_openai_approved(owner_ip)

    if providers["gemini"]:
        default = "gemini"
    elif openai_ok:
        default = "openai"
    elif providers["openai"]:
        default = "gemini"
    else:
        default = "gemini"

    return {
        "ok": True,
        "providers": providers_out,
        "defaultProvider": default,
        "openaiAccess": openai_access,
        "linkedIn": {"proxycurl": bool(os.getenv("PROXYCURL_API_KEY", "").strip())},
    }


def get_ai_usage_snapshot() -> dict:
    providers = ai_providers_configured()
    return {
        "ok": True,
        "openai": {
            "configured": providers["openai"],
            "label": "OpenAI",
            "today": {"requests": 0, "totalTokens": 0},
        },
        "gemini": {
            "configured": providers["gemini"],
            "label": "Gemini",
            "today": {"requests": 0, "totalTokens": 0},
        },
        "note": "Usage totals are tracked on the API provider dashboards.",
    }


def _prepare_user_context(user: dict[str, Any]) -> tuple[str, list[str], list[dict[str, Any]]]:
    from app.services.website_preview import (
        build_source_brief,
        extract_urls_from_profile,
        fetch_all_url_previews,
        public_url_previews,
        trim_for_llm,
    )

    urls = extract_urls_from_profile(user)
    url_previews = fetch_all_url_previews(urls)
    source_brief = trim_for_llm(build_source_brief(user, url_previews))
    return source_brief, urls, public_url_previews(url_previews)


def _call_openai(system: str, user_msg: str, max_tokens: int = 2400) -> str:
    s = get_settings()
    api_key = (s.openai_api_key or "").strip()
    if not api_key:
        raise ValueError("OPENAI_API_KEY is not set on the server.")
    model = (s.openai_model or "gpt-4o-mini").strip()
    with httpx.Client(timeout=120.0) as client:
        res = client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model,
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user_msg},
                ],
                "max_tokens": max_tokens,
                "temperature": 0.4,
            },
        )
    res.raise_for_status()
    data = res.json()
    return (data.get("choices") or [{}])[0].get("message", {}).get("content", "").strip()


def _call_gemini(system: str, user_msg: str, max_tokens: int = 2400) -> str:
    s = get_settings()
    api_key = (s.gemini_api_key or "").strip()
    if not api_key:
        raise ValueError("GEMINI_API_KEY is not set on the server.")
    model = (s.gemini_model or "gemini-2.0-flash").strip()
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent?key={api_key}"
    )
    with httpx.Client(timeout=120.0) as client:
        res = client.post(
            url,
            json={
                "systemInstruction": {"parts": [{"text": system}]},
                "contents": [{"role": "user", "parts": [{"text": user_msg}]}],
                "generationConfig": {
                    "maxOutputTokens": max_tokens,
                    "temperature": 0.4,
                },
            },
        )
    res.raise_for_status()
    data = res.json()
    parts = (
        (data.get("candidates") or [{}])[0]
        .get("content", {})
        .get("parts", [])
    )
    return "".join(p.get("text", "") for p in parts).strip()


def _call_llm(
    provider: str,
    system: str,
    user_msg: str,
    max_tokens: int = 2400,
    *,
    owner_ip: str | None = None,
) -> tuple[str, str, bool]:
    from app.services.extension_ai_access import is_openai_approved

    s = get_settings()
    has_openai = bool((s.openai_api_key or "").strip())
    p = "openai" if provider == "openai" else "gemini"
    if p == "gemini":
        try:
            return _call_gemini(system, user_msg, max_tokens), "gemini", False
        except Exception as err:
            if has_openai and _should_fallback(err):
                if owner_ip and not is_openai_approved(owner_ip):
                    raise ValueError(
                        "Gemini quota reached and OpenAI fallback requires admin "
                        "approval for OpenAI access."
                    ) from err
                return _call_openai(system, user_msg, max_tokens), "openai", True
            raise
    return _call_openai(system, user_msg, max_tokens), "openai", False


def _should_fallback(err: Exception) -> bool:
    msg = str(err).lower()
    return "quota" in msg or "429" in msg or "resource_exhausted" in msg


def analyze_user_with_ai(
    user: dict[str, Any],
    provider: str = "gemini",
    *,
    owner_ip: str | None = None,
) -> dict:
    if provider == "openai" and owner_ip:
        from app.services.extension_ai_access import require_openai_approved

        require_openai_approved(owner_ip)
    elif provider == "openai" and not ai_providers_configured()["openai"]:
        raise ValueError("OPENAI_API_KEY is not set on the server.")
    source_brief, urls_checked, url_previews = _prepare_user_context(user)
    system = (
        "You are an expert analyst helping outreach teams understand GitHub contacts. "
        "Use ALL profile data below, including extracted text from websites the user linked "
        "(direct site visits). Prioritize LinkedIn sections when present. "
        "Respond in clear English with these sections (## headings):\n"
        "## Summary\n## Who they are\n## Online presence\n"
        "## Key signals\n## Suggested outreach angle\n"
        "Be factual. Do not invent details. If a site could not be loaded, use GitHub and "
        "other available data only."
    )
    text, used, fallback = _call_llm(
        provider,
        system,
        f"Analyze this contact:\n\n{source_brief}",
        2400,
        owner_ip=owner_ip,
    )
    if not text:
        raise ValueError("AI returned an empty analysis.")
    return {
        "ok": True,
        "provider": used,
        "providerFallback": fallback,
        "sourceBrief": source_brief,
        "analysis": text,
        "urlsChecked": urls_checked,
        "urlPreviews": url_previews,
    }


def generate_outreach_letter(
    user: dict[str, Any],
    provider: str = "gemini",
    *,
    analysis: str | None = None,
    owner_ip: str | None = None,
) -> dict:
    if provider == "openai" and owner_ip:
        from app.services.extension_ai_access import require_openai_approved

        require_openai_approved(owner_ip)
    source_brief, urls_checked, url_previews = _prepare_user_context(user)
    prior = f"\n\nPrior analysis:\n{analysis[:4000]}" if analysis else ""
    system = (
        "You write concise, professional outreach emails to developers. "
        "Tone: respectful, specific, not salesy. Avoid spam triggers (no ALL CAPS, "
        "no fake urgency, no suspicious links). Format:\n"
        "Subject: <one line>\n---\n<email body, 3-4 short paragraphs, under 220 words>"
    )
    text, used, fallback = _call_llm(
        provider,
        system,
        f"Write the best outreach email for this contact:\n\n{source_brief}{prior}",
        2200,
        owner_ip=owner_ip,
    )
    if not text:
        raise ValueError("AI returned an empty letter.")
    return {
        "ok": True,
        "provider": used,
        "providerFallback": fallback,
        "letter": text,
        "sourceBrief": source_brief,
        "urlsChecked": urls_checked,
        "urlPreviews": url_previews,
    }
