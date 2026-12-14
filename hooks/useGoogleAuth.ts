import { useCallback } from 'react';
import { supabase } from '../supabase';
const CLIENT_ID=import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
export interface GoogleUser { accessToken: string }
export const useGoogleAuth=() => {
  const signInWithGoogle=useCallback((): Promise<GoogleUser> => new Promise((resolve,reject) => {
    if(!CLIENT_ID) {reject(new Error('Google sign-in is not configured. Use email sign-in.'));return;}
    const state=crypto.randomUUID();
    const params=new URLSearchParams({client_id:CLIENT_ID,redirect_uri:window.location.origin,response_type:'token',scope:'openid profile email',prompt:'select_account',state});
    const popup=window.open(`https://accounts.google.com/o/oauth2/v2/auth?${params}`,'google_signin','width=500,height=600');
    if(!popup) {reject(new Error('Allow popups to sign in with Google.'));return;}
    const started=Date.now();
    const timer=setInterval(() => {
      if(popup.closed || Date.now()-started>120000) {clearInterval(timer);popup.close();reject(new Error('Google sign-in was cancelled or timed out.'));return;}
      let hash: string;
      try { if(popup.location.origin!==window.location.origin) return; hash=popup.location.hash; } catch {return;}
      if(!hash) return;
      const result=new URLSearchParams(hash.slice(1));
      if(!result.has('access_token') && !result.has('error')) return;
      clearInterval(timer);
      popup.history.replaceState(null,'',popup.location.pathname); // remove bearer token from history immediately
      popup.close();
      const token=result.get('access_token');
      if(result.get('state')!==state || !token) {reject(new Error('Google sign-in could not be verified. Retry.'));return;}
      resolve({accessToken:token});
    },300);
  }),[]);
  const findOrCreateGooglePatient=useCallback(async (google: GoogleUser) => {
    const {data,error}=await supabase.functions.invoke('auth-bridge',{body:{action:'google',accessToken:google.accessToken}});
    if(error || !data?.session) throw new Error(data?.error || 'Google sign-in could not be verified. Use email sign-in or retry.');
    const {error:sessionError}=await supabase.auth.setSession(data.session);
    if(sessionError) throw sessionError;
    const {data:profile,error:profileError}=await supabase.rpc('ensure_my_profile');
    if(profileError || !profile || profile.role!=='PATIENT') {await supabase.auth.signOut();throw new Error('Use the correct portal for your account.');}
    return {profile,isNew:false};
  },[]);
  return {signInWithGoogle,findOrCreateGooglePatient,isConfigured:!!CLIENT_ID};
};
