import {createClient} from 'https://esm.sh/@supabase/supabase-js@2';
import {safeGatewayUrl} from '../_shared/serial-payment.ts';
const site=Deno.env.get('SITE_URL') || '';
const headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':site,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'};
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='POST')return new Response('Method not allowed',{status:405,headers});
 try{
  // Explicit launch switch; secrets alone never activate payments.
  if(Deno.env.get('SERIAL_PAYMENTS_ENABLED')!=='true')return new Response(JSON.stringify({error:'Online payments are not enabled. Your booking has not been charged.'}),{status:503,headers});
  const auth=req.headers.get('Authorization') || '';
  const client=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:auth}}});
  const {data:{user},error:authError}=await client.auth.getUser();
  if(authError || !user)return new Response(JSON.stringify({error:'Sign in to pay for your booking.'}),{status:401,headers});
  const {appointmentId}=await req.json();
  if(typeof appointmentId!=='string' || !/^[0-9a-f-]{36}$/i.test(appointmentId))throw new Error('Select a valid pending booking.');
  const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('serial-checkout:'+user.id));
  const key=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  const {data:allowed,error:limitError}=await admin.rpc('consume_auth_attempt',{p_key:key,p_limit:5,p_window_seconds:60});
  if(limitError || !allowed)return new Response(JSON.stringify({error:'Too many checkout attempts. Wait a minute, then check My Appointments before retrying.'}),{status:429,headers});
  const {data:profile,error:pError}=await client.rpc('ensure_my_profile');
  if(pError || profile?.role!=='PATIENT')throw new Error('Patient sign-in required');
  const {data:a,error}=await client.from('appointments').select('id,booking_owner_id,serial_fee_status,serial_fee_amount,checkout_expires_at,status').eq('id',appointmentId).single();
  if(error || !a || a.booking_owner_id!==profile.id || a.status!=='waiting' || a.serial_fee_status!=='pending' || Date.parse(a.checkout_expires_at)<=Date.now())throw new Error('Payment hold expired or unavailable. Open My Appointments before retrying.');
  const store=Deno.env.get('SSLCOMMERZ_STORE_ID'),password=Deno.env.get('SSLCOMMERZ_STORE_PASSWORD');
  if(!store || !password || !site.startsWith('https://'))throw new Error('Payment service is not configured. Contact support.');
  const sandbox=Deno.env.get('SSLCOMMERZ_MODE')!=='live';
  const origin=sandbox?'https://sandbox.sslcommerz.com':'https://securepay.sslcommerz.com';
  const returnUrl=`${Deno.env.get('SUPABASE_URL')}/functions/v1/serial-payment-ipn`;
  const params=new URLSearchParams({store_id:store,store_passwd:password,total_amount:String(a.serial_fee_amount),currency:'BDT',tran_id:a.id,
   success_url:returnUrl+'?return=1',fail_url:returnUrl+'?return=1',cancel_url:returnUrl+'?return=1',ipn_url:returnUrl,
   cus_name:profile.full_name,cus_email:user.email || '',cus_phone:user.phone || '',cus_add1:'Bangladesh',cus_city:'Dhaka',cus_country:'Bangladesh',
   shipping_method:'NO',product_name:'Online serial',product_category:'Service',product_profile:'non-physical-goods'});
  const response=await fetch(origin+'/gwprocess/v4/api.php',{method:'POST',body:params,signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('Payment gateway is unavailable. Retry from My Appointments.');
  const body=await response.json();if(body.status!=='SUCCESS')throw new Error('Payment checkout could not start. No payment is confirmed.');
  return new Response(JSON.stringify({url:safeGatewayUrl(body.GatewayPageURL,sandbox)}),{headers});
 }catch(error){return new Response(JSON.stringify({error:error instanceof Error?error.message:'Payment could not start. Contact support.'}),{status:400,headers});}
});
