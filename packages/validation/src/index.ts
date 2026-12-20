import { z } from 'zod';

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number');

export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters')
  .max(24, 'Username must be at most 24 characters')
  .regex(
    /^[a-zA-Z][a-zA-Z0-9_]*$/,
    'Username must start with a letter and contain only letters, numbers, and underscores',
  )
  .transform((val) => val.toLowerCase());

export const devicePlatformSchema = z
  .enum(['WEB', 'ANDROID', 'IOS', 'WINDOWS_HOST', 'OTHER'])
  .default('WEB');

export const presenceStatusSchema = z.enum(['ONLINE', 'AWAY', 'DO_NOT_DISTURB', 'OFFLINE']);

export const profileVisibilitySchema = z.enum(['PUBLIC', 'FRIENDS_ONLY', 'PRIVATE']);

export const mediaTypeSchema = z.enum(['MOVIE', 'EPISODE', 'CLIP', 'OTHER']);

export const registerSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  username: usernameSchema,
  displayName: z
    .string()
    .trim()
    .min(2, 'Display name must be at least 2 characters')
    .max(50, 'Display name must be at most 50 characters'),
  password: passwordSchema,
  deviceName: z.string().trim().min(1).max(80).optional(),
  platform: devicePlatformSchema.optional(),
});

export const loginSchema = z.object({
  emailOrUsername: z.string().trim().min(3, 'Email or username is required').max(120),
  password: z.string().min(1, 'Password is required').max(128),
  deviceName: z.string().trim().min(1).max(80).optional(),
  platform: devicePlatformSchema.optional(),
});

export const googleAuthSchema = z.object({
  idToken: z.string().min(10, 'Google ID token is required'),
  deviceName: z.string().trim().min(1).max(80).optional(),
  platform: devicePlatformSchema.optional(),
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16, 'Verification token is invalid').max(256),
});

export const resendVerificationSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Reset token is invalid').max(256),
  newPassword: passwordSchema,
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(16).max(512).optional(),
});

export const updateProfileSchema = z
  .object({
    username: usernameSchema.optional(),
    displayName: z
      .string()
      .trim()
      .min(2, 'Display name must be at least 2 characters')
      .max(50, 'Display name must be at most 50 characters')
      .optional(),
    bio: z
      .string()
      .trim()
      .max(300, 'Bio cannot exceed 300 characters')
      .nullable()
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile field must be provided',
  });

export const updateStatusSchema = z.object({
  presenceStatus: presenceStatusSchema,
});

export const updateSettingsSchema = z
  .object({
    profileVisibility: profileVisibilitySchema.optional(),
    showWatchHistory: z.boolean().optional(),
    showOnlineStatus: z.boolean().optional(),
    allowFriendRequests: z.boolean().optional(),
    emailNotifications: z.boolean().optional(),
    pushNotifications: z.boolean().optional(),
    preferredSubtitleLang: z
      .string()
      .trim()
      .min(2)
      .max(10)
      .regex(/^[a-zA-Z-]+$/)
      .optional(),
    autoplayNext: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one setting field must be provided',
  });

export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(128).optional(),
  confirmationText: z.literal('DELETE', {
    errorMap: () => ({ message: 'Type DELETE to confirm account deletion' }),
  }),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

// Phase 2: Media Library, Streaming, Collections, Playlists & MediaHost Validation

export const mediaFilterQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  genre: z.string().trim().max(50).optional(),
  mediaType: mediaTypeSchema.optional(),
  minDurationSec: z.coerce.number().int().min(0).optional(),
  maxDurationSec: z.coerce.number().int().min(0).optional(),
  dateFrom: z.string().datetime().optional(),
  dateTo: z.string().datetime().optional(),
  favouriteOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
  includeSamples: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
});

export const updateMediaSchema = z
  .object({
    title: z.string().trim().min(1).max(180).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    mediaType: mediaTypeSchema.optional(),
    releaseYear: z.coerce.number().int().min(1888).max(2100).nullable().optional(),
    isPrivate: z.boolean().optional(),
    genres: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
    director: z.string().trim().max(100).nullable().optional(),
    language: z.string().trim().max(20).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one media field must be provided',
  });

