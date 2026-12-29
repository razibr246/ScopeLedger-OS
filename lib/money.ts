/**
 * Integer Minor-Unit Money Utilities for ScopeLedger OS
 *
 * All monetary math uses safe integers (or BigInt internally) in ISO 4217 minor units
 * (e.g., USD cents, BDT paisa) to eliminate IEEE-754 floating-point rounding bugs.
 */

export type CurrencyCode = 'USD' | 'BDT' | 'EUR' | 'GBP';

export type PaymentRail = 'STRIPE_CONNECT' | 'BD_PSO_TCSA';

/** Minor-unit decimal exponent per ISO 4217 currency. */
export const CURRENCY_MINOR_UNIT_EXPONENT: Record<CurrencyCode, number> = {
  USD: 2,
  BDT: 2,
  EUR: 2,
  GBP: 2,
};

/** 0.5% orchestration fee expressed in basis points (1 bps = 0.01%). */
export const ORCHESTRATION_FEE_BPS = 50;

/** $150.00 cap per milestone for USD Stripe Connect orchestration fee. */
export const ORCHESTRATION_FEE_CAP_USD_CENTS = 15_000;

/** Minimum BDT milestone amount (5,000.00 BDT = 500,000 paisa) that triggers escrow. */
export const BD_ESCROW_MIN_TRIGGER_BDT_PAISA = 500_000;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

export interface FeeBreakdown {
  currency: CurrencyCode;
  rail: PaymentRail;
  grossMinor: number;
  buyerFeeMinor: number;
  netPayoutMinor: number;
}

export interface ErqSplit {
  originalUsdCents: number;
  erqRetainedUsdCents: number;
  convertedUsdCents: number;
  fxRatePaisaPerUsd: number;
  bdtConvertedPaisa: number;
}

/**
 * Ensures a value is a finite JavaScript safe integer representing minor units.
 */
export function assertSafeMinorUnits(amount: number, label = 'amount'): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || !Number.isSafeInteger(amount)) {
    throw new MoneyError(`${label} must be a safe integer in minor units, received: ${String(amount)}`);
  }
  return amount;
}

function toSafeNumber(value: bigint, label = 'result'): number {
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  const min = BigInt(Number.MIN_SAFE_INTEGER);
  if (value > max || value < min) {
    throw new MoneyError(`${label} overflows safe integer range: ${value.toString()}`);
  }
  return Number(value);
}

/**
 * Half-up rounding division of two BigInts (rounds .5 away from zero).
 */
const BIGINT_ZERO = BigInt(0);
const BIGINT_ONE = BigInt(1);
const BIGINT_TWO = BigInt(2);
const BIGINT_TEN = BigInt(10);
const BIGINT_HUNDRED = BigInt(100);
const BIGINT_TEN_THOUSAND = BigInt(10_000);

function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === BIGINT_ZERO) {
    throw new MoneyError('Division by zero in monetary calculation');
  }
  const negative = (numerator < BIGINT_ZERO) !== (denominator < BIGINT_ZERO);
  const absNum = numerator < BIGINT_ZERO ? -numerator : numerator;
  const absDen = denominator < BIGINT_ZERO ? -denominator : denominator;
  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const rounded = remainder * BIGINT_TWO >= absDen ? quotient + BIGINT_ONE : quotient;
  return negative ? -rounded : rounded;
}

/** Add two minor-unit integers with overflow protection. */
export function addMinor(a: number, b: number): number {
  assertSafeMinorUnits(a, 'a');
  assertSafeMinorUnits(b, 'b');
  return toSafeNumber(BigInt(a) + BigInt(b), 'addMinor');
}

/** Subtract minor-unit integer b from a with overflow protection. */
export function subtractMinor(a: number, b: number): number {
  assertSafeMinorUnits(a, 'a');
  assertSafeMinorUnits(b, 'b');
  return toSafeNumber(BigInt(a) - BigInt(b), 'subtractMinor');
}

/** Multiply a minor-unit amount by an integer quantity. */
export function multiplyMinorByInteger(amountMinor: number, quantity: number): number {
  assertSafeMinorUnits(amountMinor, 'amountMinor');
  if (!Number.isSafeInteger(quantity)) {
    throw new MoneyError(`quantity must be a safe integer, received: ${String(quantity)}`);
  }
  return toSafeNumber(BigInt(amountMinor) * BigInt(quantity), 'multiplyMinorByInteger');
}

