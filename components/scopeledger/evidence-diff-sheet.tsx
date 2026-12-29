'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Scale,
  ShieldAlert,
  ShieldCheck,
  XCircle,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  evaluateReleasePolicyGate,
  formatMinorUnits,
  SEED_CRITERIA,
  type CriterionEvidence,
  type VerdictValue,
} from './domain-helpers';
import { getCopy, type Locale } from './i18n';

interface EvidenceDiffSheetProps {
  locale: Locale;
  milestoneAmountMinor: number;
  milestoneTitle: string;
  onApproved?: (summary: { weightedScore: number; acknowledgedIds: string[]; mode: 'release' | 'override' | 'dispute' }) => void;
}

export function EvidenceDiffSheet({
  locale,
  milestoneAmountMinor,
  milestoneTitle,
  onApproved,
}: EvidenceDiffSheetProps) {
  const t = getCopy(locale);
  const [criteria, setCriteria] = useState<CriterionEvidence[]>(SEED_CRITERIA);
  const [expandedQuotes, setExpandedQuotes] = useState<Record<string, boolean>>({
    'AC-003': true,
  });
  const [acknowledged, setAcknowledged] = useState<Record<string, boolean>>({});
  const [actionPanel, setActionPanel] = useState<'none' | 'override' | 'dispute'>('none');
  const [reasonNote, setReasonNote] = useState('');
  const [decisionLog, setDecisionLog] = useState<string | null>(null);

  // Live deterministic policy gate evaluation (zero LLM calls)
  const gate = useMemo(() => evaluateReleasePolicyGate(criteria, 80), [criteria]);

  const unacknowledgedDiscrepancies = useMemo(
    () => gate.discrepancyIds.filter((id) => !acknowledged[id]),
    [gate.discrepancyIds, acknowledged]
  );

  const canClickRelease = gate.canRelease && unacknowledgedDiscrepancies.length === 0;

  const toggleExpand = (id: string) => {
    setExpandedQuotes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const setCriterionVerdict = (id: string, next: VerdictValue | null) => {
    setCriteria((prev) => prev.map((c) => (c.id === id ? { ...c, verdict: next } : c)));
    // Reset acknowledgment whenever verdict changes (strategic friction)
    setAcknowledged((prev) => ({ ...prev, [id]: false }));
    setDecisionLog(null);
  };

  const handleReset = () => {
    setCriteria(SEED_CRITERIA);
    setAcknowledged({});
    setActionPanel('none');
    setReasonNote('');
    setDecisionLog(null);
    toast.info('Reset evidence sheet to sandbox baseline.');
  };

  const handleRelease = () => {
    if (!canClickRelease) return;
    const msg = `Released ${formatMinorUnits(milestoneAmountMinor, 'USD')} — deterministic score ${gate.weightedScore.toFixed(1)}% (acknowledged: ${gate.discrepancyIds.length ? gate.discrepancyIds.join(', ') : 'none'}).`;
    setDecisionLog(msg);
    setActionPanel('none');
    toast.success('Milestone release recorded (SANDBOX).');
    onApproved?.({
      weightedScore: gate.weightedScore,
      acknowledgedIds: gate.discrepancyIds,
      mode: 'release',
    });
  };

  const handleOverrideOrDispute = (mode: 'override' | 'dispute') => {
    if (reasonNote.trim().length < 10) {
      toast.error('Please enter at least 10 characters explaining the decision.');
      return;
    }
    const label = mode === 'override' ? 'Manual Override' : 'Dispute Hold';
    const msg = `${label} logged with audit reason: "${reasonNote.trim()}" (Policy Gate score ${gate.weightedScore.toFixed(1)}%).`;
    setDecisionLog(msg);
    setActionPanel('none');
    setReasonNote('');
    toast.warning(`${label} recorded (SANDBOX).`);
    onApproved?.({
      weightedScore: gate.weightedScore,
      acknowledgedIds: gate.discrepancyIds,
      mode,
    });
  };

  const handleCancel = () => {
    setActionPanel('none');
    setReasonNote('');
    setDecisionLog('Review cancelled — funds remain safely in HELD escrow state.');
    toast.info('Review cancelled; escrow state unchanged.');
  };

  return (
    <section
      aria-label={t.evidenceSheetTitle}
      className="sl-card min-w-0 rounded-2xl p-4 sm:p-6"
    >
      {/* Header */}
      <div
        className="flex flex-wrap items-start justify-between gap-4 border-b pb-4"
        style={{ borderColor: 'var(--sl-border)' }}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Scale className="h-4 w-4 shrink-0" style={{ color: 'var(--sl-accent)' }} aria-hidden="true" />
            <h2
              className={`text-base font-semibold tracking-tight ${locale === 'bn' ? 'sl-bangla' : ''}`}
              style={{ color: 'var(--sl-text)' }}
            >
              {t.evidenceSheetTitle}
            </h2>
            <span className={gate.canRelease ? 'sl-pill-pass rounded-full px-2.5 py-0.5 text-[11px] font-semibold' : 'sl-pill-fail rounded-full px-2.5 py-0.5 text-[11px] font-semibold'}>
              {gate.canRelease ? 'GATE PASS' : 'GATE BLOCKED'}
            </span>
          </div>
          <p className="mt-1 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
            {t.evidenceSheetSubtitle} · <span className="font-medium" style={{ color: 'var(--sl-text-secondary)' }}>{milestoneTitle}</span> ({formatMinorUnits(milestoneAmountMinor, 'USD')})
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--sl-text-muted)' }}>
              Weighted Score
            </div>
            <div
              className="sl-mono text-xl font-bold"
              style={{ color: gate.canRelease ? 'var(--sl-pass-fg)' : 'var(--sl-fail-fg)' }}
            >
              {gate.weightedScore.toFixed(1)}%
              <span className="ml-1 text-xs font-normal" style={{ color: 'var(--sl-text-muted)' }}>
                / {gate.threshold}%
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset evidence verdicts to default sandbox values"
            className="sl-focus inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-opacity hover:opacity-80"
            style={{
              backgroundColor: 'var(--sl-surface)',
              borderColor: 'var(--sl-border-strong)',
              color: 'var(--sl-text-secondary)',
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Deterministic Gate Explanation Banner */}
      {gate.reasons.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 rounded-xl border px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--sl-fail-bg)',
            borderColor: 'var(--sl-fail-border)',
            color: 'var(--sl-fail-fg)',
          }}
        >
          <div className="flex items-center gap-2 font-semibold">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Fail-closed policy gate blocked automatic release:</span>
          </div>
          <ul className="mt-1 list-disc space-y-0.5 pl-6">
            {gate.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Criteria List */}
      <div className="mt-4 space-y-3">
        {criteria.map((c) => {
          const isExpanded = !!expandedQuotes[c.id];
          const isDiscrepancy = c.verdict !== 'PASS';
          const pillClass =
            c.verdict === 'PASS'
              ? 'sl-pill-pass'
              : c.verdict === 'PARTIAL'
                ? 'sl-pill-partial'
                : 'sl-pill-fail';
          const label = c.verdict ?? 'MISSING';

          return (
            <div
              key={c.id}
              className="rounded-xl border p-3.5 transition-colors"
              style={{
                backgroundColor: 'var(--sl-bg-subtle)',
                borderColor: isDiscrepancy ? 'var(--sl-partial-border)' : 'var(--sl-border)',
              }}
            >
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="sl-mono text-xs font-semibold" style={{ color: 'var(--sl-text-secondary)' }}>
                      {c.id}
                    </span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: 'var(--sl-surface)',
                        color: 'var(--sl-text)',
                        border: '1px solid var(--sl-border-strong)',
                      }}
                    >
                      {c.tier} ({c.tier === 'MUST' ? '2×' : '1×'})
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${pillClass}`}>
                      {label}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-medium" style={{ color: 'var(--sl-text)' }}>
                    {c.title}
                  </h3>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
                    {c.sowClauseRef} · <span className="sl-mono break-all">{c.artifactRef}</span>
                  </p>
                </div>

                {/* Live Policy Gate Verdict Simulator */}
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <label htmlFor={`verdict-${c.id}`} className="sr-only">
                    Verdict for {c.id}: {c.title}
                  </label>
                  <select
                    id={`verdict-${c.id}`}
                    aria-label={`Verdict for ${c.id}: ${c.title}`}
                    value={c.verdict ?? 'MISSING'}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCriterionVerdict(c.id, val === 'MISSING' ? null : (val as VerdictValue));
                    }}
                    className="sl-input rounded-lg px-2 py-1 text-xs font-medium"
                  >
                    <option value="PASS">PASS (1.0)</option>
                    <option value="PARTIAL">PARTIAL (0.5)</option>
                    <option value="FAIL">FAIL (0.0)</option>
                    <option value="MISSING">MISSING (fail-closed 0.0)</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => toggleExpand(c.id)}
                    aria-expanded={isExpanded}
                    aria-label={`${isExpanded ? 'Collapse' : 'Expand'} verbatim quotes for ${c.id}`}
                    className="sl-focus inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--sl-surface)',
                      borderColor: 'var(--sl-border-strong)',
                      color: 'var(--sl-text-secondary)',
                    }}
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Quotes</span>
                    {isExpanded ? <ChevronUp className="h-3 w-3" aria-hidden="true" /> : <ChevronDown className="h-3 w-3" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div
                  className="mt-3 grid grid-cols-1 gap-3 border-t pt-3 md:grid-cols-2"
                  style={{ borderColor: 'var(--sl-border)' }}
                >
                  <div
                    className="rounded-lg border p-3"
                    style={{ backgroundColor: 'var(--sl-surface)', borderColor: 'var(--sl-border)' }}
                  >
                    <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--sl-text-muted)' }}>
                      Verbatim SOW Clause ({c.sowClauseRef})
                    </div>
                    <blockquote className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--sl-text-secondary)' }}>
                      &ldquo;{c.sowVerbatimQuote}&rdquo;
                    </blockquote>
                  </div>
                  <div
                    className="rounded-lg border p-3"
                    style={{ backgroundColor: 'var(--sl-surface)', borderColor: 'var(--sl-border)' }}
                  >
                    <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--sl-text-muted)' }}>
                      Deliverable Evidence Diff
                    </div>
                    <blockquote className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--sl-text-secondary)' }}>
                      &ldquo;{c.deliverableQuote}&rdquo;
                    </blockquote>
                  </div>
                </div>
              )}

              {/* Mandatory Discrepancy Acknowledgment Checkbox */}
              {isDiscrepancy && (
                <div
                  className="mt-3 flex items-start gap-2.5 rounded-lg border px-3 py-2"
                  style={{
                    backgroundColor: 'var(--sl-partial-bg)',
                    borderColor: 'var(--sl-partial-border)',
                  }}
                >
                  <input
                    id={`ack-${c.id}`}
                    type="checkbox"
                    checked={!!acknowledged[c.id]}
                    onChange={(e) =>
                      setAcknowledged((prev) => ({ ...prev, [c.id]: e.target.checked }))
                    }
                    className="sl-focus mt-0.5 h-4 w-4 shrink-0 rounded"
                  />
                  <label
                    htmlFor={`ack-${c.id}`}
                    className="cursor-pointer text-xs font-medium leading-snug"
                    style={{ color: 'var(--sl-partial-fg)' }}
                  >
                    I acknowledge the {label} discrepancy on <span className="sl-mono font-semibold">{c.id}</span>
                    {c.discrepancyNote ? ` — ${c.discrepancyNote}` : ' after inspecting the verbatim quotes above.'}
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Override / Dispute Note Drawer */}
      {actionPanel !== 'none' && (
        <div
          className="mt-4 rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--sl-bg-subtle)',
            borderColor: 'var(--sl-border-strong)',
          }}
        >
          <label
            htmlFor="hitl-reason-note"
            className="block text-xs font-semibold"
            style={{ color: 'var(--sl-text)' }}
          >
            {actionPanel === 'override'
              ? 'Manual Override Justification (required, min 10 chars)'
              : 'Dispute Hold Summary (required, min 10 chars)'}
          </label>
          <textarea
            id="hitl-reason-note"
            rows={2}
            value={reasonNote}
            onChange={(e) => setReasonNote(e.target.value)}
            placeholder="Document exact contractual or QA justification for the immutable audit log..."
            className="sl-input mt-1.5 w-full rounded-lg px-3 py-2 text-xs"
          />
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleOverrideOrDispute(actionPanel)}
              className="sl-focus rounded-lg px-3 py-1.5 text-xs font-semibold"
              style={{
                backgroundColor: actionPanel === 'override' ? 'var(--sl-partial-fg)' : 'var(--sl-fail-fg)',
                color: '#0b0f19',
              }}
            >
              {actionPanel === 'override' ? 'Confirm Override' : 'Confirm Dispute Hold'}
            </button>
            <button
              type="button"
              onClick={() => {
                setActionPanel('none');
                setReasonNote('');
              }}
              className="sl-focus rounded-lg border px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--sl-surface)',
                borderColor: 'var(--sl-border-strong)',
                color: 'var(--sl-text-secondary)',
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Decision Log Confirmation */}
      {decisionLog && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium"
          style={{
            backgroundColor: 'var(--sl-info-bg)',
            borderColor: 'var(--sl-info-border)',
            color: 'var(--sl-info-fg)',
          }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{decisionLog}</span>
        </div>
      )}

      {/* Always-Reachable Action Footer */}
      <div
        className="mt-5 flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between"
        style={{ borderColor: 'var(--sl-border)' }}
      >
        <div className="text-xs" style={{ color: 'var(--sl-text-muted)' }}>
          {unacknowledgedDiscrepancies.length > 0 ? (
            <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--sl-partial-fg)' }}>
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {t.ackRequired} ({unacknowledgedDiscrepancies.join(', ')})
            </span>
          ) : gate.canRelease ? (
            <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--sl-pass-fg)' }}>
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Deterministic gate satisfied &amp; all discrepancies acknowledged.
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--sl-fail-fg)' }}>
              <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Release disabled by deterministic policy gate.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCancel}
            className="sl-focus rounded-lg border px-3 py-2 text-xs font-medium transition-opacity hover:opacity-85"
            style={{
              backgroundColor: 'var(--sl-surface)',
              borderColor: 'var(--sl-border-strong)',
              color: 'var(--sl-text-secondary)',
            }}
          >
            {t.cancel}
          </button>
          <button
            type="button"
            onClick={() => setActionPanel('override')}
            className="sl-focus rounded-lg border px-3 py-2 text-xs font-medium transition-opacity hover:opacity-85"
            style={{
              backgroundColor: 'var(--sl-partial-bg)',
              borderColor: 'var(--sl-partial-border)',
              color: 'var(--sl-partial-fg)',
            }}
          >
            {t.override}
          </button>
          <button
            type="button"
            onClick={() => setActionPanel('dispute')}
            className="sl-focus rounded-lg border px-3 py-2 text-xs font-medium transition-opacity hover:opacity-85"
            style={{
              backgroundColor: 'var(--sl-fail-bg)',
              borderColor: 'var(--sl-fail-border)',
              color: 'var(--sl-fail-fg)',
            }}
          >
            {t.dispute}
          </button>
          <button
            type="button"
            disabled={!canClickRelease}
            onClick={handleRelease}
            className="sl-focus inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-45"
            style={{
              backgroundColor: 'var(--sl-accent)',
              color: 'var(--sl-accent-ink)',
            }}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.releaseFunds}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
