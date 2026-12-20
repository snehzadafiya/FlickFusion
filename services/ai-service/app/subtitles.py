from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
import wave
from pathlib import Path
from typing import Callable

import httpx
import numpy as np
from fastapi import HTTPException

from .config import settings
from .schemas import (
    SubtitleCue,
    TranscribeRequest,
    TranscribeResponse,
    TranslateRequest,
    TranslateResponse,
)

_whisper_models: dict[str, object] = {}


def format_timestamp(seconds: float, *, vtt: bool) -> str:
    ms_total = max(0, int(round(seconds * 1000)))
    hrs = ms_total // 3_600_000
    mins = (ms_total % 3_600_000) // 60_000
    secs = (ms_total % 60_000) // 1000
    ms = ms_total % 1000
    sep = "." if vtt else ","
    return f"{hrs:02d}:{mins:02d}:{secs:02d}{sep}{ms:03d}"


def cues_to_srt(cues: list[SubtitleCue]) -> str:
    lines: list[str] = []
    for idx, cue in enumerate(cues, start=1):
        lines.append(str(idx))
        lines.append(
            f"{format_timestamp(cue.start_sec, vtt=False)} --> {format_timestamp(cue.end_sec, vtt=False)}"
        )
        lines.append(cue.text.strip())
        lines.append("")
    return "\n".join(lines).strip() + "\n"


def cues_to_vtt(cues: list[SubtitleCue]) -> str:
    lines: list[str] = ["WEBVTT", ""]
    for idx, cue in enumerate(cues, start=1):
        lines.append(str(idx))
        lines.append(
            f"{format_timestamp(cue.start_sec, vtt=True)} --> {format_timestamp(cue.end_sec, vtt=True)}"
        )
        lines.append(cue.text.strip())
        lines.append("")
    return "\n".join(lines).strip() + "\n"


def _parse_ts(ts: str) -> float:
    clean = ts.strip().replace(",", ".")
    parts = clean.split(":")
    if len(parts) == 2:
        mins, secs = parts
        return float(mins) * 60.0 + float(secs)
    if len(parts) == 3:
        hrs, mins, secs = parts
        return float(hrs) * 3600.0 + float(mins) * 60.0 + float(secs)
    return 0.0


def parse_subtitle_cues(raw: str) -> list[SubtitleCue]:
    normalized = raw.replace("\r\n", "\n").replace("\r", "\n").lstrip("\ufeff")
    blocks = re.split(r"\n\s*\n", normalized)
    cues: list[SubtitleCue] = []
    ts_re = re.compile(
        r"(\d{1,2}:?\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{1,2}:?\d{2}:\d{2}[,.]\d{3})"
    )

    for block in blocks:
        lines = [line.strip() for line in block.split("\n") if line.strip()]
        if not lines or lines[0].upper().startswith("WEBVTT"):
            continue
        ts_idx = -1
        match = None
        for i, line in enumerate(lines):
            m = ts_re.search(line)
            if m:
                ts_idx = i
                match = m
                break
        if ts_idx < 0 or not match:
            continue
        text = "\n".join(lines[ts_idx + 1 :]).strip()
        if not text:
            continue
        cues.append(
            SubtitleCue(
                index=len(cues) + 1,
                start_sec=round(_parse_ts(match.group(1)), 3),
                end_sec=round(_parse_ts(match.group(2)), 3),
                text=text,
            )
        )
    return cues


def _get_whisper_model(model_size: str):
    key = f"{model_size}:{settings.whisper_device}"
    if key not in _whisper_models:
        from faster_whisper import WhisperModel  # type: ignore

        compute_type = "float16" if settings.whisper_device != "cpu" else "int8"
        _whisper_models[key] = WhisperModel(
            model_size,
            device=settings.whisper_device,
            compute_type=compute_type,
        )
    return _whisper_models[key]


def extract_audio_wav(media_path_or_url: str, wav_out_path: str) -> None:
    ffmpeg_bin = settings.resolve_ffmpeg()
    if not ffmpeg_bin:
        raise HTTPException(
            status_code=503,
            detail="FFmpeg executable not found. Configure FFMPEG_PATH to generate subtitles.",
        )

    cmd = [
        ffmpeg_bin,
        "-y",
        "-i",
        media_path_or_url,
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-acodec",
        "pcm_s16le",
        "-f",
        "wav",
        wav_out_path,
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(
            status_code=504,
            detail="FFmpeg audio extraction timed out for long media.",
        ) from exc
    if proc.returncode != 0 or not os.path.exists(wav_out_path):
        raise HTTPException(
            status_code=422,
            detail=f"FFmpeg audio extraction failed: {(proc.stderr or '')[:240]}",
        )


def load_wav_float32(wav_path: str) -> np.ndarray:
    with wave.open(wav_path, "rb") as wf:
        raw_frames = wf.readframes(wf.getnframes())
    if not raw_frames:
        return np.zeros((0,), dtype=np.float32)
    return np.frombuffer(raw_frames, dtype=np.int16).astype(np.float32) / 32768.0


def transcribe_media_subtitles(req: TranscribeRequest) -> TranscribeResponse:
    target_model = req.model_size or settings.whisper_model_size
    with tempfile.TemporaryDirectory(prefix="ff_whisper_") as tmpdir:
        wav_path = str(Path(tmpdir) / "audio.wav")
        extract_audio_wav(req.media_path_or_url, wav_path)
        audio_np = load_wav_float32(wav_path)
        if audio_np.size == 0:
            return TranscribeResponse(
                detected_language=req.language or "en",
                srt_content="",
                vtt_content="WEBVTT\n\n",
                cues=[],
            )

        try:
            model = _get_whisper_model(target_model)
            segments, info = model.transcribe(  # type: ignore[attr-defined]
                audio_np,
                language=req.language or None,
                vad_filter=True,
            )

            cues: list[SubtitleCue] = []
            for seg in segments:
                text = (seg.text or "").strip()
                if not text:
                    continue
                cues.append(
                    SubtitleCue(
                        index=len(cues) + 1,
                        start_sec=round(float(seg.start), 3),
                        end_sec=round(float(seg.end), 3),
                        text=text,
                    )
                )

            detected_lang = str(getattr(info, "language", None) or req.language or "en")
            return TranscribeResponse(
                detected_language=detected_lang,
                srt_content=cues_to_srt(cues),
                vtt_content=cues_to_vtt(cues),
                cues=cues,
            )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=500,
                detail=f"Whisper transcription failed: {exc}",
            ) from exc


