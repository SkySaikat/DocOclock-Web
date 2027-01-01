import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from './supabase';
import { UserRole } from './types';
import { PatientStorage, DoctorStorage, AdminStorage, BranchManagerStorage, AssistantStorage } from './storage';
import { registrationStatusMessage } from './utils/registration';

interface AuthContextType {
  user: any | null; profile: any | null; userRole: UserRole | undefined; loading: boolean;
  refreshProfile: () => Promise<any>;
  login: (identifier: string, password: string, role: UserRole) => Promise<{success: boolean; error?: string}>;
  signup: (data: any, role: UserRole) => Promise<{success: boolean; error?: string}>;
  logout: () => void;
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);
const clearCachedProfiles = () => { PatientStorage.clear(); DoctorStorage.clear(); AdminStorage.clear(); BranchManagerStorage.clear(); AssistantStorage.clear(); };

export const AuthProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const sessionEpoch=useRef(0);
  const [user,setUser]=useState<any>(null);
  const [profile,setProfile]=useState<any>(null);
  // Role is derived from the server profile only; there is no client setter
  // a spoofed local state could use to escalate.
  const userRole = (profile?.role as UserRole | undefined) || undefined;
  const [loading,setLoading]=useState(true);
  const refreshProfile=useCallback(async () => {
    const epoch=sessionEpoch.current;
    const {data:{user:verified},error:authError}=await supabase.auth.getUser();
    if(epoch!==sessionEpoch.current) return null;
    if(authError || !verified) { clearCachedProfiles(); setUser(null); setProfile(null); return null; }
    const {data,error}=await supabase.rpc('ensure_my_profile');
    if(epoch!==sessionEpoch.current) return null;
    if(error || !data) throw new Error('Your account could not be loaded. Please retry sign-in.');
    if(data.registration_status!=='approved') { await supabase.auth.signOut(); throw new Error(registrationStatusMessage(data.registration_status,data.registration_rejection_reason)); }
    const safe={...data,name:data.full_name,imageUrl:data.image_url,image:data.image_url};
    clearCachedProfiles();
    const role=safe.role as UserRole;
    if(role===UserRole.PATIENT) PatientStorage.set(safe);
    else if(role===UserRole.DOCTOR) DoctorStorage.set(safe);
    else if(role===UserRole.ASSISTANT) AssistantStorage.set(safe);
    else if(role===UserRole.BRANCH_MANAGER) BranchManagerStorage.set(safe);
    else if(role===UserRole.SUPER_ADMIN || role===UserRole.HOSPITAL_ADMIN) AdminStorage.set(safe);
    else throw new Error('Unsupported account type');
    setUser(verified); setProfile(safe);
    return safe;
  },[]);
  useEffect(() => {
    let active=true;
    clearCachedProfiles(); // Browser caches are never proof of authentication.
    const timeout=setTimeout(() => { if(active) setLoading(false); },12000);
    const refresh=() => refreshProfile().catch(() => { if(active) { clearCachedProfiles(); setProfile(null); } }).finally(() => { if(active) setLoading(false); clearTimeout(timeout); });
    void refresh();
    const {data:{subscription}}=supabase.auth.onAuthStateChange(event => {
      if(event==='SIGNED_OUT') { sessionEpoch.current++; clearCachedProfiles(); setUser(null); setProfile(null); }
      // Avoid awaiting Supabase calls inside its auth lock.
      else if(event==='SIGNED_IN' || event==='TOKEN_REFRESHED') setTimeout(() => { if(active) void refresh(); },0);
    });
    return () => {active=false; clearTimeout(timeout); subscription.unsubscribe();};
  },[refreshProfile]);
  const login=async(identifier: string,password: string,role: UserRole) => {
    try {
      const {data,error}=await supabase.functions.invoke('auth-bridge',{body:{action:'login',identifier:identifier.trim(),password,role}});
      if(error || !data?.session) {
        let message=data?.error;
        if(!message && error?.context instanceof Response) { try { message=(await error.context.json()).error; } catch {} }
        return {success:false,error:message || 'Sign-in failed. Check your details and connection, or use account recovery.'};
      }
      const {error:sessionError}=await supabase.auth.setSession(data.session);
      if(sessionError) throw sessionError;
      const p=await refreshProfile();
      if(p?.role!==role) { await supabase.auth.signOut(); throw new Error('Use the correct login portal for your account.'); }
      return {success:true};
    } catch(err) { return {success:false,error:err instanceof Error ? err.message : 'Sign-in failed. Please retry.'}; }
  };
  const signup=async(data: any,role: UserRole) => {
    try {
      const {data:{user:verified}}=await supabase.auth.getUser();
      if(!verified || verified.email?.toLowerCase()!==data.email?.trim().toLowerCase()) throw new Error('Verify your email before registering.');
      if(data.password.length<12) throw new Error('Use a password with at least 12 characters.');
      const {error:passwordError}=await supabase.auth.updateUser({password:data.password});
      if(passwordError) throw passwordError;
      const {password:_,...details}=data;
      const {error}=await supabase.rpc('complete_registration',{p_data:details,p_role:role});
      if(error) throw new Error(error.message || 'Registration could not be completed. Check your details and try again.');
      if(role===UserRole.DOCTOR) { await supabase.auth.signOut(); return {success:true,error:'PENDING_APPROVAL'}; }
      await refreshProfile(); return {success:true};
    } catch(err) { return {success:false,error:err instanceof Error ? err.message : 'Registration failed.'}; }
  };
  const logout=useCallback(() => { sessionEpoch.current++; clearCachedProfiles(); setUser(null); setProfile(null); void supabase.auth.signOut(); },[]);
  return <AuthContext.Provider value={{user,profile,userRole,loading,refreshProfile,login,signup,logout}}>{children}</AuthContext.Provider>;
};
export const useAuth=() => { const context=useContext(AuthContext); if(!context) throw new Error('useAuth must be used within AuthProvider'); return context; };
