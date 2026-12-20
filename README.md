# FlickFusion

**Watch Together. Stay Connected.**

FlickFusion is a cross-platform, AI-powered social video streaming and synchronized watch party platform combining personal media library management, laptop-to-mobile LAN & relay streaming, synchronized multi-device playback, real-time messaging, WebRTC voice channels, Faster-Whisper subtitles, and spoiler-safe AI assistance.

> **Authorized Media Only:** FlickFusion is built strictly for personal, authorized, and legally shareable media. It never integrates unauthorized movie sources or bypasses DRM protections.

---

## Implemented Features

- **Authentication & Security:** Animated logo splash, onboarding walkthrough, registration, email verification, login, Google OAuth hook, password reset, Argon2id password hashing, JWT access tokens with refresh token rotation & reuse detection, RBAC, avatar magic-byte validation, privacy controls, device/session revocation, GDPR-style JSON export, and account deletion.
- **Home & Navigation:** Personalized home feed with featured cinema banner, clearly labelled sample preview toggle, Continue Watching, Recently Added, My Media Library, AI Recommended For You, Friends Currently Watching, Active Watch Parties, and Upcoming Watch Parties. Responsive Web sidebar + mobile bottom tabs (`Home`, `Library`, `Rooms`, `Chats`, `Profile`).
- **Personal Media Library:** Local file/gallery upload, multi-format support (MP4, MKV, AVI, MOV, WebM) with FFprobe inspection, FFmpeg JPEG thumbnail generation, HLS adaptive segmentation, HTTP `206 Partial Content` streaming, collections, playlists, favourites, genre/duration search filters, and cross-device resume history.
- **Windows Laptop-to-Mobile Cross-Device Streaming:** Dedicated Windows desktop Media Host (`apps/media-host`) with explicit folder whitelisting, path-traversal protection, local Wi-Fi IP discovery, QR & pairing-code linking (`FF-XXXXXX`), direct LAN Range/HLS streaming without cloud uploads, connected device revocation, and outbound `/host-relay` WebSocket tunnel for secure remote playback.
- **Advanced Cross-Platform Player:** Play/pause, seek bar, playback speed, volume, fullscreen/landscape orientation, double-tap seek, desktop keyboard shortcuts, mobile screen lock, buffering indicator, quality selector, and timed SRT/WebVTT subtitle overlay.
- **Synchronized Watch Parties:** Private (password/invite code) and public rooms, scheduled watch parties with reminders, server-authoritative Socket.IO playback sync (`video:play`, `video:pause`, `video:seek`, `video:rate`), server timestamps + drift correction, duplicate event deduplication, reconnection recovery, host transfer, participant kick/mute, emoji reaction bursts, and live room chat.
- **Real-Time Messaging & Social Graph:** User search, friend requests, accept/reject, online presence via Redis, 1:1 & group DMs, Watch Party chat, replies, emoji reactions, edits, deletes, image attachments, read/delivered receipts, typing indicators, unread counts, user blocking, and abuse reporting.
- **WebRTC Voice Communication:** 1:1 voice calls, Watch Party voice channels, call invitations/accept/decline, mute/unmute, speaking indicators, participant volume controls, SFU-ready room signaling architecture, and STUN/TURN (`coturn`) support.
- **AI Suite (`services/ai-service`):** Content-based & collaborative recommendations (`scikit-learn` TF-IDF + cold-start fallback), background Faster-Whisper transcription (SRT/VTT + cue editor), multi-language subtitle translation (`en`, `hi`, `gu`, `es`, `fr` via configurable Gemini/OpenAI APIs), 384-dim semantic scene search (`pgvector` when available, Prisma fallback on stock Windows PG 17), strict **Spoiler Guard** Movie Assistant (`startSec <= currentPositionSec`), and AI chat moderation with human moderator review & appeal workflow.

---

## Screenshots

Verified responsive production build screenshot captured at mobile viewport (`390×844`):

![FlickFusion Mobile Web Home (390×844)](./docs/screenshots/mobile-home-390x844.png)

