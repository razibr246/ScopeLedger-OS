/**
 * Client-side pure domain helpers for ScopeLedger OS UI.
 * Mirrors the exact invariants in lib/money.ts, lib/estimates.ts,
 * lib/escrow-state-machine.ts, and lib/release-policy-gate.ts so the UI
 * remains 100% deterministic and self-contained in both live and sandbox modes.
 */

export type CurrencyCode = 'USD' | 'BDT' | 'EUR' | 'GBP';
export type PaymentRail = 'BD_PSO_TCSA' | 'STRIPE_CONNECT';
export type EstimateStatus = 'draft' | 'sent' | 'accepted' | 'rejected';
export type VerdictValue = 'PASS' | 'PARTIAL' | 'FAIL';
export type CriterionTier = 'MUST' | 'OPTIONAL';

export interface FeeBreakdown {
  rail: PaymentRail;
  grossMinor: number;
  buyerFeeMinor: number;
  orchestrationFeeMinor: number;
  netProviderMinor: number;
  ruleApplied: string;
}

export interface ErqSplitResult {
  totalUsdMinor: number;
  erqUsdMinor: number;
  convertedUsdMinor: number;
  fxRateBdtPerUsd: number;
  convertedBdtMinor: number;
  circularRef: string;
}

export interface CriterionEvidence {
  id: string;
  title: string;
  tier: CriterionTier;
  sowClauseRef: string;
  sowVerbatimQuote: string;
  deliverableQuote: string;
  artifactRef: string;
  verdict: VerdictValue | null; // null simulates missing verdict -> fail-closed 0.0
  discrepancyNote?: string;
}

export interface PolicyGateCriterionResult {
  id: string;
  tier: CriterionTier;
  weight: number;
  verdict: VerdictValue | 'MISSING';
  score: number;
  passed: boolean;
}

export interface PolicyGateResult {
  canRelease: boolean;
  weightedScore: number; // 0..100
  threshold: number;
  mustFailures: string[];
  missingIds: string[];
  discrepancyIds: string[];
  results: PolicyGateCriterionResult[];
  reasons: string[];
}

export interface EstimateLineItemUI {
  id: string;
  description: string;
  quantity: number;
  unitPriceMinor: number;
  taxRateBps: number; // 100 bps = 1%
}

export interface EstimateUI {
  id: string;
  accountId: string;
  projectId: string | null;
  reference: string;
  title: string;
  currency: CurrencyCode;
  status: EstimateStatus;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  items: EstimateLineItemUI[];
}

export interface AgentStepUI {
  id: string;
  order: number;
  agent: 'supervisor' | 'scope_auditor' | 'verifier' | 'policy_gate' | 'compliance';
  title: string;
  summary: string;
  status: 'completed' | 'active' | 'warning' | 'blocked';
  durationMs: number;
  timestamp: string;
  evidenceRef?: string;
  hashPreview?: string;
}

export interface ScopeGuardResult {
  verdict: 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'AMBIGUOUS';
  confidence: number;
  matchedClauseRef: string;
  matchedClauseText: string;
  rationale: string;
  suggestedHours: number;
  suggestedAmountMinor: number;
  currency: CurrencyCode;
  sanitizedInputPreview: string;
}

export const DEFAULT_DEMO_ACCOUNT_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

