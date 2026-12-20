import type {
  AiAssistantResponseDto,
  AIJobDto,
  AiServiceStatusDto,
  ApiErrorResponse,
  ApiSuccessResponse,
  AuthSessionResponseDto,
  AuthUserDto,
  BlockedUserDto,
  CallSessionDto,
  ChatModerationResultDto,
  CollectionDto,
  ConversationDto,
  FriendActivityItemDto,
  FriendRequestDto,
  FriendSummaryDto,
  HealthStatusDto,
  HomeFeedDto,
  IceConfigDto,
  MediaHostConnectionDto,
  MediaHostDto,
  MediaItemDto,
  MessageDto,
  ModerationReportDto,
  NotificationDto,
  PairedHostAccessDto,
  PairingCodeResponseDto,
  PlaylistDto,
  PublicUserProfileDto,
  RecommendationResponseDto,
  RoomInvitationDto,
  RoomPlaybackStateDto,
  SemanticSceneHitDto,
  SessionDeviceDto,
  StreamAccessDto,
  SubtitleDto,
  UserPreferenceDto,
  UserProfileDto,
  UserSearchResultDto,
  WatchHistoryEntryDto,
  WatchRoomDto,
} from '@flickfusion/shared-types';
import type {
  AiAssistantQueryInput,
  AppealReportInput,
  BlockUserInput,
  ChatModerationInput,
  CreateCollectionInput,
  CreateDirectConversationInput,
  CreateGroupConversationInput,
  CreatePlaylistInput,
  CreateWatchRoomInput,
  DeleteAccountInput,
  EditMessageInput,
  ForgotPasswordInput,
  GenerateSubtitlesInput,
  GoogleAuthInput,
  IndexHostMediaBatchInput,
  InviteFriendToRoomInput,
  JoinWatchRoomInput,
  LoginInput,
  MediaFilterQuery,
  MediaHostHeartbeatInput,
  MessageReactionInput,
  ModerateParticipantInput,
  PairMediaHostInput,
  RegisterInput,
  RegisterMediaHostInput,
  RegisterPushTokenInput,
  ReportContentInput,
  ResendVerificationInput,
  ResetPasswordInput,
  ReviewReportInput,
  SemanticSearchQueryInput,
  SendFriendRequestInput,
  SendMessageInput,
  StartCallInput,
  TransferRoomHostInput,
  TranslateSubtitlesInput,
  UpdateMediaInput,
  UpdateProfileInput,
  UpdateRoomMediaInput,
  UpdateSettingsInput,
  UpdateStatusInput,
  UpdateSubtitleContentInput,
  UpdateWatchProgressInput,
  VerifyEmailInput,
} from '@flickfusion/validation';

export interface TokenStorageAdapter {
  getAccessToken(): string | null | Promise<string | null>;
  setAccessToken(token: string | null): void | Promise<void>;
  getRefreshToken(): string | null | Promise<string | null>;
  setRefreshToken(token: string | null): void | Promise<void>;
  clear(): void | Promise<void>;
}

export interface ApiClientConfig {
  baseUrl: string;
  tokenStorage: TokenStorageAdapter;
  useCookies?: boolean;
  onSessionExpired?: () => void;
}

