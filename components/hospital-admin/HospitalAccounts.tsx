import React,{useEffect,useState} from 'react';
import {supabase} from '../../supabase';
import {createHospitalAccount,HospitalAccountInput} from '../../utils/hospitalAccounts';
import {validateStaffInvite,validateBranchInput,findDuplicate,normalizeBdMobile} from '../../utils/registration';

type Member={id:string;full_name:string;email:string;role:string;registration_status:string;is_active:boolean;bmdc_number?:string|null;phone?:string|null};
export function HospitalAccounts({hospitalId,branches,onChange}:{hospitalId:string;branches:{id:string;name:string}[];onChange:()=>void}) {
 const empty={role:'DOCTOR' as HospitalAccountInput['role'],name:'',email:'',phone:'',bmdc:'',specialty:'',branchId:'',doctorId:''};
 const [form,setForm]=useState(empty),[members,setMembers]=useState<Member[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[removing,setRemoving]=useState<Member|null>(null);
 const [branchForm,setBranchForm]=useState({name:'',address:'',contact:''}),[showBranchForm,setShowBranchForm]=useState(false);
 const load=async()=>{setLoading(true);const {data,error}=await supabase.rpc('hospital_team',{p_hospital:hospitalId});if(error)setError('Team could not load. Please retry.');else setMembers(data||[]);setLoading(false);};
 useEffect(()=>{void load();},[hospitalId]);
 const createBranch=async(e:React.FormEvent)=>{e.preventDefault();const invalid=validateBranchInput(branchForm.name,branchForm.address);if(invalid){setError(invalid);return;}
  if(branches.some(b=>b.name.trim().toLowerCase()===branchForm.name.trim().toLowerCase())){setError('A branch with this name already exists in this hospital.');return;}
  setBusy(true);setError('');const {data,error}=await supabase.rpc('create_hospital_branch',{p_hospital:hospitalId,p_name:branchForm.name.trim(),p_address:branchForm.address.trim(),p_contact:branchForm.contact.trim()||null});
  setBusy(false);if(error){setError(error.message);return;}
  setBranchForm({name:'',address:'',contact:''});setShowBranchForm(false);
  setForm(f=>({...f,role:'BRANCH_MANAGER',branchId:data}));setNotice('Branch created. Now invite its branch manager below.');onChange();};
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setError('');setNotice('');
  const invalid=validateStaffInvite({name:form.name,email:form.email,phone:form.phone,requirePhone:form.role==='ASSISTANT'});
  if(invalid){setError(invalid);return;}
  if(form.role==='DOCTOR'&&(!form.bmdc.trim()||!form.specialty.trim())){setError('BMDC number and specialty are required; platform verification is required before sign-in.');return;}
  const duplicate=findDuplicate(members,{email:form.email,phone:form.phone||undefined,bmdcNumber:form.role==='DOCTOR'?form.bmdc:undefined});
  if(duplicate){setError(duplicate==='bmdc'?'A doctor account already uses this BMDC number. Link the existing doctor from the roster instead.':`An account already uses this ${duplicate}. Existing accounts are never overwritten.`);return;}
  setBusy(true);try{await createHospitalAccount({...form,phone:normalizeBdMobile(form.phone)||form.phone||undefined,hospitalId});
   setNotice(form.role==='DOCTOR'?'Invitation sent. Platform BMDC verification is required before sign-in and booking.':form.role==='ASSISTANT'?'Invitation sent. The linked doctor must approve access in Settings → Assistants before sign-in.':'Branch manager invitation sent. They set their own password from the email link.');
   setForm(empty);await load();onChange();}catch(e){setError(e instanceof Error?e.message:'Invitation could not be sent.');}finally{setBusy(false);}};
 const remove=async()=>{if(!removing)return;setBusy(true);setError('');const {error}=await supabase.rpc('hospital_remove_member',{p_hospital:hospitalId,p_member:removing.id});if(error)setError(error.message);else{setNotice(`${removing.full_name} removed from this hospital. Clinical history is retained.`);setRemoving(null);await load();onChange();}setBusy(false);};
 const field=(key:keyof typeof empty,label:string,type='text',required=true)=><label className="block text-sm font-medium text-ink-700">{label}<input required={required} type={type} maxLength={254} autoComplete="off" name={`hospital-account-${key}`} value={form[key]} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))} className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-3"/></label>;
 return <div className="space-y-6">
  <div><h2 className="text-xl font-bold">Hospital accounts</h2><p className="mt-2 text-sm text-ink-500">Invite new doctor, assistant and branch management accounts by email — each person sets their own password. Existing accounts can’t be overwritten. Doctors need platform verification; assistants need their doctor’s approval.</p></div>
  {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-700">{error}</p>}{notice && <p role="status" className="rounded-xl bg-primary-50 p-4 text-primary-700">{notice}</p>}
  <form onSubmit={submit} className="space-y-4 rounded-2xl border border-ink-200 bg-white p-5">
   <label className="block text-sm font-medium">Account role<select value={form.role} onChange={e=>setForm(f=>({...f,role:e.target.value as typeof form.role}))} className="mt-1 w-full rounded-xl border p-3"><option value="DOCTOR">Doctor</option><option value="ASSISTANT">Doctor assistant</option><option value="BRANCH_MANAGER">Branch manager</option></select></label>
   <div className="grid gap-4 sm:grid-cols-2">{field('name','Full name')}{field('email','Email (set-password invitation)','email')}{field('phone',form.role==='ASSISTANT'?'Mobile number (01xxxxxxxxx)':'Mobile number (optional)','tel',form.role==='ASSISTANT')}
    {form.role==='DOCTOR' && <>{field('bmdc','BMDC registration number')}{field('specialty','Specialty')}</>}
   </div>
   {form.role==='ASSISTANT' && <label className="block text-sm">Linked doctor<select required value={form.doctorId} onChange={e=>setForm(f=>({...f,doctorId:e.target.value}))} className="mt-1 w-full rounded-xl border p-3"><option value="">Choose a doctor</option>{members.filter(m=>m.role==='DOCTOR'&&m.is_active).map(m=><option value={m.id} key={m.id}>{m.full_name}</option>)}</select></label>}
   {form.role==='BRANCH_MANAGER' && <div className="space-y-3">
    <label className="block text-sm">Branch<select required value={form.branchId} onChange={e=>setForm(f=>({...f,branchId:e.target.value}))} className="mt-1 w-full rounded-xl border p-3"><option value="">Choose a branch</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    {branches.length===0 && <p className="text-sm text-ink-500">No branches yet — create the branch first, then invite its manager.</p>}
    <button type="button" onClick={()=>setShowBranchForm(v=>!v)} className="min-h-11 rounded-full border border-ink-200 px-4 text-sm font-semibold">{showBranchForm?'Hide new branch form':'+ Create a new branch first'}</button>
    {showBranchForm && <div className="space-y-3 rounded-xl bg-ink-50 p-4">
     <label className="block text-sm">Branch name<input required autoComplete="off" name="new-branch-name" value={branchForm.name} onChange={e=>setBranchForm(f=>({...f,name:e.target.value}))} className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-3"/></label>
     <label className="block text-sm">Branch address<input required autoComplete="off" name="new-branch-address" value={branchForm.address} onChange={e=>setBranchForm(f=>({...f,address:e.target.value}))} className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-3"/></label>
     <label className="block text-sm">Contact info (optional)<input autoComplete="off" name="new-branch-contact" value={branchForm.contact} onChange={e=>setBranchForm(f=>({...f,contact:e.target.value}))} className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-3"/></label>
     <button type="button" disabled={busy} onClick={e=>void createBranch(e)} className="rounded-full bg-primary-600 px-5 py-3 font-semibold text-white disabled:opacity-50">{busy?'Creating…':'Create branch'}</button>
    </div>}
   </div>}
   <p className="text-xs leading-relaxed text-ink-500">Confirm the recipient’s email before inviting. No password is typed or shared here. Replacing a branch manager revokes the previous manager’s access.</p>
   <button disabled={busy} className="rounded-full bg-primary-600 px-5 py-3 font-semibold text-white disabled:opacity-50">{busy?'Sending…':'Send invitation'}</button>
  </form>
  <div className="space-y-3"><div className="flex items-center justify-between"><h3 className="font-semibold">Doctors and management</h3><button onClick={()=>void load()} className="min-h-10 px-3 text-sm underline">Refresh team</button></div>
   {loading?<p role="status">Loading hospital accounts…</p>:members.length===0?<p>No accounts yet. Invite an account or link an existing doctor in Roster.</p>:members.map(m=><div key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-200 bg-white p-4"><div className="min-w-0"><p className="font-semibold break-words">{m.full_name}</p><p className="text-sm text-ink-500">{m.role.replaceAll('_',' ').toLowerCase()} · {!m.is_active?'Removed':m.registration_status}</p><p className="break-all text-sm text-ink-500">{m.email}</p></div>{m.is_active && <button disabled={busy} onClick={()=>setRemoving(m)} className="min-h-11 rounded-full border border-red-200 px-4 text-sm text-red-700">Remove access</button>}</div>)}
  </div>
  {removing && <div role="alertdialog" aria-label="Confirm hospital access removal" className="rounded-2xl border border-red-200 bg-red-50 p-5"><h3 className="font-semibold">Remove {removing.full_name}?</h3><p className="my-3 text-sm">This removes hospital access. Doctor chambers here will stop accepting bookings; active appointments must be resolved first. Existing clinical records and the doctor’s other practices remain intact.</p><div className="flex gap-3"><button disabled={busy} onClick={()=>void remove()} className="min-h-11 rounded-full bg-red-700 px-4 text-white">Confirm removal</button><button disabled={busy} onClick={()=>setRemoving(null)} className="min-h-11 px-4">Keep account</button></div></div>}
 </div>;
}
