import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { supabase } from '../../supabase';
import { OpsEmpty, OpsError, OpsSkeleton, opsErrorMessage } from '../admin/OpsStates';

interface HospitalPatient {
  phone: string;
  name: string;
  age: number | null;
  gender: string | null;
  visits: number;
  completed_visits: number;
  last_visit: string;
  doctors_seen: number;
}

const PAGE_SIZE = 100;

/** Patients who have booked at this hospital only — no clinical details. */
export const HospitalPatients: React.FC<{ hospitalId: string }> = ({ hospitalId }) => {
  const [patients, setPatients] = useState<HospitalPatient[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const load = useCallback(async (offset: number) => {
    setLoading(true);
    const { data, error: rpcError } = await supabase.rpc('hospital_ops_patients', {
      p_hospital: hospitalId,
      p_limit: PAGE_SIZE,
      p_offset: offset,
    });
    setLoading(false);
    if (rpcError) {
      setError(opsErrorMessage(rpcError, 'Patients could not load.'));
      return;
    }
    setError('');
    setTotal(data?.total ?? 0);
    const rows = (data?.patients ?? []) as HospitalPatient[];
    setPatients(prev => (offset === 0 ? rows : [...(prev ?? []), ...rows]));
  }, [hospitalId]);

  useEffect(() => { void load(0); }, [load]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return patients ?? [];
    return (patients ?? []).filter(p =>
      p.name.toLowerCase().includes(term) || p.phone.includes(term));
  }, [patients, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-black text-ink-800 flex items-center gap-2">
            <Users size={20} className="text-medical-500" /> Patients
            {patients !== null && <span className="text-ink-400">({total})</span>}
          </h3>
          <p className="text-sm font-medium text-ink-500 mt-1">
            Everyone who has booked at your hospital, most recent visit first.
            Clinical details stay with the treating doctor and patient.
          </p>
        </div>
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name or phone…"
            aria-label="Search patients"
            className="w-64 max-w-full rounded-ds-sm border border-ink-200 bg-white py-2.5 pl-9 pr-3 text-sm font-bold text-ink-800 outline-none focus:border-medical-500" />
        </div>
      </div>

      {loading && patients === null ? (
        <OpsSkeleton label="Loading patients…" />
      ) : error ? (
        <OpsError message={error} onRetry={() => void load(0)} />
      ) : !patients || patients.length === 0 ? (
        <OpsEmpty title="No patients have booked at this hospital yet."
          detail="Patients appear here after their first booking at one of your doctors' chambers." />
      ) : filtered.length === 0 ? (
        <OpsEmpty title={`No loaded patient matches “${query}”.`}
          detail={patients.length < total ? 'Search covers loaded patients — load more below to widen it.' : undefined} />
      ) : (
        <div className="bg-white border border-ink-100 rounded-ds-md shadow-sm overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-ink-50 text-[10px] font-black uppercase tracking-widest text-ink-400">
              <tr>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Visits</th>
                <th className="px-4 py-3">Completed</th>
                <th className="px-4 py-3">Doctors seen</th>
                <th className="px-4 py-3">Last visit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {filtered.map(patient => (
                <tr key={patient.phone} className="hover:bg-ink-50/50">
                  <td className="px-4 py-3 font-bold text-ink-800">
                    {patient.name}
                    {(patient.age != null || patient.gender) && (
                      <span className="block text-xs font-medium text-ink-400">
                        {[patient.age != null ? `${patient.age} yrs` : null, patient.gender].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-medium text-ink-600">{patient.phone}</td>
                  <td className="px-4 py-3 font-black text-ink-800">{patient.visits}</td>
                  <td className="px-4 py-3 font-medium text-ink-600">{patient.completed_visits}</td>
                  <td className="px-4 py-3 font-medium text-ink-600">{patient.doctors_seen}</td>
                  <td className="px-4 py-3 font-medium text-ink-600">{patient.last_visit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {patients !== null && patients.length < total && (
        <button onClick={() => void load(patients.length)} disabled={loading}
          className="px-5 py-2.5 bg-ink-100 text-ink-700 text-sm font-black rounded-ds-sm disabled:opacity-50">
          {loading ? 'Loading…' : `Load more (${patients.length} of ${total})`}
        </button>
      )}
    </div>
  );
};