async def _call_gemini_json(prompt: str) -> str:
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"gemini-2.0-flash:generateContent?key={settings.gemini_api_key.strip()}"
    )
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.2},
    }
    async with httpx.AsyncClient(timeout=60.0) as client:
        res = await client.post(url, json=payload)
        res.raise_for_status()
        data = res.json()
        return data["candidates"][0]["content"]["parts"][0]["text"]


async def _call_openai_chat(system_prompt: str, user_prompt: str) -> str:
    url = "https://api.openai.com/v1/chat/completions"
    headers = {"Authorization": f"Bearer {settings.openai_api_key.strip()}"}
    payload = {
        "model": "gpt-4o-mini",
        "temperature": 0.2,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    async with httpx.AsyncClient(timeout=60.0) as client:
        res = await client.post(url, headers=headers, json=payload)
        res.raise_for_status()
        data = res.json()
        return data["choices"][0]["message"]["content"]


async def translate_subtitles(
    req: TranslateRequest,
    custom_translator: Callable[[list[str], str], list[str]] | None = None,
) -> TranslateResponse:
    cues = parse_subtitle_cues(req.vtt_or_srt_content)
    if not cues:
        raise HTTPException(status_code=400, detail="No valid subtitle cues found to translate.")

    if custom_translator is not None:
        translated_texts = custom_translator([c.text for c in cues], req.target_language)
        if len(translated_texts) != len(cues):
            raise HTTPException(status_code=500, detail="Translator line count mismatch.")
        out_cues = [
            SubtitleCue(
                index=c.index,
                start_sec=c.start_sec,
                end_sec=c.end_sec,
                text=translated_texts[idx].strip() or c.text,
            )
            for idx, c in enumerate(cues)
        ]
        return TranslateResponse(
            target_language=req.target_language,
            vtt_content=cues_to_vtt(out_cues),
            srt_content=cues_to_srt(out_cues),
            cues=out_cues,
            provider="custom",
        )

    if not settings.llm_configured:
        raise HTTPException(
            status_code=503,
            detail="Subtitle translation requires GEMINI_API_KEY or OPENAI_API_KEY in .env. Whisper subtitles and manual editing still work offline.",
        )

    # Translate in batches of 35 cues while preserving 1:1 cue count & timestamps
    out_texts: list[str] = []
    batch_size = 35
    for start in range(0, len(cues), batch_size):
        batch = cues[start : start + batch_size]
        numbered = [{"id": i, "text": c.text} for i, c in enumerate(batch)]
        prompt = (
            f"Translate each subtitle entry accurately into language code '{req.target_language}'. "
            "Preserve tone, line breaks, and return ONLY a JSON array of objects "
            "with exact keys 'id' and 'text' matching the input length:\n"
            f"{json.dumps(numbered, ensure_ascii=False)}"
        )
        if settings.gemini_api_key.strip():
            raw = await _call_gemini_json(prompt)
            provider = "gemini"
        else:
            raw = await _call_openai_chat(
                "You are a precise subtitle translator returning strictly valid JSON.",
                prompt,
            )
            provider = "openai"

        cleaned = re.sub(r"^```(?:json)?|```$", "", raw.strip(), flags=re.MULTILINE).strip()
        parsed_list = json.loads(cleaned)
        by_id = {int(item["id"]): str(item["text"]) for item in parsed_list}
        for i, orig in enumerate(batch):
            out_texts.append(by_id.get(i, orig.text))

    out_cues = [
        SubtitleCue(
            index=c.index,
            start_sec=c.start_sec,
            end_sec=c.end_sec,
            text=out_texts[idx].strip() or c.text,
        )
        for idx, c in enumerate(cues)
    ]
    return TranslateResponse(
        target_language=req.target_language,
        vtt_content=cues_to_vtt(out_cues),
        srt_content=cues_to_srt(out_cues),
        cues=out_cues,
        provider=provider,
    )
