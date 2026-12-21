import { GitPullRequest, KeyRound, ShieldCheck } from 'lucide-react';
import type { AuthProviders } from '../api';

export function LoginView({ providers, error }: { providers: AuthProviders | null; error?: string | null }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6 dark:bg-[#0B0F17]">
      <div className="shadow-card w-full max-w-md rounded-lg border border-[#E2E8F0] bg-white p-8 dark:border-[#1E293B] dark:bg-[#111827]">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-[#2563EB] text-white">
            <GitPullRequest className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-[18px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
              PR Review Bot
            </h1>
            <p className="text-[13px] text-[#475569] dark:text-[#94A3B8]">
              Engineering Governance Control Plane
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-md border border-[#F98080] bg-[#FDE8E8] px-3 py-2 text-[13px] text-[#9B1C1C] dark:border-[#DC2626] dark:bg-[#7F1D1D]/40 dark:text-[#FECACA]">
            Authentication failed ({error}). Please verify your account is authorized.
          </div>
        )}

        <div className="space-y-3">
          {providers?.github && (
            <a
              href="/admin/api/auth/login/github"
              className="flex w-full items-center justify-center gap-2 rounded-md bg-[#2563EB] px-4 py-2.5 text-[13px] font-medium text-white transition-colors hover:bg-[#1D4ED8]"
            >
              <GitPullRequest className="h-4 w-4" />
              Continue with GitHub
            </a>
          )}

          {providers?.oidc && (
            <a
              href="/admin/api/auth/login/oidc"
              className="flex w-full items-center justify-center gap-2 rounded-md border border-[#E2E8F0] bg-white px-4 py-2.5 text-[13px] font-medium text-[#0F172A] transition-colors hover:bg-[#F1F5F9] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9] dark:hover:bg-[#334155]"
            >
              <ShieldCheck className="h-4 w-4 text-[#2563EB]" />
              Continue with SSO (OIDC)
            </a>
          )}

          {providers && !providers.github && !providers.oidc && (
            <div className="rounded-md border border-[#FBBF24] bg-[#FEF3C7] p-3 text-[13px] text-[#92400E] dark:border-[#D97706] dark:bg-[#78350F]/40 dark:text-[#FDE68A]">
              <div className="mb-1 flex items-center gap-1.5 font-medium">
                <KeyRound className="h-4 w-4" />
                No OAuth/OIDC provider configured
              </div>
              Set <code>GITHUB_OAUTH_CLIENT_ID</code> / <code>GITHUB_OAUTH_CLIENT_SECRET</code> or{' '}
              <code>OIDC_ISSUER_URL</code> / <code>OIDC_CLIENT_ID</code> /{' '}
              <code>OIDC_CLIENT_SECRET</code> in your <code>.env</code> file to enable interactive sign-in.
            </div>
          )}
        </div>

        <p className="mt-6 text-center text-[12px] text-[#64748B] dark:text-[#94A3B8]">
          Self-hosted deployment · Human reviewers retain final merge authority.
        </p>
      </div>
    </div>
  );
}
