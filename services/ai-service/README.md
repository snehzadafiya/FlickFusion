# FlickFusion AI Service (`services/ai-service`)

Python 3.12 + FastAPI microservice managed with `uv` providing Phase 5 AI capabilities:

- **Subtitle Generation:** FFmpeg audio extraction (`16kHz` mono WAV) + `faster-whisper` transcription outputting SRT and WebVTT.
- **Subtitle Translation:** Multi-language cue translation (`en`, `hi`, `gu`, `es`, `fr`, etc.) preserving timestamps via `GEMINI_API_KEY` or `OPENAI_API_KEY`.
- **Movie Recommendations:** `scikit-learn` TF-IDF + cosine similarity with collaborative co-occurrence boosting and cold-start ranking fallback.
- **Spoiler-Protected Movie Assistant:** Restricts transcript retrieval strictly to `start_sec <= current_position_sec` and refuses to fabricate missing context.
- **Semantic Video Search:** 384-dimensional normalized vectors paired with `TranscriptChunk` / `pgvector` cosine search returning scene timestamps.
- **Chat Moderation Advisory:** Screens spam, harassment, abuse, and suspicious shortened/IP URLs for human review & appeal.

## Setup & Commands (Windows PowerShell)

```powershell
cd C:\Users\snehz\.gemini\antigravity\scratch\FlickFusion\services\ai-service
uv sync
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Or from the monorepo root:

```powershell
pnpm dev:ai
```

Run tests:

```powershell
cd C:\Users\snehz\.gemini\antigravity\scratch\FlickFusion\services\ai-service
uv run pytest
```