export function formatMinorUnits(minor: number, currency: CurrencyCode = 'USD'): string {
  const safeMinor = Number.isFinite(minor) ? Math.trunc(minor) : 0;
  const amount = safeMinor / 100;
  const locale = currency === 'BDT' ? 'en-BD' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Compute rail fees in integer minor units.
 * - BD_PSO_TCSA: mandatory $0 buyer fee; 0% buyer surcharge.
 * - STRIPE_CONNECT: 0.5% orchestration fee capped at $150.00 (15000 minor units) per milestone.
 */
export function calculateRailFees(grossMinor: number, rail: PaymentRail): FeeBreakdown {
  const gross = Math.max(0, Math.trunc(grossMinor));
  if (rail === 'BD_PSO_TCSA') {
    return {
      rail,
      grossMinor: gross,
      buyerFeeMinor: 0,
      orchestrationFeeMinor: 0,
      netProviderMinor: gross,
      ruleApplied: 'BD_PSO_TCSA: Buyer fee hard-locked to 0 minor units',
    };
  }
  const rawFee = Math.round((gross * 5) / 1000); // 0.5% integer-rounded
  const cappedFee = Math.min(rawFee, 15000);
  return {
    rail,
    grossMinor: gross,
    buyerFeeMinor: 0,
    orchestrationFeeMinor: cappedFee,
    netProviderMinor: Math.max(0, gross - cappedFee),
    ruleApplied:
      rawFee > 15000
        ? 'STRIPE_CONNECT: 0.5% orchestration fee capped at $150.00/milestone'
        : 'STRIPE_CONNECT: 0.5% orchestration fee applied in minor units',
  };
}

/**
 * Bangladesh Bank July 2026 FEPD-1 Circular No. 22:
 * 50% retained in USD ERQ account, 50% converted to BDT.
 * Odd cents round safely so erqUsdMinor + convertedUsdMinor === totalUsdMinor.
 */
export function calculateErqSplit(
  totalUsdMinor: number,
  fxRateBdtPerUsd: number
): ErqSplitResult {
  const total = Math.max(0, Math.trunc(totalUsdMinor));
  const rate = Number.isFinite(fxRateBdtPerUsd) && fxRateBdtPerUsd > 0 ? fxRateBdtPerUsd : 122.0;
  const erqUsdMinor = Math.floor(total / 2);
  const convertedUsdMinor = total - erqUsdMinor;
  const convertedBdtMinor = Math.round(convertedUsdMinor * rate);
  return {
    totalUsdMinor: total,
    erqUsdMinor,
    convertedUsdMinor,
    fxRateBdtPerUsd: rate,
    convertedBdtMinor,
    circularRef: 'Bangladesh Bank FEPD-1 Circular No. 22 (July 2026)',
  };
}

export function calculateEstimateTotals(items: EstimateLineItemUI[]): {
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
} {
  let subtotalMinor = 0;
  let taxMinor = 0;
  for (const item of items) {
    const qty = Number.isFinite(item.quantity) ? Math.max(0, Math.trunc(item.quantity)) : 0;
    const price = Number.isFinite(item.unitPriceMinor)
      ? Math.max(0, Math.trunc(item.unitPriceMinor))
      : 0;
    const bps = Number.isFinite(item.taxRateBps) ? Math.max(0, Math.trunc(item.taxRateBps)) : 0;
    const lineSubtotal = qty * price;
    const lineTax = Math.round((lineSubtotal * bps) / 10000);
    subtotalMinor += lineSubtotal;
    taxMinor += lineTax;
  }
  return { subtotalMinor, taxMinor, totalMinor: subtotalMinor + taxMinor };
}

export function getAllowedEstimateTransitions(status: EstimateStatus): EstimateStatus[] {
  switch (status) {
    case 'draft':
      return ['sent'];
    case 'sent':
      return ['accepted', 'rejected'];
    case 'accepted':
    case 'rejected':
      return [];
  }
}

/**
 * Pure deterministic fail-closed release policy gate.
 * - MUST weight = 2, OPTIONAL weight = 1
 * - PASS = 1.0, PARTIAL = 0.5, FAIL = 0.0, MISSING/invalid = 0.0 (fail-closed)
 * - Every MUST criterion must score 1.0
 * - Weighted score must be >= 80.0
 */
export function evaluateReleasePolicyGate(
  criteria: CriterionEvidence[],
  threshold = 80
): PolicyGateResult {
  let totalWeight = 0;
  let weightedEarned = 0;
  const mustFailures: string[] = [];
  const missingIds: string[] = [];
  const discrepancyIds: string[] = [];

  const results: PolicyGateCriterionResult[] = criteria.map((c) => {
    const weight = c.tier === 'MUST' ? 2 : 1;
    totalWeight += weight;

    let score = 0;
    let verdict: VerdictValue | 'MISSING' = 'MISSING';
    if (c.verdict === 'PASS') {
      score = 1.0;
      verdict = 'PASS';
    } else if (c.verdict === 'PARTIAL') {
      score = 0.5;
      verdict = 'PARTIAL';
    } else if (c.verdict === 'FAIL') {
      score = 0.0;
      verdict = 'FAIL';
    } else {
      score = 0.0;
      verdict = 'MISSING';
      missingIds.push(c.id);
    }

    weightedEarned += weight * score;

    if (c.tier === 'MUST' && score < 1.0) {
      mustFailures.push(c.id);
    }
    if (score < 1.0) {
      discrepancyIds.push(c.id);
    }

    return {
      id: c.id,
      tier: c.tier,
      weight,
      verdict,
      score,
      passed: score === 1.0,
    };
  });

  const weightedScore =
    totalWeight === 0 ? 0 : Math.round((weightedEarned / totalWeight) * 10000) / 100;

  const reasons: string[] = [];
  if (criteria.length === 0) reasons.push('No locked acceptance criteria supplied (fail-closed).');
  if (missingIds.length > 0)
    reasons.push(`Missing verdict for ${missingIds.join(', ')} defaulted to 0.0 (fail-closed).`);
  if (mustFailures.length > 0)
    reasons.push(`MUST criterion failure blocks release: ${mustFailures.join(', ')}.`);
  if (weightedScore < threshold)
    reasons.push(`Weighted score ${weightedScore.toFixed(1)}% is below ${threshold.toFixed(1)}% gate.`);

  const canRelease = criteria.length > 0 && mustFailures.length === 0 && weightedScore >= threshold;

  return {
    canRelease,
    weightedScore,
    threshold,
    mustFailures,
    missingIds,
    discrepancyIds,
    results,
    reasons,
  };
}

export async function sha256Hex(payload: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(payload);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Deterministic fallback hash only if Web Crypto is unavailable
  let h = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0').repeat(8);
}

export function generateIdempotencyKey(prefix = 'est'): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export const SEED_CRITERIA: CriterionEvidence[] = [
  {
    id: 'AC-001',
    title: 'Multi-tenant RLS isolation with FORCE ROW LEVEL SECURITY',
    tier: 'MUST',
    sowClauseRef: 'SOW §4.2.1',
    sowVerbatimQuote:
      'All tenant-scoped tables must enforce FORCE ROW LEVEL SECURITY with fail-closed NULLIF session context so cross-tenant reads return zero rows.',
    deliverableQuote:
      'Migration 0001 creates app_rw (NOSUPERUSER NOBYPASSRLS) and applies FORCE ROW LEVEL SECURITY on organizations, estimates, and knowledge_chunks.',
    artifactRef: 'database/migrations/0001_multi_tenant_core_rls_pgvector.sql',
    verdict: 'PASS',
  },
  {
    id: 'AC-002',
    title: 'Dual-rail escrow enforces $0 buyer fee on BD_PSO_TCSA',
    tier: 'MUST',
    sowClauseRef: 'SOW §5.1.3',
    sowVerbatimQuote:
      'Domestic Bangladesh transactions routed through BD_PSO_TCSA shall charge exactly zero buyer fee minor units, enforced at both domain and SQL CHECK layers.',
    deliverableQuote:
      'escrow_ledgers defines CHECK (rail != \'BD_PSO_TCSA\' OR buyer_fee_cents = 0) and money.ts rejects non-zero buyer fees on domestic rail.',
    artifactRef: 'database/migrations/0004_dual_rail_escrow_and_erq.sql',
    verdict: 'PASS',
  },
  {
    id: 'AC-003',
    title: 'Bilingual EN/বাংলা notification templates for milestone alerts',
    tier: 'OPTIONAL',
    sowClauseRef: 'SOW §6.3.2',
    sowVerbatimQuote:
      'Optional milestone email notifications may include localized Bengali summaries using Noto Sans Bengali webfont fallback.',
    deliverableQuote:
      'English and Bengali UI labels are delivered in i18n.ts. Transactional SMTP Bengali email template is pending client sign-off on honorific phrasing.',
    artifactRef: 'components/scopeledger/i18n.ts',
    verdict: 'PARTIAL',
    discrepancyNote: 'UI toggle complete; SMTP email copy awaits final Bengali tone review.',
  },
  {
    id: 'AC-004',
    title: 'Deterministic FEPD-1 50% USD ERQ proof-pack hash manifest',
    tier: 'MUST',
    sowClauseRef: 'SOW §7.1.1',
    sowVerbatimQuote:
      'Export invoices must compute exact 50/50 integer splits under Bangladesh Bank FEPD-1 Circular No. 22 with a verifiable SHA-256 JSON manifest.',
    deliverableQuote:
      'calculateErqSplit() guarantees erqUsdMinor + convertedUsdMinor === totalUsdMinor and emits canonical SHA-256 digest via Web Crypto / Python hashlib.',
    artifactRef: 'components/scopeledger/erq-proof-pack-card.tsx',
    verdict: 'PASS',
  },
];

export const SEED_AGENT_STEPS: AgentStepUI[] = [
  {
    id: 'step-1',
    order: 1,
    agent: 'supervisor',
    title: 'Ingest SOW v2.4 & lock acceptance criteria',
    summary: 'Parsed 4 locked criteria (3 MUST, 1 OPTIONAL) with canonical clause offsets.',
    status: 'completed',
    durationMs: 420,
    timestamp: '12:04:11 UTC',
    evidenceRef: 'sow_v2_4.pdf#pages=4-7',
  },
  {
    id: 'step-2',
    order: 2,
    agent: 'scope_auditor',
    title: 'Hybrid RRF citation retrieval (pgvector + tsvector)',
    summary: 'Matched deliverable diffs against SOW §4.2, §5.1, §6.3, and §7.1 with zero orphans.',
    status: 'completed',
    durationMs: 690,
    timestamp: '12:04:12 UTC',
    evidenceRef: 'knowledge_chunks#rrf_k=60',
  },
  {
    id: 'step-3',
    order: 3,
    agent: 'verifier',
    title: 'Evidence-diff scoring & discrepancy tagging',
    summary: '3 PASS, 1 PARTIAL (AC-003 SMTP Bengali tone review pending). Zero prompt injections.',
    status: 'warning',
    durationMs: 1180,
    timestamp: '12:04:13 UTC',
    evidenceRef: 'verification_reports#vr_8f31',
  },
  {
    id: 'step-4',
    order: 4,
    agent: 'policy_gate',
    title: 'Deterministic release policy gate (no LLM)',
    summary: 'All MUST=1.0 verified; weighted score 92.9% >= 80.0% gate. Awaiting human ack.',
    status: 'active',
    durationMs: 4,
    timestamp: '12:04:13 UTC',
    hashPreview: '9e2c...a41b',
  },
  {
    id: 'step-5',
    order: 5,
    agent: 'compliance',
    title: 'Prepare FEPD-1 ERQ proof-pack draft',
    summary: '50% USD ERQ / 50% BDT split staged with canonical SHA-256 manifest.',
    status: 'completed',
    durationMs: 115,
    timestamp: '12:04:13 UTC',
    evidenceRef: 'FEPD-1 Circular No. 22',
  },
];

export const SEED_ESTIMATES: EstimateUI[] = [
  {
    id: 'est-1001',
    accountId: DEFAULT_DEMO_ACCOUNT_ID,
    projectId: 'proj-fintech-01',
    reference: 'EST-2026-0041',
    title: 'Core Banking Escrow & RLS Hardening',
    currency: 'USD',
    status: 'accepted',
    idempotencyKey: 'est_01j9a001-fintech-rls',
    createdAt: '2026-12-18',
    updatedAt: '2026-12-22',
    items: [
      {
        id: 'li-1',
        description: 'PostgreSQL 18 FORCE RLS + PgBouncer transaction-pool setup',
        quantity: 1,
        unitPriceMinor: 450000,
        taxRateBps: 0,
      },
      {
        id: 'li-2',
        description: 'Dual-rail escrow ledger & BD_PSO_TCSA zero-fee checks',
        quantity: 1,
        unitPriceMinor: 380000,
        taxRateBps: 0,
      },
    ],
  },
  {
    id: 'est-1002',
    accountId: DEFAULT_DEMO_ACCOUNT_ID,
    projectId: 'proj-fintech-01',
    reference: 'EST-2026-0042',
    title: 'SOW-RAG Scope Guard & Bilingual UI Pack',
    currency: 'USD',
    status: 'sent',
    idempotencyKey: 'est_01j9a002-scope-guard',
    createdAt: '2026-12-24',
    updatedAt: '2026-12-26',
    items: [
      {
        id: 'li-3',
        description: 'Hybrid pgvector + tsvector RRF retrieval tuning',
        quantity: 2,
        unitPriceMinor: 165000,
        taxRateBps: 500,
      },
      {
        id: 'li-4',
        description: 'WCAG 2.2 AA HITL Approval Sheet & Noto Sans Bengali localization',
        quantity: 1,
        unitPriceMinor: 220000,
        taxRateBps: 500,
      },
    ],
  },
  {
    id: 'est-1003',
    accountId: DEFAULT_DEMO_ACCOUNT_ID,
    projectId: null,
    reference: 'EST-2026-0043',
    title: 'FEPD-1 Automated ERQ Proof-Pack Export',
    currency: 'USD',
    status: 'draft',
    idempotencyKey: 'est_01j9a003-erq-pack',
    createdAt: '2026-12-28',
    updatedAt: '2026-12-28',
    items: [
      {
        id: 'li-5',
        description: 'SHA-256 canonical manifest + printable auditor pack',
        quantity: 1,
        unitPriceMinor: 185000,
        taxRateBps: 0,
      },
    ],
  },
];

interface SowClause {
  ref: string;
  keywords: string[];
  text: string;
  inScope: boolean;
}

const SOW_CLAUSES: SowClause[] = [
  {
    ref: 'SOW §4.2.1',
    keywords: ['rls', 'tenant', 'isolation', 'postgres', 'security', 'auth', 'permission'],
    text: 'All tenant-scoped tables must enforce FORCE ROW LEVEL SECURITY with fail-closed session context and composite tenant_id foreign keys.',
    inScope: true,
  },
  {
    ref: 'SOW §5.1.3',
    keywords: ['escrow', 'fee', 'stripe', 'bd_pso_tcsa', 'tcsa', 'milestone', 'webhook'],
    text: 'Dual-rail escrow covers Stripe Connect (0.5% cap $150) and BD_PSO_TCSA ($0 buyer fee) with HMAC-SHA256 webhook idempotency.',
    inScope: true,
  },
  {
    ref: 'SOW §9.4.1 (Out-of-Scope)',
    keywords: ['mobile', 'ios', 'android', 'native', 'swift', 'kotlin', 'erp', 'sap', 'crypto', 'blockchain', 'nft', 'hardware', 'biometric', 'whatsapp'],
    text: 'Native iOS/Android apps, third-party SAP/ERP bi-directional sync, WhatsApp bot bridges, and biometric/crypto rails are explicitly excluded from Phase 1 and require a signed Change Order.',
    inScope: false,
  },
  {
    ref: 'SOW §7.1.1',
    keywords: ['erq', 'fepd', 'bangladesh bank', 'fx', 'bdt', 'usd', 'proof pack', 'sha-256'],
    text: 'Export revenue proof packs implement Bangladesh Bank FEPD-1 Circular No. 22 (July 2026) 50% USD ERQ / 50% BDT split calculation.',
    inScope: true,
  },
];

export function evaluateScopeGuardClient(requestText: string): ScopeGuardResult {
  const sanitized = requestText.replace(/<[^>]*>/g, '').trim().slice(0, 600);
  const lower = sanitized.toLowerCase();

  const outOfScopeClause = SOW_CLAUSES.find(
    (c) => !c.inScope && c.keywords.some((kw) => lower.includes(kw))
  );
  if (outOfScopeClause) {
    return {
      verdict: 'OUT_OF_SCOPE',
      confidence: 0.91,
      matchedClauseRef: outOfScopeClause.ref,
      matchedClauseText: outOfScopeClause.text,
      rationale:
        'Request introduces net-new deliverables explicitly excluded from Phase 1 baseline. Recommend issuing a formal Change Order before committing engineering hours.',
      suggestedHours: 24,
      suggestedAmountMinor: 360000, // $3,600.00
      currency: 'USD',
      sanitizedInputPreview: sanitized,
    };
  }

  const inScopeClause = SOW_CLAUSES.find(
    (c) => c.inScope && c.keywords.some((kw) => lower.includes(kw))
  );
  if (inScopeClause) {
    return {
      verdict: 'IN_SCOPE',
      confidence: 0.87,
      matchedClauseRef: inScopeClause.ref,
      matchedClauseText: inScopeClause.text,
      rationale:
        'Request aligns directly with an existing signed Phase 1 obligation. No Change Order required; track under active milestone acceptance criteria.',
      suggestedHours: 0,
      suggestedAmountMinor: 0,
      currency: 'USD',
      sanitizedInputPreview: sanitized,
    };
  }

  return {
    verdict: 'AMBIGUOUS',
    confidence: 0.56,
    matchedClauseRef: 'SOW §2.3 (Change Control)',
    matchedClauseText:
      'Any deliverable not explicitly enumerated in Sections 4–7 must be triaged through the joint Scope Control Board prior to implementation.',
    rationale:
      'No direct keyword match against signed clauses. Route for human PM review or draft a provisional Change Order estimate for clarity.',
    suggestedHours: 8,
    suggestedAmountMinor: 120000, // $1,200.00
    currency: 'USD',
    sanitizedInputPreview: sanitized,
  };
}
