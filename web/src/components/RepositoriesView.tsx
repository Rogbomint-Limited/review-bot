import { Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch, type RepoDependencyItem, type RepoItem } from '../api';

export function RepositoriesView() {
  const [repos, setRepos] = useState<RepoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingRepoId, setEditingRepoId] = useState<string | null>(null);
  const [selectedRepo, setSelectedRepo] = useState<RepoItem | null>(null);
  const [deps, setDeps] = useState<RepoDependencyItem[]>([]);

  const [form, setForm] = useState({
    fullName: '',
    provider: 'github' as 'github' | 'gitlab' | 'bitbucket',
    installationId: '',
    token: '',
    watchedBranches: 'dev',
    ignoredPaths: '**/*.lock, **/dist/**, **/*.min.js',
    policyInstructions: '',
    requireLinkedIssue: true,
    defaultModelProfile: 'fast' as 'fast' | 'deep',
  });

  const [depForm, setDepForm] = useState({
    targetRepoId: '',
    relationship: 'calls_http_api',
    contractHint: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<RepoItem[]>('/admin/api/repos');
      setRepos(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const loadDeps = async (repo: RepoItem) => {
    setError(null);
    setSelectedRepo(repo);
    try {
      const data = await apiFetch<RepoDependencyItem[]>(`/admin/api/repos/${repo.id}/dependencies`);
      setDeps(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dependencies');
    }
  };

  const resetForm = () => {
    setEditingRepoId(null);
    setShowAdd(false);
    setForm({
      fullName: '',
      provider: 'github',
      installationId: '',
      token: '',
      watchedBranches: 'dev',
      ignoredPaths: '**/*.lock, **/dist/**, **/*.min.js',
      policyInstructions: '',
      requireLinkedIssue: true,
      defaultModelProfile: 'fast',
    });
  };

  const startEdit = (repo: RepoItem) => {
    setError(null);
    setEditingRepoId(repo.id);
    setForm({
      fullName: repo.fullName,
      provider: repo.provider,
      installationId: repo.installationId ?? '',
      token: '',
      watchedBranches: repo.watchedBranches.join(', '),
      ignoredPaths: repo.ignoredPaths.join(', '),
      policyInstructions: repo.policyInstructions,
      requireLinkedIssue: repo.requireLinkedIssue,
      defaultModelProfile: repo.defaultModelProfile,
    });
    setShowAdd(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload = {
        fullName: form.fullName.trim(),
        provider: form.provider,
        installationId: form.installationId.trim() || null,
        ...(form.token.trim() ? { token: form.token.trim() } : {}),
        watchedBranches: form.watchedBranches.split(',').map((s) => s.trim()).filter(Boolean),
        ignoredPaths: form.ignoredPaths.split(',').map((s) => s.trim()).filter(Boolean),
        policyInstructions: form.policyInstructions,
        requireLinkedIssue: form.requireLinkedIssue,
        defaultModelProfile: form.defaultModelProfile,
      };
      if (editingRepoId) {
        await apiFetch(`/admin/api/repos/${editingRepoId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/admin/api/repos', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      resetForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save repository');
    } finally {
      setSaving(false);
    }
  };

  const handleAddDep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRepo || !depForm.targetRepoId) return;
    setError(null);
    try {
      await apiFetch(`/admin/api/repos/${selectedRepo.id}/dependencies`, {
        method: 'POST',
        body: JSON.stringify(depForm),
      });
      setDepForm({ targetRepoId: '', relationship: 'calls_http_api', contractHint: '' });
      await loadDeps(selectedRepo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add dependency');
    }
  };

  const handleDeleteRepo = async (id: string) => {
    setError(null);
    try {
      await apiFetch(`/admin/api/repos/${id}`, { method: 'DELETE' });
      if (selectedRepo?.id === id) {
        setSelectedRepo(null);
        setDeps([]);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete repository');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.4px] text-[#0F172A] dark:text-[#F1F5F9]">
            Repositories
          </h1>
          <p className="text-[13px] text-[#475569] dark:text-[#94A3B8]">
            Configure watched branches, ignored paths, model profiles, and cross-repo dependencies.
          </p>
        </div>
        <button
          onClick={() => (showAdd ? resetForm() : setShowAdd(true))}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3 py-1.5 text-[13px] font-medium text-white hover:bg-[#1D4ED8]"
        >
          <Plus className="h-4 w-4" />
          Connect Repository
        </button>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-md border border-[#F98080] bg-[#FDE8E8] px-3 py-2 text-[13px] text-[#9B1C1C] dark:border-[#DC2626] dark:bg-[#7F1D1D]/40 dark:text-[#FECACA]">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="ml-3 text-[12px] font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="shadow-card space-y-4 rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1E293B] dark:bg-[#111827]"
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
                Repository Full Name
              </label>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="org/service-a"
                className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 font-mono text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
                Watched Branches (comma-separated)
              </label>
              <input
                value={form.watchedBranches}
                onChange={(e) => setForm({ ...form, watchedBranches: e.target.value })}
                className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 font-mono text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
                GitHub App Installation ID (optional)
              </label>
              <input
                value={form.installationId}
                onChange={(e) => setForm({ ...form, installationId: e.target.value })}
                placeholder="12345678"
                className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 font-mono text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
                PAT Token Fallback (encrypted at rest)
              </label>
              <input
                type="password"
                value={form.token}
                onChange={(e) => setForm({ ...form, token: e.target.value })}
                placeholder="ghp_..."
                className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 font-mono text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
                Default Model Profile
              </label>
              <select
                value={form.defaultModelProfile}
                onChange={(e) => setForm({ ...form, defaultModelProfile: e.target.value as 'fast' | 'deep' })}
                className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
              >
                <option value="fast">fast (auto-escalates on high-risk)</option>
                <option value="deep">deep (always)</option>
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={form.requireLinkedIssue}
                  onChange={(e) => setForm({ ...form, requireLinkedIssue: e.target.checked })}
                  className="rounded border-[#E2E8F0] text-[#2563EB]"
                />
                Require linked issue before reviewing
              </label>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[#475569] dark:text-[#94A3B8]">
              Repo Policy Instructions
            </label>
            <textarea
              rows={2}
              value={form.policyInstructions}
              onChange={(e) => setForm({ ...form, policyInstructions: e.target.value })}
              placeholder="e.g. All billing routes must verify entitlement balance server-side."
              className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={resetForm}
              className="rounded-md border border-[#E2E8F0] px-3 py-1.5 text-[13px] font-medium dark:border-[#334155]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-[#2563EB] px-4 py-1.5 text-[13px] font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingRepoId ? 'Update Repository' : 'Save Repository'}
            </button>
          </div>
        </form>
      )}

      <div className="shadow-card overflow-hidden rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1E293B] dark:bg-[#111827]">
        <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#475569] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
            <tr>
              <th className="px-4 py-2.5">Repository</th>
              <th className="px-4 py-2.5">Watched branches</th>
              <th className="px-4 py-2.5">Model</th>
              <th className="px-4 py-2.5">Issue gate</th>
              <th className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
            {loading && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#64748B]">
                  Loading repositories...
                </td>
              </tr>
            )}
            {!loading && repos.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#64748B]">
                  No repositories connected yet.
                </td>
              </tr>
            )}
            {repos.map((repo) => (
              <tr key={repo.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60">
                <td className="px-4 py-3 font-mono font-medium">{repo.fullName}</td>
                <td className="px-4 py-3 font-mono text-[12px] text-[#475569] dark:text-[#94A3B8]">
                  {repo.watchedBranches.join(', ')}
                </td>
                <td className="px-4 py-3 font-mono text-[12px]">{repo.defaultModelProfile}</td>
                <td className="px-4 py-3 text-[12px]">
                  {repo.requireLinkedIssue ? 'Required' : 'Optional'}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-3">
                    <button
                      onClick={() => startEdit(repo)}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-[#475569] hover:text-[#2563EB] dark:text-[#94A3B8]"
                      title="Edit repository"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      onClick={() => void loadDeps(repo)}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-[#2563EB] hover:underline"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      Dependencies
                    </button>
                    <button
                      onClick={() => void handleDeleteRepo(repo.id)}
                      className="text-[#9B1C1C] hover:opacity-75"
                      title="Delete repository"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {selectedRepo && (
        <div className="shadow-card space-y-4 rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1E293B] dark:bg-[#111827]">
          <h2 className="text-[15px] font-semibold">
            Cross-Repo Dependencies for <span className="font-mono">{selectedRepo.fullName}</span>
          </h2>
          {deps.length === 0 ? (
            <p className="text-[13px] text-[#64748B]">No dependencies linked yet.</p>
          ) : (
            <ul className="divide-y divide-[#E2E8F0] text-[13px] dark:divide-[#1E293B]">
              {deps.map((d) => (
                <li key={d.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-mono font-medium">{d.targetFullName}</span>{' '}
                    <span className="text-[#64748B]">({d.relationship})</span>
                    {d.contractHint && (
                      <div className="font-mono text-[12px] text-[#475569]">{d.contractHint}</div>
                    )}
                  </div>
                  <button
                    onClick={async () => {
                      setError(null);
                      try {
                        await apiFetch(`/admin/api/repos/${selectedRepo.id}/dependencies/${d.id}`, {
                          method: 'DELETE',
                        });
                        await loadDeps(selectedRepo);
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Failed to remove dependency');
                      }
                    }}
                    className="text-[#9B1C1C] hover:underline"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={(e) => void handleAddDep(e)} className="grid gap-3 md:grid-cols-4">
            <select
              required
              value={depForm.targetRepoId}
              onChange={(e) => setDepForm({ ...depForm, targetRepoId: e.target.value })}
              className="rounded-md border border-[#E2E8F0] px-2.5 py-1.5 text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
            >
              <option value="">Target repo...</option>
              {repos
                .filter((r) => r.id !== selectedRepo.id)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fullName}
                  </option>
                ))}
            </select>
            <input
              value={depForm.relationship}
              onChange={(e) => setDepForm({ ...depForm, relationship: e.target.value })}
              placeholder="calls_http_api"
              className="rounded-md border border-[#E2E8F0] px-2.5 py-1.5 font-mono text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
            />
            <input
              value={depForm.contractHint}
              onChange={(e) => setDepForm({ ...depForm, contractHint: e.target.value })}
              placeholder="openapi/payments.yaml"
              className="rounded-md border border-[#E2E8F0] px-2.5 py-1.5 font-mono text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
            />
            <button
              type="submit"
              className="rounded-md bg-[#2563EB] px-3 py-1.5 text-[13px] font-medium text-white hover:bg-[#1D4ED8]"
            >
              Add Link
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
