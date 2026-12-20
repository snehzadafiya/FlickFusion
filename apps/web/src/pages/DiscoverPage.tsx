import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Calendar, Compass, Film, Play, Search, Tv, Users } from 'lucide-react';
import type { MediaItemDto, SemanticSceneHitDto, WatchRoomDto } from '@flickfusion/shared-types';
import { formatDuration } from '@flickfusion/config';
import { Skeleton } from '../components/ui/Skeleton';
import { apiClient, resolveMediaAssetUrl } from '../lib/api';
import { useAuthStore } from '../store/authStore';

export function DiscoverPage() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = searchParams.get('q') ?? '';

  const [query, setQuery] = useState(urlQuery);
  const [publicRooms, setPublicRooms] = useState<WatchRoomDto[]>([]);
  const [upcomingRooms, setUpcomingRooms] = useState<WatchRoomDto[]>([]);
  const [mediaItems, setMediaItems] = useState<MediaItemDto[]>([]);
  const [sceneHits, setSceneHits] = useState<SemanticSceneHitDto[]>([]);
  const [sceneSearchBusy, setSceneSearchBusy] = useState(false);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const fetchKey = `${user?.id ?? 'guest'}:${urlQuery}`;
  const loading = Boolean(user && loadedKey !== fetchKey);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const q = urlQuery.trim().toLowerCase();

    Promise.all([
      apiClient.rooms.listPublic(),
      apiClient.rooms.listUpcoming(),
      apiClient.media.list({
        includeSamples: true,
        search: urlQuery.trim() || undefined,
        pageSize: 24,
      }),
      urlQuery.trim().length >= 2
        ? apiClient.ai
            .semanticSearch({ query: urlQuery.trim(), limit: 8 })
            .catch(() => ({ hits: [], usedPgvector: false }))
        : Promise.resolve({ hits: [], usedPgvector: false }),
    ])
      .then(([pubRes, upRes, libRes, semRes]) => {
        if (!active) return;
        setPublicRooms(
          q
            ? pubRes.rooms.filter(
                (r) =>
                  r.name.toLowerCase().includes(q) ||
                  (r.description?.toLowerCase().includes(q) ?? false) ||
                  (r.media?.title.toLowerCase().includes(q) ?? false),
              )
            : pubRes.rooms,
        );
        setUpcomingRooms(
          q
            ? upRes.rooms.filter(
                (r) =>
                  r.name.toLowerCase().includes(q) ||
                  (r.media?.title.toLowerCase().includes(q) ?? false),
              )
            : upRes.rooms,
        );
        setMediaItems(libRes.items);
        setSceneHits(semRes.hits);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoadedKey(fetchKey);
      });

    return () => {
      active = false;
    };
  }, [user, urlQuery, fetchKey]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      setSearchParams({ q: query.trim() });
    } else {
      setSearchParams({});
      setSceneHits([]);
    }
  };

  const handleDirectSceneSearch = async () => {
    if (query.trim().length < 2) return;
    setSceneSearchBusy(true);
    try {
      const res = await apiClient.ai.semanticSearch({ query: query.trim(), limit: 8 });
      setSceneHits(res.hits);
    } finally {
      setSceneSearchBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl p-6 text-center md:p-10">
        <div className="ff-glass rounded-3xl p-8">
          <Compass className="mx-auto h-10 w-10 text-[#8B5CF6]" />
          <h1 className="mt-4 font-display text-2xl font-bold text-[#F8FAFC]">Discover</h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Sign in to browse live public watch parties, scheduled screenings, and your media catalog.
          </p>
          <Link
            to="/login"
            className="mt-5 inline-block rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-5 py-2.5 text-sm font-semibold text-white"
          >
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8 p-4 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">Discover</h1>
          <p className="text-xs text-[#94A3B8]">
            Browse live public watch parties, upcoming scheduled rooms, and your personal media library.
          </p>
        </div>
        <form onSubmit={handleSearch} className="flex w-full max-w-md gap-2 sm:w-auto">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search public rooms & titles..."
              className="w-full rounded-xl bg-[#131625] py-2 pl-9 pr-3 text-xs text-[#F8FAFC] ring-1 ring-white/10"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white"
          >
            Search
          </button>
          <button
            type="button"
            onClick={() => void handleDirectSceneSearch()}
            disabled={sceneSearchBusy}
            className="rounded-xl bg-[#1C2033] px-3.5 py-2 text-xs font-semibold text-[#A855F7] ring-1 ring-[#8B5CF6]/30 hover:text-white"
          >
            {sceneSearchBusy ? 'Scanning...' : 'AI Scenes'}
          </button>
        </form>
      </div>

      {sceneHits.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-[#F8FAFC]">
            <Search className="h-4 w-4 text-[#EC4899]" />
            <span>Semantic Scene Matches ({sceneHits.length})</span>
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {sceneHits.map((hit, idx) => (
              <Link
                key={`${hit.mediaId}-${hit.chunkIndex}-${idx}`}
                to={`/watch/${hit.mediaId}?t=${Math.floor(hit.startSec)}`}
                className="ff-card-hover flex items-start justify-between gap-3 rounded-2xl border border-[#8B5CF6]/30 bg-[#131625] p-3.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#F8FAFC]">{hit.mediaTitle}</p>
                  <p className="mt-1 line-clamp-2 text-xs text-[#CBD5E1]">{hit.text}</p>
                </div>
                <span className="shrink-0 rounded-lg bg-[#8B5CF6]/20 px-2.5 py-1 text-[11px] font-semibold text-[#C084FC]">
                  {formatDuration(hit.startSec)}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#F8FAFC]">
                <Tv className="h-5 w-5 text-[#22C55E]" />
                <span>Public Watch Parties</span>
              </h2>
              <Link to="/rooms?create=1" className="text-xs font-semibold text-[#A855F7] hover:underline">
                Host Public Room →
              </Link>
            </div>
            {publicRooms.length === 0 ? (
              <div className="ff-glass rounded-2xl p-6 text-xs text-[#94A3B8]">
                No public watch parties running right now. Create one with visibility set to Public!
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {publicRooms.map((room) => (
                  <div
                    key={room.id}
                    className="ff-card-hover flex flex-col justify-between rounded-2xl border border-white/10 bg-[#1C2033] p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="rounded-full bg-[#22C55E]/20 px-2.5 py-0.5 text-[10px] font-semibold text-[#22C55E]">
                          {room.status}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#94A3B8]">
                          <Users className="h-3.5 w-3.5" />
                          {room.participants.length}/{room.maxParticipants}
                        </span>
                      </div>
                      <h3 className="mt-2.5 truncate font-display text-base font-bold text-[#F8FAFC]">
                        {room.name}
                      </h3>
                      <p className="mt-1 truncate text-xs text-[#94A3B8]">
                        {room.media ? room.media.title : 'Pick video in room'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/rooms/${room.id}`)}
                      className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-3 py-2 text-xs font-semibold text-white"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Join Public Room</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {upcomingRooms.length > 0 && (
            <section className="space-y-3">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#F8FAFC]">
                <Calendar className="h-5 w-5 text-[#EC4899]" />
                <span>Upcoming Scheduled Watch Parties</span>
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {upcomingRooms.map((room) => (
                  <Link
                    key={room.id}
                    to={`/rooms/${room.id}`}
                    className="ff-card-hover rounded-2xl border border-white/10 bg-[#1C2033] p-4"
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#EC4899]">
                      <span className="font-semibold uppercase">Scheduled</span>
                      <span>
                        {room.scheduledFor
                          ? new Date(room.scheduledFor).toLocaleString()
                          : 'Upcoming'}
                      </span>
                    </div>
                    <h3 className="mt-2 truncate font-display text-sm font-bold text-[#F8FAFC]">
                      {room.name}
                    </h3>
                    <p className="mt-1 truncate text-xs text-[#94A3B8]">
                      Code {room.inviteCode} · {room.media ? room.media.title : 'Video TBD'}
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#F8FAFC]">
              <Film className="h-5 w-5 text-[#8B5CF6]" />
              <span>Your Authorized & Sample Titles</span>
            </h2>
            {mediaItems.length === 0 ? (
              <div className="ff-glass rounded-2xl p-6 text-xs text-[#94A3B8]">
                No matching titles found.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {mediaItems.map((item) => {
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
                            <Film className="h-7 w-7" />
                          </div>
                        )}
                      </div>
                      <div className="p-3.5">
                        <h3 className="truncate font-display text-sm font-bold text-[#F8FAFC]">
                          {item.title}
                        </h3>
                        <p className="mt-1 text-[11px] text-[#94A3B8]">
                          {item.isSampleDemo
                            ? 'Sample Preview'
                            : item.sources[0]?.sourceType === 'LOCAL_HOST'
                              ? 'Windows Media Host'
                              : 'Uploaded'}
                          {item.durationSec > 0 ? ` · ${formatDuration(item.durationSec)}` : ''}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
