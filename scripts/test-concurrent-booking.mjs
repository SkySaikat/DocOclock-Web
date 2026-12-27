/** Isolated real PostgreSQL drill. Never reads .env, DATABASE_URL or a Supabase project. */
import {readFile,readdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const bin=process.env.LOCAL_PG_BIN || '/Library/PostgreSQL/18/bin';
const root=await mkdtemp(join(tmpdir(),'dococlock-local-race-'));
const run=(exe,args,input='')=>new Promise((resolve,reject)=>{const p=spawn(join(bin,exe),args,{env:{...process.env,PGHOST:root,PGPORT:'55439',PGUSER:'localqa',PGDATABASE:'postgres',PGPASSWORD:''},stdio:['pipe','pipe','pipe']});let out='',err='';p.stdout.on('data',b=>out+=b);p.stderr.on('data',b=>err+=b);p.on('error',reject);p.on('close',code=>resolve({code,out,err}));p.stdin.end(input);});
const sql=async(text)=>{const r=await run('psql',['-X','-v','ON_ERROR_STOP=1','-At'],text);if(r.code)throw new Error(r.err);return r.out.trim();};
let started=false;
try{
 let r=await run('initdb',['-D',join(root,'data'),'-U','localqa','--auth=trust','--no-locale']);if(r.code)throw new Error(r.err);
 r=await run('pg_ctl',['-D',join(root,'data'),'-l',join(root,'server.log'),'-o',`-k ${root} -p 55439 -h ''`,'-w','start']);if(r.code)throw new Error(r.err);started=true;
 const harness=await readFile('scripts/test-database.mjs','utf8');
 const authSetup=harness.match(/await db.exec\(`(create role anon;[\s\S]*?)`\);/)[1];
 await sql(authSetup);
 for(const name of ['SETUP_DOCOCLOCK.sql','MIGRATION_FEATURES.sql','MIGRATION_REDESIGN.sql'])for(const st of (await readFile(name,'utf8')).matchAll(/CREATE TABLE IF NOT EXISTS[\s\S]*?\n\);/g))await sql(st[0]);
 await sql("alter table public.profiles add column parent_id uuid,add column permissions jsonb default '{}',add column id_photo_url text;");
 for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort())await sql(await readFile('supabase/migrations/'+file,'utf8'));
 const p1='10000000-0000-0000-0000-000000000001',p2='10000000-0000-0000-0000-000000000002',d='10000000-0000-0000-0000-000000000003',c='10000000-0000-0000-0000-000000000004';
 await sql(`insert into auth.users(id,email,email_confirmed_at) values('${p1}','race1@example.test',now()),('${p2}','race2@example.test',now()),('${d}','doctor@example.test',now());
 insert into public.profiles(id,auth_user_id,email,full_name,role,registration_status,bmdc_number) values('${p1}','${p1}','race1@example.test','Fictional Race One','PATIENT','approved',null),('${p2}','${p2}','race2@example.test','Fictional Race Two','PATIENT','approved',null),('${d}','${d}','doctor@example.test','Fictional Doctor','DOCTOR','approved','LOCAL-RACE');
 insert into public.doctor_verifications(doctor_id,bmdc_number,reviewed_by,evidence_reference,identity_matches,registration_current,chamber_confirmed,agreement_reference) values('${d}','LOCAL-RACE','${d}','FICTIONAL LOCAL TEST',true,true,true,'TEST');
 insert into public.chambers(id,doctor_id,hospital_name,address,consultation_fee,daily_booking_limit) values('${c}','${d}','Fictional last-slot chamber','Local fixture',500,1);
 insert into public.schedules(chamber_id,day_of_week,start_time,end_time,max_patients) select '${c}',x::text,'17:00','18:00',1 from generate_series(0,6) x;`);
 const query=id=>`begin;set local role authenticated;select set_config('request.jwt.claim.sub','${id}',true);select public.book_appointment('${c}',(now() at time zone 'Asia/Dhaka')::date+1,gen_random_uuid());select pg_sleep(0.3);commit;`;
 const outcomes=await Promise.all([run('psql',['-X','-v','ON_ERROR_STOP=1','-At'],query(p1)),run('psql',['-X','-v','ON_ERROR_STOP=1','-At'],query(p2))]);
 assert.equal(outcomes.filter(r=>r.code===0).length,1);assert.match(outcomes.find(r=>r.code!==0).err,/Booking limit reached|slot is no longer available/);
 assert.equal(await sql('select count(*) from public.appointments'), '1');
 console.log('PASS: two independent PostgreSQL sessions race for the final place; exactly one booking commits and the other receives a capacity error.');
 const owner='72000000-0000-4000-8000-000000000001',hospital='72000000-0000-4000-8000-000000000002',hc='72000000-0000-4000-8000-000000000003';
 await sql(`insert into auth.users(id,email,email_confirmed_at) values('${owner}','hospital-race@example.test',now());
 insert into public.profiles(id,auth_user_id,email,full_name,role,registration_status) values('${owner}','${owner}','hospital-race@example.test','Fictional Hospital Owner','HOSPITAL_ADMIN','approved');
 insert into public.hospitals(id,owner_id,name,address) values('${hospital}','${owner}','Fictional removal race','Local only');
 insert into public.doctor_hospitals(doctor_id,hospital_id,is_active) values('${d}','${hospital}',true);
 insert into public.chambers(id,doctor_id,hospital_name,address,consultation_fee,daily_booking_limit,linked_hospital_id) values('${hc}','${d}','Fictional removal race','Local',500,1,'${hospital}');
 insert into public.schedules(chamber_id,day_of_week,start_time,end_time,max_patients) select '${hc}',x::text,'17:00','18:00',1 from generate_series(0,6) x;`);
 const removal=`begin;set local role authenticated;select set_config('request.jwt.claim.sub','${owner}',true);select public.hospital_remove_member('${hospital}','${d}');select pg_sleep(0.3);commit;`;
 const concurrentBooking=`begin;set local role authenticated;select set_config('request.jwt.claim.sub','${p1}',true);select public.book_appointment('${hc}',(now() at time zone 'Asia/Dhaka')::date+2,gen_random_uuid());select pg_sleep(0.3);commit;`;
 const pair=await Promise.all([run('psql',['-X','-v','ON_ERROR_STOP=1','-At'],removal),run('psql',['-X','-v','ON_ERROR_STOP=1','-At'],concurrentBooking)]);
 assert.equal(pair.filter(r=>r.code===0).length,1);
 assert.match(pair.find(r=>r.code!==0).err,/active hospital appointments|Chamber unavailable|no longer accepting/);
 const active=await sql(`select is_active from public.doctor_hospitals where doctor_id='${d}' and hospital_id='${hospital}'`);
 assert.equal(await sql(`select count(*) from public.appointments where hospital_id='${hc}'`),active==='t'?'1':'0');
 console.log('PASS: hospital removal versus concurrent booking leaves either one protected active booking or a removed doctor with no new booking.');

}finally{
 if(started)await run('pg_ctl',['-D',join(root,'data'),'-m','fast','-w','stop']);
 await rm(root,{recursive:true,force:true});
}
