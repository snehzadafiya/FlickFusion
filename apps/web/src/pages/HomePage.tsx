import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Calendar,
  Clock,
  Film,
  Laptop,
  Play,
  ShieldCheck,
  Sparkles,
  Tv,
  Users,
} from 'lucide-react';
import {
  SOCKET_EVENTS,
  type HomeFeedDto,
  type SampleHomePreviewItem,
} from '@flickfusion/shared-types';
import { formatDuration } from '@flickfusion/config';
import { PageLoadingSkeleton } from '../components/ui/Skeleton';
import { apiClient, resolveMediaAssetUrl } from '../lib/api';
import { connectWebSocket } from '../lib/socket';
import { useAuthStore } from '../store/authStore';

const SAMPLE_PREVIEW_ITEMS: SampleHomePreviewItem[] = [
  {
    id: 'sample-sintel',
    title: 'Sintel — Open Movie Archive',
    subtitle: 'Blender Foundation · Sample Preview Card',
    category: 'continue_watching',
    durationLabel: '14m 48s',
    progressPercent: 42,
    genre: 'Animation',
    isSamplePreview: true,
    phaseNote: 'Sample development card · Upload or link Media Host for real playback',
  },
  {
    id: 'sample-tears',
    title: 'Tears of Steel — Sci-Fi Short',
    subtitle: 'Sample LAN Media Host Showcase',
    category: 'recently_added',
    durationLabel: '12m 14s',
    genre: 'Sci-Fi',
    isSamplePreview: true,
    phaseNote: 'Sample development card · Phase 2 LAN/uploaded media ready',
  },
  {
    id: 'sample-cosmos',
    title: 'Cosmos Laundromat',
    subtitle: 'Recommended based on Animation & Sci-Fi',
    category: 'recommended',
    durationLabel: '12m 10s',
    genre: 'Surreal Comedy',
    isSamplePreview: true,
    phaseNote: 'Sample development card · Phase 5 AI recommender',
  },
  {
    id: 'sample-friend-1',
    title: 'Maya Chen is online',
    subtitle: 'Ready for Friday Sci-Fi Night',
    category: 'friend_activity',
    isSamplePreview: true,
    phaseNote: 'Sample development card · Phase 3 social presence',
  },
  {
    id: 'sample-party-active',
    title: 'Friday Indie Short Marathon',
    subtitle: 'Host: demo_host · Synced Room Preview',
    category: 'active_party',
    participantCount: 4,
    isSamplePreview: true,
    phaseNote: 'Sample development card · Phase 3 Socket.IO rooms',
  },
  {
    id: 'sample-party-upcoming',
    title: 'Weekend Documentary Club',
    subtitle: 'Scheduled Watch Party Preview',
    category: 'upcoming_party',
    scheduledFor: 'Saturday · 8:00 PM',
    isSamplePreview: true,
    phaseNote: 'Sample development card · Phase 4 scheduled rooms',
  },
];

interface SectionSpec {
  key: string;
  title: string;
  subtitle: string;
  emptyTitle: string;
  emptyDescription: string;
  ctaLabel: string;
  ctaTo: string;
  category: SampleHomePreviewItem['category'];
  icon: typeof Film;
}

