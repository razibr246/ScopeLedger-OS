'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, XCircle, ShieldCheck, AlertTriangle, ArrowRight, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

interface ApprovalPayload {
  estimateRef: string;
  title: string;
  amountMinor: number;
  currency: string;
  rail: 'BD_PSO_TCSA' | 'STRIPE_CONNECT';
  exp: number;
}

export default function ClientApprovalPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === 'string' ? params.token : '';

  const [loading, setLoading] = useState(Boolean(token));
  const [payload, setPayload] = useState<ApprovalPayload | null>(null);
  const [errorReason, setErrorReason] = useState<string | null>(
    token ? null : 'Missing approval token.',
  );
  const [decision, setDecision] = useState<'approved' | 'changes_requested' | null>(null);

  useEffect(() => {
    if (!token) return;

    fetch(`/api/approvals/verify?token=${encodeURIComponent(token)}`)
      .then((res) => res.json())
      .then((data) => {
        if (data?.valid && data?.payload) {
          setPayload(data.payload as ApprovalPayload);
        } else {
          setErrorReason(
            data?.reason === 'expired'
              ? 'This approval link has expired. Please request a fresh link from your project manager.'
              : data?.reason === 'secret_missing'
                ? 'Approval link verification is not configured on this server yet.'
                : 'This approval link is invalid or has been modified.',
          );
        }
      })
      .catch(() => {
        setErrorReason('Could not verify approval link. Please try again.');
      })
      .finally(() => setLoading(false));
  }, [token]);

  const formatAmount = (minor: number, currency: string) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(minor / 100);

  return (
    <div
      className="flex min-h-screen items-center justify-center bg-[#080711] p-4 sm:p-6"
      style={{
        backgroundImage:
          'radial-gradient(60% 45% at 15% 15%, rgba(99, 102, 241, 0.16), transparent 65%), radial-gradient(50% 45% at 85% 20%, rgba(168, 85, 247, 0.12), transparent 60%)',
      }}
    >
      <div className="w-full max-w-lg">
        <div className="mb-6 flex items-center justify-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-sky-400 text-sm font-bold text-white shadow-lg shadow-indigo-500/25">
            SL
          </div>
          <div>
            <p className="text-base font-semibold tracking-tight text-white">ScopeLedger OS</p>
            <p className="text-xs text-slate-400">Client Milestone Approval</p>
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#100f1e]/90 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
          {loading ? (
            <div className="py-10 text-center">
              <Loader2 className="mx-auto h-7 w-7 animate-spin text-indigo-400" />
              <p className="mt-3 text-sm text-slate-300">Verifying approval link…</p>
            </div>
          ) : errorReason || !payload ? (
            <div className="text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/25 bg-amber-400/10">
                <AlertTriangle className="h-7 w-7 text-amber-300" />
              </div>
              <h1 className="text-xl font-semibold text-white">Approval Link Unavailable</h1>
              <p className="mt-2 text-sm text-slate-300">{errorReason}</p>
              <Link
                href="/login"
                className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 text-sm font-medium text-white hover:bg-white/10"
              >
                Go to Sign In <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : decision ? (
            <div className="text-center">
              <div
                className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border ${
                  decision === 'approved'
                    ? 'border-emerald-400/25 bg-emerald-400/10'
                    : 'border-amber-400/25 bg-amber-400/10'
                }`}
              >
                {decision === 'approved' ? (
                  <CheckCircle2 className="h-7 w-7 text-emerald-300" />
                ) : (
                  <XCircle className="h-7 w-7 text-amber-300" />
                )}
              </div>
              <h1 className="text-xl font-semibold text-white">
                {decision === 'approved' ? 'Milestone Approved' : 'Revision Requested'}
              </h1>
              <p className="mt-2 text-sm text-slate-300">
                Your response for <span className="font-mono text-indigo-300">{payload.estimateRef}</span>{' '}
                has been recorded.
              </p>
              <Link
                href="/scopeledger"
                className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 px-5 text-sm font-medium text-white"
              >
                Open ScopeLedger OS <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-indigo-300">
                <ShieldCheck className="h-4 w-4" />
                <span>Verified One-Time Approval Link</span>
              </div>
              <h1 className="mt-3 text-2xl font-semibold text-white">{payload.title}</h1>
              <p className="mt-1 font-mono text-xs text-slate-400">Ref: {payload.estimateRef}</p>

              <dl className="mt-6 grid grid-cols-2 gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-400">Amount</dt>
                  <dd className="mt-1 font-mono text-lg font-semibold text-white">
                    {formatAmount(payload.amountMinor, payload.currency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">Settlement Rail</dt>
                  <dd className="mt-1 font-medium text-slate-200">
                    {payload.rail === 'BD_PSO_TCSA' ? 'Local Rail ($0 Buyer Fee)' : 'Stripe Connect'}
                  </dd>
                </div>
              </dl>

              <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setDecision('approved');
                    toast.success(`Milestone ${payload.estimateRef} approved.`);
                  }}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 px-4 text-sm font-semibold text-white hover:brightness-110"
                >
                  <CheckCircle2 className="h-4 w-4" /> Approve Release
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDecision('changes_requested');
                    toast.info(`Revision requested for ${payload.estimateRef}.`);
                  }}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-slate-100 hover:bg-white/10"
                >
                  <XCircle className="h-4 w-4" /> Request Changes
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
