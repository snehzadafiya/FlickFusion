# FlickFusion — Database Architecture (PostgreSQL + Prisma)

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    User ||--|| UserProfile : has
    User ||--|| UserPreference : has
    User ||--o{ Session : owns
    User ||--o{ Device : registers
    User ||--o{ MediaHost : operates
    User ||--o{ Media : owns
    User ||--o{ Collection : creates
    User ||--o{ Playlist : creates
    User ||--o{ WatchHistory : tracks
    User ||--o{ Favourite : marks
    User ||--o{ Rating : submits
    User ||--o{ Notification : receives

    Device ||--o{ Session : binds
    MediaHost ||--o{ MediaSource : serves
    Media ||--o{ MediaSource : backed_by
    Media ||--o| MediaMetadata : described_by
    Media ||--o{ Subtitle : has
    Media ||--o{ WatchHistory : recorded_in
    Media ||--o{ Favourite : in
    Media ||--o{ Rating : rated_in
    Media ||--o{ AIJob : processed_by
    Media ||--o{ TranscriptChunk : indexed_into

    Collection ||--o{ CollectionItem : contains
    Media ||--o{ CollectionItem : appears_in
    Playlist ||--o{ PlaylistItem : contains
    Media ||--o{ PlaylistItem : appears_in

    User ||--o{ FriendRequest : sends_or_receives
    User ||--o{ Friendship : connected_via
    User ||--o{ BlockedUser : blocks
    User ||--o{ Report : files

    Conversation ||--o{ ConversationMember : includes
    Conversation ||--o{ Message : contains
    Message ||--o{ MessageReaction : gets
    Message ||--o{ MessageReceipt : tracks
    WatchRoom ||--o| Conversation : hosts_chat

    WatchRoom ||--o{ RoomParticipant : seats
    WatchRoom ||--o{ RoomInvitation : sends
    WatchRoom ||--o| RoomPlaybackState : syncs
    WatchRoom ||--o{ CallSession : hosts
```

---

## 2. Core Normalized Models (35 Models)

All models live in `services/api/prisma/schema.prisma` with UUID primary keys, explicit foreign key relations, cascade/set-null delete rules, unique constraints, composite indexes for hot queries, and `createdAt`/`updatedAt` timestamps.

| Domain | Models | Key Constraints & Indexes |
| --- | --- | --- |
| **Identity & Security** | `User`, `UserProfile`, `UserPreference`, `Session`, `Device`, `AuthToken` | Unique `email`, `username`, `refreshTokenHash`; `AuthToken` stores hashed email-verify & password-reset tokens with `expiresAt` and `usedAt`. |
| **Media & Cross-Device** | `MediaHost`, `Media`, `MediaSource`, `MediaMetadata`, `Subtitle`, `Collection`, `CollectionItem`, `Playlist`, `PlaylistItem`, `WatchHistory`, `Favourite`, `Rating` | Unique `(userId, mediaId)` on `WatchHistory`, `Favourite`, `Rating`; unique `(collectionId, mediaId)`; unique `(playlistId, position)`. |
| **Social & Safety** | `Friendship`, `FriendRequest`, `BlockedUser`, `Report` | Ordered pair `(userAId, userBId)` unique on `Friendship`; unique `(senderId, receiverId)` on `FriendRequest`; unique `(blockerId, blockedId)` on `BlockedUser`. |
| **Messaging** | `Conversation`, `ConversationMember`, `Message`, `MessageReaction`, `MessageReceipt` | Composite index `(conversationId, createdAt DESC)` for cursor pagination; unique `(conversationId, userId)` on `ConversationMember`; unique `(messageId, userId, emoji)` on `MessageReaction`. |
| **Watch Parties & Calls** | `WatchRoom`, `RoomParticipant`, `RoomInvitation`, `RoomPlaybackState`, `CallSession` | Unique `inviteCode`; unique `(roomId, userId)` on `RoomParticipant`; 1:1 `RoomPlaybackState` keyed by `roomId`. |
| **Notifications & AI** | `Notification`, `AIJob`, `TranscriptChunk` | Index `(userId, readAt, createdAt DESC)` on `Notification`; `(mediaId, jobType, status)` on `AIJob`; `(mediaId, startSec)` + 384-dim vectors on `TranscriptChunk`. |

---

## 3. Caching & Vector Search Strategy

- **PostgreSQL 17:** System of record for accounts, sessions, media catalog, permissions, persistent messages, watch history, friendships, and AI job statuses.
- **pgvector (Phase 5):** Transcript chunk embeddings stored in a dedicated migration gated on `pgvector` availability (`vector(1536)` / `vector(384)` depending on embedding model), keeping Phase 1–4 runnable on stock Windows PostgreSQL 17 without blocking local development.
- **Redis 7:**
  - Ephemeral user online presence (`presence:user:<id>`)
  - Authoritative watch room clock & playback cache (`room:state:<roomId>`)
  - Rate-limiting & Socket.IO pub/sub adapter
  - Background media/AI job queues
