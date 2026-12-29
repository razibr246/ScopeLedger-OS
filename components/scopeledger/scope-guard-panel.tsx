'use client';

import { useState } from 'react';
import {
  FilePlus2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  HelpCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  evaluateScopeGuardClient,
  formatMinorUnits,
  type ScopeGuardResult,
} from './domain-helpers';
import { getCopy, type Locale } from './i18n';

interface ScopeGuardPanelProps {
  locale: Locale;
  onDraftChangeOrder?: (result: ScopeGuardResult, requestText: string) => void;
}

const PRESETS = [
  {
    label: 'Out-of-scope: Native iOS + WhatsApp bot',
    text: 'Can we also include a native iOS mobile app and a WhatsApp bot bridge for client approvals in Phase 1?',
  },
  {
    label: 'In-scope: RLS tenant isolation',
    text: 'Please ensure every tenant table enforces FORCE ROW LEVEL SECURITY with fail-closed session context.',
  },
  {
    label: 'Ambiguous: Custom BI export',
    text: 'Add a quarterly executive narrative slide export for board meetings.',
  },
];

export function ScopeGuardPanel({ locale, onDraftChangeOrder }: ScopeGuardPanelProps) {
  const t = getCopy(locale);
  const [requestText, setRequestText] = useState(PRESETS[0].text);
  const [result, setResult] = useState<ScopeGuardResult>(() =>
    evaluateScopeGuardClient(PRESETS[0].text)
  );
  const [coDrafted, setCoDrafted] = useState(false);

  const handleAnalyze = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (requestText.trim().length < 5) {
      toast.error('Enter a client request of at least 5 characters.');
      return;
    }
    const next = evaluateScopeGuardClient(requestText);
    setResult(next);
    setCoDrafted(false);
    toast.success(`Scope Guard verdict: ${next.verdict}`);
  };

  const handleDraftCo = () => {
    onDraftChangeOrder?.(result, requestText);
    setCoDrafted(true);
    toast.success('Change Order draft added to Account Estimates.');
  };

  const badgeClass =
    result.verdict === 'IN_SCOPE'
      ? 'sl-pill-pass'
      : result.verdict === 'OUT_OF_SCOPE'
        ? 'sl-pill-fail'
        : 'sl-pill-partial';

  const VerdictIcon =
    result.verdict === 'IN_SCOPE'
      ? ShieldCheck
      : result.verdict === 'OUT_OF_SCOPE'
        ? ShieldAlert
        : HelpCircle;

  return (
    <section
      aria-label={t.scopeGuardTitle}
      className="sl-card min-w-0 rounded-2xl p-4 sm:p-6"
    >
      <div
        className="flex flex-wrap items-start justify-between gap-3 border-b pb-4"
        style={{ borderColor: 'var(--sl-border)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--sl-accent)' }} aria-hidden="true" />
            <h2
              className={`text-base font-semibold tracking-tight ${locale === 'bn' ? 'sl-bangla' : ''}`}
              style={{ color: 'var(--sl-text)' }}
            >
              {t.scopeGuardTitle}
            </h2>
          </div>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
            {t.scopeGuardSubtitle}
          </p>
        </div>

        <span className="sl-mono rounded-full px-2.5 py-1 text-[11px] font-medium" style={{ backgroundColor: 'var(--sl-surface-muted)', color: 'var(--sl-text-secondary)', border: '1px solid var(--sl-border)' }}>
          &lt;untrusted_client_input&gt; delimited
        </span>
      </div>

      {/* Presets */}
      <div className="mt-4 flex flex-wrap gap-2">
        {PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => {
              setRequestText(preset.text);
              setResult(evaluateScopeGuardClient(preset.text));
              setCoDrafted(false);
            }}
            className="sl-focus rounded-full border px-3 py-1 text-[11px] font-medium transition-opacity hover:opacity-85"
            style={{
              backgroundColor: 'var(--sl-bg-subtle)',
              borderColor: 'var(--sl-border-strong)',
              color: 'var(--sl-text-secondary)',
            }}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Input Form */}
      <form onSubmit={handleAnalyze} className="mt-3 space-y-3">
        <div>
          <label htmlFor="scope-guard-input" className="block text-xs font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
            Incoming Client Request
          </label>
          <textarea
            id="scope-guard-input"
            rows={3}
            value={requestText}
            onChange={(e) => setRequestText(e.target.value)}
            placeholder="Paste client Slack/email request to compare against signed SOW clauses..."
            className="sl-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
          />
        </div>
        <button
          type="submit"
          className="sl-focus inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
          style={{
            backgroundColor: 'var(--sl-accent)',
            color: 'var(--sl-accent-ink)',
          }}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.checkScope}</span>
        </button>
      </form>

      {/* Result Card */}
      <div
        className="mt-5 rounded-xl border p-4"
        style={{ backgroundColor: 'var(--sl-bg-subtle)', borderColor: 'var(--sl-border-strong)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badgeClass}`}>
              <VerdictIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {result.verdict.replace(/_/g, ' ')}
            </span>
            <span className="sl-mono text-xs" style={{ color: 'var(--sl-text-muted)' }}>
              Confidence: {(result.confidence * 100).toFixed(0)}%
            </span>
          </div>

          {result.verdict !== 'IN_SCOPE' && (
            <button
              type="button"
              onClick={handleDraftCo}
              className="sl-focus inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--sl-accent-soft)',
                borderColor: 'var(--sl-accent-border)',
                color: 'var(--sl-accent)',
              }}
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{coDrafted ? 'Change Order Drafted' : t.draftChangeOrder}</span>
            </button>
          )}
        </div>

        <p className="mt-2.5 text-xs leading-relaxed" style={{ color: 'var(--sl-text-secondary)' }}>
          {result.rationale}
        </p>

        <div
          className="mt-3 rounded-lg border p-3"
          style={{ backgroundColor: 'var(--sl-surface)', borderColor: 'var(--sl-border)' }}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--sl-text-muted)' }}>
            Cited Verbatim Clause — {result.matchedClauseRef}
          </div>
          <blockquote className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--sl-text)' }}>
            &ldquo;{result.matchedClauseText}&rdquo;
          </blockquote>
        </div>

        {result.suggestedAmountMinor > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
            <span>
              Est. effort:{' '}
              <span className="sl-mono font-semibold" style={{ color: 'var(--sl-text)' }}>
                {result.suggestedHours} hrs
              </span>
            </span>
            <span>
              Suggested CO value:{' '}
              <span className="sl-mono font-semibold" style={{ color: 'var(--sl-text)' }}>
                {formatMinorUnits(result.suggestedAmountMinor, result.currency)}
              </span>
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
