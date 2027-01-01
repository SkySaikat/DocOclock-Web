import React, { useCallback, useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import { supabase } from '../../supabase';
import { getLocalISODate } from '../../utils/date';
import { OpsEmpty, OpsError, OpsSkeleton, opsErrorMessage } from '../admin/OpsStates';
import { BillingSummary, formatTaka, serialFeeRows } from '../../utils/adminOps';

interface BillingData {
  from: string;
  to: string;
  summary: BillingSummary;
  assistant_splits: {
    earned_count: number;
    earned_amount: number;
    paid_amount: number;
    awaiting_amount: number;
    promo_funded_amount: number;
    patient_fee_funded_amount: number;
  };
  by_doctor: {
    doctor_id: string;
    doctor_name: string;
    visits: number;
    completed: number;
    collected: number;
    uncollected: number;
    free_bookings: number;
    paid_serial_fees: number;
  }[];
}

function daysAgo(days: number): string {
  const base = new Date(`${getLocalISODate()}T12:00:00+06:00`);
  return new Date(base.getTime() - days * 86400000).toISOString().slice(0, 10);
}

/**
 * Billing / serial-fee view: consultation money (collected only once a visit
 * completes), the ৳20 serial fee with its free/exempt counts, and the ৳10
 * chamber-side assistant splits.
 */
export const HospitalBilling: React.FC<{ hospitalId: string }> = ({ hospitalId }) => {
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(getLocalISODate());
  const [data, setData] = useState<BillingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const { data: result, error: rpcError } = await supabase.rpc('hospital_ops_billing', {
      p_hospital: hospitalId,
      p_from: from,
      p_to: to,
    });
    setLoading(false);
    if (rpcError) {
      setError(opsErrorMessage(rpcError, 'Billing could not load.'));
      return;
    }
    setError('');
    setData(result as BillingData);
  }, [hospitalId, from, to]);

  useEffect(() => { void load(); }, [load]);

  const dateCls = 'p-2.5 rounded-ds-sm border border-ink-200 bg-white font-bold text-ink-800 text-sm outline-none focus:border-medical-500';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-black text-ink-800 flex items-center gap-2">
            <Wallet size={20} className="text-medical-500" /> Billing &amp; Serial Fees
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

      {loading && data === null ? (
        <OpsSkeleton label="Loading billing…" />
      ) : error ? (
        <OpsError message={error} onRetry={() => void load()} />
      ) : !data || data.summary.visits === 0 ? (
        <OpsEmpty title="No bookings in this period."
          detail="Fees, free bookings and assistant splits appear here once patients book at your chambers." />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Visits', value: String(data.summary.visits), note: `${data.summary.completed} completed` },
              { label: 'Consultation collected', value: formatTaka(data.summary.consultation_collected), note: 'Completed + paid only' },
              { label: 'Consultation uncollected', value: formatTaka(data.summary.consultation_uncollected), note: 'Completed, not yet paid' },
              { label: 'Serial fees paid', value: formatTaka(data.summary.serial_fee_paid_amount), note: `${data.summary.serial_fee_paid_count} bookings · ${data.summary.serial_fee_free_count} free` },
            ].map(card => (
              <div key={card.label} className="bg-white border border-ink-100 rounded-ds-md p-5 shadow-sm">
                <p className="text-[10px] font-black uppercase tracking-widest text-ink-400">{card.label}</p>
                <p className="font-stat text-2xl font-black text-ink-800 mt-1">{card.value}</p>
                <p className="text-xs font-medium text-ink-400 mt-1">{card.note}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="bg-white border border-ink-100 rounded-ds-md shadow-sm overflow-hidden">
              <h4 className="border-b border-ink-100 p-5 font-display font-black text-ink-800">Serial-fee breakdown</h4>
              <table className="w-full text-left text-sm">
                <tbody className="divide-y divide-ink-100">
                  {serialFeeRows(data.summary).map(row => (
                    <tr key={row.label} className="hover:bg-ink-50/50">
                      <td className="px-5 py-3">
                        <span className="font-bold text-ink-800">{row.label}</span>
                        <span className="block text-xs font-medium text-ink-400">{row.note}</span>
                      </td>
                      <td className="px-5 py-3 text-right font-black text-ink-800">{row.count ?? '—'}</td>
                      <td className="px-5 py-3 text-right font-medium text-ink-600">{formatTaka(row.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="bg-white border border-ink-100 rounded-ds-md shadow-sm overflow-hidden">
              <h4 className="border-b border-ink-100 p-5 font-display font-black text-ink-800">
                Assistant splits (৳10 chamber-side)
              </h4>
              <table className="w-full text-left text-sm">
                <tbody className="divide-y divide-ink-100">
                  {[
                    { label: 'Earned', value: formatTaka(data.assistant_splits.earned_amount), note: `${data.assistant_splits.earned_count} completed visits with an earning assistant` },
                    { label: 'Already paid out', value: formatTaka(data.assistant_splits.paid_amount), note: 'Marked paid with a payout reference' },
                    { label: 'Awaiting payout', value: formatTaka(data.assistant_splits.awaiting_amount), note: 'Owed to chamber assistants' },
                    { label: 'Funded by patient fee', value: formatTaka(data.assistant_splits.patient_fee_funded_amount), note: 'From the ৳20 serial fee' },
                    { label: 'Funded by promotion', value: formatTaka(data.assistant_splits.promo_funded_amount), note: 'Covered while bookings are free' },
                  ].map(row => (
                    <tr key={row.label} className="hover:bg-ink-50/50">
                      <td className="px-5 py-3">
                        <span className="font-bold text-ink-800">{row.label}</span>
                        <span className="block text-xs font-medium text-ink-400">{row.note}</span>
                      </td>
                      <td className="px-5 py-3 text-right font-black text-ink-800">{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>

          {data.by_doctor.length > 0 && (
            <section className="bg-white border border-ink-100 rounded-ds-md shadow-sm overflow-x-auto">
              <h4 className="border-b border-ink-100 p-5 font-display font-black text-ink-800">By doctor</h4>
              <table className="w-full text-left text-sm">
                <thead className="bg-ink-50 text-[10px] font-black uppercase tracking-widest text-ink-400">
                  <tr>
                    <th className="px-5 py-3">Doctor</th>
                    <th className="px-5 py-3">Visits</th>
                    <th className="px-5 py-3">Completed</th>
                    <th className="px-5 py-3">Collected</th>
                    <th className="px-5 py-3">Uncollected</th>
                    <th className="px-5 py-3">Free bookings</th>
                    <th className="px-5 py-3">Paid serial fees</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {data.by_doctor.map(row => (
                    <tr key={row.doctor_id} className="hover:bg-ink-50/50">
                      <td className="px-5 py-3 font-bold text-ink-800">{row.doctor_name}</td>
                      <td className="px-5 py-3 font-medium text-ink-600">{row.visits}</td>
                      <td className="px-5 py-3 font-medium text-ink-600">{row.completed}</td>
                      <td className="px-5 py-3 font-black text-ink-800">{formatTaka(row.collected)}</td>
                      <td className="px-5 py-3 font-medium text-ink-600">{formatTaka(row.uncollected)}</td>
                      <td className="px-5 py-3 font-medium text-ink-600">{row.free_bookings}</td>
                      <td className="px-5 py-3 font-medium text-ink-600">{row.paid_serial_fees}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
    </div>
  );
};
