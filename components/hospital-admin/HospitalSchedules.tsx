import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Pencil, Save, Stethoscope, X } from 'lucide-react';
import { supabase } from '../../supabase';
import { OpsEmpty, OpsError, OpsSkeleton, opsErrorMessage } from '../admin/OpsStates';
import {
  DAY_NAMES, ScheduleDayInput, formatTaka, scheduleDayIndex, validateScheduleDays,
} from '../../utils/adminOps';

interface OpsChamber {
  chamber_id: string;
  doctor_id: string;
  doctor_name: string;
  specialty: string | null;
  hospital_name: string;
  address: string;
  status: string;
  consultation_fee: number;
  fee_report: number | null;
  daily_booking_limit: number;
  branch_name: string | null;
  sector_name: string | null;
  schedules: { day_of_week: string; start_time: string; end_time: string; max_patients: number }[];
}

const inputCls = 'w-full p-2.5 rounded-ds-sm border border-ink-200 bg-ink-50 font-bold text-ink-800 outline-none focus:border-medical-500 focus:bg-white text-sm';
const labelCls = 'block text-[10px] font-black text-ink-400 uppercase tracking-widest mb-1';

/**
 * Schedule/chamber editing for this hospital's doctors. Saving replaces the
 * chamber's weekly schedule atomically via RPC and is audit-logged; it does
 * not touch today's live queue.
 */
