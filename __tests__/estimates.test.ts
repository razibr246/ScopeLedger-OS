import { describe, it, expect } from 'vitest';
import {
  ALLOWED_ESTIMATE_DELETION,
  canTransitionEstimate,
  assertEstimateTransition,
  assertEstimateDeletable,
  isEstimateEditable,
  isEstimateTerminal,
  calculateLineItemTotals,
  calculateEstimateTotals,
  transitionEstimateStatus,
  EstimateTransitionError,
  EstimateDeletionForbiddenError,
  type Estimate,
} from '@/lib/estimates';

describe('lib/estimates', () => {
  describe('lifecycle transitions', () => {
    it('allows draft -> sent -> accepted | rejected', () => {
      expect(canTransitionEstimate('draft', 'sent')).toBe(true);
      expect(canTransitionEstimate('sent', 'accepted')).toBe(true);
      expect(canTransitionEstimate('sent', 'rejected')).toBe(true);
    });

    it('rejects skipping states, backward transitions, and terminal transitions', () => {
      expect(canTransitionEstimate('draft', 'accepted')).toBe(false);
      expect(canTransitionEstimate('draft', 'rejected')).toBe(false);
      expect(canTransitionEstimate('sent', 'draft')).toBe(false);
      expect(canTransitionEstimate('accepted', 'rejected')).toBe(false);
      expect(canTransitionEstimate('accepted', 'draft')).toBe(false);
      expect(canTransitionEstimate('rejected', 'accepted')).toBe(false);
      expect(() => assertEstimateTransition('draft', 'accepted')).toThrow(EstimateTransitionError);
    });

    it('marks only draft as editable and accepted/rejected as terminal', () => {
      expect(isEstimateEditable('draft')).toBe(true);
      expect(isEstimateEditable('sent')).toBe(false);
      expect(isEstimateEditable('accepted')).toBe(false);
      expect(isEstimateEditable('rejected')).toBe(false);

      expect(isEstimateTerminal('draft')).toBe(false);
      expect(isEstimateTerminal('sent')).toBe(false);
      expect(isEstimateTerminal('accepted')).toBe(true);
      expect(isEstimateTerminal('rejected')).toBe(true);
    });

    it('forbids hard deletes unconditionally', () => {
      expect(ALLOWED_ESTIMATE_DELETION).toBe(false);
      expect(() => assertEstimateDeletable('est-1')).toThrow(EstimateDeletionForbiddenError);
    });

    it('transitions estimate immutably and stamps sent_at / decided_at', () => {
      const base: Estimate = {
        id: 'est-1',
        account_id: 'acct-1',
        title: 'Phase 1 SOW Estimate',
        currency: 'USD',
        status: 'draft',
        line_items: [],
        subtotal_minor: 100_000,
        tax_minor: 0,
        total_minor: 100_000,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      };

      const sent = transitionEstimateStatus(base, 'sent', '2026-01-02T00:00:00Z');
      expect(base.status).toBe('draft');
      expect(sent.status).toBe('sent');
      expect(sent.sent_at).toBe('2026-01-02T00:00:00Z');

      const accepted = transitionEstimateStatus(sent, 'accepted', '2026-01-03T00:00:00Z');
      expect(accepted.status).toBe('accepted');
      expect(accepted.decided_at).toBe('2026-01-03T00:00:00Z');
    });
  });

  describe('minor-unit totals calculation', () => {
    it('calculates single line item subtotal, tax, and total accurately', () => {
      const line = calculateLineItemTotals({
        quantity: '2.5',
        unit_price_minor: 15_000, // $150.00/hr
        tax_rate_bps: 750, // 7.5%
      });
      // subtotal = 37,500 ($375.00), tax = 2,812.5 -> 2,813 ($28.13)
      expect(line).toEqual({
        line_subtotal_minor: 37_500,
        line_tax_minor: 2_813,
        line_total_minor: 40_313,
      });
    });

    it('aggregates multiple line items accurately', () => {
      const totals = calculateEstimateTotals([
        { quantity: 10, unit_price_minor: 12_500, tax_rate_bps: 0 },
        { quantity: '1.5', unit_price_minor: 20_000, tax_rate_bps: 1000 },
      ]);
      // Item 1: 125,000 + 0 = 125,000
      // Item 2: 30,000 + 3,000 = 33,000
      expect(totals.subtotal_minor).toBe(155_000);
      expect(totals.tax_minor).toBe(3_000);
      expect(totals.total_minor).toBe(158_000);
      expect(totals.line_items).toHaveLength(2);
    });
  });
});
