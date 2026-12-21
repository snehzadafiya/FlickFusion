from __future__ import annotations

import asyncio
import math
import os
import subprocess
import tempfile
from pathlib import Path
import numpy as np
from fastapi.testclient import TestClient

from app.assistant import answer_movie_question
from app.config import resolve_env_files, settings
from app.embeddings import DIMENSIONS, embed_texts, semantic_search_chunks
from app.main import app
from app.moderation import evaluate_chat_message
from app.recommendations import generate_recommendations
from app.schemas import (
    AssistantRequest,
    MediaCandidate,
    ModerationRequest,
    RecommendationRequest,
    SemanticSearchItem,
    SemanticSearchRequest,
    TranscribeRequest,
    TranscriptChunkInput,
    TranslateRequest,
    UserInteraction,
)
from app.subtitles import parse_subtitle_cues, transcribe_media_subtitles, translate_subtitles

client = TestClient(app)


def test_health_endpoint() -> None:
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["service"] == "flickfusion-ai-service"


def test_recommendations_cold_start_and_tfidf_and_collaborative() -> None:
    catalog = [
        MediaCandidate(
            media_id="m1",
            title="Orbit Horizon",
            genres=["Sci-Fi", "Space"],
            tags=["astronaut", "mars", "nebula"],
            popularity_score=2.0,
            release_year=2024,
        ),
        MediaCandidate(
            media_id="m2",
            title="Cosmic Drift",
            genres=["Sci-Fi", "Thriller"],
            tags=["space", "station", "astronaut"],
            popularity_score=1.2,
            release_year=2023,
        ),
        MediaCandidate(
            media_id="m3",
            title="Bakery on Fifth",
            genres=["Romance", "Comedy"],
            tags=["pastry", "paris", "love"],
            popularity_score=1.5,
            release_year=2022,
        ),
    ]

    cold = generate_recommendations(
        RecommendationRequest(user_id="u1", catalog=catalog, user_interactions=[])
    )
    assert cold.strategy == "cold-start"
    assert len(cold.items) == 3

    # User loved Sci-Fi m1; m2 must outrank Romance m3
    personalized = generate_recommendations(
        RecommendationRequest(
            user_id="u1",
            catalog=catalog,
            user_interactions=[
                UserInteraction(user_id="u1", media_id="m1", completed=True, is_favourite=True, rating_score=5)
            ],
            peer_interactions=[
                UserInteraction(user_id="u2", media_id="m1", completed=True, rating_score=5),
                UserInteraction(user_id="u2", media_id="m2", completed=True, is_favourite=True),
                UserInteraction(user_id="u3", media_id="m1", is_favourite=True),
                UserInteraction(user_id="u3", media_id="m2", rating_score=5),
            ],
        )
    )
    assert personalized.strategy == "hybrid-collaborative"
    assert personalized.items[0].media_id == "m2"


def test_subtitle_translation_preserves_timestamps() -> None:
    srt = """1
00:00:01,500 --> 00:00:04,250
We have entered orbit.

2
00:00:05,000 --> 00:00:08,750
Check the oxygen valves!
"""
    cues = parse_subtitle_cues(srt)
    assert len(cues) == 2
    assert cues[0].start_sec == 1.5
    assert cues[1].end_sec == 8.75

    translated = asyncio.run(
        translate_subtitles(
            TranslateRequest(vtt_or_srt_content=srt, target_language="es"),
            custom_translator=lambda texts, lang: [f"[{lang}] {t}" for t in texts],
        )
    )
    assert translated.cues[0].start_sec == 1.5
    assert translated.cues[0].end_sec == 4.25
    assert "00:00:01.500 --> 00:00:04.250" in translated.vtt_content
    assert "[es] We have entered orbit." in translated.vtt_content


