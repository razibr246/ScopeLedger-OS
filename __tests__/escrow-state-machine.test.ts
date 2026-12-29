import { describe, it, expect } from 'vitest';
import {
  canTransitionEscrow,
  assertEscrowTransition,
  transitionEscrowState,
  validateEscrowRail,
  isEscrowRequiredForBdt,
  isEscrowTerminal,
  EscrowTransitionError,
  EscrowRailViolationError,
} from '@/lib/escrow-state-machine';

describe('lib/escrow-state-machine', () => {
  describe('state transitions', () => {
    it('supports the full happy path lifecycle', () => {
      expect(canTransitionEscrow('UNFUNDED', 'FUNDING_PENDING')).toBe(true);
      expect(canTransitionEscrow('FUNDING_PENDING', 'HELD')).toBe(true);
      expect(canTransitionEscrow('HELD', 'RELEASE_PENDING')).toBe(true);
      expect(canTransitionEscrow('RELEASE_PENDING', 'RELEASED')).toBe(true);
    });

    it('supports dispute hold and refund branches', () => {
      expect(canTransitionEscrow('HELD', 'DISPUTE_HOLD')).toBe(true);
      expect(canTransitionEscrow('HELD', 'REFUNDED')).toBe(true);
      expect(canTransitionEscrow('RELEASE_PENDING', 'DISPUTE_HOLD')).toBe(true);
      expect(canTransitionEscrow('RELEASE_PENDING', 'REFUNDED')).toBe(true);
      expect(canTransitionEscrow('DISPUTE_HOLD', 'RELEASED')).toBe(true);
      expect(canTransitionEscrow('DISPUTE_HOLD', 'REFUNDED')).toBe(true);
    });

    it('rejects skipping states and leaving terminal states', () => {
      expect(canTransitionEscrow('UNFUNDED', 'HELD')).toBe(false);
      expect(canTransitionEscrow('UNFUNDED', 'RELEASED')).toBe(false);
      expect(canTransitionEscrow('FUNDING_PENDING', 'RELEASED')).toBe(false);
      expect(isEscrowTerminal('RELEASED')).toBe(true);
      expect(isEscrowTerminal('REFUNDED')).toBe(true);
      expect(canTransitionEscrow('RELEASED', 'REFUNDED')).toBe(false);
      expect(canTransitionEscrow('REFUNDED', 'HELD')).toBe(false);
      expect(() => assertEscrowTransition('UNFUNDED', 'RELEASED')).toThrow(EscrowTransitionError);
    });
  });

  describe('rail validation invariants', () => {
    it('enforces BD_PSO_TCSA zero buyer fee', () => {
      expect(() =>
        validateEscrowRail({
          rail: 'BD_PSO_TCSA',
          currency: 'BDT',
          amountMinor: 500_000,
          buyerFeeMinor: 0,
        }),
      ).not.toThrow();

      expect(() =>
        validateEscrowRail({
          rail: 'BD_PSO_TCSA',
          currency: 'BDT',
          amountMinor: 500_000,
          buyerFeeMinor: 2500,
        }),
      ).toThrow(EscrowRailViolationError);
    });

    it('enforces >= 5,000 BDT (500,000 paisa) escrow trigger for BD_PSO_TCSA BDT', () => {
      expect(isEscrowRequiredForBdt(499_999)).toBe(false);
      expect(isEscrowRequiredForBdt(500_000)).toBe(true);
      expect(() =>
        validateEscrowRail({
          rail: 'BD_PSO_TCSA',
          currency: 'BDT',
          amountMinor: 499_999,
          buyerFeeMinor: 0,
        }),
      ).toThrow(EscrowRailViolationError);
    });

    it('allows STRIPE_CONNECT with positive buyer fee', () => {
      expect(() =>
        validateEscrowRail({
          rail: 'STRIPE_CONNECT',
          currency: 'USD',
          amountMinor: 200_000,
          buyerFeeMinor: 1_000,
        }),
      ).not.toThrow();
    });
  });

  describe('fail-closed policy gate enforcement', () => {
    it('blocks release transitions when policyGatePassed is false', () => {
      expect(() =>
        transitionEscrowState('HELD', 'RELEASE_PENDING', {
          rail: 'STRIPE_CONNECT',
          currency: 'USD',
          amountMinor: 100_000,
          buyerFeeMinor: 500,
          policyGatePassed: false,
        }),
      ).toThrow(EscrowTransitionError);
    });

    it('allows release transitions when policyGatePassed is true and rail is valid', () => {
      const result = transitionEscrowState('RELEASE_PENDING', 'RELEASED', {
        rail: 'BD_PSO_TCSA',
        currency: 'BDT',
        amountMinor: 600_000,
        buyerFeeMinor: 0,
        policyGatePassed: true,
        reason: 'Policy gate approved at 100%',
      });
      expect(result.allowed).toBe(true);
      expect(result.to).toBe('RELEASED');
    });
  });
});
