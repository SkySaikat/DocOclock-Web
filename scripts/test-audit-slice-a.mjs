import assert from 'node:assert/strict';

// PR1 audit slice A regressions (findings 1, 2, 12, 13, 18, 19 + overnight).
// Fictional local fixtures only.
export async function testAuditSliceA(db, asRole) {
  const id = n => `73000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const [admin, patient, other, third, doctor, owner, otherOwner, hosp, branch, sector,
    chamber, etaChamber, nightChamber, runningChamber, applicant, applicant2, managedDoctor] =
    Array.from({ length: 17 }, (_, i) => id(i + 1));
  const scalar = async (sql, params) => (await db.query(sql, params)).rows[0];
  await asRole('postgres');
  // Pricing was enabled by the updated-model suite; this suite tests capacity
  // and settlement directly, so turn charging back off (its production state).
  await db.query('update private.serial_pricing_settings set enabled=false');
  let phoneSeq = 110;
  for (const [uid, role, email] of [
    [admin, 'SUPER_ADMIN', 'slice-a-admin@example.test'],
    [patient, 'PATIENT', 'slice-a-patient@example.test'],
    [other, 'PATIENT', 'slice-a-other@example.test'],
    [third, 'PATIENT', 'slice-a-third@example.test'],
    [doctor, 'DOCTOR', 'slice-a-doctor@example.test'],
    [owner, 'HOSPITAL_ADMIN', 'slice-a-owner@example.test'],
    [otherOwner, 'HOSPITAL_ADMIN', 'slice-a-other-owner@example.test'],
  ]) {
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [uid, email]);
    await db.query(
      "insert into public.profiles(id,auth_user_id,email,phone,full_name,role,registration_status,bmdc_number) values($1,$1,$2,$3,'Fictional Slice A',$4,'approved',$5)",
      [uid, email, `01300000${phoneSeq++}`, role, role === 'DOCTOR' ? 'A-10001' : null]);
  }
  await db.query(
    "insert into public.doctor_verifications(doctor_id,bmdc_number,reviewed_by,evidence_reference,identity_matches,registration_current,chamber_confirmed,agreement_reference) values($1,'A-10001',$2,'LOCAL TEST FIXTURE ONLY',true,true,true,'TEST')",
    [doctor, admin]);
  await db.query("insert into public.hospitals(id,owner_id,name,address) values($1,$2,'Slice A Hospital','QA address')", [hosp, owner]);
  await db.query("insert into public.hospital_branches(id,hospital_id,name,address) values($1,$2,'Slice A Branch','QA address')", [branch, hosp]);
  await db.query("insert into public.hospital_sectors(id,hospital_id,branch_id,name) values($1,$2,$3,'Slice A Sector')", [sector, hosp, branch]);
  const tomorrow = (await scalar("select ((now() at time zone 'Asia/Dhaka')::date+1)::text d")).d;
  const dowTomorrow = (await scalar('select extract(dow from $1::date)::int d', [tomorrow])).d;

  // --- 1. public_doctors is read-only for anon and authenticated. ---
  await asRole('anon');
  assert.ok((await db.query('select id from public.public_doctors where id=$1', [doctor])).rows.length === 1);
  await assert.rejects(db.query("update public.public_doctors set full_name='Hijacked' where id=$1", [doctor]), /permission denied/);
  await assert.rejects(db.query("insert into public.public_doctors(id,full_name) values(gen_random_uuid(),'Hijacked')"), /permission denied/);
  await assert.rejects(db.query('delete from public.public_doctors where id=$1', [doctor]), /permission denied/);
  await asRole('authenticated', patient);
  await assert.rejects(db.query("update public.public_doctors set specialty='Hijacked' where id=$1", [doctor]), /permission denied/);
  await assert.rejects(db.query('delete from public.public_doctors where id=$1', [doctor]), /permission denied/);

  // --- 2. Patients cannot create hospitals or harvest doctor contacts. ---
  await assert.rejects(
    db.query("insert into public.hospitals(owner_id,name,address) values($1,'Fake Hospital','QA address')", [patient]),
    /row-level security/, 'patient self-owned hospital insert must be refused');
  await assert.rejects(
    db.query("insert into public.hospitals(name,address) values('Fake Hospital','QA address')"),
    /row-level security/);
  await asRole('authenticated', owner);
  await assert.rejects(
    db.query("insert into public.hospitals(owner_id,name,address) values($1,'Second Hospital','QA address')", [owner]),
    /row-level security/, 'even a hospital admin cannot create hospitals directly');
  await db.query("update public.hospitals set name='Slice A Hospital Renamed' where id=$1", [hosp]);
  await assert.rejects(
    db.query('update public.hospitals set owner_id=$1 where id=$2', [patient, hosp]),
    /Only the platform administrator/, 'owner cannot transfer ownership');
  assert.equal((await db.query('delete from public.hospitals where id=$1 returning id', [hosp])).rows.length, 0, 'owner cannot delete the hospital (RLS filters the row)');
  await asRole('authenticated', patient);
  await assert.rejects(db.query('select public.hospital_link_doctor($1,$2)', [hosp, doctor]), /permission required/);
  await assert.rejects(db.query('select public.hospital_team($1)', [hosp]), /permission required/);
  // Legit owner links a verified doctor, but private contacts stay hidden.
  await asRole('authenticated', owner);
  await db.query('select public.hospital_link_doctor($1,$2)', [hosp, doctor]);
  let team = (await scalar('select public.hospital_team($1) t', [hosp])).t;
  const linked = team.find(m => m.id === doctor);
  assert.ok(linked, 'linked doctor appears on roster');
  assert.equal(linked.email, null, 'linked doctor email must not leak via hospital link');
  assert.equal(linked.phone, null, 'linked doctor phone must not leak via hospital link');
  // Accounts the hospital itself provisioned keep operational contacts.
  await asRole('postgres');
  await db.query(
    "insert into public.profiles(id,email,phone,full_name,role,registration_status,managed_hospital_id) values($1,'slice-a-managed@example.test','01300000102','Fictional Managed','DOCTOR','pending',$2)",
    [managedDoctor, hosp]);
  await db.query('insert into public.doctor_hospitals(doctor_id,hospital_id,is_active) values($1,$2,true)', [managedDoctor, hosp]);
  await asRole('authenticated', owner);
  team = (await scalar('select public.hospital_team($1) t', [hosp])).t;
  assert.equal(team.find(m => m.id === managedDoctor).email, 'slice-a-managed@example.test');
  await asRole('authenticated', admin);
  team = (await scalar('select public.hospital_team($1) t', [hosp])).t;
  assert.equal(team.find(m => m.id === doctor).email, 'slice-a-doctor@example.test', 'super admin still sees contacts');
  const adminHospital = (await scalar("insert into public.hospitals(name,address) values('Admin Created','QA address') returning id")).id;
  await db.query('delete from public.hospitals where id=$1', [adminHospital]);

  // --- 19. Every admin-ops function refuses the wrong user. ---
  const opsCalls = [
    ['hospital_profile_update', "select public.hospital_profile_update($1,'Hijacked Name','QA address here',null)", [hosp]],
    ['hospital_ops_appointments', 'select public.hospital_ops_appointments($1)', [hosp]],
    ['hospital_ops_patients', 'select public.hospital_ops_patients($1)', [hosp]],
    ['hospital_ops_billing', 'select public.hospital_ops_billing($1)', [hosp]],
    ['hospital_ops_chambers', 'select public.hospital_ops_chambers($1)', [hosp]],
    ['hospital_chamber_schedule_save', "select public.hospital_chamber_schedule_save($1,$2,'[]'::jsonb)", [hosp, chamber]],
    ['hospital_branch_update', "select public.hospital_branch_update($1,$2,'Hijacked','QA address here',null)", [hosp, branch]],
    ['hospital_branch_delete', 'select public.hospital_branch_delete($1,$2)', [hosp, branch]],
    ['hospital_sector_update', "select public.hospital_sector_update($1,$2,'Hijacked',null)", [hosp, sector]],
    ['hospital_sector_delete', 'select public.hospital_sector_delete($1,$2)', [hosp, sector]],
    ['prescription_metadata(hospital)', 'select public.prescription_metadata($1)', [hosp]],
    ['prescription_metadata(platform)', 'select public.prescription_metadata(null)', []],
    ['admin_audit_log', 'select public.admin_audit_log()', []],
    ['admin_branch_roster', 'select public.admin_branch_roster()', []],
    ['admin_appointments_revenue', 'select public.admin_appointments_revenue()', []],
    ['admin_doctor_reconciliation', 'select public.admin_doctor_reconciliation()', []],
  ];
  for (const wrongUser of [patient, otherOwner, doctor]) {
    await asRole('authenticated', wrongUser);
    for (const [name, sql, params] of opsCalls) {
      await assert.rejects(db.query(sql, params), /permission required/, `${name} must refuse wrong user`);
    }
  }
  await asRole('anon');
  for (const [name, sql, params] of opsCalls) {
    await assert.rejects(db.query(sql, params), /permission denied/, `${name} must refuse anon`);
  }
  assert.ok((await scalar('select public.public_platform_stats() s')).s, 'public stats stay public by design');
  await asRole('postgres');
  assert.equal((await scalar('select name from public.hospitals where id=$1', [hosp])).name, 'Slice A Hospital Renamed', 'refused writes must not mutate');
  assert.equal((await scalar('select count(*)::int n from public.hospital_branches where id=$1', [branch])).n, 1);
  await asRole('authenticated', owner);
  assert.ok(Array.isArray((await scalar('select public.hospital_ops_chambers($1) c', [hosp])).c), 'owner positive control');
  await asRole('authenticated', admin);
  assert.ok((await scalar('select public.admin_audit_log() a')).a, 'admin positive control');

  // --- 12. Rejected doctor re-applies; BMDC is freed on rejection. ---
  await asRole('postgres');
  for (const [uid, email] of [[applicant, 'slice-a-applicant@example.test'], [applicant2, 'slice-a-applicant2@example.test']]) {
    await db.query("insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,$2,now(),'{\"full_name\":\"Fictional Applicant\"}')", [uid, email]);
  }
  const applyAs = async (uid, phone) => {
    await asRole('authenticated', uid);
    const profile = (await scalar('select public.ensure_my_profile() p')).p;
    await asRole('postgres');
    await db.query("insert into storage.objects(bucket_id,name) values('doctor-id-photos',$1) on conflict do nothing", [`${profile.id}/id.jpg`]);
    await asRole('authenticated', uid);
    const data = {
      name: 'Fictional Applicant', phone, specialty: 'Cardiology', bmdcNumber: 'A-20002',
      idPhotoUrl: `${profile.id}/id.jpg`, chamberName: 'Slice A Chamber',
      chamberAddress: '12 Example Road, Dhaka', consultationFee: '800', reportFee: '300',
      scheduleDays: ['0', '2'], scheduleStart: '20:00', scheduleEnd: '02:00', maxPatients: '30',
    };
    const applied = (await scalar("select public.complete_registration($1,'DOCTOR') p", [JSON.stringify(data)])).p;
    return { profile, applied, data };
  };
  const first = await applyAs(applicant, '01300000103');
  assert.equal(first.applied.registration_status, 'pending');
  // Pending doctors cannot submit again.
  await assert.rejects(
    db.query("select public.complete_registration($1,'DOCTOR')", [JSON.stringify(first.data)]),
    /Registration not available/);
  await asRole('authenticated', admin);
  await db.query("select public.reject_doctor_application($1,'BMDC photo is unreadable')", [first.profile.id]);
  await asRole('postgres');
  const rejected = await scalar('select registration_status,bmdc_number,registration_rejection_reason from public.profiles where id=$1', [first.profile.id]);
  assert.equal(rejected.registration_status, 'rejected');
  assert.equal(rejected.bmdc_number, null, 'rejection frees the BMDC number');
  assert.match(rejected.registration_rejection_reason, /unreadable/);
  assert.equal((await scalar("select status from public.chambers where doctor_id=$1", [first.profile.id])).status, 'inactive');
  // The freed BMDC can be claimed by another applicant...
  const second = await applyAs(applicant2, '01300000104');
  assert.equal(second.applied.registration_status, 'pending', 'freed BMDC is claimable');
  await asRole('authenticated', admin);
  await db.query("select public.reject_doctor_application($1,'Duplicate application')", [second.profile.id]);
  // ...and the original doctor resubmits on the same account, reusing the
  // deactivated chamber and uploading a corrected ID into their own folder.
  await asRole('authenticated', applicant);
  await db.query("insert into storage.objects(bucket_id,name) values('doctor-id-photos',$1)", [`${first.profile.id}/id2.jpg`]);
  await assert.rejects(
    db.query("insert into storage.objects(bucket_id,name) values('doctor-id-photos',$1)", [`${second.profile.id}/evil.jpg`]),
    /row-level security/, 'rejected doctor cannot write another folder');
  const resubmitted = (await scalar("select public.complete_registration($1,'DOCTOR') p",
    [JSON.stringify({ ...first.data, idPhotoUrl: `${first.profile.id}/id2.jpg` })])).p;
  assert.equal(resubmitted.registration_status, 'pending', 'rejected doctor can resubmit');
  assert.equal(resubmitted.registration_rejection_reason, null);
  await asRole('postgres');
  assert.equal((await scalar('select count(*)::int n from public.chambers where doctor_id=$1', [first.profile.id])).n, 1, 'chamber reused, not duplicated');
  assert.equal((await scalar('select status from public.chambers where doctor_id=$1', [first.profile.id])).status, 'pending');
  assert.equal((await scalar("select count(*)::int n from public.schedules s join public.chambers c on c.id=s.chamber_id where c.doctor_id=$1 and s.start_time='20:00' and s.end_time='02:00'", [first.profile.id])).n, 2, 'overnight schedule accepted');

  // --- 13. The daily limit covers walk-ins too; ETA from patients ahead. ---
  await db.query("insert into public.chambers(id,doctor_id,hospital_name,address,consultation_fee,daily_booking_limit,consultation_duration_minutes,status) values($1,$2,'Slice A Capacity','QA',500,2,30,'active'),($3,$2,'Slice A ETA','QA',500,2,30,'active')", [chamber, doctor, etaChamber]);
  await db.query('insert into public.schedules(chamber_id,day_of_week,start_time,end_time,max_patients) values($1,$2,$3,$4,2),($5,$2,$3,$4,2)', [chamber, String(dowTomorrow), '17:00', '18:00', etaChamber]);
  // A walk-in already holds slot 1 / serial 1 tomorrow.
  await db.query(
    "insert into public.appointments(patient_id,patient_name,patient_phone,doctor_id,doctor_name,hospital_id,hospital_name,fee,appointment_date,appointment_time,status,serial_number,booking_slot_number,booking_source) values('walk-in-slice-a','Walk In','01300000105',$1,'Fictional Slice A',$2,'Slice A Capacity',500,$3,'Walk-in','waiting',1,1,'walk_in')",
    [doctor, chamber, tomorrow]);
  const book = async (uid, chamberId, date, req, family = null) => {
    await asRole('authenticated', uid);
    return (await scalar('select public.book_appointment($1,$2,$3,$4,null,null,null,$5) a',
      [chamberId, date, req, family, family ? '01300000107' : null])).a;
  };
  const online1 = await book(patient, chamber, tomorrow, id(31));
  assert.equal(online1.booking_slot_number, 2, 'the walk-in keeps its place');
  assert.equal(online1.appointment_time, '17:30', 'ETA counts the walk-in ahead in the queue');
  await asRole('authenticated', third);
  await assert.rejects(db.query('select public.book_appointment($1,$2,$3)', [chamber, tomorrow, id(33)]), /Booking limit reached/, 'one walk-in plus one online booking fills a limit of 2');
  const availability = (await scalar('select public.booking_availability($1,$2) a', [chamber, tomorrow])).a;
  assert.equal(availability.count, 2, 'availability counts the walk-in, so the app shows the day as full');
  assert.deepEqual([...availability.takenSerials].sort(), [1, 2]);
  // Held places are the day's total for walk-in/phone patients: each one uses a
  // hold up, wherever they sit, and online patients never take a hold still open.
  const heldPatients = [patient, other, third];
  const heldDay = async (n, held, steps) => {
    await asRole('postgres');
    const c = id(n);
    await db.query("insert into public.chambers(id,doctor_id,hospital_name,address,consultation_fee,daily_booking_limit,status) values($1,$2,'Slice A Held','QA',500,5,'active')", [c, doctor]);
    await db.query('insert into public.schedules(chamber_id,day_of_week,start_time,end_time,max_patients) values($1,$2,$3,$4,5)', [c, String(dowTomorrow), '09:00', '12:00']);
    let seq = 0;
    const row = async (slot, reserved = false) => { await asRole('postgres'); return (await scalar(
      `insert into public.appointments(patient_id,patient_name,patient_phone,doctor_id,doctor_name,hospital_id,hospital_name,fee,appointment_date,appointment_time,status,serial_number,booking_slot_number,is_reserved)
       values($1,'Fictional Held',$2,$3,'Fictional Slice A',$4,'Slice A Held',500,$5,'Walk-in','waiting',$6,$6,$7) returning id`,
      [reserved ? 'RESERVED' : `walk-in-held-${n}-${slot}`, `0130000${n}${slot}0`, doctor, c, tomorrow, slot, reserved])).id; };
    const online = async () => { const k = seq++; return book(heldPatients[k % 3], c, tomorrow, id(n * 100 + k), `Held ${n} ${k}`); };
    const hold = async () => { await asRole('postgres'); await db.query('insert into public.queue_sessions(doctor_id,hospital_id,session_date,reserved_slots_count) values($1,$2,$3,$4)', [doctor, c, tomorrow, held]); };
    await steps({ row, online, hold });
    let accepted = 0;
    for (;;) { try { await online(); accepted++; } catch (error) { assert.match(error.message, /Booking limit reached/); break; } }
    return accepted;
  };
  assert.equal(await heldDay(51, 2, async d => { await d.hold(); }), 3, 'open holds stay held');
  assert.equal(await heldDay(52, 2, async d => { await d.hold(); await d.row(1); await d.row(2); }), 3, 'walk-ins in held places are not counted twice');
  assert.equal(await heldDay(53, 2, async d => { await d.online(); await d.online(); await d.hold(); await d.row(3); }), 1, 'a walk-in above the held slots still uses a hold');
  assert.equal(await heldDay(54, 2, async d => {
    await d.hold();
    const placeholder = await d.row(1, true);
    await asRole('authenticated', doctor);
    await db.query("select public.assign_reserved_slot($1,'Fictional Assigned','01300000121')", [placeholder]);
  }), 3, 'assigning one held place does not release the other');
  // Post-cancel ETA: serials keep growing, ETA must follow patients ahead.
  const eta1 = await book(patient, etaChamber, tomorrow, id(34), 'ETA One');
  const eta2 = await book(other, etaChamber, tomorrow, id(35), 'ETA Two');
  assert.equal(eta1.appointment_time, '17:00');
  assert.equal(eta2.appointment_time, '17:30');
  await asRole('authenticated', patient);
  await db.query('select public.cancel_appointment($1)', [eta1.id]);
  const eta3 = await book(third, etaChamber, tomorrow, id(36), 'ETA Three');
  assert.ok(eta3.serial_number > eta2.serial_number, 'serial is never reused');
  assert.equal(eta3.appointment_time, '17:30', 'post-cancel ETA follows the one patient ahead, not the serial');

  // --- Overnight: future session and still-running session. ---
  await asRole('postgres');
  await db.query("insert into public.chambers(id,doctor_id,hospital_name,address,consultation_fee,daily_booking_limit,consultation_duration_minutes,status) values($1,$2,'Slice A Night','QA',500,10,60,'active')", [nightChamber, doctor]);
  await db.query('insert into public.schedules(chamber_id,day_of_week,start_time,end_time,max_patients) values($1,$2,$3,$4,10)', [nightChamber, String(dowTomorrow), '20:00', '02:00']);
  const night = await book(patient, nightChamber, tomorrow, id(37), 'Night One');
  assert.equal(night.appointment_time, '20:00', 'overnight session is bookable');
  await asRole('postgres');
  const deadline = (await scalar("select to_char(expires_at at time zone 'Asia/Dhaka','YYYY-MM-DD HH24:MI') e from public.appointments where id=$1", [night.id])).e;
  const expectedDeadline = (await scalar("select to_char(($1::date+1+time '02:30'),'YYYY-MM-DD HH24:MI') e", [tomorrow])).e;
  assert.equal(deadline, expectedDeadline, 'overnight expiry is after midnight');
  // Session that started yesterday and is still running now.
  const running = await scalar(`select ((now() at time zone 'Asia/Dhaka')::date-1)::text yesterday,
    extract(dow from (now() at time zone 'Asia/Dhaka')::date-1)::int dow,
    to_char((now() at time zone 'Asia/Dhaka')+interval '60 minutes','HH24:MI') start_time,
    to_char((now() at time zone 'Asia/Dhaka')+interval '30 minutes','HH24:MI') end_time`);
  await db.query("insert into public.chambers(id,doctor_id,hospital_name,address,consultation_fee,daily_booking_limit,consultation_duration_minutes,status) values($1,$2,'Slice A Running','QA',500,10,15,'active')", [runningChamber, doctor]);
  await db.query('insert into public.schedules(chamber_id,day_of_week,start_time,end_time,max_patients) values($1,$2,$3,$4,10)', [runningChamber, String(running.dow), running.start_time, running.end_time]);
  const runningBooking = await book(other, runningChamber, running.yesterday, id(38));
  assert.equal(runningBooking.appointment_date, running.yesterday, 'running overnight session accepts bookings after midnight');
  await asRole('authenticated', doctor);
  const runningWalkIn = (await scalar("select public.register_walk_in($1,$2,'Night Walk In','01300000106',30,'Other',null) a", [runningChamber, id(39)])).a;
  assert.equal(runningWalkIn.appointment_date, running.yesterday, 'walk-in joins the running overnight session');

  // --- 18. Every confirmed receipt is stored, then credited/reviewed. ---
  await asRole('postgres');
  await db.query("insert into private.booking_accounts(mobile,profile_id,free_used,free_expires_at,credit_balance) values('8801300000101',$1,5,now()+interval '6 months',0) on conflict(profile_id) do update set credit_balance=0", [patient]);
  const mkAppointment = async (n, feeStatus, ownerId) => { await asRole('postgres'); return (await scalar(
    `insert into public.appointments(patient_id,booking_owner_id,family_member_name,patient_name,patient_phone,doctor_id,doctor_name,hospital_id,hospital_name,fee,appointment_date,appointment_time,status,serial_number,serial_fee_status,serial_fee_amount,checkout_expires_at)
     values($1,$2,$8,'Fictional Slice A','01300000101',$3,'Fictional Slice A',$4,'Slice A Capacity',500,$5,'17:00','waiting',$6,$7,20,now()+interval '10 minutes') returning id`,
    [ownerId ? ownerId : `walk-in-pay-${n}`, ownerId, doctor, chamber, tomorrow, 100 + n, feeStatus, `Pay Fixture ${n}`])).id; };
  const pendingAppt = await mkAppointment(1, 'pending', patient);
  await asRole('service_role');
  await assert.rejects(db.query("select public.settle_serial_fee($1,'SLICE-A-MISMATCH',19,'BDT')", [pendingAppt]), /do not match/);
  await db.query("select public.settle_serial_fee($1,'SLICE-A-PAY-1',20,'BDT')", [pendingAppt]);
  await db.query("select public.settle_serial_fee($1,'SLICE-A-PAY-2',20,'BDT')", [pendingAppt]); // duplicate payment
  await db.query("select public.settle_serial_fee($1,'SLICE-A-PAY-2',20,'BDT')", [pendingAppt]); // idempotent retry
  const freeAppt = await mkAppointment(2, 'free', patient);
  await asRole('service_role');
  await db.query("select public.settle_serial_fee($1,'SLICE-A-PAY-3',20,'BDT')", [freeAppt]); // risky: free booking paid
  const orphanAppt = await mkAppointment(3, 'pending', null);
  await asRole('service_role');
  await db.query("select public.settle_serial_fee($1,'SLICE-A-PAY-4',20,'BDT')", [orphanAppt]); // no booking account
  await asRole('postgres');
  const receipts = (await db.query('select provider_id,disposition from private.gateway_receipts where provider_id like $1 order by provider_id', ['SLICE-A-%'])).rows;
  assert.deepEqual(receipts.map(r => [r.provider_id, r.disposition]), [
    ['SLICE-A-PAY-1', 'settled'],
    ['SLICE-A-PAY-2', 'duplicate_credit'],
    ['SLICE-A-PAY-3', 'duplicate_credit'],
    ['SLICE-A-PAY-4', 'review_no_booking_account'],
  ], 'every confirmed receipt stored with a disposition; mismatch stored nothing');
  assert.equal((await scalar('select credit_balance from private.booking_accounts where profile_id=$1', [patient])).credit_balance, 40, 'duplicate + risky payments credited once each');
  assert.equal((await scalar('select serial_fee_status from public.appointments where id=$1', [pendingAppt])).serial_fee_status, 'paid');
  assert.equal((await scalar("select count(*)::int n from public.serial_fee_ledger where appointment_id=$1 and event like 'duplicate_payment_credit%'", [pendingAppt])).n, 1);

  console.log('PASS: slice A audit — view write denial, hospital creation/contact isolation, admin-ops wrong-user refusal, rejected-doctor reapply with freed BMDC, total daily capacity + ahead-based ETA, overnight booking/walk-in/expiry, and stored-then-credited gateway receipts.');
}
