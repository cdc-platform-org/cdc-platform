"""Audio stems worker: HTTP front of the AI stem separation used by the CDC Audio & Karaoke Studio.

The platform backend (Backend/src/services/audioStudio/stemsWorker.ts) is the only client. Contract,
all calls except /health carry `Authorization: Bearer <WORKER_API_KEY>`:

    GET    /health                     -> 200 {ok, busy, maxMinutes}
    POST   /jobs   (multipart: audio)  -> 202 {id} | 413 too big | 429 {code: BUSY}
    GET    /jobs/{id}                  -> {status: queued|running|done|failed, progress, stems, error?: {code}} | 404
    GET    /jobs/{id}/stems/{name}     -> the stem as FLAC (409 until done)
    DELETE /jobs/{id}                  -> 204

One GPU, one job at a time: jobs wait in a bounded queue (WORKER_MAX_QUEUE), and a full queue answers 429 so the platform can
refund and tell the user to try later. Results live in a temporary folder and are deleted on DELETE and after WORKER_TTL_SECONDS.
The separation itself is behind the Engine protocol (engine.py has the real Demucs one), so the HTTP side is testable without a GPU.
Not here: credits, users, tokens (all in the platform backend; the worker knows nothing about users).
"""
from __future__ import annotations

import hmac
import os
import queue
import re
import secrets
import shutil
import tempfile
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional, Protocol

from fastapi import Depends, FastAPI, File, Header, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response

# The names the platform maps onto its mixer tracks (vocals -> lead vocals, piano -> keys, ...).
STEMS = ("vocals", "drums", "bass", "other", "guitar", "piano")
JOB_ID = re.compile(r"^[A-Za-z0-9_-]{6,80}$")