Browse archived screenshots in [docs/screenshots/](./docs/screenshots/).

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Mobile** | React Native, Expo (`expo-router`, `expo-video`, `expo-secure-store`), TypeScript, NativeWind, Zustand, TanStack Query |
| **Web** | React 19, Vite 8, TypeScript, Tailwind CSS, Framer Motion, Lucide Icons, React Router, Zustand, TanStack Query, HLS.js |
| **Backend** | Node.js >= 22, Express 4, TypeScript, Socket.IO, Zod, Pino, Helmet, Multer, Swagger / OpenAPI |
| **Database & Cache** | PostgreSQL 17, Prisma ORM (`pgvector` optional extension), Redis 7 (`ioredis`, BullMQ) |
| **Streaming & RTC** | FFmpeg, FFprobe, HLS (`.m3u8` / `.ts`), HTTP `206` Byte-Range, WebRTC (`coturn` STUN/TURN), `/host-relay` WebSocket tunnel |
| **AI Service** | Python 3.12 (`uv`), FastAPI, Uvicorn, Faster-Whisper, Scikit-learn, NumPy, configurable Gemini / OpenAI API |
| **Security & DevOps** | Argon2id (`@node-rs/argon2`), JWT + refresh family revocation, ESLint, Prettier, Vitest, Pytest, Docker, Nginx, GitHub Actions |

---

## System Architecture

```mermaid
flowchart LR
    Web["Web App (React + Vite + HLS.js)"] --> Nginx["Nginx Edge / Vite Proxy"]
    Mobile["Mobile App (Expo + React Native)"] --> Nginx
    Host["Windows Media Host (:4747)"] -->|Direct Wi-Fi Range / HLS| Mobile
    Host -->|Outbound /host-relay WSS| Nginx
    Nginx --> API["Core API & Socket.IO Gateway (:4000)"]
    API --> PG["PostgreSQL 17 (+ pgvector)"]
    API --> Redis["Redis 7 (Presence, Sync, Queues)"]
    API --> Worker["Media Worker (FFmpeg / BullMQ)"]
    API --> AI["Python AI Service (:8001 / :8000)"]
    Web <-->|WebRTC Voice| TURN["STUN / coturn TURN"]
    Mobile <-->|WebRTC Voice| TURN
```

Detailed diagrams and remote bandwidth sizing:
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- [docs/ARCHITECTURE_AND_REMOTE_STREAMING.md](./docs/ARCHITECTURE_AND_REMOTE_STREAMING.md)

---

## Database Schema (ER Overview)

```mermaid
erDiagram
    User ||--|| UserProfile : has
    User ||--|| UserPreference : has
    User ||--o{ Session : owns
    User ||--o{ Device : registers
    User ||--o{ MediaHost : operates
    User ||--o{ Media : owns
    Media ||--o{ MediaSource : backed_by
    Media ||--o{ Subtitle : has
    Media ||--o{ TranscriptChunk : indexed_for_ai
    Media ||--o{ WatchHistory : tracks
    WatchRoom ||--o{ RoomParticipant : seats
    WatchRoom ||--o| RoomPlaybackState : syncs
    WatchRoom ||--o| Conversation : binds_chat
    Conversation ||--o{ Message : stores
    Message ||--o{ MessageReaction : gets
    User ||--o{ CallSession : initiates
    User ||--o{ Notification : receives
```

Full 35-model Prisma schema & indexes: [docs/DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md) & [services/api/prisma/schema.prisma](./services/api/prisma/schema.prisma).

---

## Folder Structure

```text
FlickFusion/
├── apps/
│   ├── mobile/              # Expo React Native mobile app (iOS / Android)
│   ├── web/                 # React + Vite web application
│   └── media-host/          # Windows local media indexer, QR pairing & streamer
├── services/
│   ├── api/                 # Express REST API, Socket.IO gateway & Prisma ORM
│   ├── ai-service/          # Python 3.12 FastAPI AI microservice (Whisper + sklearn)
│   └── media-worker/        # BullMQ background FFmpeg thumbnail & HLS worker
├── packages/
│   ├── api-client/          # Typed HTTP client with refresh-token lock
│   ├── config/              # Brand tokens, presets, event deduplicator & ffmpeg helpers
│   ├── shared-types/        # Shared DTOs & Socket.IO contracts
│   └── validation/          # Shared Zod request schemas
├── infrastructure/
│   ├── docker/              # Postgres init SQL & coturn TURN configuration
│   └── nginx/               # Production Nginx config (Range + WebSocket upgrade)
├── docs/                    # Architecture, ER diagrams, implementation plan & guides
├── tests/                   # End-to-end live-stack smoke test & suite guide
├── .github/workflows/       # GitHub Actions CI pipeline
├── .env.example
├── docker-compose.yml
├── PROJECT_STATUS.md
└── package.json
```

---

## Windows Installation & Setup (PowerShell)

