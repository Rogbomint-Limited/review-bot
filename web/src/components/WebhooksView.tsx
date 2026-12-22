import { Plus, Send, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch, type WebhookItem } from '../api';

const ALL_EVENTS = [
  'review.completed',
  'blocker.detected',
  'issue.missing',
  'mention.replied',
  'review.overridden',
];

export function WebhooksView() {
  const [channels, setChannels] = useState<WebhookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [pingResult, setPingResult] = useState<string | null>(null);

  const [platform, setPlatform] = useState<'slack' | 'telegram' | 'google_chat'>('slack');
  const [name, setName] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [threadId, setThreadId] = useState('');
  const [events, setEvents] = useState<string[]>(['review.completed', 'blocker.detected', 'issue.missing']);

  const load = async () => {
    setLoading(true);
    try {
      setChannels(await apiFetch<WebhookItem[]>('/admin/api/webhooks'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleEvent = (ev: string) => {
    setEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const config =
      platform === 'telegram'
        ? {
            bot_token: botToken.trim(),
            chat_id: chatId.trim(),
            ...(threadId.trim() ? { thread_id: Number(threadId.trim()) } : {}),
          }
        : { webhook_url: webhookUrl.trim() };

    await apiFetch('/admin/api/webhooks', {
      method: 'POST',
      body: JSON.stringify({ platform, name: name.trim(), config, events, isActive: true }),
    });
    setName('');
    setWebhookUrl('');
    setBotToken('');
    setChatId('');
    setThreadId('');
    setShowAdd(false);
    await load();
  };

  const handleTest = async (id: string) => {
    setPingResult(null);
    try {
      await apiFetch(`/admin/api/webhooks/${id}/test`, { method: 'POST' });
      setPingResult('Test ping delivered successfully.');
    } catch (err) {
      setPingResult(err instanceof Error ? err.message : 'Test ping failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.4px] text-[#0F172A] dark:text-[#F1F5F9]">
            Webhooks
          </h1>
          <p className="text-[13px] text-[#475569] dark:text-[#94A3B8]">
            Route review verdicts, blocker alerts, and @bot replies to Slack, Telegram, or Google Chat.
          </p>
        </div>
        <button
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3 py-1.5 text-[13px] font-medium text-white hover:bg-[#1D4ED8]"
        >
          <Plus className="h-4 w-4" />
          Add Channel
        </button>
      </div>

      {pingResult && (
        <div className="rounded-md border border-[#E2E8F0] bg-white px-4 py-2.5 text-[13px] dark:border-[#334155] dark:bg-[#111827]">
          {pingResult}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="shadow-card space-y-4 rounded-lg border border-[#E2E8F0] bg-white p-5 dark:border-[#1E293B] dark:bg-[#111827]"
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#475569]">Platform</label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as typeof platform)}
                className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
              >
                <option value="slack">Slack (Incoming Webhook)</option>
                <option value="telegram">Telegram Bot</option>
                <option value="google_chat">Google Chat (Cards v2)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#475569]">Channel Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="#eng-pr-reviews"
                className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 text-[13px] dark:border-[#334155] dark:bg-[#0F172A]"
              />
            </div>
          </div>

          {platform === 'telegram' ? (
            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#475569]">Bot Token</label>
                <input
                  required
                  type="password"
                  value={botToken}
                  onChange={(e) => setBotToken(e.target.value)}
                  className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 font-mono text-[12px] dark:border-[#334155] dark:bg-[#0F172A]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#475569]">Chat ID</label>
                <input
                  required
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="-1001234567890"
                  className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 font-mono text-[12px] dark:border-[#334155] dark:bg-[#0F172A]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#475569]">Thread ID (optional)</label>
                <input
                  value={threadId}
                  onChange={(e) => setThreadId(e.target.value)}
                  className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 font-mono text-[12px] dark:border-[#334155] dark:bg-[#0F172A]"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#475569]">Webhook URL</label>
              <input
                required
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://hooks.slack.com/services/..."
                className="w-full rounded-md border border-[#E2E8F0] px-3 py-1.5 font-mono text-[12px] dark:border-[#334155] dark:bg-[#0F172A]"
              />
            </div>
          )}

          <div>
            <div className="mb-1.5 text-[12px] font-medium text-[#475569]">Subscribed Events</div>
            <div className="flex flex-wrap gap-3">
              {ALL_EVENTS.map((ev) => (
                <label key={ev} className="inline-flex items-center gap-1.5 font-mono text-[12px]">
                  <input
                    type="checkbox"
                    checked={events.includes(ev)}
                    onChange={() => toggleEvent(ev)}
                    className="rounded border-[#E2E8F0] text-[#2563EB]"
                  />
                  {ev}
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-md border border-[#E2E8F0] px-3 py-1.5 text-[13px] font-medium dark:border-[#334155]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-[#2563EB] px-4 py-1.5 text-[13px] font-medium text-white hover:bg-[#1D4ED8]"
            >
              Save Channel
            </button>
          </div>
        </form>
      )}

      <div className="shadow-card overflow-hidden rounded-lg border border-[#E2E8F0] bg-white dark:border-[#1E293B] dark:bg-[#111827]">
        <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#475569] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
            <tr>
              <th className="px-4 py-2.5">Name</th>
              <th className="px-4 py-2.5">Platform</th>
              <th className="px-4 py-2.5">Events</th>
              <th className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
            {loading && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-[#64748B]">
                  Loading webhook channels...
                </td>
              </tr>
            )}
            {!loading && channels.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-[#64748B]">
                  No notification channels configured yet.
                </td>
              </tr>
            )}
            {channels.map((ch) => (
              <tr key={ch.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60">
                <td className="px-4 py-3 font-medium">{ch.name}</td>
                <td className="px-4 py-3 font-mono text-[12px]">{ch.platform}</td>
                <td className="px-4 py-3 font-mono text-[11px] text-[#475569] dark:text-[#94A3B8]">
                  {ch.events.join(', ')}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-3">
                    <button
                      onClick={() => void handleTest(ch.id)}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-[#2563EB] hover:underline"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Test Ping
                    </button>
                    <button
                      onClick={async () => {
                        await apiFetch(`/admin/api/webhooks/${ch.id}`, { method: 'DELETE' });
                        await load();
                      }}
                      className="text-[#9B1C1C] hover:opacity-75"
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
    </div>
  );
}
