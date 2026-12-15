# AI stem separation worker (Demucs htdemucs_6s on a GPU). Build: see README.md.
FROM nvidia/cuda:12.1.1-cudnn8-runtime-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 TORCH_HOME=/models
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip ffmpeg libsndfile1 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip3 install --extra-index-url https://download.pytorch.org/whl/cu121 -r requirements.txt

# The model weights are fetched at build time, so a cold start does not wait for a download (and needs no outbound network).
RUN python3 -c "from demucs.pretrained import get_model; get_model('htdemucs_6s')" && chmod -R a+rX /models

COPY app.py engine.py ./
RUN useradd --uid 10001 --create-home worker && mkdir -p /work && chown worker /work
USER worker
ENV WORKER_WORK_DIR=/work
EXPOSE 8080
CMD ["uvicorn", "app:create_default_app", "--factory", "--host", "0.0.0.0", "--port", "8080"]
