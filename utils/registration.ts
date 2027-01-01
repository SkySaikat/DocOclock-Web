export interface HospitalRegistrationInput {
  hospitalName: string; address: string; district: string; contactName: string;
  contactEmail: string; contactPhone: string; tradeLicenceRef: string; message: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Normalise a Bangladesh mobile to 01XXXXXXXXX, or return null. */
export function normalizeBdMobile(raw: string): string | null {
  const digits = (raw || '').replace(/[^0-9]/g, '');
  const local = digits.startsWith('880') ? digits.slice(2) : digits;
  return /^01[3-9][0-9]{8}$/.test(local) ? local : null;
}

/** Client-side mirror of submit_hospital_registration validation. Returns an error message or null. */
export function validateHospitalRegistration(input: HospitalRegistrationInput): string | null {
  if (input.hospitalName.trim().length < 2 || input.hospitalName.trim().length > 160) return 'Enter the hospital name (2–160 characters).';
  if (input.address.trim().length < 5 || input.address.trim().length > 300) return 'Enter the full hospital address.';
  if (input.contactName.trim().length < 2 || input.contactName.trim().length > 120) return 'Enter the contact person’s name.';
  if (!EMAIL.test(input.contactEmail.trim()) || input.contactEmail.trim().length > 254) return 'Enter a valid contact email.';
  if (!normalizeBdMobile(input.contactPhone)) return 'Enter a valid Bangladesh mobile number (01XXXXXXXXX).';
  if (input.message.length > 1000) return 'Message must be 1000 characters or fewer.';
  return null;
}