export const updateWatchProgressSchema = z.object({
  positionSec: z.coerce.number().int().min(0),
  durationSec: z.coerce.number().int().min(0).optional(),
  completed: z.boolean().optional(),
});

export const createCollectionSchema = z.object({
  name: z.string().trim().min(1, 'Collection name is required').max(80),
  description: z.string().trim().max(300).optional(),
});

export const collectionMediaSchema = z.object({
  mediaId: z.string().uuid('Invalid media ID'),
});

export const createPlaylistSchema = z.object({
  name: z.string().trim().min(1, 'Playlist name is required').max(80),
  description: z.string().trim().max(300).optional(),
  isPublic: z.boolean().optional().default(false),
});

export const playlistMediaSchema = z.object({
  mediaId: z.string().uuid('Invalid media ID'),
});

export const registerMediaHostSchema = z.object({
  hostName: z.string().trim().min(2).max(80),
  localIp: z.string().trim().min(3).max(64),
  port: z.coerce.number().int().min(1024).max(65535),
  sharedFolders: z.array(z.string().trim().min(1).max(500)).max(50).default([]),
});

export const mediaHostHeartbeatSchema = z.object({
  localIp: z.string().trim().min(3).max(64).optional(),
  port: z.coerce.number().int().min(1024).max(65535).optional(),
  sharedFolders: z.array(z.string().trim().min(1).max(500)).max(50).optional(),
  isOnline: z.boolean().default(true),
});

export const indexHostMediaItemSchema = z.object({
  relativeKey: z.string().trim().min(1).max(500),
  title: z.string().trim().min(1).max(180),
  durationSec: z.coerce.number().int().min(0).default(0),
  mimeType: z.string().trim().max(100).optional(),
  containerFormat: z.string().trim().max(60).optional(),
  videoCodec: z.string().trim().max(60).optional(),
  audioCodec: z.string().trim().max(60).optional(),
  width: z.coerce.number().int().min(0).optional(),
  height: z.coerce.number().int().min(0).optional(),
  bitrateKbps: z.coerce.number().int().min(0).optional(),
  fileSizeBytes: z.coerce.number().int().min(0).optional(),
  genres: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  thumbnailUrl: z.string().trim().max(500).optional(),
  transcodeStatus: z.enum(['PENDING', 'PROCESSING', 'READY', 'FAILED']).default('READY'),
});

export const indexHostMediaBatchSchema = z.object({
  items: z.array(indexHostMediaItemSchema).max(500),
});

export const pairMediaHostSchema = z.object({
  pairingCode: z.string().trim().min(4).max(20),
  hostIp: z.string().trim().min(3).max(64).optional(),
  hostPort: z.coerce.number().int().min(1024).max(65535).optional(),
  deviceName: z.string().trim().min(1).max(80).default('Mobile Device'),
  platform: devicePlatformSchema.optional(),
});

export const uploadSubtitleMetaSchema = z.object({
  language: z
    .string()
    .trim()
    .min(2)
    .max(12)
    .regex(/^[a-zA-Z-]+$/, 'Invalid language code'),
  label: z.string().trim().min(1).max(60),
  isDefault: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

export const sendFriendRequestSchema = z.object({
  targetUserId: z.string().uuid('Invalid user ID').optional(),
  username: z.string().trim().min(2).max(32).optional(),
}).refine((v) => Boolean(v.targetUserId || v.username), {
  message: 'targetUserId or username is required',
});

export const blockUserSchema = z.object({
  targetUserId: z.string().uuid('Invalid user ID'),
  reason: z.string().trim().max(300).optional(),
});

export const reportContentSchema = z.object({
  targetUserId: z.string().uuid().optional(),
  targetType: z.enum(['USER', 'MESSAGE', 'WATCH_ROOM', 'MEDIA']),
  targetId: z.string().trim().min(1).max(120),
  reason: z.string().trim().min(3).max(160),
  details: z.string().trim().max(1000).optional(),
});

export const createDirectConversationSchema = z.object({
  recipientUserId: z.string().uuid('Invalid recipient user ID'),
});

export const createGroupConversationSchema = z.object({
  title: z.string().trim().min(1, 'Group title is required').max(80),
  memberIds: z.array(z.string().uuid()).min(1, 'Select at least one friend').max(50),
});

export const sendMessageSchema = z.object({
  type: z.enum(['TEXT', 'IMAGE', 'EMOJI']).default('TEXT'),
  content: z.string().trim().min(1, 'Message cannot be empty').max(4000),
  replyToId: z.string().uuid().optional(),
  attachmentUrl: z.string().trim().max(500).optional(),
});

export const editMessageSchema = z.object({
  content: z.string().trim().min(1, 'Message cannot be empty').max(4000),
});

export const messageReactionSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
});

