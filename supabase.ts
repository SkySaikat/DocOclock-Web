import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
    if (import.meta.env.DEV) {
        console.warn('Supabase credentials missing. Check .env.local');
    }
}

export const supabase = createClient(supabaseUrl || '', supabaseAnonKey || '', { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: (_url, params) => Boolean(params.code || params.refresh_token) }, global: { fetch: async (input, init) => {
    const response=await fetch(input, { ...init, signal: init?.signal || AbortSignal.timeout(15000) });
    const url=String(input instanceof Request ? input.url : input);
    const method=(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if(response.ok && ['POST','PATCH','DELETE'].includes(method) && /\/rest\/v1\/(?:appointments|queue_sessions|rpc\/(?:register_walk_in|register_phone_booking|book_appointment|cancel_appointment|reschedule_appointment|transition_appointment|set_appointment_payment|save_prescription|complete_without_prescription|prioritize_appointment|cancel_chamber_session))(?:[/?]|$)/.test(url)) window.dispatchEvent(new Event('dococlock-data-changed'));
    return response;
  } } });
