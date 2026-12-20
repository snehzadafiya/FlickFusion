from __future__ import annotations

import numpy as np
from sklearn.feature_extraction.text import HashingVectorizer

from .schemas import SemanticSearchHit, SemanticSearchRequest

DIMENSIONS = 384

_word_vectorizer = HashingVectorizer(
    n_features=DIMENSIONS,
    alternate_sign=False,
    ngram_range=(1, 2),
    analyzer="word",
    norm=None,
)

_char_vectorizer = HashingVectorizer(
    n_features=DIMENSIONS,
    alternate_sign=False,
    ngram_range=(3, 4),
    analyzer="char_wb",
    norm=None,
)


def embed_texts(texts: list[str]) -> list[list[float]]:
    clean = [t.strip() or " " for t in texts]
    word_mat = _word_vectorizer.transform(clean).toarray()
    char_mat = _char_vectorizer.transform(clean).toarray()
    combined = word_mat * 0.75 + char_mat * 0.25
    norms = np.linalg.norm(combined, axis=1, keepdims=True)
    norms = np.where(norms == 0, 1.0, norms)
    normalized = combined / norms
    return [[round(float(x), 6) for x in row] for row in normalized]


def cosine_sim(a: np.ndarray, b: np.ndarray) -> float:
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom == 0.0:
        return 0.0
    return float(np.dot(a, b) / denom)


def semantic_search_chunks(req: SemanticSearchRequest) -> list[SemanticSearchHit]:
    if not req.chunks:
        return []

    query_vec = np.asarray(embed_texts([req.query])[0], dtype=np.float64)
    missing_indices: list[int] = []
    missing_texts: list[str] = []

    for idx, ch in enumerate(req.chunks):
        if not ch.embedding or len(ch.embedding) != DIMENSIONS:
            missing_indices.append(idx)
            missing_texts.append(ch.text)

    computed: dict[int, list[float]] = {}
    if missing_texts:
        vecs = embed_texts(missing_texts)
        for pos, orig_idx in enumerate(missing_indices):
            computed[orig_idx] = vecs[pos]

    hits: list[SemanticSearchHit] = []
    q_terms = {t for t in req.query.lower().split() if len(t) > 2}

    for idx, ch in enumerate(req.chunks):
        vec = np.asarray(computed.get(idx) or ch.embedding or [], dtype=np.float64)
        if vec.size != DIMENSIONS:
            continue
        score = cosine_sim(query_vec, vec)
        # Small lexical exact-term boost for high-precision dialogue hits
        lower_text = ch.text.lower()
        term_hits = sum(1 for t in q_terms if t in lower_text)
        if term_hits > 0:
            score += min(0.18, 0.06 * term_hits)
        if score <= 0.04:
            continue
        hits.append(
            SemanticSearchHit(
                media_id=ch.media_id,
                media_title=ch.media_title,
                chunk_index=ch.chunk_index,
                start_sec=ch.start_sec,
                end_sec=ch.end_sec,
                text=ch.text,
                score=round(float(score), 4),
            )
        )

    hits.sort(key=lambda h: h.score, reverse=True)
    return hits[: req.limit]
