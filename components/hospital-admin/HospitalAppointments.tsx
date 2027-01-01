import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, RefreshCw, Stethoscope } from 'lucide-react';
import { supabase } from '../../supabase';
import { getLocalISODate } from '../../utils/date';
import { OpsEmpty, OpsError, OpsSkeleton, opsErrorMessage } from '../admin/OpsStates';
import {
  OpsChamberQueue, formatTaka, sortQueueForDisplay, summariseQueue,
} from '../../utils/adminOps';

const STATUS_STYLES: Record<string, string> = {
  waiting: 'bg-amber-50 text-amber-700 border-amber-100',
  late: 'bg-orange-50 text-orange-700 border-orange-100',
  consulting: 'bg-medical-50 text-medical-700 border-medical-100',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  cancelled: 'bg-ink-50 text-ink-500 border-ink-100',
  no_show: 'bg-red-50 text-red-600 border-red-100',
  expired: 'bg-ink-50 text-ink-500 border-ink-100',
};

/**
 * Read-only live appointments/queues across this hospital's doctors.
 * Queue actions stay with the doctor/assistant — this view never mutates.
 */
export const HospitalAppointments: React.FC<{ hospitalId: string }> = ({ hospitalId }) => {
  const [date, setDate] = useState(getLocalISODate());
  const [chambers, setChambers] = useState<OpsChamberQueue[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async (showSkeleton: boolean) => {
    const request = ++requestRef.current;
    if (showSkeleton) setLoading(true);
    const { data, error: rpcError } = await supabase.rpc('hospital_ops_appointments', {
      p_hospital: hospitalId,
      p_date: date,
    });
    if (request !== requestRef.current) return;
    setLoading(false);
    if (rpcError) {
      setError(opsErrorMessage(rpcError, 'Appointments could not load.'));
      return;
    }
    setError('');
    setChambers((data?.chambers ?? []) as OpsChamberQueue[]);
    setUpdatedAt(new Date());
  }, [hospitalId, date]);

  useEffect(() => { void load(true); }, [load]);

  // Live refresh while viewing today; older dates are static history.
  const isToday = date === getLocalISODate();
  useEffect(() => {
    if (!isToday) return;
    const timer = setInterval(() => { void load(false); }, 30000);
    return () => clearInterval(timer);
  }, [isToday, load]);

  const totalAppointments = (chambers ?? []).reduce((sum, c) => sum + c.appointments.length, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-black text-ink-800 flex items-center gap-2">
            <CalendarDays size={20} className="text-medical-500" /> Appointments &amp; Queues
          </h3>
          <p className="text-sm font-medium text-ink-500 mt-1">
            Read-only across your doctors{isToday ? ' · refreshes every 30 seconds' : ''}
            {updatedAt ? ` · updated ${updatedAt.toLocaleTimeString()}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input type="date" aria-label="Appointment date" value={date}
            onChange={e => setDate(e.target.value || getLocalISODate())}
            className="p-2.5 rounded-ds-sm border border-ink-200 bg-white font-bold text-ink-800 text-sm outline-none focus:border-medical-500" />
          <button onClick={() => void load(false)}
            className="flex items-center gap-1.5 px-3 py-2.5 bg-ink-100 text-ink-700 text-sm font-black rounded-ds-sm">
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {loading && chambers === null ? (
        <OpsSkeleton label="Loading appointments…" />
      ) : error ? (
        <OpsError message={error} onRetry={() => void load(true)} />
      ) : !chambers || chambers.length === 0 ? (
        <OpsEmpty title="No chambers linked to this hospital yet."
          detail="Once a doctor's chamber is linked here, their daily queue appears in this view." />
      ) : totalAppointments === 0 ? (
        <OpsEmpty title={`No appointments on ${date}.`}
          detail="Bookings for your doctors' chambers on this date will appear here as they are made." />
      ) : (
        chambers.map(chamber => {
          const summary = summariseQueue(chamber.appointments);
          return (
            <section key={chamber.chamber_id} className="bg-white border border-ink-100 rounded-ds-md shadow-sm overflow-hidden">
              <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 p-5">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 bg-teal-50 rounded-ds-sm flex items-center justify-center shrink-0">
                    <Stethoscope size={18} className="text-teal-600" />
                  </div>
                  <div>
                    <p className="font-black text-ink-800">{chamber.doctor_name}</p>
                    <p className="text-xs font-medium text-ink-500">
                      {[chamber.specialty, chamber.branch_name, chamber.sector_name].filter(Boolean).join(' · ') || 'Hospital chamber'}
                      {chamber.status !== 'active' ? ' · chamber inactive' : ''}
                    </p>
                    <p className="text-xs font-bold mt-1">
                      {chamber.is_doctor_arrived
                        ? <span className="text-emerald-600">Doctor arrived{chamber.delay_minutes > 0 ? ` · running ${chamber.delay_minutes} min late` : ''}</span>
                        : <span className="text-ink-400">Session not started{chamber.session_status ? ` (${chamber.session_status.replace(/_/g, ' ').toLowerCase()})` : ''}</span>}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 text-xs font-black">
                  <span className="rounded-full border border-medical-100 bg-medical-50 px-2.5 py-1 text-medical-700">
                    Now serving: {summary.nowServingSerial ?? '—'}
                  </span>
                  <span className="rounded-full border border-amber-100 bg-amber-50 px-2.5 py-1 text-amber-700">
                    Waiting: {summary.waiting + summary.late}
                  </span>
                  <span className="rounded-full border border-emerald-100 bg-emerald-50 px-2.5 py-1 text-emerald-700">
                    Completed: {summary.completed}
                  </span>
                  <span className="rounded-full border border-ink-100 bg-ink-50 px-2.5 py-1 text-ink-600">
                    Total: {summary.total}
                  </span>
                </div>
              </header>
              {chamber.appointments.length === 0 ? (
                <p className="p-5 text-sm font-bold text-ink-400">No appointments for this doctor on {date}.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-ink-50 text-[10px] font-black uppercase tracking-widest text-ink-400">
                      <tr>
                        <th className="px-4 py-3">Serial</th>
                        <th className="px-4 py-3">Patient</th>
                        <th className="px-4 py-3">Phone</th>
                        <th className="px-4 py-3">Time</th>
                        <th className="px-4 py-3">Source</th>
                        <th className="px-4 py-3">Fee</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-100">
                      {sortQueueForDisplay(chamber.appointments).map(appt => (
                        <tr key={appt.id} className="hover:bg-ink-50/50">
                          <td className="px-4 py-3 font-black text-ink-800">#{appt.serial_number}</td>
                          <td className="px-4 py-3 font-bold text-ink-800">
                            {appt.patient_name}
                            {appt.patient_age != null && (
                              <span className="block text-xs font-medium text-ink-400">
                                {appt.patient_age} yrs{appt.patient_gender ? ` · ${appt.patient_gender}` : ''}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-medium text-ink-600">{appt.patient_phone}</td>
                          <td className="px-4 py-3 font-medium text-ink-600">{appt.appointment_time}</td>
                          <td className="px-4 py-3 font-medium capitalize text-ink-600">
                            {(appt.booking_source ?? 'online').replace(/_/g, ' ')}
                          </td>
                          <td className="px-4 py-3 font-medium text-ink-600">
                            {formatTaka(appt.fee)}
                            <span className="block text-xs text-ink-400">
                              {appt.payment_status}
                              {appt.serial_fee_status !== 'legacy' ? ` · serial fee ${appt.serial_fee_status}` : ''}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-block rounded-full border px-2.5 py-1 text-xs font-black capitalize ${STATUS_STYLES[appt.status] ?? STATUS_STYLES.cancelled}`}>
                              {appt.status.replace(/_/g, ' ')}
                            </span>
                            {appt.has_prescription && <span className="block text-xs font-bold text-teal-600 mt-1">Prescription issued</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })
      )}
    </div>
  );
};
