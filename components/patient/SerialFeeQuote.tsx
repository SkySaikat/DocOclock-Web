import React,{useEffect,useState} from 'react';
import {supabase} from '../../supabase';
import {fetchSerialFeeQuote} from '../../storage';
import type {FeeQuote} from '../../utils/booking';
export type {FeeQuote};
import {usePatientLanguage} from '../../hooks/usePatientLanguage';
export function SerialFeeQuote({chamberId,visitType,onChange,overrideQuote}:{chamberId:string;visitType:string;onChange:(quote:FeeQuote|null)=>void;overrideQuote?:FeeQuote|null}){
 const [quote,setQuote]=useState<FeeQuote|null>(null),[error,setError]=useState('');const {t}=usePatientLanguage();
 useEffect(()=>{let active=true;setQuote(null);setError('');onChange(null);fetchSerialFeeQuote(chamberId,visitType).then(data=>{if(!active)return;setQuote(data);onChange(data);}).catch((e:Error)=>{if(active)setError(e.message || 'Pricing could not load. Check your connection and retry.');});return()=>{active=false;};},[chamberId,visitType,onChange]);
 if(error)return <p role="alert" className="text-red-800">{error} <a className="underline" href="/patient/more">{t('Verify mobile','মোবাইল যাচাই করুন')}</a> · <a className="underline" href="/contact-us">{t('Contact support','সহায়তা নিন')}</a></p>;
 const shown=overrideQuote ?? quote;
 if(!shown)return <div role="status" className="animate-pulse rounded-xl bg-slate-100 p-4">{t('Loading fees…','ফি লোড হচ্ছে…')}</div>;
 return <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-2" aria-label="Booking price">
  <p>{t('Online serial fee','অনলাইন সিরিয়াল ফি')}: ৳{shown.serialFee} {shown.method==='free' && t(`· ${shown.freeRemaining} of 5 free bookings remain before this booking`,`· এই বুকিংয়ের আগে ৫টির মধ্যে ${shown.freeRemaining}টি ফ্রি বুকিং বাকি`)}</p>
  <p>{t('Doctor’s consultation fee — pay at chamber','ডাক্তারের পরামর্শ ফি — চেম্বারে পরিশোধ করুন')}: ৳{shown.consultationFee}</p>
  <p className="font-bold">{t('Total','মোট')}: ৳{shown.total}</p><p>{t('Pay online now','এখন অনলাইনে পরিশোধ')}: ৳{shown.dueNow}{shown.method==='credit' && t(' · ৳20 credit applied',' · ৳২০ ক্রেডিট ব্যবহার হবে')}</p>
  {shown.enabled && <p className="text-sm">{t('If the doctor cancels or your turn is not reached, an eligible serial fee returns as credit. Patient cancellations at least 2 hours before the session qualify. Late cancellations and no-shows consume the fee or free booking.','ডাক্তার সেশন বাতিল করলে বা আপনার পালা না এলে প্রযোজ্য সিরিয়াল ফি ক্রেডিট হিসেবে ফেরত আসে। সেশন শুরুর অন্তত ২ ঘণ্টা আগে রোগী বাতিল করলেও এই সুবিধা প্রযোজ্য। দেরিতে বাতিল বা অনুপস্থিত হলে ফি বা ফ্রি বুকিং ব্যবহৃত হয়।')}</p>}
  <p className="text-sm">{t('Paying does not give queue priority. Family bookings use the account holder’s allowance.','ফি দিলে কিউতে অগ্রাধিকার পাওয়া যায় না। পরিবারের বুকিংয়ে অ্যাকাউন্টধারীর ফ্রি বুকিং ব্যবহার হয়।')}</p>
  <p className="text-sm flex flex-wrap gap-3"><a href="/privacy" target="_blank" rel="noreferrer" className="underline">{t('Privacy','গোপনীয়তা')}</a><a href="/terms" target="_blank" rel="noreferrer" className="underline">{t('Terms','শর্তাবলি')}</a><a href="/cancellation-policy" target="_blank" rel="noreferrer" className="underline">{t('Cancellation and credit policy','বাতিল ও ক্রেডিট নীতি')}</a></p>
 </section>;
}
export function SerialCheckoutButton({appointmentId}:{appointmentId:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');const {t}=usePatientLanguage();
 return <div><button disabled={busy} className="rounded-full bg-primary-700 px-5 py-3 text-white" onClick={async()=>{setBusy(true);setError('');try{const {data,error}=await supabase.functions.invoke('serial-checkout',{body:{appointmentId}});if(error || !data?.url)throw new Error(data?.error || 'Checkout could not start. No payment is confirmed. Check My Appointments or contact support.');const url=new URL(data.url);if(url.protocol!=='https:' || !['sandbox.sslcommerz.com','securepay.sslcommerz.com'].includes(url.hostname))throw new Error('Invalid checkout destination');window.location.assign(url.href);}catch(e){setError(e instanceof Error?e.message:'Checkout unavailable');setBusy(false);}}}>{busy?t('Opening checkout…','পেমেন্ট পেজ খুলছে…'):t('Pay ৳20 securely','নিরাপদে ৳২০ পরিশোধ করুন')}</button>{error && <p role="alert" className="text-red-800">{error} <a className="underline" href="/patient/more">{t('Verify mobile','মোবাইল যাচাই করুন')}</a> · <a className="underline" href="/contact-us">Support</a></p>}</div>;
}
