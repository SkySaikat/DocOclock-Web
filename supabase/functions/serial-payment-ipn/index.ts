import {createClient} from 'https://esm.sh/@supabase/supabase-js@2';
import {validateSerialPayment} from '../_shared/serial-payment.ts';
Deno.serve(async req=>{
 const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
 if(req.method!=='POST')return new Response('Method not allowed',{status:405,headers});
 try{
  const form=await req.formData();const valId=String(form.get('val_id') || '');
  if(!/^[A-Za-z0-9_-]{4,150}$/.test(valId))throw new Error('Payment validation reference missing');
  const store=Deno.env.get('SSLCOMMERZ_STORE_ID'),password=Deno.env.get('SSLCOMMERZ_STORE_PASSWORD');
  if(!store || !password)throw new Error('Payment validation is unavailable');
  const origin=Deno.env.get('SSLCOMMERZ_MODE')==='live'?'https://securepay.sslcommerz.com':'https://sandbox.sslcommerz.com';
  const url=new URL(origin+'/validator/api/validationserverAPI.php');
  url.search=new URLSearchParams({val_id:valId,store_id:store,store_passwd:password,format:'json'}).toString();
  const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('Payment validation unavailable; gateway should retry');
  const verified=await response.json();
  const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const {data:a,error}=await admin.from('appointments').select('id,serial_fee_amount').eq('id',verified.tran_id).single();
  if(error || !a)throw new Error('Booking not found');
  const payment=validateSerialPayment(verified,{id:a.id,amount:a.serial_fee_amount});
  if(payment.providerId!==valId)throw new Error('Validation reference mismatch');
  const {error:settleError}=await admin.rpc('settle_serial_fee',{p_appointment:payment.appointmentId,p_provider_id:payment.providerId,p_amount:payment.amount,p_currency:payment.currency});
  if(settleError)throw new Error('Payment reconciliation is pending; retry is safe');
  if(new URL(req.url).searchParams.get('return')==='1'){
   const site=Deno.env.get('SITE_URL');if(!site?.startsWith('https://'))throw new Error('Return URL is not configured');
   return new Response(null,{status:303,headers:{Location:new URL('/patient/appointments',site).href,'Cache-Control':'no-store'}});
  }
  return new Response(JSON.stringify({ok:true}),{headers});
 }catch(error){
  const site=Deno.env.get('SITE_URL');
  if(new URL(req.url).searchParams.get('return')==='1' && site?.startsWith('https:'))return new Response(null,{status:303,headers:{Location:new URL('/patient/appointments?payment=unconfirmed',site).href,'Cache-Control':'no-store'}});
  return new Response(JSON.stringify({error:error instanceof Error?error.message:'Payment not confirmed'}),{status:400,headers});}
});
