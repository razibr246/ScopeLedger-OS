import { NextRequest, NextResponse } from 'next/server';
import { verifyApprovalToken } from '@/lib/approval-links';

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token')?.trim() ?? '';
  if (!token) {
    return NextResponse.json({ valid: false, reason: 'malformed' }, { status: 400 });
  }

  const result = verifyApprovalToken(token);
  if (!result.valid) {
    const status = result.reason === 'secret_missing' ? 503 : result.reason === 'expired' ? 410 : 400;
    return NextResponse.json(result, { status });
  }

  return NextResponse.json(result);
}
