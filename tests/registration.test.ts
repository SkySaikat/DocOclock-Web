import { describe, expect, it } from 'vitest';
import { normalizeBdMobile, validateHospitalRegistration } from '../utils/registration';

const valid = {
  hospitalName: 'Example General Hospital', address: '12 Example Road, Dhaka',
  district: 'Dhaka', contactName: 'Ayesha Rahman', contactEmail: 'admin@example.com',
  contactPhone: '01712345678', tradeLicenceRef: '', message: '',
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
    expect(validateHospitalRegistration({ ...valid, contactEmail: 'not-an-email' })).toMatch(/email/i);
    expect(validateHospitalRegistration({ ...valid, contactPhone: '01212345678' })).toMatch(/mobile/i);
    expect(validateHospitalRegistration({ ...valid, contactPhone: '12345' })).toMatch(/mobile/i);
  });
  it('normalises +880 mobiles', () => {
    expect(normalizeBdMobile('+8801712345678')).toBe('01712345678');
    expect(normalizeBdMobile('8801712345678')).toBe('01712345678');
    expect(normalizeBdMobile('01712-345678')).toBe('01712345678');
    expect(normalizeBdMobile('0212345678')).toBeNull();
  });
});
