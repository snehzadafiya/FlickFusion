export type UserRole = 'USER' | 'MODERATOR' | 'ADMIN';

export type PresenceStatus = 'ONLINE' | 'AWAY' | 'DO_NOT_DISTURB' | 'OFFLINE';

export type ProfileVisibility = 'PUBLIC' | 'FRIENDS_ONLY' | 'PRIVATE';

export type DevicePlatform = 'WEB' | 'ANDROID' | 'IOS' | 'WINDOWS_HOST' | 'OTHER';

export type MediaType = 'MOVIE' | 'EPISODE' | 'CLIP' | 'OTHER';

export type MediaSourceType = 'UPLOADED' | 'LOCAL_HOST' | 'RELAY_STREAM' | 'SAMPLE_DEMO';

export type TranscodeStatus = 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';

export type SubtitleFormat = 'SRT' | 'VTT';

export type SubtitleSource = 'UPLOADED' | 'AI_GENERATED' | 'AI_TRANSLATED';

export interface UserProfileDto {
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  presenceStatus: PresenceStatus;
  lastSeenAt: string | null;
}

export interface UserPreferenceDto {
  profileVisibility: ProfileVisibility;
  showWatchHistory: boolean;
  showOnlineStatus: boolean;
  allowFriendRequests: boolean;
  emailNotifications: boolean;
  pushNotifications: boolean;
  preferredSubtitleLang: string;
  autoplayNext: boolean;
}

export interface AuthUserDto {
  id: string;
  email: string;
  username: string;
  role: UserRole;
  emailVerified: boolean;
  hasPassword: boolean;
  googleConnected: boolean;
  createdAt: string;
  profile: UserProfileDto;
  preferences: UserPreferenceDto;
}

export interface PublicUserProfileDto {
  id: string;
  username: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  presenceStatus: PresenceStatus | 'HIDDEN';
  profileVisibility: ProfileVisibility;
  isRestricted: boolean;
  createdAt: string;
}

export interface AuthTokensDto {
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds: number;
}

export interface AuthSessionResponseDto {
  user: AuthUserDto;
  tokens: AuthTokensDto;
  sessionId: string;
  devEmailVerificationToken?: string;
}

export interface SessionDeviceDto {
  id: string;
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
  userAgent: string | null;
  ipAddress: string | null;
  lastActiveAt: string;
  expiresAt: string;
  createdAt: string;
  isCurrent: boolean;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: {
    page?: number;
    pageSize?: number;
    total?: number;
    totalPages?: number;
  };
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]>;
  };
}

export interface HealthStatusDto {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
  dependencies: {
    database: 'connected' | 'disconnected';
    redis: 'connected' | 'degraded' | 'not_configured';
    googleOAuth: 'configured' | 'not_configured';
    aiService: 'configured' | 'not_configured';
  };
}

export interface MediaSourceDto {
  id: string;
  hostId: string | null;
  sourceType: MediaSourceType;
  filePathOrKey: string;
  hlsManifestPath: string | null;
  mimeType: string | null;
  containerFormat: string | null;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  bitrateKbps: number | null;
  fileSizeBytes: string | null;
  transcodeStatus: TranscodeStatus;
}

export interface MediaMetadataDto {
  genres: string[];
  castNames: string[];
  director: string | null;
  language: string | null;
  contentRating: string | null;
  synopsis: string | null;
  tags: string[];
}

export interface SubtitleDto {
  id: string;
  mediaId: string;
  language: string;
  label: string;
  format: SubtitleFormat;
  source: SubtitleSource;
  fileUrl: string;
  isDefault: boolean;
  createdAt: string;
}

export interface MediaWatchProgressDto {
  positionSec: number;
  durationSec: number;
  completed: boolean;
  lastWatched: string;
}

export interface MediaItemDto {
  id: string;
  ownerId: string;
  title: string;
  description: string | null;
  mediaType: MediaType;
  thumbnailUrl: string | null;
  backdropUrl: string | null;
  durationSec: number;
  releaseYear: number | null;
  isPrivate: boolean;
  isSampleDemo: boolean;
  isFavourite: boolean;
  watchProgress: MediaWatchProgressDto | null;
  metadata: MediaMetadataDto | null;
  sources: MediaSourceDto[];
  subtitles: SubtitleDto[];
  createdAt: string;
  updatedAt: string;
}

