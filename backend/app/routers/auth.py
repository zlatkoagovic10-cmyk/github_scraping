from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, EmailStr, Field

from app.config import Settings, get_settings
from app.dependencies import security, verify_supabase_jwt
from app.services.supabase_client import get_supabase

router = APIRouter(prefix="/auth", tags=["auth"])
log = logging.getLogger(__name__)


class GrantAdminResponse(BaseModel):
    ok: bool
    message: str


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    registration_secret: str | None = None


class RegisterResponse(BaseModel):
    ok: bool
    message: str
    email: str


def _check_registration_allowed(
    settings: Settings,
    registration_secret: str | None,
) -> None:
    if not settings.allow_public_registration:
        raise HTTPException(403, detail="Registration is disabled on this server")
    if settings.registration_secret:
        if registration_secret != settings.registration_secret:
            raise HTTPException(403, detail="Invalid registration secret")


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    if not credentials or not credentials.credentials:
        raise HTTPException(status_code=401, detail="Missing bearer token")
    return verify_supabase_jwt(credentials.credentials, settings)


@router.post("/register", response_model=RegisterResponse)
async def register_user(
    body: RegisterRequest,
    settings: Settings = Depends(get_settings),
) -> RegisterResponse:
    """
    Create account via Supabase Admin API (no confirmation email).
    Avoids Supabase 'email rate limit exceeded' on repeated browser signUp calls.
    """
    _check_registration_allowed(settings, body.registration_secret)

    sb = get_supabase()
    email = str(body.email).strip().lower()

    try:
        sb.auth.admin.create_user(
            {
                "email": email,
                "password": body.password,
                "email_confirm": True,
                "app_metadata": {"role": settings.admin_role},
            }
        )
        return RegisterResponse(
            ok=True,
            message="Account created. You can sign in now.",
            email=email,
        )
    except Exception as exc:
        msg = str(exc).lower()
        log.warning("register_user failed for %s: %s", email, exc)
        if "already" in msg or "registered" in msg or "exists" in msg:
            raise HTTPException(
                409,
                detail="This email is already registered. Use Sign in instead.",
            ) from exc
        if "rate limit" in msg:
            raise HTTPException(
                429,
                detail="Supabase auth rate limit. Wait about 1 hour or raise limits in Supabase Dashboard → Authentication → Rate Limits.",
            ) from exc
        raise HTTPException(400, detail=f"Could not create account: {exc}") from exc


@router.post("/grant-admin", response_model=GrantAdminResponse)
async def grant_admin(
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    x_registration_secret: str | None = Header(default=None),
) -> GrantAdminResponse:
    """Assign admin role to the authenticated user after registration."""
    _check_registration_allowed(settings, x_registration_secret)

    role = (user.get("app_metadata") or {}).get("role")
    if role == settings.admin_role:
        return GrantAdminResponse(ok=True, message="Already an admin")

    user_id = user.get("sub")
    if not user_id:
        raise HTTPException(400, detail="Invalid token: missing user id")

    sb = get_supabase()
    sb.auth.admin.update_user_by_id(
        user_id,
        {"app_metadata": {"role": settings.admin_role}},
    )

    return GrantAdminResponse(
        ok=True,
        message="Admin access granted. Sign out and sign in again if the dashboard does not load.",
    )


@router.get("/me")
async def me(user: dict = Depends(get_current_user)) -> dict:
    return {
        "id": user.get("sub"),
        "email": user.get("email"),
        "role": (user.get("app_metadata") or {}).get("role"),
    }
