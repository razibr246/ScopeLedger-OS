import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createApiSupabaseClient } from '@/lib/supabase-server';
import {
  AuthenticationError,
  ForbiddenError,
  PermissionError,
  requireAnyPermission,
  requireAuthentication,
} from '@/lib/server-guards';
import { Permission } from '@/lib/permissions';
import { isSuperadmin } from '@/lib/permission-checker';
import { hasAccountAccessServer } from '@/lib/access-control-server';
import { escrowEvaluateSchema, validateRequestBody } from '@/lib/validation-schemas';
import {
  EscrowRailViolationError,
  validateEscrowRail,
} from '@/lib/escrow-state-machine';
import { calculateFeeBreakdown } from '@/lib/money';
import { evaluateReleasePolicyGate } from '@/lib/release-policy-gate';
import { logger } from '@/lib/debug-logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function getTraceId(request: NextRequest): string {
  const incoming = request.headers.get('x-trace-id') || request.headers.get('x-request-id');
  if (incoming && /^[a-zA-Z0-9._-]{8,128}$/.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

function errorEnvelope(
  traceId: string,
  code: string,
  message: string,
  status: number,
  details?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        trace_id: traceId,
        ...(details ? { details } : {}),
      },
    },
    { status, headers: { 'x-trace-id': traceId } },
  );
}

/**
 * POST /api/escrow/evaluate
 * Runs the deterministic, fail-closed release policy gate and validates dual-rail
 * escrow invariants (e.g., BD_PSO_TCSA buyer_fee_minor === 0).
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const traceId = getTraceId(request);
  try {
    const user = await requireAuthentication(request);
    const supabase = createApiSupabaseClient(request);
    if (!supabase) {
      return errorEnvelope(traceId, 'DB_UNAVAILABLE', 'Database client not available', 500);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return errorEnvelope(traceId, 'INVALID_JSON', 'Request body must be valid JSON', 400);
    }

    const validation = validateRequestBody(escrowEvaluateSchema, rawBody);
    if (!validation.success) {
      return errorEnvelope(traceId, 'VALIDATION_ERROR', validation.error, 400);
    }

    const input = validation.data;

    await requireAnyPermission(
      user,
      [Permission.VIEW_ESCROW, Permission.MANAGE_ESCROW, Permission.RELEASE_ESCROW],
      { accountId: input.account_id },
      supabase,
    );

    const hasAccess =
      isSuperadmin(user) || (await hasAccountAccessServer(supabase, user.id, input.account_id));
    if (!hasAccess) {
      return errorEnvelope(traceId, 'FORBIDDEN', 'Account access denied', 403);
    }

    // Strict rail validation (throws EscrowRailViolationError on BD_PSO_TCSA non-zero buyer fee)
    validateEscrowRail({
      rail: input.rail,
      currency: input.currency,
      amountMinor: input.amount_minor,
      buyerFeeMinor: input.buyer_fee_minor,
    });

    const gateResult = evaluateReleasePolicyGate(input.locked_criteria, input.verdicts);
    const feeBreakdown = calculateFeeBreakdown(input.amount_minor, input.currency, input.rail);

    return NextResponse.json(
      {
        data: {
          account_id: input.account_id,
          milestone_id: input.milestone_id ?? null,
          rail: input.rail,
          currency: input.currency,
          recommended_next_state: gateResult.approved ? 'RELEASE_PENDING' : 'DISPUTE_HOLD',
          gate_result: gateResult,
          fee_breakdown: feeBreakdown,
        },
        trace_id: traceId,
      },
      { status: 200, headers: { 'x-trace-id': traceId } },
    );
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) {
      return errorEnvelope(traceId, 'UNAUTHENTICATED', error.message, 401);
    }
    if (error instanceof PermissionError) {
      return errorEnvelope(traceId, 'PERMISSION_DENIED', error.message, 403);
    }
    if (error instanceof ForbiddenError) {
      return errorEnvelope(traceId, 'FORBIDDEN', error.message, 403);
    }
    if (error instanceof EscrowRailViolationError) {
      return errorEnvelope(traceId, 'ESCROW_RAIL_VIOLATION', error.message, 422, {
        rail: error.rail,
      });
    }
    logger.error('Unhandled error in POST /api/escrow/evaluate', { traceId }, error as Error);
    return errorEnvelope(traceId, 'INTERNAL_ERROR', 'Internal server error', 500);
  }
}
