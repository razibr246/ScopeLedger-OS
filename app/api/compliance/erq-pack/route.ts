import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createApiSupabaseClient } from '@/lib/supabase-server';
import {
  AuthenticationError,
  ForbiddenError,
  PermissionError,
  requireAuthentication,
  requirePermission,
} from '@/lib/server-guards';
import { Permission } from '@/lib/permissions';
import { isSuperadmin } from '@/lib/permission-checker';
import { hasAccountAccessServer } from '@/lib/access-control-server';
import { erqProofPackRequestSchema, validateRequestBody } from '@/lib/validation-schemas';
import { calculateErqSplit } from '@/lib/money';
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
): NextResponse {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        trace_id: traceId,
      },
    },
    { status, headers: { 'x-trace-id': traceId } },
  );
}

/** Recursively sort object keys for deterministic canonical SHA-256 hashing. */
function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalizeJson).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  return `{${sortedKeys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`).join(',')}}`;
}

/**
 * POST /api/compliance/erq-pack
 * Generates a Bangladesh Bank July 2026 FEPD-1 50% USD ERQ / 50% BDT export
 * proof pack using exact integer minor-unit arithmetic and a deterministic SHA-256 manifest hash.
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

    const validation = validateRequestBody(erqProofPackRequestSchema, rawBody);
    if (!validation.success) {
      return errorEnvelope(traceId, 'VALIDATION_ERROR', validation.error, 400);
    }

    const input = validation.data;

    await requirePermission(
      user,
      Permission.GENERATE_ERQ_PACK,
      { accountId: input.account_id },
      supabase,
    );

    const hasAccess =
      isSuperadmin(user) || (await hasAccountAccessServer(supabase, user.id, input.account_id));
    if (!hasAccess) {
      return errorEnvelope(traceId, 'FORBIDDEN', 'Account access denied', 403);
    }

    const split = calculateErqSplit(input.usd_amount_cents, input.fx_rate_paisa_per_usd);

    const circularRef =
      process.env.BB_ERQ_CIRCULAR_REF || 'Bangladesh Bank FEPD-1 (July 2026) 50% ERQ Retention';

    const manifestPayload = {
      schema_version: '1.0.0',
      circular_ref: circularRef,
      account_id: input.account_id,
      milestone_id: input.milestone_id ?? null,
      invoice_ref: input.invoice_ref,
      exporter_name: input.exporter_name ?? null,
      client_country: input.client_country ?? null,
      bank_name: input.bank_name ?? null,
      swift_code: input.swift_code ?? null,
      erq_share_bps: 5000,
      split: {
        original_usd_cents: split.originalUsdCents,
        erq_retained_usd_cents: split.erqRetainedUsdCents,
        converted_usd_cents: split.convertedUsdCents,
        fx_rate_paisa_per_usd: split.fxRatePaisaPerUsd,
        bdt_converted_paisa: split.bdtConvertedPaisa,
      },
    };

    const canonicalManifest = canonicalizeJson(manifestPayload);
    const sha256ManifestHash = crypto
      .createHash('sha256')
      .update(canonicalManifest, 'utf8')
      .digest('hex');

    return NextResponse.json(
      {
        data: {
          manifest: manifestPayload,
          sha256_manifest_hash: sha256ManifestHash,
          generated_by: user.id,
          generated_at: new Date().toISOString(),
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
    logger.error('Unhandled error in POST /api/compliance/erq-pack', { traceId }, error as Error);
    return errorEnvelope(traceId, 'INTERNAL_ERROR', 'Internal server error', 500);
  }
}
