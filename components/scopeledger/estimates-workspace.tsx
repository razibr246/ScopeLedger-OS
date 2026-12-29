'use client';

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FilePlus2,
  Lock,
  Plus,
  Search,
  Send,
  XCircle,
  KeyRound,
  MinusCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  calculateEstimateTotals,
  formatMinorUnits,
  generateIdempotencyKey,
  getAllowedEstimateTransitions,
  SEED_ESTIMATES,
  type CurrencyCode,
  type EstimateLineItemUI,
  type EstimateStatus,
  type EstimateUI,
} from './domain-helpers';
import { getCopy, type Locale } from './i18n';

interface EstimatesWorkspaceProps {
  accountId: string;
  locale?: Locale;
  externalEstimates?: EstimateUI[];
  onEstimatesChange?: (next: EstimateUI[]) => void;
}

const STATUS_FILTERS: Array<EstimateStatus | 'all'> = ['all', 'draft', 'sent', 'accepted', 'rejected'];

function statusPillClass(status: EstimateStatus): string {
  switch (status) {
    case 'accepted':
      return 'sl-pill-pass';
    case 'sent':
      return 'sl-pill-info';
    case 'rejected':
      return 'sl-pill-fail';
    case 'draft':
    default:
      return 'sl-pill-partial';
  }
}

