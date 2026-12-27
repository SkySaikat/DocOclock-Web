import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.97.0';
const url=Deno.env.get('SUPABASE_URL')!;
const admin=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
const origins=(Deno.env.get('ALLOWED_ORIGINS') || 'https://dococlock.netlify.app,http://localhost:3000').split(',');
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
  if(authError || !user)return reply({error:'Sign in to manage hospital accounts.'},401);
  const raw=await req.text();if(raw.length>8000)return reply({error:'Request too large'},413);
  const input=JSON.parse(raw);
  const email=String(input.email || '').trim().toLowerCase(),password=String(input.password || ''),name=String(input.name || '').trim();
  if(password.length<12 || password.length>128 || name.length<2 || name.length>120)return reply({error:'Enter a name and an initial password of 12–128 characters.'},400);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('hospital-account:'+user.id));
  const key=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
  const {data:allowed,error:rateError}=await admin.rpc('consume_auth_attempt',{p_key:key,p_limit:10,p_window_seconds:600});
  if(rateError || !allowed)return reply({error:'Too many account requests. Try again in 10 minutes.'},429);
  const scope={p_actor:user.id,p_hospital:input.hospitalId,p_role:input.role,p_email:email,p_branch:input.branchId || null,p_doctor:input.doctorId || null};
  const {error:permissionError}=await admin.rpc('hospital_account_check',scope);
  if(permissionError)return reply({error:permissionError.message},403);
  // The authenticated hospital operator provisions a new identity. Existing identities are never reassigned.
  const {data:created,error:createError}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:name}});
  if(createError || !created.user)return reply({error:'Account could not be created. The email may already be registered; existing accounts are never overwritten.'},409);
  const {data:profileId,error:saveError}=await admin.rpc('hospital_account_finalize',{...scope,p_auth:created.user.id,p_name:name,p_phone:input.phone || null,p_bmdc:input.bmdc || null,p_specialty:input.specialty || null});
  if(saveError){
   const {error:cleanupError}=await admin.auth.admin.deleteUser(created.user.id);
   if(cleanupError)console.error('Hospital provisioning cleanup required',created.user.id);
   return reply({error:cleanupError?'Account setup did not finish. Contact the platform administrator before retrying.':saveError.message},400);
  }
  return reply({success:true,profileId});
 }catch{return reply({error:'Account setup could not complete. Check the details and retry.'},400);}
});
