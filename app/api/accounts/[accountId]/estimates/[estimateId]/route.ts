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
  transitionEstimateSchema,
  updateEstimateSchema,
  uuidSchema,
  validateRequestBody,
} from '@/lib/validation-schemas';
import {
  ALLOWED_ESTIMATE_DELETION,
  type EstimateLineItem,
  type EstimateStatus,
  EstimateTransitionError,
  assertEstimateTransition,
  calculateEstimateTotals,
  isEstimateEditable,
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
  if (error instanceof EstimateTransitionError) {
    return errorEnvelope(traceId, 'INVALID_ESTIMATE_TRANSITION', error.message, 409, {
      from: error.from,
      to: error.to,
    });
  }
  logger.error('Unhandled error in estimate detail route', { traceId }, error as Error);
  return errorEnvelope(traceId, 'INTERNAL_ERROR', 'Internal server error', 500);
}

/**
 * GET /api/accounts/[accountId]/estimates/[estimateId]
 * Retrieve a single estimate scoped strictly to the given accountId.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ accountId: string; estimateId: string }> },
): Promise<NextResponse> {
  const traceId = getTraceId(request);
  try {
    const { accountId, estimateId } = await context.params;
    if (!uuidSchema.safeParse(accountId).success || !uuidSchema.safeParse(estimateId).success) {
      return errorEnvelope(traceId, 'INVALID_ID', 'Invalid accountId or estimateId UUID format', 400);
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

    const { data, error } = await supabase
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
          line_subtotal_minor,
          line_tax_minor,
          line_total_minor,
          sort_order,
          unit
        )
      `,
      )
      .eq('id', estimateId)
      .eq('account_id', accountId)
      .maybeSingle();

    if (error) {
      logger.error('Failed to fetch estimate', { traceId, accountId, estimateId }, error);
      return errorEnvelope(traceId, 'ESTIMATE_FETCH_FAILED', 'Failed to fetch estimate', 500);
    }

    if (!data) {
      return errorEnvelope(traceId, 'NOT_FOUND', 'Estimate not found in this account', 404);
    }

    return NextResponse.json(
      { data, trace_id: traceId },
      { status: 200, headers: { 'x-trace-id': traceId } },
    );
  } catch (error: unknown) {
    return mapGuardError(traceId, error);
  }
}

/**
 * PATCH /api/accounts/[accountId]/estimates/[estimateId]
 * Update a draft estimate OR transition its lifecycle status:
 *   draft -> sent -> accepted | rejected
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ accountId: string; estimateId: string }> },
): Promise<NextResponse> {
  const traceId = getTraceId(request);
  try {
    const { accountId, estimateId } = await context.params;
    if (!uuidSchema.safeParse(accountId).success || !uuidSchema.safeParse(estimateId).success) {
      return errorEnvelope(traceId, 'INVALID_ID', 'Invalid accountId or estimateId UUID format', 400);
    }

    const user = await requireAuthentication(request);
    const supabase = createApiSupabaseClient(request);
    if (!supabase) {
      return errorEnvelope(traceId, 'DB_UNAVAILABLE', 'Database client not available', 500);
    }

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

    const bodyRecord = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<
      string,
      unknown
    >;
    const isStatusTransition = 'status' in bodyRecord && bodyRecord.status !== undefined;

    // Enforce RBAC and payload validation BEFORE querying the estimate row
    // to prevent unauthorized callers from probing row existence (404-vs-403 oracle).
    let transitionData: { status: EstimateStatus } | null = null;
    if (isStatusTransition) {
      const transitionCheck = validateRequestBody(transitionEstimateSchema, rawBody);
      if (!transitionCheck.success) {
        return errorEnvelope(traceId, 'VALIDATION_ERROR', transitionCheck.error, 400);
      }
      transitionData = { status: transitionCheck.data.status };
      const requiredPermission =
        transitionData.status === 'sent'
          ? Permission.SEND_ESTIMATES
          : Permission.APPROVE_ESTIMATES;
      await requirePermission(user, requiredPermission, { accountId }, supabase);
    } else {
      await requirePermission(user, Permission.MANAGE_ESTIMATES, { accountId }, supabase);
    }

    const { data: current, error: fetchError } = await supabase
      .from('estimates')
      .select('*, estimate_line_items(*)')
      .eq('id', estimateId)
      .eq('account_id', accountId)
      .maybeSingle();

    if (fetchError) {
      logger.error('Failed to load estimate for update', { traceId, accountId, estimateId }, fetchError);
      return errorEnvelope(traceId, 'ESTIMATE_FETCH_FAILED', 'Failed to load estimate', 500);
    }

    if (!current) {
      return errorEnvelope(traceId, 'NOT_FOUND', 'Estimate not found in this account', 404);
    }

    // Branch 1: Lifecycle status transition
    if (transitionData) {
      const nextStatus = transitionData.status;

      assertEstimateTransition(current.status as EstimateStatus, nextStatus);

      const nowIso = new Date().toISOString();
      const transitionUpdate: Record<string, unknown> = {
        status: nextStatus,
        updated_at: nowIso,
      };
      if (nextStatus === 'sent') {
        transitionUpdate.sent_at = nowIso;
      } else if (nextStatus === 'accepted' || nextStatus === 'rejected') {
        transitionUpdate.decided_at = nowIso;
      }

      const { data: updated, error: updateError } = await supabase
        .from('estimates')
        .update(transitionUpdate)
        .eq('id', estimateId)
        .eq('account_id', accountId)
        .select('*, estimate_line_items(*)')
        .single();

      if (updateError) {
        logger.error('Failed to transition estimate', { traceId, estimateId, nextStatus }, updateError);
        return errorEnvelope(
          traceId,
          'ESTIMATE_TRANSITION_FAILED',
          'Failed to update estimate status',
          500,
        );
      }

      return NextResponse.json(
        { data: updated, trace_id: traceId },
        { status: 200, headers: { 'x-trace-id': traceId } },
      );
    }

    // Branch 2: Edit draft estimate fields
    if (!isEstimateEditable(current.status as EstimateStatus)) {
      return errorEnvelope(
        traceId,
        'ESTIMATE_IMMUTABLE',
        `Estimates in status "${current.status}" cannot be edited; only draft estimates are editable.`,
        409,
      );
    }

    const validation = validateRequestBody(updateEstimateSchema, rawBody);
    if (!validation.success) {
      return errorEnvelope(traceId, 'VALIDATION_ERROR', validation.error, 400);
    }

    const input = validation.data;
    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (input.title !== undefined) updates.title = input.title;
    if (input.currency !== undefined) updates.currency = input.currency;
    if (input.notes !== undefined) updates.notes = input.notes;
    if (input.valid_until !== undefined) updates.valid_until = input.valid_until;

    if (input.project_id !== undefined) {
      if (input.project_id) {
        const { data: projectRow } = await supabase
          .from('projects')
          .select('id')
          .eq('id', input.project_id)
          .eq('account_id', accountId)
          .maybeSingle();
        if (!projectRow) {
          return errorEnvelope(
            traceId,
            'INVALID_PROJECT_LINK',
            'Referenced project does not exist in this account',
            400,
          );
        }
      }
      updates.project_id = input.project_id ?? null;
    }

    if (input.line_items !== undefined) {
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
      updates.subtotal_minor = totals.subtotal_minor;
      updates.tax_minor = totals.tax_minor;
      updates.total_minor = totals.total_minor;

      // Replace draft line items only (never for non-draft estimates)
      const { error: deleteErr } = await supabase
        .from('estimate_line_items')
        .delete()
        .eq('estimate_id', estimateId)
        .eq('account_id', accountId);

      if (deleteErr) {
        logger.error('Failed to replace draft line items', { traceId, estimateId }, deleteErr);
        return errorEnvelope(
          traceId,
          'ESTIMATE_ITEMS_UPDATE_FAILED',
          'Failed to update line items',
          500,
        );
      }

      // Schema mapping note (Supabase baseline vs. ScopeLedger migration 0002):
      // - API/domain field `account_id` maps to `tenant_id` in migration 0002
      // - API/domain field `quantity` maps to `quantity_milli` (quantity * 1000) in migration 0002
      const lineItemRows = normalizedItems.map((item, idx) => ({
        estimate_id: estimateId,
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

      const { error: insertErr } = await supabase
        .from('estimate_line_items')
        .insert(lineItemRows);

      if (insertErr) {
        logger.error('Failed to insert updated draft line items', { traceId, estimateId }, insertErr);
        return errorEnvelope(
          traceId,
          'ESTIMATE_ITEMS_UPDATE_FAILED',
          'Failed to persist updated line items',
          500,
        );
      }
    }

    const { data: updated, error: updateError } = await supabase
      .from('estimates')
      .update(updates)
      .eq('id', estimateId)
      .eq('account_id', accountId)
      .select('*, estimate_line_items(*)')
      .single();

    if (updateError) {
      logger.error('Failed to update estimate', { traceId, estimateId }, updateError);
      return errorEnvelope(traceId, 'ESTIMATE_UPDATE_FAILED', 'Failed to update estimate', 500);
    }

    return NextResponse.json(
      { data: updated, trace_id: traceId },
      { status: 200, headers: { 'x-trace-id': traceId } },
    );
  } catch (error: unknown) {
    return mapGuardError(traceId, error);
  }
}

/**
 * DELETE /api/accounts/[accountId]/estimates/[estimateId]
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
        Allow: 'GET, PATCH',
        'x-trace-id': traceId,
      },
    },
  );
}
