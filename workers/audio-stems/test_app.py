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
