# syntax=docker/dockerfile:1
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1 PORT=8000
WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY backend ./backend
COPY frontend ./frontend

# Bake the Go1 model, Three.js, MediaPipe and the hand model into the image (needs internet at build time only).
RUN python backend/scripts/fetch_model.py

RUN useradd --create-home --uid 10001 trotline && chown -R trotline /app
USER trotline

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD python -c "import os,urllib.request;urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('PORT','8000')+'/api/health')" || exit 1

# One worker on purpose: simulation sessions live in process memory.
CMD ["sh", "-c", "exec uvicorn trotline.app:app --app-dir backend --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