/**
 * Multiply a minor-unit amount by basis points (10,000 bps = 100%).
 * Uses exact BigInt arithmetic with half-up rounding.
 */
export function multiplyMinorByBps(amountMinor: number, bps: number): number {
  assertSafeMinorUnits(amountMinor, 'amountMinor');
  if (!Number.isSafeInteger(bps)) {
    throw new MoneyError(`bps must be a safe integer, received: ${String(bps)}`);
  }
  const result = divRoundHalfUp(BigInt(amountMinor) * BigInt(bps), BIGINT_TEN_THOUSAND);
  return toSafeNumber(result, 'multiplyMinorByBps');
}

/**
 * Multiply a minor-unit amount by an exact decimal factor (number or string)
 * without floating-point rounding drift.
 *
 * Example: multiplyMinorDecimal(1000, '1.5') === 1500
 */
export function multiplyMinorDecimal(amountMinor: number, decimalFactor: number | string): number {
  assertSafeMinorUnits(amountMinor, 'amountMinor');
  const raw = typeof decimalFactor === 'number' ? String(decimalFactor) : decimalFactor.trim();
  if (typeof decimalFactor === 'number' && !Number.isFinite(decimalFactor)) {
    throw new MoneyError(`decimalFactor must be finite, received: ${String(decimalFactor)}`);
  }
  if (!/^-?\d+(\.\d+)?$/.test(raw)) {
    throw new MoneyError(`Invalid decimal factor: "${raw}"`);
  }

  const negative = raw.startsWith('-');
  const unsigned = negative ? raw.slice(1) : raw;
  const [intPart, fracPart = ''] = unsigned.split('.');
  const scale = BIGINT_TEN ** BigInt(fracPart.length);
  const scaledFactor = BigInt(`${intPart}${fracPart}`) * (negative ? -BIGINT_ONE : BIGINT_ONE);

  const result = divRoundHalfUp(BigInt(amountMinor) * scaledFactor, scale);
  return toSafeNumber(result, 'multiplyMinorDecimal');
}

/**
 * Divide minor units evenly into quotient + remainder (conserves total minor units).
 */
export function divideMinorExact(
  amountMinor: number,
  divisor: number,
): { quotient: number; remainder: number } {
  assertSafeMinorUnits(amountMinor, 'amountMinor');
  if (!Number.isSafeInteger(divisor) || divisor <= 0) {
    throw new MoneyError(`divisor must be a positive safe integer, received: ${String(divisor)}`);
  }
  const num = BigInt(amountMinor);
  const den = BigInt(divisor);
  return {
    quotient: toSafeNumber(num / den, 'quotient'),
    remainder: toSafeNumber(num % den, 'remainder'),
  };
}

/**
 * Format integer minor units using ISO 4217 conventions via Intl.NumberFormat.
 */
export function formatMoney(
  amountMinor: number,
  currency: CurrencyCode | string = 'USD',
  options?: { locale?: string; minimumFractionDigits?: number; maximumFractionDigits?: number },
): string {
  assertSafeMinorUnits(amountMinor, 'amountMinor');
  const code = currency.toUpperCase();
  const exponent =
    CURRENCY_MINOR_UNIT_EXPONENT[code as CurrencyCode] ??
    new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).resolvedOptions()
      .maximumFractionDigits ??
    2;

  const isNegative = amountMinor < 0;
  const absBig = BigInt(Math.abs(amountMinor));
  const divisor = BIGINT_TEN ** BigInt(exponent);
  const major = absBig / divisor;
  const minor = absBig % divisor;
  const decimalStr =
    exponent > 0
      ? `${isNegative ? '-' : ''}${major.toString()}.${minor.toString().padStart(exponent, '0')}`
      : `${isNegative ? '-' : ''}${major.toString()}`;

  const locale = options?.locale ?? (code === 'BDT' ? 'en-BD' : 'en-US');
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: code,
    minimumFractionDigits: options?.minimumFractionDigits ?? exponent,
    maximumFractionDigits: options?.maximumFractionDigits ?? exponent,
  });

  // Pass numeric value derived from exact decimal representation.
  return formatter.format(Number(decimalStr));
}

