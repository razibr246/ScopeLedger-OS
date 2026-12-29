'use client';

import { useEffect, useMemo, useState } from 'react';
import { Copy, Download, Printer, ShieldCheck, Check } from 'lucide-react';
import { toast } from 'sonner';
import { calculateErqSplit, formatMinorUnits, sha256Hex } from './domain-helpers';
import { getCopy, type Locale } from './i18n';

interface ErqProofPackCardProps {
  locale: Locale;
  defaultUsdAmount?: number; // in dollars, e.g. 12500
}

export function ErqProofPackCard({
  locale,
  defaultUsdAmount = 12500,
}: ErqProofPackCardProps) {
  const t = getCopy(locale);
  const [invoiceUsd, setInvoiceUsd] = useState(String(defaultUsdAmount));
  const [fxRate, setFxRate] = useState('122.40');
  const [exporterRef, setExporterRef] = useState('EXP-BD-2026-0719');
  const [hash, setHash] = useState('computing…');
  const [copied, setCopied] = useState(false);

  const totalUsdMinor = useMemo(() => {
    const parsed = Number(invoiceUsd);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) : 0;
  }, [invoiceUsd]);

  const parsedFx = useMemo(() => {
    const parsed = Number(fxRate);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 122.4;
  }, [fxRate]);

  const split = useMemo(
    () => calculateErqSplit(totalUsdMinor, parsedFx),
    [totalUsdMinor, parsedFx]
  );

  const canonicalPayload = useMemo(
    () =>
      JSON.stringify(
        {
          schema: 'scopeledger.erq_proof_pack.v1',
          regulation: split.circularRef,
          exporterRef: exporterRef.trim() || 'EXP-UNASSIGNED',
          totalUsdMinor: split.totalUsdMinor,
          erqUsdMinor: split.erqUsdMinor,
          convertedUsdMinor: split.convertedUsdMinor,
          fxRateBdtPerUsd: split.fxRateBdtPerUsd,
          convertedBdtMinor: split.convertedBdtMinor,
          mode: 'SANDBOX',
        },
        null,
        2
      ),
    [split, exporterRef]
  );

  useEffect(() => {
    let active = true;
    sha256Hex(canonicalPayload).then((digest) => {
      if (active) setHash(digest);
    });
    return () => {
      active = false;
    };
  }, [canonicalPayload]);

  const handleCopyHash = async () => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopied(true);
      toast.success('SHA-256 digest copied to clipboard.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Clipboard permission denied.');
    }
  };

  const handleDownloadJson = () => {
    const pack = JSON.stringify(
      { ...JSON.parse(canonicalPayload), sha256: hash, exportedAt: new Date().toISOString() },
      null,
      2
    );
    const blob = new Blob([pack], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `erq-proof-pack-${exporterRef.trim() || 'sandbox'}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success('ERQ Proof Pack JSON downloaded.');
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <section
      aria-label={t.erqTitle}
      className="sl-card min-w-0 rounded-2xl p-4 sm:p-6"
    >
      <div
        className="flex flex-wrap items-start justify-between gap-3 border-b pb-4"
        style={{ borderColor: 'var(--sl-border)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" style={{ color: 'var(--sl-accent)' }} aria-hidden="true" />
            <h2
              className={`text-base font-semibold tracking-tight ${locale === 'bn' ? 'sl-bangla' : ''}`}
              style={{ color: 'var(--sl-text)' }}
            >
              {t.erqTitle}
            </h2>
          </div>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
            {t.erqSubtitle}
          </p>
        </div>

        <span className="sl-pill-pass rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
          50% ERQ / 50% BDT
        </span>
      </div>

      {/* Inputs */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="erq-invoice-usd" className="block text-xs font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
            Export Invoice (USD)
          </label>
          <input
            id="erq-invoice-usd"
            type="number"
            min="0"
            step="0.01"
            value={invoiceUsd}
            onChange={(e) => setInvoiceUsd(e.target.value)}
            className="sl-input sl-mono mt-1 w-full rounded-lg px-3 py-2 text-xs"
          />
        </div>
        <div>
          <label htmlFor="erq-fx-rate" className="block text-xs font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
            FX Rate (BDT / 1 USD)
          </label>
          <input
            id="erq-fx-rate"
            type="number"
            min="1"
            step="0.01"
            value={fxRate}
            onChange={(e) => setFxRate(e.target.value)}
            className="sl-input sl-mono mt-1 w-full rounded-lg px-3 py-2 text-xs"
          />
        </div>
        <div>
          <label htmlFor="erq-exporter-ref" className="block text-xs font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
            PRC / Form-C Reference
          </label>
          <input
            id="erq-exporter-ref"
            type="text"
            value={exporterRef}
            onChange={(e) => setExporterRef(e.target.value)}
            className="sl-input sl-mono mt-1 w-full rounded-lg px-3 py-2 text-xs"
          />
        </div>
      </div>

      {/* Split Results */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div
          className="rounded-xl border p-3.5"
          style={{ backgroundColor: 'var(--sl-bg-subtle)', borderColor: 'var(--sl-border)' }}
        >
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--sl-text-muted)' }}>
            Total Export Proceeds
          </div>
          <div className="sl-mono mt-1 text-lg font-bold" style={{ color: 'var(--sl-text)' }}>
            {formatMinorUnits(split.totalUsdMinor, 'USD')}
          </div>
          <div className="sl-mono mt-0.5 text-[11px]" style={{ color: 'var(--sl-text-muted)' }}>
            {split.totalUsdMinor} minor units
          </div>
        </div>

        <div
          className="rounded-xl border p-3.5"
          style={{ backgroundColor: 'var(--sl-accent-soft)', borderColor: 'var(--sl-accent-border)' }}
        >
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--sl-accent)' }}>
            Retained in USD ERQ (50%)
          </div>
          <div className="sl-mono mt-1 text-lg font-bold" style={{ color: 'var(--sl-text)' }}>
            {formatMinorUnits(split.erqUsdMinor, 'USD')}
          </div>
          <div className="sl-mono mt-0.5 text-[11px]" style={{ color: 'var(--sl-text-muted)' }}>
            {split.erqUsdMinor} minor units
          </div>
        </div>

        <div
          className="rounded-xl border p-3.5"
          style={{ backgroundColor: 'var(--sl-bg-subtle)', borderColor: 'var(--sl-border)' }}
        >
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--sl-text-muted)' }}>
            Converted to BDT (50%)
          </div>
          <div className="sl-mono mt-1 text-lg font-bold" style={{ color: 'var(--sl-text)' }}>
            {formatMinorUnits(split.convertedBdtMinor, 'BDT')}
          </div>
          <div className="sl-mono mt-0.5 text-[11px]" style={{ color: 'var(--sl-text-muted)' }}>
            from {formatMinorUnits(split.convertedUsdMinor, 'USD')} @ {split.fxRateBdtPerUsd.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Deterministic SHA-256 Digest */}
      <div
        className="mt-4 rounded-xl border p-3.5"
        style={{ backgroundColor: 'var(--sl-bg-subtle)', borderColor: 'var(--sl-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--sl-text-muted)' }}>
            Deterministic SHA-256 Manifest Digest
          </span>
          <button
            type="button"
            onClick={handleCopyHash}
            aria-label="Copy SHA-256 manifest digest"
            className="sl-focus inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--sl-surface)',
              borderColor: 'var(--sl-border-strong)',
              color: 'var(--sl-text-secondary)',
            }}
          >
            {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
            <span>{copied ? 'Copied' : t.copyHash}</span>
          </button>
        </div>
        <div className="sl-mono mt-1.5 break-all text-xs" style={{ color: 'var(--sl-text)' }}>
          {hash}
        </div>
      </div>

      {/* Export Controls */}
      <div className="sl-no-print mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleDownloadJson}
          className="sl-focus inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
          style={{
            backgroundColor: 'var(--sl-accent)',
            color: 'var(--sl-accent-ink)',
          }}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.downloadJson}</span>
        </button>
        <button
          type="button"
          onClick={handlePrint}
          className="sl-focus inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-opacity hover:opacity-85"
          style={{
            backgroundColor: 'var(--sl-surface)',
            borderColor: 'var(--sl-border-strong)',
            color: 'var(--sl-text-secondary)',
          }}
        >
          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.printPack}</span>
        </button>
      </div>
    </section>
  );
}
