import React, { useCallback, useEffect, useState } from 'react';
import { GitBranch, Scale, Wallet } from 'lucide-react';
import { supabase } from '../../supabase';
import { getLocalISODate } from '../../utils/date';
import { OpsEmpty, OpsError, OpsSkeleton, opsErrorMessage } from './OpsStates';
import {
  DoctorReconciliation, formatTaka, reconciliationBalances, reconciliationLines,
} from '../../utils/adminOps';

interface BranchRow {
  branch_id: string;
  branch_name: string;
  address: string;
  hospital_name: string;
  manager_name: string | null;
  manager_email: string | null;
  manager_status: string | null;
  sector_count: number;
  doctor_count: number;
  active_chambers: number;
}

interface RevenueData {
  from: string;
  to: string;
  summary: {
    appointments: number;
    completed: number;
    cancelled: number;
    no_show: number;
    consultation_collected: number;
    consultation_uncollected: number;
    serial_fee_paid_count: number;
    serial_fee_paid_amount: number;
    serial_fee_free_count: number;
    serial_fee_refunded_count: number;
  };
  assistant_splits: { earned_amount: number; paid_amount: number; awaiting_amount: number };
  by_hospital: {
    hospital_id: string;
    hospital_name: string;
    appointments: number;
    completed: number;
    collected: number;
    serial_fees: number;
  }[];
  recent: {
    id: string;
    appointment_date: string;
    serial_number: number;
    status: string;
    doctor_name: string;
    hospital_name: string;
    fee: number;
    payment_status: string;
    serial_fee_status: string;
    booking_source: string | null;
  }[];
}

function daysAgo(days: number): string {
  const base = new Date(`${getLocalISODate()}T12:00:00+06:00`);
  return new Date(base.getTime() - days * 86400000).toISOString().slice(0, 10);
}

/**
 * Super-admin operations: doctor-count reconciliation (why total, public and
 * hospital-assigned differ), branch/manager roster, appointments + revenue.
 */
