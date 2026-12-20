import type {
  MediaItemDto,
  RecommendationItemDto,
  RecommendationResponseDto,
} from '@flickfusion/shared-types';
import { toMediaItemDto } from '../../lib/dto.js';
import { prisma } from '../../lib/prisma.js';
import { callAiServiceJson } from '../ai/aiClient.js';

interface AiRecommenderRequestPayload {
  user_id: string;
  preferred_language: string;
  catalog: Array<{
    media_id: string;
    title: string;
    description: string;
    media_type: string;
    genres: string[];
    cast_names: string[];
    director: string | null;
    language: string | null;
    synopsis: string | null;
    tags: string[];
    popularity_score: number;
    release_year: number | null;
  }>;
  user_interactions: Array<{
    user_id: string;
    media_id: string;
    completed: boolean;
    watch_ratio: number;
    is_favourite: boolean;
    rating_score: number | null;
  }>;
  peer_interactions: Array<{
    user_id: string;
    media_id: string;
    completed: boolean;
    watch_ratio: number;
    is_favourite: boolean;
    rating_score: number | null;
  }>;
  limit: number;
}

interface AiRecommenderResponsePayload {
  items: Array<{
    media_id: string;
    score: number;
    reason: string;
    strategy: 'content-tfidf' | 'hybrid-collaborative' | 'cold-start';
  }>;
  strategy: string;
}

