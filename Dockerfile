# The Bench API. Build from the repo root: docker build -t the-bench-api .
# The engine comes from BENCH_ENGINE at run time; an engine package that is not
# the built-in demo must be installed into this image (extend it).
FROM ghcr.io/astral-sh/uv:0.8.17 AS uv

FROM python:3.13-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH"

COPY --from=uv /uv /uvx /bin/

WORKDIR /app

COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY backend/config ./config
COPY backend/domain ./domain
COPY backend/engine ./engine
COPY backend/services ./services
COPY backend/main.py backend/observability.py ./

RUN useradd --create-home --uid 10001 bench \
    && chown -R bench:bench /app
USER bench

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('PORT','8000')+'/health', timeout=3)"

# --loop/--http are named so a missing uvloop or httptools fails loudly rather
# than falling back to the pure-Python loop and parser.
CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port \"${PORT:-8000}\" --loop uvloop --http httptools --proxy-headers --forwarded-allow-ips='*' --no-access-log"]
