# FlickFusion — Master Implementation Plan

> **Tagline:** Watch Together. Stay Connected.  
> **Project Root:** `C:\Users\snehz\.gemini\antigravity\scratch\FlickFusion`  
> **Target Environment:** Windows 11/10 (PowerShell 5.1) + Docker/Cross-Platform Deployment

---

## 1. Environment & Tooling Audit

### Installed Tools (Verified)
| Tool | Version / Path | Notes |
| --- | --- | --- |
| **Node.js** | `v24.13.1` (`C:\Program Files\nodejs\`) | ABI 137; prefer N-API native packages (`@node-rs/argon2`) to avoid C++ build-tool compilation failures on Windows. |
| **npm** | `11.8.0` | Installed and working. |
| **Corepack** | `0.34.6` | Available to activate `pnpm`. |
| **Git** | `2.56.1.windows.2` | Installed and working. |
| **Python** | `3.14.5` (`C:\Users\snehz\AppData\Local\Python\pythoncore-3.14-64\python.exe`) | Note: `%LOCALAPPDATA%\Microsoft\WindowsApps\python.exe` precedes `Python\bin` on PATH and fails as an App Execution Alias. Invoke the explicit path or use `uv`. |
| **uv** | `0.11.16` (`C:\Users\snehz\.local\bin\uv.exe`) | Can manage isolated Python 3.12 virtualenvs for Phase 5 AI packages (`faster-whisper`, `scikit-learn`). |
| **PostgreSQL** | `17.10` (`C:\Program Files\PostgreSQL\17\bin`) | Installed locally (not on PATH; service status and `pgvector` availability detailed below). |

### Missing Dependencies & Remediation Plan
| Dependency | Required For | Status | Mitigation / Setup Plan |
| --- | --- | --- | --- |
| **pnpm** | Monorepo workspace orchestration | Not currently installed | Enable via `corepack enable pnpm` / `npm install -g pnpm` (needs network). |
| **pgvector** | Phase 5 semantic search embeddings | Not present in `PostgreSQL\17\share\extension` | Use `pgvector/pgvector:pg17` via Docker Compose, or install `pgvector` Windows binary for PG 17 before Phase 5 migration. Phase 1–4 schema keeps core Postgres 17 compatible and introduces vector column via dedicated Phase 5 migration/extension check. |
| **Redis** | Presence, caching, Socket.IO adapter, Bull/job queues | Not installed | Run via `docker-compose.yml` (`redis:7-alpine`), WSL2, or Memurai. API uses `ioredis` with non-crashing degraded status reporting in `/api/health` when Redis is absent in local dev. |
| **Docker Desktop** | Local Postgres+pgvector, Redis, coturn, containerized services | Not installed | Provide full `docker-compose.yml` + Dockerfiles; support native local execution for Phase 1–3 development without requiring Docker. |
| **FFmpeg & FFprobe** | Phase 2 thumbnails, metadata, HLS transcoding, Phase 5 audio extraction | Not installed | Install via `winget install Gyan.FFmpeg` and configure `FFMPEG_PATH` / `FFPROBE_PATH` before Phase 2. |
| **Android SDK / `adb`** | Native Expo Dev Client builds & Android emulator | Not installed (`BlueStacks_nxt` present) | Web preview + Expo Go (Phase 1) work without Android SDK; Phase 4 native WebRTC (`react-native-webrtc`) requires EAS Build or local Android Studio/SDK installation. |

---

## 2. Platform Compatibility Limitations

1. **Node.js v24 Native Addons on Windows:** Visual Studio C++ Build Tools are not installed. Packages requiring `node-gyp` source compilation fail on Node 24 Windows. We select N-API prebuilt packages (`@node-rs/argon2`) and pure-JS/Prisma engines.
2. **Python 3.14 vs ML Ecosystem:** `faster-whisper` / `ctranslate2` and several ML wheels target Python 3.10–3.12. In Phase 5, `uv` will provision a dedicated `.venv` pinned to Python 3.12 inside `services/ai-service`.
3. **WindowsApps Store Alias Collision:** Calling bare `python` or `py` hits `%LOCALAPPDATA%\Microsoft\WindowsApps` stubs. Scripts and documentation must invoke `uv run` or explicit Python binary paths until the alias is disabled in Windows Settings.
4. **Expo Go vs Native WebRTC & Background Video:** Expo Go supports `expo-video`, `expo-secure-store`, `expo-image-picker`, and UI flows in Phase 1–3. Phase 4 native WebRTC (`react-native-webrtc`) requires an Expo Development Build (custom dev client) and cannot run inside standard Expo Go.
5. **Browser Codec Support:** Browsers cannot natively play MKV, AVI, or HEVC/AC3 tracks across all engines. Phase 2 handles this via FFprobe capability inspection and FFmpeg remuxing/HLS transcoding in `apps/media-host` and `services/media-worker`.
6. **pgvector on Native Windows PostgreSQL 17:** Native Windows PG 17 installers omit `pgvector`. Core relational tables run cleanly on stock PostgreSQL 17; `vector` columns and HNSW/IVFFlat indexes are isolated to an extension-gated migration/Docker profile so Phase 1–4 run seamlessly on Windows.

---

## 3. Phased Development Roadmap & Checklist

### Phase 1 — Foundation (Completed)
- [x] Initialize monorepo (`pnpm-workspace.yaml`, `tsconfig.base.json`, ESLint, Prettier, `.env.example`, `docker-compose.yml`).
- [x] Build shared packages (`shared-types`, `validation`, `config`, `api-client`).
- [x] Design & implement full normalized Prisma schema (`services/api/prisma/schema.prisma`) + initial migration + dev seed script.
- [x] Implement Backend Auth, Users, Devices/Sessions, Settings, Health, and Swagger OpenAPI modules (`services/api`).
- [x] Build Web Design System & Phase 1 UI (`apps/web`): animated splash, onboarding, auth flows, responsive sidebar/bottom nav, home shell, profile/privacy/device management, data export, account deletion.
- [x] Build Mobile Foundation (`apps/mobile`): Expo Router, NativeWind, `expo-secure-store`, animated splash, onboarding, auth screens, 5-tab navigation, profile & session management.
- [x] Run Phase 1 test suite (unit, integration, auth, RBAC, web/mobile typecheck & lint, browser desktop/mobile viewport verification).

### Phase 2 — Personal Media Library & Cross-Device Streaming (Completed)
- [x] Implement `/api/media`, `/api/subtitles`, and `/api/stream` with signed short-lived media tokens & HTTP Range streaming.
- [x] Build `apps/media-host` (Windows desktop media indexer, folder authorization, FFprobe metadata, FFmpeg thumbnail & HLS transcoding, QR/pairing code device pairing, local IP discovery).
- [x] Build `services/media-worker` for background transcode/thumbnail jobs via Redis queues.
- [x] Build cross-platform Video Player (Web HLS.js + Mobile Expo Video) with speed, quality, subtitles (SRT/WebVTT), gestures, shortcuts, and automatic watch history resume.
- [x] Build Personal Media Library UI (collections, playlists, favourites, search, filters).

### Phase 3 — Watch Parties & Real-Time Messaging (Completed)
- [x] Implement Socket.IO authenticated gateway + Redis adapter/presence (`user:online`, `user:offline`, room presence).
- [x] Build Watch Party room management (`/api/rooms`, private rooms, passwords, invite codes/links, host controls, participant moderation).
- [x] Implement server-authoritative playback sync engine (server timestamps, clock offset estimation, drift detection/correction, late-joiner sync, duplicate event guard).
- [x] Build Friends system (`/api/friends`: search, requests, accept/reject, block/report, activity visibility).
- [x] Build Persistent Real-Time Messaging (`/api/conversations`, `/api/messages`: 1:1, group, room chat, replies, reactions, edits, deletes, receipts, typing indicators).

### Phase 4 — Advanced Communication, Notifications & Remote Relay (Completed)
- [x] Implement WebRTC voice communication (`call:offer`, `call:answer`, `call:ice_candidate`, `call:end`, STUN/TURN coturn config, mute/speaking indicators, per-user volume, SFU-ready adapter interface).
- [x] Add public watch party rooms & scheduled watch parties with reminders.
- [x] Implement in-app + Expo Push notification pipeline (`/api/notifications`) & preferences enforcement.
- [x] Implement secure authenticated remote streaming architecture (signed relay/upload proxy without exposing raw local ports).

### Phase 5 — AI Services Integration (Completed)
- [x] Build Python FastAPI service (`services/ai-service`) with `uv` + Python 3.12 env.
- [x] Implement Recommendation Engine (TF-IDF + cosine similarity content-based filtering, cold-start strategy, collaborative upgrade path).
- [x] Implement Faster-Whisper background subtitle generation (SRT/WebVTT export, editor UI, progress tracking) & multi-language subtitle translation (English, Hindi, Gujarati, Spanish, French).
- [x] Implement pgvector semantic video search over transcript chunks + spoiler-aware AI Movie Assistant (clamped strictly to current playback timestamp).
- [x] Implement optional AI chat moderation with human report/review/appeal workflow.

### Phase 6 — Production Readiness & Portfolio Polish (Completed)
- [x] Security audit (Helmet `no-referrer`/`nosniff` headers, strict CORS rejection, Pino secret & token redaction, stream-safe rate limiters, path traversal tests, LAN subtitle auth).
- [x] Performance optimization (Vite route lazy loading & vendor chunks, lazy thumbnails, stream FD disconnect cleanup, HLS `Cache-Control`, Mobile `FlatList` virtualization).
- [x] End-to-end integration test suite (multi-user Watch Party disconnect recovery, HTTP Range 206/416, live-stack smoke suite in `tests/live-stack-smoke.mjs`).
- [x] Production Dockerfiles (`api`, `media-worker`, `ai-service`, `web`), Nginx reverse proxy config, `coturn` config, GitHub Actions CI/CD workflows.
- [x] Final `README.md` with architecture diagrams, ER diagrams, Windows PowerShell setup walkthrough, deployment instructions, and verified test status.
