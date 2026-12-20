# FlickFusion Automated Test Suites

FlickFusion combines unit, API/Socket.IO integration, Python FastAPI AI tests, frontend smoke tests, and a live-stack end-to-end verification script.

## 1. Offline / CI Automated Suites (`pnpm test` + `pytest`)

| Scope | Location | Covered Scenarios |
| --- | --- | --- |
| **Shared Validation** | `packages/validation/src/__tests__/validation.test.ts` | Zod schema enforcement across auth, media, AI, and social inputs |
| **Crypto & Security** | `services/api/src/__tests__/crypto.test.ts` | Argon2id password hashing, JWT signing/verification |
| **Auth, RBAC & Privacy** | `services/api/src/__tests__/auth-and-security.test.ts` | Register/login, refresh rotation & replay revocation, email reset, avatar magic-bytes, export, deletion |
| **Media & Cross-Device Streaming** | `services/api/src/__tests__/media-and-streaming.test.ts` | Uploads, SRT→VTT conversion, HTTP 206 Range, Windows Media Host pairing & token verify |
| **FFmpeg & Media Worker** | `services/media-worker/src/__tests__/worker.test.ts` | Real FFprobe metadata, JPEG thumbnail extraction, HLS segmentation |
| **Desktop Media Host** | `apps/media-host/src/__tests__/media-host.test.ts` | Authorized-folder traversal prevention & LAN auth enforcement |
| **Watch Parties & Messaging** | `services/api/src/__tests__/phase3-rooms-and-messaging.test.ts` | Friend requests, DM isolation, Socket.IO host-authoritative sync, duplicate event guard, room end cleanup |
| **Voice, Notifications & Relay** | `services/api/src/__tests__/phase4-voice-notifications-remote.test.ts` | WebRTC call signaling, scheduled/public rooms, outbound `/host-relay` streaming, push prefs |
| **AI Service & Integrations** | `services/api/src/__tests__/phase5-ai-and-recommendations.test.ts` + `services/ai-service/tests/test_ai_service.py` | Recommendations, Faster-Whisper audio decoding, spoiler-safe assistant, Watch Party AI access, moderation appeals |
| **Phase 6 Security & E2E Recovery** | `services/api/src/__tests__/phase6-security-performance-e2e.test.ts` | Helmet/CORS headers, Pino secret redaction, path traversal rejection, HLS/Range caching, Socket.IO disconnect recovery |
| **Web & Mobile Smoke Tests** | `apps/web/src/__tests__/web-app.test.tsx` + `apps/mobile/src/__tests__/mobile-smoke.test.ts` | App routes, lazy loading, responsive nav, AI Studio drawer, Expo config sanity |

Run all JavaScript/TypeScript + Python tests:

```powershell
pnpm lint
pnpm typecheck
pnpm test
uv --directory services/ai-service run pytest -v
```

## 2. Live-Stack End-to-End Smoke Suite (`tests/live-stack-smoke.mjs`)

Run against active local services (`dev:api`, `dev:web`, `dev:ai`) or Docker Compose stack:

```powershell
pnpm test:smoke
```

This creates two temporary users, adds them as friends, creates and joins a private watch party via invite code, sends a persistent chat message, asserts unauthenticated isolation (`401`), verifies OpenAPI (`/api-docs.json`), and deletes both temporary users cleanly.
