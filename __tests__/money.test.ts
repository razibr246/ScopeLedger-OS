import { describe, it, expect } from 'vitest';
import {
  addMinor,
  subtractMinor,
  multiplyMinorByInteger,
  multiplyMinorByBps,
  multiplyMinorDecimal,
  divideMinorExact,
  formatMoney,
  calculateOrchestrationFee,
  calculateFeeBreakdown,
  calculateErqSplit,
  assertSafeMinorUnits,
  MoneyError,
  ORCHESTRATION_FEE_CAP_USD_CENTS,
} from '@/lib/money';

describe('lib/money', () => {
  describe('integer minor-unit arithmetic', () => {
    it('adds and subtracts without float drift', () => {
      // Classic float trap: 0.1 + 0.2 === 0.30000000000000004
      expect(addMinor(10, 20)).toBe(30);
      expect(subtractMinor(30, 10)).toBe(20);
      expect(subtractMinor(100, 250)).toBe(-150);
    });

    it('rejects non-integer and non-finite amounts', () => {
      expect(() => assertSafeMinorUnits(10.5)).toThrow(MoneyError);
      expect(() => assertSafeMinorUnits(Number.NaN)).toThrow(MoneyError);
      expect(() => assertSafeMinorUnits(Number.POSITIVE_INFINITY)).toThrow(MoneyError);
      expect(() => addMinor(1.2, 3)).toThrow(MoneyError);
    });

    it('multiplies by integer quantity safely', () => {
      expect(multiplyMinorByInteger(1999, 3)).toBe(5997);
      expect(multiplyMinorByInteger(100, 0)).toBe(0);
    });

    it('multiplies by basis points with half-up rounding and zero float drift', () => {
      // 0.5% (50 bps) of $100.00 (10000 cents) = $0.50 (50 cents)
      expect(multiplyMinorByBps(10_000, 50)).toBe(50);
      // 0.5% of 100 cents = 0.5 -> rounds half-up to 1 cent
      expect(multiplyMinorByBps(100, 50)).toBe(1);
      // 15% of $19.99 (1999 cents) = 299.85 -> 300 cents
      expect(multiplyMinorByBps(1999, 1500)).toBe(300);
      // 7.5% of $1.00 (100 cents) = 7.5 -> 8 cents
      expect(multiplyMinorByBps(100, 750)).toBe(8);
    });

    it('multiplies by decimal factors without IEEE-754 drift', () => {
      // Classic float trap: 1005 * 0.1 or 1999 * 1.15
      expect(multiplyMinorDecimal(1000, '1.5')).toBe(1500);
      expect(multiplyMinorDecimal(100, '1.005')).toBe(101);
      expect(multiplyMinorDecimal(1999, '0.5')).toBe(1000);
      expect(multiplyMinorDecimal(2500, 2.25)).toBe(5625);
      expect(() => multiplyMinorDecimal(1000, 'abc')).toThrow(MoneyError);
    });

    it('divides with exact quotient and remainder conservation', () => {
      const res = divideMinorExact(100, 3);
      expect(res.quotient).toBe(33);
      expect(res.remainder).toBe(1);
      expect(res.quotient * 3 + res.remainder).toBe(100);
    });
  });

  describe('ISO 4217 formatter', () => {
    it('formats USD and BDT minor units correctly', () => {
      expect(formatMoney(123456, 'USD')).toBe('$1,234.56');
      expect(formatMoney(0, 'USD')).toBe('$0.00');
      expect(formatMoney(-5025, 'USD')).toBe('-$50.25');
      expect(formatMoney(500000, 'BDT', { locale: 'en-US' })).toMatch(/5,000\.00/);
    });
  });

  describe('orchestration fee & rail invariants', () => {
    it('charges 0.5% on STRIPE_CONNECT USD capped at $150/milestone', () => {
      // $1,000 milestone -> 0.5% = $5.00 (500 cents)
      expect(calculateOrchestrationFee(100_000, 'USD', 'STRIPE_CONNECT')).toBe(500);
      // $30,000 milestone -> 0.5% = $150.00 (exact cap)
      expect(calculateOrchestrationFee(3_000_000, 'USD', 'STRIPE_CONNECT')).toBe(
        ORCHESTRATION_FEE_CAP_USD_CENTS,
      );
      // $100,000 milestone -> capped at $150.00 (15,000 cents)
      expect(calculateOrchestrationFee(10_000_000, 'USD', 'STRIPE_CONNECT')).toBe(15_000);
    });

    it('forces $0 buyer fee on BD_PSO_TCSA rail regardless of amount or currency', () => {
      expect(calculateOrchestrationFee(500_000, 'BDT', 'BD_PSO_TCSA')).toBe(0);
      expect(calculateOrchestrationFee(10_000_000, 'USD', 'BD_PSO_TCSA')).toBe(0);
    });

    it('computes net payout breakdown accurately', () => {
      const stripe = calculateFeeBreakdown(200_000, 'USD', 'STRIPE_CONNECT');
      expect(stripe).toEqual({
        currency: 'USD',
        rail: 'STRIPE_CONNECT',
        grossMinor: 200_000,
        buyerFeeMinor: 1_000,
        netPayoutMinor: 199_000,
      });

      const bd = calculateFeeBreakdown(500_000, 'BDT', 'BD_PSO_TCSA');
      expect(bd).toEqual({
        currency: 'BDT',
        rail: 'BD_PSO_TCSA',
        grossMinor: 500_000,
        buyerFeeMinor: 0,
        netPayoutMinor: 500_000,
      });
    });
  });

  describe('50% ERQ USD/BDT split', () => {
    it('splits even USD cents exactly 50/50 and converts BDT half using integer FX rate', () => {
      // $1,000.00 (100,000 cents) at 120.50 BDT/USD (12,050 paisa/USD)
      const split = calculateErqSplit(100_000, 12_050);
      expect(split.erqRetainedUsdCents).toBe(50_000);
      expect(split.convertedUsdCents).toBe(50_000);
      expect(split.erqRetainedUsdCents + split.convertedUsdCents).toBe(100_000);
      // $500 * 120.50 BDT = 60,250.00 BDT = 6,025,000 paisa
      expect(split.bdtConvertedPaisa).toBe(6_025_000);
    });

    it('conserves every single cent on odd USD amounts', () => {
      const split = calculateErqSplit(100_001, 12_000);
      expect(split.erqRetainedUsdCents).toBe(50_000);
      expect(split.convertedUsdCents).toBe(50_001);
      expect(split.erqRetainedUsdCents + split.convertedUsdCents).toBe(100_001);
      // 50001 * 12000 / 100 = 6,000,120 paisa
      expect(split.bdtConvertedPaisa).toBe(6_000_120);
    });

    it('rejects negative amounts and non-positive FX rates', () => {
      expect(() => calculateErqSplit(-100, 12_000)).toThrow(MoneyError);
      expect(() => calculateErqSplit(100, 0)).toThrow(MoneyError);
    });
  });
});