### 1. Prerequisites
- **Node.js `>= 22`** (`v24.13.1` verified)
- **pnpm `>= 10`** (`npm install -g pnpm`)
- **PostgreSQL 17** (native Windows installer or Docker `pgvector/pgvector:pg17`)
- **Redis 7** (Docker Compose `redis`, WSL2, or Windows Memurai)
- **FFmpeg & FFprobe** (`winget install Gyan.FFmpeg` — ensure `ffmpeg.exe` / `ffprobe.exe` are on `PATH` or configured in `.env`)
- **Python 3.12 + `uv`** (`irm https://astral.sh/uv/install.ps1 | iex` — avoid Microsoft Store `python.exe` stub)

### 2. Install Workspace Dependencies & Build Shared Packages

```powershell
cd C:\Users\snehz\.gemini\antigravity\scratch\FlickFusion
pnpm install
pnpm build:packages
```

### 3. Configure `.env`

```powershell
Copy-Item .env.example .env
```

Edit `.env` cleanly:
- Set strong 32+ character random values for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `MEDIA_TOKEN_SECRET`.
- Set `DATABASE_URL` (e.g. `postgresql://postgres:YOUR_PASS@127.0.0.1:5432/flickfusion?schema=public`).
- Set `FFMPEG_PATH` / `FFPROBE_PATH` if not in default `PATH`.
- Set `AI_SERVICE_URL=http://127.0.0.1:8001` (or `:8000` if port 8000 is free on your PC).
- Optional: set `GEMINI_API_KEY` or `OPENAI_API_KEY`, `GOOGLE_CLIENT_ID`/`SECRET`, `TURN_SERVER_URL`/`USERNAME`/`CREDENTIAL`, and `EXPO_PROJECT_ID`.

### 4. PostgreSQL & Redis Setup

- **Option A — Docker Compose (`pgvector` + Redis):**
  ```powershell
  docker compose up -d
  ```
- **Option B — Native Windows PostgreSQL 17 & Redis/WSL:**
  Ensure PostgreSQL 17 and Redis are running locally, then generate Prisma client, migrate, and seed:
  ```powershell
  pnpm --filter @flickfusion/api prisma:generate
  pnpm --filter @flickfusion/api prisma:migrate -- --name init
  pnpm --filter @flickfusion/api prisma:seed
  ```

---

## Starting the Application (Development Terminals)

Open separate PowerShell terminals at `FlickFusion/`:

1. **Terminal 1 — Backend API & Socket.IO (`http://localhost:4000`, Swagger UI `/api-docs`):**
   ```powershell
   pnpm dev:api
   ```
2. **Terminal 2 — Media Worker (background FFmpeg thumbnails & HLS):**
   ```powershell
   pnpm dev:worker
   ```
3. **Terminal 3 — Windows Media Host (`http://localhost:4747` dashboard):**
   ```powershell
   pnpm dev:host
   ```
4. **Terminal 4 — Web Application (`http://localhost:5173`):**
   ```powershell
   pnpm dev:web
   ```
5. **Terminal 5 — Mobile Application (Expo Go / Dev Client):**
   ```powershell
   pnpm dev:mobile
   ```
   *(Point `EXPO_PUBLIC_API_URL` in `.env` / `apps/mobile/.env` to your laptop Wi-Fi IPv4, e.g. `http://192.168.1.25:4000/api`, so your phone reaches the API over Wi-Fi.)*
6. **Terminal 6 — Python AI Service (`http://127.0.0.1:8001`):**
   ```powershell
   uv --directory services/ai-service sync
   pnpm dev:ai
   ```

---

## Laptop-to-Mobile Pairing & Remote Streaming

1. Start **Terminal 3 (`pnpm dev:host`)** and open `http://localhost:4747`.
2. Sign in with your FlickFusion account, select/authorize video folders on your Windows PC, and click **Scan & Sync Media**.
3. Click **Generate Pairing Code** to display a 6-character code (`FF-XXXXXX`) and QR code.
4. On Mobile (**Library** tab -> *Stream From Windows Laptop*): enter the pairing code or your laptop's LAN IP (`192.168.x.x`), then tap **Pair Laptop Host**.
5. **Over same Wi-Fi:** streams directly laptop -> phone using HTTP `Range` / on-demand HLS (`206 Partial Content`) with zero cloud upload.
6. **Outside home Wi-Fi (Remote Mode):** when enabled (`REMOTE_RELAY_ENABLED=true`), `apps/media-host` maintains an authenticated outbound `/host-relay` Socket.IO tunnel to the API so authorized viewers stream remotely without opening local router ports. See [docs/ARCHITECTURE_AND_REMOTE_STREAMING.md](./docs/ARCHITECTURE_AND_REMOTE_STREAMING.md) for upload bandwidth & security notes.

