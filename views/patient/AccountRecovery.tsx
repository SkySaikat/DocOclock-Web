import React,{useState} from 'react';
import {supabase} from '../../supabase';
export function AccountRecovery({reset=false}:{reset?:boolean}) {
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);setMessage('');try{
  if(reset){const {data:{user}}=await supabase.auth.getUser();if(!user) throw new Error('Open the recovery link from your email first.');const {error}=await supabase.auth.updateUser({password});if(error)throw error;await supabase.auth.signOut();setMessage('Password updated. Please sign in again.');}
  else {const {error}=await supabase.functions.invoke('auth-bridge',{body:{action:'recovery',identifier:email.trim()}});if(error)throw error;setMessage('If this email has a migrated account, a recovery link will arrive shortly. For an older account or an account without email, contact the project owner.');}
 }catch{setMessage('Recovery could not be completed. Check the link and your connection, or contact the project owner.');}finally{setBusy(false);}};
 return <section className="max-w-md mx-auto p-8 bg-white rounded-2xl"><h1 className="text-2xl mb-4">{reset?'Choose a new password':'Recover your account'}</h1><form onSubmit={submit} className="space-y-4">{reset?<label className="block">New password (at least 12 characters)<input className="block border rounded p-3 w-full" type="password" autoComplete="new-password" minLength={12} required value={password} onChange={e=>setPassword(e.target.value)}/></label>:<label className="block">Account email<input className="block border rounded p-3 w-full" type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>}<button className="p-3 rounded bg-primary-600 text-white" disabled={busy}>{busy?'Please wait…':reset?'Save password':'Send recovery link'}</button><p role="status">{message}</p></form></section>;
}