/**
 * Calculate the ScopeLedger OS orchestration fee for a milestone.
 *
 * Invariants:
 * - BD_PSO_TCSA rail ALWAYS forces a $0 / 0-minor buyer fee.
 * - STRIPE_CONNECT rail charges 0.5% (50 bps), capped at $150.00 (15,000 cents) per milestone for USD.
 * - Optional capMinor override allows currency-specific caps (e.g. converted BDT cap).
 */
export function calculateOrchestrationFee(
  milestoneAmountMinor: number,
  currency: CurrencyCode,
  rail: PaymentRail,
  options?: { capMinor?: number },
): number {
  assertSafeMinorUnits(milestoneAmountMinor, 'milestoneAmountMinor');
  if (milestoneAmountMinor < 0) {
    throw new MoneyError('milestoneAmountMinor must be non-negative');
  }

  if (rail === 'BD_PSO_TCSA') {
    return 0;
  }

  const rawFee = multiplyMinorByBps(milestoneAmountMinor, ORCHESTRATION_FEE_BPS);

  if (options?.capMinor !== undefined) {
    assertSafeMinorUnits(options.capMinor, 'capMinor');
    if (options.capMinor < 0) {
      throw new MoneyError('capMinor must be non-negative');
    }
    return Math.min(rawFee, options.capMinor);
  }

  if (currency === 'USD') {
    return Math.min(rawFee, ORCHESTRATION_FEE_CAP_USD_CENTS);
  }

  return rawFee;
}

/**
 * Compute full fee breakdown for a milestone payment.
 */
export function calculateFeeBreakdown(
  milestoneAmountMinor: number,
  currency: CurrencyCode,
  rail: PaymentRail,
  options?: { capMinor?: number },
): FeeBreakdown {
  const buyerFeeMinor = calculateOrchestrationFee(milestoneAmountMinor, currency, rail, options);
  const netPayoutMinor = subtractMinor(milestoneAmountMinor, buyerFeeMinor);
  return {
    currency,
    rail,
    grossMinor: milestoneAmountMinor,
    buyerFeeMinor,
    netPayoutMinor,
  };
}

/**
 * Calculate Bangladesh Bank July 2026 FEPD-1 50% ERQ USD / 50% BDT split.
 *
 * Uses exact integer math:
 * - `erqRetainedUsdCents = floor(usdAmountCents / 2)`
 * - `convertedUsdCents = usdAmountCents - erqRetainedUsdCents`
 *   (Guarantees exact conservation: erqRetainedUsdCents + convertedUsdCents === usdAmountCents)
 * - `bdtConvertedPaisa = roundHalfUp(convertedUsdCents * fxRatePaisaPerUsd / 100)`
 */
export function calculateErqSplit(usdAmountCents: number, fxRatePaisaPerUsd: number): ErqSplit {
  assertSafeMinorUnits(usdAmountCents, 'usdAmountCents');
  assertSafeMinorUnits(fxRatePaisaPerUsd, 'fxRatePaisaPerUsd');

  if (usdAmountCents < 0) {
    throw new MoneyError('usdAmountCents must be non-negative');
  }
  if (fxRatePaisaPerUsd <= 0) {
    throw new MoneyError('fxRatePaisaPerUsd must be positive');
  }

  const totalBig = BigInt(usdAmountCents);
  const erqRetainedBig = totalBig / BIGINT_TWO;
  const convertedUsdBig = totalBig - erqRetainedBig;
  const bdtConvertedBig = divRoundHalfUp(
    convertedUsdBig * BigInt(fxRatePaisaPerUsd),
    BIGINT_HUNDRED,
  );

  return {
    originalUsdCents: usdAmountCents,
    erqRetainedUsdCents: toSafeNumber(erqRetainedBig, 'erqRetainedUsdCents'),
    convertedUsdCents: toSafeNumber(convertedUsdBig, 'convertedUsdCents'),
    fxRatePaisaPerUsd,
    bdtConvertedPaisa: toSafeNumber(bdtConvertedBig, 'bdtConvertedPaisa'),
  };
}
