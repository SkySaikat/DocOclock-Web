import {SerialWallet} from '../../components/SerialBilling';
import React,{useEffect,useRef,useState} from 'react';
import {useAuth} from '../../AuthContext';
import {supabase} from '../../supabase';
import {fetchAppointments} from '../../storage';
import {Appointment} from '../../types';
import {useDialogFocus} from '../../hooks/useDialogFocus';
import {useGoogleCalendar} from '../../hooks/useGoogleCalendar';

export const More: React.FC<{onNavigate:(path:string)=>void;onLogout:()=>void}>=({onNavigate,onLogout})=>{
  const {profile,refreshProfile}=useAuth();
  const {isConnected,isConfigured,connect,disconnect}=useGoogleCalendar();
  const [editing,setEditing]=useState(false),[busy,setBusy]=useState(false);
  const [notice,setNotice]=useState(''),[error,setError]=useState('');
  const [panel,setPanel]=useState<'payments'|'privacy'|null>(null);
  const panelRef=useRef<HTMLElement>(null);
  useEffect(()=>{if(panel)panelRef.current?.scrollIntoView({behavior:'smooth',block:'start'});},[panel]);
  const [appointments,setAppointments]=useState<Appointment[]>([]),[loadingPayments,setLoadingPayments]=useState(false);
  const [name,setName]=useState(''),[phone,setPhone]=useState('');
  const dialog=useDialogFocus(editing,()=>{if(!busy)setEditing(false);});
  const fileInput=useRef<HTMLInputElement>(null);
  const openEdit=()=>{setName(profile?.name || profile?.full_name || '');setPhone(profile?.phone || '');setError('');setEditing(true);};
  const save=async(e:React.FormEvent)=>{
    e.preventDefault();if(!profile?.id)return;
    if(name.trim().length<2 || name.trim().length>120){setError('Enter a name between 2 and 120 characters.');return;}
    if(phone.trim() && !/^\+?[\d\s()-]{7,20}$/.test(phone.trim())){setError('Enter a valid phone number.');return;}
    setBusy(true);setError('');
    try {const {error}=await supabase.from('profiles').update({full_name:name.trim(),phone:phone.trim() || null}).eq('id',profile.id);if(error)throw error;await refreshProfile();setEditing(false);setNotice('Profile updated.');}
    catch{setError('Profile could not be saved. Please retry.');}finally{setBusy(false);}
  };
  const upload=async(e:React.ChangeEvent<HTMLInputElement>)=>{
    const file=e.target.files?.[0];if(!file || !profile?.id)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>10*1024*1024){setError('Choose a JPG, PNG or WebP image under 10 MB.');return;}
    setBusy(true);setError('');
    try {const path=`${profile.id}/${crypto.randomUUID()}.${file.type.split('/')[1]}`;const {error}=await supabase.storage.from('avatars').upload(path,file);if(error)throw error;const {data}=supabase.storage.from('avatars').getPublicUrl(path);const result=await supabase.from('profiles').update({image_url:data.publicUrl}).eq('id',profile.id);if(result.error)throw result.error;await refreshProfile();setNotice('Profile photo updated.');}
    catch{setError('Photo could not be saved. Please retry.');}finally{setBusy(false);}
  };
  const showPayments=async()=>{
    setPanel('payments');setLoadingPayments(true);setError('');
    try{setAppointments((await fetchAppointments({patientId:profile?.id})).sort((a,b)=>b.date.localeCompare(a.date)||b.serialNumber-a.serialNumber));}catch{setError('Payment history could not be loaded. Try opening it again.');}finally{setLoadingPayments(false);}
  };
  const row='w-full min-h-12 p-4 text-left border-b border-ink-100 after:content-["›"] after:float-right hover:bg-primary-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500';
  return <div className="max-w-3xl mx-auto space-y-6 pb-10">
    <section className="rounded-2xl bg-white p-6 space-y-3">
      <h1 className="text-2xl font-bold">My account</h1>
      <p className="font-semibold">{profile?.name || profile?.full_name}</p><p>{profile?.email}</p><p>Phone: {profile?.phone || 'Not added'}</p>
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={upload}/>
      <button className="underline mr-6 min-h-11" onClick={openEdit}>Edit Profile</button>
      <button className="underline min-h-11" disabled={busy} onClick={()=>fileInput.current?.click()}>{busy?'Saving…':'Change photo'}</button>
    </section>
    {notice && <p role="status" className="text-green-800">{notice}</p>}
    {error && !editing && <p role="alert" className="text-red-700">{error}</p>}
    <SerialWallet/><section aria-label="Account options" className="rounded-2xl bg-white overflow-hidden">
      <button className={row} onClick={()=>onNavigate('/patient/consultations')}>Consultation History</button>
      <button className={row} onClick={()=>void showPayments()}>Payment History</button>
      <button className={row} onClick={()=>onNavigate('/contact-us')}>Help &amp; Support</button>
      <button className={row} onClick={()=>setPanel('privacy')}>Privacy &amp; Security</button>
    </section>
    {panel==='payments' && <section ref={panelRef} aria-label="Payment history" className="rounded-2xl bg-white p-6 space-y-4">
      <h2 className="text-xl font-semibold">Payment history</h2><p>Fees are paid at the chamber. “Recorded paid” reflects the clinic’s record; this website does not collect payments.</p>
      {loadingPayments?<p role="status">Loading payment records…</p>:appointments.length===0?<p>No appointment payment records yet.</p>:<ul className="divide-y">{appointments.map(a=><li key={a.id} className="py-3"><p>{a.date} · {a.hospitalName} · Serial #{a.serialNumber}</p><p>৳{a.fee} · {['cancelled','expired','no_show'].includes(a.status)?'Inactive appointment':a.paymentStatus==='paid'?'Recorded paid':'Not recorded paid'}</p></li>)}</ul>}
    </section>}
    {panel==='privacy' && <section ref={panelRef} className="rounded-2xl bg-white p-6 space-y-3"><h2 className="text-xl font-semibold">Privacy &amp; security</h2><p>Your account uses a verified sign-in session. Access to appointments, prescriptions and private documents is restricted by account permissions.</p><p>Sign out on shared devices. Contact support for questions about your records or account access.</p><button className="underline min-h-11" onClick={()=>onNavigate('/forgot-password')}>Reset password</button></section>}
    {isConfigured && <section className="rounded-2xl bg-white p-6"><h2 className="text-xl font-semibold">Google Calendar</h2><p>{isConnected?'Calendar connected.':'Connect your calendar to add appointments when booking.'}</p><button className="underline min-h-11" onClick={isConnected?disconnect:connect}>{isConnected?'Disconnect':'Connect calendar'}</button></section>}
    <button onClick={onLogout} className="min-h-12 text-red-700 border border-red-200 rounded-xl px-6">Log out</button>
    {editing && <div className="fixed inset-0 z-[100] bg-black/40 flex items-center justify-center p-4"><section ref={dialog} role="dialog" aria-modal="true" aria-labelledby="edit-profile-title" className="bg-white rounded-2xl p-6 w-full max-w-md"><h2 id="edit-profile-title" className="text-xl font-bold mb-4">Edit profile</h2><form onSubmit={save} className="space-y-4"><label className="block">Full name<input value={name} onChange={e=>setName(e.target.value)} required maxLength={120} className="block border rounded-lg p-3 w-full"/></label><label className="block">Phone number<input type="tel" value={phone} onChange={e=>setPhone(e.target.value)} maxLength={20} className="block border rounded-lg p-3 w-full"/></label>{error&&<p role="alert" className="text-red-700">{error}</p>}<button disabled={busy} className="rounded-lg bg-primary-600 text-white px-5 min-h-12">{busy?'Saving…':'Save profile'}</button><button type="button" disabled={busy} onClick={()=>setEditing(false)} className="ml-4 min-h-12">Cancel</button></form></section></div>}
  </div>;
};
