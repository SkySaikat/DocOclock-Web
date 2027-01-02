import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.97.0';
import bcrypt from 'https://esm.sh/bcryptjs@3.0.3';
import { loginIdentifier, rateLimitBuckets } from './rateLimit.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') || 'https://dococlock.netlify.app,http://localhost:3000').split(',');
const publicClient = () => createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const digest = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const deny = () => new Error('Unable to sign in. Check your details or use account recovery.');

Deno.serve(async req => {
  const origin = req.headers.get('origin') || '';
  const headers = { 'Content-Type':'application/json', 'Cache-Control':'no-store', 'Vary':'Origin', 'Access-Control-Allow-Origin':allowedOrigins.includes(origin) ? origin : allowedOrigins[0], 'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info', 'Access-Control-Allow-Methods':'POST,OPTIONS' };
  const reply = (data: unknown,status=200) => new Response(JSON.stringify(data),{status,headers});
  if (origin && !allowedOrigins.includes(origin)) return reply({error:'Origin not allowed'},403);
  if (req.method==='OPTIONS') return new Response(null,{status:204,headers});
  if (req.method!=='POST') return reply({error:'Method not allowed'},405);
  try {
    const raw = await req.text();
    if (raw.length>16000) return reply({error:'Request too large'},413);
    const input=JSON.parse(raw);
    const action=String(input.action || 'login');
    const identifier=loginIdentifier(action,String(input.role || ''),String(input.identifier || ''));
    const ip=(req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
    for (const bucket of rateLimitBuckets(action,identifier,ip)) {
      const {data,error}=await admin.rpc('consume_auth_attempt',{p_key:await digest(bucket.key),p_limit:bucket.limit,p_window_seconds:bucket.windowSeconds});
      if(error || !data) return reply({error:'Too many attempts. Please wait 15 minutes before retrying.'},429);
    }
    if(action==='contact') {
      const name=String(input.name || '').trim(), email=String(input.email || '').trim(), message=String(input.message || '').trim();
      if(name.length<2 || name.length>120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254 || message.length<10 || message.length>5000) return reply({error:'Check your name, email and message (10–5000 characters).'},400);
      const {error}=await admin.from('contact_messages').insert({name,email,message});
      if(error) return reply({error:'Message could not be saved. Please retry.'},503);
      return reply({success:true});
    }
    if(action==='recovery') {
      // Response never reveals account existence; Supabase delivers the email.
      if(identifier.includes('@')) {
        const {error} = await publicClient().auth.resetPasswordForEmail(identifier,{redirectTo:`${origin || allowedOrigins[0]}/reset-password`});
        if(error?.status === 429) return reply({error:'Too many requests. Please wait before trying again.'},429);
        if(error && (error.status == null || error.status >= 500)) return reply({error:'Recovery email is temporarily unavailable. Please try again.'},503);
      }
      return reply({success:true});
    }
    if(action==='google') {
      const token=String(input.accessToken || '');
      if(!token || token.length>8192) throw deny();
      const clientId=Deno.env.get('GOOGLE_CLIENT_ID');
      if(!clientId) return reply({error:'Google sign-in is not configured. Use email sign-in.'},503);
      const infoRes=await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
      const info=await infoRes.json();
      if(!infoRes.ok || (info.aud || info.audience || info.issued_to)!==clientId || Number(info.expires_in)<=0) throw deny();
      const userRes=await fetch('https://www.googleapis.com/oauth2/v3/userinfo',{headers:{Authorization:`Bearer ${token}`}});
      const google=await userRes.json();
      if(!userRes.ok || !google.email_verified || !google.email || !google.sub || (info.sub && info.sub!==google.sub)) throw deny();
      const {data:existing,error:lookupError}=await admin.from('profiles').select('id,role').eq('email',String(google.email).toLowerCase()).maybeSingle();
      if(lookupError || (existing && existing.role!=='PATIENT')) throw deny();
      const {data:link,error:linkError}=await admin.auth.admin.generateLink({type:'magiclink',email:google.email,options:{data:{full_name:google.name,avatar_url:google.picture}}});
      if(linkError || !link.properties?.hashed_token) throw deny();
      const {data,error}=await publicClient().auth.verifyOtp({token_hash:link.properties.hashed_token,type:'magiclink'});
      if(error || !data.session) throw deny();
      return reply({session:data.session});
    }
    if(action!=='login') return reply({error:'Unsupported action'},400);
    const password=String(input.password || '');
    const role=String(input.role || '');
    if(!identifier || identifier.length>254 || password.length<1 || password.length>200 || !['PATIENT','DOCTOR','ASSISTANT','SUPER_ADMIN','HOSPITAL_ADMIN','BRANCH_MANAGER'].includes(role)) throw deny();
    const column=role==='DOCTOR'?'bmdc_number':role==='ASSISTANT'?'phone':'email';
    let lookup=admin.from('profiles').select('id,email,role,registration_status,password,auth_user_id,full_name');
    lookup=column==='bmdc_number'?lookup.ilike(column,identifier):lookup.eq(column,identifier);
    const {data:profile,error:profileError}=await lookup.maybeSingle();
    if(profileError || !profile || profile.role!==role) throw deny();
    if(profile.registration_status!=='approved') {
      const statusMessages:Record<string,string>={pending:'Your account is awaiting approval. You can sign in once it is approved — for doctors, after BMDC verification; for hospital-created assistants, after your doctor approves.',rejected:'Your application was not approved. Contact support for the reason and how to re-apply.',suspended:'Your account has been suspended and access is revoked. Contact your hospital administrator or platform support.'};
      return reply({error:statusMessages[profile.registration_status] || 'Your account is not active. Contact support.'},403);
    }
    const email=profile.email || `${profile.id}@accounts.dococlock.invalid`;
    const client=publicClient();
    if(!profile.auth_user_id) {
      if(!profile.password || !(await bcrypt.compare(password,profile.password))) throw deny();
      // Known repository seed passwords must never grant administrative access.
      if(['SUPER_ADMIN','HOSPITAL_ADMIN'].includes(role) && ['SuperAdmin@2026','HospitalAdmin@2026'].includes(password)) return reply({error:'This legacy administrator account needs a secure recovery through the project owner.'},403);
      let {data:existingSession}=await client.auth.signInWithPassword({email,password});
      let authId=existingSession.user?.id;
      if(!authId) {
        const {data:created,error:createError}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:profile.full_name}});
        if(createError || !created.user) throw deny();
        authId=created.user.id;
      }
      const {error:linkError}=await admin.from('profiles').update({auth_user_id:authId}).eq('id',profile.id).is('auth_user_id',null);
      if(linkError) throw deny();
    }
    const {data,error}=await client.auth.signInWithPassword({email,password});
    if(error || !data.session) throw deny();
    return reply({session:data.session});
  } catch {
    // Never return database errors, hashes, tokens, or identifiers in logs.
    return reply({error:'Unable to sign in. Check your details or use account recovery.'},401);
  }
});
