/**
 * Estimates Domain Module for ScopeLedger OS
 *
 * Implements account-bound Estimates & Line Items with:
 * - Integer minor-unit subtotal / tax / total calculations
 * - Deterministic lifecycle: draft -> sent -> accepted | rejected
 * - Strict no-hard-delete invariant
 */

import {
  type CurrencyCode,
  addMinor,
  assertSafeMinorUnits,
  multiplyMinorByBps,
  multiplyMinorDecimal,
} from './money';

export const ESTIMATE_STATUSES = ['draft', 'sent', 'accepted', 'rejected'] as const;

export type EstimateStatus = (typeof ESTIMATE_STATUSES)[number];

/** Deterministic lifecycle transition map (accepted and rejected are terminal). */
export const ESTIMATE_TRANSITIONS: Record<EstimateStatus, readonly EstimateStatus[]> = {
  draft: ['sent'],
  sent: ['accepted', 'rejected'],
  accepted: [],
  rejected: [],
};

/** Hard deletes are permanently forbidden for financial audit integrity. */
export const ALLOWED_ESTIMATE_DELETION = false as const;

export interface EstimateLineItem {
  id: string;
  description: string;
  quantity: number | string;
  unit_price_minor: number;
  tax_rate_bps?: number;
  sort_order?: number;
  unit?: string | null;
}

export interface ComputedEstimateLineItem {
  line_subtotal_minor: number;
  line_tax_minor: number;
  line_total_minor: number;
}

export interface EstimateTotals {
  subtotal_minor: number;
  tax_minor: number;
  total_minor: number;
  line_items: ComputedEstimateLineItem[];
}

export interface Estimate {
  id: string;
  account_id: string;
  project_id?: string | null;
  title: string;
  currency: CurrencyCode;
  status: EstimateStatus;
  line_items: EstimateLineItem[];
  subtotal_minor: number;
  tax_minor: number;
  total_minor: number;
  notes?: string | null;
  valid_until?: string | null;
  idempotency_key?: string | null;
  sent_at?: string | null;
  decided_at?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export class EstimateTransitionError extends Error {
  readonly from: EstimateStatus;
  readonly to: EstimateStatus;

  constructor(from: EstimateStatus, to: EstimateStatus, message?: string) {
    super(message ?? `Invalid estimate lifecycle transition: ${from} -> ${to}`);
    this.name = 'EstimateTransitionError';
    this.from = from;
    this.to = to;
  }
}

export class EstimateDeletionForbiddenError extends Error {
  constructor(estimateId?: string) {
    super(
      estimateId
        ? `Hard deletion of estimate "${estimateId}" is forbidden; estimates are immutable audit records.`
        : 'Hard deletion of estimates is forbidden; estimates are immutable audit records.',
    );
    this.name = 'EstimateDeletionForbiddenError';
  }
}

/** Check whether transitioning an estimate from `from` to `to` is allowed. */
export function canTransitionEstimate(from: EstimateStatus, to: EstimateStatus): boolean {
  const allowed = ESTIMATE_TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

/** Assert a valid estimate lifecycle transition or throw `EstimateTransitionError`. */
export function assertEstimateTransition(from: EstimateStatus, to: EstimateStatus): void {
  if (!canTransitionEstimate(from, to)) {
    throw new EstimateTransitionError(from, to);
  }
}

/** Only draft estimates may be edited. */
export function isEstimateEditable(status: EstimateStatus): boolean {
  return status === 'draft';
}

/** Terminal statuses (`accepted`, `rejected`) cannot transition further. */
export function isEstimateTerminal(status: EstimateStatus): boolean {
  return ESTIMATE_TRANSITIONS[status].length === 0;
}

/** Always throws — estimates cannot be hard-deleted. */
export function assertEstimateDeletable(estimateId?: string): never {
  throw new EstimateDeletionForbiddenError(estimateId);
}

/**
 * Calculate minor-unit subtotal, tax, and total for a single line item.
 */
export function calculateLineItemTotals(
  item: Pick<EstimateLineItem, 'quantity' | 'unit_price_minor' | 'tax_rate_bps'>,
): ComputedEstimateLineItem {
  assertSafeMinorUnits(item.unit_price_minor, 'unit_price_minor');
  if (item.unit_price_minor < 0) {
    throw new Error('unit_price_minor must be non-negative');
  }

  const taxRateBps = item.tax_rate_bps ?? 0;
  if (!Number.isSafeInteger(taxRateBps) || taxRateBps < 0 || taxRateBps > 10_000) {
    throw new Error(`tax_rate_bps must be an integer between 0 and 10000, got ${String(taxRateBps)}`);
  }

  const line_subtotal_minor = multiplyMinorDecimal(item.unit_price_minor, item.quantity);
  if (line_subtotal_minor < 0) {
    throw new Error('line item quantity must be non-negative');
  }

  const line_tax_minor = taxRateBps === 0 ? 0 : multiplyMinorByBps(line_subtotal_minor, taxRateBps);
  const line_total_minor = addMinor(line_subtotal_minor, line_tax_minor);

  return {
    line_subtotal_minor,
    line_tax_minor,
    line_total_minor,
  };
}

/**
 * Calculate minor-unit subtotal, tax, and grand total across all estimate line items.
 */
export function calculateEstimateTotals(
  lineItems: ReadonlyArray<Pick<EstimateLineItem, 'quantity' | 'unit_price_minor' | 'tax_rate_bps'>>,
): EstimateTotals {
  let subtotal_minor = 0;
  let tax_minor = 0;
  const computed: ComputedEstimateLineItem[] = [];

  for (const item of lineItems) {
    const line = calculateLineItemTotals(item);
    computed.push(line);
    subtotal_minor = addMinor(subtotal_minor, line.line_subtotal_minor);
    tax_minor = addMinor(tax_minor, line.line_tax_minor);
  }

  return {
    subtotal_minor,
    tax_minor,
    total_minor: addMinor(subtotal_minor, tax_minor),
    line_items: computed,
  };
}

/**
 * Produce a new Estimate object with the transitioned lifecycle status and timestamps.
 * Does not mutate the input estimate.
 */
export function transitionEstimateStatus(
  estimate: Estimate,
  to: EstimateStatus,
  nowIso: string = new Date().toISOString(),
): Estimate {
  assertEstimateTransition(estimate.status, to);

  const next: Estimate = {
    ...estimate,
    status: to,
    updated_at: nowIso,
  };

  if (to === 'sent') {
    next.sent_at = nowIso;
  } else if (to === 'accepted' || to === 'rejected') {
    next.decided_at = nowIso;
  }

  return next;
}
