# FlickFusion — Project Status

**Last Updated:** 2026-12-20  
**Current Phase:** Phase 6 — Production Readiness & Portfolio Polish (Completed & Verified)

---

## Phase Progress

| Phase | Scope | Status | Verification |
| --- | --- | --- | --- |
| **Phase 1** | Monorepo, DB schema, Auth/Users/Devices/Settings API, Web & Mobile foundations | Completed | ESLint, `tsc`, Vite build, Vitest, Desktop & Mobile UI inspection |
| **Phase 2** | Media library, Windows `media-host`, device pairing, HLS/Range streaming, video player | Completed | ESLint, `tsc`, Vite build, Android Expo export, real FFmpeg/FFprobe + HLS tests, Vitest, Browser UI check |
| **Phase 3** | Watch parties, Socket.IO sync engine, friends, persistent real-time messaging | Completed | ESLint, `tsc`, Vite build, Android Expo export, Socket.IO multi-client sync & integration tests, Vitest, Browser UI check |
| **Phase 4** | WebRTC voice channels & 1:1/group calls, notifications & push tokens, public/scheduled rooms, `/host-relay` remote streaming | Completed | ESLint, `tsc`, Vite build, Android Expo export, Phase 4 WebRTC/relay/notification tests, Vitest, Browser Desktop & Mobile viewport inspection |
| **Phase 5** | Python FastAPI AI service (Faster-Whisper, translation, recommendations, RAG, semantic search, moderation) | Completed | Python `pytest`, ESLint, `tsc`, Vite build, Android Expo export, Phase 5 AI & Watch Party participant tests |
| **Phase 6** | Security audit, Web/Mobile performance tuning, E2E disconnect recovery & live-stack smoke suite, Docker/Nginx/coturn, CI/CD, final docs | Completed | Security headers/CORS/redaction/traversal/reconnect tests, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `vite build`, Python `pytest`, Browser Desktop & Mobile verification |

---

## Architectural Decisions Log (ADR)

1. **ADR-001 — Monorepo via `pnpm` Workspaces + `node-linker=hoisted`:** Deterministic dependency resolution across `apps/*`, `services/*`, and `packages/*`, configured with `node-linker=hoisted` and `manage-package-manager-versions=false` in `.npmrc`.
2. **ADR-002 — Password Hashing with `@node-rs/argon2`:** Prebuilt N-API Argon2id binaries run natively on Node 24 Windows without Visual Studio C++ Build Tools.
3. **ADR-003 — Dual-Mode Token Transport (Web Cookies + Mobile SecureStore):** Web clients use in-memory access tokens + `HttpOnly; SameSite=Lax` refresh cookies (`Origin`-verified against CSRF); mobile clients store rotated refresh tokens in `expo-secure-store`.
4. **ADR-004 — Stock PostgreSQL 17 Portability + Gated `pgvector` Extension:** Core Prisma migrations run on stock Windows PostgreSQL 17 as well as Docker `pgvector/pgvector:pg17`, with runtime vector extension detection (`isPgvectorAvailable`).
5. **ADR-005 — Graceful Optional Integrations:** Redis, Google OAuth, OpenAI/Gemini LLM keys, TURN credentials, SMTP, and Expo Push degrade cleanly without crashing API startup when omitted.
6. **ADR-006 — Node-Only Subpath `@flickfusion/config/ffmpeg`:** Shared FFprobe/FFmpeg/HTTP-Range helpers live behind a Node-only subpath export so browser and React Native bundles stay free of `node:*` imports.
7. **ADR-007 — Explicit-Folder LAN Streaming & Host-Token Verification:** `apps/media-host` never exposes files outside explicitly authorized folders, enforces path containment (`isPathInsideAuthorizedFolders`), requires signed short-lived tokens for `/stream`, `/hls`, and `/subtitles`, and supports abort-safe file descriptor cleanup.
8. **ADR-008 — Server-Authoritative Watch Party Sync & Room-Scoped AI/Media Access:** Socket.IO authenticates JWT + active session, enforces host control and `EventDeduplicator`, tracks monotonic sequence + `serverTimeMs`, and scopes active participant access (`hasActiveWatchPartyAccess`) across `/rooms/:id/stream`, AI Assistant, Semantic Search, and subtitles.
9. **ADR-009 — Outbound `/host-relay` Byte-Range Tunnel & Safe Expo Go Guards:** Windows `media-host` initiates outbound `/host-relay` connections so `/api/stream/relay/:sourceId` streams `<= 1 MB` ranges remotely without exposing inbound router ports. Mobile safely guards `react-native-webrtc` and Expo Push in Expo Go while enabling full native WebRTC audio in EAS Dev Builds (`apps/mobile/eas.json`).
10. **ADR-010 — Python 3.12 (`uv`) AI Microservice & Spoiler-Bounded RAG:** `services/ai-service` isolates Faster-Whisper, scikit-learn recommendations, 384-dim semantic search, translation, and spoiler-bounded Q&A (`startSec <= currentPositionSec`).
11. **ADR-011 — Phase 6 Production Edge, Route Code Splitting & Mobile Virtualization:** Vite code-splits heavy player/room routes (`React.lazy` + vendor `hls` chunk), Mobile virtualizes media libraries and chat threads with `FlatList`, Nginx configures range pass-through + WebSocket upgrades (`infrastructure/nginx/nginx.conf`), API strips query tokens from request logs and shields `/api/stream/` with dedicated high-throughput rate limiting.

---

## Known Limitations & Environment Notes

- **Expo Go vs Custom EAS Dev Client:** Expo Go supports authentication, media library browsing, laptop pairing (pairing code, QR JSON, manual IP), HLS/Range/relay video playback, real-time Watch Party sync, live messaging, subtitles, Movie Assistant, and Scene Search. Live two-way microphone WebRTC audio (`react-native-webrtc`), native camera QR scanning (`expo-camera`), and remote Android push tokens require an EAS Development Client build (`eas build --profile development --platform android`).
- **GPU Acceleration & Paid LLM Keys:** `services/ai-service` defaults to CPU Faster-Whisper (`WHISPER_DEVICE=cpu`) and extractive/TF-IDF fallbacks; set `GEMINI_API_KEY` or `OPENAI_API_KEY` for LLM translation and conversational synthesis, and optionally `WHISPER_DEVICE=cuda` on NVIDIA GPU hosts.
- **Docker Production Builds on Windows Local Setups:** Default `docker compose up -d` starts only `postgres` and `redis`; full containerized production services run via `docker compose --profile production up -d --build` (and `--profile turn` for `coturn`), with TLS termination handled in front of Nginx (`infrastructure/nginx/README.md`).
