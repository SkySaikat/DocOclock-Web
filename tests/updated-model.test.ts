import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {EarningCard} from '../components/doctor/overview/EarningCard';
import {getPrescriptionPDFBlob} from '../pdf/prescriptions';
import {describe,it,expect} from 'vitest';
import {appointmentAnalytics} from '../utils/analytics';
import {queueEstimate,appointmentLifecycle,appointmentsForSession} from '../utils/appointments';
import {validateSerialPayment,safeGatewayUrl} from '../supabase/functions/_shared/serial-payment';
import type {Appointment} from '../types';
const visit=(patch:Partial<Appointment>={})=>({id:'1',patientId:'p1',fee:500,status:'completed',bookingSource:'online',paymentStatus:'unpaid',...patch}) as Appointment;
describe('updated serial model',()=>{
 it('keeps unpaid completed consultations out of collected money and counts every hourly completion',()=>{
  const start=Date.parse('2026-12-24T10:00:00Z');
  const stats=appointmentAnalytics([visit({consultationStartTime:start,consultationEndTime:start+15*60000}),visit({id:'2',consultationStartTime:start+20*60000,consultationEndTime:start+45*60000}),visit({id:'hold',paymentPending:true,status:'waiting'})]);
  expect(stats.collected).toBe(0);expect(stats.uncollected).toBe(1000);expect(stats.bookedFees).toBe(1000);expect(stats.completionHours).toEqual([{label:'4 PM',value:2,sortKey:16}]);expect(stats.averageConsultMinutes).toBe(20);
 });
 it('requires a validated server payment with matching transaction, amount, currency and low risk',()=>{
  const receipt={status:'VALID',tran_id:'appointment-id',amount:'20.00',currency:'BDT',risk_level:'0',val_id:'provider-123'};
  expect(validateSerialPayment(receipt,{id:'appointment-id',amount:20}).amount).toBe(20);
  for(const patch of [{status:'FAILED'},{tran_id:'other'},{amount:'19'},{currency:'USD'},{risk_level:'1'},{val_id:''}])expect(()=>validateSerialPayment({...receipt,...patch},{id:'appointment-id',amount:20})).toThrow();
 });
 it('restricts checkout redirects to the gateway HTTPS hosts',()=>{
  expect(safeGatewayUrl('https://sandbox.sslcommerz.com/gwprocess',true)).toBeTruthy();
  for(const url of ['http://securepay.sslcommerz.com','https://securepay.sslcommerz.com.evil.test','javascript:alert(1)'])expect(()=>safeGatewayUrl(url,true)).toThrow();
 });
});

it('preserves clinical findings, tests and medicine instructions in prescription PDFs',async()=>{
 const data={doctorName:'QA Doctor',doctorDegrees:'QA',doctorSpecialty:'Test',doctorBmdc:'TEST-ONLY',patientName:'QA Family',patientAge:'0',patientGender:'Female',date:'24 Dec 2026',diagnosis:'Fixture diagnosis',clinicalFindings:'Fixture clinical finding',testsRecommended:'Fixture recommended test',advice:'Fixture advice',medicines:[{name:'Fixture medicine',dosage:'1+0+0',duration:'2 Days',instructions:'Before meal'}]};
 for(const template of ['classic','modern','minimal'] as const){const blob=getPrescriptionPDFBlob(data,template);const text=await blob.text();for(const expected of ['Fixture clinical finding','Fixture recommended test','Before meal','QA Family'])expect(text).toContain(expected);}
});

it('keeps recorded and uncollected fees independent in mixed-payment reports',()=>{
 const stats=appointmentAnalytics([visit({paymentStatus:'paid',fee:800}),visit({id:'unpaid',fee:500})]);
 expect(stats.collected).toBe(800);expect(stats.uncollected).toBe(500);
 const card=renderToStaticMarkup(createElement(EarningCard,{earned:stats.collected,uncollected:stats.uncollected}));
 expect(card).toContain('800');expect(card).toContain('500');
});
it('expires unpaid checkout holds and removes payment actions without inventing visits',()=>{
 const now=Date.parse('2026-12-24T10:00:00Z');
 const expired=appointmentLifecycle('waiting','2026-12-24','pending','2026-12-24T14:00:00Z','2026-12-24T09:59:00Z',now);
 expect(expired).toEqual({status:'expired',paymentPending:false});
 expect(appointmentLifecycle('cancelled','2026-12-24','pending',null,'2026-12-24T11:00:00Z',now).paymentPending).toBe(false);
 expect(appointmentLifecycle('waiting','2026-12-24','pending',null,'2026-12-24T11:00:00Z',now).paymentPending).toBe(true);
 const context={doctorId:'doctor',hospitalId:'chamber',date:'2026-12-24'};
 const confirmed=visit({...context,status:'waiting',serialNumber:3});
 const holds=[visit({...context,...expired,serialFeeStatus:'pending'}),visit({...context,status:'expired',serialFeeStatus:'refunded'}),visit({...context,status:'waiting',serialFeeStatus:'pending',paymentPending:true})];
 expect(appointmentAnalytics(holds).online).toBe(0);
 expect(appointmentAnalytics(holds).expired).toBe(0);
 expect(appointmentsForSession([confirmed,...holds],'doctor','chamber','2026-12-24')).toEqual([confirmed]);
 expect(queueEstimate({appointment:confirmed,queue:[confirmed,...holds],now:new Date(now)})?.totalToday).toBe(1);
});
