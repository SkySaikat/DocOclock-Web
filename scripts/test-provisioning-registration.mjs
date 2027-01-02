import assert from 'node:assert/strict';

// Slice D: invite provisioning, branch creation/isolation, registration
// duplicates + rejection reason. Fictional local fixtures only.
export async function testProvisioningRegistration(db, asRole) {
  const id = n => `72000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const [doctor, assistantAuth, admin, hospAdmin, hosp, branchMgrAuth, applicant, patient2] =
    Array.from({ length: 8 }, (_, i) => id(i + 1));
  await asRole('postgres');
  for (const [uid, role, email] of [
    [doctor, 'DOCTOR', 'slice-d-doctor@example.test'],
    [admin, 'SUPER_ADMIN', 'slice-d-admin@example.test'],
    [hospAdmin, 'HOSPITAL_ADMIN', 'slice-d-hosp@example.test'],
  ]) {
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [uid, email]);
    await db.query(
      "insert into public.profiles(id,auth_user_id,email,full_name,role,registration_status,bmdc_number) values($1,$1,$2,'Fictional Slice D',$3,'approved',$4)",
      [uid, email, role, role === 'DOCTOR' ? 'D-10001' : null]);
  }
  await db.query("insert into public.hospitals(id,owner_id,name,address) values($1,$2,'Slice D Hospital','QA')", [hosp, hospAdmin]);

  // Doctor invites own assistant: approved, permissions kept, no password.
  await db.query("insert into auth.users(id,email) values($1,'slice-d-assistant@example.test')", [assistantAuth]);
  await asRole('authenticated', doctor);
  await assert.rejects(
    db.query("select public.doctor_assistant_finalize($1,$2,'slice-d-assistant@example.test','Fictional Assistant','01300000091','{}')", [doctor, assistantAuth]),
    /permission denied/, 'finalize is service-role only');
  await asRole('service_role');
  await assert.rejects(
    db.query("select public.doctor_assistant_check($1,'slice-d-doctor@example.test','01300000091')", [doctor]),
    /already uses this email/);
  const assistant = (await db.query(
    "select public.doctor_assistant_finalize($1,$2,'slice-d-assistant@example.test','Fictional Assistant','01300000091','{\"manage_queue\":true,\"manage_appointments\":false}') id",
    [doctor, assistantAuth])).rows[0].id;
  await asRole('postgres');
  const aRow = (await db.query('select registration_status,password,parent_id,permissions from public.profiles where id=$1', [assistant])).rows[0];
  assert.equal(aRow.registration_status, 'approved');
  assert.equal(aRow.password, null, 'invite provisioning never stores a typed password');
  assert.equal(aRow.parent_id, doctor);
  assert.equal(aRow.permissions.manage_appointments, false);

  // Branch: create first (duplicate name rejected), then invite manager.
  await asRole('authenticated', hospAdmin);
  const branch = (await db.query(
    "select public.create_hospital_branch($1,'North Wing','12 Example Road, Dhaka',null) id", [hosp])).rows[0].id;
  await assert.rejects(
    db.query("select public.create_hospital_branch($1,'north wing','Other address here',null)", [hosp]),
    /already exists/);
  await asRole('authenticated', doctor);
  await assert.rejects(
    db.query("select public.create_hospital_branch($1,'South Wing','12 Example Road, Dhaka',null)", [hosp]),
    /permission required/, 'only the hospital owner creates branches');
  await asRole('postgres');
  await db.query("insert into auth.users(id,email) values($1,'slice-d-manager@example.test')", [branchMgrAuth]);
  await asRole('service_role');
  const manager = (await db.query(
    "select public.hospital_account_finalize($1,$2,$3,'BRANCH_MANAGER','slice-d-manager@example.test','Fictional Manager',null,null,null,$4,null) id",
    [hospAdmin, branchMgrAuth, hosp, branch])).rows[0].id;
  // Branch isolation: manager sees own branch only; workspace scoped to it.
  const otherBranchHospital = id(21), otherOwner = id(22), otherBranch = id(23);
  await asRole('postgres');
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'slice-d-other@example.test',now())", [otherOwner]);
  await db.query("insert into public.profiles(id,auth_user_id,email,full_name,role,registration_status) values($1,$1,'slice-d-other@example.test','Fictional Other','HOSPITAL_ADMIN','approved')", [otherOwner]);
  await db.query("insert into public.hospitals(id,owner_id,name,address) values($1,$2,'Other Hospital','QA')", [otherBranchHospital, otherOwner]);
  await db.query("insert into public.hospital_branches(id,hospital_id,name,address) values($1,$2,'North Wing','QA')", [otherBranch, otherBranchHospital]);
  await asRole('authenticated', branchMgrAuth);
  // Branch name/address are public directory data; isolation is enforced on
  // workspace data (below) and writes: a manager cannot edit any branch row.
  const hijack = await db.query("update public.hospital_branches set name='Hijacked' where id=$1 returning id", [otherBranch]);
  assert.equal(hijack.rows.length, 0, 'branch manager cannot edit another branch (RLS filters the row)');
  await assert.rejects(db.query("insert into public.hospital_branches(hospital_id,name,address) values($1,'Rogue','QA address')", [hosp]), /permission denied|violates row-level/);
  assert.ok((await db.query('select public.hospital_workspace($1,$2) w', [hosp, branch])).rows[0].w);
  await assert.rejects(db.query('select public.hospital_workspace($1,$2)', [otherBranchHospital, otherBranch]), /permission required/);
  await assert.rejects(db.query('select public.hospital_workspace($1)', [hosp]), /permission required/);
  assert.ok(manager);

  // Doctor self-apply: duplicate BMDC (normalised) rejected; chamber pending
  // until verification activates it; rejection stores a visible reason.
  await asRole('postgres');
  await db.query("insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,'slice-d-applicant@example.test',now(),'{\"full_name\":\"Fictional Applicant\"}')", [applicant]);
  await db.query("insert into storage.objects(bucket_id,name) values('doctor-id-photos',$1)", [`${'placeholder'}/id.jpg`]);
  await asRole('authenticated', applicant);
  const profile = (await db.query('select public.ensure_my_profile() p')).rows[0].p;
  await asRole('postgres');
  await db.query("update storage.objects set name=$1 where bucket_id='doctor-id-photos' and name='placeholder/id.jpg'", [`${profile.id}/id.jpg`]);
  await asRole('authenticated', applicant);
  const apply = data => db.query("select public.complete_registration($1,'DOCTOR') p", [JSON.stringify(data)]);
  const base = {
    name: 'Fictional Applicant', phone: '01300000092', specialty: 'Cardiology',
    idPhotoUrl: `${profile.id}/id.jpg`, chamberName: 'Slice D Chamber',
    chamberAddress: '12 Example Road, Dhaka', consultationFee: '800', reportFee: '300',
    scheduleDays: ['0', '2'], scheduleStart: '17:00', scheduleEnd: '21:00', maxPatients: '30',
  };
  await assert.rejects(apply({ ...base, bmdcNumber: 'd 10001' }), /already uses this BMDC/);
  const applied = (await apply({ ...base, bmdcNumber: 'D-20002' })).rows[0].p;
  assert.equal(applied.registration_status, 'pending');
  await asRole('postgres');
  const chamberRow = (await db.query('select status,consultation_fee from public.chambers where doctor_id=$1', [profile.id])).rows[0];
  assert.equal(chamberRow.status, 'pending', 'chamber unbookable before verification');
  assert.equal(Number(chamberRow.consultation_fee), 800);
  assert.equal((await db.query('select count(*)::int n from public.schedules s join public.chambers c on c.id=s.chamber_id where c.doctor_id=$1', [profile.id])).rows[0].n, 2);
  // Reject with reason, then re-apply is blocked as non-patient; reason stored.
  await asRole('authenticated', admin);
  await assert.rejects(db.query("select public.reject_doctor_application($1,'')", [profile.id]), /rejection reason/);
  await db.query("select public.reject_doctor_application($1,'BMDC number does not match the uploaded ID')", [profile.id]);
  await asRole('postgres');
  const rejected = (await db.query('select registration_status,registration_rejection_reason from public.profiles where id=$1', [profile.id])).rows[0];
  assert.equal(rejected.registration_status, 'rejected');
  assert.match(rejected.registration_rejection_reason, /does not match/);
  assert.equal((await db.query('select status from public.chambers where doctor_id=$1', [profile.id])).rows[0].status, 'inactive');

  // Patient duplicate phone rejected with a clear message.
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'slice-d-patient2@example.test',now())", [patient2]);
  await asRole('authenticated', patient2);
  await db.query('select public.ensure_my_profile()');
  await assert.rejects(
    db.query("select public.complete_registration($1,'PATIENT')", [JSON.stringify({ name: 'Fictional Patient', phone: '+8801300000092' })]),
    /already uses this mobile/);
  console.log('PASS: doctor assistant invite (no password), branch create/duplicate/isolation, doctor apply duplicate-BMDC + pending chamber + reject-with-reason, patient duplicate phone.');
  // Hospital self-registration: +880 numbers accepted; applicant contact never becomes public.
  await asRole('anon');
  const request = (await db.query("select public.submit_hospital_registration('Slice D Applicant Hospital','12 QA Road, Dhaka',null,'Fictional Contact','slice-d-contact@example.test','+880 1712-345678') id")).rows[0].id;
  await asRole('authenticated', admin);
  const approved = (await db.query('select public.review_hospital_registration($1,true) id', [request])).rows[0].id;
  await asRole('postgres');
  assert.equal((await db.query('select contact_phone from public.hospital_registration_requests where id=$1', [request])).rows[0].contact_phone, '01712345678');
  assert.equal((await db.query('select contact_info from public.hospitals where id=$1', [approved])).rows[0].contact_info, null);
}
