import React, { useState } from 'react';
import { Building2, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../supabase';
import { validateHospitalRegistration, HospitalRegistrationInput } from '../../utils/registration';

const empty: HospitalRegistrationInput = {
  hospitalName: '', address: '', district: '', contactName: '',
  contactEmail: '', contactPhone: '', tradeLicenceRef: '', message: '',
};

export const HospitalRegistration: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const set = (key: keyof HospitalRegistrationInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validateHospitalRegistration(form);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    const { error: rpcError } = await supabase.rpc('submit_hospital_registration', {
      p_hospital_name: form.hospitalName.trim(), p_address: form.address.trim(),
      p_district: form.district.trim() || null, p_contact_name: form.contactName.trim(),
      p_contact_email: form.contactEmail.trim().toLowerCase(), p_contact_phone: form.contactPhone.trim(),
      p_trade_licence_ref: form.tradeLicenceRef.trim() || null, p_message: form.message.trim() || null,
    });
    setBusy(false);
    if (rpcError) { setError(rpcError.message); return; }
    setDone(true);
  };

  const field = 'mt-1 w-full rounded-xl border border-ink-200 px-3 py-3';
  if (done) return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <CheckCircle2 className="mx-auto text-medical-600" size={48} />
      <h1 className="mt-4 text-2xl font-bold">Registration request received</h1>
      <p className="mt-3 text-ink-600">Our team reviews every hospital before activation. If approved, we will contact
        {form.contactEmail ? <> <strong>{form.contactEmail}</strong></> : ' you'} to provision your hospital-admin
        account. Submitting this form does not create a login.</p>
      <button className="mt-6 rounded-full bg-primary-600 px-6 py-3 font-semibold text-white" onClick={() => onNavigate('/hospitals')}>Back to hospitals</button>
    </div>
  );

  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <div className="flex items-center gap-3"><Building2 className="text-medical-600" size={32} />
        <h1 className="text-3xl font-bold">Register your hospital</h1></div>
      <p className="mt-3 text-ink-600">Tell us about your facility and the person who will administer it.
        A platform administrator verifies and approves every hospital before any account is created.</p>
      <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">{error}</p>}
        <label className="block text-sm font-medium">Hospital / clinic name *
          <input required autoComplete="organization" className={field} value={form.hospitalName} onChange={set('hospitalName')} /></label>
        <label className="block text-sm font-medium">Full address *
          <input required autoComplete="street-address" className={field} value={form.address} onChange={set('address')} /></label>
        <label className="block text-sm font-medium">District
          <input autoComplete="address-level2" className={field} value={form.district} onChange={set('district')} /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium">Contact person (future hospital admin) *
            <input required autoComplete="name" className={field} value={form.contactName} onChange={set('contactName')} /></label>
          <label className="block text-sm font-medium">Contact email *
            <input required type="email" autoComplete="email" className={field} value={form.contactEmail} onChange={set('contactEmail')} /></label>
          <label className="block text-sm font-medium">Contact mobile (Bangladesh) *
            <input required type="tel" autoComplete="tel" inputMode="tel" placeholder="01XXXXXXXXX" className={field} value={form.contactPhone} onChange={set('contactPhone')} /></label>
          <label className="block text-sm font-medium">Trade licence reference
            <input autoComplete="off" className={field} value={form.tradeLicenceRef} onChange={set('tradeLicenceRef')} /></label>
        </div>
        <label className="block text-sm font-medium">Anything we should know?
          <textarea rows={3} maxLength={1000} className={field} value={form.message} onChange={set('message')} /></label>
        <button disabled={busy} className="w-full rounded-full bg-primary-600 px-6 py-3.5 font-semibold text-white disabled:opacity-50">
          {busy ? 'Submitting…' : 'Submit registration request'}</button>
        <p className="text-sm text-ink-500">Already approved? <a className="font-semibold text-primary-700 underline" href="/hospital-admin/login">Hospital admin sign-in</a></p>
      </form>
    </div>
  );
};
