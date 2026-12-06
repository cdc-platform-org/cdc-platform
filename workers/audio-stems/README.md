# Audio stems worker

GPU service behind the **AI stem separation** button of the Audio & Karaoke Studio. It takes one song, separates it with
[Demucs](https://github.com/facebookresearch/demucs) `htdemucs_6s` into six stems (vocals, drums, bass, guitar, piano, other) and
serves them as FLAC. The platform backend (`Backend/src/routes/audioStudio.ts`) is its only client: it checks credits, hands the song
over, polls, and streams the stems to the browser. The worker knows nothing about users.

**Status: written and contract-tested with a fake engine (`pytest`), NOT yet built as an image or run on a GPU.** Nothing here is
deployed or switched on; the platform keeps AI stems hidden until `AUDIO_STEMS_WORKER_URL`, `AUDIO_STEMS_WORKER_KEY` and
`AUDIO_STUDIO_JOB_SECRET` are set on the backend (see `Backend/.env.example`).

## Contract

All calls except `/health` carry `Authorization: Bearer <WORKER_API_KEY>`.

| Call | Answer |
|---|---|
| `GET /health` | `200 {ok, busy, maxMinutes}` (open: liveness probe) |
| `POST /jobs` (multipart field `audio`) | `202 {id}` · `413` too big · `429 {code:"BUSY"}` queue full · `422` empty |
| `GET /jobs/{id}` | `{status: queued\|running\|done\|failed, progress 0..1, stems[], error?:{code: TOO_LONG\|UNREADABLE\|FAILED}}` · `404` |
| `GET /jobs/{id}/stems/{name}` | the stem as `audio/flac` · `409` until done · `404` |
| `DELETE /jobs/{id}` | `204` |

One job runs at a time; up to `WORKER_MAX_QUEUE` wait. Results are deleted on `DELETE` and after `WORKER_TTL_SECONDS`; the uploaded
song is deleted as soon as it has been processed.

## Settings (environment)

| Variable | Default | |
|---|---|---|
| `WORKER_API_KEY` | required, 16+ chars | the bearer key; the same value as `AUDIO_STEMS_WORKER_KEY` on the backend |
| `WORKER_MAX_UPLOAD_MB` | 40 | |
| `WORKER_MAX_MINUTES` | 8 | longer songs fail with `TOO_LONG` (the platform refunds the credits) |
| `WORKER_MAX_QUEUE` | 3 | |
| `WORKER_TTL_SECONDS` | 1800 | |
| `WORKER_MODEL` | `htdemucs_6s` | any Demucs model name; the 4-stem `htdemucs` / `htdemucs_ft` also work (fewer stems) |

## Build and deploy (Azure Container Apps, serverless GPU) — to be tried by the owner

```powershell
# 1. build in the registry the platform already uses
az acr build --registry <acr> --image audio-stems:1 workers/audio-stems

# 2. a GPU workload profile (T4) in the Container Apps environment, scale to zero
az containerapp env workload-profile add --name <env> --resource-group <rg> `
  --workload-profile-name gpu-t4 --workload-profile-type Consumption-GPU-NC8as-T4

# 3. the app: internal-only secrets, one replica at most, scale to zero when idle
az containerapp create --name audio-stems --resource-group <rg> --environment <env> `
  --workload-profile-name gpu-t4 --image <acr>.azurecr.io/audio-stems:1 `
  --target-port 8080 --ingress external --min-replicas 0 --max-replicas 1 `
  --secrets worker-key=<random 32+ chars> --env-vars WORKER_API_KEY=secretref:worker-key
```

Then on the backend (App Service settings): `AUDIO_STEMS_WORKER_URL=https://<fqdn>`, `AUDIO_STEMS_WORKER_KEY=<the same key>`,
`AUDIO_STUDIO_JOB_SECRET=<another random 32+ chars>`. Cost: only while a replica runs (a song takes about 1–2 minutes on a T4, plus a
cold start of up to a minute or so when scaled to zero; the first request after idle wakes it, so the page may say "waking up").
Quota for GPU workload profiles is per subscription and region and has to be requested.

## Safety notes

- The uploaded file is decoded by ffmpeg with `-protocol_whitelist file` (no network, no playlists pointing elsewhere), a decode
  timeout and a length cap. Run the container with **no outbound network** and as the non-root `worker` user (the Dockerfile does the latter).
- The key is compared in constant time; job ids are random (`secrets.token_urlsafe(16)`) and only accepted as `[A-Za-z0-9_-]{6,80}`.
- Licences: Demucs code and the pretrained models are published under the MIT licence. The owner should confirm that the
  `htdemucs_6s` weights' training-data terms are acceptable for a paid commercial service before the button is turned on.

## Development

```powershell
python -m venv .venv; .venv\Scripts\pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest -q        # the contract tests: a fake engine, no GPU, no ffmpeg
```
