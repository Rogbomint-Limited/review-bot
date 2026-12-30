import { ExternalLink, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useEffect, useState } from "react";
import { apiFetch, formatRelativeTime, type PrItem } from "../api";
import { DecisionPill, SeverityPill } from "./StatusPill";

function ModelProfileBadges({
	profiles,
	latest,
}: {
	profiles?: ("fast" | "deep")[];
	latest: "fast" | "deep" | null;
}) {
	const list = profiles && profiles.length > 0 ? profiles : latest ? [latest] : [];
	if (list.length === 0) {
		return <span className="font-mono text-[12px] text-[#64748B]">—</span>;
	}
	return (
		<div className="flex flex-wrap items-center gap-1">
			{list.map((profile) => (
				<span
					key={profile}
					title={latest === profile && list.length > 1 ? `Latest run: ${profile}` : undefined}
					className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium ${
						profile === "deep"
							? "border-[#93C5FD] bg-[#DBEAFE] text-[#1E40AF] dark:border-[#3B82F6] dark:bg-[#1E3A8A]/60 dark:text-[#BFDBFE]"
							: "border-[#E2E8F0] bg-[#F1F5F9] text-[#475569] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]"
					}`}
				>
					{profile}
				</span>
			))}
		</div>
	);
}

export function ReviewsView() {
	const [prs, setPrs] = useState<PrItem[]>([]);
	const [loading, setLoading] = useState(true);
	const [filter, setFilter] = useState<string>("all");
	const [search, setSearch] = useState("");
	const [selected, setSelected] = useState<PrItem | null>(null);
	const [overrideReason, setOverrideReason] = useState("");
	const [busy, setBusy] = useState(false);

	const load = async () => {
		setLoading(true);
		try {
			const data = await apiFetch<PrItem[]>("/admin/api/prs");
			setPrs(data);
			if (selected) {
				const refreshed = data.find((p) => p.id === selected.id);
				if (refreshed) setSelected(refreshed);
			}
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => {
		void load();
	}, []);

	const filtered = prs.filter((p) => {
		if (filter !== "all" && p.latestDecision !== filter) return false;
		if (search.trim()) {
			const q = search.toLowerCase();
			return (
				p.repoFullName.toLowerCase().includes(q) ||
				String(p.prNumber).includes(q) ||
				p.title.toLowerCase().includes(q) ||
				p.author.toLowerCase().includes(q)
			);
		}
		return true;
	});

	const stats = {
		total: prs.length,
		approved: prs.filter((p) => p.latestDecision === "approved").length,
		changesRequested: prs.filter((p) => p.latestDecision === "changes_requested").length,
		openBlockers: prs.reduce((sum, p) => sum + p.openBlockers, 0),
	};

	const triggerRereview = async (pr: PrItem) => {
		setBusy(true);
		try {
			await apiFetch(`/admin/api/prs/${pr.repoId}/${pr.prNumber}/rereview`, {
				method: "POST",
			});
			await load();
		} finally {
			setBusy(false);
		}
	};

	const overrideDecision = async (pr: PrItem, decision: "approved" | "overridden") => {
		setBusy(true);
		try {
			await apiFetch(`/admin/api/prs/${pr.repoId}/${pr.prNumber}/override`, {
				method: "POST",
				body: JSON.stringify({
					decision,
					reason: overrideReason.trim() || "Admin override from dashboard",
				}),
			});
			setOverrideReason("");
			await load();
		} finally {
			setBusy(false);
		}
	};

	const overrideFinding = async (
		pr: PrItem,
		findingId: string,
		status: "resolved" | "overridden_by_admin",
	) => {
		setBusy(true);
		try {
			await apiFetch(`/admin/api/prs/${pr.repoId}/${pr.prNumber}/override`, {
				method: "POST",
				body: JSON.stringify({
					findingId,
					findingStatus: status,
					reason: overrideReason.trim() || `Finding marked ${status}`,
				}),
			});
			await load();
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-center justify-between gap-4">
				<div>
					<h1 className="text-[24px] font-semibold tracking-[-0.4px] text-[#0F172A] dark:text-[#F1F5F9]">
						Reviews
					</h1>
					<p className="text-[13px] text-[#475569] dark:text-[#94A3B8]">
						Monitor automated pull request reviews, blockers, and continuity SHAs.
					</p>
				</div>
				<button
					onClick={() => void load()}
					className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0F172A] transition-colors hover:bg-[#F1F5F9] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
				>
					<RefreshCw className="h-3.5 w-3.5" />
					Refresh
				</button>
			</div>

			{/* KPI Row */}
			<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
				{[
					{
						label: "Tracked PRs",
						value: stats.total,
						tone: "text-[#0F172A] dark:text-[#F1F5F9]",
					},
					{
						label: "Approved",
						value: stats.approved,
						tone: "text-[#03543F] dark:text-[#6EE7B7]",
					},
					{
						label: "Changes Requested",
						value: stats.changesRequested,
						tone: "text-[#9B1C1C] dark:text-[#FCA5A5]",
					},
					{
						label: "Open Blockers",
						value: stats.openBlockers,
						tone: "text-[#9B1C1C] dark:text-[#FCA5A5]",
					},
				].map((kpi) => (
					<div
						key={kpi.label}
						className="shadow-card rounded-lg border border-[#E2E8F0] bg-white p-4 dark:border-[#1E293B] dark:bg-[#111827]"
					>
						<div className="text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
							{kpi.label}
						</div>
						<div
							className={`tabular-nums mt-1 text-[28px] font-semibold leading-[34px] tracking-[-0.5px] ${kpi.tone}`}
						>
							{kpi.value}
						</div>
					</div>
				))}
			</div>

			{/* Filters */}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex flex-wrap gap-1.5">
					{[
						{ id: "all", label: "All" },
						{ id: "changes_requested", label: "Changes Requested" },
						{ id: "requires_verification", label: "Requires Verification" },
						{ id: "approved", label: "Approved" },
						{ id: "overridden", label: "Overridden" },
					].map((tab) => (
						<button
							key={tab.id}
							onClick={() => setFilter(tab.id)}
							className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors ${
								filter === tab.id
									? "bg-[#2563EB] text-white"
									: "border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F1F5F9] dark:border-[#334155] dark:bg-[#111827] dark:text-[#94A3B8]"
							}`}
						>
							{tab.label}
						</button>
					))}
				</div>
				<input
					value={search}
					onChange={(e) => setSearch(e.target.value)}
					placeholder="Search repo, PR #, author..."
					className="w-full rounded-md border border-[#E2E8F0] bg-white px-3 py-1.5 text-[13px] text-[#0F172A] placeholder:text-[#64748B] focus:border-[#2563EB] focus:outline-none sm:w-64 dark:border-[#334155] dark:bg-[#111827] dark:text-[#F1F5F9]"
				/>
			</div>

			{/* Table */}
			<div className="shadow-card overflow-hidden rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1E293B] dark:bg-[#111827]">
				<div className="overflow-x-auto">
					<table className="w-full text-left text-[13px]">
						<thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#475569] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
							<tr>
								<th className="px-4 py-2.5">Pull request</th>
								<th className="px-4 py-2.5">Branch</th>
								<th className="px-4 py-2.5">Decision</th>
								<th className="px-4 py-2.5">Model</th>
								<th className="px-4 py-2.5">Blockers</th>
								<th className="px-4 py-2.5">Reviewed SHA</th>
								<th className="px-4 py-2.5">Updated</th>
								<th className="px-4 py-2.5 text-right">Action</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
							{loading && (
								<tr>
									<td colSpan={8} className="px-4 py-8 text-center text-[#64748B]">
										Loading reviews...
									</td>
								</tr>
							)}
							{!loading && filtered.length === 0 && (
								<tr>
									<td colSpan={8} className="px-4 py-8 text-center text-[#64748B]">
										No pull requests reviewed yet. Connect a repository and open a PR to get
										started.
									</td>
								</tr>
							)}
							{filtered.map((pr) => (
								<tr
									key={pr.id}
									onClick={() => setSelected(pr)}
									className="cursor-pointer transition-colors hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60"
								>
									<td className="px-4 py-3">
										<div className="flex items-center gap-2">
											<span className="font-mono text-[12px] text-[#475569] dark:text-[#94A3B8]">
												{pr.repoFullName}#{pr.prNumber}
											</span>
										</div>
										<div className="mt-0.5 font-medium text-[#0F172A] dark:text-[#F1F5F9]">
											{pr.title || "(Untitled PR)"}
										</div>
									</td>
									<td className="px-4 py-3 font-mono text-[12px] text-[#475569] dark:text-[#94A3B8]">
										{pr.targetBranch}
									</td>
									<td className="px-4 py-3">
										<DecisionPill decision={pr.latestDecision} />
									</td>
									<td className="px-4 py-3">
										<ModelProfileBadges profiles={pr.modelProfilesUsed} latest={pr.modelProfile} />
									</td>
									<td className="tabular-nums px-4 py-3 font-medium">
										<span
											className={
												pr.openBlockers > 0
													? "text-[#9B1C1C] dark:text-[#FCA5A5]"
													: "text-[#475569] dark:text-[#94A3B8]"
											}
										>
											{pr.openBlockers}
										</span>
									</td>
									<td className="px-4 py-3 font-mono text-[12px] text-[#475569] dark:text-[#94A3B8]">
										{pr.lastReviewedSha ? pr.lastReviewedSha.slice(0, 7) : "—"}
									</td>
									<td className="tabular-nums px-4 py-3 text-[#64748B] dark:text-[#94A3B8]">
										{formatRelativeTime(pr.updatedAt)}
									</td>
									<td className="px-4 py-3 text-right">
										<button
											onClick={(e) => {
												e.stopPropagation();
												setSelected(pr);
											}}
											className="text-[12px] font-medium text-[#2563EB] hover:underline"
										>
											View / Override
										</button>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</div>

			{/* 480px Slide-over Inspection Drawer */}
			{selected && (
				<div
					className="fixed inset-0 z-50 flex justify-end bg-black/25"
					onClick={() => setSelected(null)}
				>
					<div
						className="shadow-drawer flex h-full w-full max-w-[480px] flex-col border-l border-[#E2E8F0] bg-white dark:border-[#1E293B] dark:bg-[#111827]"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="flex items-start justify-between border-b border-[#E2E8F0] p-4 sm:p-5 dark:border-[#1E293B]">
							<div className="min-w-0 pr-3">
								<div className="flex items-center gap-2 font-mono text-[12px] text-[#475569] dark:text-[#94A3B8]">
									<span>
										{selected.repoFullName}#{selected.prNumber}
									</span>
									{selected.prUrl && (
										<a
											href={selected.prUrl}
											target="_blank"
											rel="noreferrer"
											className="text-[#2563EB] hover:underline"
										>
											<ExternalLink className="h-3.5 w-3.5" />
										</a>
									)}
								</div>
								<h2 className="mt-1 truncate text-[16px] font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
									{selected.title || "Pull Request"}
								</h2>
								<div className="mt-2 flex flex-wrap items-center gap-2">
									<DecisionPill decision={selected.latestDecision} />
									<ModelProfileBadges
										profiles={selected.modelProfilesUsed}
										latest={selected.modelProfile}
									/>
									<span className="font-mono text-[12px] text-[#64748B]">
										SHA: {(selected.lastReviewedSha || selected.headSha).slice(0, 7)}
									</span>
								</div>
							</div>
							<button
								onClick={() => setSelected(null)}
								className="rounded-md p-1 text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
							>
								<X className="h-4 w-4" />
							</button>
						</div>

						<div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
							<div className="flex flex-wrap gap-2">
								<button
									disabled={busy}
									onClick={() => void triggerRereview(selected)}
									className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50"
								>
									<RefreshCw className="h-3.5 w-3.5" />
									Trigger Re-Review
								</button>
								<button
									disabled={busy}
									onClick={() => void overrideDecision(selected, "approved")}
									className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-3 py-1.5 text-[12px] font-medium text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-50 dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#F1F5F9]"
								>
									<ShieldCheck className="h-3.5 w-3.5 text-[#2563EB]" />
									Override as Approved
								</button>
							</div>

							<input
								value={overrideReason}
								onChange={(e) => setOverrideReason(e.target.value)}
								placeholder="Optional override reason (recorded in audit log)"
								className="w-full rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-[12px] text-[#0F172A] focus:border-[#2563EB] focus:outline-none dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
							/>

							{selected.reviewRuns && selected.reviewRuns.length > 0 && (
								<div>
									<h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
										Review History ({selected.reviewRuns.length})
									</h3>
									<div className="space-y-1.5">
										{selected.reviewRuns.map((run, idx) => (
											<div
												key={`${run.headSha ?? "run"}-${run.createdAt}-${idx}`}
												className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[12px] dark:border-[#1E293B] dark:bg-[#0F172A]"
											>
												<div className="flex flex-wrap items-center gap-1.5">
													<ModelProfileBadges
														profiles={run.modelProfile ? [run.modelProfile] : []}
														latest={run.modelProfile}
													/>
													<span className="font-mono text-[11px] text-[#475569] dark:text-[#94A3B8]">
														{run.isDelta ? "delta" : "full"}
													</span>
													{run.headSha && (
														<span className="font-mono text-[11px] text-[#64748B]">
															· {run.headSha.slice(0, 7)}
														</span>
													)}
													{run.verdict && (
														<span className="text-[11px] text-[#475569] dark:text-[#94A3B8]">
															· {run.verdict.replace(/_/g, " ")}
														</span>
													)}
												</div>
												<div className="tabular-nums flex items-center gap-2 text-[11px] text-[#64748B]">
													{run.totalInputTokens !== null && run.totalOutputTokens !== null && (
														<span>
															{run.totalInputTokens.toLocaleString()} in /{" "}
															{run.totalOutputTokens.toLocaleString()} out
														</span>
													)}
													<span title={new Date(run.createdAt).toLocaleString()}>
														{formatRelativeTime(run.createdAt)}
													</span>
												</div>
											</div>
										))}
									</div>
								</div>
							)}

							{selected.linkedIssues.length > 0 && (
								<div>
									<h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
										Linked Issues & Acceptance Criteria
									</h3>
									<div className="space-y-2">
										{selected.linkedIssues.map((issue) => (
											<div
												key={issue.id}
												className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[12px] dark:border-[#1E293B] dark:bg-[#0F172A]"
											>
												<div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
													{issue.id}: {issue.title}
												</div>
												{issue.acceptance_criteria.length > 0 && (
													<ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[#475569] dark:text-[#94A3B8]">
														{issue.acceptance_criteria.map((ac, i) => (
															<li key={i}>{ac}</li>
														))}
													</ul>
												)}
											</div>
										))}
									</div>
								</div>
							)}

							<div>
								<h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
									Findings ({selected.findings.length})
								</h3>
								{selected.findings.length === 0 ? (
									<p className="text-[13px] text-[#64748B]">No findings recorded for this PR.</p>
								) : (
									<div className="space-y-2.5">
										{[...selected.findings]
											.sort((a, b) => {
												const aOpen = a.status === "open" ? 0 : 1;
												const bOpen = b.status === "open" ? 0 : 1;
												if (aOpen !== bOpen) return aOpen - bOpen;
												return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
											})
											.map((f) => {
												const createdMs = new Date(f.createdAt).getTime();
												const updatedMs = new Date(f.updatedAt).getTime();
												const showUpdated = updatedMs - createdMs > 60_000;
												return (
													<div
														key={f.id}
														className="rounded-md border border-[#E2E8F0] bg-white p-3 text-[12px] dark:border-[#1E293B] dark:bg-[#0F172A]"
													>
														<div className="flex items-center justify-between gap-2">
															<div className="flex items-center gap-1.5">
																<SeverityPill severity={f.severity} />
																<span className="font-mono text-[11px] text-[#64748B]">
																	{f.source}
																</span>
															</div>
															<span className="font-mono text-[11px] text-[#64748B]">
																{f.status}
															</span>
														</div>
														<div className="mt-1.5 font-medium text-[#0F172A] dark:text-[#F1F5F9]">
															{f.title}
														</div>
														{f.filePath && (
															<div className="mt-0.5 font-mono text-[11px] text-[#475569] dark:text-[#94A3B8]">
																{f.filePath}
																{f.line ? `:${f.line}` : ""}
															</div>
														)}
														{f.description && (
															<p className="mt-1 text-[#475569] dark:text-[#94A3B8]">
																{f.description}
															</p>
														)}
														{f.evidence && (
															<p className="mt-1 italic text-[#64748B]">Evidence: {f.evidence}</p>
														)}
														<div className="tabular-nums mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
															<span className="flex flex-wrap items-center gap-1.5">
																<span title={new Date(f.createdAt).toLocaleString()}>
																	{formatRelativeTime(f.createdAt)}
																</span>
																{showUpdated && (
																	<span title={new Date(f.updatedAt).toLocaleString()}>
																		· Updated {formatRelativeTime(f.updatedAt)}
																	</span>
																)}
															</span>
															{f.status === "open" && (
																<div className="flex gap-2">
																	<button
																		disabled={busy}
																		onClick={() => void overrideFinding(selected, f.id, "resolved")}
																		className="font-medium text-[#03543F] hover:underline dark:text-[#6EE7B7]"
																	>
																		Mark resolved
																	</button>
																	<button
																		disabled={busy}
																		onClick={() =>
																			void overrideFinding(selected, f.id, "overridden_by_admin")
																		}
																		className="font-medium text-[#2563EB] hover:underline"
																	>
																		Override
																	</button>
																</div>
															)}
														</div>
													</div>
												);
											})}
									</div>
								)}
							</div>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
