// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, renderHook } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
}));
vi.mock('../supabase', () => ({
  supabase: {
    auth: { getUser: mocks.getUser, signOut: mocks.signOut, updateUser: mocks.updateUser, onAuthStateChange: mocks.onAuthStateChange },
    rpc: mocks.rpc,
    from: () => {
      const chain: any = {};
      for (const m of ['select', 'eq', 'neq', 'in', 'gte', 'lte', 'order', 'insert', 'update', 'upsert', 'delete', 'limit', 'range'])
        chain[m] = () => chain;
      chain.then = (resolve: any) => resolve({ data: [], error: null, count: 0 });
      return chain;
    },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  },
}));
vi.mock('../storage', () => {
  const store = () => ({ clear: vi.fn(), set: vi.fn(), get: () => null });
  return { PatientStorage: store(), DoctorStorage: store(), AdminStorage: store(), BranchManagerStorage: store(), AssistantStorage: store() };
});
import { AuthProvider, useAuth } from '../AuthContext';
import { useSuperAdminData } from '../hooks/useSuperAdminData';

const doctorProfile = { id: 'doc-1', full_name: 'QA Doctor', role: 'DOCTOR', registration_status: 'approved', image_url: null };
let probe: any;
const Probe = () => { probe = useAuth(); return <p>{probe.profile ? probe.profile.full_name : 'signed-out'}</p>; };

beforeEach(() => { vi.clearAllMocks(); mocks.signOut.mockResolvedValue({ error: null }); });

describe('finding 10: transient refresh failure keeps the doctor signed in', () => {
  it('keeps profile on network error, clears only on server rejection', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'doc-1' } }, error: null });
    mocks.rpc.mockResolvedValue({ data: doctorProfile, error: null });
    const view = render(<AuthProvider><Probe /></AuthProvider>);
    await act(async () => {});
    expect(view.getByText('QA Doctor')).toBeTruthy();

    // Clinic Wi-Fi drop: getUser fails transiently.
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' } });
    await expect(act(async () => { await probe.refreshProfile(); })).rejects.toThrow(/session is kept/);
    expect(view.getByText('QA Doctor')).toBeTruthy();

    // 5xx from ensure_my_profile: still kept.
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'doc-1' } }, error: null });
    mocks.rpc.mockResolvedValue({ data: null, error: { status: 503, message: 'Service unavailable' } });
    await expect(act(async () => { await probe.refreshProfile(); })).rejects.toThrow(/session is kept/);
    expect(view.getByText('QA Doctor')).toBeTruthy();

    // Server actually rejects the session: now sign out.
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { status: 401, message: 'Invalid JWT' } });
    await act(async () => { await probe.refreshProfile(); });
    expect(view.getByText('signed-out')).toBeTruthy();
    view.unmount();
  });
});

describe('rejected doctor re-applies', () => {
  const email = 'qa-doctor@example.test';
  it('keeps the verified session without a profile, then resubmits with the same password', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'doc-1', email } }, error: null });
    mocks.rpc.mockResolvedValue({ data: { ...doctorProfile, registration_status: 'rejected' }, error: null });
    const view = render(<AuthProvider><Probe /></AuthProvider>);
    await act(async () => {});
    expect(view.getByText('signed-out')).toBeTruthy();
    expect(mocks.signOut).not.toHaveBeenCalled();

    mocks.updateUser.mockResolvedValue({ error: { code: 'same_password', message: 'New password should be different' } });
    let outcome: any;
    await act(async () => { outcome = await probe.signup({ email, password: 'fictional-pass-1', name: 'QA' }, 'DOCTOR'); });
    expect(mocks.rpc).toHaveBeenCalledWith('complete_registration', { p_data: { email, name: 'QA' }, p_role: 'DOCTOR' });
    expect(outcome).toEqual({ success: true, error: 'PENDING_APPROVAL' });
    view.unmount();
  });
  it.each([['DOCTOR', 'pending'], ['DOCTOR', 'suspended'], ['ASSISTANT', 'rejected']])('%s %s is still signed out', async (role, registration_status) => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'doc-1', email } }, error: null });
    mocks.rpc.mockResolvedValue({ data: { ...doctorProfile, role, registration_status }, error: null });
    const view = render(<AuthProvider><Probe /></AuthProvider>);
    await act(async () => {});
    expect(mocks.signOut).toHaveBeenCalled();
    view.unmount();
  });
});

describe('finding 11: super-admin chamber review goes through the RPC', () => {
  it('approve calls review_hospital_request and surfaces RPC errors', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    const { result, unmount } = renderHook(() => useSuperAdminData());
    await act(async () => {});
    let outcome: any;
    await act(async () => { outcome = await result.current.approveCustomChamber('req-1'); });
    expect(mocks.rpc).toHaveBeenCalledWith('review_hospital_request', { p_request: 'req-1', p_approve: true });
    expect(outcome).toEqual({ success: true });

    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Request review permission required' } });
    await act(async () => { outcome = await result.current.approveCustomChamber('req-2'); });
    expect(outcome).toEqual({ success: false, error: 'Request review permission required' });

    await act(async () => { outcome = await result.current.rejectCustomChamber('req-3', 'No chamber space'); });
    expect(mocks.rpc).toHaveBeenCalledWith('review_hospital_request', { p_request: 'req-3', p_approve: false, p_note: 'No chamber space' });
    expect(outcome.success).toBe(false);
    unmount();
  });
});
