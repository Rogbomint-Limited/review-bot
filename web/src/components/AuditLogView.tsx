import { useEffect, useState } from 'react';
import { apiFetch, formatRelativeTime, type AuditLogItem } from '../api';

export function AuditLogView() {
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('');

  const load = async (action = actionFilter) => {
    setLoading(true);
    try {
      const qs = action ? `?action=${encodeURIComponent(action)}&limit=100` : '?limit=100';
      const data = await apiFetch<{ items: AuditLogItem[]; total: number }>(`/admin/api/audit${qs}`);
      setItems(data.items);
      setTotal(data.total);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.4px] text-[#0F172A] dark:text-[#F1F5F9]">
            Audit Log
          </h1>
          <p className="text-[13px] text-[#475569] dark:text-[#94A3B8]">
            Immutable trail of reviews, KB changes, overrides, and webhook deliveries ({total} total).
          </p>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <input
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Filter by action (e.g. review.published)"
            className="w-full rounded-md border border-[#E2E8F0] bg-white px-3 py-1.5 font-mono text-[12px] sm:w-64 dark:border-[#334155] dark:bg-[#111827]"
          />
          <button
            onClick={() => void load(actionFilter)}
            className="shrink-0 rounded-md bg-[#2563EB] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#1D4ED8]"
          >
            Apply
          </button>
        </div>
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
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
            {loading && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#64748B]">
                  Loading audit logs...
                </td>
              </tr>
            )}
            {!loading && items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#64748B]">
                  No audit events recorded yet.
                </td>
              </tr>
            )}
            {items.map((item) => (
              <tr key={item.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60">
                <td className="tabular-nums whitespace-nowrap px-4 py-3 text-[12px] text-[#64748B]">
                  {formatRelativeTime(item.createdAt)}
                </td>
                <td className="px-4 py-3 font-mono text-[12px]">{item.actor}</td>
                <td className="px-4 py-3 font-mono text-[12px] text-[#2563EB]">{item.action}</td>
                <td className="tabular-nums px-4 py-3 font-mono text-[12px]">
                  {item.prNumber ? `#${item.prNumber}` : '—'}
                </td>
                <td className="max-w-md truncate px-4 py-3 font-mono text-[11px] text-[#475569] dark:text-[#94A3B8]">
                  {JSON.stringify(item.details)}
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
