import type {
  AuthUserDto,
  BlockedUserDto,
  CollectionDto,
  CompactUserDto,
  ConversationDto,
  FriendRequestDto,
  MediaHostConnectionDto,
  MediaHostDto,
  MediaItemDto,
  MediaMetadataDto,
  MediaSourceDto,
  MessageDto,
  NotificationDto,
  PlaylistDto,
  PublicUserProfileDto,
  RoomInvitationDto,
  RoomParticipantDto,
  RoomPlaybackStateDto,
  SessionDeviceDto,
  SubtitleDto,
  UserPreferenceDto,
  UserProfileDto,
  WatchHistoryEntryDto,
  WatchRoomDto,
} from '@flickfusion/shared-types';
import type {
  BlockedUser,
  Collection,
  CollectionItem,
  Conversation,
  ConversationMember,
  Device,
  Favourite,
  FriendRequest,
  Media,
  MediaHost,
  MediaHostConnection,
  MediaMetadata,
  MediaSource,
  Message,
  MessageReaction,
  MessageReceipt,
  Notification,
  Playlist,
  PlaylistItem,
  RoomInvitation,
  RoomParticipant,
  RoomPlaybackState,
  Session,
  Subtitle,
  User,
  UserPreference,
  UserProfile,
  WatchHistory,
  WatchRoom,
} from '@prisma/client';

export type UserWithRelations = User & {
  profile: UserProfile | null;
  preferences: UserPreference | null;
};

export type MediaWithRelations = Media & {
  metadata: MediaMetadata | null;
  sources: (MediaSource & { host?: MediaHost | null })[];
  subtitles: Subtitle[];
  favourites?: Favourite[];
  watchHistory?: WatchHistory[];
};

export function toUserProfileDto(profile: UserProfile): UserProfileDto {
  return {
    displayName: profile.displayName,
    bio: profile.bio,
    avatarUrl: profile.avatarUrl,
    presenceStatus: profile.presenceStatus,
    lastSeenAt: profile.lastSeenAt ? profile.lastSeenAt.toISOString() : null,
  };
}

export function toUserPreferenceDto(pref: UserPreference): UserPreferenceDto {
  return {
    profileVisibility: pref.profileVisibility,
    showWatchHistory: pref.showWatchHistory,
    showOnlineStatus: pref.showOnlineStatus,
    allowFriendRequests: pref.allowFriendRequests,
    emailNotifications: pref.emailNotifications,
    pushNotifications: pref.pushNotifications,
    preferredSubtitleLang: pref.preferredSubtitleLang,
    autoplayNext: pref.autoplayNext,
  };
}

export function toAuthUserDto(user: UserWithRelations): AuthUserDto {
  const profile = user.profile ?? {
    id: '',
    userId: user.id,
    displayName: user.username,
    bio: null,
    avatarUrl: null,
    presenceStatus: 'OFFLINE' as const,
    lastSeenAt: null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };

  const preferences = user.preferences ?? {
    id: '',
    userId: user.id,
    profileVisibility: 'PUBLIC' as const,
    showWatchHistory: true,
    showOnlineStatus: true,
    allowFriendRequests: true,
    emailNotifications: true,
    pushNotifications: true,
    preferredSubtitleLang: 'en',
    autoplayNext: true,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };

  return {
    id: user.id,
    email: user.email,
    username: user.username,
    role: user.role,
    emailVerified: user.emailVerified,
    hasPassword: Boolean(user.passwordHash),
    googleConnected: Boolean(user.googleId),
    createdAt: user.createdAt.toISOString(),
    profile: toUserProfileDto(profile),
    preferences: toUserPreferenceDto(preferences),
  };
}

