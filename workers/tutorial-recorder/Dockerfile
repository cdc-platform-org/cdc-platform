# Tutorial recorder: Chromium (Playwright) + FFmpeg + scripts/tutorial-agent, run as an Azure Container Apps Job.
# Build from a STAGED context made by build-context.mjs (only the folders below, never the repo root with its node_modules and
# .env files):  node workers/tutorial-recorder/build-context.mjs <dir>, then
#   az acr build -r <registry> -t tutorial-recorder:<tag> -f <dir>/workers/tutorial-recorder/Dockerfile <dir>
# Keep the Playwright version equal to Frontend/package.json (@playwright/test) - the browser build must match it.
FROM mcr.microsoft.com/playwright:v1.62.1-noble

# FFmpeg for encoding; Noto fonts so Georgian, Armenian and Cyrillic subtitles have glyphs.
RUN apt-get update -y \
 && apt-get install -y --no-install-recommends ffmpeg fonts-noto-core \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
# The agent loads Playwright through Frontend/package.json (lib/recorder.mjs): only that one package is installed there.
RUN mkdir -p Frontend && cd Frontend \
 && printf '{"name":"recorder-frontend-stub","private":true}\n' > package.json \
 && npm install --no-audit --no-fund --omit=dev @playwright/test@1.62.1

# Text only: the tool configs' "sources" (selector checks) and the tool catalog. No env files, no node_modules.
COPY Frontend/src ./Frontend/src
COPY Frontend/pages ./Frontend/pages
COPY scripts/tutorial-agent ./scripts/tutorial-agent
COPY workers/tutorial-recorder ./workers/tutorial-recorder
RUN rm -rf scripts/tutorial-agent/.venv scripts/tutorial-agent/test

ENV NODE_ENV=production \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    TUTORIAL_REPO_ROOT=/app

# pwuser is the image's unprivileged user; the job needs nothing else.
USER pwuser
CMD ["node", "workers/tutorial-recorder/entry.mjs"]
