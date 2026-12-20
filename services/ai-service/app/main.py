from __future__ import annotations

from fastapi import FastAPI

from .assistant import answer_movie_question
from .config import settings
from .embeddings import DIMENSIONS, embed_texts, semantic_search_chunks
from .moderation import evaluate_chat_message
from .recommendations import generate_recommendations
from .schemas import (
    AssistantRequest,
    AssistantResponse,
    EmbeddingRequest,
    EmbeddingResponse,
    ModerationRequest,
    ModerationResponse,
    RecommendationRequest,
    RecommendationResponse,
    SemanticSearchRequest,
    SemanticSearchResponse,
    TranscribeRequest,
    TranscribeResponse,
    TranslateRequest,
    TranslateResponse,
)
from .subtitles import transcribe_media_subtitles, translate_subtitles

app = FastAPI(
    title="FlickFusion AI Service",
    version="0.1.0",
    description="Python FastAPI service for recommendations, Faster-Whisper subtitles, translation, semantic search, and spoiler-aware Q&A.",
)


@app.get("/health")
def health() -> dict[str, object]:
    return {
        "status": "ok",
        "service": "flickfusion-ai-service",
        "whisper_model": settings.whisper_model_size,
        "whisper_device": settings.whisper_device,
        "ffmpeg_available": bool(settings.resolve_ffmpeg()),
        "llm_configured": settings.llm_configured,
        "llm_provider": settings.llm_provider,
    }


@app.post("/recommendations", response_model=RecommendationResponse)
def recommendations(req: RecommendationRequest) -> RecommendationResponse:
    return generate_recommendations(req)


@app.post("/transcribe", response_model=TranscribeResponse)
def transcribe(req: TranscribeRequest) -> TranscribeResponse:
    return transcribe_media_subtitles(req)


@app.post("/translate", response_model=TranslateResponse)
async def translate(req: TranslateRequest) -> TranslateResponse:
    return await translate_subtitles(req)


@app.post("/assistant", response_model=AssistantResponse)
async def assistant(req: AssistantRequest) -> AssistantResponse:
    return await answer_movie_question(req)


@app.post("/embeddings", response_model=EmbeddingResponse)
def embeddings(req: EmbeddingRequest) -> EmbeddingResponse:
    return EmbeddingResponse(dimensions=DIMENSIONS, vectors=embed_texts(req.texts))


@app.post("/search/semantic", response_model=SemanticSearchResponse)
def search_semantic(req: SemanticSearchRequest) -> SemanticSearchResponse:
    return SemanticSearchResponse(hits=semantic_search_chunks(req))


@app.post("/moderate", response_model=ModerationResponse)
def moderate(req: ModerationRequest) -> ModerationResponse:
    return evaluate_chat_message(req)
