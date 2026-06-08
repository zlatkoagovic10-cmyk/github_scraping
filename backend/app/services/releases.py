"""Store and serve client/extension release files."""

from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException, UploadFile

from app.config import get_settings
from app.services.supabase_client import get_supabase

SAFE_NAME = re.compile(r"[^a-zA-Z0-9._-]+")


def _safe_filename(name: str) -> str:
    base = Path(name).name
    cleaned = SAFE_NAME.sub("_", base).strip("._")
    return cleaned or "release.zip"


def ensure_releases_dir() -> Path:
    path = get_settings().releases_path
    path.mkdir(parents=True, exist_ok=True)
    return path


def release_file_path(storage_path: str) -> Path:
    root = ensure_releases_dir()
    full = (root / storage_path).resolve()
    if not str(full).startswith(str(root)):
        raise HTTPException(400, detail="Invalid storage path")
    return full


async def save_upload(file: UploadFile) -> tuple[str, str, int, str, str]:
    """Write upload to disk; return storage_path, file_name, size, sha256, content_type."""
    settings = get_settings()
    ensure_releases_dir()

    original = _safe_filename(file.filename or "release.zip")
    release_id = uuid4()
    storage_path = f"{release_id}/{original}"
    dest = release_file_path(storage_path)
    dest.parent.mkdir(parents=True, exist_ok=True)

    sha = hashlib.sha256()
    size = 0
    content_type = file.content_type or "application/octet-stream"

    try:
        with dest.open("wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > settings.release_max_bytes:
                    dest.unlink(missing_ok=True)
                    raise HTTPException(
                        413,
                        detail=f"File too large (max {settings.release_max_bytes // (1024 * 1024)} MB)",
                    )
                sha.update(chunk)
                out.write(chunk)
    except HTTPException:
        raise
    except Exception as exc:
        dest.unlink(missing_ok=True)
        raise HTTPException(500, detail=f"Failed to save file: {exc}") from exc
    finally:
        await file.close()

    if size == 0:
        dest.unlink(missing_ok=True)
        raise HTTPException(400, detail="Empty file")

    return storage_path, original, size, sha.hexdigest(), content_type


def delete_storage_file(storage_path: str) -> None:
    path = release_file_path(storage_path)
    if path.is_file():
        path.unlink()
    parent = path.parent
    if parent.exists() and parent != ensure_releases_dir() and not any(parent.iterdir()):
        parent.rmdir()


def clear_example_flag(sb=None) -> None:
    client = sb or get_supabase()
    client.table("app_releases").update({"is_example": False}).eq("is_example", True).execute()


def set_as_example(release_id: UUID) -> dict[str, Any]:
    sb = get_supabase()
    clear_example_flag(sb)
    result = (
        sb.table("app_releases")
        .update({"is_example": True})
        .eq("id", str(release_id))
        .execute()
    )
    rows = result.data or []
    if not rows:
        raise HTTPException(404, detail="Release not found")
    return rows[0]


def get_example_release() -> dict[str, Any] | None:
    result = (
        get_supabase()
        .table("app_releases")
        .select("*")
        .eq("is_example", True)
        .limit(1)
        .execute()
    )
    rows = result.data or []
    return rows[0] if rows else None


def increment_download_count(release_id: str) -> None:
    row = get_example_release()
    if not row or str(row["id"]) != release_id:
        return
    count = int(row.get("download_count") or 0) + 1
    get_supabase().table("app_releases").update({"download_count": count}).eq("id", release_id).execute()


def delete_release_row(release_id: UUID) -> dict[str, Any]:
    sb = get_supabase()
    result = sb.table("app_releases").select("*").eq("id", str(release_id)).limit(1).execute()
    rows = result.data or []
    if not rows:
        raise HTTPException(404, detail="Release not found")
    row = rows[0]
    delete_storage_file(row["storage_path"])
    sb.table("app_releases").delete().eq("id", str(release_id)).execute()
    return row
