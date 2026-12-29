import { describe, expect, it } from 'vitest';
import { createApprovalToken, verifyApprovalToken } from '@/lib/approval-links';

const TEST_SECRET = 'test-approval-secret-key-at-least-32-chars-long';

describe('approval-links', () => {
  it('signs and verifies a valid approval token', () => {
    const token = createApprovalToken(
      {
        estimateRef: 'EST-2026-0042',
        title: 'Milestone M2 Delivery',
        amountMinor: 1250000,
        currency: 'USD',
        rail: 'BD_PSO_TCSA',
      },
      3600,
      TEST_SECRET,
    );

    const res = verifyApprovalToken(token, TEST_SECRET);
    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.payload.estimateRef).toBe('EST-2026-0042');
      expect(res.payload.amountMinor).toBe(1250000);
      expect(res.payload.rail).toBe('BD_PSO_TCSA');
    }
  });

  it('rejects a tampered token signature', () => {
    const token = createApprovalToken(
      {
        estimateRef: 'EST-2026-0042',
        title: 'Milestone M2 Delivery',
        amountMinor: 1250000,
        currency: 'USD',
        rail: 'STRIPE_CONNECT',
      },
      3600,
      TEST_SECRET,
    );

    const [encoded, sig] = token.split('.');
    const tampered = `${encoded}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`;
    const res = verifyApprovalToken(tampered, TEST_SECRET);
    expect(res).toEqual({ valid: false, reason: 'invalid_signature' });
  });

  it('rejects an expired token', () => {
    const token = createApprovalToken(
      {
        estimateRef: 'EST-2026-0042',
        title: 'Expired Milestone',
        amountMinor: 50000,
        currency: 'USD',
        rail: 'BD_PSO_TCSA',
      },
      -10,
      TEST_SECRET,
    );

    const res = verifyApprovalToken(token, TEST_SECRET);
    expect(res).toEqual({ valid: false, reason: 'expired' });
  });

  it('rejects malformed tokens', () => {
    expect(verifyApprovalToken('not-a-valid-token', TEST_SECRET)).toEqual({
      valid: false,
      reason: 'malformed',
    });
  });

  it('fails closed when signing secret is missing', () => {
    expect(verifyApprovalToken('abc.def', '')).toEqual({
      valid: false,
      reason: 'secret_missing',
    });
  });
});
