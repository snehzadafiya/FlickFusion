import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Film,
  FolderPlus,
  Heart,
  Laptop,
  ListMusic,
  Play,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { FlickFusionApiError } from '@flickfusion/api-client';
import { formatDuration } from '@flickfusion/config';
import type {
  CollectionDto,
  MediaHostConnectionDto,
  MediaHostDto,
  MediaItemDto,
  PlaylistDto,
} from '@flickfusion/shared-types';
import { VideoPlayer } from '../components/player/VideoPlayer';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/toastContext';
import { API_BASE_URL, apiClient, resolveMediaAssetUrl } from '../lib/api';
import { useAuthStore } from '../store/authStore';

export function LibraryPage() {
  const { user } = useAuthStore();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'videos' | 'collections' | 'playlists' | 'hosts'>('videos');
  const [items, setItems] = useState<MediaItemDto[]>([]);
  const [collections, setCollections] = useState<CollectionDto[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistDto[]>([]);
  const [hosts, setHosts] = useState<MediaHostDto[]>([]);
  const [connectionsByHost, setConnectionsByHost] = useState<
    Record<string, MediaHostConnectionDto[]>
  >({});

  const [loading, setLoading] = useState(Boolean(user));
  const [search, setSearch] = useState('');
  const [genre, setGenre] = useState('');
  const [favouriteOnly, setFavouriteOnly] = useState(false);

  const [localBlobUrl, setLocalBlobUrl] = useState<string | null>(null);
  const [localFileName, setLocalFileName] = useState<string>('');
  const [uploading, setUploading] = useState(false);

  const [newCollectionName, setNewCollectionName] = useState('');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [manualHostIp, setManualHostIp] = useState('');

  const fetchLibrarySnapshot = useCallback(async () => {
    const [mediaRes, colRes, plRes, hostsRes] = await Promise.all([
      apiClient.media.list({
        search: search.trim() || undefined,
        genre: genre.trim() || undefined,
        favouriteOnly,
      }),
      apiClient.media.collections.list(),
      apiClient.media.playlists.list(),
      apiClient.mediaHosts.list(),
    ]);
    const connEntries = await Promise.all(
      hostsRes.hosts.map(async (h) => {
        const c = await apiClient.mediaHosts.listConnections(h.id).catch(() => ({
          connections: [],
        }));
        return [h.id, c.connections] as const;
      }),
    );
    return {
      items: mediaRes.items,
      collections: colRes.collections,
      playlists: plRes.playlists,
      hosts: hostsRes.hosts,
      connectionsByHost: Object.fromEntries(connEntries),
    };
  }, [search, genre, favouriteOnly]);

  const loadLibrary = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const snap = await fetchLibrarySnapshot();
      setItems(snap.items);
      setCollections(snap.collections);
      setPlaylists(snap.playlists);
      setHosts(snap.hosts);
      setConnectionsByHost(snap.connectionsByHost);
    } catch {
      showToast({ title: 'Could not load media library', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [user, fetchLibrarySnapshot, showToast]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    fetchLibrarySnapshot()
      .then((snap) => {
        if (!active) return;
        setItems(snap.items);
        setCollections(snap.collections);
        setPlaylists(snap.playlists);
        setHosts(snap.hosts);
        setConnectionsByHost(snap.connectionsByHost);
      })
      .catch(() => {
        if (active) showToast({ title: 'Could not load media library', variant: 'error' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, fetchLibrarySnapshot, showToast]);

  useEffect(() => {
    if (!user) return;
    const hasPending = items.some((item) =>
      item.sources.some((s) => s.transcodeStatus === 'PENDING' || s.transcodeStatus === 'PROCESSING'),
    );
    if (!hasPending) return;

    const timer = window.setInterval(() => {
      void fetchLibrarySnapshot()
        .then((snap) => {
          setItems(snap.items);
          setCollections(snap.collections);
          setPlaylists(snap.playlists);
          setHosts(snap.hosts);
          setConnectionsByHost(snap.connectionsByHost);
        })
        .catch(() => undefined);
    }, 3000);

    return () => window.clearInterval(timer);
  }, [user, items, fetchLibrarySnapshot]);

  useEffect(() => {
    return () => {
      if (localBlobUrl) URL.revokeObjectURL(localBlobUrl);
    };
  }, [localBlobUrl]);

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl p-6 md:p-10">
        <div className="ff-glass rounded-3xl p-8 text-center">
          <Film className="mx-auto h-10 w-10 text-[#8B5CF6]" />
          <h1 className="mt-4 font-display text-2xl font-bold text-[#F8FAFC]">
            Personal Media Library
          </h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Sign in to upload personal videos, organize collections & playlists, or stream directly
            from your Windows laptop. You can also play a local file instantly right now:
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <label className="cursor-pointer rounded-xl bg-[#1C2033] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] ring-1 ring-white/10">
              Play Local Video File
              <input
                type="file"
                accept="video/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    if (localBlobUrl) URL.revokeObjectURL(localBlobUrl);
                    setLocalBlobUrl(URL.createObjectURL(file));
                    setLocalFileName(file.name);
                  }
                }}
                className="hidden"
              />
            </label>
            <Link
              to="/login"
              className="rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-5 py-2.5 text-sm font-semibold text-white"
            >
              Sign In
            </Link>
          </div>
          {localBlobUrl && (
            <div className="mt-6 text-left">
              <VideoPlayer src={localBlobUrl} streamType="range" title={localFileName} />
            </div>
          )}
        </div>
      </div>
    );
  }

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('video', file);
    setUploading(true);
    try {
      await apiClient.media.upload(form);
      showToast({
        title: 'Video uploaded',
        description: 'FFprobe metadata & FFmpeg thumbnail processing started.',
        variant: 'success',
      });
      await loadLibrary();
    } catch (err) {
      showToast({
        title: 'Upload failed',
        description:
          err instanceof FlickFusionApiError
            ? err.message
            : 'Allowed formats: MP4, MKV, AVI, MOV, WebM',
        variant: 'error',
      });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handlePairHost = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiClient.mediaHosts.pair({
        pairingCode: pairingCode.trim(),
        ...(manualHostIp.trim() ? { hostIp: manualHostIp.trim(), hostPort: 4747 } : {}),
        deviceName: 'FlickFusion Web Browser',
        platform: 'WEB',
      });
      showToast({
        title: `Paired with ${res.host.hostName}`,
        description: `LAN base: ${res.hostBaseUrl}`,
        variant: 'success',
      });
      setPairingCode('');
      await loadLibrary();
    } catch (err) {
      showToast({
        title: 'Pairing failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Check code & expiry',
        variant: 'error',
      });
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">Personal Media Library</h1>
          <p className="text-xs text-[#94A3B8]">
            Stream uploaded personal videos or connect directly to your Windows Media Host over
            Wi-Fi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="cursor-pointer rounded-xl bg-[#1C2033] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] ring-1 ring-white/10 hover:ring-[#8B5CF6]">
            Play Local File
            <input
              type="file"
              accept="video/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  if (localBlobUrl) URL.revokeObjectURL(localBlobUrl);
                  setLocalBlobUrl(URL.createObjectURL(f));
                  setLocalFileName(f.name);
                }
              }}
              className="hidden"
            />
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-4 py-2 text-xs font-semibold text-white shadow-glow">
            <Upload className="h-4 w-4" />
            <span>{uploading ? 'Uploading...' : 'Upload Video'}</span>
            <input
              type="file"
              accept=".mp4,.mkv,.avi,.mov,.webm,video/*"
              onChange={(e) => void handleVideoUpload(e)}
              disabled={uploading}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {localBlobUrl && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[#A855F7]">Local Instant Player: {localFileName}</p>
            <button
              type="button"
              onClick={() => setLocalBlobUrl(null)}
              className="text-xs text-[#94A3B8] hover:text-white"
            >
              Close player
            </button>
          </div>
          <VideoPlayer src={localBlobUrl} streamType="range" title={localFileName} />
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {(
          [
            ['videos', 'Videos', Film],
            ['collections', 'Collections', FolderPlus],
            ['playlists', 'Playlists', ListMusic],
            ['hosts', 'Laptop Media Hosts', Laptop],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === key
                ? 'bg-[#8B5CF6] text-white'
                : 'bg-[#131625] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {tab === 'videos' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title..."
                className="w-full rounded-xl bg-[#131625] py-2 pl-9 pr-3 text-xs text-[#F8FAFC] ring-1 ring-white/10"
              />
            </div>
            <input
              type="text"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              placeholder="Filter genre (e.g. Sci-Fi)"
              className="rounded-xl bg-[#131625] px-3 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
            />
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#131625] px-3 py-2 text-xs text-[#94A3B8] ring-1 ring-white/10">
              <input
                type="checkbox"
                checked={favouriteOnly}
                onChange={(e) => setFavouriteOnly(e.target.checked)}
                className="accent-[#EC4899]"
              />
              <span>Favourites</span>
            </label>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Skeleton className="h-56" />
              <Skeleton className="h-56" />
              <Skeleton className="h-56" />
            </div>
          ) : items.length === 0 ? (
            <div className="ff-glass rounded-2xl p-8 text-center">
              <p className="text-sm font-semibold text-[#F8FAFC]">No videos match your filter</p>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Upload a personal video or index your Windows folders with{' '}
                <code>@flickfusion/media-host</code>.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => {
                const src = item.sources[0];
                const thumbUrl = resolveMediaAssetUrl(item.thumbnailUrl);
                return (
                  <div
                    key={item.id}
                    className="ff-card-hover overflow-hidden rounded-2xl border border-white/10 bg-[#1C2033]"
                  >
                    <Link to={`/watch/${item.id}`} className="relative block aspect-video bg-[#0B0D17]">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={item.title}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-[#64748B]">
                          <Film className="h-10 w-10" />
                        </div>
                      )}
                      <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-2 py-0.5 text-[11px] font-medium text-white">
                        {item.durationSec > 0 ? formatDuration(item.durationSec) : src?.transcodeStatus}
                      </span>
                    </Link>

                    <div className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          to={`/watch/${item.id}`}
                          className="line-clamp-1 font-display text-sm font-bold text-[#F8FAFC] hover:text-[#A855F7]"
                        >
                          {item.title}
                        </Link>
                        <button
                          type="button"
                          onClick={() =>
                            void apiClient.media.toggleFavourite(item.id).then(() => loadLibrary())
                          }
                          className={item.isFavourite ? 'text-[#EC4899]' : 'text-[#64748B]'}
                          aria-label="Toggle favourite"
                        >
                          <Heart className="h-4 w-4" />
                        </button>
                      </div>

                      <p className="mt-1 text-xs text-[#94A3B8]">
                        {src?.sourceType === 'LOCAL_HOST' ? 'Laptop Host' : 'Uploaded'} ·{' '}
                        {src?.containerFormat?.toUpperCase() || 'VIDEO'} ·{' '}
                        {src?.transcodeStatus || 'READY'}
                      </p>

                      <div className="mt-3 flex items-center justify-between border-t border-white/5 pt-2.5">
                        <Link
                          to={`/watch/${item.id}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#A855F7]"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Watch</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() =>
                            void apiClient.media.remove(item.id).then(() => loadLibrary())
                          }
                          className="text-xs text-[#64748B] hover:text-[#EF4444]"
                          aria-label="Delete media"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'collections' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newCollectionName.trim()) return;
              void apiClient.media.collections
                .create({ name: newCollectionName.trim() })
                .then(() => {
                  setNewCollectionName('');
                  void loadLibrary();
                });
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={newCollectionName}
              onChange={(e) => setNewCollectionName(e.target.value)}
              placeholder="New collection name..."
              className="flex-1 rounded-xl bg-[#131625] px-3.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white"
            >
              Create Collection
            </button>
          </form>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {collections.map((c) => (
              <div key={c.id} className="ff-glass rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-bold text-[#F8FAFC]">{c.name}</h3>
                  <button
                    type="button"
                    onClick={() =>
                      void apiClient.media.collections.remove(c.id).then(() => loadLibrary())
                    }
                    className="text-[#64748B] hover:text-[#EF4444]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-1 text-xs text-[#94A3B8]">{c.itemCount} item(s)</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'playlists' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newPlaylistName.trim()) return;
              void apiClient.media.playlists
                .create({ name: newPlaylistName.trim(), isPublic: false })
                .then(() => {
                  setNewPlaylistName('');
                  void loadLibrary();
                });
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              placeholder="New playlist name..."
              className="flex-1 rounded-xl bg-[#131625] px-3.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white"
            >
              Create Playlist
            </button>
          </form>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {playlists.map((p) => (
              <div key={p.id} className="ff-glass rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-bold text-[#F8FAFC]">{p.name}</h3>
                  <button
                    type="button"
                    onClick={() =>
                      void apiClient.media.playlists.remove(p.id).then(() => loadLibrary())
                    }
                    className="text-[#64748B] hover:text-[#EF4444]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-1 text-xs text-[#94A3B8]">{p.itemCount} queued item(s)</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'hosts' && (
        <div className="space-y-6">
          <form onSubmit={handlePairHost} className="ff-glass space-y-3 rounded-2xl p-5">
            <h2 className="font-display text-base font-bold text-[#F8FAFC]">
              Pair With Windows Media Host
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Start <code>pnpm dev:host</code> on your Windows laptop (dashboard at{' '}
              <code>http://localhost:4747</code>), generate a pairing code, and link below. API:{' '}
              <code>{API_BASE_URL}</code>
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                value={pairingCode}
                onChange={(e) => setPairingCode(e.target.value)}
                placeholder="Pairing Code (e.g. FF-123456)"
                className="rounded-xl bg-[#1C2033] px-3 py-2 text-xs text-[#F8FAFC]"
                required
              />
              <input
                type="text"
                value={manualHostIp}
                onChange={(e) => setManualHostIp(e.target.value)}
                placeholder="Optional Manual IP (192.168.1.25)"
                className="rounded-xl bg-[#1C2033] px-3 py-2 text-xs text-[#F8FAFC]"
              />
              <button
                type="submit"
                className="rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-4 py-2 text-xs font-semibold text-white"
              >
                Pair Device
              </button>
            </div>
          </form>

          {hosts.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">No Windows Media Hosts registered yet.</p>
          ) : (
            <div className="space-y-4">
              {hosts.map((host) => (
                <div key={host.id} className="ff-glass rounded-2xl p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base font-bold text-[#F8FAFC]">
                        {host.hostName}
                      </h3>
                      <p className="text-xs text-[#94A3B8]">
                        {host.localIp}:{host.port} · {host.isOnline ? 'Online' : 'Offline'} ·{' '}
                        {host.sharedFolders.length} authorized folder(s)
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2">
                    <p className="text-xs font-semibold text-[#94A3B8]">Connected Devices</p>
                    {(connectionsByHost[host.id] ?? []).length === 0 ? (
                      <p className="text-xs text-[#64748B]">No active paired clients.</p>
                    ) : (
                      (connectionsByHost[host.id] ?? []).map((conn) => (
                        <div
                          key={conn.id}
                          className="flex items-center justify-between rounded-xl bg-[#1C2033] px-3 py-2 text-xs"
                        >
                          <span>
                            {conn.deviceName} ({conn.platform})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void apiClient.mediaHosts
                                .disconnectClient(host.id, conn.id)
                                .then(() => loadLibrary())
                            }
                            className="font-semibold text-[#FCA5A5] hover:underline"
                          >
                            Disconnect
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