class EngineError(Exception):
    """The song cannot be separated; `code` is TOO_LONG or UNREADABLE (the platform shows a message for each)."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class Engine(Protocol):
    def separate(self, source: Path, out_dir: Path, max_minutes: float, progress: Callable[[float], None]) -> list[str]:
        """Writes <stem>.flac files into out_dir and returns the stem names written."""
        ...


@dataclass
class Settings:
    api_key: str
    max_upload_bytes: int = 40 * 1024 * 1024
    max_minutes: float = 8.0
    max_queue: int = 3
    ttl_seconds: int = 30 * 60
    work_dir: Path = field(default_factory=lambda: Path(tempfile.gettempdir()) / "audio-stems")

    @staticmethod
    def from_env() -> "Settings":
        key = os.environ.get("WORKER_API_KEY", "").strip()
        if len(key) < 16:
            raise RuntimeError("WORKER_API_KEY must be set (16+ characters).")
        return Settings(
            api_key=key,
            max_upload_bytes=int(float(os.environ.get("WORKER_MAX_UPLOAD_MB", "40")) * 1024 * 1024),
            max_minutes=float(os.environ.get("WORKER_MAX_MINUTES", "8")),
            max_queue=int(os.environ.get("WORKER_MAX_QUEUE", "3")),
            ttl_seconds=int(os.environ.get("WORKER_TTL_SECONDS", str(30 * 60))),
            work_dir=Path(os.environ.get("WORKER_WORK_DIR", str(Path(tempfile.gettempdir()) / "audio-stems"))),
        )


@dataclass
class Job:
    id: str
    dir: Path
    source: Path
    status: str = "queued"
    progress: float = 0.0
    stems: list[str] = field(default_factory=list)
    error: Optional[str] = None
    created: float = field(default_factory=time.time)


class Busy(Exception):
    pass


class JobManager:
    """Owns the queue, the single worker thread and the temporary results."""

    def __init__(self, engine: Engine, settings: Settings):
        self.engine = engine
        self.settings = settings
        self.jobs: dict[str, Job] = {}
        self.lock = threading.Lock()
        self.pending: "queue.Queue[Job]" = queue.Queue(maxsize=settings.max_queue)
        self.running = False
        settings.work_dir.mkdir(parents=True, exist_ok=True)
        threading.Thread(target=self._work, name="separator", daemon=True).start()
        threading.Thread(target=self._sweep, name="sweeper", daemon=True).start()

    @property
    def busy(self) -> bool:
        return self.running or self.pending.full()

    def new_job(self) -> Job:
        job_id = secrets.token_urlsafe(16)
        folder = self.settings.work_dir / job_id
        folder.mkdir(parents=True)
        return Job(id=job_id, dir=folder, source=folder / "input")

    def submit(self, job: Job) -> None:
        # Registered before it is queued: the separator thread skips jobs it cannot find (deleted while waiting).
        with self.lock:
            self.jobs[job.id] = job
        try:
            self.pending.put_nowait(job)
        except queue.Full:
            with self.lock:
                self.jobs.pop(job.id, None)
            shutil.rmtree(job.dir, ignore_errors=True)
            raise Busy()

    def get(self, job_id: str) -> Optional[Job]:
        with self.lock:
            return self.jobs.get(job_id)

    def delete(self, job_id: str) -> None:
        with self.lock:
            job = self.jobs.pop(job_id, None)
        if job:
            shutil.rmtree(job.dir, ignore_errors=True)

    def _work(self) -> None:
        while True:
            job = self.pending.get()
            with self.lock:
                if job.id not in self.jobs:  # deleted while waiting
                    continue
                job.status = "running"
                self.running = True
            try:
                names = self.engine.separate(job.source, job.dir, self.settings.max_minutes, lambda p: setattr(job, "progress", max(0.0, min(0.99, p))))
                job.stems = [n for n in names if n in STEMS]
                job.progress = 1.0
                job.status = "done"
            except EngineError as err:
                job.status, job.error = "failed", err.code
            except Exception:  # noqa: BLE001 - whatever the model throws, the job fails and the worker lives on
                job.status, job.error = "failed", "FAILED"
            finally:
                try:
                    job.source.unlink(missing_ok=True)  # the uploaded song is not kept once it has been processed
                except OSError:
                    pass
                with self.lock:
                    self.running = False

    def _sweep(self) -> None:
        while True:
            time.sleep(min(60, max(1, self.settings.ttl_seconds / 4)))
            cutoff = time.time() - self.settings.ttl_seconds
            with self.lock:
                old = [j.id for j in self.jobs.values() if j.created < cutoff and j.status in ("done", "failed")]
            for job_id in old:
                self.delete(job_id)


def create_app(engine: Engine, settings: Settings) -> FastAPI:
    app = FastAPI(title="CDC audio stems worker", docs_url=None, redoc_url=None, openapi_url=None)
    manager = JobManager(engine, settings)
    app.state.manager = manager

    def require_key(authorization: Optional[str] = Header(default=None)) -> None:
        given = (authorization or "")[7:] if (authorization or "").startswith("Bearer ") else ""
        if not hmac.compare_digest(given.encode(), settings.api_key.encode()):
            raise HTTPException(status_code=401, detail="unauthorized")

    @app.get("/health")
    def health() -> dict:
        return {"ok": True, "busy": manager.busy, "maxMinutes": settings.max_minutes}

    @app.post("/jobs", status_code=202, dependencies=[Depends(require_key)])
    async def submit(request: Request, audio: UploadFile = File(...)) -> JSONResponse:
        declared = request.headers.get("content-length")
        if declared and declared.isdigit() and int(declared) > settings.max_upload_bytes + 64 * 1024:
            raise HTTPException(status_code=413, detail="too big")
        if manager.pending.full():
            return JSONResponse({"code": "BUSY"}, status_code=429)
        job = manager.new_job()
        written = 0
        try:
            with open(job.source, "wb") as out:
                while chunk := await audio.read(1024 * 1024):
                    written += len(chunk)
                    if written > settings.max_upload_bytes:
                        raise HTTPException(status_code=413, detail="too big")
                    out.write(chunk)
            if written == 0:
                raise HTTPException(status_code=422, detail="empty")
            manager.submit(job)
        except Busy:
            return JSONResponse({"code": "BUSY"}, status_code=429)
        except HTTPException:
            shutil.rmtree(job.dir, ignore_errors=True)
            raise
        return JSONResponse({"id": job.id}, status_code=202)

    def find(job_id: str) -> Job:
        job = manager.get(job_id) if JOB_ID.match(job_id) else None
        if not job:
            raise HTTPException(status_code=404, detail="unknown job")
        return job

    @app.get("/jobs/{job_id}", dependencies=[Depends(require_key)])
    def status(job_id: str) -> dict:
        job = find(job_id)
        body: dict = {"status": job.status, "progress": job.progress, "stems": job.stems if job.status == "done" else []}
        if job.status == "failed":
            body["error"] = {"code": job.error or "FAILED"}
        return body

    @app.get("/jobs/{job_id}/stems/{name}", dependencies=[Depends(require_key)])
    def stem(job_id: str, name: str) -> Response:
        job = find(job_id)
        if name not in STEMS:
            raise HTTPException(status_code=404, detail="unknown stem")
        if job.status != "done":
            raise HTTPException(status_code=409, detail="not finished")
        path = job.dir / f"{name}.flac"
        if name not in job.stems or not path.is_file():
            raise HTTPException(status_code=404, detail="no such stem")
        return FileResponse(path, media_type="audio/flac")

    @app.delete("/jobs/{job_id}", status_code=204, dependencies=[Depends(require_key)])
    def remove(job_id: str) -> Response:
        if JOB_ID.match(job_id):
            manager.delete(job_id)
        return Response(status_code=204)

    return app


def create_default_app() -> FastAPI:
    """Entry point of the container: `uvicorn app:create_default_app --factory`. Loads the real model once at start."""
    from engine import DemucsEngine  # imported here so the tests need neither torch nor demucs

    return create_app(DemucsEngine(os.environ.get("WORKER_MODEL", "htdemucs_6s")), Settings.from_env())
