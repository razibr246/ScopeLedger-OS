import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/health
 * Safe operational readiness endpoint for uptime monitors and deployment checks.
 * Reports ONLY boolean configuration flags—never exposes secrets or keys.
 */
export async function GET() {
  const supabasePublicConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      !process.env.NEXT_PUBLIC_SUPABASE_URL.includes('your-project-ref'),
  );
  const supabaseAdminConfigured = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const webhookSecretConfigured = Boolean(process.env.ESCROW_WEBHOOK_SECRET);
  const approvalSecretConfigured = Boolean(
    process.env.APPROVAL_LINK_SECRET || process.env.ESCROW_WEBHOOK_SECRET,
  );
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY);
  const aiRuntimeConfigured = Boolean(process.env.AI_RUNTIME_URL);

  return NextResponse.json({
    status: 'ok',
    service: 'scopeledger-os',
    timestamp: new Date().toISOString(),
    checks: {
      supabasePublic: supabasePublicConfigured,
      supabaseAdmin: supabaseAdminConfigured,
      escrowWebhookSecret: webhookSecretConfigured,
      approvalLinkSigning: approvalSecretConfigured,
      stripeConnect: stripeConfigured,
      aiRuntime: aiRuntimeConfigured,
    },
  });
}
