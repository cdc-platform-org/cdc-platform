"""HTTP contract of the audio stems worker, with a fake engine (no GPU, no torch, no ffmpeg). Run: pytest -q  (requirements-dev.txt)."""
import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import EngineError, Settings, create_app

KEY = "k" * 32
AUTH = {"Authorization": f"Bearer {KEY}"}


class FakeEngine:
    """Writes one tiny FLAC-looking file per stem; can be told to wait, to fail, or to count what it was given."""

    def __init__(self):
        self.gate = threading.Event()
        self.gate.set()
        self.fail_with: str | None = None
        self.seen: list[bytes] = []

    def separate(self, source: Path, out_dir: Path, max_minutes, progress):
        self.gate.wait(5)
        self.seen.append(source.read_bytes())
        if self.fail_with:
            raise EngineError(self.fail_with) if self.fail_with != "BOOM" else RuntimeError("model crashed")
        progress(0.5)
        names = ["vocals", "drums", "bass", "other", "guitar", "piano"]
        for name in names:
            (out_dir / f"{name}.flac").write_bytes(b"fLaC" + name.encode())
        return names


@pytest.fixture()
def engine():
    return FakeEngine()


@pytest.fixture()
def client(tmp_path, engine):
    app = create_app(engine, Settings(api_key=KEY, max_upload_bytes=100_000, max_queue=2, ttl_seconds=3600, work_dir=tmp_path))
    return TestClient(app)


def upload(client, data=b"song-bytes" * 10, headers=AUTH):
    return client.post("/jobs", files={"audio": ("song.mp3", data, "audio/mpeg")}, headers=headers)


