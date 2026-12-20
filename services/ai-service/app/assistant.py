from __future__ import annotations

import numpy as np

from .config import settings
from .embeddings import cosine_sim, embed_texts
from .schemas import AssistantCitation, AssistantRequest, AssistantResponse
from .subtitles import _call_gemini_json, _call_openai_chat


def _fmt_mmss(sec: float) -> str:
    total = max(0, int(sec))
    mins = total // 60
    rem = total % 60
    return f"{mins:02d}:{rem:02d}"


async def answer_movie_question(req: AssistantRequest) -> AssistantResponse:
    # Strict spoiler barrier: ONLY allow transcript chunks starting at or before current playback time
    cutoff = max(0.0, float(req.current_position_sec))
    safe_chunks = [ch for ch in req.transcript_chunks if float(ch.start_sec) <= cutoff]

    citations: list[AssistantCitation] = []
    if safe_chunks:
        query_vec = np.asarray(embed_texts([req.question])[0], dtype=np.float64)
        chunk_vecs = embed_texts([c.text for c in safe_chunks])
        scored: list[tuple[float, int]] = []
        q_words = {w for w in req.question.lower().split() if len(w) > 2}

        for idx, ch in enumerate(safe_chunks):
            sim = cosine_sim(query_vec, np.asarray(chunk_vecs[idx], dtype=np.float64))
            lexical = sum(1 for w in q_words if w in ch.text.lower()) * 0.08
            recency = 0.05 * (ch.start_sec / max(cutoff, 1.0))
            scored.append((sim + lexical + recency, idx))

        scored.sort(key=lambda pair: pair[0], reverse=True)
        for _, idx in scored[:5]:
            chosen = safe_chunks[idx]
            citations.append(
                AssistantCitation(
                    start_sec=chosen.start_sec,
                    end_sec=chosen.end_sec,
                    text=chosen.text,
                )
            )
        citations.sort(key=lambda c: c.start_sec)

    has_metadata = bool(req.synopsis or req.director or req.cast_names or req.genres)
    if not citations and not has_metadata:
        return AssistantResponse(
            answer=(
                f"I don't have enough dialogue or metadata for '{req.title}' up to "
                f"{_fmt_mmss(cutoff)} to answer safely without guessing or risking spoilers. "
                "Generate or upload subtitles first to enable scene-grounded Q&A."
            ),
            cutoff_sec=cutoff,
            spoiler_protected=True,
            citations=[],
            provider="local-guard",
            insufficient_context=True,
        )

    context_lines: list[str] = [f"Title: {req.title}"]
    if req.genres:
        context_lines.append(f"Genres: {', '.join(req.genres)}")
    if req.director:
        context_lines.append(f"Director: {req.director}")
    if req.cast_names:
        context_lines.append(f"Cast: {', '.join(req.cast_names[:8])}")
    if req.synopsis:
        context_lines.append(f"Synopsis (overview): {req.synopsis}")
    if citations:
        context_lines.append(f"Authorized dialogue up to {_fmt_mmss(cutoff)}:")
        for c in citations:
            context_lines.append(f"[{_fmt_mmss(c.start_sec)} - {_fmt_mmss(c.end_sec)}] {c.text}")

    if settings.llm_configured:
        system_prompt = (
            "You are FlickFusion Movie Assistant. Answer strictly using ONLY the provided metadata "
            f"and dialogue before {_fmt_mmss(cutoff)}. NEVER reveal events or speculate past {_fmt_mmss(cutoff)}. "
            "If the context is insufficient to answer accurately, state clearly what is missing without fabricating details."
        )
        user_prompt = "\n".join(context_lines) + f"\n\nViewer question: {req.question}"
        try:
            if settings.gemini_api_key.strip():
                answer = await _call_gemini_json(f"{system_prompt}\n\n{user_prompt}")
                provider = "gemini"
            else:
                answer = await _call_openai_chat(system_prompt, user_prompt)
                provider = "openai"
            return AssistantResponse(
                answer=answer.strip(),
                cutoff_sec=cutoff,
                spoiler_protected=True,
                citations=citations,
                provider=provider,
                insufficient_context=False,
            )
        except Exception:
            # Fall back transparently to local extractive summary below
            pass

    # Local extractive non-fabricating summary when no LLM API key is configured
    parts: list[str] = []
    if citations:
        parts.append(
            f"Based strictly on dialogue observed up to {_fmt_mmss(cutoff)} in '{req.title}':"
        )
        for c in citations[:3]:
            parts.append(f"• [{_fmt_mmss(c.start_sec)}] {c.text}")
    else:
        meta_bits: list[str] = []
        if req.director:
            meta_bits.append(f"Directed by {req.director}")
        if req.cast_names:
            meta_bits.append(f"Cast includes {', '.join(req.cast_names[:4])}")
        if req.synopsis:
            meta_bits.append(f"Synopsis: {req.synopsis}")
        parts.append(
            f"No spoken subtitles before {_fmt_mmss(cutoff)} match your question, "
            f"so here is verified metadata only: {'. '.join(meta_bits)}."
        )

    parts.append(
        "(Spoiler-safe local extractive mode active; set GEMINI_API_KEY or OPENAI_API_KEY for conversational LLM responses.)"
    )
    return AssistantResponse(
        answer="\n".join(parts),
        cutoff_sec=cutoff,
        spoiler_protected=True,
        citations=citations,
        provider="local-extractive",
        insufficient_context=not bool(citations),
    )
