import React, { useState } from 'react';
import { Building2, Save } from 'lucide-react';
import { supabase } from '../../supabase';
import { opsErrorMessage } from '../admin/OpsStates';
import type { Hospital } from '../../hooks/useHospitalAdminData';

const inputCls = 'w-full p-3 rounded-ds-sm border border-ink-200 bg-ink-50 font-bold text-ink-800 outline-none focus:ring-2 focus:ring-medical-500/20 focus:border-medical-500 focus:bg-white transition-all text-sm';
const labelCls = 'block text-[10px] font-black text-ink-400 uppercase tracking-widest mb-1.5';

/** Organisation profile/settings for the signed-in hospital admin's own hospital. */
export const HospitalProfileSettings: React.FC<{
  hospital: Hospital;
  onSaved: () => void;
}> = ({ hospital, onSaved }) => {
  const [form, setForm] = useState({
    name: hospital.name ?? '',
    address: hospital.address ?? '',
    contact_info: hospital.contact_info ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const dirty =
    form.name !== (hospital.name ?? '') ||
    form.address !== (hospital.address ?? '') ||
    form.contact_info !== (hospital.contact_info ?? '');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    const { error: rpcError } = await supabase.rpc('hospital_profile_update', {
      p_hospital: hospital.id,
      p_name: form.name.trim(),
      p_address: form.address.trim(),
      p_contact_info: form.contact_info.trim(),
    });
    setSaving(false);
    if (rpcError) {
      setError(opsErrorMessage(rpcError, 'Hospital profile could not be saved.'));
      return;
    }
    setNotice('Hospital profile saved. Changes are recorded in the audit log.');
    onSaved();
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-display text-lg font-black text-ink-800 flex items-center gap-2">
          <Building2 size={20} className="text-medical-500" /> Organisation Profile
        </h3>
        <p className="text-sm font-medium text-ink-500 mt-1">
          This is how your hospital appears to patients and doctors. Only your hospital's
          admin can edit it; every change is audit-logged.
        </p>
      </div>
      {error && <p role="alert" className="rounded-ds-sm bg-red-50 border border-red-100 p-4 font-bold text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-ds-sm bg-emerald-50 border border-emerald-100 p-4 font-bold text-emerald-700">{notice}</p>}
      <form onSubmit={save} className="bg-white border border-ink-100 rounded-ds-md p-6 shadow-sm space-y-4">
        <div>
          <label className={labelCls} htmlFor="hospital-name">Hospital name</label>
          <input id="hospital-name" required minLength={2} maxLength={160} className={inputCls}
            value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
        </div>
        <div>
          <label className={labelCls} htmlFor="hospital-address">Address</label>
          <textarea id="hospital-address" required minLength={5} maxLength={300} rows={2} className={inputCls}
            value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} />
        </div>
        <div>
          <label className={labelCls} htmlFor="hospital-contact">Contact info (phone / email shown to patients)</label>
          <input id="hospital-contact" maxLength={300} className={inputCls} placeholder="e.g. 01xxxxxxxxx · frontdesk@hospital.example"
            value={form.contact_info} onChange={e => setForm(f => ({ ...f, contact_info: e.target.value }))} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={saving || !dirty}
            className="flex items-center gap-2 px-5 py-2.5 bg-medical-500 text-white text-sm font-black rounded-ds-sm disabled:opacity-50">
            <Save size={16} /> {saving ? 'Saving…' : 'Save profile'}
          </button>
          {!dirty && <span className="text-xs font-bold text-ink-400">No unsaved changes.</span>}
        </div>
      </form>
      <p className="text-xs font-medium text-ink-400">
        Hospital ownership and admin-account assignment stay with the platform super admin —
        they cannot be changed from here.
      </p>
    </div>
  );
};