def test_ai_assistant_strictly_blocks_spoilers_after_playback_position() -> None:
    chunks = [
        TranscriptChunkInput(
            chunk_index=0,
            start_sec=12.0,
            end_sec=18.0,
            text="Commander Aria arrives at Base Alpha to inspect the reactor.",
        ),
        TranscriptChunkInput(
            chunk_index=1,
            start_sec=125.0,
            end_sec=134.0,
            text="SPOILER_TWIST: Doctor Vance turns out to be the saboteur.",
        ),
    ]

    resp = asyncio.run(
        answer_movie_question(
            AssistantRequest(
                media_id="m1",
                title="Base Alpha",
                question="Who is the saboteur and what happened with Aria?",
                current_position_sec=45.0,
                transcript_chunks=chunks,
            )
        )
    )
    assert resp.spoiler_protected is True
    assert resp.cutoff_sec == 45.0
    assert "SPOILER_TWIST" not in resp.answer
    assert "Vance" not in resp.answer
    assert "Aria" in resp.answer

    # Insufficient context before start without metadata refuses to fabricate
    empty_resp = asyncio.run(
        answer_movie_question(
            AssistantRequest(
                media_id="m2",
                title="Unknown Clip",
                question="Who wins the fight?",
                current_position_sec=5.0,
                transcript_chunks=[
                    TranscriptChunkInput(
                        chunk_index=0,
                        start_sec=90.0,
                        end_sec=95.0,
                        text="Maya wins the championship.",
                    )
                ],
            )
        )
    )
    assert empty_resp.insufficient_context is True
    assert "Maya" not in empty_resp.answer


def test_semantic_embeddings_and_scene_search() -> None:
    vecs = embed_texts(["Hello FlickFusion", "Reactor overload emergency"])
    assert len(vecs) == 2
    assert len(vecs[0]) == DIMENSIONS
    norm = math.sqrt(sum(v * v for v in vecs[0]))
    assert abs(norm - 1.0) < 1e-3

    hits = semantic_search_chunks(
        SemanticSearchRequest(
            query="oxygen pressure alarm in spaceship cockpit",
            chunks=[
                SemanticSearchItem(
                    media_id="m1",
                    media_title="Orbit Horizon",
                    chunk_index=0,
                    start_sec=10.0,
                    end_sec=16.0,
                    text="She ordered two croissants at the Paris bakery.",
                ),
                SemanticSearchItem(
                    media_id="m1",
                    media_title="Orbit Horizon",
                    chunk_index=1,
                    start_sec=142.5,
                    end_sec=150.0,
                    text="Oxygen pressure alarm ringing inside the spaceship cockpit!",
                ),
            ],
            limit=5,
        )
    )
    assert len(hits) >= 1
    assert hits[0].start_sec == 142.5


def test_chat_moderation_flags_abuse_and_links_but_allows_normal_chat() -> None:
    safe = evaluate_chat_message(ModerationRequest(content="Grab popcorn, movie starts in 2 mins!"))
    assert safe.flagged is False
    assert safe.recommendation == "ALLOW"

    flagged = evaluate_chat_message(
        ModerationRequest(content="Click this free nitro giveaway https://bit.ly/phish-test")
    )
    assert flagged.flagged is True
    assert "suspicious_link" in flagged.categories
    assert flagged.recommendation == "FLAG_FOR_REVIEW"


def test_ffmpeg_pcm_wav_decoding_passes_float32_ndarray_to_whisper(monkeypatch) -> None:
    ff = settings.resolve_ffmpeg()
    assert ff is not None

    received: dict[str, object] = {}

    class FakeSegment:
        start = 0.0
        end = 1.5
        text = "  Hello world from FlickFusion. "

    class FakeInfo:
        language = "en"

    class FakeModel:
        def transcribe(self, audio, language=None, vad_filter=True):
            received["is_ndarray"] = isinstance(audio, np.ndarray)
            received["dtype"] = str(getattr(audio, "dtype", ""))
            received["samples"] = int(getattr(audio, "size", 0))
            return [FakeSegment()], FakeInfo()

    monkeypatch.setattr("app.subtitles._get_whisper_model", lambda _m: FakeModel())

    with tempfile.TemporaryDirectory() as tmpdir:
        mp4_path = os.path.join(tmpdir, "clip.mp4")
        subprocess.run(
            [ff, "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", mp4_path],
            check=True,
            capture_output=True,
        )
        res = transcribe_media_subtitles(TranscribeRequest(media_path_or_url=mp4_path, model_size="tiny"))

    assert received["is_ndarray"] is True
    assert received["dtype"] == "float32"
    assert int(received["samples"]) > 8000
    assert res.detected_language == "en"
    assert len(res.cues) == 1
    assert res.cues[0].text == "Hello world from FlickFusion."
    assert "00:00:00.000 --> 00:00:01.500" in res.vtt_content


def test_resolve_env_files_handles_shallow_container_depth() -> None:
    shallow = resolve_env_files(Path("/app/app/config.py"))
    assert shallow == (".env",)
