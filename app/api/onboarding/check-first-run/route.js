const { NextResponse } = require('next/server');
const { getFirstRunStatus } = require('@/lib/onboarding/setup-token');

// GET - Check first-run status and whether server-side admin key is configured (no token generation)
async function GET() {
  const status = await getFirstRunStatus();
  return NextResponse.json(status);
}

// CommonJS exports
exports.GET = GET;
