FROM python:3.12-slim AS runtime

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir uv

COPY services/ai-service/pyproject.toml services/ai-service/uv.lock services/ai-service/README.md ./
COPY services/ai-service/app ./app

RUN uv sync --frozen --no-dev

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD sh -c "curl -fsS http://127.0.0.1:${PORT:-8000}/health || exit 1"

CMD ["sh", "-c", "/app/.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
