'use client';
import { apiFetch } from '@/lib/api-config';

import { Suspense, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { RoleSelectLogin } from '@/components/role-select-login';
import { isSupabaseConfigured } from '@/lib/supabase';

export default function Page() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();
  const supabaseReady = isSupabaseConfigured();

  // Check for genuine first-run (configured DB with 0 users) and redirect to onboarding.
  // Never redirect when SUPABASE_SERVICE_ROLE_KEY is unset so users can always sign in.
  useEffect(() => {
    if (!supabaseReady) return;
    apiFetch('/api/onboarding/check-first-run')
      .then((res) => res.json())
      .then((data) => {
        if (data?.firstRun === true && data?.configured === true && !data?.reason) {
          router.replace('/onboarding');
        }
      })
      .catch(() => {});
  }, [router, supabaseReady]);

  useEffect(() => {
    // Wait for auth to finish loading before checking
    if (loading) return;

    // If user is already authenticated, redirect appropriately
    if (user) {
      // Client users go to client portal
      if (userProfile && (userProfile as any).is_client) {
        router.replace('/client-portal');
      } else {
        router.replace('/welcome');
      }
    }
  }, [user, userProfile, loading, router]);

  // Show loading state while checking auth
  if (loading) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center bg-[#080711] p-6 md:p-10">
        <div className="w-full max-w-sm text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-indigo-400/20 border-t-indigo-400"></div>
          <p className="mt-3 text-sm text-slate-400">Checking authentication...</p>
        </div>
      </div>
    );
  }

  // If user is authenticated, show loading while redirecting
  if (user) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center bg-[#080711] p-6 md:p-10">
        <div className="w-full max-w-sm text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-indigo-400/20 border-t-indigo-400"></div>
          <p className="mt-3 text-sm text-slate-400">Redirecting...</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative flex min-h-svh w-full items-center justify-center overflow-hidden bg-[#080711] p-6 md:p-10"
      style={{
        backgroundImage:
          'radial-gradient(60% 45% at 15% 15%, rgba(99, 102, 241, 0.16), transparent 65%), radial-gradient(50% 45% at 85% 20%, rgba(168, 85, 247, 0.12), transparent 60%), radial-gradient(55% 45% at 50% 95%, rgba(56, 189, 248, 0.08), transparent 65%)',
      }}
    >
      <div className="mx-auto w-full max-w-2xl">
        {/* Show setup instructions when database is not configured */}
        {!supabaseReady && (
          <div className="mb-6 rounded-lg border border-yellow-500/20 bg-yellow-500/5 p-4">
            <h2 className="mb-2 text-sm font-semibold text-yellow-400">Database Not Connected</h2>
            <p className="mb-3 text-sm text-yellow-400/70">
              Supabase is not configured. To get started:
            </p>
            <ol className="list-inside list-decimal space-y-1 text-sm text-yellow-400/70">
              <li>
                Copy{' '}
                <code className="rounded bg-yellow-500/10 px-1 text-xs">.env.local.template</code>{' '}
                to <code className="rounded bg-yellow-500/10 px-1 text-xs">.env.local</code>
              </li>
              <li>Add your Supabase cloud project URL and keys</li>
              <li>
                Run <code className="rounded bg-yellow-500/10 px-1 text-xs">npm run dev</code>
              </li>
            </ol>
            <p className="mt-3 text-xs text-yellow-400/50">
              See the README for detailed setup instructions.
            </p>
          </div>
        )}

        <Suspense fallback={<div className="text-sm text-[#8B9BB4]">Loading...</div>}>
          <RoleSelectLogin />
        </Suspense>
      </div>
    </div>
  );
}