export function EstimatesWorkspace({
  accountId,
  locale = 'en',
  externalEstimates,
  onEstimatesChange,
}: EstimatesWorkspaceProps) {
  const t = getCopy(locale);
  const [internalEstimates, setInternalEstimates] = useState<EstimateUI[]>(() =>
    SEED_ESTIMATES.map((e) => ({ ...e, accountId }))
  );

  const estimates = externalEstimates ?? internalEstimates;
  const setEstimates = (updater: EstimateUI[] | ((prev: EstimateUI[]) => EstimateUI[])) => {
    const next = typeof updater === 'function' ? updater(estimates) : updater;
    if (onEstimatesChange) {
      onEstimatesChange(next);
    } else {
      setInternalEstimates(next);
    }
  };

  const [statusFilter, setStatusFilter] = useState<EstimateStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(estimates[0]?.id ?? '');
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Create draft form state
  const [draftTitle, setDraftTitle] = useState('');
  const [draftProjectId, setDraftProjectId] = useState('');
  const [draftCurrency, setDraftCurrency] = useState<CurrencyCode>('USD');
  const [draftDesc, setDraftDesc] = useState('');
  const [draftQty, setDraftQty] = useState('1');
  const [draftUnitPrice, setDraftUnitPrice] = useState('1500.00');
  const [draftTaxPct, setDraftTaxPct] = useState('0');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey('est'));
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Inline line-item editor state for selected draft
  const [newLineDesc, setNewLineDesc] = useState('');
  const [newLineQty, setNewLineQty] = useState('1');
  const [newLinePrice, setNewLinePrice] = useState('500.00');
  const [newLineTax, setNewLineTax] = useState('0');

  const filteredEstimates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return estimates.filter((e) => {
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.reference.toLowerCase().includes(q) ||
        e.idempotencyKey.toLowerCase().includes(q)
      );
    });
  }, [estimates, statusFilter, searchQuery]);

  const selected = useMemo(
    () => estimates.find((e) => e.id === selectedId) ?? filteredEstimates[0] ?? null,
    [estimates, selectedId, filteredEstimates]
  );

  const handleTransition = (estimateId: string, nextStatus: EstimateStatus) => {
    const target = estimates.find((e) => e.id === estimateId);
    if (!target) return;
    const allowed = getAllowedEstimateTransitions(target.status);
    if (!allowed.includes(nextStatus)) {
      toast.error(`Invalid lifecycle transition: ${target.status} → ${nextStatus}`);
      return;
    }
    setEstimates((prev) =>
      prev.map((e) =>
        e.id === estimateId
          ? { ...e, status: nextStatus, updatedAt: new Date().toISOString().slice(0, 10) }
          : e
      )
    );
    toast.success(`${target.reference} moved to ${nextStatus}.`);
  };

  const handleCreateDraft = (ev: React.FormEvent) => {
    ev.preventDefault();
    const errors: Record<string, string> = {};
    if (draftTitle.trim().length < 3) errors.title = 'Enter a title of at least 3 characters.';
    if (draftDesc.trim().length < 3) errors.desc = 'Describe the first line item.';
    const qty = Number(draftQty);
    if (!Number.isInteger(qty) || qty < 1) errors.qty = 'Quantity must be a positive integer.';
    const priceFloat = Number(draftUnitPrice);
    if (!Number.isFinite(priceFloat) || priceFloat < 0)
      errors.price = 'Unit price must be a non-negative amount.';
    const taxFloat = Number(draftTaxPct);
    if (!Number.isFinite(taxFloat) || taxFloat < 0 || taxFloat > 100)
      errors.tax = 'Tax must be between 0% and 100%.';

    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const unitPriceMinor = Math.round(priceFloat * 100);
    const taxRateBps = Math.round(taxFloat * 100);
    const nextNum = 41 + estimates.length + 1;
    const created: EstimateUI = {
      id: `est-${Date.now()}`,
      accountId,
      projectId: draftProjectId.trim() || null,
      reference: `EST-2026-00${nextNum}`,
      title: draftTitle.trim(),
      currency: draftCurrency,
      status: 'draft',
      idempotencyKey,
      createdAt: new Date().toISOString().slice(0, 10),
      updatedAt: new Date().toISOString().slice(0, 10),
      items: [
        {
          id: `li-${Date.now()}`,
          description: draftDesc.trim(),
          quantity: qty,
          unitPriceMinor,
          taxRateBps,
        },
      ],
    };

    setEstimates((prev) => [created, ...prev]);
    setSelectedId(created.id);
    setShowCreateForm(false);
    setDraftTitle('');
    setDraftProjectId('');
    setDraftDesc('');
    setDraftQty('1');
    setDraftUnitPrice('1500.00');
    setDraftTaxPct('0');
    setIdempotencyKey(generateIdempotencyKey('est'));
    setFormErrors({});
    toast.success(`Draft ${created.reference} created with idempotency key.`);
  };

  const handleAddLineItem = (estimateId: string) => {
    const desc = newLineDesc.trim();
    const qty = Math.trunc(Number(newLineQty));
    const unitPriceMinor = Math.round(Number(newLinePrice) * 100);
    const taxRateBps = Math.round(Number(newLineTax) * 100);

    if (desc.length < 2) {
      toast.error('Line item description is required.');
      return;
    }
    if (!Number.isFinite(qty) || qty < 1 || !Number.isFinite(unitPriceMinor) || unitPriceMinor < 0) {
      toast.error('Enter valid quantity and unit price.');
      return;
    }

    const newItem: EstimateLineItemUI = {
      id: `li-${Date.now()}`,
      description: desc,
      quantity: qty,
      unitPriceMinor,
      taxRateBps: Number.isFinite(taxRateBps) ? Math.max(0, Math.min(10000, taxRateBps)) : 0,
    };

    setEstimates((prev) =>
      prev.map((e) =>
        e.id === estimateId
          ? { ...e, items: [...e.items, newItem], updatedAt: new Date().toISOString().slice(0, 10) }
          : e
      )
    );
    setNewLineDesc('');
    setNewLineQty('1');
    setNewLinePrice('500.00');
    setNewLineTax('0');
    toast.success('Line item added (minor-unit arithmetic updated).');
  };

  const handleRemoveLineItemFromDraft = (estimateId: string, itemId: string) => {
    setEstimates((prev) =>
      prev.map((e) => {
        if (e.id !== estimateId || e.status !== 'draft') return e;
        if (e.items.length <= 1) {
          toast.error('Draft estimates require at least one line item.');
          return e;
        }
        return {
          ...e,
          items: e.items.filter((i) => i.id !== itemId),
          updatedAt: new Date().toISOString().slice(0, 10),
        };
      })
    );
  };

  return (
    <section
      aria-label={t.estimatesTitle}
      className="sl-card min-w-0 rounded-2xl p-4 sm:p-6"
    >
      {/* Header */}
      <div
        className="flex flex-wrap items-start justify-between gap-3 border-b pb-4"
        style={{ borderColor: 'var(--sl-border)' }}
      >
        <div className="min-w-0">
          <h2
            className={`text-base font-semibold tracking-tight ${locale === 'bn' ? 'sl-bangla' : ''}`}
            style={{ color: 'var(--sl-text)' }}
          >
            {t.estimatesTitle}
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
            {t.estimatesSubtitle} · Account:{' '}
            <span className="sl-mono break-all">{accountId.slice(0, 8)}…</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--sl-surface-muted)',
              color: 'var(--sl-text-secondary)',
              border: '1px solid var(--sl-border)',
            }}
          >
            <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{t.noDeleteRule}</span>
          </span>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="sl-focus inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--sl-accent)',
              color: 'var(--sl-accent-ink)',
            }}
          >
            <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showCreateForm ? 'Close Form' : t.createDraft}</span>
          </button>
        </div>
      </div>

      {/* Create Draft Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateDraft}
          noValidate
          className="mt-4 rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--sl-bg-subtle)',
            borderColor: 'var(--sl-border-strong)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--sl-text)' }}>
              Create Draft Estimate
            </h3>
            <span className="sl-mono inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--sl-text-muted)' }}>
              <KeyRound className="h-3 w-3" aria-hidden="true" />
              Idempotency-Key: {idempotencyKey.slice(0, 22)}…
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="est-title" className="block text-xs font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
                Estimate Title *
              </label>
              <input
                id="est-title"
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="e.g. Phase 2 Compliance Automation"
                className="sl-input mt-1 w-full rounded-lg px-3 py-2 text-xs"
              />
              {formErrors.title && (
                <p className="mt-1 text-[11px]" style={{ color: 'var(--sl-fail-fg)' }}>
                  {formErrors.title}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="est-project" className="block text-xs font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
                Project ID (optional)
              </label>
              <input
                id="est-project"
                type="text"
                value={draftProjectId}
                onChange={(e) => setDraftProjectId(e.target.value)}
                placeholder="proj-fintech-01"
                className="sl-input sl-mono mt-1 w-full rounded-lg px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label htmlFor="est-currency" className="block text-xs font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
                Currency
              </label>
              <select
                id="est-currency"
                value={draftCurrency}
                onChange={(e) => setDraftCurrency(e.target.value as CurrencyCode)}
                className="sl-input mt-1 w-full rounded-lg px-3 py-2 text-xs"
              >
                <option value="USD">USD ($)</option>
                <option value="BDT">BDT (৳)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="est-line-desc" className="block text-xs font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
                Initial Line Item Description *
              </label>
              <input
                id="est-line-desc"
                type="text"
                value={draftDesc}
                onChange={(e) => setDraftDesc(e.target.value)}
                placeholder="Describe deliverable scope and unit basis"
                className="sl-input mt-1 w-full rounded-lg px-3 py-2 text-xs"
              />
              {formErrors.desc && (
                <p className="mt-1 text-[11px]" style={{ color: 'var(--sl-fail-fg)' }}>
                  {formErrors.desc}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="est-qty" className="block text-xs font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
                Quantity *
              </label>
              <input
                id="est-qty"
                type="number"
                min="1"
                step="1"
                value={draftQty}
                onChange={(e) => setDraftQty(e.target.value)}
                className="sl-input sl-mono mt-1 w-full rounded-lg px-3 py-2 text-xs"
              />
              {formErrors.qty && (
                <p className="mt-1 text-[11px]" style={{ color: 'var(--sl-fail-fg)' }}>
                  {formErrors.qty}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="est-unit-price" className="block text-xs font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
                Unit Price ({draftCurrency}) *
              </label>
              <input
                id="est-unit-price"
                type="number"
                min="0"
                step="0.01"
                value={draftUnitPrice}
                onChange={(e) => setDraftUnitPrice(e.target.value)}
                className="sl-input sl-mono mt-1 w-full rounded-lg px-3 py-2 text-xs"
              />
              {formErrors.price && (
                <p className="mt-1 text-[11px]" style={{ color: 'var(--sl-fail-fg)' }}>
                  {formErrors.price}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="est-tax" className="block text-xs font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
                Tax Rate (%)
              </label>
              <input
                id="est-tax"
                type="number"
                min="0"
                max="100"
                step="0.25"
                value={draftTaxPct}
                onChange={(e) => setDraftTaxPct(e.target.value)}
                className="sl-input sl-mono mt-1 w-full rounded-lg px-3 py-2 text-xs"
              />
              {formErrors.tax && (
                <p className="mt-1 text-[11px]" style={{ color: 'var(--sl-fail-fg)' }}>
                  {formErrors.tax}
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="sl-focus rounded-lg px-4 py-2 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--sl-accent)',
                color: 'var(--sl-accent-ink)',
              }}
            >
              Save Draft Estimate
            </button>
            <button
              type="button"
              onClick={() => setIdempotencyKey(generateIdempotencyKey('est'))}
              className="sl-focus rounded-lg border px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--sl-surface)',
                borderColor: 'var(--sl-border-strong)',
                color: 'var(--sl-text-secondary)',
              }}
            >
              Rotate Key
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search Bar */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter estimates by status">
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                aria-pressed={active}
                className="sl-focus rounded-full border px-3 py-1 text-xs font-medium capitalize transition-colors"
                style={{
                  backgroundColor: active ? 'var(--sl-accent-soft)' : 'var(--sl-surface)',
                  borderColor: active ? 'var(--sl-accent-border)' : 'var(--sl-border)',
                  color: active ? 'var(--sl-accent)' : 'var(--sl-text-secondary)',
                }}
              >
                {st}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <label htmlFor="est-search" className="sr-only">
            Search estimates
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
            style={{ color: 'var(--sl-text-muted)' }}
            aria-hidden="true"
          />
          <input
            id="est-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by title or ref…"
            className="sl-input w-full rounded-lg py-1.5 pl-8 pr-3 text-xs"
          />
        </div>
      </div>

      {/* Master-Detail Split */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Estimates List */}
        <div className="min-w-0 space-y-2 lg:col-span-5">
          {filteredEstimates.length === 0 ? (
            <div
              className="rounded-xl border border-dashed p-6 text-center text-xs"
              style={{ borderColor: 'var(--sl-border-strong)', color: 'var(--sl-text-muted)' }}
            >
              No estimates match the current filter.
            </div>
          ) : (
            filteredEstimates.map((est) => {
              const totals = calculateEstimateTotals(est.items);
              const isSelected = selected?.id === est.id;
              return (
                <button
                  key={est.id}
                  type="button"
                  onClick={() => setSelectedId(est.id)}
                  className="sl-focus block w-full rounded-xl border p-3.5 text-left transition-colors"
                  style={{
                    backgroundColor: isSelected ? 'var(--sl-accent-soft)' : 'var(--sl-bg-subtle)',
                    borderColor: isSelected ? 'var(--sl-accent-border)' : 'var(--sl-border)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="sl-mono text-xs font-semibold" style={{ color: 'var(--sl-text-secondary)' }}>
                      {est.reference}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${statusPillClass(est.status)}`}>
                      {est.status}
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-medium" style={{ color: 'var(--sl-text)' }}>
                    {est.title}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span style={{ color: 'var(--sl-text-muted)' }}>
                      {est.items.length} line {est.items.length === 1 ? 'item' : 'items'}
                    </span>
                    <span className="sl-mono font-semibold" style={{ color: 'var(--sl-text)' }}>
                      {formatMinorUnits(totals.totalMinor, est.currency)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Selected Estimate Editor */}
        <div
          className="min-w-0 rounded-xl border p-4 lg:col-span-7"
          style={{ backgroundColor: 'var(--sl-bg-subtle)', borderColor: 'var(--sl-border)' }}
        >
          {selected ? (
            (() => {
              const totals = calculateEstimateTotals(selected.items);
              const allowedNext = getAllowedEstimateTransitions(selected.status);
              return (
                <div>
                  <div
                    className="flex flex-wrap items-start justify-between gap-3 border-b pb-3"
                    style={{ borderColor: 'var(--sl-border)' }}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="sl-mono text-xs font-semibold" style={{ color: 'var(--sl-text-secondary)' }}>
                          {selected.reference}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${statusPillClass(selected.status)}`}>
                          {selected.status}
                        </span>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold" style={{ color: 'var(--sl-text)' }}>
                        {selected.title}
                      </h3>
                      <p className="sl-mono mt-0.5 text-[11px]" style={{ color: 'var(--sl-text-muted)' }}>
                        Key: {selected.idempotencyKey}
                      </p>
                    </div>

                    {/* Lifecycle buttons — NO DELETE button by design */}
                    <div className="flex flex-wrap items-center gap-2">
                      {allowedNext.includes('sent') && (
                        <button
                          type="button"
                          onClick={() => handleTransition(selected.id, 'sent')}
                          className="sl-focus inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                          style={{
                            backgroundColor: 'var(--sl-accent)',
                            color: 'var(--sl-accent-ink)',
                          }}
                        >
                          <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          Mark Sent
                        </button>
                      )}
                      {allowedNext.includes('accepted') && (
                        <button
                          type="button"
                          onClick={() => handleTransition(selected.id, 'accepted')}
                          className="sl-focus sl-pill-pass inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Accept
                        </button>
                      )}
                      {allowedNext.includes('rejected') && (
                        <button
                          type="button"
                          onClick={() => handleTransition(selected.id, 'rejected')}
                          className="sl-focus sl-pill-fail inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          Reject
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Line Items Table */}
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[440px] border-collapse text-left text-xs">
                      <thead>
                        <tr
                          className="border-b text-[11px] uppercase tracking-wider"
                          style={{ borderColor: 'var(--sl-border)', color: 'var(--sl-text-muted)' }}
                        >
                          <th className="py-2 pr-2 font-medium">Description</th>
                          <th className="py-2 px-2 text-right font-medium">Qty</th>
                          <th className="py-2 px-2 text-right font-medium">Unit</th>
                          <th className="py-2 px-2 text-right font-medium">Tax</th>
                          <th className="py-2 pl-2 text-right font-medium">Line Total</th>
                          {selected.status === 'draft' && <th className="py-2 pl-2 text-right font-medium">Edit</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {selected.items.map((item) => {
                          const lineTotals = calculateEstimateTotals([item]);
                          return (
                            <tr
                              key={item.id}
                              className="border-b"
                              style={{ borderColor: 'var(--sl-border)', color: 'var(--sl-text-secondary)' }}
                            >
                              <td className="py-2.5 pr-2 font-medium" style={{ color: 'var(--sl-text)' }}>
                                {item.description}
                              </td>
                              <td className="sl-mono py-2.5 px-2 text-right">{item.quantity}</td>
                              <td className="sl-mono py-2.5 px-2 text-right">
                                {formatMinorUnits(item.unitPriceMinor, selected.currency)}
                              </td>
                              <td className="sl-mono py-2.5 px-2 text-right">
                                {(item.taxRateBps / 100).toFixed(1)}%
                              </td>
                              <td className="sl-mono py-2.5 pl-2 text-right font-semibold" style={{ color: 'var(--sl-text)' }}>
                                {formatMinorUnits(lineTotals.totalMinor, selected.currency)}
                              </td>
                              {selected.status === 'draft' && (
                                <td className="py-2.5 pl-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveLineItemFromDraft(selected.id, item.id)}
                                    aria-label={`Remove line item ${item.description} from draft`}
                                    className="sl-focus inline-flex h-6 w-6 items-center justify-center rounded transition-opacity hover:opacity-80"
                                    style={{ color: 'var(--sl-fail-fg)' }}
                                  >
                                    <MinusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Add Line Item (draft only) */}
                  {selected.status === 'draft' && (
                    <div
                      className="mt-3 rounded-lg border p-3"
                      style={{ backgroundColor: 'var(--sl-surface)', borderColor: 'var(--sl-border)' }}
                    >
                      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--sl-text-muted)' }}>
                        Add Draft Line Item
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-end">
                        <div className="sm:col-span-4">
                          <label htmlFor="new-li-desc" className="mb-1 block text-[10px] font-medium" style={{ color: 'var(--sl-text-muted)' }}>
                            Description
                          </label>
                          <input
                            id="new-li-desc"
                            type="text"
                            value={newLineDesc}
                            onChange={(e) => setNewLineDesc(e.target.value)}
                            placeholder="Description"
                            className="sl-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor="new-li-qty" className="mb-1 block text-[10px] font-medium" style={{ color: 'var(--sl-text-muted)' }}>
                            Qty
                          </label>
                          <input
                            id="new-li-qty"
                            type="number"
                            min="1"
                            value={newLineQty}
                            onChange={(e) => setNewLineQty(e.target.value)}
                            placeholder="Qty"
                            className="sl-input sl-mono w-full rounded-lg px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor="new-li-price" className="mb-1 block text-[10px] font-medium" style={{ color: 'var(--sl-text-muted)' }}>
                            Unit Price
                          </label>
                          <input
                            id="new-li-price"
                            type="number"
                            min="0"
                            step="0.01"
                            value={newLinePrice}
                            onChange={(e) => setNewLinePrice(e.target.value)}
                            placeholder="Price"
                            className="sl-input sl-mono w-full rounded-lg px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor="new-li-tax" className="mb-1 block text-[10px] font-medium" style={{ color: 'var(--sl-text-muted)' }}>
                            Tax %
                          </label>
                          <input
                            id="new-li-tax"
                            type="number"
                            min="0"
                            max="100"
                            value={newLineTax}
                            onChange={(e) => setNewLineTax(e.target.value)}
                            placeholder="%"
                            className="sl-input sl-mono w-full min-w-[76px] rounded-lg px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <button
                            type="button"
                            onClick={() => handleAddLineItem(selected.id)}
                            className="sl-focus inline-flex w-full items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                            style={{
                              backgroundColor: 'var(--sl-accent)',
                              color: 'var(--sl-accent-ink)',
                            }}
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            Add
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Minor-Unit Totals */}
                  <div className="mt-4 flex justify-end">
                    <dl className="w-full max-w-xs space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <dt style={{ color: 'var(--sl-text-muted)' }}>Subtotal</dt>
                        <dd className="sl-mono" style={{ color: 'var(--sl-text-secondary)' }}>
                          {formatMinorUnits(totals.subtotalMinor, selected.currency)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt style={{ color: 'var(--sl-text-muted)' }}>Tax</dt>
                        <dd className="sl-mono" style={{ color: 'var(--sl-text-secondary)' }}>
                          {formatMinorUnits(totals.taxMinor, selected.currency)}
                        </dd>
                      </div>
                      <div
                        className="flex justify-between border-t pt-1.5 text-sm font-semibold"
                        style={{ borderColor: 'var(--sl-border)', color: 'var(--sl-text)' }}
                      >
                        <dt>Total ({selected.currency})</dt>
                        <dd className="sl-mono">{formatMinorUnits(totals.totalMinor, selected.currency)}</dd>
                      </div>
                      <div className="text-right text-[11px]" style={{ color: 'var(--sl-text-muted)' }}>
                        Stored integer: <span className="sl-mono">{totals.totalMinor}</span> minor units
                      </div>
                    </dl>
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="p-6 text-center text-xs" style={{ color: 'var(--sl-text-muted)' }}>
              Select an estimate to inspect line items and lifecycle actions.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
