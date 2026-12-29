'use client';

import './tokens.css';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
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
  SpotlightCard,
} from './motion-primitives';
import { CommandPalette } from './command-palette';
import { FeeSavingsChart } from './savings-chart';
import { NotificationBell, type ActivityNotification } from './notification-bell';
import { useAuth } from '@/lib/hooks/useAuth';

const ESTIMATES_STORAGE_KEY = 'scopeledger.estimates.v1';

const INITIAL_NOTIFICATIONS: ActivityNotification[] = [
  {
    id: 'notif-1',
    title: 'Milestone M2 Ready for Review',
    detail: 'All required verification checks passed (92.9% weighted score).',
    time: 'Just now',
    read: false,
    tone: 'pass',
  },
  {
    id: 'notif-2',
    title: 'Local Rail Active ($0 Buyer Fee)',
    detail: 'PSD Circular 10 non-custodial routing enabled for this workspace.',
    time: '12m ago',
    read: false,
    tone: 'info',
  },
];

type ActiveTab = 'overview' | 'verification' | 'estimates' | 'scope-guard' | 'erq';

export function ScopeLedgerCommandCenter() {
  const { user, userProfile } = useAuth();
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [locale, setLocale] = useState<Locale>('en');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedRail, setSelectedRail] = useState<PaymentRail>('BD_PSO_TCSA');
  const [milestoneAmountUsd, setMilestoneAmountUsd] = useState('12500');
  const [estimates, setEstimates] = useState<EstimateUI[]>(SEED_ESTIMATES);
  const [agentSteps, setAgentSteps] = useState(SEED_AGENT_STEPS);
  const [notifications, setNotifications] = useState<ActivityNotification[]>(INITIAL_NOTIFICATIONS);

  // Restore saved estimates after client mount (avoids SSR hydration mismatch)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(ESTIMATES_STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved) as EstimateUI[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        queueMicrotask(() => setEstimates(parsed));
      }
    } catch {
      // ignore corrupted local storage
    }
  }, []);

  const persistEstimates = (next: EstimateUI[]) => {
    setEstimates(next);
    try {
      window.localStorage.setItem(ESTIMATES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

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
    persistEstimates([newCo, ...estimates]);
    setNotifications((prev) => [
      {
        id: `notif-co-${Date.now()}`,
        title: `Drafted ${newCo.reference}`,
        detail: newCo.title,
        time: 'Just now',
        read: false,
        tone: 'accent',
      },
      ...prev,
    ]);
    setActiveTab('estimates');
  };

  const handleReplayTrace = () => {
    const nowUtc = new Date().toISOString().slice(11, 19) + ' UTC';
    setAgentSteps((prev) => prev.map((step) => ({ ...step, timestamp: nowUtc })));
    setNotifications((prev) => [
      {
        id: `notif-sync-${Date.now()}`,
        title: 'Verification trace refreshed',
        detail: `Synced at ${nowUtc}`,
        time: 'Just now',
        read: false,
        tone: 'pass',
      },
      ...prev,
    ]);
    toast.success('Verification trace refreshed.');
  };

  const tabs: Array<{ id: ActiveTab; label: string; icon: typeof Layers }> = [
    { id: 'overview', label: t.tabOverview, icon: Layers },
    { id: 'verification', label: t.tabVerification, icon: Scale },
    { id: 'estimates', label: t.tabEstimates, icon: FileSpreadsheet },
    { id: 'scope-guard', label: t.tabScopeGuard, icon: Sparkles },
    { id: 'erq', label: t.tabErq, icon: ShieldCheck },
  ];

  const isBangla = locale === 'bn';
  const profileName =
    (userProfile as { name?: string } | null)?.name || user?.email?.split('@')[0] || '';
  const profileInitials = profileName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'U';

  return (
    <div
      className="sl-scope min-h-screen w-full transition-colors duration-300"
      data-sl-theme={theme}
      data-sl-motion={reducedMotion ? 'reduced' : 'full'}
      lang={locale}
    >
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
              </div>
              <p className="hidden truncate text-[11px] sm:block" style={{ color: 'var(--sl-text-muted)' }}>
                {isBangla ? 'এজেন্সি অপারেশন ও এসক্রো প্ল্যাটফর্ম' : 'Agency Operations & Escrow'}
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

            {/* Notifications Bell */}
            <NotificationBell
              notifications={notifications}
              onMarkAllRead={() =>
                setNotifications((prev) => prev.map((item) => ({ ...item, read: true })))
              }
              isBangla={isBangla}
            />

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

            {user ? (
              <Link
                href="/profile"
                title={profileName ? `${profileName} — View Profile` : 'View Profile'}
                className="sl-focus inline-flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs font-semibold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--sl-surface)',
                  borderColor: 'var(--sl-border-strong)',
                  color: 'var(--sl-text)',
                }}
              >
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white"
                  style={{ background: 'var(--sl-grad-btn)' }}
                  aria-hidden="true"
                >
                  {profileInitials}
                </span>
                <span className="hidden max-w-[110px] truncate sm:inline">
                  {profileName || (isBangla ? 'প্রোফাইল' : 'Profile')}
                </span>
              </Link>
            ) : (
              <Link
                href="/login"
                className="sl-focus sl-btn-gloss inline-flex px-3.5 py-1.5 text-xs"
              >
                <span>{isBangla ? 'সাইন ইন' : 'Sign in'}</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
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
                  <span>{isBangla ? 'এজেন্সি অপারেশন ও এসক্রো' : 'Agency Operations & Escrow'}</span>
                </span>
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
                  ? 'স্বাক্ষরিত চুক্তির বিপরীতে স্কোপ-ক্রিপ থামান, মাইলস্টোন যাচাই করুন এবং গ্লোবাল বা লোকাল রেইলে নিরাপদে পেমেন্ট সেটেল করুন।'
                  : 'Protect project scope against signed contracts, verify milestones before release, and settle payouts across global or local rails.'}
              </p>

              {/* Gloss CTA + Quick-Jump Pill Dock */}
              <div className="mt-7 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('verification')}
                  className="sl-focus sl-btn-gloss px-6 py-3 text-base"
                >
                  <Scale className="h-4 w-4" aria-hidden="true" />
                  <span>{isBangla ? 'যাচাই ও অনুমোদন' : 'Review Deliverables'}</span>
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
                  <span>{isBangla ? 'স্কোপ গার্ড' : 'Scope Guard'}</span>
                </button>

                <span className="sl-mono ml-auto hidden text-sm md:inline-block" style={{ color: 'var(--sl-text-muted)' }}>
                  Accepted Estimates: {formatMinorUnits(totalAcceptedMinor, 'USD')}
                </span>
              </div>
            </div>
          </section>
        )}

        {/* Spotlight KPI Bento Strip */}
        {activeTab === 'overview' && (
        <section
          aria-label="Key metrics"
          className="sl-reveal sl-reveal-delay-1 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <SpotlightCard className="sl-bento-card p-5">
            <div
              className="sl-mono text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--sl-text-muted)' }}
            >
              {t.telemetryEscrowHeld}
            </div>
            <div className="sl-mono mt-2.5 text-3xl font-bold tracking-tight" style={{ color: 'var(--sl-text)' }}>
              {formatMinorUnits(milestoneMinor, 'USD')}
            </div>
            <div className="mt-1.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
              {isBangla ? 'মাইলস্টোন M2 · এসক্রোতে সংরক্ষিত' : 'Milestone M2 · Held in escrow'}
            </div>
          </SpotlightCard>

          <SpotlightCard className="sl-bento-card p-5">
            <div
              className="sl-mono text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--sl-text-muted)' }}
            >
              {t.telemetryGrossMargin}
            </div>
            <div className="sl-mono mt-2.5 text-3xl font-bold tracking-tight" style={{ color: 'var(--sl-pass-fg)' }}>
              {grossMarginPct}%
            </div>
            <div className="mt-1.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
              {isBangla ? 'ফি বাদে নিট মার্জিন' : 'Net after '}
              {!isBangla &&
                (selectedRail === 'BD_PSO_TCSA'
                  ? '$0 fee'
                  : `${formatMinorUnits(activeFee.orchestrationFeeMinor, 'USD')} fee`)}
            </div>
          </SpotlightCard>

          <SpotlightCard className="sl-bento-card p-5">
            <div
              className="sl-mono text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--sl-text-muted)' }}
            >
              {t.telemetryPolicyGate}
            </div>
            <div className="sl-mono mt-2.5 text-3xl font-bold tracking-tight" style={{ color: 'var(--sl-accent)' }}>
              92.9%
            </div>
            <div className="mt-1.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
              {isBangla ? 'সকল আবশ্যিক শর্ত পূরণ' : 'All required checks passed'}
            </div>
          </SpotlightCard>

          <SpotlightCard className="sl-bento-card p-5">
            <div
              className="sl-mono text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--sl-text-muted)' }}
            >
              {t.telemetryBuyerFee}
            </div>
            <div className="sl-mono mt-2.5 text-3xl font-bold tracking-tight" style={{ color: 'var(--sl-pass-fg)' }}>
              $0.00
            </div>
            <div className="mt-1.5 text-xs" style={{ color: 'var(--sl-text-muted)' }}>
              {isBangla ? 'লোকাল ক্রেতা ট্রানজ্যাকশন ফি' : 'Local buyer transaction fee'}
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
                  title: isBangla ? 'প্রমাণ যাচাই ও অনুমোদন' : 'Verification & Approval',
                  desc: isBangla
                    ? 'ডেলিভারেবল চেক করুন, শর্তাবলি মেলান এবং মাইলস্টোন রিলিজ অনুমোদন দিন।'
                    : 'Review deliverables against contract criteria and sign off on milestone releases.',
                  metric: '92.9% Score',
                },
                {
                  id: 'estimates' as ActiveTab,
                  icon: FileSpreadsheet,
                  title: isBangla ? 'এস্টিমেট ও লাইন আইটেম' : 'Estimates & Line Items',
                  desc: isBangla
                    ? 'ক্লায়েন্ট এস্টিমেট, লাইন আইটেম এবং অনুমোদনের স্ট্যাটাস পরিচালনা করুন।'
                    : 'Create, send, and manage account-scoped estimates with clean line-item totals.',
                  metric: `${estimates.length} Estimates · ${formatMinorUnits(totalAcceptedMinor, 'USD')}`,
                },
                {
                  id: 'scope-guard' as ActiveTab,
                  icon: Sparkles,
                  title: isBangla ? 'স্কোপ গার্ড ও চেঞ্জ অর্ডার' : 'Scope Guard',
                  desc: isBangla
                    ? 'ক্লায়েন্টের অতিরিক্ত অনুরোধ সনাক্ত করে ১-ক্লিকে চেঞ্জ অর্ডার তৈরি করুন।'
                    : 'Check incoming client requests against signed scope and draft Change Orders instantly.',
                  metric: isBangla ? 'চুক্তি-ভিত্তিক যাচাই' : 'Contract-backed checks',
                },
                {
                  id: 'erq' as ActiveTab,
                  icon: ShieldCheck,
                  title: isBangla ? 'বাংলাদেশ ব্যাংক ERQ রিপোর্ট' : 'ERQ Compliance Pack',
                  desc: isBangla
                    ? '৫০% USD ও ৫০% BDT বণ্টনের হিসাব এবং এক্সপোর্ট-রেডি কমপ্লায়েন্স রিপোর্ট।'
                    : 'Generate 50% USD / 50% BDT retention splits with exportable compliance records.',
                  metric: '50% USD Retention',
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
            onEstimatesChange={persistEstimates}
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

      {/* Executive Footer */}
      <footer className="sl-footer-dark sl-no-print mt-14 px-4 py-8 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <p className="sl-display text-xl text-indigo-50 sm:text-2xl">
              ScopeLedger OS
            </p>
            <p className="mt-1 text-sm text-indigo-200/70">
              {isBangla
                ? 'প্রজেক্ট ডেলিভারি, এস্টিমেট ও এসক্রো প্ল্যাটফর্ম।'
                : 'Deliver with proof. Settle with certainty.'}
            </p>
          </div>

          <div className="flex flex-col items-start gap-2 md:items-end">
            <LiveDhakaClock />
            <p className="text-xs text-indigo-200/50">© 2026 ScopeLedger OS</p>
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
