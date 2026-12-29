'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { getCurrentSession, signInWithEmail } from '@/lib/auth';
import {
  User,
  Briefcase,
  Code,
  Palette,
  Users,
  Building2,
  Loader2,
  Shield,
  UserCheck,
  ArrowLeft,
  ArrowRight,
  Crown,
} from 'lucide-react';

type RoleLoginOption = {
  id: string;
  label: string;
  description: string;
  email: string;
  color: string;
  redirectTo?: string;
  featured?: boolean;
  icon: React.ComponentType<{ className?: string }>;
};

const ROLE_PASSWORD = 'Test1234!';

async function waitForSessionReady(opts?: { timeoutMs?: number; pollMs?: number }) {
  const timeoutMs = opts?.timeoutMs ?? 3000;
  const pollMs = opts?.pollMs ?? 100;
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    const session = await getCurrentSession().catch(() => null);
    if (session?.access_token) return true;
    await new Promise((r) => setTimeout(r, pollMs));
  }

  return false;
}

const ROLE_OPTIONS: RoleLoginOption[] = [
  {
    id: 'exec',
    label: 'Executive Director',
    description: 'Analytics and organization oversight',
    email: 'exec@test.local',
    color: 'from-violet-500 to-indigo-500',
    icon: Building2,
  },
  {
    id: 'am',
    label: 'Account Manager',
    description: 'Accounts, estimates, and client relations',
    email: 'manager@test.local',
    color: 'from-sky-500 to-blue-600',
    icon: Briefcase,
  },
  {
    id: 'pm',
    label: 'Project Manager',
    description: 'Milestones, tasks, and delivery planning',
    email: 'pm@test.local',
    color: 'from-emerald-500 to-teal-600',
    icon: Users,
  },
  {
    id: 'admin',
    label: 'Admin',
    description: 'Workflows, permissions, and roles',
    email: 'admin@test.local',
    color: 'from-rose-500 to-red-600',
    icon: Shield,
  },
  {
    id: 'designer',
    label: 'Senior Designer',
    description: 'Deliverables and time tracking',
    email: 'designer@test.local',
    color: 'from-pink-500 to-fuchsia-600',
    icon: Palette,
  },
  {
    id: 'developer',
    label: 'Senior Developer',
    description: 'Engineering tasks and time tracking',
    email: 'dev@test.local',
    color: 'from-amber-500 to-orange-600',
    icon: Code,
  },
  {
    id: 'contributor',
    label: 'Contributor',
    description: 'Scoped project contributor view',
    email: 'contributor@test.local',
    color: 'from-teal-500 to-cyan-600',
    icon: UserCheck,
  },
  {
    id: 'client',
    label: 'Client',
    description: 'External client approval view',
    email: 'client@test.local',
    color: 'from-slate-500 to-slate-600',
    icon: User,
    redirectTo: '/scopeledger',
  },
  {
    id: 'superadmin',
    label: 'SuperAdmin',
    description: 'Full platform, billing, escrow, and security access',
    email: 'superadmin@test.local',
    color: 'from-indigo-500 via-violet-500 to-sky-500',
    icon: Crown,
    featured: true,
  },
];

export function RoleSelectLogin() {
  const [isLoading, setIsLoading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawRedirect = searchParams.get('redirectTo') ?? '/welcome';
  const safeRedirect =
    rawRedirect.startsWith('/') && !rawRedirect.startsWith('//') ? rawRedirect : '/welcome';

  const handleRoleLogin = async (opt: RoleLoginOption) => {
    setIsLoading(opt.email);
    setError('');
    setMessage('');

    try {
      const { user } = await signInWithEmail(opt.email, ROLE_PASSWORD);
      if (user) {
        setMessage(`Signed in as ${opt.label}. Opening workspace…`);
        await waitForSessionReady();
        const target = opt.redirectTo ?? safeRedirect;
        router.push(target);
        router.refresh();
      }
    } catch (err: unknown) {
      const rawMessage = err instanceof Error ? err.message : 'Sign-in failed';
      let errorMessage = rawMessage;

      if (rawMessage.includes('Supabase not configured')) {
        errorMessage = 'Authentication service is not configured yet.';
      } else if (rawMessage.includes('Invalid login credentials')) {
        errorMessage = 'This account is not available. Please try another role.';
      } else if (
        rawMessage.includes('fetch') ||
        rawMessage.includes('network') ||
        rawMessage.includes('Failed to fetch')
      ) {
        errorMessage = 'Unable to reach the authentication service. Please try again.';
      }

      setError(errorMessage);
      setIsLoading(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl">
      {/* Top Return Navigation */}
      <div className="mb-5 flex items-center justify-between gap-3">
        <Link
          href="/scopeledger"
          className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-indigo-400/40 hover:bg-white/[0.08] hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Public Page
        </Link>
        <Link
          href="/scopeledger"
          className="inline-flex items-center gap-2 text-xs font-medium text-slate-400 transition hover:text-indigo-300"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 via-violet-500 to-sky-400 text-[10px] font-bold text-white">
            SL
          </span>
          <span>ScopeLedger OS</span>
        </Link>
      </div>

      {/* Brand Header */}
      <div className="mb-6 flex flex-col items-center text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-sky-400 text-base font-bold tracking-tight text-white shadow-lg shadow-indigo-500/30">
          SL
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
          Sign in to ScopeLedger OS
        </h1>
        <p className="mt-1.5 max-w-md text-sm text-slate-400">
          Select a workspace role below to launch directly into the platform.
        </p>
      </div>

      {/* Glassmorphic Role Card */}
      <div className="rounded-3xl border border-white/10 bg-[#0f0e1c]/90 p-5 shadow-2xl shadow-black/50 backdrop-blur-xl sm:p-7">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {ROLE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const isCurrentLoading = isLoading === opt.email;

            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleRoleLogin(opt)}
                disabled={isLoading !== null}
                className={`group flex w-full items-center gap-3.5 rounded-2xl border p-4 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-60 ${
                  opt.featured
                    ? 'md:col-span-2 border-indigo-400/35 bg-gradient-to-r from-indigo-500/15 via-violet-500/10 to-sky-500/10 hover:border-indigo-400/60 hover:from-indigo-500/25 hover:to-sky-500/20'
                    : 'border-white/[0.08] bg-white/[0.025] hover:border-indigo-400/40 hover:bg-white/[0.055]'
                } ${isCurrentLoading ? 'border-indigo-400/60 bg-indigo-500/10' : ''}`}
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${opt.color} text-white shadow-md`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-white">{opt.label}</span>
                    {opt.featured && (
                      <span className="rounded-full border border-indigo-300/30 bg-indigo-400/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-200">
                        Recommended
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-slate-400">{opt.description}</p>
                </div>
                {isCurrentLoading ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-300" />
                ) : (
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-300" />
                )}
              </button>
            );
          })}
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-400/25 bg-rose-500/10 p-3 text-center text-sm text-rose-200">
            {error}
          </div>
        )}
        {message && (
          <div className="mt-4 rounded-xl border border-indigo-400/25 bg-indigo-500/10 p-3 text-center text-sm text-indigo-200">
            {message}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-4 text-xs text-slate-400">
          <span>Prefer to explore without signing in?</span>
          <Link
            href="/scopeledger"
            className="inline-flex items-center gap-1.5 font-medium text-indigo-300 transition hover:text-indigo-200"
          >
            Open Command Center <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
