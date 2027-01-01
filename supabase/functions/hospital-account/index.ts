import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.97.0';
const url=Deno.env.get('SUPABASE_URL')!;
const admin=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
const origins=(Deno.env.get('ALLOWED_ORIGINS') || 'https://dococlock.netlify.app,http://localhost:3000').split(',');
// Invite-based provisioning: nobody types a password for another person.
// The invitee receives a Supabase invite email and sets their own password
// on /reset-password (recoveryLink accepts type=invite). Roles:
//  - HOSPITAL_ADMIN / DOCTOR / ASSISTANT / BRANCH_MANAGER with hospitalId
//    (super admin / hospital admin; doctor+assistant stay pending as before)
//  - ASSISTANT without hospitalId: a doctor invites their own assistant.
Deno.serve(async req=>{
 const origin=req.headers.get('origin') || '';
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Origin':origins.includes(origin)?origin:origins[0],'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS'};
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
 if(origin && !origins.includes(origin))return reply({error:'Origin not allowed'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 try{
  const token=(req.headers.get('Authorization') || '').replace(/^Bearer\s+/i,'');
  const {data:{user},error:authError}=await admin.auth.getUser(token);
  if(authError || !user)return reply({error:'Sign in to manage accounts.'},401);
  const raw=await req.text();if(raw.length>8000)return reply({error:'Request too large'},413);
  const input=JSON.parse(raw);
  if(input.password)return reply({error:'Passwords are no longer set by other people. Send an email invitation instead; the account holder sets their own password.'},400);
  const email=String(input.email || '').trim().toLowerCase(),name=String(input.name || '').trim();
  if(name.length<2 || name.length>120)return reply({error:'Enter the full name (2–120 characters).'},400);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('hospital-account:'+user.id));
  const key=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
  const {data:allowed,error:rateError}=await admin.rpc('consume_auth_attempt',{p_key:key,p_limit:10,p_window_seconds:600});
  if(rateError || !allowed)return reply({error:'Too many account requests. Try again in 10 minutes.'},429);
  const doctorAssistant=input.role==='ASSISTANT' && !input.hospitalId;
  const scope={p_actor:user.id,p_hospital:input.hospitalId,p_role:input.role,p_email:email,p_branch:input.branchId || null,p_doctor:input.doctorId || null};
  const {error:permissionError}=doctorAssistant
   ?await admin.rpc('doctor_assistant_check',{p_actor:user.id,p_email:email,p_phone:input.phone || null})
   :await admin.rpc('hospital_account_check',scope);
  if(permissionError)return reply({error:permissionError.message},403);
  // Existing identities are never reassigned or overwritten.
  const {data:invited,error:inviteError}=await admin.auth.admin.inviteUserByEmail(email,{
   redirectTo:`${origin || origins[0]}/reset-password`,
   data:{full_name:name},
  });
  if(inviteError || !invited.user)return reply({error:'Invitation could not be sent. The email may already be registered; existing accounts are never overwritten.'},409);
  const {data:profileId,error:saveError}=doctorAssistant
   ?await admin.rpc('doctor_assistant_finalize',{p_actor:user.id,p_auth:invited.user.id,p_email:email,p_name:name,p_phone:input.phone || null,p_permissions:input.permissions || {}})
   :await admin.rpc('hospital_account_finalize',{...scope,p_auth:invited.user.id,p_name:name,p_phone:input.phone || null,p_bmdc:input.bmdc || null,p_specialty:input.specialty || null});
  if(saveError){
   const {error:cleanupError}=await admin.auth.admin.deleteUser(invited.user.id);
   if(cleanupError)console.error('Provisioning cleanup required',invited.user.id);
   return reply({error:cleanupError?'Account setup did not finish. Contact the platform administrator before retrying.':saveError.message},400);
  }
  return reply({success:true,profileId,invited:true});
 }catch{return reply({error:'Account setup could not complete. Check the details and retry.'},400);}
});