export interface CollectionDto {
  id: string;
  name: string;
  description: string | null;
  coverUrl: string | null;
  itemCount: number;
  items: MediaItemDto[];
  createdAt: string;
  updatedAt: string;
}

export interface PlaylistItemDto {
  id: string;
  position: number;
  addedAt: string;
  media: MediaItemDto;
}

export interface PlaylistDto {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  itemCount: number;
  items: PlaylistItemDto[];
  createdAt: string;
  updatedAt: string;
}

export interface WatchHistoryEntryDto {
  id: string;
  positionSec: number;
  durationSec: number;
  completed: boolean;
  lastWatched: string;
  media: MediaItemDto;
}

export interface MediaHostDto {
  id: string;
  hostName: string;
  localIp: string | null;
  port: number | null;
  isOnline: boolean;
  lastHeartbeat: string | null;
  sharedFolders: string[];
  activeConnectionCount: number;
  createdAt: string;
}

export interface MediaHostConnectionDto {
  id: string;
  hostId: string;
  userId: string;
  deviceName: string;
  platform: DevicePlatform;
  clientIp: string | null;
  pairedAt: string;
  lastSeenAt: string;
  revokedAt: string | null;
}

export interface PairingCodeResponseDto {
  hostId: string;
  hostName: string;
  pairingCode: string;
  expiresAt: string;
  localIp: string | null;
  port: number | null;
  qrPayload: string;
}

export interface PairedHostAccessDto {
  host: MediaHostDto;
  connection: MediaHostConnectionDto;
  hostBaseUrl: string;
  hostAccessToken: string;
}

export interface StreamQualityOptionDto {
  label: string;
  height: number | null;
  streamUrl: string;
  streamType: 'range' | 'hls';
}

export interface StreamAccessDto {
  mediaId: string;
  sourceId: string;
  sourceType: MediaSourceType;
  streamType: 'range' | 'hls';
  streamUrl: string;
  hlsMasterUrl: string | null;
  fallbackRangeUrl: string | null;
  remoteRelayUrl?: string | null;
  remoteRelayAvailable?: boolean;
  qualityOptions?: StreamQualityOptionDto[];
  thumbnailUrl: string | null;
  subtitles: SubtitleDto[];
  expiresAt: string;
  transcodeStatus: TranscodeStatus;
  hostOnline: boolean;
}

export interface HomeFeedDto {
  continueWatching: WatchHistoryEntryDto[];
  recentlyAdded: MediaItemDto[];
  libraryPreview: MediaItemDto[];
  sampleItems: MediaItemDto[];
  friendActivity?: FriendActivityItemDto[];
  activeRooms?: WatchRoomDto[];
  upcomingRooms?: WatchRoomDto[];
  recommended?: RecommendationItemDto[];
}

export type FriendRequestStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';

export type ConversationType = 'DIRECT' | 'GROUP' | 'WATCH_ROOM';

export type MessageType = 'TEXT' | 'IMAGE' | 'EMOJI' | 'SYSTEM';

export type RoomVisibility = 'PRIVATE' | 'PUBLIC';

export type RoomStatus = 'SCHEDULED' | 'ACTIVE' | 'ENDED';

export type RoomParticipantRole = 'HOST' | 'MODERATOR' | 'PARTICIPANT';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';

export type ReportTargetType = 'USER' | 'MESSAGE' | 'WATCH_ROOM' | 'MEDIA';

export type ReportStatus = 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED' | 'DISMISSED' | 'APPEALED';

export type AIJobType =
  | 'TRANSCRIBE_SUBTITLES'
  | 'TRANSLATE_SUBTITLES'
  | 'GENERATE_EMBEDDINGS'
  | 'RECOMMENDATIONS_REFRESH'
  | 'CHAT_MODERATION';

export type AIJobStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface CompactUserDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  presenceStatus: PresenceStatus;
}

export interface FriendSummaryDto extends CompactUserDto {
  bio: string | null;
  friendsSince: string;
  lastSeenAt: string | null;
}

export interface FriendRequestDto {
  id: string;
  senderId: string;
  receiverId: string;
  status: FriendRequestStatus;
  createdAt: string;
  sender: CompactUserDto;
  receiver: CompactUserDto;
}

export interface UserSearchResultDto extends CompactUserDto {
  isFriend: boolean;
  incomingRequestId: string | null;
  outgoingRequestId: string | null;
  isBlocked: boolean;
}

