# English tutorial video agent

Makes a 30-50 second English how-to video of a platform tool: storyboard → voiceover → Playwright screen
capture (cursor, click ripple, highlight) → FFmpeg MP4 with burned-in subtitles. Nothing here is part of the
Backend or Frontend build. It borrows their installed Playwright and `ffmpeg-static`; nothing new to install.

## Run

```powershell
pnpm --dir Frontend dev
```

```powershell
node scripts/tutorial-agent/run.mjs --tool qr-generator --format 16:9
```

```powershell
node scripts/tutorial-agent/run.mjs --tool qr-generator --format 9:16
```

Output in `artifacts/tutorials/<slug>/`: `tutorial-16x9.mp4` / `tutorial-9x16.mp4`, `storyboard.json`,
`subtitles.srt` (of the last render, plus `subtitles-16x9.srt` / `subtitles-9x16.srt`). `--help` lists all options.

To change the wording or clicks of one video: `--dry-run`, edit `storyboard.json`, then render with
`--storyboard artifacts/tutorials/<slug>/storyboard.json`.

## Voice

| Priority | Provider | Needs |
|---|---|---|
| 1 | Azure AI Speech (the platform's TTS) | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` |
| 2 | `edge-tts` (free neural voices; unofficial Microsoft service) | internet + the local install below |
| 3 | Windows built-in voice (offline, robotic) | Windows |
| 4 | silence timed to the text | nothing |

One-time `edge-tts` install, kept inside this folder:

```powershell
python -m venv scripts/tutorial-agent/.venv
```

```powershell
scripts/tutorial-agent/.venv/Scripts/python.exe -m pip install edge-tts
```

`edge-tts` borrows Edge's read-aloud service without a licence of its own: fine for drafts, use Azure for
published videos. Its British voices: `en-GB-SoniaNeural` (default), `en-GB-LibbyNeural`, `en-GB-RyanNeural`.

Narration is British English and the default voice is `en-GB-SoniaNeural` (Azure and `edge-tts` alike). Override with
`--voice`; Azure also offers HD voices such as `en-GB-Ada:DragonHDLatestNeural` in some regions.

The variables come from the environment or from `Backend/.env` (only the names listed in `lib/env.mjs` are
read, values are never printed). `--no-env-file` skips the file. Azure bills per character: one video is
about 500 characters.

## Sign-in

| `--auth` | When | What happens |
|---|---|---|
| `demo` | default on localhost | made-up user, **every `/api` call stubbed**; only the Frontend has to run |
| `token` | `--auth-cookie <token>` or `TUTORIAL_AUTH_TOKEN` | real access token |
| `login` | `TUTORIAL_LOGIN_EMAIL` + `TUTORIAL_LOGIN_PASSWORD` | real login form, before recording |
| `none` | default elsewhere | visitor |

On a real account, non-GET `/api` calls are blocked unless `--allow-writes`. Prefer `TUTORIAL_AUTH_TOKEN` over
`--auth-cookie`, which stays in the shell history.
Use a dedicated demo account for `token` / `login`, never an admin: the video shows whatever the account sees.
Actions marked `"sideEffect": true` (such as the QR download, paid from April 2027) are only clicked in `demo`.

## Add a tool

`--tool <slug>` works alone when `Frontend/pages/tools/<slug>.tsx` exists (a short generic tour). With `--llm`
and `AZURE_OPENAI_*` or `GEMINI_API_KEY`, a model drafts the storyboard; outside `demo`, review its clicks,
delete the `generatedBy` line and pass it with `--storyboard`. For a dependable video add `tools/<slug>.json` with `route`, `sources` and `steps`
(see `qr-generator.json`). Actions: `navigate`, `highlight`, `click`, `fill`, `hover`, `wait`.
Tools that need real backend data will not look right in `demo` mode.

## Test

```powershell
node --test scripts/tutorial-agent/test/agent.test.mjs
```
