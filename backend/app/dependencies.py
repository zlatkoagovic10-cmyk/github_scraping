from __future__ import annotations

import logging
from typing import Any

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt

from app.config import Settings, get_settings
from app.services.supabase_client import get_supabase

log = logging.getLogger(__name__)
security = HTTPBearer(auto_error=False)


def _payload_from_supabase_user(user: Any) -> dict[str, Any]:
    app_meta = getattr(user, "app_metadata", None) or {}
    if isinstance(app_meta, dict):
        metadata = app_meta
    else:
        metadata = dict(app_meta) if app_meta else {}

    return {
        "sub": user.id,
        "email": getattr(user, "email", None),
        "app_metadata": metadata,
        "user_metadata": getattr(user, "user_metadata", None) or {},
    }


def verify_supabase_jwt(token: str, settings: Settings) -> dict[str, Any]:
    """
    Validate the access token and load fresh user metadata (including app_metadata.role).
    Uses Supabase Auth API so admin role updates apply without forcing re-login.
    """
    sb = get_supabase()
    try:
        response = sb.auth.get_user(token)
        if response and response.user:
            return _payload_from_supabase_user(response.user)
    except Exception as exc:
        log.debug("Supabase get_user failed: %s", exc)

    # Fallback: local JWT verify (requires correct JWT secret from Supabase dashboard)
    secret = (settings.supabase_jwt_secret or "").strip()
    if not secret or len(secret) < 32:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token. Sign out and sign in again.",
        )

    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            audience="authenticated",
            options={"verify_aud": True},
        )
        return payload
    except JWTError as exc:
        log.warning("JWT decode failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token. Sign out and sign in again.",
        ) from exc


async def require_admin(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    if not credentials or not credentials.credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing bearer token")

    payload = verify_supabase_jwt(credentials.credentials, settings)
    role = (payload.get("app_metadata") or {}).get("role")
    if role != settings.admin_role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required. Sign out, then sign in again after registration.",
        )
    return payload
