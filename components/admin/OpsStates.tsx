import React from 'react';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';

/** Loading skeleton — panels never render false zeros while data loads. */
export const OpsSkeleton: React.FC<{ rows?: number; label?: string }> = ({ rows = 4, label = 'Loading…' }) => (
  <div role="status" aria-label={label} className="space-y-3">
    <div className="h-5 w-48 animate-pulse rounded bg-ink-100" />
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-16 animate-pulse rounded-ds-md bg-ink-50 border border-ink-100" />
    ))}
    <span className="sr-only">{label}</span>
  </div>
);

export const OpsError: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => (
  <div role="alert" className="rounded-ds-md border border-red-100 bg-red-50 p-6 text-center">
    <AlertTriangle size={32} className="mx-auto mb-3 text-red-400" />
    <p className="font-bold text-red-700">{message}</p>
    <button
      onClick={onRetry}
      className="mt-4 inline-flex items-center gap-2 rounded-ds-sm bg-red-600 px-4 py-2 text-sm font-black text-white"
    >
      <RefreshCw size={14} /> Retry
    </button>
  </div>
);

export const OpsEmpty: React.FC<{ title: string; detail?: string }> = ({ title, detail }) => (
  <div className="rounded-ds-md border border-ink-100 bg-white py-14 text-center">
    <Inbox size={44} className="mx-auto mb-3 text-ink-200" />
    <p className="font-bold text-ink-500">{title}</p>
    {detail && <p className="mx-auto mt-1 max-w-md text-sm font-medium text-ink-400">{detail}</p>}
  </div>
);

/** Shared RPC error text: migration-missing gets an actionable message. */
export function opsErrorMessage(error: unknown, fallback: string): string {
  const code = (error as { code?: string })?.code;
  const message = (error as { message?: string })?.message;
  if (code === 'PGRST202' || code === '42883') {
    return 'This section needs the admin-ops database update (migration 202701010004). Ask the project owner to apply it.';
  }
  if (code === '42501') return 'Your account does not have permission for this section.';
  return message && message.length < 200 ? message : fallback;
}
