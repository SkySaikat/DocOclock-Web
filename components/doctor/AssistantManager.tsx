import { PROFILE_FIELDS } from '../../utils/profileFields';
import React, { useState, useEffect } from 'react';
import { supabase } from '../../supabase';
import { Shield, Trash2, Pencil, Lock, Phone, User, Check, X } from 'lucide-react';
import { DashboardButton } from '../dashboard';
import { PanelHeader } from './manage/PanelHeader';
import { PatientAvatar } from './queue/PatientAvatar';
import { useToast } from '../ToastProvider';
import { useAuth } from '../../AuthContext';
import { inviteDoctorAssistant } from '../../utils/hospitalAccounts';
import { validateStaffInvite, normalizeBdMobile } from '../../utils/registration';

export const AssistantManager = () => {
  const { profile } = useAuth();
  const [assistants, setAssistants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  // Figma Assistants list: the edited row is highlighted (primary-50) and expands to its permission toggles + remove.
  const [openId, setOpenId] = useState<string | null>(null);
  const { showToast } = useToast();
  const [formData, setFormData] = useState({
    full_name: '',
    phone: '',
    email: '',
    manage_queue: true,
    manage_appointments: true,
  });

  useEffect(() => {
    fetchAssistants();
  }, [profile?.id]);

  const fetchAssistants = async () => {
    if (!profile?.id) return;
    const { data, error } = await supabase
      .from('profiles')
      .select(PROFILE_FIELDS)
      .eq('role', 'ASSISTANT')
      .eq('parent_id', profile.id);
    
    if (data) setAssistants(data);
    setLoading(false);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const invalid = validateStaffInvite({ name: formData.full_name, email: formData.email, phone: formData.phone, requirePhone: true });
    if (invalid) { showToast(invalid, 'error'); return; }
    try {
      await inviteDoctorAssistant({
        name: formData.full_name.trim(),
        email: formData.email.trim(),
        phone: normalizeBdMobile(formData.phone) || formData.phone,
        permissions: { manage_queue: formData.manage_queue, manage_appointments: formData.manage_appointments },
      });
      setIsCreating(false);
      setFormData({ full_name: '', phone: '', email: '', manage_queue: true, manage_appointments: true });
      showToast('Invitation sent. Your assistant sets their own password from the email link.', 'success');
      fetchAssistants();
    } catch (error) {
      showToast('Error inviting assistant: ' + (error instanceof Error ? error.message : 'Please retry.'), 'error');
    }
  };

  const handleDelete = async (id: string, name?: string) => {
    if (window.confirm(`Remove assistant ${name || ''}? They will immediately lose queue and appointment access.`)) {
      await supabase.from('profiles').delete().eq('id', id);
      fetchAssistants();
    }
  };

  const togglePermission = async (id: string, currentPermissions: any, key: string) => {
    const newPerms = { ...currentPermissions, [key]: !currentPermissions[key] };
    await supabase.from('profiles').update({ permissions: newPerms }).eq('id', id);
    fetchAssistants();
  };

  if (loading) return <p className="py-8 text-center text-ds-body text-content-tertiary">Loading staff...</p>;

  const FIELD = 'h-[46px] w-full rounded-2xl bg-ink-50 pl-10 pr-4 text-ds-body text-content-primary outline-none placeholder:text-content-tertiary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500';
  const TOGGLE = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-ds-small transition-colors duration-ds-fast ease-ds-out ${on ? 'bg-primary-500 text-white' : 'bg-white text-content-tertiary'}`;

  return (
    <div className="flex flex-col gap-6 font-display">
      <PanelHeader title="Assistants" action="Add Assistant" onAction={!isCreating ? () => setIsCreating(true) : undefined} />

      {/* Add Assistant modal (Figma 368:17322) */}
      {isCreating && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 p-4 ds-fade-in" role="dialog" aria-modal="true" aria-labelledby="add-assistant-title">
          <form onSubmit={handleCreate} className="relative flex w-full max-w-[644px] flex-col gap-5 rounded-ds-xl bg-white p-6 shadow-ds-modal md:p-9">
            <div className="flex items-start justify-between gap-4">
              <div className="flex flex-col gap-2">
                <h3 id="add-assistant-title" className="text-ds-title-24 text-content-primary">Add Assistant</h3>
                <p className="text-ds-body text-content-secondary">Invite your staff by email — they set their own password. Never type a password for them.</p>
              </div>
              <button type="button" onClick={() => setIsCreating(false)} aria-label="Close" className="grid size-10 shrink-0 place-items-center rounded-full bg-ink-50 text-content-tertiary hover:text-[#ed7272]"><X size={20} /></button>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-3">
                <span className="text-ds-paragraph text-content-secondary">Name</span>
                <span className="relative block">
                  <User size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-content-tertiary" />
                  <input required autoComplete="off" name="assistant-full-name" value={formData.full_name} onChange={e => setFormData({...formData, full_name: e.target.value})} className={FIELD} placeholder="e.g. John Doe" />
                </span>
              </label>
              <label className="flex flex-col gap-3">
                <span className="text-ds-paragraph text-content-secondary">Phone Number (Login ID)</span>
                <span className="relative block">
                  <Phone size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-content-tertiary" />
                  <input required autoComplete="off" name="assistant-phone" inputMode="tel" pattern="01[3-9][0-9]{8}" title="Bangladesh mobile: 01XXXXXXXXX" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} className={FIELD} placeholder="01XXXXXXXXX" />
                </span>
              </label>
              <label className="flex flex-col gap-3 md:col-span-2">
                <span className="text-ds-paragraph text-content-secondary">Email (set-password invitation)</span>
                <span className="relative block">
                  <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-content-tertiary" />
                  <input required type="email" autoComplete="off" name="assistant-invite-email" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} className={FIELD} placeholder="assistant@example.com" />
                </span>
              </label>
            </div>
            <div className="flex flex-col gap-3">
              <span className="flex items-center gap-2 text-ds-paragraph text-content-secondary"><Shield size={16} className="text-primary-500" /> Role</span>
              <div className="flex flex-wrap gap-2 rounded-2xl bg-ink-50 p-2">
                <button type="button" aria-pressed={formData.manage_queue} onClick={() => setFormData({...formData, manage_queue: !formData.manage_queue})} className={TOGGLE(formData.manage_queue)}>
                  {formData.manage_queue ? <Check size={12} /> : <X size={12} />} Queue Manager
                </button>
                <button type="button" aria-pressed={formData.manage_appointments} onClick={() => setFormData({...formData, manage_appointments: !formData.manage_appointments})} className={TOGGLE(formData.manage_appointments)}>
                  {formData.manage_appointments ? <Check size={12} /> : <X size={12} />} Appointment Manager
                </button>
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <DashboardButton type="button" variant="secondary" icon={false} onClick={() => setIsCreating(false)} className="flex-1 px-4">Cancel</DashboardButton>
              <DashboardButton type="submit" variant="primary" icon={false} className="flex-[2] px-4">Send Invitation</DashboardButton>
            </div>
          </form>
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {assistants.length === 0 && (
          <li className="rounded-2xl border border-dashed border-ink-200 p-8 text-center text-ds-body text-content-tertiary">You haven't added any assistants yet.</li>
        )}
        {assistants.map(assistant => {
          const open = openId === assistant.id;
          const perms = assistant.permissions || {};
          return (
            <li key={assistant.id} className={`flex flex-col gap-3 rounded-2xl p-4 transition-colors duration-ds-fast ease-ds-out ${open ? 'bg-primary-50' : ''}`}>
              <div className="flex items-center gap-3">
                <PatientAvatar name={assistant.full_name || '?'} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-ds-body text-content-primary">{assistant.full_name}</p>
                  <p className="truncate text-ds-body text-content-secondary">
                    {[perms.manage_queue && 'Queue', perms.manage_appointments && 'Appointments'].filter(Boolean).join(' · ') || 'No access'} · {assistant.phone}{assistant.registration_status && assistant.registration_status!=='approved' ? ` · ${assistant.registration_status}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : assistant.id)}
                  aria-expanded={open}
                  aria-label={`Edit ${assistant.full_name}`}
                  className={`grid size-[42px] shrink-0 place-items-center rounded-full border transition-colors duration-ds-fast ease-ds-out ${open ? 'border-primary-500 text-primary-500' : 'border-ink-200 text-content-secondary'}`}
                >
                  <Pencil size={14} />
                </button>
              </div>
              {assistant.registration_status==='pending' && <div className="rounded-xl bg-primary-50 p-3 text-sm"><p>Hospital-created assistant awaiting your approval. Approval grants queue and appointment access across your practice.</p><button className="mt-2 rounded-full bg-primary-600 px-4 py-2 text-white" onClick={async()=>{const {error}=await supabase.rpc('approve_hospital_assistant',{p_assistant:assistant.id});if(error)showToast(error.message,'error');else{showToast('Assistant approved','success');void fetchAssistants();}}}>Approve assistant access</button><button className="mt-2 ml-2 rounded-full border border-ink-200 px-4 py-2" onClick={() => handleDelete(assistant.id, assistant.full_name)}>Decline</button></div>}
              {open && (
                <div className="flex flex-wrap items-center gap-2 pl-12">
                  <button onClick={() => togglePermission(assistant.id, perms, 'manage_queue')} aria-pressed={!!perms.manage_queue} className={TOGGLE(!!perms.manage_queue)}>
                    {perms.manage_queue ? <Check size={12} /> : <X size={12} />} Queue Access
                  </button>
                  <button onClick={() => togglePermission(assistant.id, perms, 'manage_appointments')} aria-pressed={!!perms.manage_appointments} className={TOGGLE(!!perms.manage_appointments)}>
                    {perms.manage_appointments ? <Check size={12} /> : <X size={12} />} Appointments Access
                  </button>
                  <button onClick={() => handleDelete(assistant.id, assistant.full_name)} className="ml-auto inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-ds-small text-[#ed7272] hover:bg-white">
                    <Trash2 size={12} /> Remove
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
