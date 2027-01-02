/** Fictional UI preview only. Database rules are exercised separately by test:db. */
import {DAY_NAMES, hhmmToMinutes, minutesToHHMM, weekday} from './fixtures/util';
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
const failure = (message:string) => ({data:null,error:{message,code:'DEMO',details:null,hint:null}});

function bookDemoVisit(args:Record<string,any>) {
 const chamber = table('chambers').find(row => row.id === args.p_chamber_id);
 const patient = table('profiles').find(row => row.id === mockProfileId && row.role === 'PATIENT');
 const doctor = table('profiles').find(row => row.id === chamber?.doctor_id && row.registration_status === 'approved');
 if (!chamber || !patient || !doctor) return failure('Check the chamber and patient sign-in.');
 const rows = table('appointments');
 const existing = rows.find(row => row.request_id === args.p_request_id && row.patient_id === patient.id);
 if (existing) return ok(existing);
 const schedule = table('schedules').find(row => row.chamber_id === chamber.id && row.day_of_week === DAY_NAMES[weekday(args.p_date)]);
 if (!schedule) return failure('No schedule for this date');
 const queue = rows.filter(row => row.hospital_id === chamber.id && row.appointment_date === args.p_date);
 const active = queue.filter(row => !['cancelled','expired','no_show'].includes(row.status));
 if (active.length >= Math.min(schedule.max_patients,chamber.daily_booking_limit)) return failure('Booking limit reached');
 const family = args.p_family_name || null;
 if (active.some(row => row.patient_id === patient.id && (row.family_member_name || null) === family && ['waiting','late','consulting'].includes(row.status))) {
   return failure('You already have an active booking with this doctor on this date');
 }
 const serial = Math.max(0,...queue.map(row => row.serial_number)) + 1;
 const duration = chamber.consultation_duration_minutes || 15;
 let estimatedMinute = hhmmToMinutes(schedule.start_time) + (serial-1)*duration;
 const now = new Date();
 if (new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka'}).format(now) === args.p_date) {
   const clock = now.toLocaleTimeString('en-GB',{timeZone:'Asia/Dhaka',hour:'2-digit',minute:'2-digit'});
   const waiting = active.filter(row => ['waiting','late'].includes(row.status) && !row.is_reserved).length;
   estimatedMinute = Math.max(estimatedMinute, hhmmToMinutes(clock) + waiting*duration);
 }
 const time = minutesToHHMM(estimatedMinute % 1440);
 const visit = {
   id:crypto.randomUUID(), request_id:args.p_request_id, patient_id:patient.id, booking_owner_id:patient.id,
   family_member_name:family, patient_name:family || patient.full_name, patient_phone:args.p_family_phone || patient.phone,
   patient_age:patient.age, patient_gender:patient.gender, doctor_id:doctor.id, doctor_name:doctor.full_name,
   hospital_id:chamber.id, hospital_name:chamber.hospital_name, chamber_name:chamber.hospital_name, chamber_location:chamber.address,
   appointment_date:args.p_date, appointment_time:time, status:'waiting', serial_number:serial, queue_position:serial,
   booking_slot_number:serial, fee:chamber.consultation_fee, payment_status:'unpaid', serial_fee_status:'legacy',
   booking_source:'online', is_reserved:false, is_visible_to_patient:true, chief_complaint:args.p_complaint, visit_type:args.p_visit_type,
   created_at:new Date().toISOString(),
 };
 rows.push(visit);
 return ok(visit);
}
registerRpc('book_appointment', bookDemoVisit);
registerRpc('reschedule_appointment', args => {
 const original = table('appointments').find(row => row.id === args.p_id && row.patient_id === mockProfileId);
 if (!original) return failure('Appointment not found');
 const result = bookDemoVisit({...args, p_chamber_id:original.hospital_id, p_family_name:original.family_member_name,
   p_family_phone:original.patient_phone, p_visit_type:original.visit_type, p_complaint:original.chief_complaint});
 if (!result.error) { original.status = 'cancelled'; original.cancelled_by = 'patient'; }
 return result;
});
registerRpc('save_prescription', ({p_rx:rx}) => {
 const visit = table('appointments').find(row => row.id === rx.appointmentId && row.doctor_id === mockProfileId);
 if (!visit) return failure('Appointment not found');
 if (table('prescriptions').some(row => row.id === rx.id && row.appointment_id === visit.id)) return ok(null);
 if (visit.status !== 'consulting') return failure('Start the consultation first');
 table('prescriptions').push({id:rx.id,appointment_id:visit.id,doctor_id:visit.doctor_id,patient_id:visit.patient_id,
   hospital_id:visit.hospital_id,date:visit.appointment_date,diagnosis:rx.diagnosis,clinical_findings:rx.clinicalFindings,
   tests_recommended:rx.testsRecommended,follow_up_date:rx.followUpDate,notes:rx.notes,patient_name:rx.patientName || visit.patient_name,
   patient_age:rx.patientAge ?? visit.patient_age,patient_gender:rx.patientGender || visit.patient_gender,created_at:new Date().toISOString()});
 for (const med of rx.medicines) table('prescription_medicines').push({id:crypto.randomUUID(),prescription_id:rx.id,
   name:med.name,strength:med.strength || null,route:med.route || null,dosage:med.dosage,duration_days:med.durationDays,before_after_meal:med.beforeAfterMeal,instruction:med.instruction || (med.beforeAfterMeal==='before'?'Before meal':'After meal'),start_date:med.startDate});
 Object.assign(visit,{has_prescription:true,no_prescription:false,prescription_id:rx.id});
 if (rx.completeAppointment) { visit.status = 'completed'; visit.consultation_end_time = new Date().toISOString(); }
 return ok(null);
});
registerRpc('register_walk_in',a=>{const c=table('chambers').find(c=>c.id===a.p_chamber_id),rows=table('appointments'),date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka'}).format(new Date());const serial=Math.max(0,...rows.filter(r=>r.hospital_id===c?.id && r.appointment_date===date).map(r=>r.serial_number))+1;const r={id:crypto.randomUUID(),patient_id:'walk-in-'+crypto.randomUUID(),patient_name:a.p_name,patient_phone:a.p_phone,patient_age:a.p_age,patient_gender:a.p_gender,doctor_id:c?.doctor_id,hospital_id:c?.id,hospital_name:c?.hospital_name,appointment_date:date,appointment_time:'Walk-in',status:'waiting',serial_number:serial,queue_position:serial,booking_source:'walk_in',fee:c?.consultation_fee,payment_status:'unpaid',is_reserved:false,arrival_time:new Date().toISOString()};rows.push(r);return ok(r);});
registerFunction('serial-checkout',()=>({data:{error:'Payments are disabled in the fictional local preview.'},error:null}));

registerRpc('assistant_weekly_report',()=>ok([]));
registerRpc('pilot_weekly_report',a=>ok({from:a.p_from,to:a.p_to,total:0,online:0,walk_in:0,phone:0,free:0,paid_or_credit:0,completed:0,free_no_show:0,paid_no_show:0,expired:0,chambers:0,creditedAmount:0,assistantAccrued:0,assistantPaid:0,reviewFlags:0}));

// Hospital demo data is memory-only; PostgreSQL tests enforce the actual permissions.
registerRpc('hospital_team',a=>ok(table('profiles').filter(p=>table('doctor_hospitals').some(d=>d.hospital_id===a.p_hospital && d.doctor_id===p.id) || (p.managed_hospital_id===a.p_hospital && ['ASSISTANT','BRANCH_MANAGER'].includes(p.role))).map(p=>({...p,is_active:p.role==='DOCTOR'?table('doctor_hospitals').find(d=>d.hospital_id===a.p_hospital && d.doctor_id===p.id)?.is_active!==false:p.registration_status!=='suspended'}))));
registerRpc('hospital_workspace',a=>{
 const roster=table('doctor_hospitals').filter(d=>d.hospital_id===a.p_hospital && d.is_active!==false && (!a.p_branch || d.branch_id===a.p_branch)).map(d=>({...d,profiles:table('profiles').find(p=>p.id===d.doctor_id)}));
 const requests=table('chamber_requests').filter(r=>r.hospital_id===a.p_hospital && r.status==='pending' && (!a.p_branch || r.branch_id===a.p_branch)).map(r=>({...r,doctor:table('profiles').find(p=>p.id===r.doctor_id),branch:table('hospital_branches').find(b=>b.id===r.branch_id)}));
 const activity=table('appointments').filter(aRow=>table('chambers').some(c=>c.id===aRow.hospital_id && c.linked_hospital_id===a.p_hospital && (!a.p_branch || c.branch_id===a.p_branch)));
 return ok({roster,requests,activity});
});
registerFunction('hospital-account',a=>{
 if(table('profiles').some(p=>p.email?.toLowerCase()===a.email.toLowerCase()))return ok({error:'An account already uses this email.'});
 const id=crypto.randomUUID();table('profiles').push({id,full_name:a.name,email:a.email,phone:a.phone || null,role:a.role,managed_hospital_id:a.hospitalId,parent_id:a.doctorId || (a.role==='ASSISTANT'&&!a.hospitalId?mockProfileId:null),branch_id:a.branchId || null,bmdc_number:a.bmdc || null,specialty:a.specialty,registration_status:a.role==='DOCTOR'||(a.role==='ASSISTANT'&&a.hospitalId)?'pending':'approved',permissions:a.permissions||{}});
 if(a.role==='DOCTOR'&&a.hospitalId)table('doctor_hospitals').push({doctor_id:id,hospital_id:a.hospitalId,is_active:true});
 if(a.role==='BRANCH_MANAGER'){const b=table('hospital_branches').find(b=>b.id===a.branchId);if(b)b.manager_id=id;}
 if(a.role==='HOSPITAL_ADMIN'){const h=table('hospitals').find(h=>h.id===a.hospitalId);if(h)h.owner_id=id;}
 return ok({success:true,profileId:id});
});
registerRpc('hospital_link_doctor',a=>{const link=table('doctor_hospitals').find(d=>d.hospital_id===a.p_hospital && d.doctor_id===a.p_doctor);if(link)link.is_active=true;else table('doctor_hospitals').push({hospital_id:a.p_hospital,doctor_id:a.p_doctor,is_active:true});return ok(null);});
registerRpc('hospital_remove_member',a=>{const p=table('profiles').find(p=>p.id===a.p_member);if(p?.role==='DOCTOR'){const d=table('doctor_hospitals').find(d=>d.hospital_id===a.p_hospital && d.doctor_id===a.p_member);if(d)d.is_active=false;}else if(p)p.registration_status='suspended';return ok(null);});
registerRpc('approve_hospital_assistant',a=>{const p=table('profiles').find(p=>p.id===a.p_assistant);if(p){p.registration_status='approved';p.permissions={manage_queue:true,manage_appointments:true};}return ok(null);});

registerRpc('create_hospital_branch',a=>{if(table('hospital_branches').some(b=>b.hospital_id===a.p_hospital&&b.name.trim().toLowerCase()===a.p_name.trim().toLowerCase()))return failure('A branch with this name already exists in this hospital');const id=crypto.randomUUID();table('hospital_branches').push({id,hospital_id:a.p_hospital,name:a.p_name,address:a.p_address,contact_info:a.p_contact||null,manager_id:null});return ok(id);});
registerRpc('reject_doctor_application',a=>{const p=table('profiles').find(p=>p.id===a.p_doctor&&p.role==='DOCTOR'&&p.registration_status==='pending');if(!p)return failure('Pending doctor application unavailable');p.registration_status='rejected';p.registration_rejection_reason=a.p_reason;return ok(null);});
