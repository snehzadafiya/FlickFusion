import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AiAssistantResponseDto,
  AIJobDto,
  AiServiceStatusDto,
  ChatModerationResultDto,
  ModerationReportDto,
  SemanticSceneHitDto,
  UserRole,
} from '@flickfusion/shared-types';
import type {
  AiAssistantQueryInput,
  AppealReportInput,
  GenerateSubtitlesInput,
  ReviewReportInput,
  SemanticSearchQueryInput,
  TranslateSubtitlesInput,
} from '@flickfusion/validation';
import { env } from '../../config/env.js';
import { toSubtitleDto } from '../../lib/dto.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../../lib/errors.js';
import {
  canUserViewMedia,
  listActiveWatchPartyMediaIds,
} from '../../lib/mediaAccess.js';
import { signMediaStreamToken } from '../../lib/mediaToken.js';
import { prisma } from '../../lib/prisma.js';
import { notifyUser } from '../notifications/notifications.service.js';
import { resolveUploadedSourceFilePath } from '../stream/stream.service.js';
import { getSubtitleFilePayload } from '../subtitles/subtitles.service.js';
import {
  callAiServiceJson,
  computeLocalTextEmbedding,
  cosineSimilarity,
  fetchAiServiceHealth,
} from './aiClient.js';
import {
  indexSubtitleTranscriptChunks,
  isPgvectorAvailable,
  listTranscriptChunksForMedia,
  listTranscriptChunksForMediaIds,
} from './transcriptChunks.repo.js';

