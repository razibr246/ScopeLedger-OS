/**
 * Deterministic Fail-Closed Release Policy Gate for ScopeLedger OS
 *
 * Mirrors Python `services/ai-runtime/app/policy/release_gate.py`.
 *
 * Pure function — ZERO LLM calls, ZERO network I/O, ZERO payment tools.
 *
 * Invariants:
 * - Weights: MUST = 2, OPTIONAL = 1
 * - Verdicts: PASS = 1.0, PARTIAL = 0.5, FAIL = 0.0
 * - Missing or malformed verdict for ANY locked criterion ID defaults strictly to 0.0 (fail-closed)
 * - Release is APPROVED only when:
 *   1. At least one locked criterion exists
 *   2. Every MUST criterion has score === 1.0 (PASS)
 *   3. Weighted score percentage >= 80.0
 */

export type CriterionPriority = 'MUST' | 'OPTIONAL';

export type VerdictValue = 'PASS' | 'PARTIAL' | 'FAIL';

export type ReleaseDecision = 'APPROVE_RELEASE' | 'HOLD';

export const CRITERION_WEIGHTS: Record<CriterionPriority, number> = {
  MUST: 2,
  OPTIONAL: 1,
};

export const VERDICT_SCORES: Record<VerdictValue, number> = {
  PASS: 1.0,
  PARTIAL: 0.5,
  FAIL: 0.0,
};

export const RELEASE_SCORE_THRESHOLD_PCT = 80.0;

export interface LockedCriterion {
  id: string;
  priority: CriterionPriority;
  description?: string;
}

export interface SubmittedVerdict {
  criterion_id: string;
  verdict: unknown;
  evidence?: string | null;
}

export interface CriterionEvaluation {
  criterion_id: string;
  priority: CriterionPriority;
  weight: number;
  raw_verdict: unknown;
  normalized_verdict: VerdictValue | 'MISSING' | 'MALFORMED';
  score: number;
  weighted_score: number;
  passed: boolean;
}

export interface PolicyGateResult {
  decision: ReleaseDecision;
  approved: boolean;
  weighted_score_pct: number;
  threshold_pct: number;
  total_weight: number;
  earned_weight: number;
  all_must_passed: boolean;
  failed_must_ids: string[];
  missing_ids: string[];
  malformed_ids: string[];
  evaluations: CriterionEvaluation[];
  reasons: string[];
}

function isValidVerdict(value: unknown): value is VerdictValue {
  return value === 'PASS' || value === 'PARTIAL' || value === 'FAIL';
}

/**
 * Evaluate locked acceptance criteria against submitted verdicts.
 * Fails closed on any empty criteria list, missing verdict, malformed verdict,
 * duplicate conflicting verdict (treated as malformed), failed MUST criterion,
 * or weighted score below 80.0%.
 */
export function evaluateReleasePolicyGate(
  lockedCriteria: ReadonlyArray<LockedCriterion>,
  verdicts: ReadonlyArray<SubmittedVerdict>,
): PolicyGateResult {
  if (!lockedCriteria || lockedCriteria.length === 0) {
    return {
      decision: 'HOLD',
      approved: false,
      weighted_score_pct: 0,
      threshold_pct: RELEASE_SCORE_THRESHOLD_PCT,
      total_weight: 0,
      earned_weight: 0,
      all_must_passed: false,
      failed_must_ids: [],
      missing_ids: [],
      malformed_ids: [],
      evaluations: [],
      reasons: ['No locked acceptance criteria provided; failing closed.'],
    };
  }

  // Index submitted verdicts; mark duplicates as malformed to prevent override attacks.
  const verdictMap = new Map<string, SubmittedVerdict>();
  const duplicateIds = new Set<string>();
  for (const item of verdicts ?? []) {
    if (!item || typeof item.criterion_id !== 'string' || item.criterion_id.trim().length === 0) {
      continue;
    }
    const id = item.criterion_id.trim();
    if (verdictMap.has(id)) {
      duplicateIds.add(id);
    } else {
      verdictMap.set(id, item);
    }
  }

  let totalWeight = 0;
  let earnedWeight = 0;
  const failedMustIds: string[] = [];
  const missingIds: string[] = [];
  const malformedIds: string[] = [];
  const evaluations: CriterionEvaluation[] = [];

  for (const criterion of lockedCriteria) {
    const id = criterion.id.trim();
    const weight = CRITERION_WEIGHTS[criterion.priority] ?? 0;
    totalWeight += weight;

    const submitted = verdictMap.get(id);
    let normalizedVerdict: VerdictValue | 'MISSING' | 'MALFORMED';
    let rawVerdict: unknown = undefined;
    let score = 0.0;

    if (!submitted) {
      normalizedVerdict = 'MISSING';
      missingIds.push(id);
      score = 0.0;
    } else if (duplicateIds.has(id)) {
      normalizedVerdict = 'MALFORMED';
      rawVerdict = submitted.verdict;
      malformedIds.push(id);
      score = 0.0;
    } else {
      rawVerdict = submitted.verdict;
      if (typeof rawVerdict === 'string' && isValidVerdict(rawVerdict)) {
        normalizedVerdict = rawVerdict;
        score = VERDICT_SCORES[rawVerdict];
      } else {
        normalizedVerdict = 'MALFORMED';
        malformedIds.push(id);
        score = 0.0;
      }
    }

    const weightedScore = score * weight;
    earnedWeight += weightedScore;
    const passed = score === 1.0;

    if (criterion.priority === 'MUST' && !passed) {
      failedMustIds.push(id);
    }

    evaluations.push({
      criterion_id: id,
      priority: criterion.priority,
      weight,
      raw_verdict: rawVerdict,
      normalized_verdict: normalizedVerdict,
      score,
      weighted_score: weightedScore,
      passed,
    });
  }

  const weightedScorePct =
    totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 10000) / 100 : 0;
  const allMustPassed = failedMustIds.length === 0;
  const meetsThreshold = weightedScorePct >= RELEASE_SCORE_THRESHOLD_PCT;
  const approved = totalWeight > 0 && allMustPassed && meetsThreshold;

  const reasons: string[] = [];
  if (missingIds.length > 0) {
    reasons.push(`Missing verdicts defaulted to 0.0: ${missingIds.join(', ')}`);
  }
  if (malformedIds.length > 0) {
    reasons.push(`Malformed or duplicate verdicts defaulted to 0.0: ${malformedIds.join(', ')}`);
  }
  if (!allMustPassed) {
    reasons.push(`MUST criteria did not pass: ${failedMustIds.join(', ')}`);
  }
  if (!meetsThreshold) {
    reasons.push(
      `Weighted score ${weightedScorePct.toFixed(2)}% is below threshold ${RELEASE_SCORE_THRESHOLD_PCT.toFixed(2)}%`,
    );
  }
  if (approved) {
    reasons.push(
      `All MUST criteria passed and weighted score ${weightedScorePct.toFixed(2)}% >= ${RELEASE_SCORE_THRESHOLD_PCT.toFixed(2)}%`,
    );
  }

  return {
    decision: approved ? 'APPROVE_RELEASE' : 'HOLD',
    approved,
    weighted_score_pct: weightedScorePct,
    threshold_pct: RELEASE_SCORE_THRESHOLD_PCT,
    total_weight: totalWeight,
    earned_weight: earnedWeight,
    all_must_passed: allMustPassed,
    failed_must_ids: failedMustIds,
    missing_ids: missingIds,
    malformed_ids: malformedIds,
    evaluations,
    reasons,
  };
}
