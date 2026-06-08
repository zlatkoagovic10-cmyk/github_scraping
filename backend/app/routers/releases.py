"""Public and admin endpoints for client/extension distribution."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.dependencies import require_admin
from app.models.schemas import AppReleasePublicResponse, AppReleaseResponse
from app.services.releases import (
    clear_example_flag,
    delete_release_row,
    get_example_release,
    increment_download_count,
    release_file_path,
    save_upload,
    set_as_example,
)
from app.services.supabase_client import get_supabase, table_execute

router = APIRouter(prefix="/releases", tags=["releases"])


def _row_to_response(row: dict, *, include_download: bool = True) -> AppReleaseResponse:
    rid = row["id"]
    download_url = f"/releases/{rid}/download" if include_download else None
    if row.get("is_example"):
        download_url = "/releases/example/download"
    return AppReleaseResponse(
        id=rid,
        version=row["version"],
        title=row["title"],
        description=row.get("description"),
        install_instructions=row.get("install_instructions"),
        file_name=row["file_name"],
        file_size=int(row.get("file_size") or 0),
        content_type=row.get("content_type"),
        sha256=row.get("sha256"),
        is_example=bool(row.get("is_example")),
        download_count=int(row.get("download_count") or 0),
        created_at=row.get("created_at"),
        download_url=download_url,
    )


@router.get("/example", response_model=AppReleasePublicResponse | None)
async def get_public_example() -> AppReleasePublicResponse | None:
    """Metadata for the program users download before signing up (no auth)."""
    row = get_example_release()
    if not row:
        return None
    return AppReleasePublicResponse(
        version=row["version"],
        title=row["title"],
        description=row.get("description"),
        install_instructions=row.get("install_instructions"),
        file_name=row["file_name"],
        file_size=int(row.get("file_size") or 0),
        download_url="/releases/example/download",
    )


@router.get("/example/download")
async def download_public_example():
    """Download the current example release (no auth)."""
    row = get_example_release()
    if not row:
        raise HTTPException(404, detail="No example release is published yet")
    path = release_file_path(row["storage_path"])
    if not path.is_file():
        raise HTTPException(404, detail="Release file missing on server")
    increment_download_count(str(row["id"]))
    return FileResponse(
        path,
        media_type=row.get("content_type") or "application/octet-stream",
        filename=row["file_name"],
    )


@router.get("", response_model=list[AppReleaseResponse])
async def list_releases(_user=Depends(require_admin)) -> list[AppReleaseResponse]:
    result = table_execute(
        lambda sb: sb.table("app_releases").select("*").order("created_at", desc=True)
    )
    return [_row_to_response(r) for r in (result.data or [])]


@router.post("", response_model=AppReleaseResponse)
async def upload_release(
    file: UploadFile = File(...),
    version: str = Form(...),
    title: str = Form("GitHub Scraper Client"),
    description: str | None = Form(None),
    install_instructions: str | None = Form(None),
    set_as_example_upload: bool = Form(False),
    user=Depends(require_admin),
) -> AppReleaseResponse:
    version = version.strip()
    if not version:
        raise HTTPException(400, detail="Version is required")

    storage_path, file_name, size, sha256, content_type = await save_upload(file)

    try:
        if set_as_example_upload:
            clear_example_flag()

        row = {
            "version": version,
            "title": title.strip() or "GitHub Scraper Client",
            "description": description,
            "install_instructions": install_instructions,
            "file_name": file_name,
            "file_size": size,
            "storage_path": storage_path,
            "content_type": content_type,
            "sha256": sha256,
            "is_example": set_as_example_upload,
            "created_by": user.get("sub"),
        }
        result = table_execute(lambda sb: sb.table("app_releases").insert(row))
        data = (result.data or [None])[0]
        if not data:
            raise HTTPException(500, detail="Failed to save release metadata")
        return _row_to_response(data)
    except HTTPException:
        from app.services.releases import delete_storage_file

        delete_storage_file(storage_path)
        raise
    except Exception as exc:
        from app.services.releases import delete_storage_file

        delete_storage_file(storage_path)
        raise HTTPException(500, detail=f"Database error: {exc}") from exc


@router.patch("/{release_id}/example", response_model=AppReleaseResponse)
async def mark_example(release_id: UUID, _user=Depends(require_admin)) -> AppReleaseResponse:
    row = set_as_example(release_id)
    return _row_to_response(row)


@router.get("/{release_id}/download")
async def download_release(release_id: UUID, _user=Depends(require_admin)):
    result = (
        get_supabase().table("app_releases").select("*").eq("id", str(release_id)).limit(1).execute()
    )
    rows = result.data or []
    if not rows:
        raise HTTPException(404, detail="Release not found")
    row = rows[0]
    path = release_file_path(row["storage_path"])
    if not path.is_file():
        raise HTTPException(404, detail="Release file missing on server")
    return FileResponse(
        path,
        media_type=row.get("content_type") or "application/octet-stream",
        filename=row["file_name"],
    )


@router.delete("/{release_id}")
async def remove_release(release_id: UUID, _user=Depends(require_admin)) -> dict:
    delete_release_row(release_id)
    return {"ok": True}
