'use client';

import './tokens.css';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  Command,
  FileSpreadsheet,
  Globe,
  Landmark,
  Layers,
  Moon,
  Scale,
  ShieldCheck,
  Sparkles,
  Sun,
  Waves,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  calculateEstimateTotals,
  calculateRailFees,
  DEFAULT_DEMO_ACCOUNT_ID,
  formatMinorUnits,
  generateIdempotencyKey,
  SEED_AGENT_STEPS,
  SEED_ESTIMATES,
  type EstimateUI,
  type PaymentRail,
  type ScopeGuardResult,
} from './domain-helpers';
import { getCopy, type Locale } from './i18n';
import { LiveActivityRail } from './live-activity-rail';
import { EvidenceDiffSheet } from './evidence-diff-sheet';
import { EstimatesWorkspace } from './estimates-workspace';
import { ScopeGuardPanel } from './scope-guard-panel';
import { ErqProofPackCard } from './erq-proof-pack-card';
import {
  GhostSectionHeader,
  LiveDhakaClock,
  ProvenancePill,
  SpotlightCard,
} from './motion-primitives';
import { CommandPalette } from './command-palette';
import { FeeSavingsChart } from './savings-chart';

type ActiveTab = 'overview' | 'verification' | 'estimates' | 'scope-guard' | 'erq';

