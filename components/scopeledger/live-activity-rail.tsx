'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronUp,
  Lock,
  ShieldCheck,
  AlertTriangle,
  Activity,
  RotateCcw,
} from 'lucide-react';
import { type AgentStepUI } from './domain-helpers';
import { getCopy, type Locale } from './i18n';

interface LiveActivityRailProps {
  steps: AgentStepUI[];
  locale: Locale;
  onReplay?: () => void;
}

const AGENT_LABELS: Record<AgentStepUI['agent'], string> = {
  supervisor: 'Supervisor',
  scope_auditor: 'Scope Auditor',
  verifier: 'Verifier',
  policy_gate: 'Policy Gate',
  compliance: 'Compliance',
};

export function LiveActivityRail({ steps, locale, onReplay }: LiveActivityRailProps) {
  const t = getCopy(locale);
  const [expandedId, setExpandedId] = useState<string | null>(steps[2]?.id ?? null);

  return (
    <section
      aria-label={t.activityRailTitle}
      className="sl-card min-w-0 rounded-2xl p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3.5" style={{ borderColor: 'var(--sl-border)' }}>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 shrink-0" style={{ color: 'var(--sl-accent)' }} aria-hidden="true" />
            <h2
              className={`text-sm font-semibold tracking-tight ${locale === 'bn' ? 'sl-bangla' : ''}`}
              style={{ color: 'var(--sl-text)' }}
            >
              {t.activityRailTitle}
            </h2>
          </div>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
            {t.activityRailSubtitle}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--sl-surface-muted)',
              color: 'var(--sl-text-secondary)',
              border: '1px solid var(--sl-border)',
            }}
          >
            <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{t.noCotNotice}</span>
          </span>

          {onReplay && (
            <button
              type="button"
              onClick={onReplay}
              aria-label="Replay structured verification trace"
              className="sl-focus inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-opacity hover:opacity-85"
              style={{
                backgroundColor: 'var(--sl-surface)',
                borderColor: 'var(--sl-border-strong)',
                color: 'var(--sl-text-secondary)',
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <ol className="mt-4 space-y-2.5" aria-label="Agent execution steps">
        {steps.map((step) => {
          const isExpanded = expandedId === step.id;
          const badgeClass =
            step.status === 'completed'
              ? 'sl-pill-pass'
              : step.status === 'warning'
                ? 'sl-pill-partial'
                : step.status === 'blocked'
                  ? 'sl-pill-fail'
                  : 'sl-pill-info';

          const StatusIcon =
            step.status === 'completed'
              ? CheckCircle2
              : step.status === 'warning'
                ? AlertTriangle
                : step.status === 'blocked'
                  ? AlertTriangle
                  : ShieldCheck;

          return (
            <li
              key={step.id}
              className="rounded-xl border transition-colors"
              style={{
                backgroundColor: 'var(--sl-bg-subtle)',
                borderColor: isExpanded ? 'var(--sl-border-strong)' : 'var(--sl-border)',
              }}
            >
              <button
                type="button"
                aria-expanded={isExpanded}
                aria-label={`Toggle details for step ${step.order}: ${step.title}`}
                onClick={() => setExpandedId(isExpanded ? null : step.id)}
                className="sl-focus flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2.5 text-left"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${badgeClass}`}
                    aria-hidden="true"
                  >
                    <StatusIcon className="h-3 w-3" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="sl-mono text-[11px] font-medium" style={{ color: 'var(--sl-text-muted)' }}>
                        #{step.order}
                      </span>
                      <span className="text-xs font-semibold" style={{ color: 'var(--sl-text)' }}>
                        {step.title}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--sl-text-muted)' }}>
                      <span
                        className="rounded px-1.5 py-0.5 font-medium"
                        style={{
                          backgroundColor: 'var(--sl-surface)',
                          color: 'var(--sl-text-secondary)',
                          border: '1px solid var(--sl-border)',
                        }}
                      >
                        {AGENT_LABELS[step.agent]}
                      </span>
                      <span className="sl-mono inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {step.durationMs}ms
                      </span>
                    </div>
                  </div>
                </div>
                <span className="mt-1 shrink-0" style={{ color: 'var(--sl-text-muted)' }} aria-hidden="true">
                  {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </span>
              </button>

              {isExpanded && (
                <div
                  className="border-t px-3 pb-3 pt-2.5 text-xs"
                  style={{ borderColor: 'var(--sl-border)', color: 'var(--sl-text-secondary)' }}
                >
                  <p className="leading-relaxed">{step.summary}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]" style={{ color: 'var(--sl-text-muted)' }}>
                    <span className="sl-mono">{step.timestamp}</span>
                    {step.evidenceRef && (
                      <span className="sl-mono break-all">ref: {step.evidenceRef}</span>
                    )}
                    {step.hashPreview && (
                      <span className="sl-mono">sha256: {step.hashPreview}</span>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