export interface BlockedUserDto {
  id: string;
  blockedUserId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  reason: string | null;
  createdAt: string;
}

export interface FriendActivityItemDto {
  friend: CompactUserDto;
  media: {
    id: string;
    title: string;
    thumbnailUrl: string | null;
    durationSec: number;
  };
  positionSec: number;
  lastWatched: string;
}

export interface MessageReactionDto {
  id: string;
  emoji: string;
  userId: string;
  username: string;
}

export interface MessageReplySummaryDto {
  id: string;
  senderId: string;
  senderUsername: string;
  content: string;
  type: MessageType;
  deletedAt: string | null;
}

export interface MessageReceiptDto {
  userId: string;
  deliveredAt: string | null;
  readAt: string | null;
}

export interface MessageDto {
  id: string;
  conversationId: string;
  senderId: string;
  sender: CompactUserDto;
  type: MessageType;
  content: string;
  attachmentUrl: string | null;
  replyToId: string | null;
  replyTo: MessageReplySummaryDto | null;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  reactions: MessageReactionDto[];
  receipts: MessageReceiptDto[];
}

export interface ConversationMemberDto extends CompactUserDto {
  userId: string;
  memberId: string;
  isAdmin: boolean;
  lastReadAt: string | null;
  joinedAt: string;
}

export interface ConversationDto {
  id: string;
  type: ConversationType;
  title: string | null;
  watchRoomId: string | null;
  members: ConversationMemberDto[];
  lastMessage: MessageDto | null;
  unreadCount: number;
  updatedAt: string;
}

export interface RoomPlaybackStateDto {
  isPlaying: boolean;
  positionSec: number;
  playbackRate: number;
  sequence: number;
  updatedById: string | null;
  serverTimeMs: number;
  updatedAt: string;
}

export interface RoomParticipantDto extends CompactUserDto {
  id: string;
  userId: string;
  role: RoomParticipantRole;
  isMuted: boolean;
  joinedAt: string;
}

export interface RoomInvitationDto {
  id: string;
  roomId: string;
  roomName: string;
  inviteCode: string;
  inviter: CompactUserDto;
  inviteeId: string;
  status: InvitationStatus;
  createdAt: string;
}

export interface WatchRoomDto {
  id: string;
  hostId: string;
  mediaId: string | null;
  media: MediaItemDto | null;
  name: string;
  description: string | null;
  visibility: RoomVisibility;
  status: RoomStatus;
  inviteCode: string;
  hasPassword: boolean;
  maxParticipants: number;
  scheduledFor: string | null;
  endedAt: string | null;
  createdAt: string;
  conversationId: string | null;
  participants: RoomParticipantDto[];
  playbackState: RoomPlaybackStateDto | null;
}

export interface RoomSocketSyncPayload {
  roomId: string;
  isPlaying: boolean;
  positionSec: number;
  playbackRate: number;
  sequence: number;
  serverTimeMs: number;
  updatedById: string | null;
  mediaId: string | null;
  eventId?: string;
}

export interface SampleHomePreviewItem {
  id: string;
  title: string;
  subtitle: string;
  category:
    | 'featured'
    | 'continue_watching'
    | 'recently_added'
    | 'recommended'
    | 'friend_activity'
    | 'active_party'
    | 'upcoming_party';
  durationLabel?: string;
  progressPercent?: number;
  genre?: string;
  participantCount?: number;
  scheduledFor?: string;
  isSamplePreview: true;
  phaseNote: string;
}

export type NotificationType =
  | 'MESSAGE'
  | 'FRIEND_REQUEST'
  | 'FRIEND_ACCEPTED'
  | 'ROOM_INVITATION'
  | 'ROOM_REMINDER'
  | 'MISSED_CALL'
  | 'MEDIA_READY'
  | 'SUBTITLE_READY'
  | 'SYSTEM';

