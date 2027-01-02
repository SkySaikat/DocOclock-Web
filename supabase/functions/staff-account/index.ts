import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.97.0';

// Server-side admin password reset. (Assistant provisioning is invite-based
// via hospital-account; the old create_assistant action is retired below.)
// Passwords are set only through Supabase Auth here; the browser never
// hashes or writes password material (profiles.password writes are revoked
// in migration 202701010003). Existing identities are never reassigned.
const url = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const origins = (Deno.env.get('ALLOWED_ORIGINS') || 'https://dococlock.netlify.app,http://localhost:3000').split(',');

Deno.serve(async req => {
  const origin = req.headers.get('origin') || '';
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin', 'Access-Control-Allow-Origin': origins.includes(origin) ? origin : origins[0], 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info', 'Access-Control-Allow-Methods': 'POST,OPTIONS' };
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (origin && !origins.includes(origin)) return reply({ error: 'Origin not allowed' }, 403);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  try {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return reply({ error: 'Sign in to manage staff accounts.' }, 401);
    const raw = await req.text();
    if (raw.length > 8000) return reply({ error: 'Request too large' }, 413);
    const input = JSON.parse(raw);
    const action = String(input.action || '');
    // Retired (PR1 audit finding 20): assistants are now invite-provisioned via
    // hospital-account (invitee sets their own password). This password-setting
    // create_assistant path had no caller and must not be revived.
    if (action === 'create_assistant') return reply({ error: 'This endpoint action is retired. Invite the assistant instead.' }, 410);
    const password = String(input.password || '');
    if (password.length < 12 || password.length > 128) {
      return reply({ error: 'Enter a password of 12–128 characters.' }, 400);
    }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('staff-account:' + user.id));
    const key = Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, '0')).join('');
    const { data: allowed, error: rateError } = await admin.rpc('consume_auth_attempt', { p_key: key, p_limit: 10, p_window_seconds: 600 });
    if (rateError || !allowed) return reply({ error: 'Too many account requests. Try again in 10 minutes.' }, 429);

    if (action === 'reset_password') {
      const targetId = String(input.targetId || '');
      if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(targetId)) return reply({ error: 'Account unavailable.' }, 400);
      const { data: actor } = await admin.from('profiles').select('id,role,registration_status').eq('auth_user_id', user.id).maybeSingle();
      if (!actor || actor.role !== 'SUPER_ADMIN' || actor.registration_status !== 'approved') {
        return reply({ error: 'Super admin permission required.' }, 403);
      }
      const { data: target } = await admin.from('profiles').select('id,email,auth_user_id,full_name').eq('id', targetId).maybeSingle();
      if (!target) return reply({ error: 'Account unavailable.' }, 404);
      if (target.id === actor.id) return reply({ error: 'Use account recovery for your own password.' }, 400);

      let authId: string | null = target.auth_user_id;
      let createdAuthId: string | null = null;
      if (authId) {
        const { error: updateError } = await admin.auth.admin.updateUserById(authId, { password });
        if (updateError) return reply({ error: 'Password reset failed. Please retry.' }, 502);
      } else {
        // Legacy account that never migrated to Supabase Auth: create the
        // identity with the exact email auth-bridge will sign in with.
        const email = target.email || `${target.id}@accounts.dococlock.invalid`;
        const { data: created, error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: target.full_name } });
        if (createError || !created.user) {
          return reply({ error: 'Password reset failed: an Auth identity already exists for this email but is not linked. Resolve the link before retrying.' }, 409);
        }
        authId = created.user.id;
        createdAuthId = created.user.id;
      }
      const { error: finalizeError } = await admin.rpc('password_reset_finalize', {
        p_actor: user.id, p_target: target.id, p_auth: createdAuthId,
      });
      if (finalizeError) {
        if (createdAuthId) {
          const { error: cleanupError } = await admin.auth.admin.deleteUser(createdAuthId);
          if (cleanupError) console.error('Password reset cleanup required', createdAuthId);
        }
        return reply({ error: finalizeError.message }, 400);
      }
      return reply({ success: true });
    }

    return reply({ error: 'Unsupported action' }, 400);
  } catch {
    return reply({ error: 'Account setup could not complete. Check the details and retry.' }, 400);
  }
});
