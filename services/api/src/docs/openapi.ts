export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'FlickFusion API',
    version: '0.1.0',
    description:
      'REST API for FlickFusion — Watch Together. Stay Connected. Phase 1 covers authentication, profiles, privacy settings, device/session management, data export, and health diagnostics.',
  },
  servers: [{ url: 'http://localhost:4000', description: 'Local development server' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  paths: {
    '/api/health': {
      get: {
        tags: ['Health'],
        summary: 'Get API, PostgreSQL, Redis, and optional integration status',
        responses: { 200: { description: 'Healthy status response' } },
      },
    },
    '/api/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register a new FlickFusion user account with Argon2id password hashing',
        responses: {
          201: { description: 'User created with active session and verification token' },
          409: { description: 'Email or username already exists' },
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Authenticate with email or username and password',
        responses: {
          200: { description: 'Authenticated session tokens' },
          401: { description: 'Invalid credentials' },
        },
      },
    },
    '/api/auth/google': {
      post: {
        tags: ['Auth'],
        summary: 'Authenticate or link account with a verified Google ID token',
        responses: {
          200: { description: 'Authenticated session tokens' },
          503: { description: 'Google OAuth not configured' },
        },
      },
    },
    '/api/auth/verify-email': {
      post: {
        tags: ['Auth'],
        summary: 'Verify user email with verification token',
        responses: { 200: { description: 'Email marked verified' } },
      },
    },
    '/api/auth/forgot-password': {
      post: {
        tags: ['Auth'],
        summary: 'Request a password reset token',
        responses: { 200: { description: 'Reset instructions processed' } },
      },
    },
    '/api/auth/reset-password': {
      post: {
        tags: ['Auth'],
        summary: 'Reset password using a valid reset token and revoke active sessions',
        responses: { 200: { description: 'Password updated' } },
      },
    },
    '/api/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate refresh token and issue a fresh access token',
        responses: { 200: { description: 'Rotated access and refresh tokens' } },
      },
    },
    '/api/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke current session and clear web refresh cookie',
        responses: { 200: { description: 'Logged out' } },
      },
    },
    '/api/auth/logout-all': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke all active sessions for the authenticated user',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'All sessions revoked' } },
      },
    },
    '/api/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Fetch current authenticated user profile, preferences, and session ID',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Authenticated user payload' } },
      },
    },
    '/api/users/me/profile': {
      get: {
        tags: ['Users'],
        summary: 'Get authenticated user profile',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'User profile' } },
      },
      patch: {
        tags: ['Users'],
        summary: 'Update username, display name, or biography',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Updated profile' } },
      },
    },
    '/api/users/me/status': {
      patch: {
        tags: ['Users'],
        summary: 'Update online/away/DND/offline presence status',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Updated presence status' } },
      },
    },
    '/api/users/me/avatar': {
      post: {
        tags: ['Users'],
        summary: 'Upload profile picture (JPEG, PNG, WebP up to 5 MB)',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Avatar uploaded' } },
      },
    },
    '/api/users/me/export': {
      get: {
        tags: ['Users'],
        summary: 'Export personal account data as JSON',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Personal data JSON payload' } },
      },
    },
    '/api/users/me': {
      delete: {
        tags: ['Users'],
        summary: 'Permanently delete user account after verification',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Account deleted' } },
      },
    },
    '/api/users/{username}': {
      get: {
        tags: ['Users'],
        summary: 'View user public or friend-scoped profile respecting privacy settings',
        parameters: [
          {
            name: 'username',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: { 200: { description: 'Public profile response' } },
      },
    },
    '/api/devices': {
      get: {
        tags: ['Devices'],
        summary: 'List active sessions and connected devices for current user',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Active sessions list' } },
      },
    },
    '/api/devices/{sessionId}': {
      delete: {
        tags: ['Devices'],
        summary: 'Revoke a specific device session',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'sessionId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: { 200: { description: 'Session revoked' } },
      },
    },
    '/api/settings': {
      get: {
        tags: ['Settings'],
        summary: 'Retrieve privacy, notification, and playback settings',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Settings payload' } },
      },
      patch: {
        tags: ['Settings'],
        summary: 'Update privacy, notification, and playback settings',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Updated settings payload' } },
      },
    },
    '/api/media': {
      get: {
        tags: ['Media'],
        summary: 'List and filter authorized user media library',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Paginated media list' } },
      },
    },
    '/api/media/upload': {
      post: {
        tags: ['Media'],
        summary: 'Upload personal video file and queue FFprobe/FFmpeg processing',
        security: [{ bearerAuth: [] }],
        responses: { 201: { description: 'Media item created' } },
      },
    },
    '/api/media/hosts/pair': {
      post: {
        tags: ['MediaHosts'],
        summary: 'Pair a mobile/web client with a Windows Media Host using a pairing code',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Paired host access token and LAN URL' } },
      },
    },
    '/api/stream/{mediaId}/access': {
      get: {
        tags: ['Stream'],
        summary: 'Request a short-lived signed stream URL (HTTP Range or HLS)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'mediaId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Signed stream access details' } },
      },
    },
    '/api/subtitles/media/{mediaId}': {
      post: {
        tags: ['Subtitles'],
        summary: 'Upload SRT or WebVTT subtitle track for a media item',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'mediaId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 201: { description: 'Subtitle uploaded and normalized to WebVTT' } },
      },
    },
    '/api/friends': {
      get: {
        tags: ['Friends'],
        summary: 'List accepted friends with privacy-filtered presence status',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Friends list' } },
      },
    },
    '/api/friends/requests': {
      get: {
        tags: ['Friends'],
        summary: 'List incoming and outgoing pending friend requests',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Friend requests' } },
      },
      post: {
        tags: ['Friends'],
        summary: 'Send a friend request by targetUserId or username',
        security: [{ bearerAuth: [] }],
        responses: { 201: { description: 'Request created' } },
      },
    },
    '/api/conversations': {
      get: {
        tags: ['Conversations'],
        summary: 'List direct and group conversations for the authenticated user',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Conversations with unread counts' } },
      },
    },
    '/api/messages/conversation/{conversationId}': {
      get: {
        tags: ['Messages'],
        summary: 'Fetch paginated persistent messages in an authorized conversation',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'conversationId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Messages list' }, 403: { description: 'Forbidden' } },
      },
      post: {
        tags: ['Messages'],
        summary: 'Send a persistent message and broadcast via Socket.IO',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'conversationId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 201: { description: 'Message delivered' }, 403: { description: 'Forbidden' } },
      },
    },
    '/api/rooms': {
      get: {
        tags: ['WatchRooms'],
        summary: 'List active public, hosted, and invited watch party rooms',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Rooms list' } },
      },
      post: {
        tags: ['WatchRooms'],
        summary: 'Create a private or public synchronized watch party room',
        security: [{ bearerAuth: [] }],
        responses: { 201: { description: 'Watch room created' } },
      },
    },
    '/api/rooms/join-by-code': {
      post: {
        tags: ['WatchRooms'],
        summary: 'Join a watch party room using invite code and optional room password',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Joined watch room' }, 401: { description: 'Invalid password' } },
      },
    },
    '/api/rooms/{id}/stream': {
      get: {
        tags: ['WatchRooms'],
        summary: 'Issue signed playback stream access for active watch room participants',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Stream access payload' }, 403: { description: 'Not in room' } },
      },
    },
    '/api/rooms/public': {
      get: {
        tags: ['WatchRooms'],
        summary: 'List discoverable public watch parties',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Public watch rooms' } },
      },
    },
    '/api/rooms/upcoming': {
      get: {
        tags: ['WatchRooms'],
        summary: 'List upcoming scheduled watch parties',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Scheduled watch rooms' } },
      },
    },
    '/api/rooms/{id}/start': {
      post: {
        tags: ['WatchRooms'],
        summary: 'Start a scheduled watch party immediately and notify invitees',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Room activated' } },
      },
    },
    '/api/rooms/{id}/remind': {
      post: {
        tags: ['WatchRooms'],
        summary: 'Send watch party reminders to invited and participating friends',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Reminders sent' } },
      },
    },
    '/api/notifications': {
      get: {
        tags: ['Notifications'],
        summary: 'List user notifications with unread counter',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Notifications list' } },
      },
    },
    '/api/notifications/read-all': {
      post: {
        tags: ['Notifications'],
        summary: 'Mark all user notifications read',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Marked read' } },
      },
    },
    '/api/calls/ice-config': {
      get: {
        tags: ['VoiceCalls'],
        summary: 'Fetch WebRTC STUN/TURN ICE server configuration and SFU architecture hints',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'ICE server config' } },
      },
    },
    '/api/calls/start': {
      post: {
        tags: ['VoiceCalls'],
        summary: 'Initiate a 1:1, group, or watch-room WebRTC voice session',
        security: [{ bearerAuth: [] }],
        responses: { 201: { description: 'Call session started' } },
      },
    },
    '/api/stream/relay/{sourceId}': {
      get: {
        tags: ['Streaming'],
        summary: 'Authenticated HTTP Range remote streaming relay for uploaded media and connected Windows Media Hosts',
        parameters: [{ name: 'sourceId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 206: { description: 'Relayed partial video stream' }, 403: { description: 'Unauthorized' } },
      },
    },
    '/api/recommendations': {
      get: {
        tags: ['AI & Recommendations'],
        summary: 'Personalized movie & video recommendations (TF-IDF, collaborative filtering, cold-start)',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Ranked personalized recommendations' } },
      },
    },
    '/api/ai/status': {
      get: {
        tags: ['AI & Recommendations'],
        summary: 'Check Python AI service, Whisper model, LLM provider, and pgvector status',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'AI runtime capability status' } },
      },
    },
    '/api/ai/subtitles/generate': {
      post: {
        tags: ['AI & Recommendations'],
        summary: 'Start background Faster-Whisper transcription job for owned media',
        security: [{ bearerAuth: [] }],
        responses: { 202: { description: 'Queued transcription AIJob' } },
      },
    },
    '/api/ai/subtitles/translate': {
      post: {
        tags: ['AI & Recommendations'],
        summary: 'Translate an existing subtitle track preserving timestamps and formatting',
        security: [{ bearerAuth: [] }],
        responses: { 201: { description: 'Translated subtitle track and job summary' } },
      },
    },
    '/api/ai/assistant': {
      post: {
        tags: ['AI & Recommendations'],
        summary: 'Spoiler-protected AI movie assistant grounded strictly up to currentPositionSec',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Grounded spoiler-safe response and citations' } },
      },
    },
    '/api/ai/search': {
      post: {
        tags: ['AI & Recommendations'],
        summary: 'Semantic natural-language video search across authorized transcript chunks',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Matching scenes with timestamps' } },
      },
    },
    '/api/ai/moderate': {
      post: {
        tags: ['AI & Recommendations'],
        summary: 'Advisory AI chat moderation screening for spam, harassment, and suspicious links',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Advisory moderation score' } },
      },
    },
  },
} as const;
