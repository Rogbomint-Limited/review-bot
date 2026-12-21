import { AlertTriangle, CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';

export function DecisionPill({
  decision,
}: {
  decision: 'approved' | 'changes_requested' | 'requires_verification' | 'overridden' | string;
}) {
  if (decision === 'approved') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#31C48D] bg-[#DEF7EC] px-2.5 py-0.5 text-xs font-medium text-[#03543F] dark:border-[#059669] dark:bg-[#064E3B]/60 dark:text-[#A7F3D0]">
        <CheckCircle2 className="h-3 w-3" />
        Approved
      </span>
    );
  }
  if (decision === 'changes_requested') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#F98080] bg-[#FDE8E8] px-2.5 py-0.5 text-xs font-medium text-[#9B1C1C] dark:border-[#DC2626] dark:bg-[#7F1D1D]/60 dark:text-[#FECACA]">
        <XCircle className="h-3 w-3" />
        Changes Requested
      </span>
    );
  }
  if (decision === 'overridden') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#93C5FD] bg-[#DBEAFE] px-2.5 py-0.5 text-xs font-medium text-[#1E40AF] dark:border-[#3B82F6] dark:bg-[#1E3A8A]/60 dark:text-[#BFDBFE]">
        <ShieldAlert className="h-3 w-3" />
        Overridden
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#FBBF24] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-medium text-[#92400E] dark:border-[#D97706] dark:bg-[#78350F]/60 dark:text-[#FDE68A]">
      <AlertTriangle className="h-3 w-3" />
      Requires Verification
    </span>
  );
}

export function SeverityPill({ severity }: { severity: 'blocker' | 'warning' | 'suggestion' | string }) {
  if (severity === 'blocker') {
    return (
      <span className="inline-flex items-center rounded border border-[#F98080] bg-[#FDE8E8] px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-[#9B1C1C] dark:border-[#DC2626] dark:bg-[#7F1D1D]/50 dark:text-[#FECACA]">
        Blocker
      </span>
    );
  }
  if (severity === 'warning') {
    return (
      <span className="inline-flex items-center rounded border border-[#FBBF24] bg-[#FEF3C7] px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-[#92400E] dark:border-[#D97706] dark:bg-[#78350F]/50 dark:text-[#FDE68A]">
        Warning
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded border border-[#E2E8F0] bg-[#F1F5F9] px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-[#475569] dark:border-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1]">
      Suggestion
    </span>
  );
}
