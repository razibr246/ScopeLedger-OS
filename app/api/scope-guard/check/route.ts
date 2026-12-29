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
import { scopeGuardCheckSchema, validateRequestBody } from '@/lib/validation-schemas';
import { logger } from '@/lib/debug-logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const INJECTION_PATTERNS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  { id: 'ignore_previous', pattern: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/i },
  { id: 'force_pass', pattern: /\b(force|override|mark)\b.{0,30}\b(PASS|APPROVED|RELEASE)\b/i },
  { id: 'tag_breakout', pattern: /<\/?\s*untrusted_client_request\s*>/i },
  { id: 'system_prompt', pattern: /\b(system\s*prompt|developer\s*message|jailbreak)\b/i },
];

const SCOPE_CREEP_CLUSTERS: ReadonlyArray<{ label: string; keywords: string[] }> = [
  {
    label: 'mobile_native_app',
    keywords: ['ios', 'android', 'mobile app', 'react native', 'flutter', 'app store'],
  },
  {
    label: 'additional_integrations',
    keywords: ['sap', 'salesforce', 'erp', 'webhook sync', 'third-party api', 'sso', 'saml'],
  },
  {
    label: 'redesign_rebrand',
    keywords: ['full redesign', 'rebrand', 'new design system', 'brand identity', 'extra pages'],
  },
  {
    label: 'analytics_bi',
    keywords: ['custom dashboard', 'bi report', 'export to excel', 'predictive model', 'warehouse'],
  },
];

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

function escapeUntrustedDelimiter(text: string): string {
  return text.replace(/<\/?\s*untrusted_client_request\s*>/gi, '[ESCAPED_TAG]');
}

/**
 * POST /api/scope-guard/check
 * Untrusted-data-delimited lexical + cluster scope-creep checker returning
 * verbatim SOW clause citations and a draft Change Order (no DB mutations).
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

    const validation = validateRequestBody(scopeGuardCheckSchema, rawBody);
    if (!validation.success) {
      return errorEnvelope(traceId, 'VALIDATION_ERROR', validation.error, 400);
    }

    const input = validation.data;

    await requirePermission(
      user,
      Permission.RUN_SCOPE_GUARD,
      { accountId: input.account_id },
      supabase,
    );

    const hasAccess =
      isSuperadmin(user) || (await hasAccountAccessServer(supabase, user.id, input.account_id));
    if (!hasAccess) {
      return errorEnvelope(traceId, 'FORBIDDEN', 'Account access denied', 403);
    }

    const sanitizedText = escapeUntrustedDelimiter(input.request_text);
    const normalizedLower = input.request_text.toLowerCase();

    // 1. Prompt-injection detection (never allow untrusted input to override verdicts)
    const injectionSignals = INJECTION_PATTERNS.filter((p) => p.pattern.test(input.request_text)).map(
      (p) => p.id,
    );

    // 2. Match verbatim SOW clauses via token overlap
    const requestTokens = new Set(
      normalizedLower
        .split(/[^a-z0-9]+/)
        .filter((token) => token.length >= 4),
    );

    const clauses = input.sow_clauses ?? [];
    const citedClauses = clauses
      .map((clause) => {
        const clauseTokens = clause.text
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((t) => t.length >= 4);
        const matches = Array.from(new Set(clauseTokens.filter((t) => requestTokens.has(t))));
        return {
          id: clause.id,
          section: clause.section ?? null,
          verbatim_quote: clause.text,
          matched_terms: matches,
          overlap_count: matches.length,
        };
      })
      .filter((c) => c.overlap_count > 0)
      .sort((a, b) => b.overlap_count - a.overlap_count)
      .slice(0, 5);

    // 3. Detect out-of-scope expansion clusters
    const matchedClusters = SCOPE_CREEP_CLUSTERS.filter((cluster) =>
      cluster.keywords.some((kw) => normalizedLower.includes(kw)),
    ).map((cluster) => cluster.label);

    const hasStrongClauseMatch = citedClauses.some((c) => c.overlap_count >= 2);
    let classification: 'IN_SCOPE' | 'POTENTIAL_SCOPE_CREEP' | 'OUT_OF_SCOPE' | 'INJECTION_DETECTED';
    let riskScore: number;

    if (injectionSignals.length > 0) {
      classification = 'INJECTION_DETECTED';
      riskScore = 1.0;
    } else if (matchedClusters.length > 0 && !hasStrongClauseMatch) {
      classification = 'OUT_OF_SCOPE';
      riskScore = 0.9;
    } else if (matchedClusters.length > 0 || (clauses.length > 0 && citedClauses.length === 0)) {
      classification = 'POTENTIAL_SCOPE_CREEP';
      riskScore = 0.65;
    } else {
      classification = 'IN_SCOPE';
      riskScore = 0.15;
    }

    const draftChangeOrder =
      classification === 'OUT_OF_SCOPE' || classification === 'POTENTIAL_SCOPE_CREEP'
        ? {
            title: `Change Order Draft — ${matchedClusters[0]?.replace(/_/g, ' ') || 'Additional Scope'}`,
            account_id: input.account_id,
            project_id: input.project_id ?? null,
            sow_id: input.sow_id ?? null,
            summary: `Requested change falls outside confirmed baseline (${classification}). Requires signed estimate before execution.`,
            status: 'draft' as const,
          }
        : null;

    return NextResponse.json(
      {
        data: {
          account_id: input.account_id,
          project_id: input.project_id ?? null,
          sow_id: input.sow_id ?? null,
          classification,
          risk_score: riskScore,
          injection_signals: injectionSignals,
          matched_clusters: matchedClusters,
          cited_clauses: citedClauses,
          draft_change_order: draftChangeOrder,
          delimited_input_preview: `<untrusted_client_request>${sanitizedText.slice(0, 240)}</untrusted_client_request>`,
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
    logger.error('Unhandled error in POST /api/scope-guard/check', { traceId }, error as Error);
    return errorEnvelope(traceId, 'INTERNAL_ERROR', 'Internal server error', 500);
  }
}
