import { Check, Copy, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiFetch, formatRelativeTime, type AuditLogItem } from "../api";

export function AuditLogView() {
	const [items, setItems] = useState<AuditLogItem[]>([]);
	const [total, setTotal] = useState(0);
	const [loading, setLoading] = useState(true);
	const [actionFilter, setActionFilter] = useState("");
	const [selected, setSelected] = useState<AuditLogItem | null>(null);
	const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
	const copyTimerRef = useRef<number | null>(null);

	const clearCopyTimer = () => {
		if (copyTimerRef.current !== null) {
			window.clearTimeout(copyTimerRef.current);
			copyTimerRef.current = null;
		}
	};

	const load = async (action = actionFilter) => {
		setLoading(true);
		try {
			const qs = action ? `?action=${encodeURIComponent(action)}&limit=100` : "?limit=100";
			const data = await apiFetch<{ items: AuditLogItem[]; total: number }>(
				`/admin/api/audit${qs}`,
			);
			setItems(data.items);
			setTotal(data.total);
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => {
		void load();
	}, []);

	useEffect(() => {
		return () => clearCopyTimer();
	}, []);

	useEffect(() => {
		clearCopyTimer();
		setCopyState("idle");
	}, [selected?.id]);

	useEffect(() => {
		if (!selected) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") setSelected(null);
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [selected]);

	const copyDetails = async () => {
		if (!selected) return;
		try {
			await navigator.clipboard.writeText(JSON.stringify(selected.details, null, 2));
			setCopyState("copied");
		} catch {
			setCopyState("error");
		}
		clearCopyTimer();
		copyTimerRef.current = window.setTimeout(() => {
			setCopyState("idle");
			copyTimerRef.current = null;
		}, 1500);
	};

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-center justify-between gap-4">
				<div>
					<h1 className="text-[24px] font-semibold tracking-[-0.4px] text-[#0F172A] dark:text-[#F1F5F9]">
						Audit Log
					</h1>
					<p className="text-[13px] text-[#475569] dark:text-[#94A3B8]">
						Immutable trail of reviews, KB changes, overrides, and webhook deliveries ({total}{" "}
						total). Click any row to view full details.
					</p>
				</div>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						void load(actionFilter);
					}}
					className="flex w-full items-center gap-2 sm:w-auto"
				>
					<input
						value={actionFilter}
						onChange={(e) => setActionFilter(e.target.value)}
						placeholder="Filter by action (e.g. review.published)"
						className="w-full rounded-md border border-[#E2E8F0] bg-white px-3 py-1.5 font-mono text-[12px] sm:w-64 dark:border-[#334155] dark:bg-[#111827]"
					/>
					<button
						type="submit"
						className="shrink-0 rounded-md bg-[#2563EB] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#1D4ED8]"
					>
						Apply
					</button>
				</form>
			</div>

			<div className="shadow-card overflow-hidden rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1E293B] dark:bg-[#111827]">
				<div className="overflow-x-auto">
					<table className="w-full text-left text-[13px]">
						<thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#475569] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
							<tr>
								<th className="px-4 py-2.5">Time</th>
								<th className="px-4 py-2.5">Actor</th>
								<th className="px-4 py-2.5">Action</th>
								<th className="px-4 py-2.5">PR</th>
								<th className="px-4 py-2.5">Details</th>
								<th className="px-4 py-2.5 text-right">Inspect</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
							{loading && (
								<tr>
									<td colSpan={6} className="px-4 py-8 text-center text-[#64748B]">
										Loading audit logs...
									</td>
								</tr>
							)}
							{!loading && items.length === 0 && (
								<tr>
									<td colSpan={6} className="px-4 py-8 text-center text-[#64748B]">
										No audit events recorded yet.
									</td>
								</tr>
							)}
							{items.map((item) => (
								<tr
									key={item.id}
									onClick={() => setSelected(item)}
									onKeyDown={(e) => {
										if (e.key === "Enter" || e.key === " ") {
											e.preventDefault();
											setSelected(item);
										}
									}}
									tabIndex={0}
									className="cursor-pointer hover:bg-[#F8FAFC] focus:bg-[#F8FAFC] focus:outline-none dark:hover:bg-[#1E293B]/60 dark:focus:bg-[#1E293B]/60"
								>
									<td
										className="tabular-nums whitespace-nowrap px-4 py-3 text-[12px] text-[#64748B]"
										title={new Date(item.createdAt).toLocaleString()}
									>
										{formatRelativeTime(item.createdAt)}
									</td>
									<td className="px-4 py-3 font-mono text-[12px]">{item.actor}</td>
									<td className="px-4 py-3 font-mono text-[12px] text-[#2563EB]">{item.action}</td>
									<td className="tabular-nums px-4 py-3 font-mono text-[12px]">
										{item.prNumber ? `#${item.prNumber}` : "—"}
									</td>
									<td className="max-w-md truncate px-4 py-3 font-mono text-[11px] text-[#475569] dark:text-[#94A3B8]">
										{JSON.stringify(item.details)}
									</td>
									<td className="whitespace-nowrap px-4 py-3 text-right">
										<button
											type="button"
											onClick={(e) => {
												e.stopPropagation();
												setSelected(item);
											}}
											className="text-[12px] font-medium text-[#2563EB] hover:underline"
										>
											View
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
								<div className="font-mono text-[13px] font-semibold text-[#2563EB]">
									{selected.action}
								</div>
								<div className="tabular-nums mt-1 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
									{new Date(selected.createdAt).toLocaleString()} (
									{formatRelativeTime(selected.createdAt)})
								</div>
							</div>
							<button
								type="button"
								onClick={() => setSelected(null)}
								aria-label="Close details drawer"
								className="rounded-md p-1 text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
							>
								<X className="h-4 w-4" />
							</button>
						</div>

						<div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
							<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[12px] dark:border-[#1E293B] dark:bg-[#0F172A]">
								<dt className="font-medium text-[#64748B] dark:text-[#94A3B8]">Event ID</dt>
								<dd className="break-all font-mono text-[#0F172A] dark:text-[#F1F5F9]">
									{selected.id}
								</dd>
								<dt className="font-medium text-[#64748B] dark:text-[#94A3B8]">Actor</dt>
								<dd className="font-mono text-[#0F172A] dark:text-[#F1F5F9]">{selected.actor}</dd>
								<dt className="font-medium text-[#64748B] dark:text-[#94A3B8]">PR Number</dt>
								<dd className="tabular-nums font-mono text-[#0F172A] dark:text-[#F1F5F9]">
									{selected.prNumber ? `#${selected.prNumber}` : "—"}
								</dd>
								<dt className="font-medium text-[#64748B] dark:text-[#94A3B8]">Repo ID</dt>
								<dd className="break-all font-mono text-[#0F172A] dark:text-[#F1F5F9]">
									{selected.repoId ?? "—"}
								</dd>
							</dl>

							<div>
								<div className="mb-2 flex items-center justify-between">
									<h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
										Details (JSON)
									</h3>
									<button
										type="button"
										onClick={() => void copyDetails()}
										className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-medium text-[#475569] hover:bg-[#F1F5F9] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1] dark:hover:bg-[#334155]"
									>
										{copyState === "copied" ? (
											<>
												<Check className="h-3 w-3 text-[#059669]" />
												Copied
											</>
										) : copyState === "error" ? (
											<span className="text-[#DC2626] dark:text-[#F87171]">Copy failed</span>
										) : (
											<>
												<Copy className="h-3 w-3" />
												Copy JSON
											</>
										)}
									</button>
								</div>
								<pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-mono text-[12px] leading-relaxed text-[#0F172A] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#E2E8F0]">
									{JSON.stringify(selected.details, null, 2)}
								</pre>
							</div>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
