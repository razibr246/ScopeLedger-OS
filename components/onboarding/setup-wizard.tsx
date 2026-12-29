'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-config';
import {
  Shield,
  CheckCircle,
  User,
  ArrowRight,
  KeyRound,
  Loader2,
  AlertTriangle,
  ExternalLink,
  Copy,
  Check,
  Terminal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Step = 'welcome' | 'verify' | 'create' | 'success';

interface SetupWizardProps {
  initialConfigured?: boolean;
  initialReason?: 'missing_service_role_key' | 'db_error';
}

export function SetupWizard({ initialConfigured = true, initialReason }: SetupWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState<Step>('welcome');
  const [loading, setLoading] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupHint, setSetupHint] = useState<string | null>(null);
  const [copiedEnv, setCopiedEnv] = useState(false);

  // Step 2 state
  const [token, setToken] = useState('');
  const [tokenError, setTokenError] = useState('');

  // Step 3 state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  async function handleCopyEnvName() {
    try {
      await navigator.clipboard.writeText('SUPABASE_SERVICE_ROLE_KEY');
      setCopiedEnv(true);
      toast.success('Copied SUPABASE_SERVICE_ROLE_KEY');
      setTimeout(() => setCopiedEnv(false), 1800);
    } catch {
      toast.error('Copy failed — please copy manually.');
    }
  }

  // If the server environment is missing SUPABASE_SERVICE_ROLE_KEY (or DB query failed),
  // show an honest, actionable configuration screen instead of trapping the user
  // in a fake "paste setup token from npm run dev:backend" prompt.
  if (!initialConfigured || initialReason === 'db_error') {
    const isMissingKey =
      !initialConfigured || initialReason === 'missing_service_role_key';

    return (
      <div className="w-full max-w-xl">
        <div className="mb-6 flex items-center justify-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-sky-400 text-sm font-bold tracking-tight text-white shadow-lg shadow-indigo-500/25">
            SL
          </div>
          <div className="text-left">
            <p className="text-base font-semibold tracking-tight text-white">ScopeLedger OS</p>
            <p className="text-xs text-slate-400">Instance Onboarding</p>
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#100f1e]/90 p-6 shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-8">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/25 bg-amber-400/10">
            <AlertTriangle className="h-7 w-7 text-amber-300" />
          </div>

          <h1 className="text-center text-2xl font-semibold tracking-tight text-white">
            {isMissingKey ? 'No Setup Token Generated Yet' : 'Could Not Check Setup Status'}
          </h1>
          <p className="mt-2.5 text-center text-sm leading-relaxed text-slate-300">
            {isMissingKey
              ? 'This deployment does not have SUPABASE_SERVICE_ROLE_KEY set, so no first-run token exists—and you do not need one to explore the live platform or sign in with existing accounts.'
              : 'The server could not query Supabase to verify whether an admin account already exists. Please check database connectivity or sign in directly.'}
          </p>

          {isMissingKey && (
            <div className="mt-6 space-y-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-medium text-indigo-200">
                  <Terminal className="h-4 w-4 text-indigo-400" />
                  Required Server Variable (for admin routes)
                </span>
                <button
                  type="button"
                  onClick={handleCopyEnvName}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-white/10"
                >
                  {copiedEnv ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" /> Copy Name
                    </>
                  )}
                </button>
              </div>
              <code className="block rounded-lg border border-indigo-400/20 bg-black/40 px-3 py-2 font-mono text-xs text-indigo-300">
                SUPABASE_SERVICE_ROLE_KEY
              </code>
              <ol className="list-inside list-decimal space-y-1.5 pt-1 text-xs leading-relaxed text-slate-400">
                <li>Open Vercel → Project Settings → Environment Variables.</li>
                <li>
                  Add <code className="text-slate-200">SUPABASE_SERVICE_ROLE_KEY</code> from your
                  Supabase project API settings (Server / Production).
                </li>
                <li>Trigger a redeploy so admin APIs and first-run checks activate.</li>
              </ol>
            </div>
          )}

          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Link
              href="/login"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 px-4 text-sm font-medium text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110"
            >
              Go to Sign In <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/scopeledger"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-medium text-slate-100 transition hover:bg-white/10"
            >
              Open Command Center <ExternalLink className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Step 1 -> Step 2: actually request a setup token and surface real errors
  async function handleBeginSetup() {
    setLoading(true);
    setSetupError(null);
    setSetupHint(null);
    try {
      const res = await apiFetch('/api/onboarding/setup-token');
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setSetupError(data?.error || 'Could not generate a setup token on the server.');
        setSetupHint(data?.hint || null);
        toast.error('Setup token generation failed');
        return;
      }

      if (data?.firstRun === false) {
        toast.success('Platform already has users — redirecting to Sign In.');
        router.replace('/login');
        return;
      }

      setStep('verify');
    } catch {
      setSetupError('Network error while contacting /api/onboarding/setup-token.');
      toast.error('Could not reach setup endpoint');
    } finally {
      setLoading(false);
    }
  }

  // Step 2: Verify token
  async function handleVerifyToken() {
    setTokenError('');
    const trimmed = token.trim();
    if (!trimmed) {
      setTokenError('Please enter the setup token.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch('/api/onboarding/setup-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: trimmed }),
      });
      const data = await res.json();

      if (data.valid) {
        setStep('create');
      } else {
        setTokenError(
          'Invalid or expired token. Check your server logs (Vercel Runtime Logs or local terminal) for the latest token.',
        );
        toast.error('Token verification failed');
      }
    } catch {
      setTokenError('Failed to verify token. Please try again.');
      toast.error('Network error during verification');
    } finally {
      setLoading(false);
    }
  }

  // Step 3: Validate form client-side
  function validateForm(): boolean {
    const errors: Record<string, string> = {};
    if (!name.trim()) errors.name = 'Name is required.';
    if (!email.trim()) {
      errors.email = 'Email is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'Please enter a valid email address.';
    }
    if (!password) {
      errors.password = 'Password is required.';
    } else if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    }
    if (!confirmPassword) {
      errors.confirmPassword = 'Please confirm your password.';
    } else if (password !== confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  // Step 3: Create superadmin account
  async function handleCreateAccount() {
    if (!validateForm()) return;
    setLoading(true);
    try {
      const res = await apiFetch('/api/onboarding/complete-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: token.trim(),
          email: email.trim(),
          password,
          name: name.trim(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setStep('success');
      } else {
        toast.error(data.error || 'Failed to create account');
      }
    } catch {
      toast.error('Could not reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  const steps: { key: Step; label: string }[] = [
    { key: 'welcome', label: 'Welcome' },
    { key: 'verify', label: 'Verify' },
    { key: 'create', label: 'Account' },
    { key: 'success', label: 'Done' },
  ];
  const stepIndex = steps.findIndex((s) => s.key === step);

  return (
    <div className="w-full max-w-lg">
      {/* Brand Header */}
      <div className="mb-6 flex items-center justify-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-sky-400 text-sm font-bold tracking-tight text-white shadow-lg shadow-indigo-500/25">
          SL
        </div>
        <div className="text-left">
          <p className="text-base font-semibold tracking-tight text-white">ScopeLedger OS</p>
          <p className="text-xs text-slate-400">First-Run Superadmin Setup</p>
        </div>
      </div>

      {/* Step indicator */}
      <div className="mb-7 flex items-center justify-center gap-2">
        {steps.map((s, i) => (
          <div key={s.key} className="flex items-center gap-2">
            <div
              className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold transition-all ${
                i < stepIndex
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40'
                  : i === stepIndex
                    ? 'bg-gradient-to-br from-indigo-500 to-violet-500 text-white shadow-md shadow-indigo-500/30'
                    : 'bg-white/5 text-slate-500 ring-1 ring-white/10'
              }`}
              title={s.label}
            >
              {i < stepIndex ? <CheckCircle className="h-4 w-4" /> : i + 1}
            </div>
            {i < steps.length - 1 && (
              <div
                className={`h-0.5 w-8 rounded-full transition-colors ${
                  i < stepIndex ? 'bg-indigo-400/70' : 'bg-white/10'
                }`}
              />
            )}
          </div>
        ))}
      </div>

      {/* Glassmorphic Card */}
      <div className="rounded-2xl border border-white/10 bg-[#100f1e]/90 p-6 shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-8">
        {/* Step 1: Welcome */}
        {step === 'welcome' && (
          <div>
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-400/25 bg-indigo-500/10">
              <Shield className="h-7 w-7 text-indigo-300" />
            </div>
            <h1 className="text-center text-2xl font-semibold tracking-tight text-white">
              Welcome to ScopeLedger OS
            </h1>
            <p className="mt-2 text-center text-sm leading-relaxed text-slate-300">
              First-time setup. Provision the initial superadmin account to manage your workspace.
            </p>

            <div className="mt-6 space-y-2 rounded-xl border border-indigo-400/15 bg-indigo-500/[0.06] p-4 text-sm">
              <p className="font-medium text-indigo-200">What happens next:</p>
              <ol className="list-inside list-decimal space-y-1.5 text-slate-300">
                <li>A one-time token is written to your server logs (valid 15 min)</li>
                <li>Paste that token to confirm instance ownership</li>
                <li>Create your superadmin account and sign in</li>
              </ol>
            </div>

            {setupError && (
              <div className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/10 p-3.5 text-sm">
                <p className="font-medium text-amber-200">{setupError}</p>
                {setupHint && <p className="mt-1 text-xs text-amber-100/80">{setupHint}</p>}
              </div>
            )}

            <div className="mt-6 flex flex-col gap-3">
              <Button
                size="lg"
                onClick={handleBeginSetup}
                disabled={loading}
                className="h-11 w-full rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 text-white shadow-lg shadow-indigo-500/25 hover:brightness-110"
              >
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Begin Setup
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
              <Link
                href="/login"
                className="text-center text-xs text-slate-400 transition hover:text-slate-200"
              >
                Already have an account? Go to Sign In
              </Link>
            </div>
          </div>
        )}

        {/* Step 2: Verify Token */}
        {step === 'verify' && (
          <div>
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/25 bg-amber-400/10">
              <KeyRound className="h-7 w-7 text-amber-300" />
            </div>
            <h1 className="text-center text-2xl font-semibold tracking-tight text-white">
              Verify Your Identity
            </h1>
            <p className="mt-2 text-center text-sm leading-relaxed text-slate-300">
              Paste the one-time setup token logged by your Next.js server.
            </p>

            <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-300">
              <p className="mb-1.5 font-medium text-white">Where to find the token:</p>
              <ul className="list-inside list-disc space-y-1 text-xs leading-relaxed text-slate-400">
                <li>
                  <strong className="text-slate-200">Vercel:</strong> Project → Deployments → Runtime
                  Logs (search <code className="text-indigo-300">SCOPELEDGER OS</code>).
                </li>
                <li>
                  <strong className="text-slate-200">Local:</strong> The terminal running{' '}
                  <code className="rounded bg-white/10 px-1 text-indigo-300">npm run dev</code>,
                  printed between <code className="rounded bg-white/10 px-1">========</code> lines.
                </li>
              </ul>
            </div>

            <div className="mt-5 space-y-2">
              <Label htmlFor="setup-token" className="text-slate-200">
                Setup Token
              </Label>
              <Input
                id="setup-token"
                type="text"
                placeholder="Paste your 64-character hex token here"
                value={token}
                onChange={(e) => {
                  setToken(e.target.value);
                  setTokenError('');
                }}
                className={`h-11 rounded-xl border-white/15 bg-black/40 font-mono text-sm text-white placeholder:text-slate-500 ${
                  tokenError ? 'border-rose-400' : ''
                }`}
              />
              {tokenError && <p className="text-xs text-rose-300">{tokenError}</p>}
            </div>

            <div className="mt-6 flex items-center justify-between gap-3">
              <Button
                variant="ghost"
                onClick={() => setStep('welcome')}
                className="text-slate-300 hover:bg-white/5 hover:text-white"
              >
                Back
              </Button>
              <Button
                onClick={handleVerifyToken}
                disabled={loading}
                className="h-10 rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 px-5 text-white shadow-lg shadow-indigo-500/25 hover:brightness-110"
              >
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Verifying...
                  </>
                ) : (
                  <>
                    Verify <ArrowRight className="ml-2 h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* Step 3: Create Account */}
        {step === 'create' && (
          <div>
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-400/10">
              <User className="h-7 w-7 text-emerald-300" />
            </div>
            <h1 className="text-center text-2xl font-semibold tracking-tight text-white">
              Create Superadmin Account
            </h1>
            <p className="mt-2 text-center text-sm text-slate-300">
              This account will have full administrative access to your ScopeLedger OS instance.
            </p>

            <div className="mt-5 space-y-4">
              {[
                {
                  id: 'admin-name',
                  label: 'Full Name',
                  type: 'text',
                  placeholder: 'Jane Smith',
                  value: name,
                  onChange: (v: string) => {
                    setName(v);
                    setFormErrors((p) => ({ ...p, name: '' }));
                  },
                  error: formErrors.name,
                },
                {
                  id: 'admin-email',
                  label: 'Email Address',
                  type: 'email',
                  placeholder: 'admin@yourcompany.com',
                  value: email,
                  onChange: (v: string) => {
                    setEmail(v);
                    setFormErrors((p) => ({ ...p, email: '' }));
                  },
                  error: formErrors.email,
                },
                {
                  id: 'admin-password',
                  label: 'Password',
                  type: 'password',
                  placeholder: 'Minimum 8 characters',
                  value: password,
                  onChange: (v: string) => {
                    setPassword(v);
                    setFormErrors((p) => ({ ...p, password: '' }));
                  },
                  error: formErrors.password,
                },
                {
                  id: 'admin-confirm',
                  label: 'Confirm Password',
                  type: 'password',
                  placeholder: 'Re-enter your password',
                  value: confirmPassword,
                  onChange: (v: string) => {
                    setConfirmPassword(v);
                    setFormErrors((p) => ({ ...p, confirmPassword: '' }));
                  },
                  error: formErrors.confirmPassword,
                },
              ].map((f) => (
                <div key={f.id} className="space-y-1.5">
                  <Label htmlFor={f.id} className="text-slate-200">
                    {f.label}
                  </Label>
                  <Input
                    id={f.id}
                    type={f.type}
                    placeholder={f.placeholder}
                    value={f.value}
                    onChange={(e) => f.onChange(e.target.value)}
                    className={`h-10 rounded-xl border-white/15 bg-black/40 text-white placeholder:text-slate-500 ${
                      f.error ? 'border-rose-400' : ''
                    }`}
                  />
                  {f.error && <p className="text-xs text-rose-300">{f.error}</p>}
                </div>
              ))}
            </div>

            <div className="mt-6 flex items-center justify-between gap-3">
              <Button
                variant="ghost"
                onClick={() => setStep('verify')}
                className="text-slate-300 hover:bg-white/5 hover:text-white"
              >
                Back
              </Button>
              <Button
                onClick={handleCreateAccount}
                disabled={loading}
                className="h-10 rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 px-5 text-white shadow-lg shadow-indigo-500/25 hover:brightness-110"
              >
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Creating...
                  </>
                ) : (
                  'Create Superadmin Account'
                )}
              </Button>
            </div>
          </div>
        )}

        {/* Step 4: Success */}
        {step === 'success' && (
          <div>
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-400/10">
              <CheckCircle className="h-7 w-7 text-emerald-300" />
            </div>
            <h1 className="text-center text-2xl font-semibold tracking-tight text-white">
              Setup Complete!
            </h1>
            <p className="mt-2 text-center text-sm text-slate-300">
              Your superadmin account has been provisioned. You can now sign in.
            </p>

            <div className="mt-5 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.07] p-4 text-sm">
              <p className="font-medium text-emerald-300">Account Details</p>
              <p className="mt-1 text-slate-300">
                <span className="text-white">Email:</span> {email}
              </p>
              <p className="text-slate-300">
                <span className="text-white">Role:</span> Superadmin
              </p>
            </div>

            <Button
              size="lg"
              className="mt-6 h-11 w-full rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 text-white shadow-lg shadow-indigo-500/25 hover:brightness-110"
              onClick={() => router.push('/login')}
            >
              Go to Sign In <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