export const messageListQuerySchema = z.object({
  before: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const messageSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(120),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

export const createWatchRoomSchema = z.object({
  name: z.string().trim().min(2, 'Room name must be at least 2 characters').max(80),
  description: z.string().trim().max(300).optional(),
  visibility: z.enum(['PRIVATE', 'PUBLIC']).default('PRIVATE'),
  mediaId: z.string().uuid().optional(),
  password: z.string().min(4).max(64).optional(),
  maxParticipants: z.coerce.number().int().min(2).max(50).default(12),
  scheduledFor: z.string().datetime().optional(),
});

export const joinWatchRoomSchema = z.object({
  inviteCode: z.string().trim().min(4).max(20).optional(),
  password: z.string().max(64).optional(),
});

export const updateRoomMediaSchema = z.object({
  mediaId: z.string().uuid('Invalid media ID'),
});

export const inviteFriendToRoomSchema = z.object({
  friendUserId: z.string().uuid('Invalid friend ID'),
});

export const transferRoomHostSchema = z.object({
  newHostUserId: z.string().uuid('Invalid participant user ID'),
});

export const moderateParticipantSchema = z.object({
  isMuted: z.boolean(),
});

export const registerPushTokenSchema = z.object({
  pushToken: z.string().trim().min(10).max(255),
});

export const notificationListQuerySchema = z.object({
  unreadOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const startCallSchema = z
  .object({
    callType: z.enum(['DIRECT_VOICE', 'GROUP_VOICE', 'ROOM_VOICE']).default('DIRECT_VOICE'),
    conversationId: z.string().uuid().optional(),
    watchRoomId: z.string().uuid().optional(),
    targetUserIds: z.array(z.string().uuid()).max(20).optional(),
  })
  .refine((v) => Boolean(v.conversationId || v.watchRoomId || (v.targetUserIds?.length ?? 0) > 0), {
    message: 'conversationId, watchRoomId, or targetUserIds is required',
  });

export const streamAccessQuerySchema = z.object({
  sourceId: z.string().uuid().optional(),
  mode: z.enum(['auto', 'lan', 'relay']).default('auto'),
});

export const generateSubtitlesSchema = z.object({
  mediaId: z.string().uuid('Invalid media ID'),
  language: z
    .string()
    .trim()
    .min(2)
    .max(12)
    .regex(/^[a-zA-Z-]+$/)
    .optional(),
  modelSize: z.enum(['tiny', 'base', 'small']).default('base'),
  isDefault: z.boolean().optional(),
});

export const translateSubtitlesSchema = z.object({
  mediaId: z.string().uuid('Invalid media ID'),
  sourceSubtitleId: z.string().uuid('Invalid subtitle ID'),
  targetLanguage: z.string().trim().min(2).max(24),
  targetLabel: z.string().trim().min(1).max(60).optional(),
  isDefault: z.boolean().optional(),
});

export const updateSubtitleContentSchema = z.object({
  content: z.string().trim().min(6, 'Subtitle content cannot be empty').max(500_000),
  label: z.string().trim().min(1).max(60).optional(),
});

export const aiAssistantQuerySchema = z.object({
  mediaId: z.string().uuid('Invalid media ID'),
  question: z.string().trim().min(2, 'Enter a question').max(1000),
  currentPositionSec: z.coerce.number().min(0).default(0),
});

export const semanticSearchQuerySchema = z.object({
  query: z.string().trim().min(2, 'Enter a search query').max(300),
  mediaId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(30).default(10),
});

export const chatModerationSchema = z.object({
  content: z.string().trim().min(1).max(4000),
});

export const appealReportSchema = z.object({
  appealNote: z.string().trim().min(5, 'Provide appeal details').max(1000),
});

export const reviewReportSchema = z.object({
  status: z.enum(['UNDER_REVIEW', 'RESOLVED', 'DISMISSED', 'APPEALED']),
  note: z.string().trim().max(1000).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type GoogleAuthInput = z.infer<typeof googleAuthSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type UpdateStatusInput = z.infer<typeof updateStatusSchema>;
export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type MediaFilterQuery = z.infer<typeof mediaFilterQuerySchema>;
export type UpdateMediaInput = z.infer<typeof updateMediaSchema>;
export type UpdateWatchProgressInput = z.infer<typeof updateWatchProgressSchema>;
export type CreateCollectionInput = z.infer<typeof createCollectionSchema>;
export type CreatePlaylistInput = z.infer<typeof createPlaylistSchema>;
export type RegisterMediaHostInput = z.infer<typeof registerMediaHostSchema>;
export type MediaHostHeartbeatInput = z.infer<typeof mediaHostHeartbeatSchema>;
export type IndexHostMediaBatchInput = z.infer<typeof indexHostMediaBatchSchema>;
export type PairMediaHostInput = z.infer<typeof pairMediaHostSchema>;
export type UploadSubtitleMetaInput = z.infer<typeof uploadSubtitleMetaSchema>;
export type SendFriendRequestInput = z.infer<typeof sendFriendRequestSchema>;
export type BlockUserInput = z.infer<typeof blockUserSchema>;
export type ReportContentInput = z.infer<typeof reportContentSchema>;
export type CreateDirectConversationInput = z.infer<typeof createDirectConversationSchema>;
export type CreateGroupConversationInput = z.infer<typeof createGroupConversationSchema>;
export type SendMessageInput = z.infer<typeof sendMessageSchema>;
export type EditMessageInput = z.infer<typeof editMessageSchema>;
export type MessageReactionInput = z.infer<typeof messageReactionSchema>;
export type MessageListQuery = z.infer<typeof messageListQuerySchema>;
export type MessageSearchQuery = z.infer<typeof messageSearchQuerySchema>;
export type CreateWatchRoomInput = z.infer<typeof createWatchRoomSchema>;
export type JoinWatchRoomInput = z.infer<typeof joinWatchRoomSchema>;
export type UpdateRoomMediaInput = z.infer<typeof updateRoomMediaSchema>;
export type InviteFriendToRoomInput = z.infer<typeof inviteFriendToRoomSchema>;
export type TransferRoomHostInput = z.infer<typeof transferRoomHostSchema>;
export type ModerateParticipantInput = z.infer<typeof moderateParticipantSchema>;
export type RegisterPushTokenInput = z.infer<typeof registerPushTokenSchema>;
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
export type StartCallInput = z.infer<typeof startCallSchema>;
export type StreamAccessQuery = z.infer<typeof streamAccessQuerySchema>;
export type GenerateSubtitlesInput = z.infer<typeof generateSubtitlesSchema>;
export type TranslateSubtitlesInput = z.infer<typeof translateSubtitlesSchema>;
export type UpdateSubtitleContentInput = z.infer<typeof updateSubtitleContentSchema>;
export type AiAssistantQueryInput = z.infer<typeof aiAssistantQuerySchema>;
export type SemanticSearchQueryInput = z.infer<typeof semanticSearchQuerySchema>;
export type ChatModerationInput = z.infer<typeof chatModerationSchema>;
export type AppealReportInput = z.infer<typeof appealReportSchema>;
export type ReviewReportInput = z.infer<typeof reviewReportSchema>;
