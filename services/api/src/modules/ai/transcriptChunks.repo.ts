import { parseSubtitleCues } from '@flickfusion/config';
import { prisma } from '../../lib/prisma.js';
import { callAiServiceJson, computeLocalTextEmbedding } from './aiClient.js';

export interface StoredTranscriptChunk {
  id: string;
  mediaId: string;
  subtitleId: string | null;
  chunkIndex: number;
  startSec: number;
  endSec: number;
  text: string;
  embedding: number[];
}

interface TranscriptChunkDelegate {
  deleteMany: (args: { where: Record<string, unknown> }) => Promise<{ count: number }>;
  createMany: (args: {
    data: Array<{
      mediaId: string;
      subtitleId: string | null;
      chunkIndex: number;
      startSec: number;
      endSec: number;
      text: string;
      embedding: number[];
    }>;
  }) => Promise<{ count: number }>;
  findMany: (args: {
    where: Record<string, unknown>;
    orderBy?: Array<Record<string, 'asc' | 'desc'>>;
    take?: number;
  }) => Promise<StoredTranscriptChunk[]>;
}

function getChunkDelegate(): TranscriptChunkDelegate | null {
  const client = prisma as unknown as { transcriptChunk?: TranscriptChunkDelegate };
  return client.transcriptChunk ?? null;
}

let pgvectorChecked: boolean | null = null;

export async function isPgvectorAvailable(): Promise<boolean> {
  if (pgvectorChecked !== null) return pgvectorChecked;
  try {
    const rows = (await prisma.$queryRawUnsafe(
      "SELECT extname FROM pg_extension WHERE extname = 'vector'",
    )) as Array<{ extname: string }>;
    pgvectorChecked = Array.isArray(rows) && rows.length > 0;
  } catch {
    pgvectorChecked = false;
  }
  return pgvectorChecked;
}

export async function generateChunkEmbeddings(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const aiRes = await callAiServiceJson<{ texts: string[] }, { vectors: number[][] }>(
    '/embeddings',
    { texts },
    15_000,
  ).catch(() => null);
  if (aiRes?.vectors && aiRes.vectors.length === texts.length) {
    return aiRes.vectors;
  }
  return texts.map((t) => computeLocalTextEmbedding(t));
}

export async function indexSubtitleTranscriptChunks(params: {
  mediaId: string;
  subtitleId: string;
  rawSubtitleText: string;
}): Promise<number> {
  const delegate = getChunkDelegate();
  if (!delegate) return 0;

  const cues = parseSubtitleCues(params.rawSubtitleText);
  await delegate.deleteMany({
    where: { mediaId: params.mediaId, subtitleId: params.subtitleId },
  });

  if (cues.length === 0) {
    return 0;
  }

  // Group every 1–3 adjacent cues (~<= 220 chars) into coherent searchable scene chunks
  const grouped: Array<{ startSec: number; endSec: number; text: string }> = [];
  for (const cue of cues) {
    const last = grouped[grouped.length - 1];
    if (
      last &&
      last.text.length + cue.text.length < 220 &&
      cue.startSec - last.endSec <= 4
    ) {
      last.endSec = cue.endSec;
      last.text = `${last.text} ${cue.text}`.trim();
    } else {
      grouped.push({ startSec: cue.startSec, endSec: cue.endSec, text: cue.text.trim() });
    }
  }

  const embeddings = await generateChunkEmbeddings(grouped.map((g) => g.text));
  const rows = grouped.map((g, idx) => ({
    mediaId: params.mediaId,
    subtitleId: params.subtitleId,
    chunkIndex: idx,
    startSec: g.startSec,
    endSec: g.endSec,
    text: g.text,
    embedding: embeddings[idx] ?? [],
  }));

  await delegate.createMany({ data: rows });
  return rows.length;
}

export async function listTranscriptChunksForMedia(
  mediaId: string,
  maxStartSec?: number,
): Promise<StoredTranscriptChunk[]> {
  const delegate = getChunkDelegate();
  if (!delegate) return [];

  return delegate.findMany({
    where: {
      mediaId,
      ...(maxStartSec !== undefined ? { startSec: { lte: maxStartSec } } : {}),
    },
    orderBy: [{ startSec: 'asc' }, { chunkIndex: 'asc' }],
    take: 500,
  });
}

export async function listTranscriptChunksForMediaIds(
  mediaIds: string[],
): Promise<StoredTranscriptChunk[]> {
  const delegate = getChunkDelegate();
  if (!delegate || mediaIds.length === 0) return [];

  return delegate.findMany({
    where: { mediaId: { in: mediaIds } },
    orderBy: [{ startSec: 'asc' }],
    take: 1500,
  });
}

export async function deleteTranscriptChunksForSubtitle(subtitleId: string): Promise<void> {
  const delegate = getChunkDelegate();
  if (!delegate) return;
  await delegate.deleteMany({ where: { subtitleId } }).catch(() => undefined);
}
