import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, Play } from 'lucide-react';
import type { WatchHistoryEntryDto } from '@flickfusion/shared-types';
import { Skeleton } from '../components/ui/Skeleton';
import { apiClient } from '../lib/api';
import { useAuthStore } from '../store/authStore';

export function HistoryPage() {
  const { user } = useAuthStore();
  const [items, setItems] = useState<WatchHistoryEntryDto[]>([]);
  const [loading, setLoading] = useState(Boolean(user));

  useEffect(() => {
    if (!user) return;
    apiClient.media
      .history()
      .then((res) => setItems(res.items))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [user]);

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl p-6 text-center">
        <div className="ff-glass rounded-2xl p-8">
          <h1 className="font-display text-xl font-bold text-[#F8FAFC]">Watch History</h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Sign in to view your synced playback resume history.
          </p>
          <Link
            to="/login"
            className="mt-4 inline-block rounded-xl bg-[#8B5CF6] px-5 py-2 text-xs font-semibold text-white"
          >
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">Watch History</h1>
        <p className="text-xs text-[#94A3B8]">Resume playback from your exact last position.</p>
      </div>

      {loading ? (
        <Skeleton className="h-44 w-full" />
      ) : items.length === 0 ? (
        <div className="ff-glass rounded-2xl p-8 text-center">
          <Clock className="mx-auto h-8 w-8 text-[#8B5CF6]" />
          <p className="mt-3 text-sm font-semibold text-[#F8FAFC]">No watch history yet</p>
          <Link to="/library" className="mt-3 inline-block text-xs font-semibold text-[#A855F7]">
            Browse Media Library →
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((entry) => {
            const pct =
              entry.durationSec > 0
                ? Math.min(100, Math.round((entry.positionSec / entry.durationSec) * 100))
                : 0;
            return (
              <div
                key={entry.id}
                className="ff-glass flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-base font-bold text-[#F8FAFC]">
                    {entry.media.title}
                  </p>
                  <p className="text-xs text-[#94A3B8]">
                    {entry.completed ? 'Completed' : `${pct}% watched`} · Last watched{' '}
                    {new Date(entry.lastWatched).toLocaleString()}
                  </p>
                  <div className="mt-2 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-[#0B0D17]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <Link
                  to={`/watch/${entry.media.id}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-4 py-2 text-xs font-semibold text-white"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{entry.completed ? 'Watch Again' : 'Resume'}</span>
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
