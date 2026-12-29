'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { SetupWizard } from '@/components/onboarding/setup-wizard';
import { apiFetch } from '@/lib/api-config';

interface FirstRunState {
  firstRun: boolean;
  configured: boolean;
  reason?: 'missing_service_role_key' | 'db_error';
}

export default function OnboardingPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [status, setStatus] = useState<FirstRunState>({
    firstRun: false,
    configured: false,
  });

  useEffect(() => {
    apiFetch('/api/onboarding/check-first-run')
      .then((res) => res.json())
      .then((data: FirstRunState) => {
        if (data?.configured === true && data?.firstRun === false && !data?.reason) {
          router.replace('/login');
          return;
        }
        setStatus({
          firstRun: Boolean(data?.firstRun),
          configured: Boolean(data?.configured),
          reason: data?.reason,
        });
        setChecking(false);
      })
      .catch(() => {
        setStatus({
          firstRun: false,
          configured: false,
          reason: 'db_error',
        });
        setChecking(false);
      });
  }, [router]);

  if (checking) {
    return (
      <div className="text-center">
        <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-indigo-400/20 border-t-indigo-400" />
        <p className="mt-4 text-sm text-slate-400">Checking system status...</p>
      </div>
    );
  }

  return <SetupWizard initialConfigured={status.configured} initialReason={status.reason} />;
}
