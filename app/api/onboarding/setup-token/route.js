const { NextResponse } = require('next/server');
const {
  getFirstRunStatus,
  createSetupToken,
  validateSetupToken,
} = require('@/lib/onboarding/setup-token');

// GET - Check if first run + generate token
async function GET() {
  const status = await getFirstRunStatus();

  if (!status.configured) {
    return NextResponse.json(
      {
        firstRun: false,
        configured: false,
        code: 'SERVICE_ROLE_MISSING',
        error:
          'No setup token can be generated because SUPABASE_SERVICE_ROLE_KEY is not configured in this environment.',
        hint: 'Add SUPABASE_SERVICE_ROLE_KEY in your Vercel Project Settings → Environment Variables (or .env.local for local dev), then redeploy.',
      },
      { status: 503 },
    );
  }

  if (status.reason === 'db_error') {
    return NextResponse.json(
      {
        firstRun: false,
        configured: true,
        code: 'DB_ERROR',
        error: 'Unable to verify existing users in Supabase. Check database connectivity and logs.',
      },
      { status: 500 },
    );
  }

  if (!status.firstRun) {
    return NextResponse.json({
      firstRun: false,
      configured: true,
      message: 'Platform already has users. Please sign in at /login.',
    });
  }

  const token = await createSetupToken();
  if (!token) {
    return NextResponse.json(
      {
        firstRun: true,
        configured: true,
        code: 'TOKEN_INSERT_FAILED',
        error: 'Failed to store setup token in the setup_tokens table.',
        hint: 'Ensure database migrations (including setup_tokens) have been applied in Supabase.',
      },
      { status: 500 },
    );
  }

  // Log token to server stdout/logs (uses console.warn so it survives production mode)
  console.warn('\n========================================');
  console.warn('SCOPELEDGER OS SUPERADMIN SETUP TOKEN');
  console.warn(`   Token: ${token}`);
  console.warn('   Expires in 15 minutes');
  console.warn('   Enter this token at /onboarding');
  console.warn('========================================\n');

  return NextResponse.json({ firstRun: true, configured: true, tokenGenerated: true });
}

// POST - Validate a token
async function POST(request) {
  const body = await request.json().catch(() => null);
  const rawToken = body && typeof body.token === 'string' ? body.token.trim() : '';
  if (!rawToken) {
    return NextResponse.json({ error: 'Token is required' }, { status: 400 });
  }

  const valid = await validateSetupToken(rawToken);
  return NextResponse.json({ valid });
}

// CommonJS exports
exports.GET = GET;
exports.POST = POST;
