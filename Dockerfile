# --- web build
FROM node:22-slim AS web
RUN corepack enable
WORKDIR /src
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
RUN pnpm --filter @crib/web build

# --- api (+ optional gpu extra)
FROM ghcr.io/astral-sh/uv:python3.10-bookworm-slim
ARG EXTRA=
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-install-project ${EXTRA:+--extra $EXTRA}
COPY backend ./
RUN uv sync --frozen ${EXTRA:+--extra $EXTRA}
COPY --from=web /src/apps/web/dist /app/apps/web/dist
ENV CRIB_ROOT=/app CRIB_DATA=/app/data
EXPOSE 8787
CMD ["uv", "run", "crib-api"]