const HOME_SECTIONS: SectionSpec[] = [
  {
    key: 'continue',
    title: 'Continue Watching',
    subtitle: 'Pick up right where you paused across laptop and phone',
    emptyTitle: 'No paused playback yet',
    emptyDescription: 'Start watching a video in your library to save resume progress automatically.',
    ctaLabel: 'Open Watch History',
    ctaTo: '/history',
    category: 'continue_watching',
    icon: Clock,
  },
  {
    key: 'recent',
    title: 'Recently Added',
    subtitle: 'Newly uploaded or indexed videos from your Windows media host',
    emptyTitle: 'No personal media indexed yet',
    emptyDescription: 'Upload a video or connect your Windows laptop folders in Media Library.',
    ctaLabel: 'Open Media Library',
    ctaTo: '/library',
    category: 'recently_added',
    icon: Film,
  },
  {
    key: 'library',
    title: 'My Media Library',
    subtitle: 'Authorized movies, collections, and playlists',
    emptyTitle: 'Your personal vault is ready',
    emptyDescription: 'Upload MP4/MKV/AVI/MOV/WebM videos or pair a Windows Media Host.',
    ctaLabel: 'Manage Library',
    ctaTo: '/library',
    category: 'recently_added',
    icon: Laptop,
  },
  {
    key: 'recommended',
    title: 'Recommended For You',
    subtitle: 'Personalized TF-IDF & hybrid similarity recommendations',
    emptyTitle: 'Recommendations personalize as you watch',
    emptyDescription: 'Watch, favourite, or rate titles to refine TF-IDF & collaborative movie suggestions.',
    ctaLabel: 'Browse Discover',
    ctaTo: '/discover',
    category: 'recommended',
    icon: Sparkles,
  },
  {
    key: 'friends',
    title: 'Friends Currently Watching',
    subtitle: 'Live friend activity respecting user privacy controls',
    emptyTitle: 'No friend activity yet',
    emptyDescription: 'Add friends and invite them into synchronized watch parties in Phase 3.',
    ctaLabel: 'View Friends',
    ctaTo: '/friends',
    category: 'friend_activity',
    icon: Users,
  },
  {
    key: 'active-rooms',
    title: 'Active Watch Parties',
    subtitle: 'Public or invited synchronized screening rooms',
    emptyTitle: 'No active watch parties right now',
    emptyDescription: 'Real-time Socket.IO room playback & live chat arrive in Phase 3.',
    ctaLabel: 'Open Rooms',
    ctaTo: '/rooms',
    category: 'active_party',
    icon: Tv,
  },
  {
    key: 'upcoming-rooms',
    title: 'Upcoming Watch Parties',
    subtitle: 'Scheduled movie nights with friend reminders',
    emptyTitle: 'Nothing scheduled yet',
    emptyDescription: 'Schedule upcoming watch parties with push & in-app reminders in Phase 4.',
    ctaLabel: 'View Schedule',
    ctaTo: '/rooms',
    category: 'upcoming_party',
    icon: Calendar,
  },
];

