import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabase';
import { useToast } from '../ToastProvider';

interface Pricing {
  enabled: boolean; merchantReady: boolean; policiesApproved: boolean;
  fee: number; freeLimit: number; freeMonths: number; promoCap: number;
  supportPhone: string | null; businessName: string | null;
}

/** Super-admin controls for the serial-fee model: first 5 free per patient,
 *  then ৳20 (৳10 platform / ৳10 chamber-assistant). Fee and free limit are
 *  locked server-side; charging stays off until every gate is recorded. */
export const PricingSettings: React.FC = () => {
  const { showToast } = useToast();
  const [form, setForm] = useState<Pricing | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: rpcError } = await supabase.rpc('get_serial_pricing_settings');
    if (rpcError) { setError('Pricing settings could not load. Refresh to retry.'); return; }
    setForm(data as Pricing);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (form.enabled && !window.confirm('Enable paid serial booking? Patients will be charged ৳20 after their first 5 free bookings.')) return;
    setBusy(true);
    const { data, error: rpcError } = await supabase.rpc('update_serial_pricing_settings', {
      p_enabled: form.enabled, p_merchant_ready: form.merchantReady,
      p_policies_approved: form.policiesApproved, p_free_months: form.freeMonths,
      p_promo_cap: form.promoCap, p_support_phone: form.supportPhone || '',
      p_business_name: form.businessName || '',
    });
    setBusy(false);
    if (rpcError) { showToast(rpcError.message, 'error'); return; }
    setForm(data as Pricing);
    showToast('Pricing settings saved', 'success');
  };

  if (error) return <section className="rounded-ds-lg bg-white p-6 shadow-ds-soft"><p role="alert" className="text-red-800">{error}</p></section>;
  if (!form) return <section className="rounded-ds-lg bg-white p-6 shadow-ds-soft"><p role="status">Loading pricing settings…</p></section>;
  const check = (key: 'enabled' | 'merchantReady' | 'policiesApproved', label: string, hint: string) => (
    <label className="flex items-start gap-3 rounded-xl border border-ink-100 p-4">
      <input type="checkbox" className="mt-1" checked={form[key]}
        onChange={e => setForm({ ...form, [key]: e.target.checked })} />
      <span><span className="font-bold text-ink-800">{label}</span><br /><span className="text-sm text-ink-500">{hint}</span></span>
    </label>
  );
  const field = 'mt-1 w-full rounded-xl border border-ink-200 px-3 py-2.5';
  return (
    <section className="rounded-ds-lg bg-white p-6 shadow-ds-soft">
      <h2 className="text-lg font-display font-black text-ink-800">Serial Fee Pricing</h2>
      <p className="mt-1 text-sm text-ink-500">First {form.freeLimit} bookings free per patient, then ৳{form.fee} per online
        serial (৳10 DocOclock / ৳10 chamber-assistant), separate from the consultation fee. Walk-ins stay free in the
        same fair queue. Fee and free limit are locked to the approved model.</p>
      <form onSubmit={save} className="mt-5 space-y-4">
        {check('merchantReady', 'Merchant setup complete', 'Payment gateway agreement, settlement and refund route verified in writing.')}
        {check('policiesApproved', 'Policies approved', 'Pricing, privacy, terms and cancellation/refund pages legally reviewed.')}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium">Business name (shown on pricing page)
            <input className={field} value={form.businessName || ''} onChange={e => setForm({ ...form, businessName: e.target.value })} /></label>
          <label className="block text-sm font-medium">Support phone
            <input className={field} autoComplete="tel" value={form.supportPhone || ''} onChange={e => setForm({ ...form, supportPhone: e.target.value })} /></label>
          <label className="block text-sm font-medium">Free bookings valid (months from account creation)
            <input type="number" min={1} max={24} className={field} value={form.freeMonths}
              onChange={e => setForm({ ...form, freeMonths: Number(e.target.value) })} /></label>
          <label className="block text-sm font-medium">Promo cap (assistant share funded on free bookings, per chamber/month)
            <input type="number" min={0} max={100000} className={field} value={form.promoCap}
              onChange={e => setForm({ ...form, promoCap: Number(e.target.value) })} /></label>
        </div>
        {check('enabled', 'Enable paid serial booking', 'Server refuses this until merchant, policies, support phone and business name are all recorded.')}
        <button disabled={busy} className="rounded-full bg-primary-600 px-6 py-3 font-semibold text-white disabled:opacity-50">
          {busy ? 'Saving…' : 'Save pricing settings'}</button>
      </form>
    </section>
  );
};