function toAiJobDto(row: {
  id: string;
  userId: string;
  mediaId: string | null;
  jobType: AIJobDto['jobType'];
  status: AIJobDto['status'];
  progressPct: number;
  resultData: unknown;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}): AIJobDto {
  return {
    id: row.id,
    userId: row.userId,
    mediaId: row.mediaId,
    jobType: row.jobType,
    status: row.status,
    progressPct: row.progressPct,
    resultData:
      row.resultData && typeof row.resultData === 'object'
        ? (row.resultData as Record<string, unknown>)
        : null,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toReportDto(row: {
  id: string;
  reporterId: string;
  targetUserId: string | null;
  targetType: ModerationReportDto['targetType'];
  targetId: string;
  reason: string;
  details: string | null;
  status: ModerationReportDto['status'];
  appealNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}): ModerationReportDto {
  return {
    id: row.id,
    reporterId: row.reporterId,
    targetUserId: row.targetUserId,
    targetType: row.targetType,
    targetId: row.targetId,
    reason: row.reason,
    details: row.details,
    status: row.status,
    appealNote: row.appealNote,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getAiStatus(): Promise<AiServiceStatusDto> {
  const [health, pgvectorEnabled] = await Promise.all([
    fetchAiServiceHealth(),
    isPgvectorAvailable(),
  ]);

  return {
    aiServiceOnline: Boolean(health && health.status === 'ok'),
    whisperModel: health?.whisper_model ?? env.WHISPER_MODEL_SIZE,
    whisperDevice: health?.whisper_device ?? env.WHISPER_DEVICE,
    llmConfigured: Boolean(health?.llm_configured ?? env.isLlmConfigured),
    llmProvider: health?.llm_provider ?? (env.GEMINI_API_KEY ? 'gemini' : env.OPENAI_API_KEY ? 'openai' : 'local-fallback'),
    pgvectorEnabled,
  };
}

export async function listAiJobsForUser(userId: string, mediaId?: string): Promise<AIJobDto[]> {
  const rows = await prisma.aIJob.findMany({
    where: {
      userId,
      ...(mediaId ? { mediaId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
  return rows.map(toAiJobDto);
}

export async function getAiJobForUser(jobId: string, userId: string): Promise<AIJobDto> {
  const row = await prisma.aIJob.findUnique({ where: { id: jobId } });
  if (!row) throw new NotFoundError('AI job not found');
  if (row.userId !== userId) throw new ForbiddenError('Cannot view another user’s AI job');
  return toAiJobDto(row);
}

async function runTranscriptionBackground(params: {
  jobId: string;
  userId: string;
  mediaId: string;
  mediaTitle: string;
  mediaPathOrUrl: string;
  language?: string;
  modelSize: string;
  isDefault?: boolean;
}) {
  try {
    await prisma.aIJob.update({
      where: { id: params.jobId },
      data: { status: 'PROCESSING', progressPct: 25 },
    });

    const aiRes = await callAiServiceJson<
      {
        media_path_or_url: string;
        language?: string;
        model_size: string;
        media_title: string;
      },
      {
        detected_language: string;
        srt_content: string;
        vtt_content: string;
        cues: Array<{ index: number; start_sec: number; end_sec: number; text: string }>;
      }
    >(
      '/transcribe',
      {
        media_path_or_url: params.mediaPathOrUrl,
        ...(params.language ? { language: params.language } : {}),
        model_size: params.modelSize,
        media_title: params.mediaTitle,
      },
      900_000,
      { throwOnConnectionError: true },
    );

    if (!aiRes) {
      throw new Error(
        'Python AI service is offline or AI_SERVICE_URL is unset. Start `pnpm dev:ai` to generate Faster-Whisper subtitles.',
      );
    }

    await prisma.aIJob.update({
      where: { id: params.jobId },
      data: { progressPct: 80 },
    });

    await fs.mkdir(env.subtitleStorageAbsPath, { recursive: true });
    const fileKey = `${crypto.randomUUID()}.vtt`;
    const absPath = path.resolve(env.subtitleStorageAbsPath, fileKey);
    if (!absPath.startsWith(env.subtitleStorageAbsPath + path.sep)) {
      throw new BadRequestError('Invalid subtitle storage path');
    }
    await fs.writeFile(absPath, aiRes.vtt_content, 'utf8');

    if (params.isDefault) {
      await prisma.subtitle.updateMany({
        where: { mediaId: params.mediaId },
        data: { isDefault: false },
      });
    }

    const langCode = aiRes.detected_language || params.language || 'en';
    const createdSub = await prisma.subtitle.create({
      data: {
        mediaId: params.mediaId,
        language: langCode,
        label: `AI Whisper (${langCode.toUpperCase()})`,
        format: 'VTT',
        source: 'AI_GENERATED',
        fileUrl: `/api/subtitles/${fileKey}`,
        isDefault: Boolean(params.isDefault),
      },
    });

    const updatedSub = await prisma.subtitle.update({
      where: { id: createdSub.id },
      data: { fileUrl: `/api/subtitles/${createdSub.id}/file?v=${fileKey}` },
    });

    const indexedChunks = await indexSubtitleTranscriptChunks({
      mediaId: params.mediaId,
      subtitleId: updatedSub.id,
      rawSubtitleText: aiRes.vtt_content,
    }).catch(() => 0);

    await prisma.aIJob.update({
      where: { id: params.jobId },
      data: {
        status: 'COMPLETED',
        progressPct: 100,
        resultData: {
          subtitleId: updatedSub.id,
          language: langCode,
          cueCount: aiRes.cues.length,
          indexedChunks,
        },
      },
    });

    void notifyUser({
      userId: params.userId,
      type: 'SUBTITLE_READY',
      title: 'AI Subtitles Ready',
      body: `Generated ${aiRes.cues.length} subtitle cues (${langCode.toUpperCase()}) for "${params.mediaTitle}".`,
      payload: { mediaId: params.mediaId, subtitleId: updatedSub.id, jobId: params.jobId },
    });
  } catch (err) {
    await prisma.aIJob
      .update({
        where: { id: params.jobId },
        data: {
          status: 'FAILED',
          errorMessage: err instanceof Error ? err.message.slice(0, 400) : 'Transcription failed',
        },
      })
      .catch(() => undefined);
  }
}

export async function startSubtitleGenerationJob(
  userId: string,
  input: GenerateSubtitlesInput,
): Promise<AIJobDto> {
  const media = await prisma.media.findUnique({
    where: { id: input.mediaId },
    include: { sources: { include: { host: true } } },
  });
  if (!media) throw new NotFoundError('Media item not found');
  if (media.ownerId !== userId) {
    throw new ForbiddenError('Only the media owner can generate AI subtitles');
  }

  const source = media.sources[0];
  if (!source || source.sourceType === 'SAMPLE_DEMO') {
    throw new BadRequestError(
      'AI transcription requires a real uploaded or Windows Media Host video.',
      'NO_MEDIA_SOURCE',
    );
  }

  let mediaPathOrUrl = '';
  if (source.sourceType === 'UPLOADED') {
    if (env.AI_REMOTE_STREAM_FETCH) {
      const { token } = signMediaStreamToken({ userId, mediaId: media.id, sourceId: source.id });
      mediaPathOrUrl = `${env.API_BASE_URL}/api/stream/file/${encodeURIComponent(source.id)}?token=${encodeURIComponent(token)}`;
    } else {
      mediaPathOrUrl = resolveUploadedSourceFilePath(source.filePathOrKey);
    }
  } else if (source.sourceType === 'LOCAL_HOST' && source.host?.localIp && source.host.port) {
    const { token } = signMediaStreamToken({ userId, mediaId: media.id, sourceId: source.id });
    mediaPathOrUrl = `http://${source.host.localIp}:${source.host.port}/stream/${encodeURIComponent(source.id)}?token=${encodeURIComponent(token)}`;
  } else {
    throw new BadRequestError('Media source stream is unavailable for transcription.');
  }

  const job = await prisma.aIJob.create({
    data: {
      userId,
      mediaId: media.id,
      jobType: 'TRANSCRIBE_SUBTITLES',
      status: 'QUEUED',
      progressPct: 10,
      inputPayload: {
        language: input.language ?? 'auto',
        modelSize: input.modelSize,
      },
    },
  });

  if (!env.isTest) {
    void runTranscriptionBackground({
      jobId: job.id,
      userId,
      mediaId: media.id,
      mediaTitle: media.title,
      mediaPathOrUrl,
      language: input.language,
      modelSize: input.modelSize,
      isDefault: input.isDefault,
    });
  }

  return toAiJobDto(job);
}

export async function translateSubtitleTrack(
  userId: string,
  input: TranslateSubtitlesInput,
) {
  const media = await prisma.media.findUnique({ where: { id: input.mediaId } });
  if (!media) throw new NotFoundError('Media item not found');
  if (media.ownerId !== userId) {
    throw new ForbiddenError('Only the media owner can translate subtitles');
  }

  const sourceSub = await prisma.subtitle.findUnique({
    where: { id: input.sourceSubtitleId },
  });
  if (!sourceSub || sourceSub.mediaId !== media.id) {
    throw new NotFoundError('Source subtitle track not found');
  }

  const { content } = await getSubtitleFilePayload(sourceSub.id, { userId });

  const job = await prisma.aIJob.create({
    data: {
      userId,
      mediaId: media.id,
      jobType: 'TRANSLATE_SUBTITLES',
      status: 'PROCESSING',
      progressPct: 40,
      inputPayload: {
        sourceSubtitleId: sourceSub.id,
        targetLanguage: input.targetLanguage,
      },
    },
  });

  try {
    const aiRes = await callAiServiceJson<
      {
        vtt_or_srt_content: string;
        source_language: string;
        target_language: string;
        target_label?: string;
      },
      {
        target_language: string;
        vtt_content: string;
        srt_content: string;
        cues: unknown[];
        provider: string;
      }
    >(
      '/translate',
      {
        vtt_or_srt_content: content,
        source_language: sourceSub.language,
        target_language: input.targetLanguage,
        ...(input.targetLabel ? { target_label: input.targetLabel } : {}),
      },
      90_000,
    );

    if (!aiRes) {
      throw new BadRequestError(
        'Python AI service is offline or AI_SERVICE_URL is unset. Start `pnpm dev:ai` and set GEMINI_API_KEY or OPENAI_API_KEY for subtitle translation.',
        'AI_SERVICE_UNAVAILABLE',
      );
    }

    await fs.mkdir(env.subtitleStorageAbsPath, { recursive: true });
    const fileKey = `${crypto.randomUUID()}.vtt`;
    const absPath = path.resolve(env.subtitleStorageAbsPath, fileKey);
    if (!absPath.startsWith(env.subtitleStorageAbsPath + path.sep)) {
      throw new BadRequestError('Invalid subtitle storage path');
    }
    await fs.writeFile(absPath, aiRes.vtt_content, 'utf8');

    if (input.isDefault) {
      await prisma.subtitle.updateMany({
        where: { mediaId: media.id },
        data: { isDefault: false },
      });
    }

    const label =
      input.targetLabel?.trim() ||
      `AI ${input.targetLanguage.toUpperCase()} (Translated)`;

    const createdSub = await prisma.subtitle.create({
      data: {
        mediaId: media.id,
        language: input.targetLanguage.toLowerCase(),
        label,
        format: 'VTT',
        source: 'AI_TRANSLATED',
        fileUrl: `/api/subtitles/${fileKey}`,
        isDefault: Boolean(input.isDefault),
      },
    });

    const updatedSub = await prisma.subtitle.update({
      where: { id: createdSub.id },
      data: { fileUrl: `/api/subtitles/${createdSub.id}/file?v=${fileKey}` },
    });

    await indexSubtitleTranscriptChunks({
      mediaId: media.id,
      subtitleId: updatedSub.id,
      rawSubtitleText: aiRes.vtt_content,
    }).catch(() => undefined);

    const completedJob = await prisma.aIJob.update({
      where: { id: job.id },
      data: {
        status: 'COMPLETED',
        progressPct: 100,
        resultData: { subtitleId: updatedSub.id, provider: aiRes.provider },
      },
    });

    void notifyUser({
      userId,
      type: 'SUBTITLE_READY',
      title: 'Subtitle Translation Ready',
      body: `Translated "${media.title}" subtitles to ${label}.`,
      payload: { mediaId: media.id, subtitleId: updatedSub.id },
    });

    return {
      subtitle: toSubtitleDto(updatedSub),
      job: toAiJobDto(completedJob),
    };
  } catch (err) {
    await prisma.aIJob.update({
      where: { id: job.id },
      data: {
        status: 'FAILED',
        errorMessage: err instanceof Error ? err.message : 'Translation failed',
      },
    });
    if (err instanceof BadRequestError) throw err;
    throw new BadRequestError(
      err instanceof Error ? err.message : 'Subtitle translation failed',
      'TRANSLATION_FAILED',
    );
  }
}

export async function reindexMediaTranscripts(userId: string, mediaId: string) {
  const media = await prisma.media.findUnique({
    where: { id: mediaId },
    include: { subtitles: true },
  });
  if (!media) throw new NotFoundError('Media item not found');
  if (media.ownerId !== userId) {
    throw new ForbiddenError('Only the media owner can index embeddings');
  }

  let indexedChunks = 0;
  for (const sub of media.subtitles) {
    try {
      const { content } = await getSubtitleFilePayload(sub.id, { userId });
      indexedChunks += await indexSubtitleTranscriptChunks({
        mediaId: media.id,
        subtitleId: sub.id,
        rawSubtitleText: content,
      });
    } catch {
      // Skip unreadable subtitle track cleanly
    }
  }
  return { indexedChunks };
}

async function ensureTranscriptChunksForMedia(mediaId: string, ownerId: string): Promise<void> {
  const existing = await listTranscriptChunksForMedia(mediaId);
  if (existing.length > 0) return;

  const subtitleDelegate = (prisma as unknown as {
    subtitle?: {
      findMany?: (args: Record<string, unknown>) => Promise<Array<{ id: string }>>;
    };
  }).subtitle;
  if (!subtitleDelegate?.findMany) return;

  const subs = await subtitleDelegate.findMany({
    where: { mediaId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    take: 3,
    select: { id: true },
  });

  for (const sub of subs) {
    try {
      const { content } = await getSubtitleFilePayload(sub.id, { userId: ownerId });
      const count = await indexSubtitleTranscriptChunks({
        mediaId,
        subtitleId: sub.id,
        rawSubtitleText: content,
      });
      if (count > 0) break;
    } catch {
      // Skip subtitle files that are unavailable on disk
    }
  }
}

export async function askMovieAssistant(
  userId: string,
  input: AiAssistantQueryInput,
): Promise<AiAssistantResponseDto> {
  const media = await prisma.media.findUnique({
    where: { id: input.mediaId },
    include: { metadata: true },
  });
  if (!media) throw new NotFoundError('Media item not found');
  if (!(await canUserViewMedia(userId, media))) {
    throw new ForbiddenError('You do not have access to this private video');
  }

  await ensureTranscriptChunksForMedia(media.id, media.ownerId);

  // Enforce strict spoiler boundary at DB query level
  const cutoff = Math.max(0, input.currentPositionSec);
  const safeChunks = await listTranscriptChunksForMedia(media.id, cutoff);

  const aiRes = await callAiServiceJson<
    {
      media_id: string;
      title: string;
      question: string;
      current_position_sec: number;
      genres: string[];
      director: string | null;
      cast_names: string[];
      synopsis: string | null;
      transcript_chunks: Array<{
        chunk_index: number;
        start_sec: number;
        end_sec: number;
        text: string;
      }>;
    },
    {
      answer: string;
      cutoff_sec: number;
      spoiler_protected: true;
      citations: Array<{ start_sec: number; end_sec: number; text: string }>;
      provider: string;
      insufficient_context: boolean;
    }
  >(
    '/assistant',
    {
      media_id: media.id,
      title: media.title,
      question: input.question,
      current_position_sec: cutoff,
      genres: media.metadata?.genres ?? [],
      director: media.metadata?.director ?? null,
      cast_names: media.metadata?.castNames ?? [],
      synopsis: media.metadata?.synopsis ?? media.description ?? null,
      transcript_chunks: safeChunks.map((ch) => ({
        chunk_index: ch.chunkIndex,
        start_sec: ch.startSec,
        end_sec: ch.endSec,
        text: ch.text,
      })),
    },
    20_000,
  ).catch(() => null);

  if (aiRes) {
    return {
      answer: aiRes.answer,
      cutoffSec: aiRes.cutoff_sec,
      spoilerProtected: true,
      citations: aiRes.citations.map((c) => ({
        startSec: c.start_sec,
        endSec: c.end_sec,
        text: c.text,
      })),
      provider: aiRes.provider,
      insufficientContext: aiRes.insufficient_context,
    };
  }

  // Local TS fallback when AI microservice is offline
  const qVec = computeLocalTextEmbedding(input.question);
  const scored = safeChunks
    .map((ch) => {
      const vec = ch.embedding.length === 384 ? ch.embedding : computeLocalTextEmbedding(ch.text);
      return { ch, score: cosineSimilarity(qVec, vec) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  if (scored.length === 0 && !media.metadata?.synopsis && !media.description) {
    return {
      answer: `I don't have enough dialogue or metadata for "${media.title}" up to ${Math.floor(cutoff)}s to answer without guessing. Add or generate subtitles first.`,
      cutoffSec: cutoff,
      spoilerProtected: true,
      citations: [],
      provider: 'local-guard',
      insufficientContext: true,
    };
  }

  const lines = scored.map((s) => `• [${Math.floor(s.ch.startSec)}s] ${s.ch.text}`);
  const summary =
    lines.length > 0
      ? `Spoiler-safe highlights up to ${Math.floor(cutoff)}s in "${media.title}":\n${lines.join('\n')}`
      : `Metadata for "${media.title}": ${media.metadata?.synopsis ?? media.description}`;

  return {
    answer: summary,
    cutoffSec: cutoff,
    spoilerProtected: true,
    citations: scored.map((s) => ({
      startSec: s.ch.startSec,
      endSec: s.ch.endSec,
      text: s.ch.text,
    })),
    provider: 'local-extractive',
    insufficientContext: scored.length === 0,
  };
}

export async function runSemanticSceneSearch(
  userId: string,
  input: SemanticSearchQueryInput,
): Promise<{ hits: SemanticSceneHitDto[]; usedPgvector: boolean }> {
  let accessibleMedia: Array<{
    id: string;
    title: string;
    thumbnailUrl: string | null;
    ownerId: string;
  }> = [];

  if (input.mediaId) {
    const target = await prisma.media.findUnique({
      where: { id: input.mediaId },
      select: { id: true, title: true, thumbnailUrl: true, ownerId: true, isPrivate: true },
    });
    if (target && (await canUserViewMedia(userId, target))) {
      accessibleMedia = [
        {
          id: target.id,
          title: target.title,
          thumbnailUrl: target.thumbnailUrl,
          ownerId: target.ownerId,
        },
      ];
    }
  } else {
    const partyMediaIds = await listActiveWatchPartyMediaIds(userId);
    accessibleMedia = await prisma.media.findMany({
      where: {
        OR: [
          { ownerId: userId },
          { isPrivate: false },
          ...(partyMediaIds.length > 0 ? [{ id: { in: partyMediaIds } }] : []),
        ],
      },
      select: { id: true, title: true, thumbnailUrl: true, ownerId: true },
      take: 100,
    });
  }

  if (accessibleMedia.length === 0) {
    return { hits: [], usedPgvector: false };
  }

  const mediaById = new Map(accessibleMedia.map((m) => [m.id, m]));
  let chunks = await listTranscriptChunksForMediaIds(Array.from(mediaById.keys()));
  if (chunks.length === 0 && input.mediaId) {
    await Promise.all(
      accessibleMedia.map((m) => ensureTranscriptChunksForMedia(m.id, m.ownerId)),
    );
    chunks = await listTranscriptChunksForMediaIds(Array.from(mediaById.keys()));
  }
  const usedPgvector = await isPgvectorAvailable();

  if (chunks.length === 0) {
    return { hits: [], usedPgvector };
  }

  const aiRes = await callAiServiceJson<
    {
      query: string;
      chunks: Array<{
        media_id: string;
        media_title: string;
        chunk_index: number;
        start_sec: number;
        end_sec: number;
        text: string;
        embedding: number[];
      }>;
      limit: number;
    },
    {
      hits: Array<{
        media_id: string;
        media_title: string;
        chunk_index: number;
        start_sec: number;
        end_sec: number;
        text: string;
        score: number;
      }>;
    }
  >(
    '/search/semantic',
    {
      query: input.query,
      chunks: chunks.map((ch) => ({
        media_id: ch.mediaId,
        media_title: mediaById.get(ch.mediaId)?.title ?? 'Media',
        chunk_index: ch.chunkIndex,
        start_sec: ch.startSec,
        end_sec: ch.endSec,
        text: ch.text,
        embedding: ch.embedding,
      })),
      limit: input.limit,
    },
    10_000,
  ).catch(() => null);

  if (aiRes) {
    return {
      usedPgvector,
      hits: aiRes.hits.map((h) => ({
        mediaId: h.media_id,
        mediaTitle: h.media_title,
        thumbnailUrl: mediaById.get(h.media_id)?.thumbnailUrl ?? null,
        chunkIndex: h.chunk_index,
        startSec: h.start_sec,
        endSec: h.end_sec,
        text: h.text,
        score: h.score,
      })),
    };
  }

  // Fallback local semantic search
  const qVec = computeLocalTextEmbedding(input.query);
  const terms = input.query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const hits: SemanticSceneHitDto[] = chunks
    .map((ch) => {
      const vec = ch.embedding.length === 384 ? ch.embedding : computeLocalTextEmbedding(ch.text);
      let score = cosineSimilarity(qVec, vec);
      const lower = ch.text.toLowerCase();
      for (const t of terms) {
        if (lower.includes(t)) score += 0.1;
      }
      const m = mediaById.get(ch.mediaId);
      return {
        mediaId: ch.mediaId,
        mediaTitle: m?.title ?? 'Media',
        thumbnailUrl: m?.thumbnailUrl ?? null,
        chunkIndex: ch.chunkIndex,
        startSec: ch.startSec,
        endSec: ch.endSec,
        text: ch.text,
        score: Number(score.toFixed(4)),
      };
    })
    .filter((h) => h.score > 0.04)
    .sort((a, b) => b.score - a.score)
    .slice(0, input.limit);

  return { hits, usedPgvector };
}

export async function moderateChatText(content: string): Promise<ChatModerationResultDto> {
  const aiRes = await callAiServiceJson<{ content: string }, ChatModerationResultDto>(
    '/moderate',
    { content },
    5_000,
  ).catch(() => null);

  if (aiRes) return aiRes;

  const lower = content.toLowerCase();
  const abusive = /\b(kill\s+your\s*self|kys|go\s+die|idiot)\b/i.test(lower);
  const link = /https?:\/\/(?:bit\.ly|tinyurl\.com|is\.gd|\d{1,3}(?:\.\d{1,3}){3})/i.test(lower);
  if (!abusive && !link) {
    return {
      flagged: false,
      severity: 'NONE',
      categories: [],
      confidence: 0.05,
      explanation: 'No policy issues detected.',
      recommendation: 'ALLOW',
    };
  }
  const categories = [
    ...(abusive ? ['harassment_or_abuse'] : []),
    ...(link ? ['suspicious_link'] : []),
  ];
  return {
    flagged: true,
    severity: 'HIGH',
    categories,
    confidence: 0.82,
    explanation: 'Advisory safety flag triggered — human review recommended.',
    recommendation: 'FLAG_FOR_REVIEW',
  };
}

export async function submitReportAppeal(
  userId: string,
  reportId: string,
  input: AppealReportInput,
): Promise<ModerationReportDto> {
  const report = await prisma.report.findUnique({ where: { id: reportId } });
  if (!report) throw new NotFoundError('Moderation report not found');
  if (report.reporterId !== userId && report.targetUserId !== userId) {
    throw new ForbiddenError('Only involved users can appeal this report');
  }

  const updated = await prisma.report.update({
    where: { id: reportId },
    data: {
      status: 'APPEALED',
      appealNote: input.appealNote,
    },
  });
  return toReportDto(updated);
}

export async function listModerationQueue(role: UserRole, userId: string): Promise<ModerationReportDto[]> {
  const isStaff = role === 'ADMIN' || role === 'MODERATOR';
  const rows = await prisma.report.findMany({
    where: isStaff
      ? { status: { in: ['OPEN', 'UNDER_REVIEW', 'APPEALED'] } }
      : { OR: [{ reporterId: userId }, { targetUserId: userId }] },
    orderBy: { createdAt: 'desc' },
    take: 40,
  });
  return rows.map(toReportDto);
}

export async function reviewModerationReport(
  role: UserRole,
  reportId: string,
  input: ReviewReportInput,
): Promise<ModerationReportDto> {
  if (role !== 'ADMIN' && role !== 'MODERATOR') {
    throw new ForbiddenError('Human review actions require Moderator or Admin privileges');
  }
  const report = await prisma.report.findUnique({ where: { id: reportId } });
  if (!report) throw new NotFoundError('Moderation report not found');

  const updated = await prisma.report.update({
    where: { id: reportId },
    data: {
      status: input.status,
      ...(input.note ? { details: `${report.details ? `${report.details}\n` : ''}Reviewer: ${input.note}` } : {}),
    },
  });
  return toReportDto(updated);
}
