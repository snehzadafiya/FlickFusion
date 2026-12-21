FROM node:22-bookworm-slim AS builder

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@12.29.0

COPY .npmrc pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/config/package.json packages/config/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY packages/validation/package.json packages/validation/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY services/api/package.json services/api/package.json
COPY services/media-worker/package.json services/media-worker/package.json

RUN pnpm install --frozen-lockfile --filter @flickfusion/api...

COPY packages packages
COPY services/api services/api

RUN pnpm --filter @flickfusion/shared-types --filter @flickfusion/validation --filter @flickfusion/config build
RUN pnpm --filter @flickfusion/api prisma:generate
RUN pnpm --filter @flickfusion/api build

FROM node:22-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update && apt-get install -y --no-install-recommends openssl ffmpeg ca-certificates curl && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@12.29.0

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.npmrc ./.npmrc
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/services/api ./services/api

RUN mkdir -p /app/storage/media /app/storage/avatars /app/storage/thumbnails /app/storage/hls /app/storage/subtitles

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:4000/api/health || exit 1

CMD ["sh", "-c", "pnpm --filter @flickfusion/api prisma:migrate:deploy && node services/api/dist/server.js"]