def wait_for(client, job_id, status, timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        body = client.get(f"/jobs/{job_id}", headers=AUTH).json()
        if body["status"] == status:
            return body
        time.sleep(0.02)
    raise AssertionError(f"job never became {status}: {body}")


def test_health_is_open_and_reports_limits(client):
    assert client.get("/health").json() == {"ok": True, "busy": False, "maxMinutes": 8.0}


def test_everything_else_needs_the_key(client):
    assert upload(client, headers={}).status_code == 401
    assert upload(client, headers={"Authorization": "Bearer wrong"}).status_code == 401
    job_id = upload(client).json()["id"]
    assert client.get(f"/jobs/{job_id}").status_code == 401
    assert client.get(f"/jobs/{job_id}/stems/vocals").status_code == 401
    assert client.delete(f"/jobs/{job_id}").status_code == 401


def test_a_job_runs_to_done_and_serves_every_stem(client, engine):
    response = upload(client)
    assert response.status_code == 202
    job_id = response.json()["id"]
    body = wait_for(client, job_id, "done")
    assert body["progress"] == 1.0
    assert body["stems"] == ["vocals", "drums", "bass", "other", "guitar", "piano"]
    assert engine.seen == [b"song-bytes" * 10]
    stem = client.get(f"/jobs/{job_id}/stems/vocals", headers=AUTH)
    assert stem.status_code == 200
    assert stem.headers["content-type"] == "audio/flac"
    assert stem.content == b"fLaCvocals"


def test_stems_are_not_served_before_the_job_is_done_or_for_unknown_names(client, engine):
    engine.gate.clear()
    job_id = upload(client).json()["id"]
    assert client.get(f"/jobs/{job_id}/stems/vocals", headers=AUTH).status_code == 409
    assert client.get(f"/jobs/{job_id}", headers=AUTH).json()["stems"] == []
    engine.gate.set()
    wait_for(client, job_id, "done")
    assert client.get(f"/jobs/{job_id}/stems/secret", headers=AUTH).status_code == 404
    assert client.get(f"/jobs/{job_id}/stems/..%2F..%2Fetc", headers=AUTH).status_code in (404, 422)


def test_the_uploaded_song_is_not_kept_after_processing(client, tmp_path):
    job_id = upload(client).json()["id"]
    wait_for(client, job_id, "done")
    assert not (tmp_path / job_id / "input").exists()


def test_an_engine_error_fails_the_job_with_its_code_and_the_worker_goes_on(client, engine):
    engine.fail_with = "TOO_LONG"
    job_id = upload(client).json()["id"]
    assert wait_for(client, job_id, "failed")["error"] == {"code": "TOO_LONG"}
    engine.fail_with = "BOOM"
    job_id = upload(client).json()["id"]
    assert wait_for(client, job_id, "failed")["error"] == {"code": "FAILED"}
    engine.fail_with = None
    job_id = upload(client).json()["id"]
    wait_for(client, job_id, "done")


def test_a_full_queue_answers_busy(client, engine):
    engine.gate.clear()
    first = upload(client)
    time.sleep(0.2)  # the separator thread takes the first job, so two more fit in the queue
    assert first.status_code == 202
    assert upload(client).status_code == 202
    assert upload(client).status_code == 202
    assert client.get("/health").json()["busy"] is True
    busy = upload(client)
    assert busy.status_code == 429
    assert busy.json() == {"code": "BUSY"}
    engine.gate.set()


def test_too_big_and_empty_uploads_are_refused(client):
    assert upload(client, data=b"x" * 200_000).status_code == 413
    assert upload(client, data=b"").status_code == 422


def test_delete_frees_the_job_and_is_idempotent(client, tmp_path):
    job_id = upload(client).json()["id"]
    wait_for(client, job_id, "done")
    assert client.delete(f"/jobs/{job_id}", headers=AUTH).status_code == 204
    assert client.get(f"/jobs/{job_id}", headers=AUTH).status_code == 404
    assert not (tmp_path / job_id).exists()
    assert client.delete(f"/jobs/{job_id}", headers=AUTH).status_code == 204
    assert client.delete("/jobs/..%2F..", headers=AUTH).status_code in (204, 404)


def test_unknown_or_malformed_ids_are_404(client):
    assert client.get("/jobs/nope-nope-nope", headers=AUTH).status_code == 404
    assert client.get("/jobs/a", headers=AUTH).status_code == 404


def test_finished_jobs_are_swept_after_the_ttl(tmp_path, engine):
    app = create_app(engine, Settings(api_key=KEY, ttl_seconds=1, work_dir=tmp_path))
    client = TestClient(app)
    job_id = upload(client).json()["id"]
    wait_for(client, job_id, "done")
    deadline = time.time() + 6
    while time.time() < deadline and client.get(f"/jobs/{job_id}", headers=AUTH).status_code != 404:
        time.sleep(0.1)
    assert client.get(f"/jobs/{job_id}", headers=AUTH).status_code == 404


def test_the_ttl_counts_from_when_the_job_finished_not_from_when_it_was_submitted(tmp_path, engine):
    app = create_app(engine, Settings(api_key=KEY, ttl_seconds=1000, work_dir=tmp_path))
    client = TestClient(app)
    manager = app.state.manager
    job_id = upload(client).json()["id"]
    wait_for(client, job_id, "done")
    job = manager.get(job_id)
    job.created = time.time() - 5000  # queued behind others for a long time...
    manager.sweep_once()
    assert client.get(f"/jobs/{job_id}", headers=AUTH).status_code == 200  # ...but it only just finished: still there
    job.finished = time.time() - 2000
    manager.sweep_once()
    assert client.get(f"/jobs/{job_id}", headers=AUTH).status_code == 404


def test_folders_no_job_owns_are_swept_once_they_are_old(tmp_path, engine):
    import os

    app = create_app(engine, Settings(api_key=KEY, ttl_seconds=100, work_dir=tmp_path))
    orphan = tmp_path / "died-half-way"
    orphan.mkdir()
    (orphan / "input").write_bytes(b"x")
    fresh = tmp_path / "just-now"
    fresh.mkdir()
    old = time.time() - 1000
    os.utime(orphan, (old, old))
    app.state.manager.sweep_once()
    assert not orphan.exists()
    assert fresh.exists()


def test_a_failed_upload_leaves_no_folder_behind(client, tmp_path):
    assert upload(client, data=b"").status_code == 422
    assert upload(client, data=b"x" * 200_000).status_code == 413
    assert [p for p in tmp_path.iterdir()] == []


def test_the_key_is_checked_before_any_body_is_read(tmp_path, engine):
    """EdgeGuard answers 401 / 413 itself: the framework (which would parse and spool the whole upload first) never runs."""
    import asyncio

    from app import EdgeGuard

    reached = []

    async def inner(scope, receive, send):
        reached.append(scope["path"])
        while (message := await receive())["type"] == "http.request" and message.get("more_body"):
            pass  # an app that reads its whole body, like the multipart parser
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    guard = EdgeGuard(inner, api_key=KEY, max_body_bytes=1000)

    async def call(headers, chunks, method="POST", path="/jobs"):
        sent, queue = [], list(chunks)
        read = []

        async def receive():
            if queue:
                body = queue.pop(0)
                read.append(len(body))
                return {"type": "http.request", "body": body, "more_body": bool(queue)}
            return {"type": "http.disconnect"}

        async def send(message):
            sent.append(message)

        scope = {"type": "http", "method": method, "path": path, "headers": [(k.encode(), v.encode()) for k, v in headers.items()]}
        try:
            await guard(scope, receive, send)
        except Exception as err:  # noqa: BLE001
            sent.append({"error": type(err).__name__})
        status = next((m["status"] for m in sent if m.get("type") == "http.response.start"), None)
        return status, read

    # no key / wrong key: 401, and not one byte of the body was read, the app never ran
    assert asyncio.run(call({}, [b"x" * 500])) == (401, [])
    assert asyncio.run(call({"authorization": "Bearer nope"}, [b"x" * 500])) == (401, [])
    assert reached == []
    # an honest Content-Length that is too big: 413 up front, nothing read
    assert asyncio.run(call({"authorization": f"Bearer {KEY}", "content-length": "5000"}, [b"x" * 500])) == (413, [])
    # a body that grows past the cap while streaming (no Content-Length): 413 as soon as it passes, and the app's later answer is dropped
    status, read = asyncio.run(call({"authorization": f"Bearer {KEY}"}, [b"x" * 600, b"x" * 600, b"x" * 600]))
    assert status == 413 and len(read) == 2
    # within the cap it passes through; /health needs no key
    assert asyncio.run(call({"authorization": f"Bearer {KEY}"}, [b"x" * 600]))[0] == 200
    assert asyncio.run(call({}, [], method="GET", path="/health"))[0] == 200
