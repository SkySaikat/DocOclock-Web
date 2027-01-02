import {testHospitalAccounts} from './test-hospital-accounts.mjs';
import {testProvisioningRegistration} from './test-provisioning-registration.mjs';
import {testAuditSliceA} from './test-audit-slice-a.mjs';
import {testUpdatedModel} from './test-updated-model.mjs';
import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const db=new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create schema storage;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}',phone text,phone_confirmed_at timestamptz,created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
create function public.uuid_generate_v4() returns uuid language sql as $$select gen_random_uuid()$$;
create table storage.buckets(id text primary key,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql as $$select string_to_array(name,'/')$$;
grant usage on schema public,storage to anon,authenticated; grant all on storage.objects to authenticated;`);
const setup=await readFile('SETUP_DOCOCLOCK.sql','utf8');
// Schema only; never load old open policies or seeded credentials.
for(const statement of setup.matchAll(/CREATE TABLE IF NOT EXISTS[\s\S]*?\n\);/g)) await db.exec(statement[0]);
for(const filename of ['MIGRATION_FEATURES.sql','MIGRATION_REDESIGN.sql']) {
 const sql=await readFile(filename,'utf8');
 for(const statement of sql.matchAll(/CREATE TABLE IF NOT EXISTS[\s\S]*?\n\);/g)) await db.exec(statement[0]);
}
await db.exec(`alter table public.profiles add column parent_id uuid, add column permissions jsonb default '{}', add column id_photo_url text;`);
for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort()) {
 try {await db.exec(await readFile(`supabase/migrations/${file}`,'utf8')); console.log(`Applied ${file}`);}
 catch(error) {console.error(`Migration failed: ${file}: ${error.message}`); process.exit(1);}
}
const patient='10000000-0000-0000-0000-000000000001',other='10000000-0000-0000-0000-000000000002',doctor='10000000-0000-0000-0000-000000000003',chamber='10000000-0000-0000-0000-000000000004';
await db.exec(`insert into auth.users(id,email,email_confirmed_at) values ('${patient}','qa1@example.test',now()),('${other}','qa2@example.test',now()),('${doctor}','qa3@example.test',now());
insert into public.profiles(id,auth_user_id,full_name,role,registration_status,email) values ('${patient}','${patient}','QA Patient','PATIENT','approved','qa1@example.test'),('${other}','${other}','QA Other','PATIENT','approved','qa2@example.test'),('${doctor}','${doctor}','QA Doctor','DOCTOR','approved','qa3@example.test');
update public.profiles set bmdc_number='QA-VERIFIED' where id='${doctor}';
insert into public.doctor_verifications(doctor_id,bmdc_number,reviewed_by,evidence_reference,identity_matches,registration_current,chamber_confirmed,agreement_reference) values('${doctor}','QA-VERIFIED','${doctor}','LOCAL TEST FIXTURE ONLY',true,true,true,'TEST');
insert into public.chambers(id,doctor_id,hospital_name,address,consultation_fee,daily_booking_limit) values ('${chamber}','${doctor}','QA Chamber','Test',500,30);
insert into public.schedules(chamber_id,day_of_week,start_time,end_time,max_patients) select '${chamber}',x::text,'00:00','23:59',30 from generate_series(0,6) x;`);
const asRole=async(role,id='')=>{await db.exec(`reset role; select set_config('request.jwt.claim.sub','${id}',false); ${role==='postgres'?'':`set role ${role}`}`);};
await asRole('anon');
await assert.rejects(db.query('select password from public.profiles'),/permission denied/);
await assert.rejects(db.query('select * from public.prescriptions'),/permission denied/);
assert.equal((await db.query('select count(*)::int as n from public.public_doctors')).rows[0].n,1);
await asRole('authenticated',patient);
assert.equal((await db.query('select id from public.profiles')).rows.length,1);
await assert.rejects(db.query(`update public.profiles set role='SUPER_ADMIN' where id='${patient}'`),/permission denied|privilege|not allowed/i);
const date=(await db.query(`select ((now() at time zone 'Asia/Dhaka')::date+1)::text as day`)).rows[0].day;
const book=async(req,family=null)=> (await db.query('select public.book_appointment($1,$2,$3,$4,null,null,null,$5) as a',[chamber,date,req,family,family?'01300000001':null])).rows[0].a;
const request='20000000-0000-0000-0000-000000000001';
const first=await book(request);
assert.equal(first.fee,500); assert.equal(first.payment_status,'unpaid');
assert.equal((await book(request)).id,first.id,'retry must return original booking');
await assert.rejects(book('20000000-0000-0000-0000-000000000002'),/already have an active booking/);
await asRole('authenticated',other);
assert.equal((await db.query('select * from public.appointments')).rows.length,0);
await assert.rejects(db.query('select public.queue_snapshot($1)',[first.id]),/Queue unavailable/);
await assert.rejects(db.query('select public.cancel_appointment($1)',[first.id]),/Appointment unavailable/);
const second=await book('20000000-0000-0000-0000-000000000003');
assert.equal(second.serial_number,first.serial_number+1);
await asRole('authenticated',patient);
const snapshot=(await db.query('select public.queue_snapshot($1) as q',[first.id])).rows[0].q;
const peer=snapshot.find(a=>a.id===second.id);
assert.equal(peer.patientName,'Patient'); assert.equal(peer.patientId,''); assert.equal(peer.patient_phone,undefined);
await db.query('select public.cancel_appointment($1)',[first.id]);
assert.ok((await db.query("select * from public.notifications where type='appointment_cancelled'")).rows.length>0);
const rebook=await book('20000000-0000-0000-0000-000000000004');
assert.ok(rebook.serial_number>second.serial_number,'cancelled serial must not be reused');
assert.equal(rebook.booking_slot_number,first.booking_slot_number,'cancellation must free the booking place');
const availability=(await db.query('select public.booking_availability($1,$2) as a',[chamber,date])).rows[0].a;
assert.deepEqual(availability.takenSerials.sort(),[1,2]);
assert.equal(availability.count,2);
await asRole('authenticated',doctor);
// Queue fairness: a non-head patient cannot be started directly (RPC or table update);
// the audited explicit-priority path (reason + audit + notify) must be used first.
await assert.rejects(db.query("select public.transition_appointment($1,'consulting')",[rebook.id]),/not at the head of the queue/);
await assert.rejects(db.query("update public.appointments set status='consulting' where id=$1",[rebook.id]),/not at the head of the queue/);
await db.query("select public.prioritize_appointment($1,$2,'Explicit priority test')",[rebook.id,second.id]);
await db.query("update public.appointments set status='consulting' where id=$1",[rebook.id]);
await assert.rejects(db.query("update public.appointments set status='consulting' where id=$1",[second.id]),/unique constraint/);
await db.query('select public.complete_without_prescription($1,true)',[rebook.id]);
await assert.rejects(db.query("update public.appointments set status='waiting' where id=$1",[rebook.id]),/Invalid appointment transition/);
const completed=(await db.query('select * from public.appointments where id=$1',[rebook.id])).rows[0];
assert.ok(completed.consultation_end_time); assert.ok(completed.completed_at);
await assert.rejects(db.query('update public.appointments set serial_number=100 where id=$1',[rebook.id]),/immutable|permission denied/);
await asRole('authenticated',patient);
await db.query("update public.appointments set status='completed' where id=$1",[second.id]);
await asRole('authenticated',doctor);
assert.equal((await db.query('select status from public.appointments where id=$1',[second.id])).rows[0].status,'waiting');
// Prescription writes must be atomic and readable only by the correct patient/doctor.
const rx={id:'QA-PRESCRIPTION-001',appointmentId:rebook.id,diagnosis:'QA fixture',medicines:[{name:'QA medicine',dosage:'QA only',durationDays:2,beforeAfterMeal:'after',startDate:date,strength:'665mg',route:'Tablet',instruction:'Empty stomach'},{name:'QA older client',dosage:'1+0+0',durationDays:2,beforeAfterMeal:'before',startDate:date}]};
await assert.rejects(db.query('select public.save_prescription($1)',[{...rx,medicines:[...rx.medicines,{name:'',durationDays:0}]}]),/Invalid prescription medicine/);
assert.equal((await db.query('select id from public.prescriptions')).rows.length,0,'invalid medicine must roll back the entire prescription');
await db.query('select public.save_prescription($1)',[rx]);
await db.query('select public.save_prescription($1)',[rx]);
assert.equal((await db.query('select id from public.prescriptions')).rows.length,1);
await assert.rejects(db.query('select public.save_prescription($1)',[{...rx,id:'QA-PRESCRIPTION-LONG',medicines:[{...rx.medicines[0],instruction:'x'.repeat(201)}]}]),/Invalid prescription medicine/);
await asRole('authenticated',patient);
assert.deepEqual((await db.query('select name,strength,route,instruction,before_after_meal from public.prescription_medicines order by name')).rows,[
 {name:'QA medicine',strength:'665mg',route:'Tablet',instruction:'Empty stomach',before_after_meal:'after'},
 {name:'QA older client',strength:null,route:null,instruction:null,before_after_meal:'before'}],'the patient reads back exactly what the doctor chose');
await asRole('authenticated',doctor);
await db.query('select public.set_appointment_payment($1,true)',[rebook.id]);
assert.equal((await db.query('select payment_status from public.appointments where id=$1',[rebook.id])).rows[0].payment_status,'paid');
await asRole('authenticated',other);
assert.equal((await db.query('select * from public.prescriptions')).rows.length,0);
assert.equal((await db.query('select * from public.prescription_medicines')).rows.length,0);
await assert.rejects(db.query('select public.set_appointment_payment($1,true)',[second.id]),/Not authorized/);
await assert.rejects(db.query('select public.reschedule_appointment($1,$2,$3)',[second.id,'2000-01-01','20000000-0000-0000-0000-000000000005']),/valid appointment date/);
assert.equal((await db.query('select status from public.appointments where id=$1',[second.id])).rows[0].status,'waiting','failed reschedule preserves original');
const later=(await db.query(`select ($1::date+1)::text as date`,[date])).rows[0].date;
const moved=(await db.query('select public.reschedule_appointment($1,$2,$3) as a',[second.id,later,'20000000-0000-0000-0000-000000000006'])).rows[0].a;
assert.equal(moved.appointment_date,later);
assert.equal((await db.query("select count(*)::int as n from public.notifications where metadata->>'appointment_id'=$1 and type='appointment_rescheduled'",[moved.id])).rows[0].n,1);
assert.equal((await db.query("select count(*)::int as n from public.notifications where metadata->>'appointment_id'=$1 and type='appointment_booked'",[moved.id])).rows[0].n,0,'reschedule must not also send a booking event');
assert.equal((await db.query('select public.reschedule_appointment($1,$2,$3) as a',[second.id,later,'20000000-0000-0000-0000-000000000006'])).rows[0].a.id,moved.id,'reschedule retry must be idempotent');
assert.equal((await db.query('select status from public.appointments where id=$1',[second.id])).rows[0].status,'cancelled');
await asRole('authenticated',patient);
assert.equal((await db.query('select id from public.prescriptions')).rows.length,1);
await asRole('service_role');
// Exercise the exact privileges used by auth-bridge, not only its rate limiter.
assert.equal((await db.query('select id,email,role,registration_status,password,auth_user_id,full_name from public.profiles where id=$1',[doctor])).rows.length,1);
await db.query('update public.profiles set auth_user_id=$1 where id=$1',[doctor]);
await db.query("insert into public.contact_messages(name,email,message) values('QA Contact','contact@example.test','QA contact message')");
for(let i=0;i<3;i++) assert.equal((await db.query("select public.consume_auth_attempt(repeat('b',64),2,900) as allowed")).rows[0].allowed,i<2);
await asRole('postgres');
const assistant='10000000-0000-0000-0000-000000000005';
await db.exec(`insert into auth.users(id,email,email_confirmed_at) values('${assistant}','assistant@example.test',now());
insert into public.profiles(id,auth_user_id,email,full_name,role,registration_status,parent_id,permissions) values('${assistant}','${assistant}','assistant@example.test','QA Assistant','ASSISTANT','approved','${doctor}','{"manage_queue":true}');`);
await asRole('authenticated',assistant);
assert.equal((await db.query('select * from public.prescriptions')).rows.length,0);
await assert.rejects(db.query('select password from public.profiles'),/permission denied/);
await assert.rejects(db.query('select public.save_prescription($1)',[rx]),/Not authorized/);
await assert.rejects(db.query('select public.set_appointment_payment($1,true)',[rebook.id]),/Not authorized/);
await assert.rejects(db.query(`update public.profiles set permissions='{"manage_queue":true,"manage_appointments":true}' where id=$1`,[assistant]),/privilege|not allowed/i);
await asRole('anon');
await assert.rejects(db.query("select public.consume_auth_attempt(repeat('a',64),10,900)"),/permission denied/);
// A one-slot chamber must not run out of capacity after repeated cancellation.
await asRole('postgres');
const tiny='10000000-0000-0000-0000-000000000099';
await db.exec(`insert into public.chambers(id,doctor_id,hospital_name,address,consultation_fee,daily_booking_limit,consultation_duration_minutes) values('${tiny}','${doctor}','QA capacity fixture','Test',500,1,15);
insert into public.schedules(chamber_id,day_of_week,start_time,end_time,max_patients) select '${tiny}',x::text,'17:00','18:00',1 from generate_series(0,6) x;`);
await asRole('authenticated',patient);
for(let i=1;i<=4;i++) {
 const id=`30000000-0000-0000-0000-${String(i).padStart(12,'0')}`;
 const a=(await db.query("select public.book_appointment($1,$2,$3,'QA Capacity',null,null,1,'01300000001') as a",[tiny,date,id])).rows[0].a;
 assert.equal(a.booking_slot_number,1);assert.equal(a.serial_number,i);assert.equal(a.appointment_time,'17:00','ETA follows patients ahead (none after cancellation), not the growing serial');
 await db.query('select public.cancel_appointment($1)',[a.id]);
 const free=(await db.query('select public.booking_availability($1,$2) as a',[tiny,date])).rows[0].a;
 assert.equal(free.count,0);assert.deepEqual(free.takenSerials,[]);
}

// Evening QC: elapsed times are rejected even when called directly, and walk-ins are atomic.
await asRole('postgres');
const elapsedChamber='10000000-0000-0000-0000-000000000098';
await db.exec(`insert into public.chambers(id,doctor_id,hospital_name,address,consultation_fee,daily_booking_limit,consultation_duration_minutes) values('${elapsedChamber}','${doctor}','QA automatic serial fixture','Test',500,2,1);
insert into public.schedules(chamber_id,day_of_week,start_time,end_time,max_patients) select '${elapsedChamber}',x::text,'00:00','23:59',2 from generate_series(0,6) x;`);
const today=(await db.query("select (now() at time zone 'Asia/Dhaka')::date::text as d")).rows[0].d;
await asRole('authenticated',patient);
const autoFirst=(await db.query("select public.book_appointment($1,$2,$3,'QC auto first',null,null,99,'01300000001') a",[elapsedChamber,date,'40000000-0000-0000-0000-000000000001'])).rows[0].a;
const autoSecond=(await db.query("select public.book_appointment($1,$2,$3,'QC auto second',null,null,1,'01300000001') a",[elapsedChamber,date,'40000000-0000-0000-0000-000000000002'])).rows[0].a;
assert.equal(autoFirst.serial_number,1);assert.equal(autoFirst.appointment_time,'00:00');
assert.equal(autoSecond.serial_number,2);assert.equal(autoSecond.appointment_time,'00:01');
assert.equal(autoSecond.booking_slot_number,2,'a client cannot choose an earlier serial or time');
await assert.rejects(db.query('select public.reschedule_appointment($1,$2,$3,99)',[autoFirst.id,date,'40000000-0000-0000-0000-000000000099']),/different date/);
await db.query('select public.cancel_appointment($1)',[autoFirst.id]);
const autoThird=(await db.query("select public.book_appointment($1,$2,$3,'QC auto third',null,null,1,'01300000001') a",[elapsedChamber,date,'40000000-0000-0000-0000-000000000098'])).rows[0].a;
assert.equal(autoThird.serial_number,3);assert.equal(autoThird.booking_slot_number,1);assert.equal(autoThird.appointment_time,'00:01','ETA follows the one active patient ahead after cancellation');
const walkRequest='40000000-0000-0000-0000-000000000003';
const walk=()=>db.query("select public.register_walk_in($1,$2,'QA Walk In','01300000000',30,'Other',null) as a",[chamber,walkRequest]);
await assert.rejects(walk(),/Not authorized/);
await asRole('authenticated',assistant);await assert.rejects(walk(),/Not authorized/);
await asRole('authenticated',doctor);
await assert.rejects(db.query("select public.register_walk_in($1,$2,'QA Walk In','bad')",[chamber,walkRequest]),/valid Bangladesh mobile/);
const walkin=(await walk()).rows[0].a;
assert.equal(walkin.appointment_date,today);assert.equal(walkin.status,'waiting');assert.equal(walkin.payment_status,'unpaid');
assert.match(walkin.id,/^[0-9a-f-]{36}$/);assert.equal((await walk()).rows[0].a.id,walkin.id);
await db.query("select public.transition_appointment($1,'consulting')",[walkin.id]);
await db.query('select public.save_prescription($1)',[{id:'QA-WALKIN-RX',appointmentId:walkin.id,completeAppointment:true,diagnosis:'QA fixture only',medicines:[{name:'QA fixture',dosage:'1+0+0',durationDays:1,beforeAfterMeal:'after',startDate:today}]}]);
assert.equal((await db.query('select status from public.appointments where id=$1',[walkin.id])).rows[0].status,'completed','prescription and completion must commit together');
assert.equal((await db.query('select status from public.appointments where id=$1',[walkin.id])).rows[0].status,'completed');
// Walk-in duplicate check and reserved-slot assignment persist server-side.
const dupWalk=await db.query("select public.register_walk_in($1,gen_random_uuid(),'QA Duplicate','01300000009',30,'Other',null) as a",[chamber]);
await assert.rejects(db.query("select public.register_walk_in($1,gen_random_uuid(),'QA Duplicate','+8801300000009',30,'Other',null)",[chamber]),/already has an active booking/);
const familyWalk=await db.query("select public.register_walk_in($1,gen_random_uuid(),'QA Family Member','01300000009',28,'Female',null) as a",[chamber]);
assert.ok(familyWalk.rows[0].a.id,'same phone, different patient name is allowed');
await db.exec('reset role');
const reservedSlot=(await db.query(`insert into public.appointments(patient_id,patient_name,patient_phone,doctor_id,doctor_name,hospital_id,hospital_name,chamber_name,chamber_location,fee,appointment_date,appointment_time,status,serial_number,is_reserved,is_visible_to_patient) values('RESERVED','Reserved Slot','N/A',$1,'QA Doctor',$2,'QA Chamber','QA Chamber','Test',500,$3,'Reserved','waiting',900,true,true) returning id`,[doctor,chamber,today])).rows[0];
await asRole('authenticated',doctor);
const assigned=(await db.query("select public.assign_reserved_slot($1,'QA Assigned','01300000010') as a",[reservedSlot.id])).rows[0].a;
assert.equal(assigned.patient_name,'QA Assigned');assert.equal(assigned.is_reserved,false);assert.equal(assigned.status,'waiting');
assert.ok(assigned.queue_position>familyWalk.rows[0].a.queue_position,'assigned patient joins the queue tail');
await assert.rejects(db.query("select public.assign_reserved_slot($1,'QA Again','01300000011')",[reservedSlot.id]),/no longer open/);
// Walk-in capacity respects the schedule cap, not only the chamber daily limit.
await db.exec('reset role');
await db.query('update public.schedules set max_patients=1 where chamber_id=$1',[chamber]);
await asRole('authenticated',doctor);
await assert.rejects(db.query("select public.register_walk_in($1,gen_random_uuid(),'QA Over Capacity','01300000012',30,'Other',null)",[chamber]),/daily capacity/);
await db.exec('reset role');
await db.query('update public.schedules set max_patients=30 where chamber_id=$1',[chamber]);
await asRole('authenticated',other);
const movedWithSlot=(await db.query('select public.reschedule_appointment($1,$2,$3,2) as a',[moved.id,date,'40000000-0000-0000-0000-000000000004'])).rows[0].a;
assert.equal(movedWithSlot.booking_slot_number,2);
assert.equal((await db.query('select cancelled_by from public.appointments where id=$1',[moved.id])).rows[0].cancelled_by,'rescheduled');
console.log('PASS: automatic serial/time order, ignored client slot selection, staff-only validated/idempotent walk-in → consultation → prescription → completion, reschedule slot and history labels.');
await db.exec('reset role');

// Expiry is persisted, scoped on reads, idempotent, and does not end in-progress care.
await db.exec('reset role');
await asRole('authenticated',patient);
await assert.rejects(db.query('select private.expire_appointments()'),/permission denied/);
await asRole('anon');
await assert.rejects(db.query('select public.refresh_appointment_expiry()'),/permission denied/);
await db.exec('reset role');
await db.query("update public.schedules set start_time='00:00',end_time='00:01' where chamber_id=$1",[chamber]);
await asRole('authenticated',doctor);
await assert.rejects(db.query("select public.register_walk_in($1,gen_random_uuid(),'QA After Hours','01300000000')",[chamber]),/only during scheduled chamber hours/);
// Successful retry returns the prior receipt even after the session closes.
assert.equal((await walk()).rows[0].a.id,walkin.id);
await db.exec('reset role');
const expiryRow=(await db.query("select id,expires_at from public.appointments where id=$1",[movedWithSlot.id])).rows[0];
await db.query("select private.expire_appointments($1::timestamptz-interval '1 second')",[expiryRow.expires_at]);
assert.equal((await db.query('select status from public.appointments where id=$1',[movedWithSlot.id])).rows[0].status,'waiting');
await db.query('select private.expire_appointments($1)',[expiryRow.expires_at]);
assert.equal((await db.query('select status from public.appointments where id=$1',[movedWithSlot.id])).rows[0].status,'expired');
await db.query('select private.expire_appointments($1)',[expiryRow.expires_at]);
assert.equal((await db.query("select count(*)::int n from public.notifications where metadata->>'appointment_id'=$1 and type='appointment_expired'",[movedWithSlot.id])).rows[0].n,2,'one event per recipient, not every sweep');
assert.equal((await db.query('select status from public.appointments where id=$1',[walkin.id])).rows[0].status,'completed');
console.log('PASS: prescription-and-completion transaction, after-hours guard and retry, session-end expiry boundary, scoped privileges, and idempotent notifications.');


await asRole('authenticated',doctor);
await assert.rejects(db.query("update public.profiles set is_demo=false where id=$1",[doctor]),/permission denied/);
await db.exec('reset role');
await db.query('update public.profiles set is_demo=true where id=$1',[doctor]);
await asRole('anon');
assert.equal((await db.query('select count(*)::int n from public.public_doctors')).rows[0].n,0,'sample listings must not be public');
await asRole('authenticated',patient);
await assert.rejects(book('50000000-0000-0000-0000-000000000001','QA Demo Guard'),/Doctor unavailable/);
await db.exec('reset role');
console.log('PASS: sample listing exclusion, direct booking rejection, and no self-publishing privilege.');
// Two days out, so "early cancellation" stays outside the 2-hour window even late at night.
const dayAfter=(await db.query(`select ($1::date+1)::text as date`,[later])).rows[0].date;
await testUpdatedModel(db,asRole,{patient,other,doctor,chamber,assistant,today,date:later,later:dayAfter});
await testHospitalAccounts(db,asRole);
await testProvisioningRegistration(db,asRole);
await testAuditSliceA(db,asRole);
await db.close();
console.log('PASS: anonymous isolation, private profiles, role escalation denial, cross-patient isolation, queue redaction, idempotency, duplicates, serial allocation, cancellation notifications, consultation transitions prescription atomicity/isolation, paid-status authorization, reschedule rollback, and rate-limit boundaries/privileges.');
