import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  currencyCodeSchema,
  escrowStateSchema,
  minorUnitsSchema,
  nonNegativeMinorUnitsSchema,
  paymentRailSchema,
  validateRequestBody,
} from '@/lib/validation-schemas';
import {
  EscrowRailViolationError,
  EscrowTransitionError,
  transitionEscrowState,
} from '@/lib/escrow-state-machine';
import { logger } from '@/lib/debug-logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_REPLAY_CACHE_SIZE = 5_000;
const processedWebhookEvents = new Map<string, string>();

const escrowWebhookEventSchema = z.object({
  event_id: z.string().min(1, 'event_id is required').max(200),
  event_type: z.enum([
    'escrow.funding_initiated',
    'escrow.funds_held',
    'escrow.release_requested',
    'escrow.released',
    'escrow.disputed',
    'escrow.refunded',
  ]),
  rail: paymentRailSchema,
  currency: currencyCodeSchema,
  amount_minor: minorUnitsSchema,
  buyer_fee_minor: nonNegativeMinorUnitsSchema,
  from_state: escrowStateSchema,
  to_state: escrowStateSchema,
  policy_gate_passed: z.boolean().optional(),
  reason: z.string().max(1000).optional().nullable(),
});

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
 * Constant-time HMAC-SHA256 verification.
 * Accepts either:
 *   - `x-scopeledger-signature: sha256=<hex>` (or raw `<hex>`)
 *   - `x-escrow-signature: sha256=<hex>` (or raw `<hex>`)
 *   - `stripe-signature: t=<unix>,v1=<hex>`
 */
function verifyWebhookHmac(rawBody: string, request: NextRequest, secret: string): boolean {
  const stripeSig = request.headers.get('stripe-signature');
  const directSig =
    request.headers.get('x-scopeledger-signature') || request.headers.get('x-escrow-signature');

  let candidateHex: string | null = null;
  let signedPayload = rawBody;

  if (directSig) {
    const trimmed = directSig.trim();
    candidateHex = trimmed.startsWith('sha256=') ? trimmed.slice(7) : trimmed;
  } else if (stripeSig) {
    const parts = stripeSig.split(',').map((p) => p.trim());
    const timestamp = parts.find((p) => p.startsWith('t='))?.slice(2);
    const v1 = parts.find((p) => p.startsWith('v1='))?.slice(3);
    if (!timestamp || !v1 || !/^\d+$/.test(timestamp)) {
      return false;
    }
    signedPayload = `${timestamp}.${rawBody}`;
    candidateHex = v1;
  }

  if (!candidateHex || !/^[0-9a-fA-F]{64}$/.test(candidateHex)) {
    return false;
  }

  const expectedHex = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  const candidateBuf = Buffer.from(candidateHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  if (candidateBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(candidateBuf, expectedBuf);
}

function recordEventId(eventId: string, processedAt: string): void {
  if (processedWebhookEvents.size >= MAX_REPLAY_CACHE_SIZE) {
    const oldestKey = processedWebhookEvents.keys().next().value;
    if (oldestKey) {
      processedWebhookEvents.delete(oldestKey);
    }
  }
  processedWebhookEvents.set(eventId, processedAt);
}

/**
 * POST /api/escrow/webhook
 * Signed server-to-server escrow webhook handler.
 * Always verifies HMAC-SHA256 with crypto.timingSafeEqual and fails closed on
 * missing/invalid signature or unconfigured secret.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const traceId = getTraceId(request);
  try {
    const secret = process.env.ESCROW_WEBHOOK_SECRET || process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) {
      logger.error('ESCROW_WEBHOOK_SECRET is not configured', { traceId });
      return errorEnvelope(
        traceId,
        'WEBHOOK_SECRET_NOT_CONFIGURED',
        'Webhook signature verification is not configured on the server',
        500,
      );
    }

    const rawBody = await request.text();
    if (!verifyWebhookHmac(rawBody, request, secret)) {
      return errorEnvelope(
        traceId,
        'INVALID_SIGNATURE',
        'Missing or invalid webhook HMAC-SHA256 signature',
        401,
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      return errorEnvelope(traceId, 'INVALID_JSON', 'Webhook payload must be valid JSON', 400);
    }

    const validation = validateRequestBody(escrowWebhookEventSchema, parsedJson);
    if (!validation.success) {
      return errorEnvelope(traceId, 'VALIDATION_ERROR', validation.error, 400);
    }

    const event = validation.data;

    // Atomic in-process dedupe (backed by UNIQUE (tenant_id, provider_event_id) in DB migration 0004)
    const priorTimestamp = processedWebhookEvents.get(event.event_id);
    if (priorTimestamp) {
      return NextResponse.json(
        {
          data: {
            event_id: event.event_id,
            idempotent_replay: true,
            previously_processed_at: priorTimestamp,
          },
          trace_id: traceId,
        },
        { status: 200, headers: { 'x-trace-id': traceId, 'x-idempotent-replay': 'true' } },
      );
    }

    // Validate transition and rail invariants before acknowledging
    const transitionResult = transitionEscrowState(event.from_state, event.to_state, {
      rail: event.rail,
      currency: event.currency,
      amountMinor: event.amount_minor,
      buyerFeeMinor: event.buyer_fee_minor,
      policyGatePassed: event.policy_gate_passed,
      reason: event.reason ?? undefined,
    });

    const processedAt = new Date().toISOString();
    recordEventId(event.event_id, processedAt);

    return NextResponse.json(
      {
        data: {
          event_id: event.event_id,
          event_type: event.event_type,
          idempotent_replay: false,
          processed_at: processedAt,
          transition: transitionResult,
        },
        trace_id: traceId,
      },
      { status: 200, headers: { 'x-trace-id': traceId } },
    );
  } catch (error: unknown) {
    if (error instanceof EscrowRailViolationError) {
      return errorEnvelope(traceId, 'ESCROW_RAIL_VIOLATION', error.message, 422, {
        rail: error.rail,
      });
    }
    if (error instanceof EscrowTransitionError) {
      return errorEnvelope(traceId, 'INVALID_ESCROW_TRANSITION', error.message, 409, {
        from: error.from,
        to: error.to,
      });
    }
    logger.error('Unhandled error in POST /api/escrow/webhook', { traceId }, error as Error);
    return errorEnvelope(traceId, 'INTERNAL_ERROR', 'Internal server error', 500);
  }
}
