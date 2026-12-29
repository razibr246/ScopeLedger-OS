import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createApiSupabaseClient } from '@/lib/supabase-server';
import {
  requireAuthentication,
  requireAnyPermission,
  AuthenticationError,
  ForbiddenError,
  PermissionError,
} from '@/lib/server-guards';
import { Permission } from '@/lib/permissions';
import { isSuperadmin } from '@/lib/permission-checker';
import { hasAccountAccessServer } from '@/lib/access-control-server';
import { evaluateReleasePolicyGate } from '@/lib/release-policy-gate';
import { EscrowRailViolationError, validateEscrowRail } from '@/lib/escrow-state-machine';
import { calculateFeeBreakdown } from '@/lib/money';
import { createApprovalToken } from '@/lib/approval-links';
import { uuidSchema } from '@/lib/validation-schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const releaseSchema = z.object({
  account_id: uuidSchema,
  estimateRef: z.string().min(1).max(64),
  title: z.string().min(1).max(160),
  amountMinor: z.number().int().nonnegative(),
  currency: z.enum(['USD', 'BDT']).default('USD'),
  rail: z.enum(['BD_PSO_TCSA', 'STRIPE_CONNECT']),
  idempotencyKey: z.string().min(8).max(128),
  criteria: z
    .array(
      z.object({
        id: z.string().min(1),
        description: z.string().optional(),
        priority: z.enum(['MUST', 'OPTIONAL']),
        verdict: z.enum(['PASS', 'PARTIAL', 'FAIL']).optional(),
      }),
    )
    .min(1),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthentication(request);
    const supabase = createApiSupabaseClient(request);

    const body = await request.json().catch(() => null);
    const parsed = releaseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid release request payload', issues: parsed.error.issues },
        { status: 400 },
      );
    }

    const { account_id, estimateRef, title, amountMinor, currency, rail, idempotencyKey, criteria } =
      parsed.data;

    await requireAnyPermission(
      user,
      [Permission.RELEASE_ESCROW, Permission.MANAGE_ESCROW],
      { accountId: account_id },
      supabase ?? undefined,
    );

    if (supabase) {
      const hasAccess =
        isSuperadmin(user) || (await hasAccountAccessServer(supabase, user.id, account_id));
      if (!hasAccess) {
        return NextResponse.json({ error: 'Account access denied' }, { status: 403 });
      }
    }

    // 1. Strict rail invariant validation (BD_PSO_TCSA enforces buyer_fee_minor === 0)
    const fees = calculateFeeBreakdown(amountMinor, currency, rail);
    validateEscrowRail({
      rail,
      currency,
      amountMinor,
      buyerFeeMinor: fees.buyerFeeMinor,
    });

    // 2. Deterministic fail-closed release policy gate
    const gate = evaluateReleasePolicyGate(
      criteria.map((c) => ({
        id: c.id,
        priority: c.priority,
        description: c.description,
      })),
      criteria
        .filter((c) => c.verdict !== undefined)
        .map((c) => ({
          criterion_id: c.id,
          verdict: c.verdict,
        })),
    );

    if (!gate.approved) {
      return NextResponse.json(
        {
          released: false,
          code: 'POLICY_GATE_BLOCKED',
          gate,
          error: 'Milestone release blocked by deterministic policy gate.',
        },
        { status: 422 },
      );
    }

    // 3. Optional one-time client confirmation link when signing secret is configured
    let clientApprovalUrl: string | null = null;
    try {
      const token = createApprovalToken({
        estimateRef,
        title,
        amountMinor,
        currency,
        rail,
      });
      clientApprovalUrl = `/approve/${token}`;
    } catch {
      clientApprovalUrl = null;
    }

    return NextResponse.json({
      released: true,
      mode: process.env.STRIPE_SECRET_KEY ? 'STRIPE_TEST' : 'SANDBOX_LEDGER',
      idempotencyKey,
      estimateRef,
      rail,
      currency,
      fees,
      gate,
      clientApprovalUrl,
      processedAt: new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof AuthenticationError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    if (err instanceof PermissionError || err instanceof ForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    if (err instanceof EscrowRailViolationError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    return NextResponse.json({ error: 'Failed to process milestone release' }, { status: 500 });
  }
}
