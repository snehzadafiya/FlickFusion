export interface SyncPlaybackProjectionInput {
  isPlaying: boolean;
  positionSec: number;
  playbackRate: number;
  serverTimeMs: number;
}

export interface DriftCorrectionDecision {
  driftSec: number;
  action: 'none' | 'seek';
  targetPositionSec: number;
}

/** Projects authoritative server playback position at `nowServerMs`. */
export function projectPlaybackPosition(
  state: SyncPlaybackProjectionInput,
  nowServerMs: number,
): number {
  if (!state.isPlaying) {
    return Math.max(0, state.positionSec);
  }
  const elapsedSec = Math.max(0, (nowServerMs - state.serverTimeMs) / 1000);
  const rate = state.playbackRate > 0 ? state.playbackRate : 1;
  return Math.max(0, state.positionSec + elapsedSec * rate);
}

/** Determines whether client playback has drifted past the sync tolerance window. */
export function computeDriftCorrection(
  localPositionSec: number,
  targetPositionSec: number,
  toleranceSec = 0.85,
): DriftCorrectionDecision {
  const driftSec = targetPositionSec - localPositionSec;
  if (Math.abs(driftSec) < toleranceSec) {
    return { driftSec, action: 'none', targetPositionSec };
  }
  return { driftSec, action: 'seek', targetPositionSec };
}

export async function measureBestClockOffsetMs(
  pingServerTime: () => Promise<number | null>,
  samples = 3,
): Promise<number | null> {
  let bestRtt = Number.POSITIVE_INFINITY;
  let bestOffset: number | null = null;

  for (let i = 0; i < samples; i++) {
    const t0 = Date.now();
    const serverTimeMs = await pingServerTime().catch(() => null);
    const t1 = Date.now();
    if (typeof serverTimeMs === 'number' && Number.isFinite(serverTimeMs)) {
      const rtt = Math.max(0, t1 - t0);
      if (rtt < bestRtt) {
        bestRtt = rtt;
        bestOffset = serverTimeMs - (t0 + rtt / 2);
      }
    }
    if (i < samples - 1) {
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
  }

  return bestOffset;
}

/** Bounded LRU-like event ID deduplication helper for Socket.IO control messages. */
export class EventDeduplicator {
  private readonly seen = new Set<string>();

  constructor(private readonly maxEntries = 500) {}

  public hasSeenOrAdd(eventId: string | undefined): boolean {
    if (!eventId) return false;
    if (this.seen.has(eventId)) return true;
    this.seen.add(eventId);
    if (this.seen.size > this.maxEntries) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) {
        this.seen.delete(oldest);
      }
    }
    return false;
  }
}
