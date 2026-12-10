import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { adminApiFetch, setStoredAdminToken } from '../../lib/api';
import { AdminPrincipal } from '../../types';

interface AdminLoginViewProps {
  hasAdminAccount: boolean;
  platformName: string;
  onAuthenticated: (admin: AdminPrincipal) => void;
}

export const AdminLoginView: React.FC<AdminLoginViewProps> = ({
  hasAdminAccount,
  platformName,
  onAuthenticated,
}) => {
  // Password-only login state (NO email or username field)
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [requiresTwoFactor, setRequiresTwoFactor] = useState(false);

  // First-time password setup state (used ONLY when 0 admin accounts exist in DB)
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!password) {
      setError('Please enter your Super Admin password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await adminApiFetch<{
        requiresTwoFactor?: boolean;
        message?: string;
        sessionToken?: string;
        admin?: AdminPrincipal;
      }>('/api/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          password,
          ...(requiresTwoFactor ? { totpCode: totpCode.trim() } : {}),
        }),
      });

      if (res.requiresTwoFactor && !res.admin) {
        setRequiresTwoFactor(true);
        setInfo(res.message || 'Enter your 6-digit authenticator verification code.');
        return;
      }

      if (res.sessionToken) setStoredAdminToken(res.sessionToken);
      if (res.admin) {
        setPassword('');
        onAuthenticated(res.admin);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to verify password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setupPassword !== setupConfirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await adminApiFetch<{
        sessionToken: string;
        admin: AdminPrincipal;
      }>('/api/admin/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          password: setupPassword,
        }),
      });
      setStoredAdminToken(res.sessionToken);
      setSetupPassword('');
      setSetupConfirm('');
      onAuthenticated(res.admin);
    } catch (err: any) {
      setError(err?.message || 'Failed to configure Super Admin password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[72vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 shadow-xl overflow-hidden">
        {/* FOOD EXPRESS Branded Executive Header */}
        <div className="px-7 py-6 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-[#E21B70] text-white flex items-center justify-center shrink-0 shadow-sm">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#E21B70]">
                {platformName} · Control Center
              </p>
              <h1 className="font-display font-extrabold text-xl text-zinc-900 dark:text-white tracking-tight">
                {hasAdminAccount ? 'Super Admin Login' : 'Configure Admin Password'}
              </h1>
            </div>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-3 leading-relaxed">
            {hasAdminAccount
              ? 'Enter your Master Admin password to unlock the centralized Food Express Control Center.'
              : 'Configure your initial Super Admin password before activating the Control Center.'}
          </p>
        </div>

        <div className="p-7 space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <span>{error}</span>
            </div>
          )}
          {info && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
              {info}
            </div>
          )}

          {hasAdminAccount ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label
                  htmlFor="fe-admin-password"
                  className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
                >
                  Admin Password
                </label>
                <div className="relative">
                  <input
                    id="fe-admin-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoFocus
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter Super Admin password"
                    className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#E21B70] focus:ring-2 focus:ring-[#E21B70]/15 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {requiresTwoFactor && (
                <div>
                  <label
                    htmlFor="fe-admin-totp"
                    className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
                  >
                    2FA Authenticator Code (6 digits)
                  </label>
                  <input
                    id="fe-admin-totp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full h-11 px-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm font-mono tracking-[0.3em] text-zinc-900 dark:text-white focus:outline-none focus:border-[#E21B70]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 shadow-sm"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Authenticating...
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    {requiresTwoFactor ? 'Verify Code & Login' : 'Login'}
                  </>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Passwords are stored exclusively as salted <span className="font-mono font-semibold">scrypt</span>{' '}
                hashes in the server database and never embedded in client code.
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  New Super Admin Password (min 10 chars, upper, lower, number, symbol)
                </label>
                <div className="relative">
                  <input
                    type={showSetupPassword ? 'text' : 'password'}
                    required
                    minLength={10}
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Create your strong Admin password"
                    className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#E21B70]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSetupPassword((p) => !p)}
                    aria-label={showSetupPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                  >
                    {showSetupPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Confirm Password
                </label>
                <input
                  type={showSetupPassword ? 'text' : 'password'}
                  required
                  minLength={10}
                  value={setupConfirm}
                  onChange={(e) => setSetupConfirm(e.target.value)}
                  placeholder="Re-enter Admin password"
                  className="w-full h-11 px-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#E21B70]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Activating Control Center...
                  </>
                ) : (
                  <>
                    <UserCheck className="w-4 h-4" />
                    Set Password & Activate Control Center
                  </>
                )}
              </button>
            </form>
          )}

          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
            <KeyRound className="w-3.5 h-3.5 shrink-0 text-[#E21B70]" />
            <span>HTTP-only session cookies · Rate-limit lockout · Server RBAC · Audit logged</span>
          </div>
        </div>
      </div>
    </div>
  );
};
