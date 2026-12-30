import {
	AlertTriangle,
	ArrowRight,
	BookOpen,
	CheckCircle2,
	GitPullRequest,
	KeyRound,
	Layers,
	ShieldCheck,
} from "lucide-react";
import type { AuthProviders } from "../api";

export function LoginView({
	providers,
	appName,
	error,
}: {
	providers: AuthProviders | null;
	appName: string;
	error?: string | null;
}) {
	return (
		<div className="grid min-h-screen bg-[#F8FAFC] lg:grid-cols-[1.15fr_1fr] dark:bg-[#0B0F17]">
			{/* Left Brand & Preview Panel */}
			<div className="bg-hero-mesh relative hidden overflow-hidden text-white lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
				{/* Architectural Grid Texture */}
				<div
					aria-hidden="true"
					className="bg-hero-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black_40%,transparent_90%)]"
				/>

				{/* Subtle Tactile Grain Overlay */}
				<svg
					aria-hidden="true"
					className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.045] mix-blend-overlay"
				>
					<filter id="login-noise">
						<feTurbulence
							type="fractalNoise"
							baseFrequency="0.85"
							numOctaves="3"
							stitchTiles="stitch"
						/>
					</filter>
					<rect width="100%" height="100%" filter="url(#login-noise)" />
				</svg>

				{/* Top Brand Lockup */}
				<div className="relative z-10 flex items-center gap-3">
					<div className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-[#2563EB] shadow-[0_0_24px_rgba(37,99,235,0.55)]">
						<GitPullRequest className="h-5 w-5 text-white" />
					</div>
					<div>
						<div className="text-[15px] font-semibold tracking-tight text-white">{appName}</div>
						<div className="text-[11px] font-medium tracking-wide text-slate-400">
							GOVERNANCE CONTROL PLANE
						</div>
					</div>
				</div>

				{/* Center Hero Copy + Floating PR Review Preview Card */}
				<div className="relative z-10 my-10 space-y-8">
					<div className="max-w-lg space-y-4">
						<div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-medium text-sky-200 backdrop-blur">
							<span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
							Self-hosted · Evidence-based reviews
						</div>
						<h1 className="text-[34px] font-semibold leading-[1.15] tracking-[-0.03em] text-white xl:text-[40px]">
							Context-aware PR reviews, grounded in your specs.
						</h1>
						<p className="text-[14px] leading-relaxed text-slate-300">
							Verify every pull request against linked issue acceptance criteria and active
							knowledge base policies—before human reviewers hit merge.
						</p>
					</div>

					{/* Glassmorphic Mini PR Review Preview */}
					<div className="max-w-lg rounded-xl border border-white/12 bg-white/[0.045] p-5 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)] backdrop-blur-md">
						<div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
							<div className="flex items-center gap-2 font-mono text-[12px] text-slate-200">
								<GitPullRequest className="h-3.5 w-3.5 text-emerald-400" />
								<span>org/api</span>
								<span className="text-slate-500">#142</span>
							</div>
							<div className="flex items-center gap-1.5">
								<span className="rounded border border-blue-400/30 bg-blue-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-blue-200">
									deep
								</span>
								<span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
									Issue #89
								</span>
							</div>
						</div>

						<div className="mt-3.5 rounded-lg border border-amber-400/25 bg-amber-500/10 p-3.5">
							<div className="flex items-center gap-2 text-[12px] font-semibold text-amber-200">
								<AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
								<span>Balance check runs after publish</span>
								<span className="rounded bg-amber-400/15 px-1.5 py-0.5 font-mono text-[10px] font-normal text-amber-200">
									Acceptance Criteria
								</span>
							</div>
							<div className="mt-1 font-mono text-[11px] text-amber-100/70">
								src/billing/publish.ts:48
							</div>
							<p className="mt-1.5 text-[12px] leading-relaxed text-slate-200/90">
								Move the entitlement assertion before the write transaction so rejected publishes
								never deduct usage credits.
							</p>
						</div>

						<div className="mt-3 flex items-center justify-between text-[11px] text-slate-400">
							<span className="inline-flex items-center gap-1.5 text-emerald-300/90">
								<CheckCircle2 className="h-3.5 w-3.5" />
								2/3 acceptance criteria verified
							</span>
							<span className="font-mono text-slate-500">KB grounded · 0 false positives</span>
						</div>
					</div>
				</div>

				{/* Bottom Feature Highlights */}
				<div className="relative z-10 grid grid-cols-3 gap-4 border-t border-white/10 pt-6 text-[12px]">
					<div className="flex items-start gap-2">
						<CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
						<div>
							<div className="font-medium text-slate-100">Issue AC Checks</div>
							<div className="text-[11px] text-slate-400">Control-flow verified</div>
						</div>
					</div>
					<div className="flex items-start gap-2">
						<BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
						<div>
							<div className="font-medium text-slate-100">Shared KB</div>
							<div className="text-[11px] text-slate-400">Multi-repo pgvector</div>
						</div>
					</div>
					<div className="flex items-start gap-2">
						<Layers className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
						<div>
							<div className="font-medium text-slate-100">Tiered Models</div>
							<div className="text-[11px] text-slate-400">Fast + deep routing</div>
						</div>
					</div>
				</div>
			</div>

			{/* Right Sign-In Panel */}
			<div className="bg-dot-grid relative flex min-h-screen flex-col items-center justify-center p-6 sm:p-10">
				{/* Soft Ambient Top Glow */}
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(37,99,235,0.12),transparent_70%)] dark:bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(37,99,235,0.22),transparent_70%)]"
				/>

				<div className="relative z-10 w-full max-w-[400px]">
					<div className="rounded-xl border border-[#E2E8F0] bg-white/95 p-8 shadow-[0_12px_40px_-16px_rgba(15,23,42,0.14)] backdrop-blur dark:border-[#1E293B] dark:bg-[#111827]/95 dark:shadow-[0_20px_50px_-20px_rgba(0,0,0,0.7)]">
						<div className="mb-7 flex items-center gap-3.5">
							<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white shadow-[0_6px_18px_-4px_rgba(37,99,235,0.55)]">
								<GitPullRequest className="h-5 w-5" />
							</div>
							<div>
								<h2 className="text-[19px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
									{appName}
								</h2>
								<p className="text-[12.5px] text-[#64748B] dark:text-[#94A3B8]">
									Sign in to the control plane
								</p>
							</div>
						</div>

						{error && (
							<div className="mb-5 rounded-lg border border-[#F98080] bg-[#FDE8E8] px-3.5 py-2.5 text-[13px] text-[#9B1C1C] dark:border-[#DC2626] dark:bg-[#7F1D1D]/40 dark:text-[#FECACA]">
								Authentication failed ({error}). Please verify your account is authorized.
							</div>
						)}

						<div className="space-y-3">
							{providers?.github && (
								<a
									href="/admin/api/auth/login/github"
									className="group flex w-full items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-[13px] font-medium text-white shadow-[0_4px_14px_-4px_rgba(37,99,235,0.6)] transition-all hover:-translate-y-px hover:bg-[#1D4ED8] hover:shadow-[0_8px_20px_-6px_rgba(37,99,235,0.7)]"
								>
									<GitPullRequest className="h-4 w-4" />
									<span>Continue with GitHub</span>
									<ArrowRight className="h-3.5 w-3.5 opacity-80 transition-transform group-hover:translate-x-0.5" />
								</a>
							)}

							{providers?.oidc && (
								<a
									href="/admin/api/auth/login/oidc"
									className="group flex w-full items-center justify-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-[13px] font-medium text-[#0F172A] transition-all hover:-translate-y-px hover:bg-[#F8FAFC] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9] dark:hover:bg-[#334155]"
								>
									<ShieldCheck className="h-4 w-4 text-[#2563EB]" />
									<span>Continue with SSO (OIDC)</span>
									<ArrowRight className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5" />
								</a>
							)}

							{providers && !providers.github && !providers.oidc && (
								<div className="rounded-lg border border-[#FBBF24] bg-[#FEF3C7] p-3.5 text-[13px] text-[#92400E] dark:border-[#D97706] dark:bg-[#78350F]/40 dark:text-[#FDE68A]">
									<div className="mb-1 flex items-center gap-1.5 font-medium">
										<KeyRound className="h-4 w-4" />
										No OAuth/OIDC provider configured
									</div>
									Set <code>GITHUB_OAUTH_CLIENT_ID</code> / <code>GITHUB_OAUTH_CLIENT_SECRET</code>{" "}
									or <code>OIDC_ISSUER_URL</code> / <code>OIDC_CLIENT_ID</code> /{" "}
									<code>OIDC_CLIENT_SECRET</code> in your <code>.env</code> file to enable
									interactive sign-in.
								</div>
							)}
						</div>

						<div className="mt-7 border-t border-[#E2E8F0] pt-5 text-center text-[11.5px] leading-relaxed text-[#64748B] dark:border-[#1E293B] dark:text-[#94A3B8]">
							Self-hosted deployment · Human reviewers retain final merge authority.
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}
