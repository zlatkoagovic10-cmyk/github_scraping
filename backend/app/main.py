"""FastAPI management API for GitHub scraper."""

import logging
from contextlib import asynccontextmanager

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.routers import auth, enrich, extension, oauth, outreach, releases, schedule, scrape, tokens, users
from app.services.releases import ensure_releases_dir
from app.services.scheduler import check_due_schedules

settings = get_settings()
scheduler = BackgroundScheduler(timezone="UTC")
log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_releases_dir()
    scheduler.add_job(
        check_due_schedules,
        "interval",
        minutes=1,
        id="check_due_schedules",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=120,
    )
    scheduler.start()
    yield
    scheduler.shutdown(wait=False)


app = FastAPI(
    title="GitHub Scraper Management API",
    version="1.0.0",
    description="Control scraping runs, tokens, schedules, and user data.",
    lifespan=lifespan,
)

cors_kwargs: dict = {
    "allow_credentials": True,
    "allow_methods": ["*"],
    "allow_headers": ["*"],
}
if settings.cors_allow_network:
    cors_kwargs["allow_origins"] = settings.cors_origin_list
    cors_kwargs["allow_origin_regex"] = settings.cors_network_regex
else:
    cors_kwargs["allow_origins"] = settings.cors_origin_list

app.add_middleware(CORSMiddleware, **cors_kwargs)


@app.exception_handler(Exception)
async def unhandled_exception(_request: Request, exc: Exception) -> JSONResponse:
    log.exception("Unhandled API error")
    return JSONResponse(status_code=500, content={"detail": str(exc)})


app.include_router(auth.router)
app.include_router(scrape.router)
app.include_router(users.router)
app.include_router(enrich.router)
app.include_router(tokens.router)
app.include_router(schedule.router)
app.include_router(releases.router)
app.include_router(extension.router)
app.include_router(oauth.router)
app.include_router(outreach.router)


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}
