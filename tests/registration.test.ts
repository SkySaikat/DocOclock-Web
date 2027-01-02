import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeBdMobile, validateHospitalRegistration } from '../utils/registration';

const valid = {
  hospitalName: 'Example General Hospital',
  address: '12 Example Road, Dhaka',
  district: 'Dhaka',
  contactName: 'Ayesha Rahman',
  contactEmail: 'admin@example.com',
  contactPhone: '01712345678',
  tradeLicenceRef: '',
  message: '',
};

describe('hospital registration validation', () => {
  it('accepts a complete request', () => {
    expect(validateHospitalRegistration(valid)).toBeNull();
  });
  it('rejects missing hospital name and address', () => {
    expect(validateHospitalRegistration({ ...valid, hospitalName: ' ' })).toMatch(/hospital name/i);
    expect(validateHospitalRegistration({ ...valid, address: 'Dhk' })).toMatch(/address/i);
  });
  it('rejects invalid email and mobile', () => {
    expect(validateHospitalRegistration({ ...valid, contactEmail: 'not-an-email' })).toMatch(
      /email/i,
    );
    expect(validateHospitalRegistration({ ...valid, contactPhone: '01212345678' })).toMatch(
      /mobile/i,
    );
    expect(validateHospitalRegistration({ ...valid, contactPhone: '12345' })).toMatch(/mobile/i);
  });
  it('normalises +880 mobiles', () => {
    expect(normalizeBdMobile('+8801712345678')).toBe('01712345678');
    expect(normalizeBdMobile('8801712345678')).toBe('01712345678');
    expect(normalizeBdMobile('01712-345678')).toBe('01712345678');
    expect(normalizeBdMobile('0212345678')).toBeNull();
  });
});

import {
  normalizeBmdc,
  validateDoctorApplication,
  validatePatientRegistration,
  validateStaffInvite,
  validateBranchInput,
  findDuplicate,
  registrationStatusMessage,
} from '../utils/registration';

const doctor = {
  name: 'Ayesha Rahman',
  email: 'ayesha@example.com',
  phone: '01712345678',
  bmdcNumber: 'A-12345',
  specialty: 'Cardiology',
  idPhotoUrl: 'uid/id.jpg',
  chamberName: 'Example Centre',
  chamberAddress: '12 Example Road, Dhaka',
  consultationFee: '800',
  reportFee: '300',
  scheduleDays: ['0', '2'],
  scheduleStart: '17:00',
  scheduleEnd: '21:00',
  maxPatients: '30',
};

describe('doctor application validation', () => {
  it('accepts a complete application with chamber, schedule and fees', () => {
    expect(validateDoctorApplication(doctor)).toBeNull();
    expect(validateDoctorApplication({ ...doctor, chamberName: '' })).toBeNull();
  });
  it('rejects missing BMDC, specialty and ID photo', () => {
    expect(validateDoctorApplication({ ...doctor, bmdcNumber: 'A-' })).toMatch(/BMDC/);
    expect(validateDoctorApplication({ ...doctor, specialty: ' ' })).toMatch(/specialty/);
    expect(validateDoctorApplication({ ...doctor, idPhotoUrl: '' })).toMatch(/ID/);
  });
  it('rejects bad chamber fee, days and schedule', () => {
    expect(validateDoctorApplication({ ...doctor, consultationFee: '-5' })).toMatch(/fee/);
    expect(validateDoctorApplication({ ...doctor, scheduleDays: [] })).toMatch(/day/);
    expect(
      validateDoctorApplication({ ...doctor, scheduleStart: '17:00', scheduleEnd: '17:00' }),
    ).toMatch(/schedule/);
    // Overnight chambers (ending after midnight) are valid.
    expect(
      validateDoctorApplication({ ...doctor, scheduleStart: '20:00', scheduleEnd: '02:00' }),
    ).toBeNull();
    expect(validateDoctorApplication({ ...doctor, maxPatients: '0' })).toMatch(/limit/);
  });
  it('normalises BMDC for duplicate comparison', () => {
    expect(normalizeBmdc('a-12345')).toBe(normalizeBmdc('A 12345'));
  });
});

describe('patient / staff / branch validation', () => {
  it('validates patient registration', () => {
    expect(
      validatePatientRegistration({
        name: 'Rahim Uddin',
        email: 'r@example.com',
        phone: '+8801712345678',
      }),
    ).toBeNull();
    expect(validatePatientRegistration({ name: 'R', email: 'r@example.com', phone: '' })).toMatch(
      /name/,
    );
    expect(validatePatientRegistration({ name: 'Rahim Uddin', email: 'nope', phone: '' })).toMatch(
      /email/,
    );
  });
  it('staff invite needs email and (for assistants) a mobile, never a password', () => {
    expect(
      validateStaffInvite({
        name: 'Staff One',
        email: 's@example.com',
        phone: '01712345678',
        requirePhone: true,
      }),
    ).toBeNull();
    expect(
      validateStaffInvite({ name: 'Staff One', email: 's@example.com', requirePhone: true }),
    ).toMatch(/mobile/);
    expect(validateStaffInvite({ name: 'Staff One', email: 'bad' })).toMatch(/invitation/);
  });
  it('validates branch creation', () => {
    expect(validateBranchInput('North Wing', '12 Example Road')).toBeNull();
    expect(validateBranchInput('N', '12 Example Road')).toMatch(/branch name/);
    expect(validateBranchInput('North Wing', 'Dhk')).toMatch(/address/);
  });
});

describe('duplicate detection (normalised)', () => {
  const rows = [{ email: 'Doc@Example.com', phone: '01712345678', bmdc_number: 'A-12345' }];
  it('catches email, phone and BMDC variants', () => {
    expect(findDuplicate(rows, { email: 'doc@example.com' })).toBe('email');
    expect(findDuplicate(rows, { phone: '+8801712345678' })).toBe('phone');
    expect(findDuplicate(rows, { bmdcNumber: 'a 12345' })).toBe('bmdc');
    expect(findDuplicate(rows, { email: 'new@example.com', bmdcNumber: 'B-999' })).toBeNull();
  });
});

describe('registration status messages', () => {
  it('distinguishes pending, rejected (with reason) and suspended', () => {
    expect(registrationStatusMessage('pending')).toMatch(/awaiting approval/);
    expect(registrationStatusMessage('rejected', 'BMDC mismatch')).toMatch(/BMDC mismatch/);
    expect(registrationStatusMessage('rejected')).toMatch(/re-apply/);
    expect(registrationStatusMessage('suspended')).toMatch(/suspended/);
    expect(
      new Set(['pending', 'rejected', 'suspended'].map((s) => registrationStatusMessage(s))).size,
    ).toBe(3);
  });
});

describe('hosting', () => {
  it('serves the app for a full page load of the hospital registration link', () => {
    expect(readFileSync('netlify.toml', 'utf8')).toMatch(
      /from = "\/hospitals\/register"\s+to = "\/app\.html"/,
    );
  });
});
