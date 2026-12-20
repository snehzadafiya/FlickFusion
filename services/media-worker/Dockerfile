FROM node:22-bookworm-slim AS builder

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@12.29.0

COPY .npmrc pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/config/package.json packages/config/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY packages/validation/package.json packages/validation/package.json
COPY services/api/package.json services/api/package.json
COPY services/media-worker/package.json services/media-worker/package.json

RUN pnpm install --frozen-lockfile --filter @flickfusion/media-worker... --filter @flickfusion/api

COPY packages packages
COPY services/api/prisma services/api/prisma
COPY services/media-worker services/media-worker

RUN pnpm --filter @flickfusion/config build
RUN pnpm --filter @flickfusion/api prisma:generate
RUN pnpm --filter @flickfusion/media-worker build

FROM node:22-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update && apt-get install -y --no-install-recommends openssl ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/packages/config ./packages/config
COPY --from=builder /app/services/api/prisma ./services/api/prisma
COPY --from=builder /app/services/media-worker ./services/media-worker

RUN mkdir -p /app/storage/media /app/storage/thumbnails /app/storage/hls

CMD ["node", "services/media-worker/dist/worker.js"]
