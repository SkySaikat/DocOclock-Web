// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';

afterEach(() => cleanup());

vi.mock('../storage', () => ({
  DoctorStorage: { get: () => ({ id: 'doc-1', name: 'QA Doctor', phone: '', degrees: 'MBBS', specialty: 'General', bmdcNumber: 'QA' }) },
  savePrescriptionToSupabase: vi.fn(async () => {}),
  fetchMedicineCatalog: vi.fn(async () => []),
  fetchDoctorChambers: vi.fn(async () => []),
}));
vi.mock('../components/ToastProvider', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../components/doctor/prescriptions/DoctorPrescriptionList', () => ({
  DoctorPrescriptionList: () => <div>list</div>,
}));

import { PrescriptionEditor } from '../views/doctor/PrescriptionEditor';

const patient = { id: 'p1', name: 'First Patient', age: 30, gender: 'Male', phone: '01', appointmentId: 'appt-1', hospitalId: 'h1' };

describe('finding 5: bound patient name is locked and cleared with the binding', () => {
  it('name field is read-only while bound to an appointment', () => {
    const view = render(<PrescriptionEditor initialPatient={patient} onClearInitial={() => {}} />);
    const input = view.getByPlaceholderText('Enter patient name') as HTMLInputElement;
    expect(input.value).toBe('First Patient');
    expect(input.readOnly).toBe(true);
    fireEvent.change(input, { target: { value: 'Second Patient' } });
    expect(input.value).toBe('First Patient');
  });

  it('clearing the bound patient empties the name instead of keeping it stale', () => {
    const view = render(<PrescriptionEditor initialPatient={patient} onClearInitial={() => {}} />);
    const input = view.getByPlaceholderText('Enter patient name') as HTMLInputElement;
    expect(input.value).toBe('First Patient');
    view.rerender(<PrescriptionEditor initialPatient={null} onClearInitial={() => {}} />);
    expect((view.getByPlaceholderText('Enter patient name') as HTMLInputElement).value).toBe('');
  });
});
