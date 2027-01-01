import React, { useCallback, useEffect, useState } from 'react';
import { FileText, ShieldCheck } from 'lucide-react';
import { supabase } from '../../supabase';
import { OpsEmpty, OpsError, OpsSkeleton, opsErrorMessage } from './OpsStates';

interface Metadata {
  total: number;
  last_30_days: number;
  by_doctor: {
    doctor_id: string;
    doctor_name: string;
    prescriptions: number;
    last_prescription_date: string;
  }[];
}

/**
 * Prescription metadata only. Clinical content (diagnosis, medicines, notes)
 * is readable solely by the treating doctor and the patient — admins see
 * counts, never the prescription itself. Pass hospitalId for a hospital
 * admin; omit it for the platform-wide super-admin view.
 */
export const PrescriptionMetadata: React.FC<{ hospitalId?: string }> = ({ hospitalId }) => {
  const [data, setData] = useState<Metadata | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const { data: result, error: rpcError } = await supabase.rpc('prescription_metadata', {
      p_hospital: hospitalId ?? null,
    });
    setLoading(false);
    if (rpcError) {
      setError(opsErrorMessage(rpcError, 'Prescription counts could not load.'));
      return;
    }
    setError('');
    setData(result as Metadata);
  }, [hospitalId]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-display text-lg font-black text-ink-800 flex items-center gap-2">
          <FileText size={20} className="text-medical-500" /> Prescriptions
        </h3>
        <p className="mt-1 flex items-start gap-2 text-sm font-medium text-ink-500">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-teal-600" />
          Counts only. Diagnosis, medicines and notes are visible solely to the treating
          doctor and the patient — never to hospital or platform admins.
        </p>
      </div>

      {loading && data === null ? (
        <OpsSkeleton label="Loading prescription counts…" />
      ) : error ? (
        <OpsError message={error} onRetry={() => void load()} />
      ) : !data || data.total === 0 ? (
        <OpsEmpty title="No prescriptions recorded yet."
          detail="Counts appear here as doctors issue prescriptions after completed visits." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-white border border-ink-100 rounded-ds-md p-5 shadow-sm">
              <p className="text-[10px] font-black uppercase tracking-widest text-ink-400">Total prescriptions</p>
              <p className="font-stat text-3xl font-black text-ink-800 mt-1">{data.total}</p>
            </div>
            <div className="bg-white border border-ink-100 rounded-ds-md p-5 shadow-sm">
              <p className="text-[10px] font-black uppercase tracking-widest text-ink-400">Last 30 days</p>
              <p className="font-stat text-3xl font-black text-ink-800 mt-1">{data.last_30_days}</p>
            </div>
          </div>
          <section className="bg-white border border-ink-100 rounded-ds-md shadow-sm overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-ink-50 text-[10px] font-black uppercase tracking-widest text-ink-400">
                <tr>
                  <th className="px-5 py-3">Doctor</th>
                  <th className="px-5 py-3">Prescriptions</th>
                  <th className="px-5 py-3">Most recent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {data.by_doctor.map(row => (
                  <tr key={row.doctor_id} className="hover:bg-ink-50/50">
                    <td className="px-5 py-3 font-bold text-ink-800">{row.doctor_name}</td>
                    <td className="px-5 py-3 font-black text-ink-800">{row.prescriptions}</td>
                    <td className="px-5 py-3 font-medium text-ink-600">{row.last_prescription_date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
};
