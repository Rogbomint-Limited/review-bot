import {
  Bell,
  BookOpen,
  GitBranch,
  GitPullRequest,
  History,
  LogOut,
  Menu,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch, type AdminUser, type AuthProviders } from './api';
import { AuditLogView } from './components/AuditLogView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { LoginView } from './components/LoginView';
import { RepositoriesView } from './components/RepositoriesView';
import { ReviewsView } from './components/ReviewsView';
import { WebhooksView } from './components/WebhooksView';

type Tab = 'reviews' | 'repositories' | 'knowledge-base' | 'webhooks' | 'audit-log';

function getInitialTab(): Tab {
  const path = window.location.pathname;
  if (path.includes('/repositories')) return 'repositories';
  if (path.includes('/knowledge-base')) return 'knowledge-base';
  if (path.includes('/webhooks')) return 'webhooks';
  if (path.includes('/audit-log')) return 'audit-log';
  return 'reviews';
}

export default function App() {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [providers, setProviders] = useState<AuthProviders | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [tab, setTab] = useState<Tab>(getInitialTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dark, setDark] = useState(() => localStorage.getItem('pr-bot-theme') === 'dark');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('pr-bot-theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    const check = async () => {
      try {
        const prov = await apiFetch<AuthProviders>('/admin/api/auth/providers');
        setProviders(prov);
      } catch {
        setProviders({ oidc: false, github: false, tokenEnabled: false });
      }
      try {
        const me = await apiFetch<{ authenticated: boolean; user: AdminUser }>('/admin/api/auth/me');
        if (me.authenticated) setUser(me.user);
      } catch {
        setUser(null);
      } finally {
        setAuthChecked(true);
      }
    };
    void check();
  }, []);

  const navigate = (next: Tab) => {
    setTab(next);
    setMobileMenuOpen(false);
    window.history.pushState({}, '', `/admin/${next}`);
  };

  const handleLogout = async () => {
    await apiFetch('/admin/api/auth/logout', { method: 'POST' });
    setUser(null);
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-[13px] text-[#64748B] dark:bg-[#0B0F17]">
        Loading control plane...
      </div>
    );
  }

  if (!user) {
    const err = new URLSearchParams(window.location.search).get('error');
    return <LoginView providers={providers} error={err} />;
  }

  const navItems: { id: Tab; label: string; icon: typeof GitPullRequest }[] = [
    { id: 'reviews', label: 'Reviews', icon: GitPullRequest },
    { id: 'repositories', label: 'Repositories', icon: GitBranch },
    { id: 'knowledge-base', label: 'Knowledge Base', icon: BookOpen },
    { id: 'webhooks', label: 'Webhooks', icon: Bell },
    { id: 'audit-log', label: 'Audit Log', icon: History },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A] md:flex-row dark:bg-[#0B0F17] dark:text-[#F1F5F9]">
      {/* Mobile Top Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#E2E8F0] bg-white px-4 py-3 md:hidden dark:border-[#1E293B] dark:bg-[#111827]">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#2563EB] text-white">
            <GitPullRequest className="h-4 w-4" />
          </div>
          <span className="text-[14px] font-semibold tracking-tight">PR Review Bot</span>
        </div>
        <button
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="rounded-md p-1.5 text-[#475569] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Mobile Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Persistent 224px Left Sidebar (Slide-over on mobile) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[224px] shrink-0 flex-col border-r border-[#E2E8F0] bg-white transition-transform duration-200 md:static md:translate-x-0 dark:border-[#1E293B] dark:bg-[#111827] ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-4 dark:border-[#1E293B]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#2563EB] text-white">
              <GitPullRequest className="h-4 w-4" />
            </div>
            <span className="text-[14px] font-semibold tracking-tight">PR Review Bot</span>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="rounded p-1 text-[#64748B] hover:bg-[#F1F5F9] md:hidden dark:hover:bg-[#1E293B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigate(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-[#DBEAFE] text-[#1E40AF] dark:bg-[#1E3A8A]/60 dark:text-[#BFDBFE]'
                    : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-[#E2E8F0] p-3 dark:border-[#1E293B]">
          <button
            onClick={() => setDark((d) => !d)}
            className="flex w-full items-center justify-between rounded-md px-3 py-1.5 text-[12px] font-medium text-[#475569] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
          >
            <span className="inline-flex items-center gap-2">
              {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {dark ? 'Light Mode' : 'Dark Mode'}
            </span>
          </button>

          <div className="flex items-center justify-between rounded-md bg-[#F8FAFC] px-3 py-2 dark:bg-[#0F172A]">
            <div className="min-w-0">
              <div className="truncate text-[12px] font-medium">{user.name}</div>
              <div className="truncate font-mono text-[10px] text-[#64748B]">{user.provider}</div>
            </div>
            <button
              onClick={() => void handleLogout()}
              className="rounded p-1 text-[#64748B] hover:bg-[#E2E8F0] hover:text-[#0F172A] dark:hover:bg-[#1E293B]"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Fluid Workspace */}
      <main className="min-w-0 flex-1 overflow-y-auto p-4 md:p-6">
        <div className="mx-auto max-w-[1280px]">
          {tab === 'reviews' && <ReviewsView />}
          {tab === 'repositories' && <RepositoriesView />}
          {tab === 'knowledge-base' && <KnowledgeBaseView />}
          {tab === 'webhooks' && <WebhooksView />}
          {tab === 'audit-log' && <AuditLogView />}
        </div>
      </main>
    </div>
  );
}