export function toPublicUserProfileDto(
  user: UserWithRelations,
  options: { isOwner: boolean; isFriend: boolean },
): PublicUserProfileDto {
  const visibility = user.preferences?.profileVisibility ?? 'PUBLIC';
  const canView =
    options.isOwner ||
    visibility === 'PUBLIC' ||
    (visibility === 'FRIENDS_ONLY' && options.isFriend);

  const showPresence = options.isOwner || (user.preferences?.showOnlineStatus ?? true);

  if (!canView) {
    return {
      id: user.id,
      username: user.username,
      displayName: user.profile?.displayName ?? user.username,
      bio: null,
      avatarUrl: user.profile?.avatarUrl ?? null,
      presenceStatus: 'HIDDEN',
      profileVisibility: visibility,
      isRestricted: true,
      createdAt: user.createdAt.toISOString(),
    };
  }

  return {
    id: user.id,
    username: user.username,
    displayName: user.profile?.displayName ?? user.username,
    bio: user.profile?.bio ?? null,
    avatarUrl: user.profile?.avatarUrl ?? null,
    presenceStatus: showPresence ? (user.profile?.presenceStatus ?? 'OFFLINE') : 'HIDDEN',
    profileVisibility: visibility,
    isRestricted: false,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toSessionDeviceDto(
  session: Session & { device: Device },
  currentSessionId: string,
): SessionDeviceDto {
  return {
    id: session.id,
    deviceId: session.deviceId,
    deviceName: session.device.deviceName,
    platform: session.device.platform,
    userAgent: session.userAgent,
    ipAddress: session.ipAddress,
    lastActiveAt: session.lastActiveAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    createdAt: session.createdAt.toISOString(),
    isCurrent: session.id === currentSessionId,
  };
}

export function toMediaSourceDto(src: MediaSource): MediaSourceDto {
  return {
    id: src.id,
    hostId: src.hostId,
    sourceType: src.sourceType,
    filePathOrKey: src.filePathOrKey,
    hlsManifestPath: src.hlsManifestPath,
    mimeType: src.mimeType,
    containerFormat: src.containerFormat,
    videoCodec: src.videoCodec,
    audioCodec: src.audioCodec,
    width: src.width,
    height: src.height,
    bitrateKbps: src.bitrateKbps,
    fileSizeBytes: src.fileSizeBytes !== null ? src.fileSizeBytes.toString() : null,
    transcodeStatus: src.transcodeStatus,
  };
}

export function toMediaMetadataDto(meta: MediaMetadata): MediaMetadataDto {
  return {
    genres: meta.genres,
    castNames: meta.castNames,
    director: meta.director,
    language: meta.language,
    contentRating: meta.contentRating,
    synopsis: meta.synopsis,
    tags: meta.tags,
  };
}

export function toSubtitleDto(sub: Subtitle): SubtitleDto {
  return {
    id: sub.id,
    mediaId: sub.mediaId,
    language: sub.language,
    label: sub.label,
    format: sub.format,
    source: sub.source,
    fileUrl: sub.fileUrl,
    isDefault: sub.isDefault,
    createdAt: sub.createdAt.toISOString(),
  };
}

export function toMediaItemDto(media: MediaWithRelations): MediaItemDto {
  const history = media.watchHistory?.[0] ?? null;
  let thumbnailUrl = media.thumbnailUrl;
  if (thumbnailUrl && thumbnailUrl.startsWith('/thumbnails/')) {
    const hostSource = media.sources.find(
      (s) => s.sourceType === 'LOCAL_HOST' && s.host?.localIp && s.host?.port,
    );
    if (hostSource?.host?.localIp && hostSource.host.port) {
      thumbnailUrl = `http://${hostSource.host.localIp}:${hostSource.host.port}${thumbnailUrl}`;
    }
  }

  return {
    id: media.id,
    ownerId: media.ownerId,
    title: media.title,
    description: media.description,
    mediaType: media.mediaType,
    thumbnailUrl,
    backdropUrl: media.backdropUrl,
    durationSec: media.durationSec,
    releaseYear: media.releaseYear,
    isPrivate: media.isPrivate,
    isSampleDemo: media.isSampleDemo,
    isFavourite: (media.favourites?.length ?? 0) > 0,
    watchProgress: history
      ? {
          positionSec: history.positionSec,
          durationSec: history.durationSec,
          completed: history.completed,
          lastWatched: history.lastWatched.toISOString(),
        }
      : null,
    metadata: media.metadata ? toMediaMetadataDto(media.metadata) : null,
    sources: media.sources.map(toMediaSourceDto),
    subtitles: media.subtitles.map(toSubtitleDto),
    createdAt: media.createdAt.toISOString(),
    updatedAt: media.updatedAt.toISOString(),
  };
}

export function toWatchHistoryEntryDto(
  row: WatchHistory & { media: MediaWithRelations },
): WatchHistoryEntryDto {
  return {
    id: row.id,
    positionSec: row.positionSec,
    durationSec: row.durationSec,
    completed: row.completed,
    lastWatched: row.lastWatched.toISOString(),
    media: toMediaItemDto(row.media),
  };
}

export function toCollectionDto(
  col: Collection & { items: (CollectionItem & { media: MediaWithRelations })[] },
): CollectionDto {
  return {
    id: col.id,
    name: col.name,
    description: col.description,
    coverUrl: col.coverUrl,
    itemCount: col.items.length,
    items: col.items.map((item) => toMediaItemDto(item.media)),
    createdAt: col.createdAt.toISOString(),
    updatedAt: col.updatedAt.toISOString(),
  };
}

export function toPlaylistDto(
  pl: Playlist & { items: (PlaylistItem & { media: MediaWithRelations })[] },
): PlaylistDto {
  return {
    id: pl.id,
    name: pl.name,
    description: pl.description,
    isPublic: pl.isPublic,
    itemCount: pl.items.length,
    items: pl.items.map((item) => ({
      id: item.id,
      position: item.position,
      addedAt: item.addedAt.toISOString(),
      media: toMediaItemDto(item.media),
    })),
    createdAt: pl.createdAt.toISOString(),
    updatedAt: pl.updatedAt.toISOString(),
  };
}

export function toMediaHostDto(
  host: MediaHost & { _count?: { connections: number } },
): MediaHostDto {
  return {
    id: host.id,
    hostName: host.hostName,
    localIp: host.localIp,
    port: host.port,
    isOnline: host.isOnline,
    lastHeartbeat: host.lastHeartbeat ? host.lastHeartbeat.toISOString() : null,
    sharedFolders: host.sharedFolders,
    activeConnectionCount: host._count?.connections ?? 0,
    createdAt: host.createdAt.toISOString(),
  };
}

export function toMediaHostConnectionDto(conn: MediaHostConnection): MediaHostConnectionDto {
  return {
    id: conn.id,
    hostId: conn.hostId,
    userId: conn.userId,
    deviceName: conn.deviceName,
    platform: conn.platform,
    clientIp: conn.clientIp,
    pairedAt: conn.pairedAt.toISOString(),
    lastSeenAt: conn.lastSeenAt.toISOString(),
    revokedAt: conn.revokedAt ? conn.revokedAt.toISOString() : null,
  };
}

export type CompactUserSource = User & {
  profile: UserProfile | null;
  preferences?: UserPreference | null;
};

export function toCompactUserDto(user: CompactUserSource): CompactUserDto {
  const showPresence = user.preferences?.showOnlineStatus ?? true;
  return {
    id: user.id,
    username: user.username,
    displayName: user.profile?.displayName ?? user.username,
    avatarUrl: user.profile?.avatarUrl ?? null,
    presenceStatus: showPresence ? (user.profile?.presenceStatus ?? 'OFFLINE') : 'OFFLINE',
  };
}

export function toFriendRequestDto(
  req: FriendRequest & { sender: CompactUserSource; receiver: CompactUserSource },
): FriendRequestDto {
  return {
    id: req.id,
    senderId: req.senderId,
    receiverId: req.receiverId,
    status: req.status,
    createdAt: req.createdAt.toISOString(),
    sender: toCompactUserDto(req.sender),
    receiver: toCompactUserDto(req.receiver),
  };
}

export function toBlockedUserDto(
  row: BlockedUser & { blocked: CompactUserSource },
): BlockedUserDto {
  return {
    id: row.id,
    blockedUserId: row.blockedId,
    username: row.blocked.username,
    displayName: row.blocked.profile?.displayName ?? row.blocked.username,
    avatarUrl: row.blocked.profile?.avatarUrl ?? null,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
  };
}

export type MessageWithRelations = Message & {
  sender: CompactUserSource;
  replyTo?: (Message & { sender: CompactUserSource }) | null;
  reactions?: (MessageReaction & { user: Pick<User, 'username'> })[];
  receipts?: MessageReceipt[];
};

export function toMessageDto(msg: MessageWithRelations): MessageDto {
  return {
    id: msg.id,
    conversationId: msg.conversationId,
    senderId: msg.senderId,
    sender: toCompactUserDto(msg.sender),
    type: msg.type,
    content: msg.deletedAt ? 'This message was deleted' : msg.content,
    attachmentUrl: msg.deletedAt ? null : msg.attachmentUrl,
    replyToId: msg.replyToId,
    replyTo: msg.replyTo
      ? {
          id: msg.replyTo.id,
          senderId: msg.replyTo.senderId,
          senderUsername: msg.replyTo.sender.username,
          content: msg.replyTo.deletedAt ? 'This message was deleted' : msg.replyTo.content,
          type: msg.replyTo.type,
          deletedAt: msg.replyTo.deletedAt ? msg.replyTo.deletedAt.toISOString() : null,
        }
      : null,
    editedAt: msg.editedAt ? msg.editedAt.toISOString() : null,
    deletedAt: msg.deletedAt ? msg.deletedAt.toISOString() : null,
    createdAt: msg.createdAt.toISOString(),
    reactions: (msg.reactions ?? []).map((r) => ({
      id: r.id,
      emoji: r.emoji,
      userId: r.userId,
      username: r.user.username,
    })),
    receipts: (msg.receipts ?? []).map((rc) => ({
      userId: rc.userId,
      deliveredAt: rc.deliveredAt ? rc.deliveredAt.toISOString() : null,
      readAt: rc.readAt ? rc.readAt.toISOString() : null,
    })),
  };
}

export function toConversationDto(
  conv: Conversation & {
    members: (ConversationMember & { user: CompactUserSource })[];
    messages?: MessageWithRelations[];
  },
  unreadCount = 0,
): ConversationDto {
  const lastMsg = conv.messages?.[0] ?? null;
  return {
    id: conv.id,
    type: conv.type,
    title: conv.title,
    watchRoomId: conv.watchRoomId,
    members: conv.members.map((m) => ({
      ...toCompactUserDto(m.user),
      userId: m.userId,
      memberId: m.id,
      isAdmin: m.isAdmin,
      lastReadAt: m.lastReadAt ? m.lastReadAt.toISOString() : null,
      joinedAt: m.joinedAt.toISOString(),
    })),
    lastMessage: lastMsg ? toMessageDto(lastMsg) : null,
    unreadCount,
    updatedAt: conv.updatedAt.toISOString(),
  };
}

export function toRoomPlaybackStateDto(state: RoomPlaybackState): RoomPlaybackStateDto {
  return {
    isPlaying: state.isPlaying,
    positionSec: state.positionSec,
    playbackRate: state.playbackRate,
    sequence: state.sequence,
    updatedById: state.updatedById,
    serverTimeMs: Number(state.serverTimeMs),
    updatedAt: state.updatedAt.toISOString(),
  };
}

export function toRoomParticipantDto(
  participant: RoomParticipant & { user: CompactUserSource },
): RoomParticipantDto {
  return {
    ...toCompactUserDto(participant.user),
    id: participant.id,
    userId: participant.userId,
    role: participant.role,
    isMuted: participant.isMuted,
    joinedAt: participant.joinedAt.toISOString(),
  };
}

export function toRoomInvitationDto(
  inv: RoomInvitation & {
    room: Pick<WatchRoom, 'name' | 'inviteCode'>;
    inviter: CompactUserSource;
  },
): RoomInvitationDto {
  return {
    id: inv.id,
    roomId: inv.roomId,
    roomName: inv.room.name,
    inviteCode: inv.room.inviteCode,
    inviter: toCompactUserDto(inv.inviter),
    inviteeId: inv.inviteeId,
    status: inv.status,
    createdAt: inv.createdAt.toISOString(),
  };
}

export function toWatchRoomDto(
  room: WatchRoom & {
    media?: MediaWithRelations | null;
    participants?: (RoomParticipant & { user: CompactUserSource })[];
    playbackState?: RoomPlaybackState | null;
    conversation?: { id: string } | null;
  },
): WatchRoomDto {
  return {
    id: room.id,
    hostId: room.hostId,
    mediaId: room.mediaId,
    media: room.media ? toMediaItemDto(room.media) : null,
    name: room.name,
    description: room.description,
    visibility: room.visibility,
    status: room.status,
    inviteCode: room.inviteCode,
    hasPassword: Boolean(room.passwordHash),
    maxParticipants: room.maxParticipants,
    scheduledFor: room.scheduledFor ? room.scheduledFor.toISOString() : null,
    endedAt: room.endedAt ? room.endedAt.toISOString() : null,
    createdAt: room.createdAt.toISOString(),
    conversationId: room.conversation?.id ?? null,
    participants: (room.participants ?? [])
      .filter((p) => p.leftAt === null)
      .map(toRoomParticipantDto),
    playbackState: room.playbackState ? toRoomPlaybackStateDto(room.playbackState) : null,
  };
}

export function toNotificationDto(row: Notification): NotificationDto {
  const payload =
    row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
      ? (row.payload as Record<string, unknown>)
      : null;
  return {
    id: row.id,
    userId: row.userId,
    type: row.type,
    title: row.title,
    body: row.body,
    payload,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}
