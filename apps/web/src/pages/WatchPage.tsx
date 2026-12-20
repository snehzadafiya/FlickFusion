import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Captions, Heart, Plus, Trash2 } from 'lucide-react';
import { FlickFusionApiError } from '@flickfusion/api-client';
import type {
  CollectionDto,
  MediaItemDto,
  PlaylistDto,
  StreamAccessDto,
} from '@flickfusion/shared-types';
import { MediaAiStudioPanel } from '../components/ai/MediaAiStudioPanel';
import { VideoPlayer } from '../components/player/VideoPlayer';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/toastContext';
import { apiClient, resolveMediaAssetUrl } from '../lib/api';
import { useAuthStore } from '../store/authStore';

export function WatchPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const { user } = useAuthStore();
  const { showToast } = useToast();
  const jumpParamSec = Number(searchParams.get('t') ?? '0');

  const [media, setMedia] = useState<MediaItemDto | null>(null);
  const [livePositionSec, setLivePositionSec] = useState(0);
  const [seekRequest, setSeekRequest] = useState<{ seq: number; sec: number } | null>(null);
  const [stream, setStream] = useState<StreamAccessDto | null>(null);
  const [collections, setCollections] = useState<CollectionDto[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamMode, setStreamMode] = useState<'auto' | 'lan' | 'relay'>('auto');
  const [subLang, setSubLang] = useState('en');
  const [subLabel, setSubLabel] = useState('English');

  const fetchWatchData = useCallback(async (mediaId: string, mode: 'auto' | 'lan' | 'relay') => {
    const [mediaRes, colRes, plRes] = await Promise.all([
      apiClient.media.get(mediaId),
      apiClient.media.collections.list(),
      apiClient.media.playlists.list(),
    ]);
    let access: StreamAccessDto | null = null;
    let streamErr: string | null = null;
    try {
      access = await apiClient.stream.getAccess(mediaId, { mode });
    } catch (err) {
      streamErr = err instanceof FlickFusionApiError ? err.message : 'Stream unavailable';
    }
    return {
      media: mediaRes.media,
      collections: colRes.collections,
      playlists: plRes.playlists,
      stream: access,
      streamError: streamErr,
    };
  }, []);

  const loadData = useCallback(async () => {
    if (!id) return;
    try {
      const snap = await fetchWatchData(id, streamMode);
      setMedia(snap.media);
      setCollections(snap.collections);
      setPlaylists(snap.playlists);
      setStream(snap.stream);
      setStreamError(snap.streamError);
    } catch (err) {
      setStreamError(err instanceof FlickFusionApiError ? err.message : 'Could not load media');
    } finally {
      setLoading(false);
    }
  }, [id, streamMode, fetchWatchData]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    fetchWatchData(id, streamMode)
      .then((snap) => {
        if (!active) return;
        setMedia(snap.media);
        setCollections(snap.collections);
        setPlaylists(snap.playlists);
        setStream(snap.stream);
        setStreamError(snap.streamError);
      })
      .catch((err) => {
        if (active) {
          setStreamError(err instanceof FlickFusionApiError ? err.message : 'Could not load media');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, streamMode, fetchWatchData]);

  const handleProgressSave = useCallback(
    (positionSec: number, durationSec: number) => {
      if (!id) return;
      void apiClient.media.updateProgress(id, { positionSec, durationSec }).catch(() => undefined);
    },
    [id],
  );

  const handleToggleFav = async () => {
    if (!media) return;
    const res = await apiClient.media.toggleFavourite(media.id);
    setMedia({ ...media, isFavourite: res.isFavourite });
    showToast({
      title: res.isFavourite ? 'Added to Favourites' : 'Removed from Favourites',
      variant: 'success',
    });
  };

  const handleUploadSubtitle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !media) return;
    const form = new FormData();
    form.append('subtitle', file);
    form.append('language', subLang);
    form.append('label', subLabel);
    try {
      await apiClient.subtitles.upload(media.id, form);
      showToast({ title: 'Subtitle track uploaded', variant: 'success' });
      await loadData();
    } catch (err) {
      showToast({
        title: 'Subtitle upload failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Use .srt or .vtt files',
        variant: 'error',
      });
    } finally {
      e.target.value = '';
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-8">
        <Skeleton className="aspect-video w-full rounded-2xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
      </div>
    );
  }

  if (!media) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <div className="ff-glass rounded-2xl p-8 text-center">
          <p className="text-sm text-[#FCA5A5]">{streamError || 'Media not found.'}</p>
          <Link to="/library" className="mt-4 inline-block text-xs font-semibold text-[#A855F7]">
            ← Back to Library
          </Link>
        </div>
      </div>
    );
  }

  const primarySource = media.sources[0];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <div className="flex items-center justify-between gap-3">
        <Link
          to="/library"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#94A3B8] hover:text-[#F8FAFC]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Library</span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {primarySource?.sourceType === 'LOCAL_HOST' && (
            <div className="inline-flex rounded-xl bg-[#1C2033] p-1 text-[11px] ring-1 ring-white/10">
              {(['auto', 'lan', 'relay'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setStreamMode(m)}
                  className={`rounded-lg px-2.5 py-1 font-semibold ${
                    streamMode === m ? 'bg-[#8B5CF6] text-white' : 'text-[#94A3B8]'
                  }`}
                >
                  {m === 'auto' ? 'Auto' : m === 'lan' ? 'Direct LAN' : 'Remote Relay'}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => void handleToggleFav()}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ring-1 transition ${
              media.isFavourite
                ? 'bg-[#EC4899]/20 text-[#EC4899] ring-[#EC4899]/40'
                : 'bg-[#1C2033] text-[#94A3B8] ring-white/10'
            }`}
          >
            <Heart className="h-4 w-4" />
            <span>{media.isFavourite ? 'Favourited' : 'Add to Favourites'}</span>
          </button>
        </div>
      </div>

      {stream ? (
        <VideoPlayer
          src={resolveMediaAssetUrl(stream.streamUrl) ?? stream.streamUrl}
          streamType={stream.streamType}
          poster={resolveMediaAssetUrl(stream.thumbnailUrl)}
          subtitles={stream.subtitles}
          initialPositionSec={
            Number.isFinite(jumpParamSec) && jumpParamSec > 0
              ? jumpParamSec
              : (media.watchProgress?.positionSec ?? 0)
          }
          seekRequest={seekRequest}
          onTimeUpdate={(sec) => setLivePositionSec(sec)}
          title={media.title}
          onProgressSave={handleProgressSave}
        />
      ) : (
        <div className="ff-glass flex aspect-video flex-col items-center justify-center rounded-2xl p-6 text-center">
          <p className="font-display text-lg font-bold text-[#F8FAFC]">Playback Unavailable</p>
          <p className="mt-2 max-w-lg text-sm text-[#94A3B8]">{streamError}</p>
        </div>
      )}

      {/* Details & Organization */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="ff-glass space-y-4 rounded-2xl p-5 lg:col-span-2">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">{media.title}</h1>
            {media.description && (
              <p className="mt-1.5 text-sm text-[#94A3B8]">{media.description}</p>
            )}
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            {primarySource?.containerFormat && (
              <span className="rounded-lg bg-[#1C2033] px-2.5 py-1 text-[#F8FAFC]">
                Format: {primarySource.containerFormat.toUpperCase()}
              </span>
            )}
            {primarySource?.width && primarySource?.height && (
              <span className="rounded-lg bg-[#1C2033] px-2.5 py-1 text-[#F8FAFC]">
                {primarySource.width}×{primarySource.height}
              </span>
            )}
            {primarySource?.videoCodec && (
              <span className="rounded-lg bg-[#1C2033] px-2.5 py-1 text-[#94A3B8]">
                Video: {primarySource.videoCodec}
              </span>
            )}
            {primarySource?.audioCodec && (
              <span className="rounded-lg bg-[#1C2033] px-2.5 py-1 text-[#94A3B8]">
                Audio: {primarySource.audioCodec}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-white/10 pt-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Add to Collection</label>
              <select
                defaultValue=""
                onChange={(e) => {
                  const colId = e.target.value;
                  if (!colId) return;
                  void apiClient.media.collections
                    .addItem(colId, media.id)
                    .then(() => showToast({ title: 'Added to collection', variant: 'success' }));
                }}
                className="w-full rounded-xl bg-[#1C2033] px-3 py-2 text-xs text-[#F8FAFC]"
              >
                <option value="">Select collection...</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Add to Playlist</label>
              <select
                defaultValue=""
                onChange={(e) => {
                  const plId = e.target.value;
                  if (!plId) return;
                  void apiClient.media.playlists
                    .addItem(plId, media.id)
                    .then(() => showToast({ title: 'Added to playlist', variant: 'success' }));
                }}
                className="w-full rounded-xl bg-[#1C2033] px-3 py-2 text-xs text-[#F8FAFC]"
              >
                <option value="">Select playlist...</option>
                {playlists.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Subtitles Manager */}
        <div className="ff-glass space-y-4 rounded-2xl p-5">
          <div className="flex items-center gap-2">
            <Captions className="h-5 w-5 text-[#A855F7]" />
            <h2 className="font-display text-base font-bold text-[#F8FAFC]">Subtitles (.srt / .vtt)</h2>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={subLang}
              onChange={(e) => setSubLang(e.target.value)}
              placeholder="en"
              className="rounded-xl bg-[#1C2033] px-3 py-2 text-xs text-[#F8FAFC]"
            />
            <input
              type="text"
              value={subLabel}
              onChange={(e) => setSubLabel(e.target.value)}
              placeholder="English"
              className="rounded-xl bg-[#1C2033] px-3 py-2 text-xs text-[#F8FAFC]"
            />
          </div>

          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#8B5CF6]/20 px-4 py-2.5 text-xs font-semibold text-[#A855F7] ring-1 ring-[#8B5CF6]/40 hover:bg-[#8B5CF6]/30">
            <Plus className="h-4 w-4" />
            <span>Upload Subtitle File</span>
            <input
              type="file"
              accept=".srt,.vtt"
              onChange={(e) => void handleUploadSubtitle(e)}
              className="hidden"
            />
          </label>

          <div className="space-y-2">
            {media.subtitles.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">No subtitles attached yet.</p>
            ) : (
              media.subtitles.map((sub) => (
                <div
                  key={sub.id}
                  className="flex items-center justify-between rounded-xl bg-[#1C2033] px-3 py-2 text-xs"
                >
                  <span>
                    {sub.label} ({sub.language} · {sub.format})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void apiClient.subtitles.remove(sub.id).then(() => loadData())
                    }
                    className="text-[#94A3B8] hover:text-[#EF4444]"
                    aria-label="Delete subtitle"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <MediaAiStudioPanel
        mediaId={media.id}
        mediaTitle={media.title}
        isOwner={Boolean(user?.id && media.ownerId === user.id)}
        subtitles={stream?.subtitles ?? media.subtitles}
        currentPositionSec={livePositionSec || media.watchProgress?.positionSec || 0}
        onSeekToSec={(sec) => setSeekRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, sec }))}
        onSubtitlesUpdated={() => loadData()}
      />
    </div>
  );
}