function buildFallbackRecommendations(
  catalogDtos: MediaItemDto[],
  likedGenres: Set<string>,
  watchedIds: Set<string>,
  limit: number,
): RecommendationResponseDto {
  const candidates = catalogDtos.filter((m) => !watchedIds.has(m.id) || likedGenres.size === 0);
  const scored: RecommendationItemDto[] = candidates.map((media) => {
    const genres = media.metadata?.genres ?? [];
    const genreOverlap = genres.filter((g) => likedGenres.has(g.toLowerCase())).length;
    const score = Number(
      (
        (genreOverlap > 0 ? 0.55 + genreOverlap * 0.18 : 0.2) +
        (media.isFavourite ? 0.15 : 0) +
        (!media.isSampleDemo ? 0.12 : 0)
      ).toFixed(4),
    );
    const reason =
      genreOverlap > 0
        ? `Matches your ${genres.find((g) => likedGenres.has(g.toLowerCase())) ?? 'favourite'} taste`
        : media.metadata?.genres?.[0]
          ? `Popular ${media.metadata.genres[0]} pick on FlickFusion`
          : 'Recommended starter pick';

    return {
      media,
      score,
      reason,
      strategy: likedGenres.size > 0 ? 'content-tfidf' : 'cold-start',
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return {
    items: scored.slice(0, limit),
    strategy: likedGenres.size > 0 ? 'content-tfidf' : 'cold-start',
    aiServiceUsed: false,
  };
}

export async function getPersonalizedRecommendations(
  userId: string,
  limit = 12,
): Promise<RecommendationResponseDto> {
  const [userPref, catalogRows, userHist, userFavs, userRatings, peerHist, peerFavs, peerRatings] =
    await Promise.all([
      prisma.userPreference
        .findUnique({ where: { userId }, select: { preferredSubtitleLang: true } })
        .catch(() => null),
      prisma.media.findMany({
        where: { OR: [{ ownerId: userId }, { isPrivate: false }] },
        include: {
          metadata: true,
          sources: { include: { host: true } },
          subtitles: true,
          favourites: { where: { userId } },
          watchHistory: { where: { userId } },
          _count: { select: { watchHistory: true, favourites: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.watchHistory.findMany({ where: { userId } }).catch(() => []),
      prisma.favourite.findMany({ where: { userId } }).catch(() => []),
      prisma.rating.findMany({ where: { userId } }).catch(() => []),
      prisma.watchHistory
        .findMany({ where: { userId: { not: userId } }, take: 250 })
        .catch(() => []),
      prisma.favourite
        .findMany({ where: { userId: { not: userId } }, take: 250 })
        .catch(() => []),
      prisma.rating
        .findMany({ where: { userId: { not: userId } }, take: 250 })
        .catch(() => []),
    ]);

  if (catalogRows.length === 0) {
    return { items: [], strategy: 'cold-start', aiServiceUsed: false };
  }

  const dtoById = new Map<string, MediaItemDto>();
  for (const row of catalogRows) {
    dtoById.set(row.id, toMediaItemDto(row));
  }

  const favIds = new Set(userFavs.map((f) => f.mediaId));
  const ratingMap = new Map(userRatings.map((r) => [r.mediaId, r.score]));
  const histMap = new Map(userHist.map((h) => [h.mediaId, h]));
  const interactedIds = new Set([...favIds, ...ratingMap.keys(), ...histMap.keys()]);

  const userInteractions = Array.from(interactedIds).map((mediaId) => {
    const h = histMap.get(mediaId);
    const ratio = h && h.durationSec > 0 ? Math.min(1, h.positionSec / h.durationSec) : 0;
    return {
      user_id: userId,
      media_id: mediaId,
      completed: Boolean(h?.completed),
      watch_ratio: ratio,
      is_favourite: favIds.has(mediaId),
      rating_score: ratingMap.get(mediaId) ?? null,
    };
  });

  // Merge peer interactions by (userId, mediaId)
  const peerKeyMap = new Map<
    string,
    AiRecommenderRequestPayload['peer_interactions'][0]
  >();
  for (const h of peerHist) {
    const k = `${h.userId}:${h.mediaId}`;
    peerKeyMap.set(k, {
      user_id: h.userId,
      media_id: h.mediaId,
      completed: h.completed,
      watch_ratio: h.durationSec > 0 ? Math.min(1, h.positionSec / h.durationSec) : 0,
      is_favourite: false,
      rating_score: null,
    });
  }
  for (const f of peerFavs) {
    const k = `${f.userId}:${f.mediaId}`;
    const existing = peerKeyMap.get(k);
    if (existing) {
      existing.is_favourite = true;
    } else {
      peerKeyMap.set(k, {
        user_id: f.userId,
        media_id: f.mediaId,
        completed: false,
        watch_ratio: 0,
        is_favourite: true,
        rating_score: null,
      });
    }
  }
  for (const r of peerRatings) {
    const k = `${r.userId}:${r.mediaId}`;
    const existing = peerKeyMap.get(k);
    if (existing) {
      existing.rating_score = r.score;
    } else {
      peerKeyMap.set(k, {
        user_id: r.userId,
        media_id: r.mediaId,
        completed: false,
        watch_ratio: 0,
        is_favourite: false,
        rating_score: r.score,
      });
    }
  }

  const aiPayload: AiRecommenderRequestPayload = {
    user_id: userId,
    preferred_language: userPref?.preferredSubtitleLang ?? 'en',
    catalog: catalogRows.map((m) => ({
      media_id: m.id,
      title: m.title,
      description: m.description ?? '',
      media_type: m.mediaType,
      genres: m.metadata?.genres ?? [],
      cast_names: m.metadata?.castNames ?? [],
      director: m.metadata?.director ?? null,
      language: m.metadata?.language ?? null,
      synopsis: m.metadata?.synopsis ?? null,
      tags: m.metadata?.tags ?? [],
      popularity_score: (m._count?.watchHistory ?? 0) * 0.4 + (m._count?.favourites ?? 0) * 0.6,
      release_year: m.releaseYear,
    })),
    user_interactions: userInteractions,
    peer_interactions: Array.from(peerKeyMap.values()),
    limit,
  };

  const aiRes = await callAiServiceJson<AiRecommenderRequestPayload, AiRecommenderResponsePayload>(
    '/recommendations',
    aiPayload,
    10_000,
  ).catch(() => null);

  if (aiRes && Array.isArray(aiRes.items)) {
    const mapped: RecommendationItemDto[] = [];
    for (const rec of aiRes.items) {
      const media = dtoById.get(rec.media_id);
      if (!media) continue;
      mapped.push({
        media,
        score: rec.score,
        reason: rec.reason,
        strategy: rec.strategy,
      });
    }
    if (mapped.length > 0) {
      return {
        items: mapped,
        strategy: aiRes.strategy,
        aiServiceUsed: true,
      };
    }
  }

  const likedGenres = new Set<string>();
  for (const row of catalogRows) {
    if (favIds.has(row.id) || (ratingMap.get(row.id) ?? 0) >= 4 || histMap.has(row.id)) {
      for (const g of row.metadata?.genres ?? []) {
        likedGenres.add(g.toLowerCase());
      }
    }
  }
  const completedIds = new Set(userHist.filter((h) => h.completed).map((h) => h.mediaId));
  return buildFallbackRecommendations(
    Array.from(dtoById.values()),
    likedGenres,
    completedIds,
    limit,
  );
}
