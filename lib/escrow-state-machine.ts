/**
 * Dual-Rail Escrow State Machine for ScopeLedger OS
 *
 * Explicit transition table:
 *   UNFUNDED -> FUNDING_PENDING -> HELD -> RELEASE_PENDING -> RELEASED | DISPUTE_HOLD | REFUNDED
 *
 * Strict rail invariants:
 * - BD_PSO_TCSA buyer fee MUST be 0 minor units.
 * - BDT escrow trigger threshold is >= 5,000.00 BDT (500,000 paisa).
 * - Transitioning to RELEASE_PENDING or RELEASED fails closed if policyGatePassed === false.
 */

import {
  BD_ESCROW_MIN_TRIGGER_BDT_PAISA,
  type CurrencyCode,
  type PaymentRail,
  assertSafeMinorUnits,
} from './money';

export const ESCROW_STATES = [
  'UNFUNDED',
  'FUNDING_PENDING',
  'HELD',
  'RELEASE_PENDING',
  'RELEASED',
  'DISPUTE_HOLD',
  'REFUNDED',
] as const;

export type EscrowState = (typeof ESCROW_STATES)[number];

export const ESCROW_TRANSITIONS: Record<EscrowState, readonly EscrowState[]> = {
  UNFUNDED: ['FUNDING_PENDING'],
  FUNDING_PENDING: ['HELD', 'UNFUNDED'],
  HELD: ['RELEASE_PENDING', 'DISPUTE_HOLD', 'REFUNDED'],
  RELEASE_PENDING: ['RELEASED', 'DISPUTE_HOLD', 'REFUNDED'],
  DISPUTE_HOLD: ['RELEASE_PENDING', 'RELEASED', 'REFUNDED'],
  RELEASED: [],
  REFUNDED: [],
};

export interface EscrowRailValidationInput {
  rail: PaymentRail;
  currency: CurrencyCode;
  amountMinor: number;
  buyerFeeMinor: number;
}

export interface EscrowTransitionContext extends Partial<EscrowRailValidationInput> {
  policyGatePassed?: boolean;
  reason?: string;
}

export interface EscrowTransitionResult {
  from: EscrowState;
  to: EscrowState;
  allowed: true;
  rail?: PaymentRail;
  reason?: string;
}

export class EscrowTransitionError extends Error {
  readonly from: EscrowState;
  readonly to: EscrowState;

  constructor(from: EscrowState, to: EscrowState, message?: string) {
    super(message ?? `Invalid escrow state transition: ${from} -> ${to}`);
    this.name = 'EscrowTransitionError';
    this.from = from;
    this.to = to;
  }
}

export class EscrowRailViolationError extends Error {
  readonly rail: PaymentRail;

  constructor(rail: PaymentRail, message: string) {
    super(message);
    this.name = 'EscrowRailViolationError';
    this.rail = rail;
  }
}

/** Check whether an escrow transition is structurally allowed by the transition table. */
export function canTransitionEscrow(from: EscrowState, to: EscrowState): boolean {
  const allowed = ESCROW_TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

/** Terminal escrow states cannot transition further. */
export function isEscrowTerminal(state: EscrowState): boolean {
  return ESCROW_TRANSITIONS[state].length === 0;
}

/** Returns true when a BDT milestone amount meets or exceeds the 5,000 BDT escrow trigger. */
export function isEscrowRequiredForBdt(amountPaisa: number): boolean {
  assertSafeMinorUnits(amountPaisa, 'amountPaisa');
  return amountPaisa >= BD_ESCROW_MIN_TRIGGER_BDT_PAISA;
}

/**
 * Validate payment rail invariants for an escrow ledger entry.
 *
 * Throws `EscrowRailViolationError` if:
 * - amountMinor <= 0 or buyerFeeMinor < 0
 * - rail === 'BD_PSO_TCSA' and buyerFeeMinor !== 0
 * - rail === 'BD_PSO_TCSA' and currency === 'BDT' and amountMinor < 500,000 paisa (5,000 BDT)
 */
export function validateEscrowRail(input: EscrowRailValidationInput): void {
  assertSafeMinorUnits(input.amountMinor, 'amountMinor');
  assertSafeMinorUnits(input.buyerFeeMinor, 'buyerFeeMinor');

  if (input.amountMinor <= 0) {
    throw new EscrowRailViolationError(
      input.rail,
      'Escrow amountMinor must be greater than zero',
    );
  }
  if (input.buyerFeeMinor < 0) {
    throw new EscrowRailViolationError(
      input.rail,
      'Escrow buyerFeeMinor must be non-negative',
    );
  }

  if (input.rail === 'BD_PSO_TCSA') {
    if (input.buyerFeeMinor !== 0) {
      throw new EscrowRailViolationError(
        input.rail,
        `BD_PSO_TCSA rail mandates a 0 buyer fee, received ${input.buyerFeeMinor}`,
      );
    }
    if (input.currency === 'BDT' && !isEscrowRequiredForBdt(input.amountMinor)) {
      throw new EscrowRailViolationError(
        input.rail,
        `BD_PSO_TCSA BDT escrow requires at least ${BD_ESCROW_MIN_TRIGGER_BDT_PAISA} paisa (5,000 BDT), received ${input.amountMinor}`,
      );
    }
  }
}

/**
 * Assert an escrow state transition is valid under both the state graph and rail/policy invariants.
 */
export function assertEscrowTransition(
  from: EscrowState,
  to: EscrowState,
  ctx?: EscrowTransitionContext,
): void {
  if (!canTransitionEscrow(from, to)) {
    throw new EscrowTransitionError(from, to);
  }

  if (
    ctx?.rail !== undefined &&
    ctx.currency !== undefined &&
    ctx.amountMinor !== undefined &&
    ctx.buyerFeeMinor !== undefined
  ) {
    validateEscrowRail({
      rail: ctx.rail,
      currency: ctx.currency,
      amountMinor: ctx.amountMinor,
      buyerFeeMinor: ctx.buyerFeeMinor,
    });
  } else if (ctx?.rail === 'BD_PSO_TCSA' && ctx.buyerFeeMinor !== undefined && ctx.buyerFeeMinor !== 0) {
    throw new EscrowRailViolationError(
      ctx.rail,
      `BD_PSO_TCSA rail mandates a 0 buyer fee, received ${ctx.buyerFeeMinor}`,
    );
  }

  // Fail-closed policy gate enforcement before releasing funds.
  if ((to === 'RELEASE_PENDING' || to === 'RELEASED') && ctx?.policyGatePassed === false) {
    throw new EscrowTransitionError(
      from,
      to,
      `Escrow transition ${from} -> ${to} blocked: deterministic release policy gate did not pass`,
    );
  }
}

/**
 * Execute and return a validated escrow transition result.
 */
export function transitionEscrowState(
  from: EscrowState,
  to: EscrowState,
  ctx?: EscrowTransitionContext,
): EscrowTransitionResult {
  assertEscrowTransition(from, to, ctx);
  return {
    from,
    to,
    allowed: true,
    rail: ctx?.rail,
    reason: ctx?.reason,
  };
}
