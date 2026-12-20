# FlickFusion — WebRTC Voice, Remote Streaming Relay & Bandwidth Guide

## 1. Secure Remote Streaming Architecture

FlickFusion supports two distinct network paths for streaming personal videos from your Windows laptop (`apps/media-host`) to web and mobile viewers without ever opening arbitrary firewall ports on your home router:

1. **Direct Local Wi-Fi LAN Streaming (`Auto` / `LAN Direct`):**
   - Mobile or Web fetches `GET /api/stream/:mediaId/access` (or `GET /api/rooms/:id/stream`), receiving a short-lived signed stream token and direct `http://<laptop-lan-ip>:4747/stream/:sourceId?token=...` (or `/hls/:sourceId/master.m3u8`).
   - Zero media bytes traverse the cloud or API server; `apps/media-host` validates the token and streams `206 Partial Content` slices straight from authorized folders.

2. **Authenticated Outbound Relay Tunnel (`Remote Relay`):**
   - When viewers are outside the home Wi-Fi network, the laptop `apps/media-host` connects **outbound** to the API `/host-relay` Socket.IO namespace using `(hostId, hostSecret)` hashed against `MediaHost.hostSecretHash`.
   - Remote viewers request `GET /api/stream/relay/:sourceId?token=...` (`Range: bytes=...`).
   - `services/api` authorizes the viewer token, splits requests into bounded `<= 1 MB` chunks, forwards byte-range reads over `host:stream_range` to `apps/media-host`, verifies the requested file resolves strictly inside authorized shared folders, and responds with HTTP `206 Partial Content`.
   - Set `REMOTE_RELAY_ENABLED=true` (default `true`) on `services/api` to enable relay access.

---

## 2. Bandwidth & Hosting Requirements

| Streaming Mode | Viewer Bandwidth (1080p H.264) | Host Upload Bandwidth | API Relay / Cloud Egress | Recommended Setup |
| --- | --- | --- | --- | --- |
| **Direct Wi-Fi LAN** | ~3–6 Mbps | ~3–6 Mbps per LAN viewer (Wi-Fi only) | **0 Mbps** | Windows laptop on 5 GHz Wi-Fi or Ethernet |
| **Remote Relay (`/host-relay`)** | ~3–6 Mbps | ~3–6 Mbps per remote viewer | 1x inbound + 1x outbound (~6–12 Mbps total per viewer) | Fast home fiber upload + hosted API node with WebSockets |
| **Uploaded Media / Adaptive HLS** | 1–6 Mbps adaptive | 0 Mbps after initial upload | 1x viewer bitrate | Best for > 3 simultaneous remote viewers |

> **Important Sizing Guidance:** For remote watch parties with 4+ outside viewers, upload videos via **Upload Video** so `services/media-worker` generates HLS variants rather than streaming 4 parallel uncompressed relay feeds over your home internet uplink.

---

## 3. WebRTC Voice & STUN/TURN Configuration

1. **P2P Mesh & SFU Upgrade Path:**
   - 1:1 Direct Voice (`DIRECT_VOICE`), Group Voice (`GROUP_VOICE`), and Watch Party Voice (`ROOM_VOICE`) use mesh `RTCPeerConnection` audio streams for up to 6 active peers (`sfuRecommendedThreshold: 6`).
   - Signaling travels exclusively over authenticated Socket.IO (`call:invite`, `call:accept`, `call:decline`, `call:offer`, `call:answer`, `call:ice_candidate`, `call:end`, `voice:join`, `voice:leave`, `voice:mute`, `voice:speaking`).
   - `ICEConfig` from `GET /api/calls/ice-config` advertises `architectureMode` (`mesh-p2p` / `sfu-ready`) and `recommendedSfu: "livekit-or-mediasoup"` so rooms scaling beyond 6 voice speakers can transition to LiveKit or mediasoup without altering room authorization rules.

2. **STUN / TURN Variables (`.env`):**
   - `STUN_SERVER_URL="stun:stun.l.google.com:19302"`
   - `TURN_SERVER_URL="turn:turn.example.com:3478"` (leave blank if running on LAN/open NAT)
   - `TURN_USERNAME` and `TURN_CREDENTIAL` for coturn or managed TURN relay when peers sit behind symmetric NAT / cellular CGNAT.

---

## 4. Android Custom Development Build (WebRTC + Expo Push)

Expo Go supports FlickFusion Phases 1–4 UI, Socket.IO watch parties, media streaming, and signaling overlays safely (runtime guards prevent importing native `WebRTCModule` inside Expo Go). To enable **live Android native microphone audio** and **Expo Push Notifications**:

1. Configure `apps/mobile/eas.json` (`development` profile with `"developmentClient": true`) and `apps/mobile/app.json` (already includes `@config-plugins/react-native-webrtc`, `expo-notifications`, and `RECORD_AUDIO` / `MODIFY_AUDIO_SETTINGS` permissions).
2. Set `EXPO_PROJECT_ID` / `EXPO_PUBLIC_EXPO_PROJECT_ID` in `.env` / EAS config.
3. Build and install the Android development APK:
   ```powershell
   cd apps/mobile
   eas build --profile development --platform android
   ```
4. Launch the dev bundler with:
   ```powershell
   pnpm --filter @flickfusion/mobile start:dev
   ```
