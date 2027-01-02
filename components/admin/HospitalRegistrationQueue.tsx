import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabase';
import { useToast } from '../ToastProvider';

interface RequestRow {
  id: string; hospital_name: string; address: string; district: string | null;
  contact_name: string; contact_email: string; contact_phone: string;
  trade_licence_ref: string | null; message: string | null;
  status: 'pending' | 'approved' | 'rejected'; review_note: string | null; created_at: string;
}

/** Super-admin queue for public hospital self-registration requests. */
export const HospitalRegistrationQueue: React.FC = () => {
  const { showToast } = useToast();
  const [rows, setRows] = useState<RequestRow[] | null>(null);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: qError } = await supabase
      .from('hospital_registration_requests')
      .select('id,hospital_name,address,district,contact_name,contact_email,contact_phone,trade_licence_ref,message,status,review_note,created_at')
      .order('created_at', { ascending: false }).limit(100);
    if (qError) { setError('Hospital registration requests could not load. Refresh to retry.'); return; }
    setRows((data || []) as RequestRow[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const review = async (row: RequestRow, approve: boolean) => {
    const note = (notes[row.id] || '').trim();
    if (!approve && note.length < 3) { showToast('Enter a rejection reason first', 'error'); return; }
    const verb = approve ? 'Approve' : 'Reject';
    if (!window.confirm(`${verb} hospital registration for “${row.hospital_name}” (${row.contact_email})?` +
      (approve ? ' This creates the hospital; you still provision its admin account from Hospitals → Assign Admin.' : ''))) return;
    setBusyId(row.id);
    const { error: rpcError } = await supabase.rpc('review_hospital_registration',
      { p_request: row.id, p_approve: approve, p_note: note });
    setBusyId(null);
    if (rpcError) { showToast(rpcError.message, 'error'); return; }
    showToast(approve ? 'Hospital approved — now assign its admin account' : 'Registration rejected', approve ? 'success' : 'warning');
    void load();
  };

  const pending = (rows || []).filter(r => r.status === 'pending');
  const history = (rows || []).filter(r => r.status !== 'pending');
  return (
    <section className="rounded-ds-lg bg-white p-6 shadow-ds-soft">
      <h2 className="text-lg font-display font-black text-ink-800">Hospital Registration Requests</h2>
      <p className="mt-1 text-xs font-bold text-ink-500">Public self-registrations awaiting verification. Approval creates the hospital only — no login is granted until you assign an admin.</p>
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}
      {rows === null && !error && <p role="status" className="mt-4 text-ink-500">Loading registration requests…</p>}
      {rows !== null && pending.length === 0 && <p className="mt-4 text-ink-500">No pending hospital registrations.</p>}
      <div className="mt-4 divide-y divide-ink-50">
        {pending.map(row => (
          <article key={row.id} className="py-4">
            <p className="font-black text-ink-800">{row.hospital_name}</p>
            <p className="text-sm text-ink-600">{row.address}{row.district ? `, ${row.district}` : ''}</p>
            <p className="mt-1 text-sm text-ink-600">{row.contact_name} · {row.contact_email} · {row.contact_phone}
              {row.trade_licence_ref ? ` · Licence ref: ${row.trade_licence_ref}` : ''}</p>
            {row.message && <p className="mt-1 text-sm text-ink-500">{row.message}</p>}
            <p className="mt-1 text-xs text-ink-400">Submitted {new Date(row.created_at).toLocaleString()}</p>
            <label className="mt-3 block text-sm">Review note (required to reject)
              <input className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-2" value={notes[row.id] || ''}
                onChange={e => setNotes(n => ({ ...n, [row.id]: e.target.value }))} /></label>
            <div className="mt-3 flex gap-3">
              <button disabled={busyId === row.id} onClick={() => void review(row, true)}
                className="rounded-full bg-teal-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Approve hospital</button>
              <button disabled={busyId === row.id} onClick={() => void review(row, false)}
                className="rounded-full border border-red-200 px-4 py-2 text-sm font-bold text-red-700 disabled:opacity-50">Reject</button>
            </div>
          </article>
        ))}
      </div>
      {history.length > 0 && (
        <details className="mt-4"><summary className="cursor-pointer text-sm font-bold text-ink-600">Review history ({history.length})</summary>
          <ul className="mt-2 space-y-1 text-sm text-ink-600">
            {history.map(r => <li key={r.id}>{r.hospital_name} — <strong>{r.status}</strong>{r.review_note ? `: ${r.review_note}` : ''}</li>)}
          </ul></details>
      )}
    </section>
  );
};
