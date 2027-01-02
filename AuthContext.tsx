import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from './supabase';
import { UserRole } from './types';
import { PatientStorage, DoctorStorage, AdminStorage, BranchManagerStorage, AssistantStorage } from './storage';
import { registrationStatusMessage } from './utils/registration';
import { isAuthRejection } from './utils/authSession';

// Marker so the session-refresh catch can tell "server rejected this
// session/account" (clear + sign out) from a transient failure (keep + retry).
const rejectionError=(message: string) => Object.assign(new Error(message),{authRejection:true});
const transientError=() => new Error('Connection problem while checking your sign-in. Your session is kept — please retry.');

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
    let verified: any, authError: any;
    try { ({data:{user:verified},error:authError}=await supabase.auth.getUser()); }
    catch(err) { if(epoch!==sessionEpoch.current) return null; if(isAuthRejection(err)) { clearCachedProfiles(); setUser(null); setProfile(null); return null; } throw transientError(); }
    if(epoch!==sessionEpoch.current) return null;
    // Only a server auth rejection (or genuinely no session) signs out.
    // A network drop / 5xx / 429 keeps the session and profile; caller retries.
    if(authError) { if(isAuthRejection(authError)) { clearCachedProfiles(); setUser(null); setProfile(null); return null; } throw transientError(); }
    if(!verified) { clearCachedProfiles(); setUser(null); setProfile(null); return null; }
    let data: any, error: any;
    try { ({data,error}=await supabase.rpc('ensure_my_profile')); }
    catch(err) { if(epoch!==sessionEpoch.current) return null; if(isAuthRejection(err)) { clearCachedProfiles(); setUser(null); setProfile(null); return null; } throw transientError(); }
    if(epoch!==sessionEpoch.current) return null;
    if(error) { if(isAuthRejection(error)) { clearCachedProfiles(); setUser(null); setProfile(null); return null; } throw transientError(); }
    if(!data) { clearCachedProfiles(); setUser(null); setProfile(null); return null; }
    if(data.registration_status!=='approved') {
      // A rejected doctor keeps the verified session, without a profile, so they can correct and resubmit.
      if(!(data.role===UserRole.DOCTOR && data.registration_status==='rejected')) await supabase.auth.signOut();
      throw rejectionError(registrationStatusMessage(data.registration_status,data.registration_rejection_reason));
    }
    const safe={...data,name:data.full_name,imageUrl:data.image_url,image:data.image_url};
    clearCachedProfiles();
    const role=safe.role as UserRole;
    if(role===UserRole.PATIENT) PatientStorage.set(safe);
    else if(role===UserRole.DOCTOR) DoctorStorage.set(safe);
    else if(role===UserRole.ASSISTANT) AssistantStorage.set(safe);
    else if(role===UserRole.BRANCH_MANAGER) BranchManagerStorage.set(safe);
    else if(role===UserRole.SUPER_ADMIN || role===UserRole.HOSPITAL_ADMIN) AdminStorage.set(safe);
    else throw rejectionError('Unsupported account type');
    setUser(verified); setProfile(safe);
    return safe;
  },[]);
  useEffect(() => {
    let active=true;
    clearCachedProfiles(); // Browser caches are never proof of authentication.
    const timeout=setTimeout(() => { if(active) setLoading(false); },12000);
    let retryTimer: ReturnType<typeof setTimeout> | undefined; let retryDelay=5000;
    const refresh=(): Promise<void> => refreshProfile().then(() => { retryDelay=5000; }).catch(err => {
      if(!active) return;
      if(isAuthRejection(err) || (err as any)?.authRejection) { clearCachedProfiles(); setUser(null); setProfile(null); return; }
      // Transient (offline/5xx/429): keep any signed-in profile, retry with backoff.
      retryTimer=setTimeout(() => { if(active) void refresh(); },retryDelay);
      retryDelay=Math.min(retryDelay*2,60000);
    }).finally(() => { if(active) setLoading(false); clearTimeout(timeout); });
    const onOnline=() => { if(active) void refresh(); };
    window.addEventListener('online',onOnline);
    void refresh();
    const {data:{subscription}}=supabase.auth.onAuthStateChange(event => {
      if(event==='SIGNED_OUT') { sessionEpoch.current++; clearCachedProfiles(); setUser(null); setProfile(null); }
      // Avoid awaiting Supabase calls inside its auth lock.
      else if(event==='SIGNED_IN' || event==='TOKEN_REFRESHED') setTimeout(() => { if(active) void refresh(); },0);
    });
    return () => {active=false; clearTimeout(timeout); clearTimeout(retryTimer); window.removeEventListener('online',onOnline); subscription.unsubscribe();};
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
      // Re-applying, or retrying after a validation error, may reuse the password already set.
      if(passwordError && passwordError.code!=='same_password') throw passwordError;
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
