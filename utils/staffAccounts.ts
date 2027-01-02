import { supabase } from '../supabase';

// Admin password reset runs server-side through the
// staff-account Edge Function (Supabase Auth). The browser never hashes or
// writes password material.
async function invokeStaffAccount(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('staff-account', { body });
  if (error || !data?.success) {
    let message = data?.error;
    if (!message && error?.context instanceof Response) {
      try { message = (await error.context.json()).error; } catch { /* keep fallback */ }
    }
    throw new Error(message || 'Account request failed. Check your connection and retry.');
  }
  return data;
}

/**
 * @deprecated Retired (PR1 audit finding 20): assistants are invite-provisioned
 * via inviteDoctorAssistant (utils/hospitalAccounts.ts) and set their own
 * password. This password-setting path had no caller; it now always throws so
 * it cannot be revived by accident. Owner: delete this export (see
 * dead-code-owner-deletions.md).
 */
export async function createAssistantAccount(_input: {
  name: string;
  phone: string;
  password: string;
  permissions: { manage_queue: boolean; manage_appointments: boolean };
}): Promise<never> {
  throw new Error('createAssistantAccount is retired. Invite the assistant instead.');
}

export async function resetUserPasswordViaServer(targetId: string, password: string) {
  if (password.length < 12) throw new Error('Password must be at least 12 characters.');
  return invokeStaffAccount({ action: 'reset_password', targetId, password });
}