export interface NotificationDto {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  payload: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

export type CallType = 'DIRECT_VOICE' | 'GROUP_VOICE' | 'ROOM_VOICE';

export type CallStatus = 'RINGING' | 'ACTIVE' | 'ENDED' | 'MISSED' | 'DECLINED';

export interface IceServerDto {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceConfigDto {
  iceServers: IceServerDto[];
  turnConfigured: boolean;
  architectureMode: 'mesh-p2p' | 'sfu-ready';
  sfuRecommendedThreshold: number;
  recommendedSfu: string;
}

export interface VoiceParticipantStateDto {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isMuted: boolean;
  isSpeaking: boolean;
  joinedAt: string;
}

export interface CallSessionDto {
  id: string;
  initiatorId: string;
  initiator: CompactUserDto;
  watchRoomId: string | null;
  conversationId: string | null;
  callType: CallType;
  status: CallStatus;
  participantIds: string[];
  startedAt: string;
  endedAt: string | null;
}

export interface AIJobDto {
  id: string;
  userId: string;
  mediaId: string | null;
  jobType: AIJobType;
  status: AIJobStatus;
  progressPct: number;
  resultData: Record<string, unknown> | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecommendationItemDto {
  media: MediaItemDto;
  score: number;
  reason: string;
  strategy: 'content-tfidf' | 'hybrid-collaborative' | 'cold-start';
}

export interface RecommendationResponseDto {
  items: RecommendationItemDto[];
  strategy: string;
  aiServiceUsed: boolean;
}

export interface AiServiceStatusDto {
  aiServiceOnline: boolean;
  whisperModel: string;
  whisperDevice: string;
  llmConfigured: boolean;
  llmProvider: 'gemini' | 'openai' | 'local-fallback';
  pgvectorEnabled: boolean;
}

export interface SemanticSceneHitDto {
  mediaId: string;
  mediaTitle: string;
  thumbnailUrl: string | null;
  chunkIndex: number;
  startSec: number;
  endSec: number;
  text: string;
  score: number;
}

export interface AiAssistantResponseDto {
  answer: string;
  cutoffSec: number;
  spoilerProtected: true;
  citations: Array<{ startSec: number; endSec: number; text: string }>;
  provider: string;
  insufficientContext: boolean;
}

export interface ChatModerationResultDto {
  flagged: boolean;
  severity: 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH';
  categories: string[];
  confidence: number;
  explanation: string;
  recommendation: 'ALLOW' | 'WARN' | 'FLAG_FOR_REVIEW';
}

export interface ModerationReportDto {
  id: string;
  reporterId: string;
  targetUserId: string | null;
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  details: string | null;
  status: ReportStatus;
  appealNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export const SOCKET_EVENTS = {
  ROOM_CREATE: 'room:create',
  ROOM_JOIN: 'room:join',
  ROOM_LEAVE: 'room:leave',
  ROOM_STATE: 'room:state',
  ROOM_UPDATED: 'room:updated',
  ROOM_CLOSED: 'room:closed',
  ROOM_KICKED: 'room:kicked',
  ROOM_REACTION: 'room:reaction',
  ROOM_REMINDER: 'room:reminder',
  ROOM_PARTICIPANT_JOINED: 'room:participant_joined',
  ROOM_PARTICIPANT_LEFT: 'room:participant_left',
  VIDEO_PLAY: 'video:play',
  VIDEO_PAUSE: 'video:pause',
  VIDEO_SEEK: 'video:seek',
  VIDEO_SYNC: 'video:sync',
  VIDEO_RATE: 'video:rate',
  VIDEO_CHANGE: 'video:change',
  TIME_PING: 'time:ping',
  CHAT_MESSAGE: 'chat:message',
  CHAT_EDITED: 'chat:edited',
  CHAT_DELETED: 'chat:deleted',
  CHAT_TYPING: 'chat:typing',
  CHAT_REACTION: 'chat:reaction',
  CHAT_READ: 'chat:read',
  USER_ONLINE: 'user:online',
  USER_OFFLINE: 'user:offline',
  CALL_INVITE: 'call:invite',
  CALL_ACCEPT: 'call:accept',
  CALL_DECLINE: 'call:decline',
  CALL_OFFER: 'call:offer',
  CALL_ANSWER: 'call:answer',
  CALL_ICE_CANDIDATE: 'call:ice_candidate',
  CALL_END: 'call:end',
  CALL_STATE: 'call:state',
  VOICE_JOIN: 'voice:join',
  VOICE_LEAVE: 'voice:leave',
  VOICE_MUTE: 'voice:mute',
  VOICE_SPEAKING: 'voice:speaking',
  VOICE_PARTICIPANTS: 'voice:participants',
  NOTIFICATION_NEW: 'notification:new',
} as const;
