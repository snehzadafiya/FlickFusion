import { useEffect, useState } from 'react';
import {
  Bot,
  Captions,
  Edit3,
  Languages,
  Loader2,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { FlickFusionApiError } from '@flickfusion/api-client';
import { formatDuration } from '@flickfusion/config';
import type {
  AiAssistantResponseDto,
  AIJobDto,
  AiServiceStatusDto,
  SemanticSceneHitDto,
  SubtitleDto,
} from '@flickfusion/shared-types';
import { apiClient } from '../../lib/api';
import { useToast } from '../ui/toastContext';

const QUICK_PROMPTS = [
  'What happened in this scene?',
  'Summarize the video up to my current position.',
  'Explain the last dialogue.',
] as const;

const TRANSLATE_LANGS = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'gu', label: 'Gujarati' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
] as const;

export function MediaAiStudioPanel({
  mediaId,
  mediaTitle,
  isOwner,
  subtitles,
  currentPositionSec,
  onSeekToSec,
  onSubtitlesUpdated,
}: {
  mediaId: string;
  mediaTitle: string;
  isOwner: boolean;
  subtitles: SubtitleDto[];
  currentPositionSec: number;
  onSeekToSec: (sec: number) => void;
  onSubtitlesUpdated: () => Promise<void> | void;
}) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<'assistant' | 'subtitles' | 'search'>('assistant');
  const [status, setStatus] = useState<AiServiceStatusDto | null>(null);

  // Assistant state
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [assistantResult, setAssistantResult] = useState<AiAssistantResponseDto | null>(null);

  // Subtitle generation / translation / editor state
  const [modelSize, setModelSize] = useState<'tiny' | 'base' | 'small'>('base');
  const [activeJob, setActiveJob] = useState<AIJobDto | null>(null);
  const [sourceSubId, setSourceSubId] = useState<string>('');
  const effectiveSourceSubId = subtitles.some((s) => s.id === sourceSubId)
    ? sourceSubId
    : (subtitles[0]?.id ?? '');
  const [targetLang, setTargetLang] = useState<string>('hi');
  const [translating, setTranslating] = useState(false);
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [editingContent, setEditingContent] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Semantic search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<SemanticSceneHitDto[]>([]);

  useEffect(() => {
    apiClient.ai
      .status()
      .then((res) => setStatus(res))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!activeJob || (activeJob.status !== 'QUEUED' && activeJob.status !== 'PROCESSING')) {
      return;
    }
    const timer = window.setInterval(() => {
      void apiClient.ai
        .getJob(activeJob.id)
        .then((res) => {
          setActiveJob(res.job);
          if (res.job.status === 'COMPLETED') {
            showToast({ title: 'AI subtitles generated and indexed', variant: 'success' });
            void onSubtitlesUpdated();
          } else if (res.job.status === 'FAILED') {
            showToast({
              title: 'Subtitle generation failed',
              description: res.job.errorMessage ?? 'Check AI service & FFmpeg configuration',
              variant: 'error',
            });
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [activeJob, onSubtitlesUpdated, showToast]);

  const handleAsk = async (qText: string) => {
    const clean = qText.trim();
    if (!clean) return;
    setAsking(true);
    try {
      const res = await apiClient.ai.askAssistant({
        mediaId,
        question: clean,
        currentPositionSec,
      });
      setAssistantResult(res);
    } catch (err) {
      showToast({
        title: 'AI Assistant unavailable',
        description: err instanceof FlickFusionApiError ? err.message : 'Try again shortly',
        variant: 'error',
      });
    } finally {
      setAsking(false);
    }
  };

  const handleGenerateSubtitles = async () => {
    try {
      const res = await apiClient.ai.generateSubtitles({
        mediaId,
        modelSize,
        isDefault: subtitles.length === 0,
      });
      setActiveJob(res.job);
      showToast({ title: 'Whisper transcription queued', variant: 'info' });
    } catch (err) {
      showToast({
        title: 'Could not start subtitle generation',
        description: err instanceof FlickFusionApiError ? err.message : 'Verify ownership and source',
        variant: 'error',
      });
    }
  };

  const handleTranslate = async () => {
    if (!effectiveSourceSubId) return;
    setTranslating(true);
    try {
      const langMeta = TRANSLATE_LANGS.find((l) => l.code === targetLang);
      await apiClient.ai.translateSubtitles({
        mediaId,
        sourceSubtitleId: effectiveSourceSubId,
        targetLanguage: targetLang,
        targetLabel: langMeta ? `AI ${langMeta.label}` : undefined,
      });
      showToast({ title: 'Translated subtitle track added', variant: 'success' });
      await onSubtitlesUpdated();
    } catch (err) {
      showToast({
        title: 'Subtitle translation unavailable',
        description: err instanceof FlickFusionApiError ? err.message : 'Configure LLM key in .env',
        variant: 'error',
      });
    } finally {
      setTranslating(false);
    }
  };

  const handleOpenEditor = async (subId: string) => {
    try {
      const res = await apiClient.subtitles.getContent(subId);
      setEditingSubId(subId);
      setEditingLabel(res.subtitle.label);
      setEditingContent(res.content);
    } catch {
      showToast({ title: 'Could not load subtitle cues', variant: 'error' });
    }
  };

  const handleSaveEditor = async () => {
    if (!editingSubId || !editingContent.trim()) return;
    setSavingEdit(true);
    try {
      await apiClient.subtitles.updateContent(editingSubId, {
        content: editingContent,
        label: editingLabel.trim() || undefined,
      });
      showToast({ title: 'Subtitle track saved & re-indexed', variant: 'success' });
      setEditingSubId(null);
      await onSubtitlesUpdated();
    } catch (err) {
      showToast({
        title: 'Failed to save subtitles',
        description: err instanceof FlickFusionApiError ? err.message : 'Check VTT/SRT formatting',
        variant: 'error',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await apiClient.ai.semanticSearch({
        query: searchQuery.trim(),
        mediaId,
        limit: 8,
      });
      setSearchHits(res.hits);
    } catch (err) {
      showToast({
        title: 'Scene search failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Try another query',
        variant: 'error',
      });
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="ff-glass space-y-4 rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-[#F8FAFC]">
            <Sparkles className="h-4 w-4 text-[#EC4899]" />
            <span>FlickFusion AI Studio · {mediaTitle}</span>
          </h2>
          <p className="mt-0.5 text-[11px] text-[#94A3B8]">
            {status?.aiServiceOnline
              ? `Python AI Connected (${status.whisperModel} / ${status.whisperDevice})`
              : 'Local Fallback Mode (start `pnpm dev:ai` for Whisper & ML models)'}
            {status?.llmConfigured ? ` · LLM: ${status.llmProvider}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab('assistant')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
              tab === 'assistant' ? 'bg-[#8B5CF6] text-white' : 'bg-[#131625] text-[#94A3B8]'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            Movie Assistant
          </button>
          <button
            type="button"
            onClick={() => setTab('subtitles')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
              tab === 'subtitles' ? 'bg-[#8B5CF6] text-white' : 'bg-[#131625] text-[#94A3B8]'
            }`}
          >
            <Captions className="h-3.5 w-3.5" />
            AI Subtitles
          </button>
          <button
            type="button"
            onClick={() => setTab('search')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
              tab === 'search' ? 'bg-[#8B5CF6] text-white' : 'bg-[#131625] text-[#94A3B8]'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            Scene Search
          </button>
        </div>
      </div>

      {tab === 'assistant' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#131625] px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#22C55E]">
              <ShieldCheck className="h-4 w-4" />
              Spoiler Guard Active: Only retrieves transcript context up to{' '}
              {formatDuration(currentPositionSec)}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setQuestion(p);
                  void handleAsk(p);
                }}
                className="rounded-lg bg-[#1C2033] px-2.5 py-1 text-[11px] text-[#CBD5E1] hover:bg-[#8B5CF6]/25 hover:text-white"
              >
                {p}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk(question);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about characters, dialogue, or scenes so far..."
              className="flex-1 rounded-xl bg-[#131625] px-3.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
            />
            <button
              type="submit"
              disabled={asking}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-4 py-2 text-xs font-semibold text-white"
            >
              {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />}
              <span>{asking ? 'Thinking...' : 'Ask'}</span>
            </button>
          </form>

          {assistantResult && (
            <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#131625] p-4 text-xs">
              <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                <span>Cutoff: {formatDuration(assistantResult.cutoffSec)}</span>
                <span>Provider: {assistantResult.provider}</span>
              </div>
              <p className="whitespace-pre-line leading-relaxed text-[#F8FAFC]">
                {assistantResult.answer}
              </p>
              {assistantResult.citations.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {assistantResult.citations.map((c, idx) => (
                    <button
                      key={`${c.startSec}-${idx}`}
                      type="button"
                      onClick={() => onSeekToSec(c.startSec)}
                      className="rounded-lg bg-[#8B5CF6]/20 px-2.5 py-1 text-[11px] font-semibold text-[#C084FC] hover:bg-[#8B5CF6]/35"
                    >
                      Jump {formatDuration(c.startSec)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'subtitles' && (
        <div className="space-y-4 text-xs">
          {!isOwner ? (
            <p className="rounded-xl bg-[#131625] p-3 text-[#94A3B8]">
              Only the media owner can generate, translate, or edit subtitle tracks for this video.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#131625] p-3.5">
                <div>
                  <p className="font-semibold text-[#F8FAFC]">Generate Subtitles (Faster-Whisper)</p>
                  <p className="text-[11px] text-[#94A3B8]">
                    Extracts audio with FFmpeg in the background and saves WebVTT cues.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Whisper model size"
                    value={modelSize}
                    onChange={(e) => setModelSize(e.target.value as 'tiny' | 'base' | 'small')}
                    className="rounded-xl bg-[#1C2033] px-2.5 py-1.5 text-xs text-[#F8FAFC] ring-1 ring-white/10"
                  >
                    <option value="tiny">tiny (fastest)</option>
                    <option value="base">base (balanced)</option>
                    <option value="small">small (accurate)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleGenerateSubtitles()}
                    className="rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-3.5 py-1.5 font-semibold text-white"
                  >
                    Generate Subtitles
                  </button>
                </div>
              </div>

              {activeJob && (
                <div className="rounded-xl bg-[#131625] p-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#A855F7]">
                      Job Status: {activeJob.status} ({activeJob.progressPct}%)
                    </span>
                    {activeJob.errorMessage && (
                      <span className="text-[#FCA5A5]">{activeJob.errorMessage}</span>
                    )}
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2033]">
                    <div
                      className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] transition-all"
                      style={{ width: `${activeJob.progressPct}%` }}
                    />
                  </div>
                </div>
              )}

              {subtitles.length > 0 && (
                <div className="space-y-3 rounded-xl bg-[#131625] p-3.5">
                  <p className="flex items-center gap-1.5 font-semibold text-[#F8FAFC]">
                    <Languages className="h-4 w-4 text-[#A855F7]" />
                    <span>Translate Subtitle Track</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Source subtitle"
                      value={effectiveSourceSubId}
                      onChange={(e) => setSourceSubId(e.target.value)}
                      className="rounded-xl bg-[#1C2033] px-3 py-1.5 text-xs text-[#F8FAFC] ring-1 ring-white/10"
                    >
                      {subtitles.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label} ({s.language})
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Target language"
                      value={targetLang}
                      onChange={(e) => setTargetLang(e.target.value)}
                      className="rounded-xl bg-[#1C2033] px-3 py-1.5 text-xs text-[#F8FAFC] ring-1 ring-white/10"
                    >
                      {TRANSLATE_LANGS.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label} ({l.code})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={translating || !effectiveSourceSubId}
                      onClick={() => void handleTranslate()}
                      className="rounded-xl bg-[#8B5CF6] px-3.5 py-1.5 font-semibold text-white"
                    >
                      {translating ? 'Translating...' : 'Translate'}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2">
                    {subtitles.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => void handleOpenEditor(s.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#1C2033] px-2.5 py-1.5 text-[11px] text-[#CBD5E1] hover:text-white"
                      >
                        <Edit3 className="h-3 w-3 text-[#EC4899]" />
                        <span>Edit {s.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {editingSubId && (
                <div className="space-y-2 rounded-xl border border-[#8B5CF6]/40 bg-[#131625] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={editingLabel}
                      onChange={(e) => setEditingLabel(e.target.value)}
                      className="rounded-lg bg-[#1C2033] px-2.5 py-1 text-xs text-[#F8FAFC]"
                    />
                    <button
                      type="button"
                      onClick={() => setEditingSubId(null)}
                      className="text-xs text-[#94A3B8] hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                  <textarea
                    rows={8}
                    value={editingContent}
                    onChange={(e) => setEditingContent(e.target.value)}
                    className="w-full rounded-xl bg-[#0B0D17] p-3 font-mono text-[11px] text-[#F8FAFC] ring-1 ring-white/10"
                  />
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={() => void handleSaveEditor()}
                    className="rounded-xl bg-[#22C55E] px-4 py-1.5 text-xs font-semibold text-white"
                  >
                    {savingEdit ? 'Saving...' : 'Save Subtitles'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'search' && (
        <div className="space-y-3">
          <form onSubmit={(e) => void handleSemanticSearch(e)} className="flex gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search dialogue or moments (e.g. 'oxygen alarm in cockpit')..."
              className="flex-1 rounded-xl bg-[#131625] px-3.5 py-2 text-xs text-[#F8FAFC] ring-1 ring-white/10"
            />
            <button
              type="submit"
              disabled={searching}
              className="rounded-xl bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white"
            >
              {searching ? 'Searching...' : 'Find Scene'}
            </button>
          </form>

          {searchHits.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">
              Search spoken dialogue or scenes indexed from uploaded/AI subtitles.
            </p>
          ) : (
            <div className="space-y-2">
              {searchHits.map((hit, idx) => (
                <button
                  key={`${hit.mediaId}-${hit.chunkIndex}-${idx}`}
                  type="button"
                  onClick={() => onSeekToSec(hit.startSec)}
                  className="flex w-full items-start justify-between gap-3 rounded-xl bg-[#131625] p-3 text-left ring-1 ring-white/10 hover:ring-[#8B5CF6]"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-[#F8FAFC]">{hit.text}</p>
                    <p className="mt-1 text-[10px] text-[#94A3B8]">
                      Relevance {(hit.score * 100).toFixed(0)}%
                    </p>
                  </div>
                  <span className="shrink-0 rounded-lg bg-[#8B5CF6]/20 px-2.5 py-1 text-[11px] font-semibold text-[#C084FC]">
                    {formatDuration(hit.startSec)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
