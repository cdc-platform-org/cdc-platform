# Tutorial recorder job

Runs behind the **"ეკრანის ჩაწერა აგენტით" (record with the agent)** button on `/admin/tutorials`. It records a real screen
walkthrough of the live site with `scripts/tutorial-agent`: cursor glide, slow scroll, typing, Georgian Gemini voice (Azure Neural
for the other languages) and burned-in subtitles. The output looks like a local run of the agent, uploaded to the platform for review.

**Status (2026-12-17): code and tests only. No image is built and no Azure resource exists.** Until the backend has
`TUTORIAL_RECORDER_JOB_RESOURCE_ID` and `TUTORIAL_RECORDER_WORKER_KEY`, the admin button only queues the request and the page says the
recorder is not set up.

## Flow

1. The admin picks an item, a click script (`scripts/tutorial-agent/tools/<slug>.json`) and languages.
   - The backend queues the job (`Backend/src/services/videoTutorials/recorderJobs.ts`).
   - It starts one execution of the Azure Container Apps Job through Azure Resource Manager with its managed identity (`recorderLauncher.ts`). Nothing is passed into the execution.
2. The job (`entry.mjs` → `worker.mjs`):
   - claims the oldest queued recording from `POST /api/video-tutorials/recorder/claim` (bearer worker key);
   - records it with `--auth demo --remote-demo` against `TUTORIAL_SITE_URL`;
   - uploads each language (`/jobs/:id/results`) and reports the end (`/jobs/:id/finish`).
3. The admin watches each language under the site background music and publishes it. Before that nothing is public.

## Why recording the live site changes nothing

Remote demo (`scripts/tutorial-agent/lib/auth.mjs`) does three things:

- It answers **every** `/api/*` request inside the browser from canned data and never sends it on.
- It aborts every non-GET request elsewhere (forms, beacons, `/_vercel/insights`).
- It aborts third-party trackers.

The session is a made-up demo user that exists only in that throwaway browser. A remote demo needs `--remote-demo` and an `https://` site.

## Settings (job environment)

| Name | Where | What |
|---|---|---|
| `TUTORIAL_RECORDER_BACKEND_URL` | env | platform API origin: `https://cdc-api-prod-ffd3e9cma2a4a3f9.westeurope-01.azurewebsites.net` |
| `TUTORIAL_SITE_URL` | env | site to record, default `https://www.cdc.org.ge` |
| `TUTORIAL_RECORDER_WORKER_KEY` | secret | ≥ 32 random characters; the same value is set on the backend |
| `GEMINI_API_KEY` | secret | Georgian narration (`gemini-2.5-pro-preview-tts`) |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | secret / env | the other eight languages |
| `AZURE_OPENAI_*` | secret / env | only for languages that have no hand-written lines in the tool config |

## Build and run

The image is built from a **staged** folder, never from the repository root, which holds node_modules and env files:

```powershell
node workers/tutorial-recorder/build-context.mjs D:/tmp/recorder-context
```

```powershell
az acr build -r cdcplatformacr -t tutorial-recorder:<sha> -f D:/tmp/recorder-context/workers/tutorial-recorder/Dockerfile D:/tmp/recorder-context
```

Creating or updating the job, its secrets and the backend's role: `provision.ps1` next to this file. Run it only with the owner's
go-ahead, since it creates billable resources and restarts the API. `-SecretsFromBackend` copies the Gemini and Azure Speech keys from
the backend's app settings without printing them; every run makes a new worker key on both sides.

```powershell
./workers/tutorial-recorder/provision.ps1 -ImageTag (git rev-parse --short=12 HEAD) -SecretsFromBackend
```

Local run against a local site and a local or fake backend. Playwright, Frontend sources and the backend env file come from the checkout:

```powershell
$env:TUTORIAL_RECORDER_BACKEND_URL='http://127.0.0.1:4000'; $env:TUTORIAL_RECORDER_WORKER_KEY='<key>'; $env:TUTORIAL_SITE_URL='http://localhost:3000'; $env:TUTORIAL_RECORDER_ENV_FILE='1'; node workers/tutorial-recorder/entry.mjs
```

## Tests

```powershell
node --test workers/tutorial-recorder/test/worker.test.mjs
```

The backend side is covered by `Backend/src/routes/__tests__/tutorialRecorder.test.ts` and `Backend/src/services/videoTutorials/__tests__/recorderJobs.test.ts`.
