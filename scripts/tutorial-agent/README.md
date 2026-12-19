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
(see `qr-generator.json`). Actions: `navigate`, `highlight`, `click`, `fill`, `hover`, `wait`, `scroll`.

`scroll` is a slow, visible scroll: `{ "type": "scroll", "selector": "#faq" }` brings an element to about a third of the
screen, `{ "type": "scroll", "by": 600 }` scrolls by pixels (negative = up); `"ms"` (300-5000) sets its length, otherwise
0.7-2.2 s by distance. Targets off screen are scrolled to the same slow way before a click. The cursor glides along a
slightly curved path in 0.55-1.1 s (by distance), the ring lights up when it arrives, and the cursor presses on a click.
A step whose clicks outlast its sentence is played back at most 1.25x faster (`retime`), so motion never looks rushed.
Tools that need real backend data will not look right in `demo` mode.

## Demo tours with signed-in pages (`tools/aia.json`)

A tour that needs real data in `demo` mode lists canned API answers under `"demo"` (`lib/demoApi.mjs`):

- `"signedOut": true` starts as a visitor; the `{ "type": "signIn" }` action signs the made-up user in for the following pages.
- `"localStorage"` / `"sessionStorage"`: flags such as "tour already seen" or a closed notice bar.
- `"api"`: answers per method + path (after `/api`), per UI locale, given out in order (the last repeats); inline or a file in `tools/`
  (`aia.demo-api.json`). A `delayMs` shows the page's own "thinking..." state.
- `fill` can type per-locale text with `"values": { "ka": "..." }`.

```powershell
node scripts/tutorial-agent/run.mjs --tool aia --lang ka,en --base-url http://localhost:3000
```

The AIA tour (home -> goal -> free diagnostic -> course -> lesson -> chat answer -> practice check) is published at
`/admin/tutorials` on the walkthrough "How to use AIA" (`custom:ab1364d5cb`); the AIA site dialog plays it from there.

## Pronunciation

Subtitles show the narration as written; only the voice text is rewritten (`lib/pronunciation.mjs`): "AIA" is spoken
"აია" in Georgian (also "AIA-ს" -> "აიას"), "Aya" in English, "Aia" in the other Latin-script languages. A tool config adds
its own words with `"pronounce": { "ka": { "X": "Y" }, "*": { ... } }`.

## Test

```powershell
node --test scripts/tutorial-agent/test/agent.test.mjs
```

## Nine languages and publishing (screen recordings)

```powershell
node scripts/tutorial-agent/run.mjs --tool qr-generator --lang all --base-url http://localhost:3000
```

- `--lang ka,en,de,es,fr,uk,tr,hy,az` (or `all`): one MP4 per language, each with its own `subtitles-<lang>.srt` and `cover-<lang>.png` in `artifacts/tutorials/<slug>/`.
- **Georgian (`ka`) is voiced by Gemini TTS** (`gemini-2.5-pro-preview-tts`, the owner's pick for Georgian; default voice Aoede; Kore, Sulafat, Charon via `--voice`), needs `GEMINI_API_KEY`. **Every other language stays on Azure Neural** to spare Gemini credits. `--tts azure|gemini|edge|windows|silent` overrides this for the other languages; Georgian accepts only `gemini` (or `silent`, no voice) and never falls back to Azure.
- Voices are the platform's Azure Neural voices at 48 kHz (`lib/languages.mjs`, kept equal to `Backend/src/services/ai/speechVoices.ts` by a test). Without `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` the agent **stops**; a worse engine is used only with an explicit `--tts edge|windows|silent`.
- Narration for non-English languages: `i18n.<lang>` (one line per step) in `tools/<slug>.json`, otherwise the configured model adapts the English lines the way a native presenter would say them. The result is saved as `storyboard.<lang>.json` - read and edit it before publishing; an existing file is never overwritten.
- The recording is made in the English UI unless the tool config lists the language in `uiLocales` (selectors are English button names).
- Publish: `/admin/tutorials` -> pick the item -> "ეკრანის ჩანაწერი" -> language + MP4 (+ .srt, cover). It then plays on `/tutorials` with the in-player language switcher; background music stays a separate, mutable track.