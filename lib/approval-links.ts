import crypto from 'crypto';

export interface ApprovalLinkPayload {
  estimateRef: string;
  title: string;
  amountMinor: number;
  currency: string;
  rail: 'BD_PSO_TCSA' | 'STRIPE_CONNECT';
  exp: number; // Unix timestamp in seconds
}

function getApprovalSecret(): string | null {
  const secret = process.env.APPROVAL_LINK_SECRET || process.env.ESCROW_WEBHOOK_SECRET || null;
  if (!secret || secret.trim().length < 16) return null;
  return secret.trim();
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function sign(data: string, secret: string): string {
  return base64UrlEncode(crypto.createHmac('sha256', secret).update(data).digest());
}

export function createApprovalToken(
  payload: Omit<ApprovalLinkPayload, 'exp'>,
  ttlSeconds = 7 * 24 * 60 * 60,
  explicitSecret?: string,
): string {
  const secret = explicitSecret ?? getApprovalSecret();
  if (!secret) {
    throw new Error('APPROVAL_LINK_SECRET (or ESCROW_WEBHOOK_SECRET) is not configured.');
  }
  const fullPayload: ApprovalLinkPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = sign(encoded, secret);
  return `${encoded}.${signature}`;
}

export type VerifyApprovalResult =
  | { valid: true; payload: ApprovalLinkPayload }
  | { valid: false; reason: 'secret_missing' | 'malformed' | 'invalid_signature' | 'expired' };

export function verifyApprovalToken(
  token: string,
  explicitSecret?: string,
): VerifyApprovalResult {
  const secret = explicitSecret ?? getApprovalSecret();
  if (!secret) {
    return { valid: false, reason: 'secret_missing' };
  }

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'malformed' };
  }

  const [encoded, providedSig] = parts;
  const expectedSig = sign(encoded, secret);

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, reason: 'invalid_signature' };
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as ApprovalLinkPayload;
    if (
      !parsed ||
      typeof parsed.estimateRef !== 'string' ||
      typeof parsed.title !== 'string' ||
      typeof parsed.amountMinor !== 'number' ||
      !Number.isInteger(parsed.amountMinor) ||
      parsed.amountMinor < 0 ||
      typeof parsed.exp !== 'number'
    ) {
      return { valid: false, reason: 'malformed' };
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return { valid: false, reason: 'expired' };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, reason: 'malformed' };
  }
}
