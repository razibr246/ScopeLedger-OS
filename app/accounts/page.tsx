import { Metadata } from 'next';
import Link from 'next/link';
import { ShieldAlert, ArrowRight, Landmark } from 'lucide-react';
import { getCurrentUserProfileServer } from '@/lib/auth-server';
import { accountService } from '@/lib/account-service';
import { AccountsClientWrapper } from '@/components/accounts-client-wrapper';
import { isSuperadmin, canManageAccounts, canViewAccounts } from '@/lib/rbac';
import { createServerSupabase, createAdminSupabaseClient } from '@/lib/supabase-server';

export const metadata: Metadata = {
  title: 'Accounts',
};

export const dynamic = 'force-dynamic';

function AccountsNoticeCard({
  title,
  message,
  hint,
}: {
  title: string;
  message: string;
  hint?: string;
}) {
  return (
    <div className="mx-auto flex min-h-[65vh] max-w-xl items-center justify-center px-4 py-12">
      <div className="w-full rounded-3xl border border-white/10 bg-[#100f1e]/90 p-7 text-center shadow-2xl backdrop-blur-xl sm:p-9">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-400/25 bg-indigo-500/10">
          <ShieldAlert className="h-7 w-7 text-indigo-300" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>
        <p className="mt-2.5 text-sm leading-relaxed text-slate-300">{message}</p>
        {hint && (
          <div className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/10 p-3.5 text-xs leading-relaxed text-amber-200">
            {hint}
          </div>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/scopeledger"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 px-5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110"
          >
            <Landmark className="h-4 w-4" /> Open Overview
          </Link>
          <Link
            href="/welcome"
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-4 text-sm font-medium text-slate-100 transition hover:bg-white/[0.08]"
          >
            Back to Workspace <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/login"
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-4 text-sm font-medium text-slate-200 transition hover:bg-white/[0.08]"
          >
            Switch Role
          </Link>
        </div>
      </div>
    </div>
  );
}

export default async function AccountsPage() {
  const supabase = await createServerSupabase();
  if (!supabase) {
    return (
      <AccountsNoticeCard
        title="Database Connection Unavailable"
        message="Unable to reach the database right now. Please check your environment configuration."
      />
    );
  }

  const userProfile = await getCurrentUserProfileServer();
  if (!userProfile) {
    return (
      <AccountsNoticeCard
        title="Sign In Required"
        message="Please sign in with an authorized account to view client accounts and estimates."
      />
    );
  }

  const adminClient = createAdminSupabaseClient();
  if (!adminClient) {
    return (
      <AccountsNoticeCard
        title="Accounts Setup Pending"
        message="Live account and role permissions are waiting on server database credentials in this deployment."
        hint="Add SUPABASE_SERVICE_ROLE_KEY in Vercel → Project Settings → Environment Variables and redeploy to unlock live Accounts, Estimates, and role permissions."
      />
    );
  }

  const hasAccess = await canViewAccounts(userProfile, supabase);
  if (!hasAccess) {
    return (
      <AccountsNoticeCard
        title="Access Restricted"
        message="Your current role does not include permission to view organization accounts."
        hint="You can still use the Overview & Escrow workspace or switch to an Account Manager / SuperAdmin role."
      />
    );
  }

  const isAdminLevel =
    isSuperadmin(userProfile) || (await canManageAccounts(userProfile, supabase));

  const accounts = isAdminLevel
    ? await accountService.getAllAccounts(adminClient)
    : await accountService.getUserAccounts((userProfile as { id: string }).id, adminClient);

  return (
    <div className="bg-background min-h-screen">
      <div className="space-y-4 sm:space-y-6">
        <AccountsClientWrapper
          initialAccounts={accounts}
          userProfile={userProfile}
          isAdminLevel={isAdminLevel}
        />
      </div>
    </div>
  );
}
