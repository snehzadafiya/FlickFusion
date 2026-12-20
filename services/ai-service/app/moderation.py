from __future__ import annotations

import re

from .schemas import ModerationRequest, ModerationResponse

_ABUSIVE_PATTERNS = [
    r"\bkill\s+your\s*self\b",
    r"\bkys\b",
    r"\bgo\s+die\b",
    r"\bidiot\b",
    r"\btrash\b",
    r"\bfuck\s+you\b",
    r"\bshut\s+up\s+loser\b",
]

_SPAM_PATTERNS = [
    r"(.)\1{9,}",
    r"\bfree\s+nitro\b",
    r"\bclaim\s+your\s+prize\b",
    r"\btelegram\.me\b|\bt\.me/\+",
    r"\bcrypto\s+giveaway\b",
]

_URL_RE = re.compile(r"https?://([^\s/]+)", re.IGNORECASE)
_SHORTENER_DOMAINS = {"bit.ly", "tinyurl.com", "rb.gy", "is.gd", "shorturl.at"}


def evaluate_chat_message(req: ModerationRequest) -> ModerationResponse:
    text = req.content.strip()
    lower = text.lower()
    categories: list[str] = []
    reasons: list[str] = []
    confidence = 0.08

    if any(re.search(pat, lower) for pat in _ABUSIVE_PATTERNS):
        categories.append("harassment_or_abuse")
        reasons.append("Contains potentially abusive or harassing phrasing")
        confidence = max(confidence, 0.84)

    if any(re.search(pat, lower) for pat in _SPAM_PATTERNS):
        categories.append("spam")
        reasons.append("Matches repetitive characters or promotional spam heuristics")
        confidence = max(confidence, 0.78)

    urls = _URL_RE.findall(lower)
    suspicious_hosts = [
        host
        for host in urls
        if host in _SHORTENER_DOMAINS or re.match(r"^\d{1,3}(?:\.\d{1,3}){3}$", host)
    ]
    if suspicious_hosts:
        categories.append("suspicious_link")
        reasons.append(
            f"Contains shortened or raw-IP link ({', '.join(suspicious_hosts[:2])})"
        )
        confidence = max(confidence, 0.82)

    # All-caps shouting heuristic
    letters = [ch for ch in text if ch.isalpha()]
    if len(letters) >= 18 and sum(1 for ch in letters if ch.isupper()) / len(letters) > 0.88:
        categories.append("excessive_caps")
        reasons.append("High proportion of uppercase letters")
        confidence = max(confidence, 0.55)

    if not categories:
        return ModerationResponse(
            flagged=False,
            severity="NONE",
            categories=[],
            confidence=confidence,
            explanation="No policy signals detected.",
            recommendation="ALLOW",
        )

    severity: str = "LOW"
    recommendation: str = "WARN"
    if "harassment_or_abuse" in categories or "suspicious_link" in categories:
        severity = "HIGH" if confidence >= 0.8 else "MEDIUM"
        recommendation = "FLAG_FOR_REVIEW"
    elif "spam" in categories:
        severity = "MEDIUM"
        recommendation = "FLAG_FOR_REVIEW"

    return ModerationResponse(
        flagged=True,
        severity=severity,  # type: ignore[arg-type]
        categories=categories,
        confidence=round(confidence, 2),
        explanation="; ".join(reasons) + " (advisory flag — requires human review or appeal).",
        recommendation=recommendation,  # type: ignore[arg-type]
    )
