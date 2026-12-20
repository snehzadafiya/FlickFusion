# FlickFusion — System Architecture

## 1. High-Level Architecture

FlickFusion uses a modular monorepo architecture separating client experiences (`apps/*`), backend/compute services (`services/*`), shared contracts (`packages/*`), and deployment infrastructure (`infrastructure/*`).

```mermaid
flowchart LR
    subgraph Clients["Client Applications"]
        Web["Web App (React + Vite + HLS.js)"]
        Mobile["Mobile App (Expo + RN + Expo Video)"]
        Host["Desktop Media Host (Windows Local Indexer & Streamer)"]
    end

    subgraph Edge["Edge / Gateway"]
        Nginx["Nginx Reverse Proxy (TLS, HTTP Range, WS Upgrade)"]
    end

    subgraph Core["Backend Services"]
        API["Core API & Socket.IO Gateway (Node.js + Express + TS)"]
        Worker["Media Worker (FFmpeg / FFprobe / BullMQ)"]
        AI["AI Service (Python + FastAPI + Faster-Whisper + sklearn)"]
    end

    subgraph Data["Data & Real-Time State"]
        PG["PostgreSQL 17 + pgvector"]
        Redis["Redis 7 (Presence, Room Clock, Queues, Cache)"]
        Storage["Authorized Media & Thumbnail Storage"]
        Turn["STUN / TURN (coturn)"]
    end

    Web -->|HTTPS / WSS| Nginx
    Mobile -->|HTTPS / WSS| Nginx
    Host -->|Pair / Register / Relay| Nginx
    Mobile -->|Direct Local Wi-Fi HTTP Range / HLS| Host

    Nginx --> API
    API --> PG
    API --> Redis
    API -->|Enqueue Jobs| Redis
    Redis --> Worker
    Worker --> Storage
    Worker --> PG
    API -->|HTTP Internal| AI
    AI --> PG
    Web <-->|WebRTC Voice| Turn
    Mobile <-->|WebRTC Voice| Turn
```

---

## 2. Monorepo Workspace Layout

```text
FlickFusion/
├── apps/
│   ├── mobile/          # React Native + Expo Router + NativeWind + Expo Video + WebRTC (Phase 4)
│   ├── web/             # React + Vite + Tailwind CSS + Framer Motion + HLS.js
│   └── media-host/      # Windows-first local media host & authenticated LAN/relay streamer
├── services/
│   ├── api/             # Express + TypeScript + Prisma + Socket.IO + Zod + OpenAPI
│   ├── ai-service/      # Python FastAPI (Faster-Whisper, TF-IDF recommender, LLM/RAG assistant)
│   └── media-worker/    # Background FFmpeg/FFprobe processor (thumbnails, HLS, waveforms)
├── packages/
│   ├── shared-types/    # Cross-platform DTOs, Socket.IO payloads, domain enums
│   ├── validation/      # Shared Zod schemas (auth, media, rooms, messages, settings)
│   ├── api-client/      # Typed Fetch client with refresh-token rotation queue
│   └── config/          # Design tokens, colors, playback constants, ESLint/Prettier presets
├── infrastructure/
│   ├── docker/          # Service Dockerfiles & init scripts
│   └── nginx/           # Reverse proxy, WebSocket & Range-request configurations
├── docs/                # Architecture, ER diagrams, implementation plan, runbooks
├── tests/               # Cross-service integration & E2E suites
├── .github/             # CI workflows (lint, typecheck, test, docker build)
├── .env.example
├── docker-compose.yml
├── pnpm-workspace.yaml
└── package.json
```

---

## 3. Authentication & Security Architecture

1. **Password Hashing:** `Argon2id` via `@node-rs/argon2` (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`).
2. **Token Strategy:**
   - **Access Token:** Short-lived (`15m`) HS256 JWT containing `sub` (userId), `role`, `sid` (sessionId), and `jti`. Never persisted to long-term storage on web (kept in memory; restored silently via refresh cookie on reload).
   - **Refresh Token:** Cryptographically random 48-byte opaque token paired with `sessionId` (`<sessionId>.<secret>`). Only its **SHA-256 hash** is stored in PostgreSQL `Session.refreshTokenHash`.
   - **Rotation & Reuse Detection:** Every `/api/auth/refresh` issues a new refresh secret and invalidates the old hash. If an already-rotated token is presented again, the entire session is immediately revoked as a compromised token replay.
   - **Transport:**
     - **Web:** Refresh token stored in `HttpOnly; SameSite=Lax; Path=/api/auth` cookie (with `Secure` in production), protecting against XSS token theft. State-changing cookie routes validate `Origin`/`Referer` headers.
     - **Mobile:** Stored in hardware-backed `expo-secure-store`.
3. **Media Authorization:** Stream URLs require short-lived HMAC/JWT media access tokens scoped to `(userId, mediaId, hostId)` or `(userId, roomId)` so unauthorized users cannot guess file paths or bypass room privacy.
4. **Input & Path Safety:** Every endpoint validates params/query/body via Zod (`packages/validation`). File uploads check magic bytes/MIME allowlists, enforce size limits, generate UUID filenames, and normalize paths against a strict root prefix to prevent path traversal.
5. **Privacy & Compliance:** Structured Pino logs redact `authorization`, `cookie`, `password`, `refreshToken`, `accessToken`, and chat bodies. Account deletion (`DELETE /api/users/me`) and data export (`GET /api/users/me/export`) are built into Phase 1.

---

## 4. Real-Time & Media Streaming Architecture (Phases 2–4)

- **Control Plane vs Media Plane:** Socket.IO strictly handles lightweight control events (playback state, drift telemetry, chat messages, presence, WebRTC signaling). Raw media bytes are never pushed through Socket.IO.
- **Server-Authoritative Sync:** Rooms maintain a canonical `{ mediaId, isPlaying, positionSec, playbackRate, updatedAtServerMs, sequence }` state in Redis + PostgreSQL. Clients compute RTT/clock offset on connect and smoothly nudge playback rate (`0.97x–1.03x`) for small drift (`150ms–1000ms`) or seek directly for large drift (`>1000ms`).
- **Hybrid Local + Remote Delivery:**
  - **Same Wi-Fi LAN:** Mobile pairs with Laptop `media-host` via QR/short-lived pairing code, verifies shared token, and streams directly over LAN HTTP Range / HLS without cloud bandwidth cost.
  - **Remote Viewing:** Either authenticated media upload to authorized storage or a secure outbound Socket.IO relay tunnel (`/host-relay` -> `/api/stream/relay/:sourceId`) initiated by the Windows `media-host` (never opening arbitrary local firewall ports).
- **Voice Architecture:** Mesh WebRTC (`RTCPeerConnection` + `STUN_SERVER_URL` / `TURN_SERVER_URL`) with echo cancellation and noise suppression for 1:1 calls, group calls, and Watch Party voice channels (`<= 6` speakers), reporting `sfu-ready` metadata (`livekit-or-mediasoup`) for larger room SFU scaling. See [ARCHITECTURE_AND_REMOTE_STREAMING.md](file:///C:/Users/snehz/.gemini/antigravity/scratch/FlickFusion/docs/ARCHITECTURE_AND_REMOTE_STREAMING.md).
