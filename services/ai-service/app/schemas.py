from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class MediaCandidate(BaseModel):
    media_id: str
    title: str
    description: str = ""
    media_type: str = "MOVIE"
    genres: list[str] = Field(default_factory=list)
    cast_names: list[str] = Field(default_factory=list)
    director: str | None = None
    language: str | None = None
    synopsis: str | None = None
    tags: list[str] = Field(default_factory=list)
    popularity_score: float = 0.0
    release_year: int | None = None


class UserInteraction(BaseModel):
    user_id: str
    media_id: str
    completed: bool = False
    watch_ratio: float = 0.0
    is_favourite: bool = False
    rating_score: int | None = None


class RecommendationRequest(BaseModel):
    user_id: str
    preferred_language: str = "en"
    catalog: list[MediaCandidate]
    user_interactions: list[UserInteraction] = Field(default_factory=list)
    peer_interactions: list[UserInteraction] = Field(default_factory=list)
    limit: int = Field(default=12, ge=1, le=50)


class RecommendationScore(BaseModel):
    media_id: str
    score: float
    reason: str
    strategy: Literal["content-tfidf", "hybrid-collaborative", "cold-start"]


class RecommendationResponse(BaseModel):
    items: list[RecommendationScore]
    strategy: str


class SubtitleCue(BaseModel):
    index: int
    start_sec: float
    end_sec: float
    text: str


class TranscribeRequest(BaseModel):
    media_path_or_url: str
    language: str | None = None
    model_size: str | None = None
    media_title: str | None = None


class TranscribeResponse(BaseModel):
    detected_language: str
    srt_content: str
    vtt_content: str
    cues: list[SubtitleCue]


class TranslateRequest(BaseModel):
    vtt_or_srt_content: str
    source_language: str = "auto"
    target_language: str
    target_label: str | None = None


class TranslateResponse(BaseModel):
    target_language: str
    vtt_content: str
    srt_content: str
    cues: list[SubtitleCue]
    provider: str


class TranscriptChunkInput(BaseModel):
    chunk_index: int = 0
    start_sec: float
    end_sec: float
    text: str
    embedding: list[float] | None = None


class AssistantRequest(BaseModel):
    media_id: str
    title: str
    question: str
    current_position_sec: float = Field(default=0.0, ge=0.0)
    genres: list[str] = Field(default_factory=list)
    director: str | None = None
    cast_names: list[str] = Field(default_factory=list)
    synopsis: str | None = None
    transcript_chunks: list[TranscriptChunkInput] = Field(default_factory=list)


class AssistantCitation(BaseModel):
    start_sec: float
    end_sec: float
    text: str


class AssistantResponse(BaseModel):
    answer: str
    cutoff_sec: float
    spoiler_protected: bool = True
    citations: list[AssistantCitation]
    provider: str
    insufficient_context: bool


class EmbeddingRequest(BaseModel):
    texts: list[str] = Field(min_length=1, max_length=500)


class EmbeddingResponse(BaseModel):
    dimensions: int = 384
    vectors: list[list[float]]


class SemanticSearchItem(BaseModel):
    media_id: str
    media_title: str
    chunk_index: int
    start_sec: float
    end_sec: float
    text: str
    embedding: list[float] | None = None


class SemanticSearchRequest(BaseModel):
    query: str
    chunks: list[SemanticSearchItem]
    limit: int = Field(default=10, ge=1, le=30)


class SemanticSearchHit(BaseModel):
    media_id: str
    media_title: str
    chunk_index: int
    start_sec: float
    end_sec: float
    text: str
    score: float


class SemanticSearchResponse(BaseModel):
    hits: list[SemanticSearchHit]


class ModerationRequest(BaseModel):
    content: str = Field(min_length=1, max_length=4000)


class ModerationResponse(BaseModel):
    flagged: bool
    severity: Literal["NONE", "LOW", "MEDIUM", "HIGH"]
    categories: list[str]
    confidence: float
    explanation: str
    recommendation: Literal["ALLOW", "WARN", "FLAG_FOR_REVIEW"]
