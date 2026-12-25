/** Fictional UI preview only. Database rules are exercised separately by test:db. */
import {table} from './engine/db';
import {registerRpc,registerFunction,mockProfileId} from './engine/clientStubs';
const ok=(data:any)=>({data,error:null});
registerRpc('refresh_appointment_expiry',()=>ok(null));
registerRpc('serial_fee_quote',a=>{const c=table('chambers').find(c=>c.id===a.p_chamber);return ok({enabled:false,method:'legacy',serialFee:0,dueNow:0,consultationFee:c?.consultation_fee || 500,total:c?.consultation_fee || 500,freeRemaining:null,creditBalance:0});});
registerRpc('serial_wallet',()=>ok({enabled:false,verified:false,creditBalance:0,freeRemaining:null}));
registerRpc('booking_availability',a=>{const rows=table('appointments').filter(r=>r.hospital_id===a.p_chamber_id && r.appointment_date===a.p_date && !['cancelled','expired','no_show'].includes(r.status));return ok({count:rows.length,takenSerials:rows.map(r=>r.booking_slot_number || r.serial_number)});});
registerRpc('queue_snapshot',a=>{const self=table('appointments').find(r=>r.id===a.p_appointment_id);return ok(table('appointments').filter(r=>r.hospital_id===self?.hospital_id && r.appointment_date===self?.appointment_date).map(r=>({id:r.id,doctorId:r.doctor_id,hospitalId:r.hospital_id,date:r.appointment_date,time:r.appointment_time,status:r.status,serialNumber:r.serial_number,queuePosition:r.queue_position,patientId:r.patient_id,patientName:r.id===self?.id?r.patient_name:'Patient',isReserved:r.is_reserved,consultationStartTime:r.consultation_start_time?Date.parse(r.consultation_start_time):null})));});
registerRpc('transition_appointment',a=>{const r=table('appointments').find(r=>r.id===a.p_id);if(r){r.status=a.p_status;if(a.p_status==='consulting')r.consultation_start_time=new Date().toISOString();}return ok(null);});
registerRpc('complete_without_prescription',a=>{const r=table('appointments').find(r=>r.id===a.p_id);if(r){r.status='completed';r.no_prescription=true;r.consultation_end_time=new Date().toISOString();}return ok(null);});
registerRpc('cancel_appointment',a=>{const r=table('appointments').find(r=>r.id===a.p_id);if(r){r.status='cancelled';r.cancelled_by='patient';}return ok(null);});
registerRpc('set_appointment_payment',a=>{const r=table('appointments').find(r=>r.id===a.p_id);if(r)r.payment_status=a.p_paid?'paid':'unpaid';return ok(null);});
registerRpc('book_appointment',a=>{
 const c=table('chambers').find(c=>c.id===a.p_chamber_id),p=table('profiles').find(p=>p.id===mockProfileId),d=table('profiles').find(p=>p.id===c?.doctor_id);const rows=table('appointments');
 const existing=rows.find(r=>r.request_id===a.p_request_id);if(existing)return ok(existing);
 const serial=Math.max(0,...rows.filter(r=>r.doctor_id===d?.id && r.appointment_date===a.p_date).map(r=>r.serial_number))+1;
 const r={id:crypto.randomUUID(),request_id:a.p_request_id,patient_id:p?.id,booking_owner_id:p?.id,patient_name:a.p_family_name || p?.full_name,patient_phone:a.p_family_phone || p?.phone,patient_age:p?.age,patient_gender:p?.gender,doctor_id:d?.id,doctor_name:d?.full_name,hospital_id:c?.id,hospital_name:c?.hospital_name,chamber_name:c?.hospital_name,chamber_location:c?.address,appointment_date:a.p_date,appointment_time:'6:00 PM',status:'waiting',serial_number:serial,queue_position:serial,booking_slot_number:a.p_preferred_serial || serial,fee:c?.consultation_fee,payment_status:'unpaid',serial_fee_status:'legacy',booking_source:'online',is_reserved:false};rows.push(r);return ok(r);
});
registerRpc('register_walk_in',a=>{const c=table('chambers').find(c=>c.id===a.p_chamber_id),rows=table('appointments'),date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka'}).format(new Date());const serial=Math.max(0,...rows.filter(r=>r.hospital_id===c?.id && r.appointment_date===date).map(r=>r.serial_number))+1;const r={id:crypto.randomUUID(),patient_id:'walk-in-'+crypto.randomUUID(),patient_name:a.p_name,patient_phone:a.p_phone,patient_age:a.p_age,patient_gender:a.p_gender,doctor_id:c?.doctor_id,hospital_id:c?.id,hospital_name:c?.hospital_name,appointment_date:date,appointment_time:'Walk-in',status:'waiting',serial_number:serial,queue_position:serial,booking_source:'walk_in',fee:c?.consultation_fee,payment_status:'unpaid',is_reserved:false,arrival_time:new Date().toISOString()};rows.push(r);return ok(r);});
registerFunction('serial-checkout',()=>({data:{error:'Payments are disabled in the fictional local preview.'},error:null}));

registerRpc('assistant_weekly_report',()=>ok([]));
registerRpc('pilot_weekly_report',a=>ok({from:a.p_from,to:a.p_to,total:0,online:0,walk_in:0,phone:0,free:0,paid_or_credit:0,completed:0,free_no_show:0,paid_no_show:0,expired:0,chambers:0,creditedAmount:0,assistantAccrued:0,assistantPaid:0,reviewFlags:0}));
