import { supabase } from '../supabase';

// Staff provisioning and admin password reset run server-side through the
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

export async function createAssistantAccount(input: {
  name: string;
  phone: string;
  password: string;
  permissions: { manage_queue: boolean; manage_appointments: boolean };
}) {
  if (input.password.length < 12) throw new Error('Password must be at least 12 characters.');
  return invokeStaffAccount({ action: 'create_assistant', ...input });
}

export async function resetUserPasswordViaServer(targetId: string, password: string) {
  if (password.length < 12) throw new Error('Password must be at least 12 characters.');
  return invokeStaffAccount({ action: 'reset_password', targetId, password });
}