export const HospitalSchedules: React.FC<{ hospitalId: string }> = ({ hospitalId }) => {
  const [chambers, setChambers] = useState<OpsChamber[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ScheduleDayInput[]>([]);
  const [fee, setFee] = useState('');
  const [dailyLimit, setDailyLimit] = useState('');
  const [status, setStatus] = useState('active');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: rpcError } = await supabase.rpc('hospital_ops_chambers', {
      p_hospital: hospitalId,
    });
    setLoading(false);
    if (rpcError) {
      setError(opsErrorMessage(rpcError, 'Chambers could not load.'));
      return;
    }
    setError('');
    setChambers((data ?? []) as OpsChamber[]);
  }, [hospitalId]);

  useEffect(() => { void load(); }, [load]);

  const startEditing = (chamber: OpsChamber) => {
    setEditingId(chamber.chamber_id);
    setFormError('');
    setNotice('');
    setFee(String(chamber.consultation_fee ?? 0));
    setDailyLimit(String(chamber.daily_booking_limit ?? 30));
    setStatus(chamber.status === 'inactive' ? 'inactive' : 'active');
    setDraft(
      chamber.schedules
        .map(s => ({
          day: scheduleDayIndex(s.day_of_week),
          start_time: s.start_time,
          end_time: s.end_time,
          max_patients: s.max_patients,
        }))
        .filter(s => s.day >= 0)
        .sort((a, b) => a.day - b.day),
    );
  };

  const toggleDay = (day: number) => {
    setDraft(prev =>
      prev.some(d => d.day === day)
        ? prev.filter(d => d.day !== day)
        : [...prev, { day, start_time: '15:00', end_time: '21:00', max_patients: 30 }]
            .sort((a, b) => a.day - b.day),
    );
  };

  const updateDay = (day: number, patch: Partial<ScheduleDayInput>) => {
    setDraft(prev => prev.map(d => (d.day === day ? { ...d, ...patch } : d)));
  };

  const save = async (chamber: OpsChamber) => {
    const validation = validateScheduleDays(draft);
    if (validation) { setFormError(validation); return; }
    const feeValue = Number(fee);
    const limitValue = Number(dailyLimit);
    if (!Number.isFinite(feeValue) || feeValue < 0) { setFormError('Consultation fee must be 0 or more.'); return; }
    if (!Number.isInteger(limitValue) || limitValue < 1 || limitValue > 500) {
      setFormError('Daily booking limit must be 1–500.'); return;
    }
    setSaving(true);
    setFormError('');
    const { data, error: rpcError } = await supabase.rpc('hospital_chamber_schedule_save', {
      p_hospital: hospitalId,
      p_chamber: chamber.chamber_id,
      p_schedules: draft,
      p_consultation_fee: feeValue,
      p_daily_booking_limit: limitValue,
      p_status: status,
    });
    setSaving(false);
    if (rpcError) {
      setFormError(opsErrorMessage(rpcError, 'Schedule could not be saved.'));
      return;
    }
    setChambers((data ?? []) as OpsChamber[]);
    setEditingId(null);
    setNotice(`Schedule saved for ${chamber.doctor_name}. The change is audit-logged and applies to future bookings.`);
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-display text-lg font-black text-ink-800 flex items-center gap-2">
          <CalendarClock size={20} className="text-medical-500" /> Chambers &amp; Schedules
        </h3>
        <p className="text-sm font-medium text-ink-500 mt-1">
          Weekly chamber hours for your doctors. Edits apply to future bookings and are
          recorded in the audit log; today's live queue is not changed.
        </p>
      </div>
      {notice && <p role="status" className="rounded-ds-sm bg-emerald-50 border border-emerald-100 p-4 font-bold text-emerald-700">{notice}</p>}

      {loading && chambers === null ? (
        <OpsSkeleton label="Loading chambers…" />
      ) : error ? (
        <OpsError message={error} onRetry={() => void load()} />
      ) : !chambers || chambers.length === 0 ? (
        <OpsEmpty title="No chambers linked to this hospital yet."
          detail="Approve a doctor's chamber request or link a doctor from the roster first." />
      ) : (
        chambers.map(chamber => (
          <section key={chamber.chamber_id} className="bg-white border border-ink-100 rounded-ds-md shadow-sm p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 bg-teal-50 rounded-ds-sm flex items-center justify-center shrink-0">
                  <Stethoscope size={18} className="text-teal-600" />
                </div>
                <div>
                  <p className="font-black text-ink-800">
                    {chamber.doctor_name}
                    {chamber.status !== 'active' && (
                      <span className="ml-2 rounded-full bg-red-50 border border-red-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-red-600">
                        Inactive
                      </span>
                    )}
                  </p>
                  <p className="text-xs font-medium text-ink-500">
                    {[chamber.specialty, chamber.branch_name, chamber.sector_name].filter(Boolean).join(' · ') || chamber.hospital_name}
                  </p>
                  <p className="text-xs font-bold text-ink-600 mt-1">
                    Fee {formatTaka(chamber.consultation_fee)} · daily limit {chamber.daily_booking_limit}
                  </p>
                  {chamber.schedules.length === 0 ? (
                    <p className="text-xs font-bold text-orange-600 mt-1">
                      No weekly schedule — patients cannot book this chamber yet.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-0.5 text-xs font-medium text-ink-600">
                      {[...chamber.schedules]
                        .sort((a, b) => scheduleDayIndex(a.day_of_week) - scheduleDayIndex(b.day_of_week))
                        .map(s => (
                          <li key={`${s.day_of_week}-${s.start_time}`}>
                            <span className="font-black text-ink-700">
                              {DAY_NAMES[scheduleDayIndex(s.day_of_week)] ?? s.day_of_week}
                            </span>{' '}
                            {s.start_time} – {s.end_time} · up to {s.max_patients} patients
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              </div>
              {editingId !== chamber.chamber_id && (
                <button onClick={() => startEditing(chamber)}
                  className="flex items-center gap-1.5 px-3 py-2 bg-medical-500 text-white text-xs font-black rounded-ds-sm">
                  <Pencil size={12} /> Edit schedule
                </button>
              )}
            </div>

            {editingId === chamber.chamber_id && (
              <div className="mt-5 border-t border-ink-100 pt-5 space-y-4">
                {formError && <p role="alert" className="rounded-ds-sm bg-red-50 border border-red-100 p-3 font-bold text-red-700">{formError}</p>}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className={labelCls}>Consultation fee (৳)</label>
                    <input type="number" min={0} className={inputCls} value={fee} onChange={e => setFee(e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>Daily booking limit</label>
                    <input type="number" min={1} max={500} className={inputCls} value={dailyLimit} onChange={e => setDailyLimit(e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>Chamber status</label>
                    <select className={inputCls} value={status} onChange={e => setStatus(e.target.value)}>
                      <option value="active">Active — accepting bookings</option>
                      <option value="inactive">Inactive — bookings paused</option>
                    </select>
                  </div>
                </div>
                <div>
                  <p className={labelCls}>Weekly sessions</p>
                  <div className="flex flex-wrap gap-2">
                    {DAY_NAMES.map((name, day) => {
                      const active = draft.some(d => d.day === day);
                      return (
                        <button key={name} type="button" onClick={() => toggleDay(day)} aria-pressed={active}
                          className={`px-3 py-1.5 rounded-full text-xs font-black border ${
                            active
                              ? 'bg-medical-500 text-white border-medical-500'
                              : 'bg-white text-ink-500 border-ink-200'
                          }`}>
                          {name.slice(0, 3)}
                        </button>
                      );
                    })}
                  </div>
                  {draft.length === 0 && (
                    <p className="mt-2 text-xs font-bold text-orange-600">
                      No days selected — saving will leave this chamber unbookable.
                    </p>
                  )}
                  <div className="mt-3 space-y-2">
                    {draft.map(entry => (
                      <div key={entry.day} className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
                        <p className="font-black text-ink-700 text-sm pb-2">{DAY_NAMES[entry.day]}</p>
                        <div>
                          <label className={labelCls}>Start</label>
                          <input className={inputCls} value={entry.start_time} placeholder="15:00"
                            onChange={e => updateDay(entry.day, { start_time: e.target.value })} />
                        </div>
                        <div>
                          <label className={labelCls}>End</label>
                          <input className={inputCls} value={entry.end_time} placeholder="21:00"
                            onChange={e => updateDay(entry.day, { end_time: e.target.value })} />
                        </div>
                        <div>
                          <label className={labelCls}>Max patients</label>
                          <input type="number" min={1} max={500} className={inputCls} value={entry.max_patients}
                            onChange={e => updateDay(entry.day, { max_patients: Number(e.target.value) })} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => void save(chamber)} disabled={saving}
                    className="flex items-center gap-2 px-5 py-2.5 bg-medical-500 text-white text-sm font-black rounded-ds-sm disabled:opacity-50">
                    <Save size={14} /> {saving ? 'Saving…' : 'Save schedule'}
                  </button>
                  <button onClick={() => setEditingId(null)} disabled={saving}
                    className="flex items-center gap-2 px-5 py-2.5 bg-ink-200 text-ink-700 text-sm font-black rounded-ds-sm">
                    <X size={14} /> Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        ))
      )}
    </div>
  );
};
