// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';

const server = vi.hoisted(() => ({ profile: null as any }));
vi.mock('../supabase', () => ({
  supabase: {
    auth: { getUser: vi.fn(async () => ({ data: { user: server.profile ? { id: 'auth-1' } : null }, error: null })) },
    rpc: vi.fn(async () => ({ data: server.profile, error: null })),
  },
}));
vi.mock('../AuthContext', () => ({
  useAuth: () => ({
    loading: false,
    profile: server.profile ? { id: 'p1', role: server.profile.role } : null,
    userRole: server.profile?.role,
  }),
}));
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import { UserRole } from '../types';

describe('ProtectedRoute server role guard', () => {
  it('renders children when the server role matches', async () => {
    server.profile = { role: 'DOCTOR', registration_status: 'approved' };
    const view = render(
      <ProtectedRoute expectedRole={UserRole.DOCTOR}><p>Doctor only</p></ProtectedRoute>,
    );
    await waitFor(() => expect(view.getByText('Doctor only')).toBeTruthy());
    view.unmount();
  });

  it('denies a wrong role and redirects to their own dashboard with a message', async () => {
    server.profile = { role: 'PATIENT', registration_status: 'approved' };
    const onRedirect = vi.fn();
    const view = render(
      <ProtectedRoute expectedRole={UserRole.SUPER_ADMIN} onRedirect={onRedirect}><p>Admin only</p></ProtectedRoute>,
    );
    await waitFor(() => expect(onRedirect).toHaveBeenCalledTimes(1));
    expect(onRedirect).toHaveBeenCalledWith('/patient/home', expect.stringMatching(/own dashboard/));
    expect(view.queryByText('Admin only')).toBeNull();
    expect(view.getByRole('alert').textContent).toMatch(/different account type/);
    view.unmount();
  });

  it('denies an unapproved server profile even with the right role', async () => {
    server.profile = { role: 'DOCTOR', registration_status: 'pending' };
    const onRedirect = vi.fn();
    const view = render(
      <ProtectedRoute expectedRole={UserRole.DOCTOR} onRedirect={onRedirect}><p>Doctor only</p></ProtectedRoute>,
    );
    await waitFor(() => expect(onRedirect).toHaveBeenCalledWith('/login', expect.stringMatching(/awaiting approval/)));
    expect(view.queryByText('Doctor only')).toBeNull();
    view.unmount();
  });
});
