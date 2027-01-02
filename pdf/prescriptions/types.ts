export interface PrescriptionData {
  doctorName: string;
  doctorDegrees: string;
  doctorSpecialty: string;
  doctorBmdc: string;
  doctorPhone?: string;
  hospitalName?: string;
  hospitalAddress?: string;
  patientName: string;
  patientAge: string;
  patientGender: string;
  date: string;
  diagnosis?: string;
  clinicalFindings?: string;
  testsRecommended?: string;
  medicines: {
    name: string;
    strength?: string;
    route?: string;
    dosage: string;
    duration: string;
    instructions?: string;
  }[];
  advice?: string;
  followUpDate?: string;
}

export type PrescriptionTemplate = 'classic' | 'modern' | 'minimal';