export class FlickFusionApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, string[]>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'FlickFusionApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class FlickFusionApiClient {
  private readonly baseUrl: string;
  private readonly tokenStorage: TokenStorageAdapter;
  private readonly useCookies: boolean;
  private readonly onSessionExpired?: () => void;
  private refreshInFlight: Promise<string | null> | null = null;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.tokenStorage = config.tokenStorage;
    this.useCookies = Boolean(config.useCookies);
    this.onSessionExpired = config.onSessionExpired;
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public getAccessToken(): Promise<string | null> | string | null {
    return this.tokenStorage.getAccessToken();
  }

  private async request<T>(
    path: string,
    options: RequestInit & { skipAuth?: boolean; retryOnUnauthorized?: boolean } = {},
  ): Promise<T> {
    const { skipAuth = false, retryOnUnauthorized = true, headers: customHeaders, ...init } = options;

    const headers = new Headers(customHeaders);
    const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
    if (!isFormData && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    headers.set('X-Client-Transport', this.useCookies ? 'web-cookie' : 'bearer');

    if (!skipAuth) {
      const accessToken = await this.tokenStorage.getAccessToken();
      if (accessToken) {
        headers.set('Authorization', `Bearer ${accessToken}`);
      }
    }

    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
      credentials: this.useCookies ? 'include' : 'omit',
    });

    if (response.status === 401 && !skipAuth && retryOnUnauthorized) {
      const nextToken = await this.refreshAccessToken();
      if (nextToken) {
        return this.request<T>(path, { ...options, retryOnUnauthorized: false });
      }
      await this.tokenStorage.clear();
      this.onSessionExpired?.();
    }

    const text = await response.text();
    let parsed: ApiSuccessResponse<T> | ApiErrorResponse | null = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as ApiSuccessResponse<T> | ApiErrorResponse;
      } catch {
        throw new FlickFusionApiError(
          response.status,
          'INVALID_RESPONSE',
          `Server returned non-JSON response (${response.status}): ${text.slice(0, 120)}`,
        );
      }
    }

    if (!response.ok || !parsed || !parsed.success) {
      const errPayload = parsed && !parsed.success ? parsed.error : undefined;
      throw new FlickFusionApiError(
        response.status,
        errPayload?.code ?? 'REQUEST_FAILED',
        errPayload?.message ?? `Request failed with status ${response.status}`,
        errPayload?.details,
      );
    }

    return parsed.data;
  }

  public async refreshAccessToken(): Promise<string | null> {
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }

    this.refreshInFlight = (async () => {
      try {
        const storedRefresh = await this.tokenStorage.getRefreshToken();
        if (!this.useCookies && !storedRefresh) {
          return null;
        }

        const headers = new Headers({
          'Content-Type': 'application/json',
          'X-Client-Transport': this.useCookies ? 'web-cookie' : 'bearer',
        });

        const response = await fetch(`${this.baseUrl}/auth/refresh`, {
          method: 'POST',
          headers,
          credentials: this.useCookies ? 'include' : 'omit',
          body: JSON.stringify(storedRefresh ? { refreshToken: storedRefresh } : {}),
        });

        if (!response.ok) {
          return null;
        }

        const payload = (await response.json()) as ApiSuccessResponse<AuthSessionResponseDto>;
        if (!payload.success) {
          return null;
        }

        await this.tokenStorage.setAccessToken(payload.data.tokens.accessToken);
        if (payload.data.tokens.refreshToken) {
          await this.tokenStorage.setRefreshToken(payload.data.tokens.refreshToken);
        }
        return payload.data.tokens.accessToken;
      } catch {
        return null;
      } finally {
        this.refreshInFlight = null;
      }
    })();

    return this.refreshInFlight;
  }

  private async persistSession(session: AuthSessionResponseDto): Promise<AuthSessionResponseDto> {
    await this.tokenStorage.setAccessToken(session.tokens.accessToken);
    if (session.tokens.refreshToken) {
      await this.tokenStorage.setRefreshToken(session.tokens.refreshToken);
    }
    return session;
  }

  public readonly health = {
    check: () => this.request<HealthStatusDto>('/health', { skipAuth: true }),
  };

  public readonly auth = {
    register: async (input: RegisterInput) => {
      const data = await this.request<AuthSessionResponseDto>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(input),
        skipAuth: true,
      });
      return this.persistSession(data);
    },
    login: async (input: LoginInput) => {
      const data = await this.request<AuthSessionResponseDto>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(input),
        skipAuth: true,
      });
      return this.persistSession(data);
    },
    google: async (input: GoogleAuthInput) => {
      const data = await this.request<AuthSessionResponseDto>('/auth/google', {
        method: 'POST',
        body: JSON.stringify(input),
        skipAuth: true,
      });
      return this.persistSession(data);
    },
    verifyEmail: (input: VerifyEmailInput) =>
      this.request<{ verified: boolean; user: AuthUserDto }>('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify(input),
        skipAuth: true,
      }),
    resendVerification: (input: ResendVerificationInput) =>
      this.request<{ sent: boolean; devEmailVerificationToken?: string }>(
        '/auth/resend-verification',
        {
          method: 'POST',
          body: JSON.stringify(input),
          skipAuth: true,
        },
      ),
    forgotPassword: (input: ForgotPasswordInput) =>
      this.request<{ sent: boolean; devPasswordResetToken?: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify(input),
        skipAuth: true,
      }),
    resetPassword: (input: ResetPasswordInput) =>
      this.request<{ reset: boolean }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(input),
        skipAuth: true,
      }),
    me: () => this.request<{ user: AuthUserDto; sessionId: string }>('/auth/me'),
    logout: async () => {
      const storedRefresh = await this.tokenStorage.getRefreshToken();
      try {
        await this.request<{ loggedOut: boolean }>('/auth/logout', {
          method: 'POST',
          body: JSON.stringify(storedRefresh ? { refreshToken: storedRefresh } : {}),
          retryOnUnauthorized: false,
        });
      } finally {
        await this.tokenStorage.clear();
      }
    },
    logoutAll: async () => {
      try {
        await this.request<{ revokedCount: number }>('/auth/logout-all', {
          method: 'POST',
        });
      } finally {
        await this.tokenStorage.clear();
      }
    },
  };

  public readonly users = {
    getMyProfile: () => this.request<AuthUserDto>('/users/me/profile'),
    updateMyProfile: (input: UpdateProfileInput) =>
      this.request<{ user: AuthUserDto; profile: UserProfileDto }>('/users/me/profile', {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    updateStatus: (input: UpdateStatusInput) =>
      this.request<{ profile: UserProfileDto }>('/users/me/status', {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    uploadAvatar: (formData: FormData) =>
      this.request<{ avatarUrl: string; profile: UserProfileDto }>('/users/me/avatar', {
        method: 'POST',
        body: formData,
      }),
    getByUsername: (username: string) =>
      this.request<PublicUserProfileDto>(`/users/${encodeURIComponent(username)}`),
    exportMyData: () => this.request<Record<string, unknown>>('/users/me/export'),
    deleteAccount: async (input: DeleteAccountInput) => {
      const res = await this.request<{ deleted: boolean }>('/users/me', {
        method: 'DELETE',
        body: JSON.stringify(input),
      });
      await this.tokenStorage.clear();
      return res;
    },
  };

  public readonly devices = {
    list: () => this.request<{ sessions: SessionDeviceDto[] }>('/devices'),
    registerPushToken: (input: RegisterPushTokenInput) =>
      this.request<{ registered: boolean }>('/devices/push-token', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    revoke: (sessionId: string) =>
      this.request<{ revoked: boolean }>(`/devices/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      }),
  };

  public readonly settings = {
    get: () => this.request<{ preferences: UserPreferenceDto }>('/settings'),
    update: (input: UpdateSettingsInput) =>
      this.request<{ preferences: UserPreferenceDto }>('/settings', {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
  };

  public readonly media = {
    homeFeed: () => this.request<HomeFeedDto>('/media/home-feed'),
    list: (filters: Partial<MediaFilterQuery> = {}) => {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(filters)) {
        if (v !== undefined && v !== null && v !== '') {
          params.set(k, String(v));
        }
      }
      const qs = params.toString();
      return this.request<{ items: MediaItemDto[]; total: number; page: number; pageSize: number }>(
        `/media${qs ? `?${qs}` : ''}`,
      );
    },
    get: (mediaId: string) => this.request<{ media: MediaItemDto }>(`/media/${encodeURIComponent(mediaId)}`),
    upload: (formData: FormData) =>
      this.request<{ media: MediaItemDto }>('/media/upload', {
        method: 'POST',
        body: formData,
      }),
    update: (mediaId: string, input: UpdateMediaInput) =>
      this.request<{ media: MediaItemDto }>(`/media/${encodeURIComponent(mediaId)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    remove: (mediaId: string) =>
      this.request<{ deleted: boolean }>(`/media/${encodeURIComponent(mediaId)}`, {
        method: 'DELETE',
      }),
    toggleFavourite: (mediaId: string) =>
      this.request<{ isFavourite: boolean }>(`/media/${encodeURIComponent(mediaId)}/favourite`, {
        method: 'POST',
      }),
    updateProgress: (mediaId: string, input: UpdateWatchProgressInput) =>
      this.request<{ history: WatchHistoryEntryDto }>(
        `/media/${encodeURIComponent(mediaId)}/progress`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      ),
    history: () => this.request<{ items: WatchHistoryEntryDto[] }>('/media/history/list'),
    collections: {
      list: () => this.request<{ collections: CollectionDto[] }>('/media/collections/list'),
      create: (input: CreateCollectionInput) =>
        this.request<{ collection: CollectionDto }>('/media/collections', {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      addItem: (collectionId: string, mediaId: string) =>
        this.request<{ added: boolean }>(
          `/media/collections/${encodeURIComponent(collectionId)}/items`,
          {
            method: 'POST',
            body: JSON.stringify({ mediaId }),
          },
        ),
      removeItem: (collectionId: string, mediaId: string) =>
        this.request<{ removed: boolean }>(
          `/media/collections/${encodeURIComponent(collectionId)}/items/${encodeURIComponent(mediaId)}`,
          {
            method: 'DELETE',
          },
        ),
      remove: (collectionId: string) =>
        this.request<{ deleted: boolean }>(
          `/media/collections/${encodeURIComponent(collectionId)}`,
          {
            method: 'DELETE',
          },
        ),
    },
    playlists: {
      list: () => this.request<{ playlists: PlaylistDto[] }>('/media/playlists/list'),
      create: (input: CreatePlaylistInput) =>
        this.request<{ playlist: PlaylistDto }>('/media/playlists', {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      addItem: (playlistId: string, mediaId: string) =>
        this.request<{ added: boolean }>(
          `/media/playlists/${encodeURIComponent(playlistId)}/items`,
          {
            method: 'POST',
            body: JSON.stringify({ mediaId }),
          },
        ),
      removeItem: (playlistId: string, itemId: string) =>
        this.request<{ removed: boolean }>(
          `/media/playlists/${encodeURIComponent(playlistId)}/items/${encodeURIComponent(itemId)}`,
          {
            method: 'DELETE',
          },
        ),
      remove: (playlistId: string) =>
        this.request<{ deleted: boolean }>(
          `/media/playlists/${encodeURIComponent(playlistId)}`,
          {
            method: 'DELETE',
          },
        ),
    },
  };

  public readonly subtitles = {
    listForMedia: (mediaId: string) =>
      this.request<{ subtitles: SubtitleDto[] }>(`/subtitles/media/${encodeURIComponent(mediaId)}`),
    upload: (mediaId: string, formData: FormData) =>
      this.request<{ subtitle: SubtitleDto }>(`/subtitles/media/${encodeURIComponent(mediaId)}`, {
        method: 'POST',
        body: formData,
      }),
    getContent: (subtitleId: string) =>
      this.request<{ subtitle: SubtitleDto; content: string }>(
        `/subtitles/${encodeURIComponent(subtitleId)}/content`,
      ),
    updateContent: (subtitleId: string, input: UpdateSubtitleContentInput) =>
      this.request<{ subtitle: SubtitleDto }>(`/subtitles/${encodeURIComponent(subtitleId)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    remove: (subtitleId: string) =>
      this.request<{ deleted: boolean }>(`/subtitles/${encodeURIComponent(subtitleId)}`, {
        method: 'DELETE',
      }),
  };

  public readonly stream = {
    getAccess: (
      mediaId: string,
      sourceIdOrOpts?: string | { sourceId?: string; mode?: 'auto' | 'lan' | 'relay' },
    ) => {
      const opts =
        typeof sourceIdOrOpts === 'string' ? { sourceId: sourceIdOrOpts } : (sourceIdOrOpts ?? {});
      const params = new URLSearchParams();
      if (opts.sourceId) params.set('sourceId', opts.sourceId);
      if (opts.mode && opts.mode !== 'auto') params.set('mode', opts.mode);
      const qs = params.toString();
      return this.request<StreamAccessDto>(
        `/stream/${encodeURIComponent(mediaId)}/access${qs ? `?${qs}` : ''}`,
      );
    },
  };

  public readonly mediaHosts = {
    list: () => this.request<{ hosts: MediaHostDto[] }>('/media/hosts'),
    register: (input: RegisterMediaHostInput) =>
      this.request<{ host: MediaHostDto; hostSecret: string }>('/media/hosts/register', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    heartbeat: (hostId: string, input: MediaHostHeartbeatInput) =>
      this.request<{ host: MediaHostDto }>(`/media/hosts/${encodeURIComponent(hostId)}/heartbeat`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    indexMedia: (hostId: string, input: IndexHostMediaBatchInput) =>
      this.request<{ indexedCount: number }>(
        `/media/hosts/${encodeURIComponent(hostId)}/index`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      ),
    generatePairingCode: (hostId: string) =>
      this.request<PairingCodeResponseDto>(
        `/media/hosts/${encodeURIComponent(hostId)}/pairing-code`,
        {
          method: 'POST',
        },
      ),
    pair: (input: PairMediaHostInput) =>
      this.request<PairedHostAccessDto>('/media/hosts/pair', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    listConnections: (hostId: string) =>
      this.request<{ connections: MediaHostConnectionDto[] }>(
        `/media/hosts/${encodeURIComponent(hostId)}/connections`,
      ),
    disconnectClient: (hostId: string, connectionId: string) =>
      this.request<{ disconnected: boolean }>(
        `/media/hosts/${encodeURIComponent(hostId)}/connections/${encodeURIComponent(connectionId)}`,
        {
          method: 'DELETE',
        },
      ),
  };

  public readonly friends = {
    searchUsers: (query: string) =>
      this.request<{ users: UserSearchResultDto[] }>(
        `/friends/search?q=${encodeURIComponent(query)}`,
      ),
    list: () => this.request<{ friends: FriendSummaryDto[] }>('/friends'),
    listRequests: () =>
      this.request<{ incoming: FriendRequestDto[]; outgoing: FriendRequestDto[] }>(
        '/friends/requests',
      ),
    sendRequest: (input: SendFriendRequestInput) =>
      this.request<{ request: FriendRequestDto }>('/friends/requests', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    acceptRequest: (requestId: string) =>
      this.request<{ accepted: boolean; friend: FriendSummaryDto }>(
        `/friends/requests/${encodeURIComponent(requestId)}/accept`,
        { method: 'POST' },
      ),
    rejectRequest: (requestId: string) =>
      this.request<{ rejected: boolean }>(
        `/friends/requests/${encodeURIComponent(requestId)}/reject`,
        { method: 'POST' },
      ),
    removeFriend: (friendUserId: string) =>
      this.request<{ removed: boolean }>(`/friends/${encodeURIComponent(friendUserId)}`, {
        method: 'DELETE',
      }),
    listBlocked: () => this.request<{ blocked: BlockedUserDto[] }>('/friends/blocked'),
    block: (input: BlockUserInput) =>
      this.request<{ blocked: BlockedUserDto }>('/friends/block', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    unblock: (targetUserId: string) =>
      this.request<{ unblocked: boolean }>(
        `/friends/block/${encodeURIComponent(targetUserId)}`,
        { method: 'DELETE' },
      ),
    report: (input: ReportContentInput) =>
      this.request<{ reportId: string }>('/friends/report', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    activity: () => this.request<{ activity: FriendActivityItemDto[] }>('/friends/activity'),
  };

  public readonly conversations = {
    list: () => this.request<{ conversations: ConversationDto[] }>('/conversations'),
    get: (conversationId: string) =>
      this.request<{ conversation: ConversationDto }>(
        `/conversations/${encodeURIComponent(conversationId)}`,
      ),
    createDirect: (input: CreateDirectConversationInput) =>
      this.request<{ conversation: ConversationDto }>('/conversations/direct', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    createGroup: (input: CreateGroupConversationInput) =>
      this.request<{ conversation: ConversationDto }>('/conversations/group', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
  };

  public readonly messages = {
    list: (conversationId: string, opts?: { before?: string; limit?: number }) => {
      const params = new URLSearchParams();
      if (opts?.before) params.set('before', opts.before);
      if (opts?.limit) params.set('limit', String(opts.limit));
      const qs = params.toString();
      return this.request<{ messages: MessageDto[]; hasMore: boolean }>(
        `/messages/conversation/${encodeURIComponent(conversationId)}${qs ? `?${qs}` : ''}`,
      );
    },
    search: (conversationId: string, query: string) =>
      this.request<{ messages: MessageDto[] }>(
        `/messages/conversation/${encodeURIComponent(conversationId)}/search?q=${encodeURIComponent(query)}`,
      ),
    send: (conversationId: string, input: SendMessageInput) =>
      this.request<{ message: MessageDto }>(
        `/messages/conversation/${encodeURIComponent(conversationId)}`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      ),
    uploadAttachment: (conversationId: string, formData: FormData) =>
      this.request<{ message: MessageDto }>(
        `/messages/conversation/${encodeURIComponent(conversationId)}/attachment`,
        {
          method: 'POST',
          body: formData,
        },
      ),
    edit: (messageId: string, input: EditMessageInput) =>
      this.request<{ message: MessageDto }>(`/messages/${encodeURIComponent(messageId)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    remove: (messageId: string) =>
      this.request<{ deleted: boolean }>(`/messages/${encodeURIComponent(messageId)}`, {
        method: 'DELETE',
      }),
    react: (messageId: string, input: MessageReactionInput) =>
      this.request<{ message: MessageDto }>(
        `/messages/${encodeURIComponent(messageId)}/reactions`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      ),
    markRead: (conversationId: string) =>
      this.request<{ markedCount: number }>(
        `/messages/conversation/${encodeURIComponent(conversationId)}/read`,
        { method: 'POST' },
      ),
  };

  public readonly rooms = {
    list: () => this.request<{ rooms: WatchRoomDto[] }>('/rooms'),
    listPublic: () => this.request<{ rooms: WatchRoomDto[] }>('/rooms/public'),
    listUpcoming: () => this.request<{ rooms: WatchRoomDto[] }>('/rooms/upcoming'),
    get: (roomId: string) =>
      this.request<{ room: WatchRoomDto }>(`/rooms/${encodeURIComponent(roomId)}`),
    getByCode: (inviteCode: string) =>
      this.request<{ room: WatchRoomDto }>(
        `/rooms/code/${encodeURIComponent(inviteCode.trim().toUpperCase())}`,
      ),
    create: (input: CreateWatchRoomInput) =>
      this.request<{ room: WatchRoomDto }>('/rooms', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    startScheduled: (roomId: string) =>
      this.request<{ room: WatchRoomDto }>(`/rooms/${encodeURIComponent(roomId)}/start`, {
        method: 'POST',
      }),
    sendReminder: (roomId: string) =>
      this.request<{ notifiedCount: number }>(`/rooms/${encodeURIComponent(roomId)}/remind`, {
        method: 'POST',
      }),
    join: (roomId: string, input: JoinWatchRoomInput = {}) =>
      this.request<{ room: WatchRoomDto }>(`/rooms/${encodeURIComponent(roomId)}/join`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    joinByCode: (inviteCode: string, password?: string) =>
      this.request<{ room: WatchRoomDto }>('/rooms/join-by-code', {
        method: 'POST',
        body: JSON.stringify({ inviteCode, ...(password ? { password } : {}) }),
      }),
    leave: (roomId: string) =>
      this.request<{ left: boolean }>(`/rooms/${encodeURIComponent(roomId)}/leave`, {
        method: 'POST',
      }),
    close: (roomId: string) =>
      this.request<{ closed: boolean }>(`/rooms/${encodeURIComponent(roomId)}/close`, {
        method: 'POST',
      }),
    updateMedia: (roomId: string, input: UpdateRoomMediaInput) =>
      this.request<{ room: WatchRoomDto }>(`/rooms/${encodeURIComponent(roomId)}/media`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    invite: (roomId: string, input: InviteFriendToRoomInput) =>
      this.request<{ invitation: RoomInvitationDto }>(
        `/rooms/${encodeURIComponent(roomId)}/invite`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      ),
    listInvitations: () =>
      this.request<{ invitations: RoomInvitationDto[] }>('/rooms/invitations/pending'),
    respondInvitation: (invitationId: string, accept: boolean) =>
      this.request<{ invitation: RoomInvitationDto; room: WatchRoomDto | null }>(
        `/rooms/invitations/${encodeURIComponent(invitationId)}/respond`,
        {
          method: 'POST',
          body: JSON.stringify({ accept }),
        },
      ),
    transferHost: (roomId: string, input: TransferRoomHostInput) =>
      this.request<{ room: WatchRoomDto }>(`/rooms/${encodeURIComponent(roomId)}/transfer-host`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    muteParticipant: (roomId: string, targetUserId: string, input: ModerateParticipantInput) =>
      this.request<{ room: WatchRoomDto }>(
        `/rooms/${encodeURIComponent(roomId)}/participants/${encodeURIComponent(targetUserId)}/mute`,
        {
          method: 'PATCH',
          body: JSON.stringify(input),
        },
      ),
    removeParticipant: (roomId: string, targetUserId: string) =>
      this.request<{ removed: boolean }>(
        `/rooms/${encodeURIComponent(roomId)}/participants/${encodeURIComponent(targetUserId)}`,
        { method: 'DELETE' },
      ),
    getStreamAccess: (roomId: string) =>
      this.request<StreamAccessDto>(`/rooms/${encodeURIComponent(roomId)}/stream`),
    getSyncState: (roomId: string) =>
      this.request<{ playbackState: RoomPlaybackStateDto; serverTimeMs: number }>(
        `/rooms/${encodeURIComponent(roomId)}/state`,
      ),
  };

  public readonly notifications = {
    list: (opts?: { unreadOnly?: boolean; limit?: number }) => {
      const params = new URLSearchParams();
      if (opts?.unreadOnly) params.set('unreadOnly', 'true');
      if (opts?.limit) params.set('limit', String(opts.limit));
      const qs = params.toString();
      return this.request<{ notifications: NotificationDto[]; unreadCount: number }>(
        `/notifications${qs ? `?${qs}` : ''}`,
      );
    },
    unreadCount: () => this.request<{ unreadCount: number }>('/notifications/unread-count'),
    markRead: (notificationId: string) =>
      this.request<{ notification: NotificationDto }>(
        `/notifications/${encodeURIComponent(notificationId)}/read`,
        { method: 'POST' },
      ),
    markAllRead: () =>
      this.request<{ markedCount: number }>('/notifications/read-all', { method: 'POST' }),
    remove: (notificationId: string) =>
      this.request<{ deleted: boolean }>(`/notifications/${encodeURIComponent(notificationId)}`, {
        method: 'DELETE',
      }),
  };

  public readonly calls = {
    getIceConfig: () => this.request<IceConfigDto>('/calls/ice-config'),
    listActive: () => this.request<{ calls: CallSessionDto[] }>('/calls/active'),
    start: (input: StartCallInput) =>
      this.request<{ call: CallSessionDto }>('/calls/start', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    accept: (callId: string) =>
      this.request<{ call: CallSessionDto }>(`/calls/${encodeURIComponent(callId)}/accept`, {
        method: 'POST',
      }),
    decline: (callId: string) =>
      this.request<{ call: CallSessionDto }>(`/calls/${encodeURIComponent(callId)}/decline`, {
        method: 'POST',
      }),
    end: (callId: string) =>
      this.request<{ call: CallSessionDto }>(`/calls/${encodeURIComponent(callId)}/end`, {
        method: 'POST',
      }),
  };

  public readonly recommendations = {
    list: (limit = 12) =>
      this.request<RecommendationResponseDto>(
        `/recommendations?limit=${encodeURIComponent(String(limit))}`,
      ),
  };

  public readonly ai = {
    status: () => this.request<AiServiceStatusDto>('/ai/status'),
    listJobs: (mediaId?: string) =>
      this.request<{ jobs: AIJobDto[] }>(
        `/ai/jobs${mediaId ? `?mediaId=${encodeURIComponent(mediaId)}` : ''}`,
      ),
    getJob: (jobId: string) =>
      this.request<{ job: AIJobDto }>(`/ai/jobs/${encodeURIComponent(jobId)}`),
    generateSubtitles: (input: GenerateSubtitlesInput) =>
      this.request<{ job: AIJobDto }>('/ai/subtitles/generate', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    translateSubtitles: (input: TranslateSubtitlesInput) =>
      this.request<{ subtitle: SubtitleDto; job: AIJobDto }>('/ai/subtitles/translate', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    askAssistant: (input: AiAssistantQueryInput) =>
      this.request<AiAssistantResponseDto>('/ai/assistant', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    semanticSearch: (input: SemanticSearchQueryInput) =>
      this.request<{ hits: SemanticSceneHitDto[]; usedPgvector: boolean }>('/ai/search', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    indexEmbeddings: (mediaId: string) =>
      this.request<{ indexedChunks: number }>(
        `/ai/embeddings/${encodeURIComponent(mediaId)}`,
        { method: 'POST' },
      ),
    moderateMessage: (input: ChatModerationInput) =>
      this.request<ChatModerationResultDto>('/ai/moderate', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    appealReport: (reportId: string, input: AppealReportInput) =>
      this.request<{ report: ModerationReportDto }>(
        `/ai/reports/${encodeURIComponent(reportId)}/appeal`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      ),
    listModerationQueue: () =>
      this.request<{ reports: ModerationReportDto[] }>('/ai/moderation/queue'),
    reviewReport: (reportId: string, input: ReviewReportInput) =>
      this.request<{ report: ModerationReportDto }>(
        `/ai/reports/${encodeURIComponent(reportId)}/review`,
        {
          method: 'PATCH',
          body: JSON.stringify(input),
        },
      ),
  };
}
