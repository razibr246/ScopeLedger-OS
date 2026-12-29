'use client';

import { useAuth } from '@/lib/hooks/useAuth';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useEffect } from 'react';
import { isUnassigned, isSuperadmin } from '@/lib/rbac';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  FolderKanban,
  Landmark,
  ShieldCheck,
  User,
  Clock,
} from 'lucide-react';

export default function WelcomePage() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();

  const userIsUnassigned = userProfile ? isUnassigned(userProfile) : false;
  const isSuperadminUser = userProfile ? isSuperadmin(userProfile) : false;
  const displayName = (userProfile as { name?: string } | null)?.name || 'there';
  const email = (userProfile as { email?: string } | null)?.email || user?.email || '';

  useEffect(() => {
    if (!loading && !user) router.push('/login');
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-indigo-400/20 border-t-indigo-400" />
          <p className="mt-3 text-sm text-slate-400">Loading your workspace…</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  const hubCards = [
    {
      href: '/scopeledger',
      title: 'Escrow & Overview',
      description: 'Compare local ($0 buyer fee) vs global payouts, verify deliverables, and run Scope Guard.',
      cta: 'Open Overview',
      icon: Landmark,
      accent: 'from-indigo-500 via-violet-500 to-sky-500',
      featured: true,
    },
    {
      href: '/projects',
      title: 'Projects & Tasks',
      description: 'Manage active client projects, milestones, assignments, and deliverable timelines.',
      cta: 'View Projects',
      icon: FolderKanban,
      accent: 'from-sky-500 to-blue-600',
    },
    {
      href: '/accounts',
      title: 'Accounts & Estimates',
      description: 'Create and track client accounts, quotes, and immutable estimate line items.',
      cta: 'View Accounts',
      icon: FileSpreadsheet,
      accent: 'from-violet-500 to-fuchsia-600',
    },
    {
      href: '/profile',
      title: 'Account & Profile',
      description: 'Update your personal details, security settings, and session preferences.',
      cta: 'Open Profile',
      icon: User,
      accent: 'from-emerald-500 to-teal-600',
    },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header Banner */}
      <section
        className="relative overflow-hidden rounded-3xl border border-white/10 p-6 shadow-2xl shadow-black/40 sm:p-9"
        style={{
          background:
            'linear-gradient(135deg, rgba(22, 20, 44, 0.92) 0%, rgba(15, 14, 28, 0.94) 55%, rgba(12, 28, 46, 0.92) 100%)',
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-200">
              <ShieldCheck className="h-3.5 w-3.5" />
              {isSuperadminUser
                ? 'SuperAdmin Workspace'
                : userIsUnassigned
                  ? 'Active Account'
                  : 'Verified Member'}
            </span>
            <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              Hello, {displayName}
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-slate-300">
              {email ? `Signed in as ${email}. ` : ''}
              Pick a workspace below to manage milestones, estimates, scope protection, and payouts.
            </p>
          </div>

          <Link
            href="/scopeledger"
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 px-5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:-translate-y-0.5 hover:brightness-110"
          >
            Open Overview <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* Main Workspace Hub Grid */}
      <section aria-label="Workspaces" className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {hubCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.href}
              href={card.href}
              className={`group flex flex-col justify-between rounded-2xl border p-6 transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                card.featured
                  ? 'border-indigo-400/35 bg-gradient-to-br from-indigo-500/12 via-violet-500/8 to-sky-500/10 hover:border-indigo-400/60'
                  : 'border-white/10 bg-[#100f1e]/85 hover:border-indigo-400/35 hover:bg-[#151428]/90'
              }`}
            >
              <div>
                <div
                  className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${card.accent} text-white shadow-md`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="mt-4 text-lg font-semibold text-white">{card.title}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{card.description}</p>
              </div>
              <div className="mt-5 flex items-center justify-between border-t border-white/[0.08] pt-3.5 text-sm font-medium text-indigo-300">
                <span>{card.cta}</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          );
        })}
      </section>

      {/* Compact Account & Status Row */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-[#100f1e]/80 p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Building2 className="h-4 w-4 text-indigo-400" />
            <span>Account Status</span>
          </div>
          <div className="mt-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between text-slate-300">
              <span>Account Active</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Role Status</span>
              {userIsUnassigned ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                  <Clock className="h-3 w-3" /> Pending Assignment
                </span>
              ) : (
                <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                  {isSuperadminUser ? 'SuperAdmin' : 'Assigned'}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#100f1e]/80 p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldCheck className="h-4 w-4 text-indigo-400" />
            <span>Need Help?</span>
          </div>
          <p className="mt-2 text-sm text-slate-400">
            Reach the ScopeLedger OS team anytime at{' '}
            <span className="font-medium text-slate-200">support@scopeledger.app</span>.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href="/login"
              className="rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08]"
            >
              Switch Role
            </Link>
            <Link
              href="/dashboard"
              className="rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08]"
            >
              Analytics Dashboard
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
