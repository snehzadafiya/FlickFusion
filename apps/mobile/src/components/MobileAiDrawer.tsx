import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { FlickFusionApiError } from '@flickfusion/api-client';
import { formatDuration } from '@flickfusion/config';
import type {
  AiAssistantResponseDto,
  AIJobDto,
  SemanticSceneHitDto,
  SubtitleDto,
} from '@flickfusion/shared-types';
import { mobileApiClient } from '../lib/api';

const TARGET_LANGS = [
  { code: 'hi', label: 'Hindi' },
  { code: 'gu', label: 'Gujarati' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'en', label: 'English' },
] as const;

export function MobileAiDrawer({
  mediaId,
  mediaTitle,
  isOwner,
  subtitles,
  activeSubtitleId,
  onSelectSubtitle,
  currentPositionSec,
  onSeekToSec,
  onSubtitlesUpdated,
  defaultExpanded = false,
}: {
  mediaId: string;
  mediaTitle: string;
  isOwner: boolean;
  subtitles: SubtitleDto[];
  activeSubtitleId?: string;
  onSelectSubtitle?: (subtitleId: string) => void;
  currentPositionSec: number;
  onSeekToSec: (sec: number) => void;
  onSubtitlesUpdated: () => Promise<void> | void;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(Boolean(defaultExpanded));
  const [tab, setTab] = useState<'assistant' | 'subtitles' | 'search'>('assistant');
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [assistantResp, setAssistantResp] = useState<AiAssistantResponseDto | null>(null);
  const [activeJob, setActiveJob] = useState<AIJobDto | null>(null);
  const [targetLang, setTargetLang] = useState<string>('hi');
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<SemanticSceneHitDto[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setQuestion('');
    setAssistantResp(null);
    setSearchQuery('');
    setHits([]);
    setNotice(null);
  }, [mediaId]);

  useEffect(() => {
    if (!activeJob || (activeJob.status !== 'QUEUED' && activeJob.status !== 'PROCESSING')) {
      return;
    }
    const timer = setInterval(() => {
      void mobileApiClient.ai
        .getJob(activeJob.id)
        .then((res) => {
          setActiveJob(res.job);
          if (res.job.status === 'COMPLETED') {
            setNotice('AI Whisper subtitles are ready.');
            void onSubtitlesUpdated();
          } else if (res.job.status === 'FAILED') {
            setNotice(res.job.errorMessage ?? 'Subtitle generation failed.');
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [activeJob, onSubtitlesUpdated]);

  const handleAsk = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean) return;
    setAsking(true);
    setNotice(null);
    try {
      const res = await mobileApiClient.ai.askAssistant({
        mediaId,
        question: clean,
        currentPositionSec,
      });
      setAssistantResp(res);
    } catch (err) {
      setNotice(err instanceof FlickFusionApiError ? err.message : 'AI assistant unavailable.');
    } finally {
      setAsking(false);
    }
  };

  const handleGenerateSubtitles = async () => {
    setNotice(null);
    try {
      const res = await mobileApiClient.ai.generateSubtitles({
        mediaId,
        modelSize: 'base',
        isDefault: subtitles.length === 0,
      });
      setActiveJob(res.job);
      setNotice('Whisper transcription started...');
    } catch (err) {
      setNotice(err instanceof FlickFusionApiError ? err.message : 'Could not start transcription.');
    }
  };

  const handleTranslate = async () => {
    const sourceSub = subtitles[0];
    if (!sourceSub) {
      setNotice('Add or generate subtitles first before translating.');
      return;
    }
    setNotice(null);
    try {
      await mobileApiClient.ai.translateSubtitles({
        mediaId,
        sourceSubtitleId: sourceSub.id,
        targetLanguage: targetLang,
      });
      setNotice(`Translated subtitles (${targetLang.toUpperCase()}) added.`);
      await onSubtitlesUpdated();
    } catch (err) {
      setNotice(
        err instanceof FlickFusionApiError
          ? err.message
          : 'Configure GEMINI_API_KEY or OPENAI_API_KEY on API/AI service.',
      );
    }
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    setNotice(null);
    try {
      const res = await mobileApiClient.ai.semanticSearch({
        query: searchQuery.trim(),
        mediaId,
        limit: 8,
      });
      setHits(res.hits);
      if (res.hits.length === 0) {
        setNotice(
          'No matching scenes found for that query yet (requires generated or uploaded subtitles).',
        );
      }
    } catch (err) {
      setNotice(err instanceof FlickFusionApiError ? err.message : 'Semantic search failed.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <View className="gap-3 rounded-2xl border border-white/15 bg-[#131625] p-3.5">
      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-2">
          <Text className="text-xs font-bold text-[#F8FAFC]" numberOfLines={1}>
            AI Tools · {mediaTitle}
          </Text>
          <Text className="text-[11px] text-[#4ADE80]">
            Spoiler Guard ≤ {formatDuration(currentPositionSec)}
          </Text>
        </View>
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          className="rounded-xl border border-[#A855F7]/40 bg-[#8B5CF6]/25 px-3 py-1.5"
        >
          <Text className="text-xs font-semibold text-[#D8B4FE]">
            {expanded ? 'Hide AI' : 'Open AI Studio'}
          </Text>
        </Pressable>
      </View>

      {expanded && (
        <View className="gap-3 pt-1">
          <View className="flex-row gap-2">
            {(
              [
                { id: 'assistant', label: 'Assistant' },
                { id: 'subtitles', label: 'AI Subs' },
                { id: 'search', label: 'Scenes' },
              ] as const
            ).map((item) => (
              <Pressable
                key={item.id}
                onPress={() => setTab(item.id)}
                className={`flex-1 items-center rounded-xl py-2 ${
                  tab === item.id ? 'bg-[#8B5CF6]' : 'bg-[#1C2033]'
                }`}
              >
                <Text className="text-xs font-semibold text-white">{item.label}</Text>
              </Pressable>
            ))}
          </View>

          {notice && <Text className="text-[11px] text-[#F472B6]">{notice}</Text>}

          {tab === 'assistant' && (
            <View className="gap-2.5">
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View className="flex-row gap-2">
                  {[
                    'What happened in this scene?',
                    'Summarize up to now',
                    'Explain the last dialogue',
                  ].map((prompt) => (
                    <Pressable
                      key={prompt}
                      onPress={() => {
                        setQuestion(prompt);
                        void handleAsk(prompt);
                      }}
                      className="rounded-lg border border-white/10 bg-[#1C2033] px-2.5 py-1.5"
                    >
                      <Text className="text-[11px] text-[#E2E8F0]">{prompt}</Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
              <View className="flex-row gap-2">
                <TextInput
                  value={question}
                  onChangeText={setQuestion}
                  onSubmitEditing={() => void handleAsk(question)}
                  returnKeyType="send"
                  placeholder="Ask spoiler-safe question..."
                  placeholderTextColor="#94A3B8"
                  className="flex-1 rounded-xl border border-white/15 bg-[#1C2033] px-3 py-2 text-xs text-[#F8FAFC]"
                />
                <Pressable
                  onPress={() => void handleAsk(question)}
                  disabled={asking}
                  className="items-center justify-center rounded-xl bg-[#EC4899] px-3.5"
                >
                  <Text className="text-xs font-semibold text-white">
                    {asking ? '...' : 'Ask'}
                  </Text>
                </Pressable>
              </View>
              {assistantResp && (
                <View className="gap-2 rounded-xl bg-[#1C2033] p-3">
                  <Text className="text-xs leading-5 text-[#F8FAFC]">{assistantResp.answer}</Text>
                  {assistantResp.citations.length > 0 && (
                    <View className="flex-row flex-wrap gap-1.5">
                      {assistantResp.citations.map((c, idx) => (
                        <Pressable
                          key={`${c.startSec}-${idx}`}
                          onPress={() => onSeekToSec(c.startSec)}
                          className="rounded-lg bg-[#8B5CF6]/25 px-2.5 py-1"
                        >
                          <Text className="text-[11px] font-semibold text-[#C084FC]">
                            Jump {formatDuration(c.startSec)}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              )}
            </View>
          )}

          {tab === 'subtitles' && (
            <View className="gap-3">
              {onSelectSubtitle && (
                <View className="gap-2 rounded-xl bg-[#1C2033] p-3">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-bold text-[#F8FAFC]">
                      Playback Subtitles ({subtitles.length})
                    </Text>
                    <Pressable
                      onPress={() => void onSubtitlesUpdated()}
                      className="rounded-lg bg-[#131625] px-2.5 py-1"
                    >
                      <Text className="text-[11px] font-semibold text-[#D8B4FE]">Refresh</Text>
                    </Pressable>
                  </View>
                  {subtitles.length === 0 ? (
                    <Text className="text-[11px] text-[#CBD5E1]">
                      No subtitles attached yet. Ask the video owner to generate Whisper subtitles,
                      then tap Refresh.
                    </Text>
                  ) : (
                    <View className="flex-row flex-wrap gap-1.5">
                      <Pressable
                        onPress={() => onSelectSubtitle('off')}
                        className={`rounded-lg px-2.5 py-1 ${
                          activeSubtitleId === 'off' ? 'bg-[#EC4899]' : 'bg-[#131625]'
                        }`}
                      >
                        <Text className="text-[11px] text-white">Off</Text>
                      </Pressable>
                      {subtitles.map((s) => (
                        <Pressable
                          key={s.id}
                          onPress={() => onSelectSubtitle(s.id)}
                          className={`rounded-lg px-2.5 py-1 ${
                            activeSubtitleId === s.id ? 'bg-[#8B5CF6]' : 'bg-[#131625]'
                          }`}
                        >
                          <Text className="text-[11px] text-white">{s.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              )}

              {!isOwner ? (
                <Text className="text-[11px] text-[#CBD5E1]">
                  Watch party viewers can enable or switch tracks above; generating new Whisper or
                  translated tracks is reserved for the video owner.
                </Text>
              ) : (
                <>
                  <Pressable
                    onPress={() => void handleGenerateSubtitles()}
                    className="items-center rounded-xl bg-[#8B5CF6] py-2.5"
                  >
                    <Text className="text-xs font-semibold text-white">
                      Generate AI Subtitles (Whisper)
                    </Text>
                  </Pressable>
                  {activeJob && (
                    <Text className="text-[11px] text-[#D8B4FE]">
                      Status: {activeJob.status} ({activeJob.progressPct}%)
                    </Text>
                  )}
                  <View className="flex-row flex-wrap items-center gap-2 pt-1">
                    {TARGET_LANGS.map((l) => (
                      <Pressable
                        key={l.code}
                        onPress={() => setTargetLang(l.code)}
                        className={`rounded-lg px-2.5 py-1 ${
                          targetLang === l.code ? 'bg-[#EC4899]' : 'bg-[#1C2033]'
                        }`}
                      >
                        <Text className="text-[11px] text-white">{l.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Pressable
                    onPress={() => void handleTranslate()}
                    className="items-center rounded-xl bg-[#1C2033] py-2.5"
                  >
                    <Text className="text-xs font-semibold text-[#F8FAFC]">
                      Translate First Track to {targetLang.toUpperCase()}
                    </Text>
                  </Pressable>
                </>
              )}
            </View>
          )}

          {tab === 'search' && (
            <View className="gap-2.5">
              <View className="flex-row gap-2">
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  onSubmitEditing={() => void handleSearch()}
                  returnKeyType="search"
                  placeholder="Find dialogue or scene..."
                  placeholderTextColor="#94A3B8"
                  className="flex-1 rounded-xl border border-white/15 bg-[#1C2033] px-3 py-2 text-xs text-[#F8FAFC]"
                />
                <Pressable
                  onPress={() => void handleSearch()}
                  disabled={searching}
                  className="items-center justify-center rounded-xl bg-[#8B5CF6] px-3.5"
                >
                  <Text className="text-xs font-semibold text-white">
                    {searching ? '...' : 'Find'}
                  </Text>
                </Pressable>
              </View>
              {hits.map((h, idx) => (
                <Pressable
                  key={`${h.chunkIndex}-${idx}`}
                  onPress={() => onSeekToSec(h.startSec)}
                  className="flex-row items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#1C2033] p-2.5"
                >
                  <Text className="flex-1 text-xs text-[#F8FAFC]" numberOfLines={2}>
                    {h.text}
                  </Text>
                  <Text className="text-[11px] font-bold text-[#D8B4FE]">
                    {formatDuration(h.startSec)}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}
