import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, LayoutGrid } from 'lucide-react';
import '@/components/scopeledger/tokens.css';
import { EstimatesWorkspace } from '@/components/scopeledger/estimates-workspace';

export const metadata: Metadata = {
  title: 'Account Estimates',
  description: 'Account-scoped minor-unit Estimates ledger and lifecycle management.',
};

interface AccountEstimatesPageProps {
  params: Promise<{
    accountId: string;
  }>;
}

export default async function AccountEstimatesPage({ params }: AccountEstimatesPageProps) {
  const { accountId } = await params;

  return (
    <div className="sl-scope min-h-screen w-full" data-sl-theme="dark">
      <header
        className="border-b"
        style={{ backgroundColor: 'var(--sl-bg-subtle)', borderColor: 'var(--sl-border)' }}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href={`/accounts/${accountId}`}
              className="sl-focus inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-opacity hover:opacity-85"
              style={{
                backgroundColor: 'var(--sl-surface)',
                borderColor: 'var(--sl-border-strong)',
                color: 'var(--sl-text-secondary)',
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Account</span>
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold" style={{ color: 'var(--sl-text)' }}>
                Estimates Workspace
              </h1>
              <p className="sl-mono truncate text-[11px]" style={{ color: 'var(--sl-text-muted)' }}>
                Account: {accountId}
              </p>
            </div>
          </div>

          <Link
            href="/scopeledger"
            className="sl-focus inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-85"
            style={{
              backgroundColor: 'var(--sl-accent-soft)',
              borderColor: 'var(--sl-accent-border)',
              color: 'var(--sl-accent)',
            }}
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            <span>ScopeLedger OS</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <EstimatesWorkspace accountId={accountId} locale="en" />
      </main>
    </div>
  );
}
