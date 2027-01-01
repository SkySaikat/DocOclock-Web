import React, { useCallback, useEffect, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { supabase } from '../../supabase';
import { OpsEmpty, OpsError, OpsSkeleton, opsErrorMessage } from './OpsStates';
import { auditActionLabel, auditDetailSummary } from '../../utils/adminOps';

interface AuditEntry {
  id: string;
  table_name: string;
  record_id: string;
  action: string;
  changed_by: string | null;
  changed_by_name: string | null;
  changed_by_role: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
}

const PAGE_SIZE = 50;

/** Super-admin audit-log viewer over public.audit_logs (newest first). */
export const AuditLogViewer: React.FC = () => {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [total, setTotal] = useState(0);
  const [actions, setActions] = useState<string[]>([]);
  const [tables, setTables] = useState<string[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [tableFilter, setTableFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (offset: number) => {
    setLoading(true);
    const { data, error: rpcError } = await supabase.rpc('admin_audit_log', {
      p_limit: PAGE_SIZE,
      p_offset: offset,
      p_action: actionFilter || null,
      p_table: tableFilter || null,
    });
    setLoading(false);
    if (rpcError) {
      setError(opsErrorMessage(rpcError, 'Audit log could not load.'));
      return;
    }
    setError('');
    setTotal(data?.total ?? 0);
    setActions(data?.actions ?? []);
    setTables(data?.tables ?? []);
    const rows = (data?.entries ?? []) as AuditEntry[];
    setEntries(prev => (offset === 0 ? rows : [...(prev ?? []), ...rows]));
  }, [actionFilter, tableFilter]);

  useEffect(() => { void load(0); }, [load]);

  const selectCls = 'p-2.5 rounded-ds-sm border border-ink-200 bg-white font-bold text-ink-800 text-sm outline-none focus:border-medical-500';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-black text-ink-800 flex items-center gap-2">
            <ScrollText size={20} className="text-medical-500" /> Audit Log
            {entries !== null && <span className="text-ink-400">({total})</span>}
          </h3>
          <p className="text-sm font-medium text-ink-500 mt-1">
            Privileged actions across the platform, newest first. Entries are append-only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Filter by action" className={selectCls} value={actionFilter}
            onChange={e => setActionFilter(e.target.value)}>
            <option value="">All actions</option>
            {actions.map(action => (
              <option key={action} value={action}>{auditActionLabel(action)}</option>
            ))}
          </select>
          <select aria-label="Filter by table" className={selectCls} value={tableFilter}
            onChange={e => setTableFilter(e.target.value)}>
            <option value="">All tables</option>
            {tables.map(table => <option key={table} value={table}>{table}</option>)}
          </select>
        </div>
      </div>

      {loading && entries === null ? (
        <OpsSkeleton label="Loading audit log…" />
      ) : error ? (
        <OpsError message={error} onRetry={() => void load(0)} />
      ) : !entries || entries.length === 0 ? (
        <OpsEmpty title="No audit entries match."
          detail="Approvals, pricing changes, hospital edits and access removals are recorded here." />
      ) : (
        <div className="bg-white border border-ink-100 rounded-ds-md shadow-sm overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-ink-50 text-[10px] font-black uppercase tracking-widest text-ink-400">
              <tr>
                <th className="px-4 py-3">When</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">By</th>
                <th className="px-4 py-3">Record</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {entries.map(entry => (
                <tr key={entry.id} className="hover:bg-ink-50/50 align-top">
                  <td className="px-4 py-3 font-medium text-ink-600 whitespace-nowrap">
                    {new Date(entry.created_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-bold text-ink-800">{auditActionLabel(entry.action)}</span>
                    <span className="block text-xs font-medium text-ink-400">{entry.action}</span>
                  </td>
                  <td className="px-4 py-3 font-medium text-ink-600">
                    {entry.changed_by_name ?? 'System'}
                    {entry.changed_by_role && (
                      <span className="block text-xs text-ink-400">
                        {entry.changed_by_role.replace(/_/g, ' ').toLowerCase()}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-medium text-ink-600">
                    {entry.table_name}
                    <span className="block text-xs text-ink-400 break-all">{entry.record_id}</span>
                  </td>
                  <td className="px-4 py-3 font-medium text-ink-600">
                    {auditDetailSummary(entry.new_data) || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {entries !== null && entries.length < total && (
        <button onClick={() => void load(entries.length)} disabled={loading}
          className="px-5 py-2.5 bg-ink-100 text-ink-700 text-sm font-black rounded-ds-sm disabled:opacity-50">
          {loading ? 'Loading…' : `Load more (${entries.length} of ${total})`}
        </button>
      )}
    </div>
  );
};
