"""Run scrape jobs in background threads (same process as the API)."""

from __future__ import annotations

import logging
import threading
from typing import Any

from app.services.run_stop import clear_run, register_run
from app.services.scrape_job import execute_scrape_run

log = logging.getLogger(__name__)

_threads: dict[str, threading.Thread] = {}
_lock = threading.Lock()


def start_scrape_run(run_id: str, config: dict[str, Any]) -> str:
    """Start scrape in a daemon thread. Returns a job id for logging."""
    register_run(run_id)

    def worker() -> None:
        try:
            execute_scrape_run(run_id, config)
        except Exception:
            log.exception("Background scrape worker error for %s", run_id)
        finally:
            clear_run(run_id)
            with _lock:
                _threads.pop(run_id, None)

    with _lock:
        if run_id in _threads and _threads[run_id].is_alive():
            raise RuntimeError(f"Run {run_id} is already executing")

        thread = threading.Thread(
            target=worker,
            name=f"scrape-{run_id[:8]}",
            daemon=True,
        )
        _threads[run_id] = thread
        thread.start()
        job_id = str(thread.ident or run_id)

    log.info("Started background scrape run %s (thread %s)", run_id, job_id)
    return job_id


def is_run_active(run_id: str) -> bool:
    with _lock:
        t = _threads.get(run_id)
        return t is not None and t.is_alive()