export function ScopeLedgerCommandCenter() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [locale, setLocale] = useState<Locale>('en');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedRail, setSelectedRail] = useState<PaymentRail>('BD_PSO_TCSA');
  const [milestoneAmountUsd, setMilestoneAmountUsd] = useState('12500');
  const [estimates, setEstimates] = useState<EstimateUI[]>(SEED_ESTIMATES);
  const [agentSteps, setAgentSteps] = useState(SEED_AGENT_STEPS);

  const t = getCopy(locale);

  const milestoneMinor = useMemo(() => {
    const parsed = Number(milestoneAmountUsd);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) : 0;
  }, [milestoneAmountUsd]);

  const bdFee = useMemo(() => calculateRailFees(milestoneMinor, 'BD_PSO_TCSA'), [milestoneMinor]);
  const stripeFee = useMemo(
    () => calculateRailFees(milestoneMinor, 'STRIPE_CONNECT'),
    [milestoneMinor]
  );
  const activeFee = selectedRail === 'BD_PSO_TCSA' ? bdFee : stripeFee;

  const totalAcceptedMinor = useMemo(
    () =>
      estimates
        .filter((e) => e.status === 'accepted')
        .reduce((acc, est) => acc + calculateEstimateTotals(est.items).totalMinor, 0),
    [estimates]
  );

  const deliveryCostMinor = Math.round(milestoneMinor * 0.62);
  const grossMarginPct =
    milestoneMinor > 0
      ? (
          ((milestoneMinor - deliveryCostMinor - activeFee.orchestrationFeeMinor) /
            milestoneMinor) *
          100
        ).toFixed(1)
      : '0.0';

  const handleDraftChangeOrder = (result: ScopeGuardResult, requestText: string) => {
    const nextNum = 41 + estimates.length + 1;
    const newCo: EstimateUI = {
      id: `est-co-${Date.now()}`,
      accountId: DEFAULT_DEMO_ACCOUNT_ID,
      projectId: 'proj-fintech-01',
      reference: `CO-2026-00${nextNum}`,
      title: `Change Order: ${result.matchedClauseRef}`,
      currency: result.currency,
      status: 'draft',
      idempotencyKey: generateIdempotencyKey('co'),
      createdAt: new Date().toISOString().slice(0, 10),
      updatedAt: new Date().toISOString().slice(0, 10),
      items: [
        {
          id: `li-co-${Date.now()}`,
          description: requestText.slice(0, 96),
          quantity: 1,
          unitPriceMinor: result.suggestedAmountMinor || 120000,
          taxRateBps: 0,
        },
      ],
    };
    setEstimates((prev) => [newCo, ...prev]);
    setActiveTab('estimates');
  };

  const handleReplayTrace = () => {
    const nowUtc = new Date().toISOString().slice(11, 19) + ' UTC';
    setAgentSteps((prev) => prev.map((step) => ({ ...step, timestamp: nowUtc })));
    toast.success('Structured verification trace re-synced (zero chain-of-thought exposed).');
  };

  const tabs: Array<{ id: ActiveTab; label: string; icon: typeof Layers }> = [
    { id: 'overview', label: t.tabOverview, icon: Layers },
    { id: 'verification', label: t.tabVerification, icon: Scale },
    { id: 'estimates', label: t.tabEstimates, icon: FileSpreadsheet },
    { id: 'scope-guard', label: t.tabScopeGuard, icon: Sparkles },
    { id: 'erq', label: t.tabErq, icon: ShieldCheck },
  ];

  const isBangla = locale === 'bn';
  const isSupabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      !process.env.NEXT_PUBLIC_SUPABASE_URL.includes('your-project-ref')
  );

  return (
    <div
      className="sl-scope min-h-screen w-full transition-colors duration-300"
      data-sl-theme={theme}
      data-sl-motion={reducedMotion ? 'reduced' : 'full'}
      lang={locale}
    >
      {/* Top Live Telemetry Strip */}
      <div
        className="sl-no-print border-b px-4 py-2 text-xs"
        style={{
          background:
            theme === 'dark'
              ? 'linear-gradient(90deg, #0d091f 0%, #161032 50%, #091b2d 100%)'
              : 'linear-gradient(90deg, #1e1b4b 0%, #3b0764 55%, #0c4a6e 100%)',
          borderColor: 'rgba(165, 180, 252, 0.22)',
          color: '#f1f5f9',
        }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="sl-live-dot" aria-hidden="true" />
            <span className="sl-mono font-semibold uppercase tracking-widest text-sky-300">
              LIVE
            </span>
            <span className="text-indigo-100">
              {isBangla
                ? 'PSD সার্কুলার ১০ ($০ ক্রেতা ফি) · ৫০% USD ERQ · Force-RLS'
                : 'PSD Circular 10 ($0 buyer fee) · 50% USD ERQ · PG18 Force-RLS'}
            </span>
          </div>
          <div className="sl-mono hidden items-center gap-3 text-xs tracking-wider text-indigo-200 sm:flex">
            <span>TS: 41/41 PASS</span>
            <span className="opacity-40">·</span>
            <span>PY: 20/20 PASS</span>
            <span className="opacity-40">·</span>
            <span>WCAG 2.2 AA</span>
          </div>
        </div>
      </div>

      {/* Frosted Floating Glass Navbar */}
      <header
        className="sl-no-print sticky top-0 z-30 border-b backdrop-blur-xl"
        style={{
          backgroundColor: 'var(--sl-glass)',
          borderColor: 'var(--sl-border)',
          backdropFilter: 'blur(22px) saturate(170%)',
          WebkitBackdropFilter: 'blur(22px) saturate(170%)',
        }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold shadow-sm"
              style={{
                background: 'var(--sl-grad-btn)',
                color: '#ffffff',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.35)',
              }}
              aria-hidden="true"
            >
              SL
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`truncate text-base font-semibold tracking-tight ${
                    isBangla ? 'sl-bangla font-bold' : 'sl-display'
                  }`}
                  style={{ color: 'var(--sl-text)' }}
                >
                  {t.brandTitle}
                </span>
                <span
                  className={`${
                    isSupabaseConfigured ? 'sl-pill-pass' : 'sl-pill-sandbox'
                  } inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-[11px] font-bold tracking-wider`}
                  title={
                    isSupabaseConfigured
                      ? 'Supabase project connected; sample fixtures shown in preview tabs'
                      : t.sandboxDesc
                  }
                >
                  {isSupabaseConfigured ? (
                    <span className="sl-live-dot" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {isSupabaseConfigured
                      ? isBangla
                        ? 'সুপাবেজ কানেক্টেড'
                        : 'SUPABASE CONNECTED'
                      : t.sandboxBadge}
                  </span>
                </span>
              </div>
              <p className="hidden truncate text-[11px] sm:block" style={{ color: 'var(--sl-text-muted)' }}>
                {t.brandSubtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Cmd+K Command Palette trigger */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Open command palette (Cmd+K)"
              className="sl-focus hidden items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85 lg:inline-flex"
              style={{
                backgroundColor: 'var(--sl-surface)',
                borderColor: 'var(--sl-border-strong)',
                color: 'var(--sl-text-secondary)',
              }}
            >
              <Command className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isBangla ? 'খুঁজুন' : 'Search'}</span>
              <span
                className="sl-mono rounded border px-1 py-0.5 text-[10px]"
                style={{ borderColor: 'var(--sl-border)', color: 'var(--sl-text-muted)' }}
              >
                ⌘K
              </span>
            </button>

            {/* Motion toggle */}
            <button
              type="button"
              onClick={() => setReducedMotion((prev) => !prev)}
              aria-pressed={reducedMotion}
              aria-label={reducedMotion ? 'Enable animations' : 'Reduce motion'}
              title={reducedMotion ? 'Animations paused' : 'Reduce motion'}
              className="sl-focus hidden items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition-opacity hover:opacity-85 sm:inline-flex"
              style={{
                backgroundColor: reducedMotion ? 'var(--sl-accent-soft)' : 'var(--sl-surface)',
                borderColor: reducedMotion ? 'var(--sl-accent-border)' : 'var(--sl-border-strong)',
                color: reducedMotion ? 'var(--sl-accent)' : 'var(--sl-text-secondary)',
              }}
            >
              <Waves className="h-3.5 w-3.5" aria-hidden="true" />
              <span className={isBangla ? 'sl-bangla' : ''}>
                {reducedMotion
                  ? isBangla
                    ? 'শান্ত'
                    : 'Calm'
                  : isBangla
                    ? 'মোশন'
                    : 'Motion'}
              </span>
            </button>

            {/* EN / বাংলা Toggle */}
            <button
              type="button"
              onClick={() => setLocale((prev) => (prev === 'en' ? 'bn' : 'en'))}
              aria-label={locale === 'en' ? 'Switch language to Bengali' : 'Switch language to English'}
              className="sl-focus inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-85"
              style={{
                backgroundColor: 'var(--sl-surface)',
                borderColor: 'var(--sl-border-strong)',
                color: 'var(--sl-text)',
              }}
            >
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              <span className={locale === 'en' ? 'sl-bangla' : ''}>
                {locale === 'en' ? 'বাংলা' : 'EN'}
              </span>
            </button>

            {/* Light / Dark Toggle */}
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? t.switchThemeLight : t.switchThemeDark}
              className="sl-focus inline-flex h-8 w-8 items-center justify-center rounded-full border transition-opacity hover:opacity-85"
              style={{
                backgroundColor: 'var(--sl-surface)',
                borderColor: 'var(--sl-border-strong)',
                color: 'var(--sl-text)',
              }}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <Link
              href={`/accounts/${DEFAULT_DEMO_ACCOUNT_ID}/estimates`}
              className="sl-focus sl-btn-gloss hidden px-3.5 py-1.5 text-xs md:inline-flex"
            >
              <span>{t.openFullEstimates}</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Floating Pill Navigation Tabs */}
        <div className="sl-tab-scroll mx-auto max-w-7xl overflow-x-auto px-4 pb-2.5 sm:px-6">
          <nav
            aria-label="ScopeLedger OS workspaces"
            className="inline-flex min-w-max items-center gap-1 rounded-full border p-1 pr-6 md:pr-1"
            style={{
              backgroundColor: 'var(--sl-bg-subtle)',
              borderColor: 'var(--sl-border)',
            }}
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (typeof window !== 'undefined' && tab.id !== 'overview') {
                      window.requestAnimationFrame(() => {
                        document
                          .getElementById('sl-workspace-top')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      });
                    }
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`sl-focus inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                    isBangla ? 'sl-bangla' : ''
                  }`}
                  style={{
                    backgroundColor: isActive ? 'var(--sl-surface-solid)' : 'transparent',
                    color: isActive ? 'var(--sl-accent)' : 'var(--sl-text-secondary)',
                    boxShadow: isActive ? 'var(--sl-shadow-sm)' : 'none',
                    border: isActive ? '1px solid var(--sl-accent-border)' : '1px solid transparent',
                  }}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main id="sl-workspace-top" className="mx-auto max-w-7xl scroll-mt-36 space-y-10 px-4 py-8 sm:px-6 sm:py-10">
        {/* Editorial Hero Stage */}
        {activeTab === 'overview' && (
          <section className="sl-reveal relative overflow-hidden rounded-3xl border px-7 py-10 sm:px-12 sm:py-14 sl-card">
            <div
              aria-hidden="true"
              className="sl-ghost-title pointer-events-none absolute -top-2 right-4 hidden lg:block"
            >
              LEDGER
            </div>

            <div className="relative max-w-4xl">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="sl-eyebrow sl-bob">
                  <span className="sl-live-dot" aria-hidden="true" />
                  <span>{isBangla ? 'এআই-নেটিভ এজেন্সি পিএসএ' : 'AI-Native Agency PSA'}</span>
                </span>
                <ProvenancePill
                  label={isBangla ? 'স্যান্ডবক্স ডেটা' : 'Sandbox Data'}
                  tone="sandbox"
                />
                <ProvenancePill
                  label={isBangla ? 'নিয়ম-ভিত্তিক গেট' : 'Rule-based Gate'}
                  tone="pass"
                />
              </div>

              <h1
                className={`mt-5 text-4xl leading-[1.08] sm:text-6xl ${
                  isBangla ? 'sl-bangla font-bold' : 'sl-display font-normal'
                }`}
                style={{ color: 'var(--sl-text)' }}
              >
                {isBangla ? 'প্রমাণসহ ডেলিভারি দিন।' : 'Deliver with proof.'}{' '}
                <br className="hidden sm:block" />
                <em
                  className={isBangla ? 'not-italic' : 'sl-italic-grad'}
                  style={isBangla ? { color: 'var(--sl-accent)' } : undefined}
                >
                  {isBangla ? 'নিশ্চয়তার সাথে সেটেল করুন।' : 'Settle with certainty.'}
                </em>
              </h1>

              <p
                className="mt-5 max-w-2xl text-base leading-relaxed sm:text-lg"
                style={{ color: 'var(--sl-text-secondary)' }}
              >
                {isBangla
                  ? 'স্বাক্ষরিত SOW ক্লজ দিয়ে রিয়েল-টাইমে স্কোপ-ক্রিপ থামান, নির্ধারক MUST গেট ও Strategic-Friction অনুমোদন দিয়ে মাইলস্টোন যাচাই করুন এবং Stripe Connect বা PSD সার্কুলার ১০ কমপ্লায়েন্ট রেইলে পেমেন্ট সেটেল করুন।'
                  : 'Intercept scope creep against your signed SOW in real time, verify deliverables through a fail-closed MUST-criteria gate with Strategic-Friction sign-off, and settle across non-custodial global or Bangladesh Bank-compliant rails.'}
              </p>

              {/* Gloss CTA + Quick-Jump Pill Dock */}
              <div className="mt-7 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('verification')}
                  className="sl-focus sl-btn-gloss px-6 py-3 text-base"
                >
                  <Scale className="h-4 w-4" aria-hidden="true" />
                  <span>{isBangla ? 'যাচাই ও HITL খুলুন' : 'Inspect Evidence Gate'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('scope-guard')}
                  className="sl-focus inline-flex items-center gap-2 rounded-full border px-5 py-3 text-base font-semibold transition-all hover:-translate-y-0.5"
                  style={{
                    backgroundColor: 'var(--sl-surface-solid)',
                    borderColor: 'var(--sl-border-strong)',
                    color: 'var(--sl-text)',
                  }}
                >
                  <Sparkles className="h-4 w-4" style={{ color: 'var(--sl-accent)' }} aria-hidden="true" />
                  <span>{isBangla ? 'স্কোপ গার্ড টেস্ট' : 'Run Scope Guard'}</span>
                </button>

                <span className="sl-mono ml-auto hidden text-sm md:inline-block" style={{ color: 'var(--sl-text-muted)' }}>
                  Accepted Estimates: {formatMinorUnits(totalAcceptedMinor, 'USD')}
                </span>
              </div>
            </div>

            {activeTab === 'overview' && (
              <div className="mt-6">
                <FeeSavingsChart locale={locale} theme={theme} />
              </div>
            )}
          </section>
        )}

        {/* Spotlight KPI Bento Strip (compact/hidden inside focused workbenches to avoid scroll jump) */}
        {activeTab === 'overview' && (
        <section
          aria-label="Live telemetry"
          className="sl-reveal sl-reveal-delay-1 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <SpotlightCard className="sl-bento-card p-5">
            <div className="flex items-center justify-between gap-2">
              <div
                className="sl-mono text-[10px] font-semibold uppercase tracking-widest"
                style={{ color: 'var(--sl-text-muted)' }}
              >
                {t.telemetryEscrowHeld}
              </div>
              <ProvenancePill label="Sandbox" tone="sandbox" />
            </div>
            <div className="sl-mono mt-2.5 text-3xl font-bold tracking-tight" style={{ color: 'var(--sl-text)' }}>
              {formatMinorUnits(milestoneMinor, 'USD')}
            </div>
            <div className="mt-1.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
              Milestone M2 · HELD
            </div>
          </SpotlightCard>

          <SpotlightCard className="sl-bento-card p-5">
            <div className="flex items-center justify-between gap-2">
              <div
                className="sl-mono text-[10px] font-semibold uppercase tracking-widest"
                style={{ color: 'var(--sl-text-muted)' }}
              >
                {t.telemetryGrossMargin}
              </div>
              <ProvenancePill label="Model" tone="info" />
            </div>
            <div className="sl-mono mt-2.5 text-3xl font-bold tracking-tight" style={{ color: 'var(--sl-pass-fg)' }}>
              {grossMarginPct}%
            </div>
            <div className="mt-1.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
              Net after{' '}
              {selectedRail === 'BD_PSO_TCSA'
                ? '$0'
                : formatMinorUnits(activeFee.orchestrationFeeMinor, 'USD')}{' '}
              fee
            </div>
          </SpotlightCard>

          <SpotlightCard className="sl-bento-card p-5">
            <div className="flex items-center justify-between gap-2">
              <div
                className="sl-mono text-[10px] font-semibold uppercase tracking-widest"
                style={{ color: 'var(--sl-text-muted)' }}
              >
                {t.telemetryPolicyGate}
              </div>
              <ProvenancePill label="Rule-based" tone="pass" />
            </div>
            <div className="sl-mono mt-2.5 text-3xl font-bold tracking-tight" style={{ color: 'var(--sl-accent)' }}>
              92.9%
            </div>
            <div className="mt-1.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
              MUST=3/3 PASS · Gate ≥ 80%
            </div>
          </SpotlightCard>

          <SpotlightCard className="sl-bento-card p-5">
            <div className="flex items-center justify-between gap-2">
              <div
                className="sl-mono text-[10px] font-semibold uppercase tracking-widest"
                style={{ color: 'var(--sl-text-muted)' }}
              >
                {t.telemetryBuyerFee}
              </div>
              <ProvenancePill label="PSD-10" tone="pass" />
            </div>
            <div className="sl-mono mt-2.5 text-3xl font-bold tracking-tight" style={{ color: 'var(--sl-pass-fg)' }}>
              $0.00
            </div>
            <div className="mt-1.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
              Hard-locked by DB CHECK
            </div>
          </SpotlightCard>
        </section>
        )}

        {/* Dual-Rail Escrow Inspector */}
        {(activeTab === 'overview' || activeTab === 'verification') && (
          <section aria-label={t.dualRailTitle} className="sl-reveal sl-reveal-delay-2">
            <GhostSectionHeader
              watermark="SETTLEMENT"
              eyebrow="Non-Custodial Dual-Rail"
              title={isBangla ? 'দ্বৈত-রেইল এসক্রো' : 'Dual-Rail Escrow'}
              italicAccent={isBangla ? 'ইনস্পেক্টর' : 'Inspector'}
              subtitle={t.dualRailSubtitle}
              isBangla={isBangla}
            />

            <div className="sl-card rounded-2xl p-5 sm:p-6">
              <div
                className="flex flex-wrap items-end justify-between gap-4 border-b pb-4"
                style={{ borderColor: 'var(--sl-border)' }}
              >
                <div className="flex items-center gap-2">
                  <Landmark className="h-4 w-4 shrink-0" style={{ color: 'var(--sl-accent)' }} aria-hidden="true" />
                  <span className="text-sm font-semibold" style={{ color: 'var(--sl-text)' }}>
                    {t.dualRailTitle}
                  </span>
                </div>

                <div className="w-full sm:w-52">
                  <label
                    htmlFor="escrow-amount-usd"
                    className="sl-mono block text-[10px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--sl-text-muted)' }}
                  >
                    Milestone Amount (USD)
                  </label>
                  <input
                    id="escrow-amount-usd"
                    type="number"
                    min="0"
                    step="100"
                    value={milestoneAmountUsd}
                    onChange={(e) => setMilestoneAmountUsd(e.target.value)}
                    className="sl-input sl-mono mt-1 w-full rounded-xl px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                {[
                  { rail: 'BD_PSO_TCSA' as PaymentRail, label: t.bdRailLabel, data: bdFee },
                  { rail: 'STRIPE_CONNECT' as PaymentRail, label: t.globalRailLabel, data: stripeFee },
                ].map(({ rail, label, data }) => {
                  const isSelected = selectedRail === rail;
                  return (
                    <SpotlightCard key={rail}>
                      <button
                        type="button"
                        onClick={() => setSelectedRail(rail)}
                        aria-pressed={isSelected}
                        className="sl-focus block w-full rounded-2xl p-5 text-left"
                        style={{
                          backgroundColor: isSelected ? 'var(--sl-accent-soft)' : 'transparent',
                        }}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="truncate text-sm font-semibold" style={{ color: 'var(--sl-text)' }}>
                            {label}
                          </span>
                          <span
                            className={
                              rail === 'BD_PSO_TCSA'
                                ? 'sl-pill-pass shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold'
                                : 'sl-pill-info shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold'
                            }
                          >
                            {rail === 'BD_PSO_TCSA'
                              ? isBangla
                                ? '$০ ক্রেতা ফি'
                                : '$0 Buyer Fee'
                              : isBangla
                                ? '০.৫% ক্যাপ $১৫০'
                                : '0.5% Cap $150'}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
                          {data.ruleApplied}
                        </p>
                        <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
                          <div>
                            <dt style={{ color: 'var(--sl-text-muted)' }}>
                              {isBangla ? 'ক্রেতা ফি' : 'Buyer Fee'}
                            </dt>
                            <dd className="sl-mono mt-0.5 text-sm font-bold" style={{ color: 'var(--sl-pass-fg)' }}>
                              {formatMinorUnits(data.buyerFeeMinor, 'USD')}
                            </dd>
                          </div>
                          <div>
                            <dt style={{ color: 'var(--sl-text-muted)' }}>
                              {isBangla ? 'প্ল্যাটফর্ম ফি' : 'Platform Fee'}
                            </dt>
                            <dd className="sl-mono mt-0.5 text-sm font-bold" style={{ color: 'var(--sl-text)' }}>
                              {formatMinorUnits(data.orchestrationFeeMinor, 'USD')}
                            </dd>
                          </div>
                          <div>
                            <dt style={{ color: 'var(--sl-text-muted)' }}>
                              {isBangla ? 'নিট পেআউট' : 'Net Payout'}
                            </dt>
                            <dd className="sl-mono mt-0.5 text-sm font-bold" style={{ color: 'var(--sl-text)' }}>
                              {formatMinorUnits(data.netProviderMinor, 'USD')}
                            </dd>
                          </div>
                        </dl>
                      </button>
                    </SpotlightCard>
                  );
                })}
              </div>
            </div>

            {activeTab === 'overview' && (
              <div className="mt-6">
                <FeeSavingsChart locale={locale} theme={theme} />
              </div>
            )}
          </section>
        )}

        {/* Overview: Clean, Uncluttered Magazine Layout (Zero Cramming) */}
        {activeTab === 'overview' && (
          <section className="sl-reveal sl-reveal-delay-3">
            <GhostSectionHeader
              watermark="MODULES"
              eyebrow={isBangla ? 'ফোকাসড ওয়ার্কস্পেস' : 'Focused Workspaces'}
              title={isBangla ? 'সকল ওয়ার্কস্পেস' : 'Explore'}
              italicAccent={isBangla ? 'এক নজরে' : 'Workspaces'}
              subtitle={
                isBangla
                  ? 'প্রতিটি টুল আলাদা, পরিষ্কার এবং ফোকাসড ট্যাবে সাজানো হয়েছে — নিচের যেকোনো কার্ডে ক্লিক করুন।'
                  : 'Every workflow lives in its own calm, focused view. Jump directly into any module below.'
              }
              isBangla={isBangla}
            />
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {[
                {
                  id: 'verification' as ActiveTab,
                  icon: Scale,
                  badge: isBangla ? 'নিয়ম-ভিত্তিক গেট' : 'Fail-Closed Gate',
                  tone: 'pass' as const,
                  title: isBangla ? 'প্রমাণ যাচাই ও অনুমোদন' : 'Evidence & HITL Approval',
                  desc: isBangla
                    ? 'MUST মানদণ্ড যাচাই, বাধ্যতামূলক discrepancy acknowledgement এবং লাইভ এজেন্ট ট্রেস।'
                    : 'Inspect verbatim SOW & deliverable diffs, test fail-closed MUST criteria, and review the live agent rail.',
                  metric: '92.9% · 3/3 MUST',
                },
                {
                  id: 'estimates' as ActiveTab,
                  icon: FileSpreadsheet,
                  badge: isBangla ? 'কোনো ডিলিট নেই' : 'Minor Units',
                  tone: 'info' as const,
                  title: isBangla ? 'এস্টিমেট ও লাইন আইটেম' : 'Estimates & Line Items',
                  desc: isBangla
                    ? 'draft → sent → accepted | rejected লাইফসাইকেল এবং পূর্ণাঙ্গ ইন্টিজার হিসাব।'
                    : 'Manage account-bound drafts, integer minor-unit line items, idempotency keys, and lifecycle transitions.',
                  metric: `${estimates.length} Records · ${formatMinorUnits(totalAcceptedMinor, 'USD')}`,
                },
                {
                  id: 'scope-guard' as ActiveTab,
                  icon: Sparkles,
                  badge: isBangla ? 'SOW-RAG গার্ড' : 'Clause Cited',
                  tone: 'partial' as const,
                  title: isBangla ? 'স্কোপ গার্ড ও চেঞ্জ অর্ডার' : 'Scope Guard (SOW-RAG)',
                  desc: isBangla
                    ? 'ক্লায়েন্টের অতিরিক্ত অনুরোধ সনাক্ত করে ১-ক্লিকে Change Order ড্রাফট তৈরি করুন।'
                    : 'Catch out-of-scope client requests with verbatim SOW citations and draft priced Change Orders in one click.',
                  metric: 'Untrusted Input Delimited',
                },
                {
                  id: 'erq' as ActiveTab,
                  icon: ShieldCheck,
                  badge: isBangla ? '৫০% USD ERQ' : 'FEPD-1 Compliant',
                  tone: 'pass' as const,
                  title: isBangla ? 'বাংলাদেশ ব্যাংক ERQ প্রুফ-প্যাক' : '50% ERQ Proof-Pack Compiler',
                  desc: isBangla
                    ? '৫০% USD রিটেনশন ও ৫০% BDT কনভার্শন হিসাব এবং SHA-256 হ্যাশ ম্যানিফেস্ট।'
                    : 'Calculate exact 50% USD ERQ / 50% BDT splits with deterministic SHA-256 manifests and JSON/Print export.',
                  metric: '50% USD · SHA-256',
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <SpotlightCard key={card.id}>
                    <button
                      type="button"
                      onClick={() => setActiveTab(card.id)}
                      className="sl-focus flex h-full w-full flex-col justify-between p-6 text-left sm:p-7"
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div
                            className="flex h-11 w-11 items-center justify-center rounded-2xl border"
                            style={{
                              backgroundColor: 'var(--sl-accent-soft)',
                              borderColor: 'var(--sl-accent-border)',
                              color: 'var(--sl-accent)',
                            }}
                          >
                            <Icon className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <ProvenancePill label={card.badge} tone={card.tone} />
                        </div>
                        <h3
                          className={`mt-4 text-xl font-semibold ${isBangla ? 'sl-bangla' : ''}`}
                          style={{ color: 'var(--sl-text)' }}
                        >
                          {card.title}
                        </h3>
                        <p
                          className="mt-2 text-sm leading-relaxed"
                          style={{ color: 'var(--sl-text-secondary)' }}
                        >
                          {card.desc}
                        </p>
                      </div>
                      <div
                        className="mt-5 flex items-center justify-between border-t pt-4 text-sm"
                        style={{ borderColor: 'var(--sl-border)' }}
                      >
                        <span className="sl-mono font-semibold" style={{ color: 'var(--sl-accent)' }}>
                          {card.metric}
                        </span>
                        <span
                          className="inline-flex items-center gap-1 font-semibold"
                          style={{ color: 'var(--sl-text)' }}
                        >
                          {isBangla ? 'খুলুন' : 'Open'}
                          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                        </span>
                      </div>
                    </button>
                  </SpotlightCard>
                );
              })}
            </div>

            {activeTab === 'overview' && (
              <div className="mt-6">
                <FeeSavingsChart locale={locale} theme={theme} />
              </div>
            )}
          </section>
        )}

        {activeTab === 'verification' && (
          <div className="space-y-6">
            <EvidenceDiffSheet
              locale={locale}
              milestoneAmountMinor={milestoneMinor}
              milestoneTitle="Milestone M2 — Dual-Rail Escrow & RLS Hardening"
            />
            <LiveActivityRail steps={agentSteps} locale={locale} onReplay={handleReplayTrace} />
          </div>
        )}

        {activeTab === 'estimates' && (
          <EstimatesWorkspace
            accountId={DEFAULT_DEMO_ACCOUNT_ID}
            locale={locale}
            externalEstimates={estimates}
            onEstimatesChange={setEstimates}
          />
        )}

        {activeTab === 'scope-guard' && (
          <ScopeGuardPanel locale={locale} onDraftChangeOrder={handleDraftChangeOrder} />
        )}

        {activeTab === 'erq' && (
          <ErqProofPackCard
            locale={locale}
            defaultUsdAmount={Math.max(0, Math.round(milestoneMinor / 100))}
          />
        )}


      </main>

      {/* Atmospheric Dark Editorial Footer (razib-miah + agroscongress pattern) */}
      <footer className="sl-footer-dark sl-no-print mt-14 px-4 py-10 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 md:flex-row md:items-end">
          <div>
            <p className="sl-mono text-xs uppercase tracking-[0.2em] text-indigo-300">
              ScopeLedger OS · Production Blueprint
            </p>
            <h2 className="sl-display mt-2 text-3xl text-indigo-50 sm:text-4xl">
              Zero leaked rows. <em className="sl-italic-grad">Zero silent drift.</em>
            </h2>
            <p className="mt-2.5 max-w-xl text-sm text-indigo-200/80">
              Built with PostgreSQL 18 Force-RLS, integer minor-unit ledgers, HMAC-verified
              non-custodial dual-rail webhooks, and deterministic fail-closed policy gating.
            </p>
          </div>

          <div className="flex flex-col items-start gap-3 md:items-end">
            <LiveDhakaClock />
            <div className="sl-mono flex flex-wrap gap-2 text-xs text-indigo-200/80">
              <span className="rounded-full border border-indigo-400/30 px-3 py-0.5">
                PG18 Force-RLS
              </span>
              <span className="rounded-full border border-indigo-400/30 px-3 py-0.5">
                PSD Circular 10
              </span>
              <span className="rounded-full border border-indigo-400/30 px-3 py-0.5">
                FEPD-1 50% ERQ
              </span>
              <span className="rounded-full border border-indigo-400/30 px-3 py-0.5">
                WCAG 2.2 AA
              </span>
            </div>
          </div>
        </div>
      </footer>
      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        onNavigateTab={setActiveTab}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onToggleLocale={() => setLocale((prev) => (prev === 'en' ? 'bn' : 'en'))}
        onToggleMotion={() => setReducedMotion((prev) => !prev)}
        theme={theme}
        locale={locale}
        reducedMotion={reducedMotion}
      />
    </div>
  );
}