export function HomePage() {
  const { user, isBootstrapping } = useAuthStore();
  const [showSamples, setShowSamples] = useState(true);
  const [feed, setFeed] = useState<HomeFeedDto | null>(null);

  const loadHomeFeed = useCallback(() => {
    if (!user) return;
    apiClient.media
      .homeFeed()
      .then((res) => setFeed(res))
      .catch(() => undefined);
  }, [user]);

  useEffect(() => {
    loadHomeFeed();
  }, [loadHomeFeed]);

  useEffect(() => {
    if (!user) return;
    let mounted = true;
    let cleanupSocket: (() => void) | null = null;

    void connectWebSocket().then((socket) => {
      if (!mounted || !socket) return;
      const onRoomClosed = (payload: { roomId?: string }) => {
        if (payload?.roomId) {
          setFeed((prev) =>
            prev
              ? {
                  ...prev,
                  activeRooms: (prev.activeRooms ?? []).filter((r) => r.id !== payload.roomId),
                }
              : prev,
          );
        }
        loadHomeFeed();
      };
      const onRoomChanged = () => {
        loadHomeFeed();
      };

      socket.on(SOCKET_EVENTS.ROOM_CLOSED, onRoomClosed);
      socket.on(SOCKET_EVENTS.ROOM_UPDATED, onRoomChanged);
      socket.on('room:invitation', onRoomChanged);

      cleanupSocket = () => {
        socket.off(SOCKET_EVENTS.ROOM_CLOSED, onRoomClosed);
        socket.off(SOCKET_EVENTS.ROOM_UPDATED, onRoomChanged);
        socket.off('room:invitation', onRoomChanged);
      };
    });

    return () => {
      mounted = false;
      cleanupSocket?.();
    };
  }, [user, loadHomeFeed]);

  if (isBootstrapping) {
    return <PageLoadingSkeleton />;
  }

  const displayName = user?.profile.displayName ?? 'Guest Explorer';

  return (
    <div className="mx-auto max-w-7xl space-y-8 p-4 md:p-8">
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#131625] p-6 shadow-card md:p-9"
      >
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-gradient-to-br from-[#8B5CF6]/25 to-[#EC4899]/20 blur-3xl" />

        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#1C2033] px-3 py-1 text-xs font-medium text-[#A855F7] ring-1 ring-[#8B5CF6]/30">
              <ShieldCheck className="h-3.5 w-3.5 text-[#22C55E]" />
              <span>Phase 2 Streaming Ready · Personal & Authorized Media Only</span>
            </div>

            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-[#F8FAFC] sm:text-3xl md:text-4xl">
              Welcome back,{' '}
              <span className="bg-gradient-to-r from-[#8B5CF6] via-[#A855F7] to-[#EC4899] bg-clip-text text-transparent">
                {displayName}
              </span>
            </h1>

            <p className="mt-2.5 text-sm leading-relaxed text-[#94A3B8] sm:text-base">
              Upload videos, organize collections, or stream directly from your Windows laptop to
              your phone over local Wi-Fi with FFmpeg thumbnails, HLS transcoding, and subtitles.
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              {user ? (
                <>
                  <Link
                    to="/library"
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-4 py-2.5 text-sm font-semibold text-white shadow-glow transition hover:opacity-95"
                  >
                    <Play className="h-4 w-4" />
                    <span>Open Media Library</span>
                  </Link>
                  <Link
                    to="/settings"
                    className="rounded-xl bg-[#1C2033] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] ring-1 ring-white/10 transition hover:ring-[#8B5CF6]"
                  >
                    Devices & Privacy
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    to="/register"
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-4 py-2.5 text-sm font-semibold text-white shadow-glow transition hover:opacity-95"
                  >
                    <span>Create Free Account</span>
                  </Link>
                  <Link
                    to="/login"
                    className="rounded-xl bg-[#1C2033] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] ring-1 ring-white/10 transition hover:ring-[#8B5CF6]"
                  >
                    Sign In
                  </Link>
                </>
              )}
            </div>
          </div>

          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#1C2033]/90 p-4">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#EC4899]">
              <span>Featured Media Preview</span>
              <span className="rounded bg-[#EC4899]/15 px-2 py-0.5 text-[10px]">Sample Demo</span>
            </div>
            <h2 className="mt-2 font-display text-lg font-bold text-[#F8FAFC]">
              Sintel — Open Movie Archive
            </h2>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Clearly labelled development preview demonstrating the FlickFusion featured cinema
              banner layout.
            </p>
            <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#94A3B8]">
                <input
                  type="checkbox"
                  checked={showSamples}
                  onChange={(e) => setShowSamples(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[#8B5CF6]"
                />
                <span>Show labelled sample previews</span>
              </label>
            </div>
          </div>
        </div>
      </motion.section>

      {user && !user.emailVerified && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#8B5CF6]/40 bg-[#8B5CF6]/10 px-5 py-3.5">
          <div>
            <p className="text-sm font-semibold text-[#F8FAFC]">Verify your email address</p>
            <p className="text-xs text-[#94A3B8]">
              Your account ({user.email}) is pending email verification.
            </p>
          </div>
          <Link
            to="/verify-email"
            className="rounded-xl bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#A855F7]"
          >
            Verify Now
          </Link>
        </div>
      )}

      <div className="space-y-8">
        {HOME_SECTIONS.map((section) => {
          const Icon = section.icon;
          const realContinue = section.key === 'continue' ? (feed?.continueWatching ?? []) : [];
          const realRecent =
            section.key === 'recent'
              ? (feed?.recentlyAdded ?? [])
              : section.key === 'library'
                ? (feed?.libraryPreview ?? [])
                : [];
          const realFriendActivity =
            section.key === 'friends' ? (feed?.friendActivity ?? []) : [];
          const realActiveRooms = section.key === 'active-rooms' ? (feed?.activeRooms ?? []) : [];
          const realUpcomingRooms =
            section.key === 'upcoming-rooms' ? (feed?.upcomingRooms ?? []) : [];
          const realRecommended =
            section.key === 'recommended' ? (feed?.recommended ?? []) : [];

          const hasRealData =
            realContinue.length > 0 ||
            realRecent.length > 0 ||
            realRecommended.length > 0 ||
            realFriendActivity.length > 0 ||
            realActiveRooms.length > 0 ||
            realUpcomingRooms.length > 0;
          const samples =
            !hasRealData && showSamples
              ? SAMPLE_PREVIEW_ITEMS.filter((item) => item.category === section.category)
              : [];

          return (
            <section key={section.key} className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#F8FAFC] sm:text-xl">
                    {section.title}
                  </h2>
                  <p className="text-xs text-[#94A3B8]">{section.subtitle}</p>
                </div>
                <Link
                  to={section.ctaTo}
                  className="text-xs font-semibold text-[#A855F7] hover:underline"
                >
                  {section.ctaLabel} →
                </Link>
              </div>

              {realContinue.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {realContinue.map((entry) => {
                    const pct =
                      entry.durationSec > 0
                        ? Math.min(100, Math.round((entry.positionSec / entry.durationSec) * 100))
                        : 0;
                    const thumb = resolveMediaAssetUrl(entry.media.thumbnailUrl);
                    return (
                      <Link
                        key={entry.id}
                        to={`/watch/${entry.media.id}`}
                        className="ff-card-hover overflow-hidden rounded-2xl border border-white/10 bg-[#1C2033]"
                      >
                        <div className="aspect-video bg-[#0B0D17]">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={entry.media.title}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-[#64748B]">
                              <Film className="h-8 w-8" />
                            </div>
                          )}
                        </div>
                        <div className="p-4">
                          <h3 className="truncate font-display text-sm font-bold text-[#F8FAFC]">
                            {entry.media.title}
                          </h3>
                          <p className="mt-1 text-xs text-[#94A3B8]">
                            {pct}% watched
                            {entry.media.durationSec > 0
                              ? ` · ${formatDuration(entry.media.durationSec)}`
                              : ''}{' '}
                            · Resume
                          </p>
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#0B0D17]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              ) : realRecent.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {realRecent.map((item) => {
                    const thumb = resolveMediaAssetUrl(item.thumbnailUrl);
                    return (
                      <Link
                        key={item.id}
                        to={`/watch/${item.id}`}
                        className="ff-card-hover overflow-hidden rounded-2xl border border-white/10 bg-[#1C2033]"
                      >
                        <div className="aspect-video bg-[#0B0D17]">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={item.title}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-[#64748B]">
                              <Film className="h-8 w-8" />
                            </div>
                          )}
                        </div>
                        <div className="p-4">
                          <h3 className="truncate font-display text-sm font-bold text-[#F8FAFC]">
                            {item.title}
                          </h3>
                          <p className="mt-1 text-xs text-[#94A3B8]">
                            {item.sources[0]?.sourceType === 'LOCAL_HOST' ? 'Laptop Host' : 'Library'} ·{' '}
                            {item.durationSec > 0 ? formatDuration(item.durationSec) : 'Video'}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              ) : realActiveRooms.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {realActiveRooms.slice(0, 6).map((room) => (
                    <Link
                      key={room.id}
                      to={`/rooms/${room.id}`}
                      className="ff-card-hover rounded-2xl border border-white/10 bg-[#1C2033] p-4"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="rounded-full bg-[#8B5CF6]/20 px-2.5 py-0.5 text-[10px] font-semibold text-[#A855F7]">
                          {room.visibility}
                        </span>
                        <span className="text-[#22C55E]">
                          {room.participants.length}/{room.maxParticipants} watching
                        </span>
                      </div>
                      <h3 className="mt-3 truncate font-display text-sm font-bold text-[#F8FAFC]">
                        {room.name}
                      </h3>
                      <p className="mt-1 truncate text-xs text-[#94A3B8]">
                        {room.media ? room.media.title : 'Pick video in room'} · {room.inviteCode}
                      </p>
                    </Link>
                  ))}
                </div>
              ) : realUpcomingRooms.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {realUpcomingRooms.slice(0, 6).map((room) => (
                    <Link
                      key={room.id}
                      to={`/rooms/${room.id}`}
                      className="ff-card-hover rounded-2xl border border-white/10 bg-[#1C2033] p-4"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="rounded-full bg-[#EC4899]/20 px-2.5 py-0.5 text-[10px] font-semibold text-[#EC4899]">
                          SCHEDULED
                        </span>
                        <span className="text-[#94A3B8]">
                          {room.scheduledFor
                            ? new Date(room.scheduledFor).toLocaleString()
                            : 'Upcoming'}
                        </span>
                      </div>
                      <h3 className="mt-3 truncate font-display text-sm font-bold text-[#F8FAFC]">
                        {room.name}
                      </h3>
                      <p className="mt-1 truncate text-xs text-[#94A3B8]">
                        {room.media ? room.media.title : 'Video TBD'} · {room.inviteCode}
                      </p>
                    </Link>
                  ))}
                </div>
              ) : realFriendActivity.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {realFriendActivity.slice(0, 6).map((act, idx) => (
                    <div
                      key={`${act.friend.id}-${act.media.id}-${idx}`}
                      className="ff-card-hover rounded-2xl border border-white/10 bg-[#1C2033] p-4"
                    >
                      <p className="text-xs font-semibold text-[#A855F7]">
                        {act.friend.displayName} (@{act.friend.username})
                      </p>
                      <h3 className="mt-1 truncate font-display text-sm font-bold text-[#F8FAFC]">
                        {act.media.title}
                      </h3>
                      <p className="mt-1 text-xs text-[#94A3B8]">
                        Watched up to {formatDuration(act.positionSec)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : realRecommended.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {realRecommended.map((rec) => {
                    const thumb = resolveMediaAssetUrl(rec.media.thumbnailUrl);
                    return (
                      <Link
                        key={rec.media.id}
                        to={`/watch/${rec.media.id}`}
                        className="ff-card-hover overflow-hidden rounded-2xl border border-white/10 bg-[#1C2033]"
                      >
                        <div className="relative aspect-video bg-[#0B0D17]">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={rec.media.title}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-[#64748B]">
                              <Film className="h-8 w-8" />
                            </div>
                          )}
                          <span className="absolute right-2 top-2 rounded-full bg-[#8B5CF6]/90 px-2 py-0.5 text-[10px] font-semibold text-white">
                            {rec.strategy === 'cold-start' ? 'Starter' : 'AI Match'}
                          </span>
                        </div>
                        <div className="p-4">
                          <h3 className="truncate font-display text-sm font-bold text-[#F8FAFC]">
                            {rec.media.title}
                          </h3>
                          <p className="mt-1 line-clamp-2 text-xs text-[#A855F7]">{rec.reason}</p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              ) : samples.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {samples.map((item) => (
                    <div
                      key={item.id}
                      className="ff-card-hover rounded-2xl border border-white/10 bg-[#1C2033] p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
                          Sample Preview
                        </span>
                        {item.durationLabel && (
                          <span className="text-xs text-[#94A3B8]">{item.durationLabel}</span>
                        )}
                        {item.participantCount !== undefined && (
                          <span className="text-xs text-[#22C55E]">
                            {item.participantCount} watching
                          </span>
                        )}
                        {item.scheduledFor && (
                          <span className="text-xs text-[#A855F7]">{item.scheduledFor}</span>
                        )}
                      </div>

                      <h3 className="mt-3 font-display text-base font-semibold text-[#F8FAFC]">
                        {item.title}
                      </h3>
                      <p className="mt-1 text-xs text-[#94A3B8]">{item.subtitle}</p>

                      {item.progressPercent !== undefined && (
                        <div className="mt-3">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0B0D17]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]"
                              style={{ width: `${item.progressPercent}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <p className="mt-3 border-t border-white/5 pt-2.5 text-[11px] text-[#64748B]">
                        {item.phaseNote}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-dashed border-white/10 bg-[#131625]/70 p-5 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1C2033] text-[#8B5CF6]">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#F8FAFC]">{section.emptyTitle}</p>
                      <p className="mt-0.5 text-xs text-[#94A3B8]">{section.emptyDescription}</p>
                    </div>
                  </div>
                  <Link
                    to={section.ctaTo}
                    className="shrink-0 rounded-xl bg-[#1C2033] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] ring-1 ring-white/10 transition hover:ring-[#8B5CF6]"
                  >
                    {section.ctaLabel}
                  </Link>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