export const AdminOperations: React.FC = () => {
  const [reconciliation, setReconciliation] = useState<DoctorReconciliation | null>(null);
  const [branches, setBranches] = useState<BranchRow[] | null>(null);
  const [revenue, setRevenue] = useState<RevenueData | null>(null);
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(getLocalISODate());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const [reconRes, branchRes, revenueRes] = await Promise.all([
      supabase.rpc('admin_doctor_reconciliation'),
      supabase.rpc('admin_branch_roster'),
      supabase.rpc('admin_appointments_revenue', { p_from: from, p_to: to }),
    ]);
    setLoading(false);
    const firstError = reconRes.error ?? branchRes.error ?? revenueRes.error;
    if (firstError) {
      setError(opsErrorMessage(firstError, 'Operations data could not load.'));
      return;
    }
    setError('');
    setReconciliation(reconRes.data as DoctorReconciliation);
    setBranches((branchRes.data ?? []) as BranchRow[]);
    setRevenue(revenueRes.data as RevenueData);
  }, [from, to]);

  useEffect(() => { void load(); }, [load]);

  if (loading && reconciliation === null) return <OpsSkeleton label="Loading operations…" rows={6} />;
  if (error) return <OpsError message={error} onRetry={() => void load()} />;

  const dateCls = 'p-2.5 rounded-ds-sm border border-ink-200 bg-white font-bold text-ink-800 text-sm outline-none focus:border-medical-500';

  return (
    <div className="space-y-8">
      {/* ─── Count reconciliation ─── */}
      <section className="space-y-4">
        <div>
          <h3 className="font-display text-lg font-black text-ink-800 flex items-center gap-2">
            <Scale size={20} className="text-medical-500" /> Doctor Count Reconciliation
          </h3>
          <p className="text-sm font-medium text-ink-500 mt-1">
            Why total doctors, public-listed doctors and hospital-assigned doctors differ.
            {reconciliation && !reconciliationBalances(reconciliation) && (
              <span className="font-black text-red-600"> Warning: counts do not balance — investigate.</span>
            )}
          </p>
        </div>
        {reconciliation && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Doctor accounts', value: reconciliation.total_doctors },
                { label: 'Public-listed', value: reconciliation.public_listed },
                { label: 'Hospital-assigned', value: reconciliation.hospital_assigned },
                { label: 'Public + assigned', value: reconciliation.public_and_assigned },
              ].map(card => (
                <div key={card.label} className="bg-white border border-ink-100 rounded-ds-md p-5 shadow-sm">
                  <p className="text-[10px] font-black uppercase tracking-widest text-ink-400">{card.label}</p>
                  <p className="font-stat text-3xl font-black text-ink-800 mt-1">{card.value}</p>
                </div>
              ))}
            </div>
            <div className="bg-white border border-ink-100 rounded-ds-md shadow-sm overflow-x-auto">
              <table className="w-full text-left text-sm">
                <tbody className="divide-y divide-ink-100">
                  {reconciliationLines(reconciliation).map(line => (
                    <tr key={line.label} className="hover:bg-ink-50/50">
                      <td className="px-5 py-3 font-bold text-ink-800">{line.label}</td>
                      <td className="px-5 py-3 font-black text-ink-800">{line.count}</td>
                      <td className="px-5 py-3 font-medium text-ink-500">{line.explanation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* ─── Branch roster ─── */}
      <section className="space-y-4">
        <div>
          <h3 className="font-display text-lg font-black text-ink-800 flex items-center gap-2">
            <GitBranch size={20} className="text-medical-500" /> Branches &amp; Managers
            {branches !== null && <span className="text-ink-400">({branches.length})</span>}
          </h3>
        </div>
        {!branches || branches.length === 0 ? (
          <OpsEmpty title="No branches yet."
            detail="Branches created by hospital admins appear here with their managers." />
        ) : (
          <div className="bg-white border border-ink-100 rounded-ds-md shadow-sm overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-ink-50 text-[10px] font-black uppercase tracking-widest text-ink-400">
                <tr>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3">Hospital</th>
                  <th className="px-4 py-3">Manager</th>
                  <th className="px-4 py-3">Sectors</th>
                  <th className="px-4 py-3">Doctors</th>
                  <th className="px-4 py-3">Active chambers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {branches.map(branch => (
                  <tr key={branch.branch_id} className="hover:bg-ink-50/50">
                    <td className="px-4 py-3">
                      <span className="font-bold text-ink-800">{branch.branch_name}</span>
                      <span className="block text-xs font-medium text-ink-400">{branch.address}</span>
                    </td>
                    <td className="px-4 py-3 font-medium text-ink-600">{branch.hospital_name}</td>
                    <td className="px-4 py-3 font-medium text-ink-600">
                      {branch.manager_name ? (
                        <>
                          {branch.manager_name}
                          <span className="block text-xs text-ink-400">
                            {branch.manager_email}
                            {branch.manager_status && branch.manager_status !== 'approved'
                              ? ` · ${branch.manager_status}` : ''}
                          </span>
                        </>
                      ) : (
                        <span className="font-bold text-orange-600">No manager assigned</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium text-ink-600">{branch.sector_count}</td>
                    <td className="px-4 py-3 font-medium text-ink-600">{branch.doctor_count}</td>
                    <td className="px-4 py-3 font-medium text-ink-600">{branch.active_chambers}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ─── Appointments + revenue ─── */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-black text-ink-800 flex items-center gap-2">
              <Wallet size={20} className="text-medical-500" /> Appointments &amp; Revenue
            </h3>
            <p className="text-sm font-medium text-ink-500 mt-1">
              Consultation money counts as collected only after a completed, paid visit.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-black uppercase tracking-widest text-ink-400">From
              <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} className={`${dateCls} ml-2`} />
            </label>
            <label className="text-xs font-black uppercase tracking-widest text-ink-400">To
              <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} className={`${dateCls} ml-2`} />
            </label>
          </div>
        </div>

        {!revenue || revenue.summary.appointments === 0 ? (
          <OpsEmpty title="No appointments in this period." />
        ) : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Appointments', value: String(revenue.summary.appointments), note: `${revenue.summary.completed} completed · ${revenue.summary.cancelled} cancelled · ${revenue.summary.no_show} no-show` },
                { label: 'Consultation collected', value: formatTaka(revenue.summary.consultation_collected), note: `${formatTaka(revenue.summary.consultation_uncollected)} uncollected` },
                { label: 'Serial fees paid', value: formatTaka(revenue.summary.serial_fee_paid_amount), note: `${revenue.summary.serial_fee_paid_count} paid · ${revenue.summary.serial_fee_free_count} free · ${revenue.summary.serial_fee_refunded_count} refunded` },
                { label: 'Assistant splits awaiting', value: formatTaka(revenue.assistant_splits.awaiting_amount), note: `${formatTaka(revenue.assistant_splits.paid_amount)} already paid out` },
              ].map(card => (
                <div key={card.label} className="bg-white border border-ink-100 rounded-ds-md p-5 shadow-sm">
                  <p className="text-[10px] font-black uppercase tracking-widest text-ink-400">{card.label}</p>
                  <p className="font-stat text-2xl font-black text-ink-800 mt-1">{card.value}</p>
                  <p className="text-xs font-medium text-ink-400 mt-1">{card.note}</p>
                </div>
              ))}
            </div>

            {revenue.by_hospital.length > 0 && (
              <div className="bg-white border border-ink-100 rounded-ds-md shadow-sm overflow-x-auto">
                <h4 className="border-b border-ink-100 p-5 font-display font-black text-ink-800">By hospital</h4>
                <table className="w-full text-left text-sm">
                  <thead className="bg-ink-50 text-[10px] font-black uppercase tracking-widest text-ink-400">
                    <tr>
                      <th className="px-5 py-3">Hospital</th>
                      <th className="px-5 py-3">Appointments</th>
                      <th className="px-5 py-3">Completed</th>
                      <th className="px-5 py-3">Collected</th>
                      <th className="px-5 py-3">Serial fees</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {revenue.by_hospital.map(row => (
                      <tr key={row.hospital_id} className="hover:bg-ink-50/50">
                        <td className="px-5 py-3 font-bold text-ink-800">{row.hospital_name}</td>
                        <td className="px-5 py-3 font-medium text-ink-600">{row.appointments}</td>
                        <td className="px-5 py-3 font-medium text-ink-600">{row.completed}</td>
                        <td className="px-5 py-3 font-black text-ink-800">{formatTaka(row.collected)}</td>
                        <td className="px-5 py-3 font-medium text-ink-600">{formatTaka(row.serial_fees)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {revenue.recent.length > 0 && (
              <div className="bg-white border border-ink-100 rounded-ds-md shadow-sm overflow-x-auto">
                <h4 className="border-b border-ink-100 p-5 font-display font-black text-ink-800">
                  Recent appointments (no patient details)
                </h4>
                <table className="w-full text-left text-sm">
                  <thead className="bg-ink-50 text-[10px] font-black uppercase tracking-widest text-ink-400">
                    <tr>
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Serial</th>
                      <th className="px-5 py-3">Doctor</th>
                      <th className="px-5 py-3">Chamber</th>
                      <th className="px-5 py-3">Fee</th>
                      <th className="px-5 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {revenue.recent.map(row => (
                      <tr key={row.id} className="hover:bg-ink-50/50">
                        <td className="px-5 py-3 font-medium text-ink-600">{row.appointment_date}</td>
                        <td className="px-5 py-3 font-black text-ink-800">#{row.serial_number}</td>
                        <td className="px-5 py-3 font-bold text-ink-800">{row.doctor_name}</td>
                        <td className="px-5 py-3 font-medium text-ink-600">{row.hospital_name}</td>
                        <td className="px-5 py-3 font-medium text-ink-600">
                          {formatTaka(row.fee)} · {row.payment_status}
                          {row.serial_fee_status !== 'legacy' ? ` · serial ${row.serial_fee_status}` : ''}
                        </td>
                        <td className="px-5 py-3 font-medium capitalize text-ink-600">
                          {row.status.replace(/_/g, ' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};
