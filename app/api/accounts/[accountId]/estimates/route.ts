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
import {
  createEstimateSchema,
  getEstimatesQuerySchema,
  uuidSchema,
  validateQueryParams,
  validateRequestBody,
} from '@/lib/validation-schemas';
import {
  ALLOWED_ESTIMATE_DELETION,
  type EstimateLineItem,
  calculateEstimateTotals,
} from '@/lib/estimates';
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

function mapGuardError(traceId: string, error: unknown): NextResponse {
  if (error instanceof AuthenticationError) {
    return errorEnvelope(traceId, 'UNAUTHENTICATED', error.message, 401);
  }
  if (error instanceof PermissionError) {
    return errorEnvelope(traceId, 'PERMISSION_DENIED', error.message, 403);
  }
  if (error instanceof ForbiddenError) {
    return errorEnvelope(traceId, 'FORBIDDEN', error.message, 403);
  }
  logger.error('Unhandled error in estimates route', { traceId }, error as Error);
  return errorEnvelope(traceId, 'INTERNAL_ERROR', 'Internal server error', 500);
}

/**
 * GET /api/accounts/[accountId]/estimates
 * List account-scoped estimates with server-side filtering and pagination.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ accountId: string }> },
): Promise<NextResponse> {
  const traceId = getTraceId(request);
  try {
    const { accountId } = await context.params;
    const accountIdCheck = uuidSchema.safeParse(accountId);
    if (!accountIdCheck.success) {
      return errorEnvelope(traceId, 'INVALID_ACCOUNT_ID', 'Invalid accountId UUID format', 400);
    }

    const user = await requireAuthentication(request);
    const supabase = createApiSupabaseClient(request);
    if (!supabase) {
      return errorEnvelope(traceId, 'DB_UNAVAILABLE', 'Database client not available', 500);
    }

    await requirePermission(user, Permission.VIEW_ESTIMATES, { accountId }, supabase);

    const hasAccess =
      isSuperadmin(user) || (await hasAccountAccessServer(supabase, user.id, accountId));
    if (!hasAccess) {
      return errorEnvelope(traceId, 'FORBIDDEN', 'Account access denied', 403);
    }

    const rawQuery = Object.fromEntries(request.nextUrl.searchParams.entries());
    const queryCheck = validateQueryParams(getEstimatesQuerySchema, rawQuery);
    if (!queryCheck.success) {
      return errorEnvelope(traceId, 'INVALID_QUERY', queryCheck.error, 400);
    }

    const { status, project_id, limit = 25, offset = 0 } = queryCheck.data;

    let query = supabase
      .from('estimates')
      .select(
        `
        id,
        account_id,
        project_id,
        title,
        currency,
        status,
        subtotal_minor,
        tax_minor,
        total_minor,
        notes,
        valid_until,
        idempotency_key,
        sent_at,
        decided_at,
        created_by,
        created_at,
        updated_at,
        estimate_line_items (
          id,
          description,
          quantity,
          unit_price_minor,
          tax_rate_bps,
          sort_order,
          unit
        )
      `,
        { count: 'exact' },
      )
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (status) {
      query = query.eq('status', status);
    }
    if (project_id) {
      query = query.eq('project_id', project_id);
    }

    const { data, error, count } = await query;
    if (error) {
      logger.error('Failed to list estimates', { traceId, accountId }, error);
      return errorEnvelope(traceId, 'ESTIMATES_QUERY_FAILED', 'Failed to fetch estimates', 500);
    }

    return NextResponse.json(
      {
        data: data ?? [],
        pagination: {
          total: count ?? 0,
          limit,
          offset,
        },
        trace_id: traceId,
      },
      { status: 200, headers: { 'x-trace-id': traceId } },
    );
  } catch (error: unknown) {
    return mapGuardError(traceId, error);
  }
}

/**
 * POST /api/accounts/[accountId]/estimates
 * Create a draft estimate for an account. Requires `Idempotency-Key` header.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ accountId: string }> },
): Promise<NextResponse> {
  const traceId = getTraceId(request);
  try {
    const { accountId } = await context.params;
    const accountIdCheck = uuidSchema.safeParse(accountId);
    if (!accountIdCheck.success) {
      return errorEnvelope(traceId, 'INVALID_ACCOUNT_ID', 'Invalid accountId UUID format', 400);
    }

    const idempotencyKey = request.headers.get('idempotency-key')?.trim();
    if (!idempotencyKey || idempotencyKey.length > 255) {
      return errorEnvelope(
        traceId,
        'IDEMPOTENCY_KEY_REQUIRED',
        'A non-empty Idempotency-Key header (max 255 chars) is required to create an estimate',
        400,
      );
    }

    const user = await requireAuthentication(request);
    const supabase = createApiSupabaseClient(request);
    if (!supabase) {
      return errorEnvelope(traceId, 'DB_UNAVAILABLE', 'Database client not available', 500);
    }

    await requirePermission(user, Permission.MANAGE_ESTIMATES, { accountId }, supabase);

    const hasAccess =
      isSuperadmin(user) || (await hasAccountAccessServer(supabase, user.id, accountId));
    if (!hasAccess) {
      return errorEnvelope(traceId, 'FORBIDDEN', 'Account access denied', 403);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return errorEnvelope(traceId, 'INVALID_JSON', 'Request body must be valid JSON', 400);
    }

    const validation = validateRequestBody(createEstimateSchema, rawBody);
    if (!validation.success) {
      return errorEnvelope(traceId, 'VALIDATION_ERROR', validation.error, 400);
    }

    const input = validation.data;

    // Idempotent replay check scoped strictly to this account
    const { data: existingEstimate } = await supabase
      .from('estimates')
      .select(
        `
        *,
        estimate_line_items (
          id,
          description,
          quantity,
          unit_price_minor,
          tax_rate_bps,
          sort_order,
          unit
        )
      `,
      )
      .eq('account_id', accountId)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();

    if (existingEstimate) {
      return NextResponse.json(
        {
          data: existingEstimate,
          idempotent_replay: true,
          trace_id: traceId,
        },
        {
          status: 200,
          headers: {
            'x-trace-id': traceId,
            'x-idempotent-replay': 'true',
          },
        },
      );
    }

    // Verify optional project belongs to the same account (prevent cross-account linking)
    if (input.project_id) {
      const { data: projectRow, error: projectErr } = await supabase
        .from('projects')
        .select('id, account_id')
        .eq('id', input.project_id)
        .eq('account_id', accountId)
        .maybeSingle();

      if (projectErr || !projectRow) {
        return errorEnvelope(
          traceId,
          'INVALID_PROJECT_LINK',
          'Referenced project does not exist in this account',
          400,
        );
      }
    }

    // Recompute totals server-side in integer minor units (never trust client totals)
    const normalizedItems: EstimateLineItem[] = input.line_items.map((item, idx) => ({
      id: item.id ?? crypto.randomUUID(),
      description: item.description,
      quantity: item.quantity,
      unit_price_minor: item.unit_price_minor,
      tax_rate_bps: item.tax_rate_bps ?? 0,
      sort_order: item.sort_order ?? idx,
      unit: item.unit ?? null,
    }));

    const totals = calculateEstimateTotals(normalizedItems);

    const { data: created, error: insertError } = await supabase
      .from('estimates')
      .insert({
        account_id: accountId,
        project_id: input.project_id ?? null,
        title: input.title,
        currency: input.currency,
        status: 'draft',
        subtotal_minor: totals.subtotal_minor,
        tax_minor: totals.tax_minor,
        total_minor: totals.total_minor,
        notes: input.notes ?? null,
        valid_until: input.valid_until ?? null,
        idempotency_key: idempotencyKey,
        created_by: user.id,
      })
      .select()
      .single();

    if (insertError) {
      // Handle race condition on unique (account_id, idempotency_key)
      if (insertError.code === '23505') {
        const { data: replayRow } = await supabase
          .from('estimates')
          .select('*, estimate_line_items(*)')
          .eq('account_id', accountId)
          .eq('idempotency_key', idempotencyKey)
          .maybeSingle();
        if (replayRow) {
          return NextResponse.json(
            { data: replayRow, idempotent_replay: true, trace_id: traceId },
            {
              status: 200,
              headers: { 'x-trace-id': traceId, 'x-idempotent-replay': 'true' },
            },
          );
        }
      }
      logger.error('Failed to insert estimate', { traceId, accountId }, insertError);
      return errorEnvelope(traceId, 'ESTIMATE_CREATE_FAILED', 'Failed to create estimate', 500);
    }

    // Schema mapping note (Supabase baseline vs. ScopeLedger migration 0002):
    // - API/domain field `account_id` maps to `tenant_id` in migration 0002
    // - API/domain field `quantity` maps to `quantity_milli` (quantity * 1000) in migration 0002
    const lineItemRows = normalizedItems.map((item, idx) => ({
      estimate_id: created.id,
      account_id: accountId,
      description: item.description,
      quantity: item.quantity,
      unit_price_minor: item.unit_price_minor,
      tax_rate_bps: item.tax_rate_bps ?? 0,
      line_subtotal_minor: totals.line_items[idx].line_subtotal_minor,
      line_tax_minor: totals.line_items[idx].line_tax_minor,
      line_total_minor: totals.line_items[idx].line_total_minor,
      sort_order: item.sort_order ?? idx,
      unit: item.unit ?? null,
    }));

    const { data: insertedItems, error: itemsError } = await supabase
      .from('estimate_line_items')
      .insert(lineItemRows)
      .select();

    if (itemsError) {
      logger.error('Failed to insert estimate line items', { traceId, estimateId: created.id }, itemsError);
      return errorEnvelope(
        traceId,
        'ESTIMATE_ITEMS_CREATE_FAILED',
        'Estimate created but line items failed to persist',
        500,
      );
    }

    return NextResponse.json(
      {
        data: {
          ...created,
          estimate_line_items: insertedItems ?? [],
        },
        idempotent_replay: false,
        trace_id: traceId,
      },
      { status: 201, headers: { 'x-trace-id': traceId } },
    );
  } catch (error: unknown) {
    return mapGuardError(traceId, error);
  }
}

/**
 * DELETE /api/accounts/[accountId]/estimates
 * Permanently disabled — financial estimates are immutable audit records.
 */
export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const traceId = getTraceId(request);
  return NextResponse.json(
    {
      error: {
        code: 'METHOD_NOT_ALLOWED',
        message: `Hard deletion of estimates is forbidden (allowed=${String(ALLOWED_ESTIMATE_DELETION)}).`,
        trace_id: traceId,
      },
    },
    {
      status: 405,
      headers: {
        Allow: 'GET, POST',
        'x-trace-id': traceId,
      },
    },
  );
}
