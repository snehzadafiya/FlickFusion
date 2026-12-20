import http from 'node:http';
import https from 'node:https';
import { env } from '../../config/env.js';

export interface AiServiceHealthPayload {
  status: string;
  whisper_model?: string;
  whisper_device?: string;
  ffmpeg_available?: boolean;
  llm_configured?: boolean;
  llm_provider?: 'gemini' | 'openai' | 'local-fallback';
}

function getEffectiveAiBaseUrl(): string | null {
  const configured = env.AI_SERVICE_URL.trim().replace(/\/+$/, '');
  return configured || null;
}

function requestJsonNative(
  fullUrl: string,
  payloadStr: string,
  timeoutMs: number,
): Promise<{ statusCode: number; bodyText: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(fullUrl);
    const transport = parsed.protocol === 'https:' ? https : http;
    const req = transport.request(
      parsed,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payloadStr, 'utf8'),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 500,
            bodyText: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error(`AI service request timed out after ${Math.round(timeoutMs / 1000)}s`));
    });
    req.on('error', (err) => reject(err));
    req.write(payloadStr);
    req.end();
  });
}

export async function callAiServiceJson<TReq, TRes>(
  endpointPath: string,
  body: TReq,
  timeoutMs = 15_000,
  options?: { throwOnConnectionError?: boolean },
): Promise<TRes | null> {
  const baseUrl = getEffectiveAiBaseUrl();
  if (!baseUrl) {
    return null;
  }

  try {
    const payloadStr = JSON.stringify(body);
    const { statusCode, bodyText } = await requestJsonNative(
      `${baseUrl}${endpointPath}`,
      payloadStr,
      timeoutMs,
    );
    if (statusCode < 200 || statusCode >= 300) {
      throw new Error(`AI service ${endpointPath} returned HTTP ${statusCode}: ${bodyText.slice(0, 240)}`);
    }
    return JSON.parse(bodyText) as TRes;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('AI service ')) {
      throw err;
    }
    if (options?.throwOnConnectionError) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Could not reach AI service at ${baseUrl}: ${msg}`);
    }
    return null;
  }
}

export async function fetchAiServiceHealth(): Promise<AiServiceHealthPayload | null> {
  const baseUrl = getEffectiveAiBaseUrl();
  if (!baseUrl) {
    return null;
  }

  try {
    const res = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as AiServiceHealthPayload;
  } catch {
    return null;
  }
}

// Local 384-dim deterministic hashing vector fallback when Python AI service is offline
const LOCAL_DIM = 384;

function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function computeLocalTextEmbedding(text: string): number[] {
  const vec = new Array<number>(LOCAL_DIM).fill(0);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  for (let i = 0; i < tokens.length; i++) {
    const uni = tokens[i];
    vec[fnv1a32(uni) % LOCAL_DIM] += 1;
    if (i + 1 < tokens.length) {
      const bi = `${uni} ${tokens[i + 1]}`;
      vec[fnv1a32(bi) % LOCAL_DIM] += 0.8;
    }
  }

  let normSq = 0;
  for (const v of vec) normSq += v * v;
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vec;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}
