export interface HospitalRegistrationInput {
  hospitalName: string;
  address: string;
  district: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  tradeLicenceRef: string;
  message: string;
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
  if (input.hospitalName.trim().length < 2 || input.hospitalName.trim().length > 160)
    return 'Enter the hospital name (2–160 characters).';
  if (input.address.trim().length < 5 || input.address.trim().length > 300)
    return 'Enter the full hospital address.';
  if (input.contactName.trim().length < 2 || input.contactName.trim().length > 120)
    return 'Enter the contact person’s name.';
  if (!EMAIL.test(input.contactEmail.trim()) || input.contactEmail.trim().length > 254)
    return 'Enter a valid contact email.';
  if (!normalizeBdMobile(input.contactPhone))
    return 'Enter a valid Bangladesh mobile number (01XXXXXXXXX).';
  if (input.message.length > 1000) return 'Message must be 1000 characters or fewer.';
  return null;
}

/** Normalise a BMDC number for duplicate comparison: A-12345, a 12345 -> A12345. */
export function normalizeBmdc(raw: string): string {
  return (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizeEmail(raw: string): string {
  return (raw || '').trim().toLowerCase();
}

export interface DoctorApplicationInput {
  name: string;
  email: string;
  phone: string;
  bmdcNumber: string;
  specialty: string;
  degrees?: string;
  idPhotoUrl: string;
  chamberName?: string;
  chamberAddress?: string;
  consultationFee?: string;
  reportFee?: string;
  scheduleDays?: string[];
  scheduleStart?: string;
  scheduleEnd?: string;
  maxPatients?: string;
}

/** Client mirror of complete_registration (DOCTOR). Returns an error or null. */
export function validateDoctorApplication(input: DoctorApplicationInput): string | null {
  if (input.name.trim().length < 2 || input.name.trim().length > 120)
    return 'Enter your full name.';
  if (!EMAIL.test(normalizeEmail(input.email))) return 'Enter a valid email.';
  if (input.phone.trim() && !normalizeBdMobile(input.phone))
    return 'Enter a valid Bangladesh mobile number (01XXXXXXXXX).';
  if (normalizeBmdc(input.bmdcNumber).length < 3) return 'Enter a valid BMDC registration number.';
  if (!input.specialty.trim()) return 'Choose your primary specialty.';
  if (!input.idPhotoUrl) return 'Upload your BMDC card / government ID photo.';
  if ((input.chamberName || '').trim()) {
    if ((input.chamberAddress || '').trim().length < 5) return 'Enter the chamber address.';
    const fee = Number(input.consultationFee);
    if (!input.consultationFee || !Number.isFinite(fee) || fee < 0 || fee > 100000)
      return 'Enter a valid consultation fee (0–100000 BDT).';
    const report = input.reportFee ? Number(input.reportFee) : 0;
    if (!Number.isFinite(report) || report < 0 || report > 100000)
      return 'Enter a valid report / follow-up fee (0–100000 BDT).';
    if (!input.scheduleDays?.length || input.scheduleDays.some((d) => !/^[0-6]$/.test(d)))
      return 'Choose at least one chamber day.';
    if (
      !/^\d{2}:\d{2}$/.test(input.scheduleStart || '') ||
      !/^\d{2}:\d{2}$/.test(input.scheduleEnd || '') ||
      (input.scheduleEnd || '') === (input.scheduleStart || '')
    )
      return 'Enter a valid chamber schedule (start and end must differ; overnight sessions may end after midnight).';
    const max = input.maxPatients ? Number(input.maxPatients) : 30;
    if (!Number.isInteger(max) || max < 1 || max > 200) return 'Daily patient limit must be 1–200.';
  }
  return null;
}

export interface PatientRegistrationInput {
  name: string;
  email: string;
  phone: string;
  age?: string;
}

/** Client mirror of complete_registration (PATIENT). */
export function validatePatientRegistration(input: PatientRegistrationInput): string | null {
  if (input.name.trim().length < 2 || input.name.trim().length > 120)
    return 'Enter your full name.';
  if (!EMAIL.test(normalizeEmail(input.email))) return 'Enter a valid email.';
  if (input.phone.trim() && !normalizeBdMobile(input.phone))
    return 'Enter a valid Bangladesh mobile number (01XXXXXXXXX).';
  if (input.age && (!/^\d{1,3}$/.test(input.age.trim()) || Number(input.age) > 130))
    return 'Enter a valid age.';
  return null;
}

export interface StaffInviteInput {
  name: string;
  email: string;
  phone?: string;
  requirePhone?: boolean;
}

/** Invite-based provisioning: no password is ever typed for another person. */
export function validateStaffInvite(input: StaffInviteInput): string | null {
  if (input.name.trim().length < 2 || input.name.trim().length > 120)
    return 'Enter the full name (2–120 characters).';
  if (!EMAIL.test(normalizeEmail(input.email)))
    return 'Enter a valid email — the set-password invitation is sent there.';
  if ((input.requirePhone || (input.phone || '').trim()) && !normalizeBdMobile(input.phone || '')) {
    return 'Enter a valid Bangladesh mobile number (01XXXXXXXXX).';
  }
  return null;
}

export function validateBranchInput(name: string, address: string): string | null {
  if (name.trim().length < 2 || name.trim().length > 120)
    return 'Enter the branch name (2–120 characters).';
  if (address.trim().length < 5 || address.trim().length > 300)
    return 'Enter the full branch address.';
  return null;
}

/**
 * Duplicate check against already-loaded rows (normalised). The database RPCs
 * re-check under a lock; this only gives instant form feedback.
 */
export function findDuplicate<
  T extends { email?: string | null; phone?: string | null; bmdc_number?: string | null },
>(
  rows: T[],
  candidate: { email?: string; phone?: string; bmdcNumber?: string },
): 'email' | 'phone' | 'bmdc' | null {
  const email = candidate.email ? normalizeEmail(candidate.email) : '';
  const phone = candidate.phone ? normalizeBdMobile(candidate.phone) : null;
  const bmdc = candidate.bmdcNumber ? normalizeBmdc(candidate.bmdcNumber) : '';
  if (email && rows.some((r) => r.email && normalizeEmail(r.email) === email)) return 'email';
  if (phone && rows.some((r) => r.phone && normalizeBdMobile(r.phone) === phone)) return 'phone';
  if (bmdc && rows.some((r) => r.bmdc_number && normalizeBmdc(r.bmdc_number) === bmdc))
    return 'bmdc';
  return null;
}

export type RegistrationStatusValue = 'pending' | 'approved' | 'rejected' | 'suspended';

/** Distinct sign-in message per non-approved status (never one lumped text). */
export function registrationStatusMessage(
  status: string | null | undefined,
  rejectionReason?: string | null,
): string {
  switch (status) {
    case 'pending':
      return 'Your account is awaiting approval. You can sign in once it is approved — for doctors, after BMDC verification; for hospital-created assistants, after your doctor approves.';
    case 'rejected':
      return rejectionReason
        ? `Your application was not approved: ${rejectionReason} Correct the issue and re-apply with the same email from the doctor application page.`
        : 'Your application was not approved. You may correct your details and re-apply with the same email from the doctor application page.';
    case 'suspended':
      return 'Your account has been suspended and access is revoked. Contact your hospital administrator or platform support.';
    default:
      return 'Your account is not active. Contact support.';
  }
}
