import { Archive, FileText, Pencil, RotateCcw, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { apiFetch, formatRelativeTime, type KbDocItem, type RepoItem } from "../api";

export function KnowledgeBaseView() {
	const [docs, setDocs] = useState<KbDocItem[]>([]);
	const [repos, setRepos] = useState<RepoItem[]>([]);
	const [loading, setLoading] = useState(true);
	const [showUpload, setShowUpload] = useState(false);

	const [title, setTitle] = useState("");
	const [scope, setScope] = useState<"org" | "repo" | "service">("org");
	const [selectedRepoIds, setSelectedRepoIds] = useState<string[]>([]);
	const [category, setCategory] = useState<
		"prd" | "policy" | "architecture" | "convention" | "pricing" | "admin_note"
	>("policy");
	const [supersedesDocId, setSupersedesDocId] = useState("");
	const [content, setContent] = useState("");
	const [file, setFile] = useState<File | null>(null);
	const [uploadError, setUploadError] = useState<string | null>(null);

	const [editingDocId, setEditingDocId] = useState<string | null>(null);
	const [editingRepoIds, setEditingRepoIds] = useState<string[]>([]);
	const [savingRepos, setSavingRepos] = useState(false);

	const repoNameMap = new Map(repos.map((r) => [r.id, r.fullName]));

	const toggleRepoSelection = (list: string[], id: string): string[] =>
		list.includes(id) ? list.filter((item) => item !== id) : [...list, id];

	const load = async () => {
		setLoading(true);
		try {
			const [kbData, repoData] = await Promise.all([
				apiFetch<KbDocItem[]>("/admin/api/kb"),
				apiFetch<RepoItem[]>("/admin/api/repos"),
			]);
			setDocs(kbData);
			setRepos(repoData);
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => {
		void load();
	}, []);

	const handleUpload = async (e: React.FormEvent) => {
		e.preventDefault();
		setUploadError(null);
		if (scope !== "org" && selectedRepoIds.length === 0) {
			setUploadError("Select at least one repository for repo or service-scoped documents.");
			return;
		}
		if (file) {
			const fd = new FormData();
			fd.append("title", title.trim());
			fd.append("scope", scope);
			if (scope !== "org") {
				fd.append("repoIds", JSON.stringify(selectedRepoIds));
			}
			fd.append("category", category);
			fd.append("status", "active");
			if (supersedesDocId) fd.append("supersedesDocId", supersedesDocId);
			fd.append("file", file);
			await apiFetch("/admin/api/kb", { method: "POST", body: fd });
		} else {
			await apiFetch("/admin/api/kb", {
				method: "POST",
				body: JSON.stringify({
					title: title.trim(),
					scope,
					repoIds: scope === "org" ? [] : selectedRepoIds,
					category,
					status: "active",
					supersedesDocId: supersedesDocId || null,
					content,
				}),
			});
		}
		setTitle("");
		setContent("");
		setFile(null);
		setSelectedRepoIds([]);
		setSupersedesDocId("");
		setShowUpload(false);
		await load();
	};

	const startEditRepos = (doc: KbDocItem) => {
		setEditingDocId(doc.id);
		setEditingRepoIds(
			doc.repoIds && doc.repoIds.length > 0 ? [...doc.repoIds] : doc.repoId ? [doc.repoId] : [],
		);
	};

	const saveEditRepos = async (doc: KbDocItem) => {
		if (editingRepoIds.length === 0) return;
		setSavingRepos(true);
		try {
			await apiFetch(`/admin/api/kb/${doc.id}`, {
				method: "PATCH",
				body: JSON.stringify({ repoIds: editingRepoIds }),
			});
			setEditingDocId(null);
			await load();
		} finally {
			setSavingRepos(false);
		}
	};

	const toggleStatus = async (doc: KbDocItem) => {
		const next = doc.status === "active" ? "retired" : "active";
		await apiFetch(`/admin/api/kb/${doc.id}`, {
			method: "PATCH",
			body: JSON.stringify({ status: next }),
		});
		await load();
	};

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-center justify-between gap-4">
				<div>
					<h1 className="text-[24px] font-semibold tracking-[-0.4px] text-[#0F172A] dark:text-[#F1F5F9]">
						Knowledge Base
					</h1>
					<p className="text-[13px] text-[#475569] dark:text-[#94A3B8]">
						Manage versioned PRDs, policies, and architecture notes. Only active documents are
						retrieved during reviews.
					</p>
				</div>
				<button
					onClick={() => setShowUpload((v) => !v)}
					className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3 py-1.5 text-[13px] font-medium text-white hover:bg-[#1D4ED8]"
				>
					<Upload className="h-4 w-4" />
					Upload Document
				</button>
			</div>

			{showUpload && (
				<form
					onSubmit={(e) => void handleUpload(e)}
					className="shadow-card space-y-4 rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1E293B] dark:bg-[#111827]"
				>
					<div className="grid gap-4 md:grid-cols-2">
						<div>
							<label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
								Document Title
							</label>
							<input
								required
								value={title}
								onChange={(e) => setTitle(e.target.value)}
								placeholder="Billing Entitlement Policy v2"
								className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
							/>
						</div>
						<div>
							<label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
								Category
							</label>
							<select
								value={category}
								onChange={(e) => setCategory(e.target.value as typeof category)}
								className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
							>
								<option value="policy">policy</option>
								<option value="prd">prd</option>
								<option value="architecture">architecture</option>
								<option value="convention">convention</option>
								<option value="pricing">pricing</option>
								<option value="admin_note">admin_note</option>
							</select>
						</div>
						<div>
							<label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
								Scope
							</label>
							<select
								value={scope}
								onChange={(e) => setScope(e.target.value as typeof scope)}
								className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
							>
								<option value="org">org (global)</option>
								<option value="repo">repo</option>
								<option value="service">service</option>
							</select>
						</div>
						<div>
							<label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
								Supersedes (optional — retires previous doc)
							</label>
							<select
								value={supersedesDocId}
								onChange={(e) => setSupersedesDocId(e.target.value)}
								className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
							>
								<option value="">None</option>
								{docs
									.filter((d) => d.status === "active")
									.map((d) => (
										<option key={d.id} value={d.id}>
											{d.title}
										</option>
									))}
							</select>
						</div>
						{scope !== "org" && (
							<div>
								<label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
									Repositories ({selectedRepoIds.length} selected)
								</label>
								<div className="max-h-36 space-y-1.5 overflow-y-auto rounded-md border border-[#E2E8F0] p-2.5 dark:border-[#334155] dark:bg-[#0F172A]">
									{repos.length === 0 && (
										<div className="text-[12px] text-[#64748B]">No repositories configured.</div>
									)}
									{repos.map((r) => (
										<label
											key={r.id}
											className="flex cursor-pointer items-center gap-2 text-[12px] text-[#0F172A] dark:text-[#E2E8F0]"
										>
											<input
												type="checkbox"
												checked={selectedRepoIds.includes(r.id)}
												onChange={() =>
													setSelectedRepoIds((prev) => toggleRepoSelection(prev, r.id))
												}
												className="h-3.5 w-3.5 rounded border-[#CBD5E1] text-[#2563EB]"
											/>
											<span className="font-mono">{r.fullName}</span>
										</label>
									))}
								</div>
								{uploadError && (
									<p className="mt-1 text-[12px] text-[#DC2626] dark:text-[#F87171]">
										{uploadError}
									</p>
								)}
							</div>
						)}
						<div>
							<label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
								File (.pdf, .docx, .md, .txt)
							</label>
							<input
								type="file"
								accept=".pdf,.docx,.md,.txt"
								onChange={(e) => setFile(e.target.files?.[0] ?? null)}
								className="w-full text-[13px]"
							/>
						</div>
					</div>
					{!file && (
						<div>
							<label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
								Or paste Markdown / text content
							</label>
							<textarea
								required={!file}
								rows={4}
								value={content}
								onChange={(e) => setContent(e.target.value)}
								placeholder="# Policy Heading&#10;Write clear, verifiable business rules..."
								className="w-full rounded-md border border-[#E2E8F0] px-3 py-2 font-mono text-[12px] dark:border-[#334155] dark:bg-[#0F172A]"
							/>
						</div>
					)}
					<div className="flex justify-end gap-2">
						<button
							type="button"
							onClick={() => setShowUpload(false)}
							className="rounded-md border border-[#E2E8F0] px-3 py-1.5 text-[13px] font-medium dark:border-[#334155]"
						>
							Cancel
						</button>
						<button
							type="submit"
							className="rounded-md bg-[#2563EB] px-4 py-1.5 text-[13px] font-medium text-white hover:bg-[#1D4ED8]"
						>
							Save & Ingest
						</button>
					</div>
				</form>
			)}

			<div className="shadow-card overflow-hidden rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1E293B] dark:bg-[#111827]">
				<div className="overflow-x-auto">
					<table className="w-full text-left text-[13px]">
						<thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#475569] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
							<tr>
								<th className="px-4 py-2.5">Title</th>
								<th className="px-4 py-2.5">Scope</th>
								<th className="px-4 py-2.5">Category</th>
								<th className="px-4 py-2.5">Status</th>
								<th className="px-4 py-2.5">Chunks</th>
								<th className="px-4 py-2.5">Updated</th>
								<th className="px-4 py-2.5 text-right">Action</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
							{loading && (
								<tr>
									<td colSpan={7} className="px-4 py-8 text-center text-[#64748B]">
										Loading knowledge base...
									</td>
								</tr>
							)}
							{!loading && docs.length === 0 && (
								<tr>
									<td colSpan={7} className="px-4 py-8 text-center text-[#64748B]">
										No documents uploaded yet.
									</td>
								</tr>
							)}
							{docs.map((doc) => (
								<tr key={doc.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60">
									<td className="px-4 py-3">
										<div className="flex items-center gap-2 font-medium">
											<FileText className="h-4 w-4 text-[#2563EB]" />
											{doc.title}
										</div>
										{doc.sourceFilename && (
											<div className="font-mono text-[11px] text-[#64748B]">
												{doc.sourceFilename}
											</div>
										)}
									</td>
									<td className="px-4 py-3 text-[12px]">
										<div className="font-mono">{doc.scope}</div>
										{doc.scope !== "org" && editingDocId !== doc.id && (
											<div className="mt-1 flex flex-wrap items-center gap-1">
												{(doc.repoIds?.length ? doc.repoIds : doc.repoId ? [doc.repoId] : []).map(
													(rid) => (
														<span
															key={rid}
															className="inline-flex rounded border border-[#CBD5E1] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] text-[#334155] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]"
														>
															{repoNameMap.get(rid) ?? rid.slice(0, 8)}
														</span>
													),
												)}
												<button
													type="button"
													onClick={() => startEditRepos(doc)}
													className="inline-flex items-center gap-0.5 text-[11px] text-[#2563EB] hover:underline"
												>
													<Pencil className="h-3 w-3" />
													Edit
												</button>
											</div>
										)}
										{doc.scope !== "org" && editingDocId === doc.id && (
											<div className="mt-1.5 space-y-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2 dark:border-[#334155] dark:bg-[#0F172A]">
												<div className="max-h-28 space-y-1 overflow-y-auto">
													{repos.map((r) => (
														<label
															key={r.id}
															className="flex cursor-pointer items-center gap-1.5 text-[11px]"
														>
															<input
																type="checkbox"
																checked={editingRepoIds.includes(r.id)}
																onChange={() =>
																	setEditingRepoIds((prev) => toggleRepoSelection(prev, r.id))
																}
																className="h-3 w-3 rounded border-[#CBD5E1] text-[#2563EB]"
															/>
															<span className="font-mono">{r.fullName}</span>
														</label>
													))}
												</div>
												<div className="flex items-center gap-2 pt-1">
													<button
														type="button"
														disabled={savingRepos || editingRepoIds.length === 0}
														onClick={() => void saveEditRepos(doc)}
														className="rounded bg-[#2563EB] px-2 py-0.5 text-[11px] font-medium text-white disabled:opacity-50"
													>
														{savingRepos ? "Saving..." : "Save"}
													</button>
													<button
														type="button"
														onClick={() => setEditingDocId(null)}
														className="text-[11px] text-[#64748B] hover:underline"
													>
														Cancel
													</button>
												</div>
											</div>
										)}
									</td>
									<td className="px-4 py-3 font-mono text-[12px]">{doc.category}</td>
									<td className="px-4 py-3">
										<span
											className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${
												doc.status === "active"
													? "border-[#31C48D] bg-[#DEF7EC] text-[#03543F] dark:border-[#059669] dark:bg-[#064E3B]/60 dark:text-[#A7F3D0]"
													: "border-[#E2E8F0] bg-[#F1F5F9] text-[#475569] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#94A3B8]"
											}`}
										>
											{doc.status}
										</span>
									</td>
									<td className="tabular-nums px-4 py-3">{doc.chunkCount}</td>
									<td className="tabular-nums px-4 py-3 text-[#64748B]">
										{formatRelativeTime(doc.updatedAt)}
									</td>
									<td className="px-4 py-3 text-right">
										<button
											onClick={() => void toggleStatus(doc)}
											className="inline-flex items-center gap-1 text-[12px] font-medium text-[#2563EB] hover:underline"
										>
											{doc.status === "active" ? (
												<>
													<Archive className="h-3.5 w-3.5" />
													Retire
												</>
											) : (
												<>
													<RotateCcw className="h-3.5 w-3.5" />
													Activate
												</>
											)}
										</button>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</div>
		</div>
	);
}
