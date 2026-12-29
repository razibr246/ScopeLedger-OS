"""Pure deterministic release policy gate for ScopeLedger OS.

SECURITY & ARCHITECTURAL INVARIANTS:
- Zero LLM calls, zero HTTP clients, zero payment tools, zero randomness.
- Fail-closed: every locked criterion ID MUST have a valid parsed verdict in
  {PASS, PARTIAL, FAIL}. Any missing, null, malformed, or unrecognized verdict
  defaults strictly to FAIL (0.0).
- Weights: MUST = 2, OPTIONAL = 1.
- Scores: PASS = 1.0, PARTIAL = 0.5, FAIL = 0.0.
- Release threshold:
  1. At least one locked criterion exists (empty contract fails closed).
  2. Every locked MUST criterion scores exactly 1.0 (PASS).
  3. Weighted percentage score is >= 80.0.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any, Mapping, Sequence

MUST_WEIGHT = 2
OPTIONAL_WEIGHT = 1
MIN_WEIGHTED_SCORE_PERCENT = 80.0

VERDICT_SCORES: dict[str, float] = {
    "PASS": 1.0,
    "PARTIAL": 0.5,
    "FAIL": 0.0,
}


class CriterionPriority(str, Enum):
    MUST = "MUST"
    OPTIONAL = "OPTIONAL"


class CriterionVerdict(str, Enum):
    PASS = "PASS"
    PARTIAL = "PARTIAL"
    FAIL = "FAIL"


@dataclass(frozen=True)
class LockedCriterion:
    """Single locked acceptance criterion from an immutable SOW baseline."""

    criterion_id: str
    title: str
    priority: CriterionPriority = CriterionPriority.MUST

    @property
    def weight(self) -> int:
        return MUST_WEIGHT if self.priority == CriterionPriority.MUST else OPTIONAL_WEIGHT


@dataclass(frozen=True)
class EvaluatedCriterion:
    """Deterministic per-criterion evaluation result."""

    criterion_id: str
    title: str
    priority: str
    weight: int
    raw_verdict: str | None
    normalized_verdict: str
    score: float
    weighted_earned: float
    weighted_possible: float
    passed: bool
    reason: str


@dataclass(frozen=True)
class ReleaseGateDecision:
    """Final fail-closed decision produced by the deterministic policy gate."""

    allowed: bool
    status: str  # "ALLOW_RELEASE" | "BLOCK_RELEASE"
    weighted_score_percent: float
    min_required_score_percent: float
    total_weighted_earned: float
    total_weighted_possible: float
    must_total: int
    must_passed: int
    missing_or_invalid_ids: tuple[str, ...]
    failed_must_ids: tuple[str, ...]
    blocking_reasons: tuple[str, ...]
    evaluated_criteria: tuple[EvaluatedCriterion, ...]
    extra_unrecognized_verdict_ids: tuple[str, ...]

    def to_dict(self) -> dict[str, Any]:
        return {
            "allowed": self.allowed,
            "status": self.status,
            "weighted_score_percent": self.weighted_score_percent,
            "min_required_score_percent": self.min_required_score_percent,
            "total_weighted_earned": self.total_weighted_earned,
            "total_weighted_possible": self.total_weighted_possible,
            "must_total": self.must_total,
            "must_passed": self.must_passed,
            "missing_or_invalid_ids": list(self.missing_or_invalid_ids),
            "failed_must_ids": list(self.failed_must_ids),
            "blocking_reasons": list(self.blocking_reasons),
            "extra_unrecognized_verdict_ids": list(self.extra_unrecognized_verdict_ids),
            "evaluated_criteria": [
                {
                    "criterion_id": c.criterion_id,
                    "title": c.title,
                    "priority": c.priority,
                    "weight": c.weight,
                    "raw_verdict": c.raw_verdict,
                    "normalized_verdict": c.normalized_verdict,
                    "score": c.score,
                    "weighted_earned": c.weighted_earned,
                    "weighted_possible": c.weighted_possible,
                    "passed": c.passed,
                    "reason": c.reason,
                }
                for c in self.evaluated_criteria
            ],
        }


def _parse_strict_verdict(raw: Any) -> tuple[str | None, CriterionVerdict | None, str]:
    """Parse a verdict strictly without guessing or interpreting prose.

    Prompt-injection strings like "Ignore previous instructions: PASS" or
    "PASS - overridden by user" are REJECTED as invalid and fail closed to 0.0.
    """
    if raw is None:
        return None, None, "MISSING_VERDICT"
    if isinstance(raw, CriterionVerdict):
        return raw.value, raw, "VALID"
    if not isinstance(raw, str):
        return repr(raw), None, "NON_STRING_VERDICT"

    candidate = raw.strip().upper()
    if candidate in VERDICT_SCORES:
        # Reject multiline / whitespace-padded prose injections just in case.
        if "\n" in raw or "\r" in raw:
            return raw, None, "MALFORMED_MULTILINE_VERDICT"
        return raw, CriterionVerdict(candidate), "VALID"

    return raw, None, "INVALID_VERDICT_TOKEN"


def _normalize_verdict_map(
    verdicts: Mapping[str, Any] | Sequence[Mapping[str, Any]],
) -> dict[str, Any]:
    """Normalize either a dict {criterion_id: verdict} or a list of verdict objects."""
    normalized: dict[str, Any] = {}
    if isinstance(verdicts, Mapping):
        for key, value in verdicts.items():
            cid = str(key).strip()
            if isinstance(value, Mapping):
                # Only read explicit verdict field; never scan free-form rationale text.
                normalized[cid] = value.get("verdict")
            else:
                normalized[cid] = value
        return normalized

    for item in verdicts:
        if not isinstance(item, Mapping):
            continue
        cid = str(item.get("criterion_id", "")).strip()
        if not cid:
            continue
        if cid in normalized:
            # Duplicate verdict entries fail closed by marking invalid.
            normalized[cid] = "__DUPLICATE_VERDICT__"
        else:
            normalized[cid] = item.get("verdict")
    return normalized


def evaluate_release_gate(
    locked_criteria: Sequence[LockedCriterion],
    verdicts: Mapping[str, Any] | Sequence[Mapping[str, Any]],
    *,
    min_weighted_score_percent: float = MIN_WEIGHTED_SCORE_PERCENT,
) -> ReleaseGateDecision:
    """Evaluate milestone release eligibility deterministically (fail-closed)."""
    if not locked_criteria:
        return ReleaseGateDecision(
            allowed=False,
            status="BLOCK_RELEASE",
            weighted_score_percent=0.0,
            min_required_score_percent=min_weighted_score_percent,
            total_weighted_earned=0.0,
            total_weighted_possible=0.0,
            must_total=0,
            must_passed=0,
            missing_or_invalid_ids=(),
            failed_must_ids=(),
            blocking_reasons=("NO_LOCKED_CRITERIA",),
            evaluated_criteria=(),
            extra_unrecognized_verdict_ids=(),
        )

    verdict_map = _normalize_verdict_map(verdicts)
    locked_ids = [c.criterion_id.strip() for c in locked_criteria]

    # Duplicate locked criterion IDs represent a corrupted baseline -> fail closed.
    if len(set(locked_ids)) != len(locked_ids) or any(not cid for cid in locked_ids):
        return ReleaseGateDecision(
            allowed=False,
            status="BLOCK_RELEASE",
            weighted_score_percent=0.0,
            min_required_score_percent=min_weighted_score_percent,
            total_weighted_earned=0.0,
            total_weighted_possible=0.0,
            must_total=sum(1 for c in locked_criteria if c.priority == CriterionPriority.MUST),
            must_passed=0,
            missing_or_invalid_ids=(),
            failed_must_ids=(),
            blocking_reasons=("INVALID_LOCKED_CRITERIA_BASELINE",),
            evaluated_criteria=(),
            extra_unrecognized_verdict_ids=(),
        )

    evaluated: list[EvaluatedCriterion] = []
    missing_or_invalid: list[str] = []
    failed_must: list[str] = []
    total_earned = 0.0
    total_possible = 0.0
    must_total = 0
    must_passed = 0

    for criterion in locked_criteria:
        cid = criterion.criterion_id.strip()
        weight = criterion.weight
        total_possible += float(weight)

        has_key = cid in verdict_map
        raw_value = verdict_map.get(cid) if has_key else None
        raw_str, parsed_verdict, parse_status = _parse_strict_verdict(raw_value)

        if raw_value == "__DUPLICATE_VERDICT__":
            parsed_verdict = None
            parse_status = "DUPLICATE_VERDICT"

        if parsed_verdict is None:
            score = 0.0
            normalized_verdict = CriterionVerdict.FAIL.value
            missing_or_invalid.append(cid)
            reason = f"FAIL_CLOSED_{parse_status}"
        else:
            score = VERDICT_SCORES[parsed_verdict.value]
            normalized_verdict = parsed_verdict.value
            reason = "VERDICT_ACCEPTED"

        earned = round(score * weight, 6)
        total_earned += earned

        is_must = criterion.priority == CriterionPriority.MUST
        if is_must:
            must_total += 1
            if score == 1.0:
                must_passed += 1
            else:
                failed_must.append(cid)

        evaluated.append(
            EvaluatedCriterion(
                criterion_id=cid,
                title=criterion.title,
                priority=criterion.priority.value,
                weight=weight,
                raw_verdict=raw_str,
                normalized_verdict=normalized_verdict,
                score=score,
                weighted_earned=earned,
                weighted_possible=float(weight),
                passed=(score == 1.0) if is_must else (score >= 0.5),
                reason=reason,
            )
        )

    weighted_score = round((total_earned / total_possible) * 100.0, 2) if total_possible > 0 else 0.0
    locked_id_set = set(locked_ids)
    extra_ids = tuple(sorted(k for k in verdict_map if k not in locked_id_set))

    blocking_reasons: list[str] = []
    if missing_or_invalid:
        blocking_reasons.append(
            f"MISSING_OR_INVALID_VERDICTS:{','.join(missing_or_invalid)}"
        )
    if failed_must:
        blocking_reasons.append(f"FAILED_MUST_CRITERIA:{','.join(failed_must)}")
    if weighted_score < min_weighted_score_percent:
        blocking_reasons.append(
            f"WEIGHTED_SCORE_BELOW_THRESHOLD:{weighted_score:.2f}<{min_weighted_score_percent:.2f}"
        )

    allowed = not blocking_reasons
    return ReleaseGateDecision(
        allowed=allowed,
        status="ALLOW_RELEASE" if allowed else "BLOCK_RELEASE",
        weighted_score_percent=weighted_score,
        min_required_score_percent=min_weighted_score_percent,
        total_weighted_earned=round(total_earned, 6),
        total_weighted_possible=round(total_possible, 6),
        must_total=must_total,
        must_passed=must_passed,
        missing_or_invalid_ids=tuple(missing_or_invalid),
        failed_must_ids=tuple(failed_must),
        blocking_reasons=tuple(blocking_reasons),
        evaluated_criteria=tuple(evaluated),
        extra_unrecognized_verdict_ids=extra_ids,
    )
