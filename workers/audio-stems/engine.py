"""The real separation engine of the audio stems worker: ffmpeg decodes the uploaded song, Demucs (htdemucs_6s: vocals, drums, bass,
guitar, piano, other) separates it on the GPU, and each stem is written as 16-bit FLAC. torch and demucs are imported when the engine
is created (not at module import), so app.py and its tests run without them. Not here: HTTP, queueing, cleanup (app.py).

Safety of the uploaded file: it is decoded by ffmpeg restricted to the local file protocol (no network, no playlists that point at
other files), with a time cap, and the decoded size is bounded by the allowed minutes. Run the container without outbound network.
"""
from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Callable

import numpy as np

from app import EngineError

DECODE_TIMEOUT_SEC = 120
# A song up to this much over the limit is still accepted: the browser tells people "too long" using the length in the file's
# header (within 1.5 s of what ffmpeg decodes), so what it lets through must never be refused here after the credits were taken.
TOLERANCE_SEC = 2


def decode(source: Path, sample_rate: int, max_minutes: float) -> np.ndarray:
    """The song as float32 stereo (2, n) at `sample_rate`. TOO_LONG past `max_minutes`, UNREADABLE when ffmpeg cannot decode it."""
    limit_sec = max_minutes * 60
    command = [
        "ffmpeg", "-v", "error", "-nostdin", "-threads", "1",
        "-protocol_whitelist", "file",
        "-i", f"file:{source}",
        "-vn", "-sn", "-dn",
        "-t", str(limit_sec + TOLERANCE_SEC + 1),  # a second more than allowed, so "too long" can be told from "exactly at the limit"
        "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", str(sample_rate), "pipe:1",
    ]
    try:
        done = subprocess.run(command, capture_output=True, timeout=DECODE_TIMEOUT_SEC, check=False)
    except subprocess.TimeoutExpired:
        raise EngineError("UNREADABLE")
    samples = np.frombuffer(done.stdout[: len(done.stdout) - len(done.stdout) % 8], dtype=np.float32)
    if done.returncode != 0 or samples.size < sample_rate * 2:  # nothing, or under one second
        raise EngineError("UNREADABLE")
    audio = samples.reshape(-1, 2).T.copy()
    if audio.shape[1] > (limit_sec + TOLERANCE_SEC) * sample_rate:
        raise EngineError("TOO_LONG")
    return audio


class DemucsEngine:
    def __init__(self, model_name: str = "htdemucs_6s"):
        import torch
        from demucs.pretrained import get_model

        self.torch = torch
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.model = get_model(model_name)
        self.model.eval()
        self.model.to(self.device)

    def separate(self, source: Path, out_dir: Path, max_minutes: float, progress: Callable[[float], None]) -> list[str]:
        import soundfile as sf
        from demucs.apply import apply_model

        torch = self.torch
        progress(0.05)
        audio = decode(source, self.model.samplerate, max_minutes)
        progress(0.15)
        wav = torch.from_numpy(audio)
        # The normalisation Demucs itself applies before and after separating.
        ref = wav.mean(0)
        mean, std = ref.mean(), ref.std().clamp_min(1e-8)
        wav = (wav - mean) / std
        with torch.no_grad():
            sources = apply_model(self.model, wav[None].to(self.device), device=self.device, split=True, overlap=0.25, progress=False)[0]
        progress(0.85)
        sources = (sources * std + mean).cpu().numpy()
        names: list[str] = []
        for name, data in zip(self.model.sources, sources):
            sf.write(out_dir / f"{name}.flac", np.clip(data.T, -1.0, 1.0), self.model.samplerate, format="FLAC", subtype="PCM_16")
            names.append(name)
        progress(0.98)
        return names
