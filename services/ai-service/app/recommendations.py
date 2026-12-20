from __future__ import annotations

from collections import defaultdict
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from .schemas import (
    MediaCandidate,
    RecommendationRequest,
    RecommendationResponse,
    RecommendationScore,
    UserInteraction,
)


def _media_to_document(item: MediaCandidate) -> str:
    parts = [
        item.title,
        item.media_type,
        " ".join(item.genres),
        " ".join(item.tags),
        " ".join(item.cast_names),
        item.director or "",
        item.language or "",
        item.synopsis or "",
        item.description or "",
    ]
    return " ".join(p for p in parts if p).strip() or item.title


def _interaction_weight(inter: UserInteraction) -> float:
    score = 0.0
    if inter.is_favourite:
        score += 1.6
    if inter.completed:
        score += 1.2
    elif inter.watch_ratio > 0:
        score += min(1.0, max(0.1, inter.watch_ratio))
    if inter.rating_score is not None:
        rating_map = {1: -1.0, 2: -0.4, 3: 0.4, 4: 1.1, 5: 1.8}
        score += rating_map.get(inter.rating_score, 0.0)
    return score


def _collaborative_boosts(
    watched_positive_ids: set[str],
    peer_interactions: list[UserInteraction],
) -> dict[str, float]:
    if not watched_positive_ids or not peer_interactions:
        return {}

    by_user: dict[str, set[str]] = defaultdict(set)
    for pi in peer_interactions:
        if _interaction_weight(pi) > 0.4:
            by_user[pi.user_id].add(pi.media_id)

    if len(by_user) < 2:
        return {}

    boosts: dict[str, float] = defaultdict(float)
    for peer_media in by_user.values():
        overlap = len(watched_positive_ids & peer_media)
        if overlap <= 0:
            continue
        jaccard = overlap / max(1, len(watched_positive_ids | peer_media))
        for mid in peer_media - watched_positive_ids:
            boosts[mid] += jaccard
    if not boosts:
        return {}
    max_b = max(boosts.values())
    return {k: (v / max_b) for k, v in boosts.items()} if max_b > 0 else {}


def generate_recommendations(req: RecommendationRequest) -> RecommendationResponse:
    if not req.catalog:
        return RecommendationResponse(items=[], strategy="cold-start")

    id_to_item = {item.media_id: item for item in req.catalog}
    user_weights = {
        inter.media_id: _interaction_weight(inter)
        for inter in req.user_interactions
        if inter.media_id in id_to_item
    }
    completed_ids = {
        inter.media_id for inter in req.user_interactions if inter.completed
    }
    watched_positive_ids = {mid for mid, w in user_weights.items() if w > 0.3}

    # Cold-start ranking when user has no history, favourites, or ratings yet
    if not watched_positive_ids:
        ranked: list[tuple[MediaCandidate, float, str]] = []
        for item in req.catalog:
            lang_bonus = (
                0.2
                if item.language and item.language.lower().startswith(req.preferred_language.lower())
                else 0.0
            )
            year_bonus = (
                max(0.0, (item.release_year - 1990) / 100.0)
                if item.release_year
                else 0.05
            )
            raw_score = float(item.popularity_score) * 0.65 + lang_bonus + year_bonus
            genre_label = item.genres[0] if item.genres else item.media_type.lower()
            ranked.append((item, round(raw_score, 4), f"Popular {genre_label} starter pick"))
        ranked.sort(key=lambda pair: pair[1], reverse=True)
        return RecommendationResponse(
            strategy="cold-start",
            items=[
                RecommendationScore(
                    media_id=item.media_id,
                    score=score,
                    reason=reason,
                    strategy="cold-start",
                )
                for item, score, reason in ranked[: req.limit]
            ],
        )

    docs = [_media_to_document(item) for item in req.catalog]
    vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), min_df=1)
    tfidf_matrix = vectorizer.fit_transform(docs)
    idx_by_id = {item.media_id: idx for idx, item in enumerate(req.catalog)}

    profile_vec = np.zeros((1, tfidf_matrix.shape[1]), dtype=np.float64)
    total_pos_weight = 0.0
    anchor_titles: list[tuple[str, float]] = []

    for mid, weight in user_weights.items():
        if mid not in idx_by_id or weight == 0:
            continue
        row = tfidf_matrix[idx_by_id[mid]].toarray()
        profile_vec += weight * row
        if weight > 0:
            total_pos_weight += weight
            anchor_titles.append((id_to_item[mid].title, weight))

    if total_pos_weight <= 0 or np.linalg.norm(profile_vec) == 0:
        return RecommendationResponse(items=[], strategy="cold-start")

    anchor_titles.sort(key=lambda p: p[1], reverse=True)
    top_anchor = anchor_titles[0][0]
    sims = cosine_similarity(profile_vec, tfidf_matrix)[0]
    collab = _collaborative_boosts(watched_positive_ids, req.peer_interactions)
    strategy = "hybrid-collaborative" if collab else "content-tfidf"

    scored: list[RecommendationScore] = []
    for idx, item in enumerate(req.catalog):
        if item.media_id in completed_ids:
            continue
        content_score = float(sims[idx])
        collab_score = float(collab.get(item.media_id, 0.0))
        pop_bonus = min(0.15, float(item.popularity_score) * 0.05)
        final_score = round(content_score * 0.72 + collab_score * 0.20 + pop_bonus, 4)

        if collab_score > 0.25:
            reason = f"Similar to '{top_anchor}' & popular with viewers who watched it"
        elif content_score > 0.15 and item.genres:
            reason = f"Matches your interest in {', '.join(item.genres[:2])} like '{top_anchor}'"
        elif content_score > 0.05:
            reason = f"Related metadata & themes to '{top_anchor}'"
        else:
            reason = "Trending addition across FlickFusion"

        scored.append(
            RecommendationScore(
                media_id=item.media_id,
                score=final_score,
                reason=reason,
                strategy=strategy,
            )
        )

    scored.sort(key=lambda r: r.score, reverse=True)
    return RecommendationResponse(items=scored[: req.limit], strategy=strategy)