---

## Android Development Build Instructions (Native WebRTC Audio & Push)

Standard **Expo Go** runs all media, Watch Party sync, messaging, subtitles, and AI features. To enable native two-way microphone audio (`react-native-webrtc`), native camera QR scanning, and remote Android push tokens, build an EAS Development Client:

```powershell
npm install -g eas-cli
eas login
cd apps\mobile
eas build --profile development --platform android
# Install the generated APK on your Android device, then launch:
pnpm --filter @flickfusion/mobile start:dev
```

---

## API Documentation

Interactive Swagger / OpenAPI docs are served live by the API:
- Swagger UI: `http://localhost:4000/api-docs`
- OpenAPI JSON: `http://localhost:4000/api-docs.json`

---

## Testing Instructions

```powershell
# Lint & formatting checks across the monorepo
pnpm lint
pnpm typecheck

# Full offline Vitest unit + API/Socket.IO integration + Web/Mobile suite
pnpm test

# Python FastAPI AI microservice pytest suite
uv --directory services/ai-service run pytest -v

# Web production bundle verification
pnpm --filter @flickfusion/web build

# Live-stack end-to-end smoke verification (run while API / Web / AI are started)
pnpm test:smoke
```

---

## Production Docker Deployment

1. Copy `.env.example` to `.env` and populate production secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `MEDIA_TOKEN_SECRET`, `API_BASE_URL`, `WEB_APP_URL`, `CORS_ORIGINS`, and optional LLM/OAuth/TURN values).
2. Build and launch the full containerized stack (`postgres` + `redis` + `ai-service` + `api` + `media-worker` + Nginx-backed `web` on port `8080`):
   ```powershell
   docker compose --profile production up -d --build
   ```
3. Optionally start the built-in `coturn` STUN/TURN server for WebRTC NAT traversal:
   ```powershell
   docker compose --profile production --profile turn up -d --build
   ```
4. Place a TLS terminator (Caddy, Cloudflare Tunnel, or SSL server block) in front of Nginx (`infrastructure/nginx/nginx.conf`) for `https://` and `wss://` in public deployments (required by browsers for WebRTC microphone access).

---

## Troubleshooting

- **`error P3014: permission denied to create database` on Prisma migrate:** Grant `CREATEDB` (`ALTER USER your_user CREATEDB;`) in PostgreSQL or run `pnpm --filter @flickfusion/api prisma migrate deploy` after creating the schema cleanly.
- **Port `8000` conflict on Windows:** Another local app/service may bind `:8000`. `pnpm dev:ai` runs FastAPI on `127.0.0.1:8001` — keep `AI_SERVICE_URL=http://127.0.0.1:8001` in `.env` (restart Terminal 1 API after `.env` changes).
- **`ffmpeg is not recognized`:** Install FFmpeg (`winget install Gyan.FFmpeg`) or point `FFMPEG_PATH` / `FFPROBE_PATH` in `.env` to exact `.exe` paths, then open a fresh PowerShell window.
- **`EADDRINUSE: address already in use 0.0.0.0:4000`:** An older API instance is already listening on port `4000`; close the duplicate terminal or free the PID before running `pnpm dev:api`.
- **Microsoft Store `python.exe` stub error:** Run Python AI commands exclusively through `uv` (`uv --directory services/ai-service ...` or `pnpm dev:ai`).
- **Mobile on different network than laptop:** Set `EXPO_PUBLIC_API_URL` to a reachable API host and toggle Remote Relay mode inside the mobile room/watch player.

---

## Known Limitations & Future Improvements

- **Known Limitations:** Expo Go lacks native C++ modules for `react-native-webrtc` audio capture and `expo-notifications` remote Android tokens (handled cleanly via lazy guards until packaged with EAS Dev Client). Stock Windows PostgreSQL 17 lacks `pgvector` by default, so semantic vector queries fall back automatically to Prisma cosine similarity until run on `pgvector/pgvector:pg17` (Docker) or Linux Postgres with `vector`.
- **Future Improvements:** LiveKit/mediasoup SFU scaling for 50+ concurrent voice participants, CUDA GPU Faster-Whisper worker pools, and automated Playwright browser matrix runs against Docker Compose in nightly CD.
