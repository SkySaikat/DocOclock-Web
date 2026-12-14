import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
    if (import.meta.env.DEV) {
        console.warn('Supabase credentials missing. Check .env.local');
    }
}

export const supabase = createClient(supabaseUrl || '', supabaseAnonKey || '', { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: (_url, params) => Boolean(params.code || params.refresh_token) }, global: { fetch: (input, init) => fetch(input, { ...init, signal: init?.signal || AbortSignal.timeout(15000) }) } });