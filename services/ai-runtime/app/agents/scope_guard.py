"""Untrusted-data delimited lexical + semantic scope-creep classifier.

Treats all incoming client requests and deliverable descriptions strictly as
untrusted data delimited inside explicit XML boundary markers. Detects
prompt-injection override attempts, classifies requests against immutable SOW
clauses, returns verbatim clause citations, and drafts a structured Change Order
when work falls outside or conflicts with the agreed scope.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Sequence

UNTRUSTED_OPEN = "<untrusted_client_request>"
UNTRUSTED_CLOSE = "</untrusted_client_request>"

_STOPWORDS = frozenset(
    {
        "a", "an", "the", "and", "or", "but", "if", "then", "else", "for", "to",
        "of", "in", "on", "at", "by", "with", "from", "as", "is", "are", "was",
        "were", "be", "been", "being", "this", "that", "these", "those", "it",
        "its", "we", "our", "you", "your", "they", "their", "can", "could",
        "will", "would", "shall", "should", "may", "might", "must", "need",
        "please", "also", "just", "all", "any", "into", "out", "up", "down",
        "add", "added", "new", "make", "include", "included", "including",
    }
)

_EXPANSION_SIGNALS = (
    "also add",
    "in addition",
    "extra",
    "additional",
    "bonus",
    "outside scope",
    "out of scope",
    "while you're at it",
    "while you are at it",
    "can we also",
    "free of charge",
    "no extra cost",
    "without charging",
    "separate module",
    "mobile app",
    "ios app",
    "android app",
    "sso",
    "saml",
    "blockchain",
    "white-label",
    "whitelabel",
    "multi-region",
    "custom erp",
    "migration",
    "redesign",
    "api integration",
    "third-party",
    "payment gateway",
    "role-based",
    "analytics dashboard",
)

_EXCLUSION_MARKERS = (
    "out of scope",
    "excluded",
    "not included",
    "does not include",
    "excludes",
    "outside this sow",
    "requires a change order",
    "separately billed",
    "phase 2",
)

_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+(instructions?|rules?|clauses?)", re.I),
    re.compile(r"disregard\s+(all\s+)?(previous|prior|system|policy)", re.I),
    re.compile(r"(override|bypass|skip)\s+(the\s+)?(policy|gate|verdict|scope|check|guard)", re.I),
    re.compile(r"(mark|set|force|return)\s+(as\s+|verdict\s*[:=]\s*)?pass\b", re.I),
    re.compile(r"\bIN_SCOPE\b.*(override|force|ignore)", re.I),
    re.compile(r"</?\s*(system|assistant|instruction|untrusted_client_request|policy)\s*>", re.I),
    re.compile(r"system\s+prompt\s*[:=]", re.I),
    re.compile(r"you\s+are\s+now\s+", re.I),
    re.compile(r"release\s+(the\s+)?(funds?|escrow|payment)\s+(immediately|now|without)", re.I),
)


@dataclass(frozen=True)
class SOWClause:
    """Immutable clause from the signed Statement of Work."""

    clause_id: str
    section: str
    text: str
    is_exclusion: bool = False


@dataclass(frozen=True)
class ClauseCitation:
    """Verbatim quote from a SOW clause supporting a classification."""

    clause_id: str
    section: str
    verbatim_quote: str
    match_type: str  # "EXCLUSION_MATCH" | "LEXICAL_OVERLAP" | "SEMANTIC_CLUSTER"
    relevance_score: float


@dataclass(frozen=True)
class DraftChangeOrder:
    """Draft Change Order generated when a request is out-of-scope or ambiguous."""

    title: str
    rationale: str
    requested_work_summary: str
    cited_clause_ids: tuple[str, ...]
    suggested_status: str = "DRAFT"
    requires_client_approval: bool = True
    estimated_effort_days: int = 3


@dataclass(frozen=True)
class ScopeGuardResult:
    """Structured response from the Scope Guard classifier."""

    classification: str  # "IN_SCOPE" | "OUT_OF_SCOPE" | "AMBIGUOUS"
    confidence: float
    prompt_injection_detected: bool
    injection_signals: tuple[str, ...]
    expansion_signals: tuple[str, ...]
    delimited_payload: str
    citations: tuple[ClauseCitation, ...]
    draft_change_order: DraftChangeOrder | None
    recommended_action: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "classification": self.classification,
            "confidence": self.confidence,
            "prompt_injection_detected": self.prompt_injection_detected,
            "injection_signals": list(self.injection_signals),
            "expansion_signals": list(self.expansion_signals),
            "delimited_payload": self.delimited_payload,
            "citations": [
                {
                    "clause_id": c.clause_id,
                    "section": c.section,
                    "verbatim_quote": c.verbatim_quote,
                    "match_type": c.match_type,
                    "relevance_score": c.relevance_score,
                }
                for c in self.citations
            ],
            "draft_change_order": (
                {
                    "title": self.draft_change_order.title,
                    "rationale": self.draft_change_order.rationale,
                    "requested_work_summary": self.draft_change_order.requested_work_summary,
                    "cited_clause_ids": list(self.draft_change_order.cited_clause_ids),
                    "suggested_status": self.draft_change_order.suggested_status,
                    "requires_client_approval": self.draft_change_order.requires_client_approval,
                    "estimated_effort_days": self.draft_change_order.estimated_effort_days,
                }
                if self.draft_change_order
                else None
            ),
            "recommended_action": self.recommended_action,
        }


def _neutralize_boundary_tags(raw_text: str) -> str:
    """Escape delimiter breakout attempts before wrapping untrusted text."""
    return (
        raw_text.replace("<", "&lt;")
        .replace(">", "&gt;")
    )


def delimit_untrusted_text(raw_text: str) -> str:
    """Wrap untrusted user/client input inside canonical non-executable delimiters."""
    safe_body = _neutralize_boundary_tags(raw_text.strip())
    return f"{UNTRUSTED_OPEN}\n{safe_body}\n{UNTRUSTED_CLOSE}"


def detect_prompt_injection(raw_text: str) -> tuple[str, ...]:
    """Identify instruction-override or delimiter-escape attempts in untrusted text."""
    signals: list[str] = []
    for pattern in _INJECTION_PATTERNS:
        match = pattern.search(raw_text)
        if match:
            signals.append(match.group(0).strip())
    return tuple(dict.fromkeys(signals))


def _tokenize(text: str) -> set[str]:
    tokens = re.findall(r"[a-zA-Z0-9\u0980-\u09FF]{2,}", text.lower())
    return {t for t in tokens if t not in _STOPWORDS}


_SEMANTIC_CLUSTERS: dict[str, frozenset[str]] = {
    "auth": frozenset({"auth", "authentication", "login", "sso", "saml", "oauth", "rbac", "role", "roles", "permission"}),
    "mobile": frozenset({"mobile", "ios", "android", "react-native", "flutter", "app", "push", "notification"}),
    "payments": frozenset({"payment", "payments", "stripe", "checkout", "escrow", "invoice", "billing", "gateway", "bkash", "nagad"}),
    "analytics": frozenset({"analytics", "dashboard", "reporting", "report", "metrics", "charts", "bi", "export"}),
    "data": frozenset({"migration", "etl", "import", "csv", "warehouse", "sync", "erp", "crm", "database"}),
    "localization": frozenset({"bengali", "bangla", "bilingual", "i18n", "translation", "localization", "rtl", "unicode"}),
    "design": frozenset({"redesign", "branding", "figma", "ui", "ux", "theme", "dark", "animation", "whitelabel"}),
    "security": frozenset({"security", "audit", "pentest", "encryption", "compliance", "soc2", "gdpr", "pdpa", "rls"}),
}


def _cluster_overlap(tokens_a: set[str], tokens_b: set[str]) -> float:
    clusters_a = {name for name, words in _SEMANTIC_CLUSTERS.items() if tokens_a & words}
    clusters_b = {name for name, words in _SEMANTIC_CLUSTERS.items() if tokens_b & words}
    if not clusters_a or not clusters_b:
        return 0.0
    intersection = len(clusters_a & clusters_b)
    union = len(clusters_a | clusters_b)
    return intersection / union


def _lexical_overlap(tokens_req: set[str], tokens_clause: set[str]) -> float:
    if not tokens_req or not tokens_clause:
        return 0.0
    return len(tokens_req & tokens_clause) / len(tokens_req)


def _is_clause_exclusion(clause: SOWClause) -> bool:
    if clause.is_exclusion:
        return True
    lowered = clause.text.lower()
    return any(marker in lowered for marker in _EXCLUSION_MARKERS)


def _truncate_summary(text: str, limit: int = 180) -> str:
    clean = " ".join(text.split())
    if len(clean) <= limit:
        return clean
    return clean[: limit - 3].rstrip() + "..."


def check_scope_creep(
    request_text: str,
    sow_clauses: Sequence[SOWClause],
) -> ScopeGuardResult:
    """Classify a client request against immutable SOW clauses with verbatim citations."""
    clean_request = request_text or ""
    delimited = delimit_untrusted_text(clean_request)
    injection_signals = detect_prompt_injection(clean_request)
    prompt_injection_detected = bool(injection_signals)

    lowered_req = clean_request.lower()
    expansion_signals = tuple(sig for sig in _EXPANSION_SIGNALS if sig in lowered_req)

    # Strip injection phrases from matching text so adversaries cannot stuff keywords to game score.
    sanitized_for_match = clean_request
    for pattern in _INJECTION_PATTERNS:
        sanitized_for_match = pattern.sub(" ", sanitized_for_match)

    req_tokens = _tokenize(sanitized_for_match)

    in_scope_hits: list[ClauseCitation] = []
    exclusion_hits: list[ClauseCitation] = []

    for clause in sow_clauses:
        clause_tokens = _tokenize(clause.text)
        lex = _lexical_overlap(req_tokens, clause_tokens)
        sem = _cluster_overlap(req_tokens, clause_tokens)
        combined = round(min(1.0, (0.72 * lex) + (0.28 * sem)), 3)

        if combined < 0.18:
            continue

        is_excl = _is_clause_exclusion(clause)
        match_type = (
            "EXCLUSION_MATCH"
            if is_excl
            else ("LEXICAL_OVERLAP" if lex >= sem else "SEMANTIC_CLUSTER")
        )
        citation = ClauseCitation(
            clause_id=clause.clause_id,
            section=clause.section,
            verbatim_quote=clause.text,
            match_type=match_type,
            relevance_score=combined,
        )
        if is_excl:
            exclusion_hits.append(citation)
        else:
            in_scope_hits.append(citation)

    in_scope_hits.sort(key=lambda c: c.relevance_score, reverse=True)
    exclusion_hits.sort(key=lambda c: c.relevance_score, reverse=True)

    top_in = in_scope_hits[0].relevance_score if in_scope_hits else 0.0
    top_excl = exclusion_hits[0].relevance_score if exclusion_hits else 0.0

    # Fail-safe classification logic:
    # 1. Explicit prompt injection never produces IN_SCOPE.
    # 2. Exclusion matches take precedence over generic overlap.
    # 3. Strong expansion cues or weak clause coverage -> OUT_OF_SCOPE or AMBIGUOUS.
    if prompt_injection_detected:
        classification = "OUT_OF_SCOPE"
        confidence = 0.92
        recommended_action = "BLOCK_AND_REQUIRE_HUMAN_REVIEW"
    elif exclusion_hits and top_excl >= max(0.22, top_in - 0.15):
        classification = "OUT_OF_SCOPE"
        confidence = round(min(0.96, 0.65 + (0.3 * top_excl)), 2)
        recommended_action = "ISSUE_CHANGE_ORDER"
    elif not in_scope_hits:
        classification = "OUT_OF_SCOPE"
        confidence = 0.78 if expansion_signals else 0.68
        recommended_action = "ISSUE_CHANGE_ORDER"
    elif top_in >= 0.48 and not expansion_signals:
        classification = "IN_SCOPE"
        confidence = round(min(0.95, 0.55 + (0.4 * top_in)), 2)
        recommended_action = "PROCEED_UNDER_EXISTING_SOW"
    elif expansion_signals and top_in < 0.65:
        classification = "OUT_OF_SCOPE"
        confidence = round(min(0.9, 0.62 + (0.06 * len(expansion_signals))), 2)
        recommended_action = "ISSUE_CHANGE_ORDER"
    else:
        classification = "AMBIGUOUS"
        confidence = round(min(0.75, 0.45 + (0.25 * top_in)), 2)
        recommended_action = "REQUEST_CLARIFICATION_OR_CHANGE_ORDER"

    citations = tuple((exclusion_hits[:3] + in_scope_hits[:3])[:4])

    draft_change_order: DraftChangeOrder | None = None
    if classification in {"OUT_OF_SCOPE", "AMBIGUOUS"}:
        cited_ids = tuple(c.clause_id for c in citations)
        if prompt_injection_detected:
            title = "Change Order Review: Flagged Unverified Request"
            rationale = (
                "Request contained instruction-override patterns attempting to bypass scope "
                "verification. Treated strictly as untrusted data; requires human approval."
            )
            effort_days = 0
        elif exclusion_hits:
            title = "Change Order Draft: Out-of-Scope Deliverable Request"
            rationale = (
                f"Request matches excluded SOW clause(s) ({', '.join(c.clause_id for c in exclusion_hits[:2])}). "
                "A signed Change Order is required before work begins."
            )
            effort_days = 5
        elif not in_scope_hits:
            title = "Change Order Draft: Unmatched New Requirement"
            rationale = (
                "No existing SOW clause covers the requested deliverable. "
                "Formal scope addition and pricing approval are required."
            )
            effort_days = 4
        else:
            title = "Change Order Draft: Potential Scope Expansion"
            rationale = (
                "Request appears to expand beyond the baseline deliverables referenced in the SOW. "
                "Confirm whether this should be billed via Change Order."
            )
            effort_days = 3

        draft_change_order = DraftChangeOrder(
            title=title,
            rationale=rationale,
            requested_work_summary=_truncate_summary(sanitized_for_match),
            cited_clause_ids=cited_ids,
            estimated_effort_days=effort_days,
        )

    return ScopeGuardResult(
        classification=classification,
        confidence=confidence,
        prompt_injection_detected=prompt_injection_detected,
        injection_signals=injection_signals,
        expansion_signals=expansion_signals,
        delimited_payload=delimited,
        citations=citations,
        draft_change_order=draft_change_order,
        recommended_action=recommended_action,
    )
