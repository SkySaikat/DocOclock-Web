import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
    if (import.meta.env.DEV) {
        console.warn('Supabase credentials missing. Check .env.local');
    }
}

// Some older recovery emails redirect to Site URL with a recovery fragment.
if (typeof window !== 'undefined' && window.location.pathname === '/' && new URLSearchParams(window.location.hash.slice(1)).get('type') === 'recovery') {
    window.history.replaceState(null, '', '/reset-password' + window.location.search + window.location.hash);
}

const isResetPage = typeof window !== 'undefined' && window.location.pathname.replace(/\/$/, '') === '/reset-password';

// Keep recovery credentials out of the application's signed-in session. Only the
// PKCE verifier must survive opening the email in another tab in this browser.
const recoveryMemory = new Map<string, string>();
let recoveryClient: ReturnType<typeof createClient> | undefined;
export function getRecoveryAuth() {
    recoveryClient ??= createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
            flowType: 'pkce',
            detectSessionInUrl: false,
            autoRefreshToken: false,
            storageKey: 'dococlock-recovery-' + new URL(supabaseUrl).hostname,
            storage: {
                getItem: key => key.endsWith('-code-verifier') ? localStorage.getItem(key) : recoveryMemory.get(key) ?? null,
                setItem: (key, value) => { if (key.endsWith('-code-verifier')) localStorage.setItem(key, value); else recoveryMemory.set(key, value); },
                removeItem: key => { if (key.endsWith('-code-verifier')) localStorage.removeItem(key); else recoveryMemory.delete(key); },
            },
        },
    });
    return recoveryClient.auth;
}

export const supabase = createClient(supabaseUrl || '', supabaseAnonKey || '', { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: isResetPage ? false : (_url, params) => Boolean(params.refresh_token) }, global: { fetch: async (input, init) => {
    const response=await fetch(input, { ...init, signal: init?.signal || AbortSignal.timeout(15000) });
    const url=String(input instanceof Request ? input.url : input);
    const method=(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if(response.ok && ['POST','PATCH','DELETE'].includes(method) && /\/rest\/v1\/(?:appointments|queue_sessions|rpc\/(?:register_walk_in|register_phone_booking|book_appointment|cancel_appointment|reschedule_appointment|transition_appointment|set_appointment_payment|save_prescription|complete_without_prescription|prioritize_appointment|assign_reserved_slot|cancel_chamber_session))(?:[/?]|$)/.test(url)) window.dispatchEvent(new Event('dococlock-data-changed'));
    return response;
  } } });
