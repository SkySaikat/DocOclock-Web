/**
 * Non-query parts of the Supabase client surface: rpc(), auth, storage, functions, realtime.
 *
 * Extend the fixtures without touching the engine:
 *   registerRpc('my_fn', (args) => ({ data: ..., error: null }))
 *   registerFunction('my-edge-fn', (body) => ({ data: ..., error: null }))
 */
import { compare } from 'bcryptjs';
import { DEMO_PASSWORD } from '../fixtures/people';
import { table } from './db';
import {IDENTITIES} from '../identities';
export let mockProfileId:string|null=IDENTITIES[(window as any).__DEVMOCK_AS__]?.session.id || null;
const profile=()=>table('profiles').find(p=>p.id===mockProfileId);
const session=()=>profile()?{access_token:'mock-local-only',refresh_token:'mock-local-only',user:{id:mockProfileId,email:profile()?.email}}:null;

export interface RpcResult { data: any; error: { message: string; code: string; details: string | null; hint: string | null } | null }
export type RpcHandler = (args: Record<string, any>) => RpcResult | Promise<RpcResult>;
export type FunctionHandler = (body: any) => { data: any; error: any } | Promise<{ data: any; error: any }>;

const wait = (ms = 20) => new Promise<void>(res => setTimeout(res, ms));
const ok = (data: any): RpcResult => ({ data, error: null });

// ─────────────────────────────────────────────────────────────────────────────
// rpc()
// ─────────────────────────────────────────────────────────────────────────────
const rpcHandlers: Record<string, RpcHandler> = {
  /** Email OTP: any 6-digit code verifies (real OTPs are generated server-side by the send-otp Edge Function). */
  verify_email_otp: args => ok(/^\d{6}$/.test(String(args.p_code ?? ''))),
  check_is_locked: () => ok(false),
  record_login_attempt: () => ok(null),
  /** PostGIS nearest-doctor lookup: deterministic fake distances, approved doctors only. */
  get_nearest_doctors: args => {
    const max = Number(args.max_dist_meters ?? 50000);
    const doctors = table('profiles').filter(p => p.role === 'DOCTOR' && p.registration_status === 'approved');
    return ok(
      doctors
        .map((d, i) => ({
          doctor_id: d.id,
          full_name: d.full_name,
          specialty: d.specialty,
          degrees: d.degrees,
          image_url: d.image_url,
          rating: d.rating,
          experience_years: d.experience_years,
          distance_meters: 900 + i * 2300 + (i % 3) * 410,
        }))
        .filter(d => d.distance_meters <= max)
        .sort((a, b) => a.distance_meters - b.distance_meters),
    );
  },
};

export function registerRpc(name: string, handler: RpcHandler): void { rpcHandlers[name] = handler; }

export async function rpc(name: string, args: Record<string, any> = {}): Promise<RpcResult & { status: number; statusText: string; count: null }> {
  await wait();
  const h = rpcHandlers[name];
  if (!h) {
    console.debug(`[dev-mocks] rpc("${name}") is not mocked. Add it with registerRpc() in dev-mocks/engine/clientStubs.ts`);
    return { data: null, error: { message: `Could not find the function public.${name} in the mock`, code: 'PGRST202', details: null, hint: 'Register it via registerRpc()' }, status: 404, statusText: 'Not Found', count: null };
  }
  const res = await h(args);
  return { ...res, status: res.error ? 400 : 200, statusText: res.error ? 'Bad Request' : 'OK', count: null };
}

// ─────────────────────────────────────────────────────────────────────────────
// functions.invoke()  (Edge Functions)
// ─────────────────────────────────────────────────────────────────────────────
const fnHandlers: Record<string, FunctionHandler> = {
  'send-otp': () => ({ data: { success: true, mock: true }, error: null }),
  'update-theme': () => ({ data: { success: true, mock: true }, error: null }),
  'update-location': () => ({ data: { success: true, data: { lat: 23.7808, lng: 90.4167, city: 'Dhaka' } }, error: null }),
  'generate-image': () => ({ data: { error: 'generate-image is not available in the dev mock' }, error: null }),
};

export function registerFunction(name: string, handler: FunctionHandler): void { fnHandlers[name] = handler; }

export const functions = {
  async invoke(name: string, opts?: { body?: any }) {
    await wait();
    const h = fnHandlers[name];
    if (!h) return { data: { success: true, mock: true }, error: null };
    return h(opts?.body);
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// auth  (the app uses its own bcrypt auth; auth.uid() is always null there too)
// ─────────────────────────────────────────────────────────────────────────────
const noSession = { data: { session: null, user: null }, error: null };
const authListeners=new Set<(event:string)=>void>();
export const auth = {
 async getSession(){return {data:{session:session()},error:null};},
 async getUser(){return {data:{user:session()?.user || null},error:null};},
 onAuthStateChange(cb:(event:string)=>void){authListeners.add(cb);return {data:{subscription:{unsubscribe(){authListeners.delete(cb);}}}};},
 async setSession(_session:any){authListeners.forEach(cb=>cb('SIGNED_IN'));return {data:{session:session()},error:null};},
 async signOut(){mockProfileId=null;sessionStorage.setItem('devmock:as','guest');authListeners.forEach(cb=>cb('SIGNED_OUT'));return {error:null};},
 async updateUser(_data:any){return {data:{user:session()?.user},error:null};},
 async verifyOtp(_data:any){return {data:{user:session()?.user},error:null};},
 async signInWithOAuth(){return {data:{provider:null,url:null},error:{message:'Unavailable in local preview'}};},
 async signUp(){return noSession;},
 async refreshSession(){return {data:{session:session()},error:null};}
};
registerRpc('ensure_my_profile',()=>ok(profile() || null));
registerFunction('auth-bridge',async body=>{
 if(body?.action!=='login')return {data:{error:'Use the fictional login accounts in the local preview'},error:null};
 const user=table('profiles').find(p=>p.role===body.role && [p.email,p.phone,p.bmdc_number].some(v=>v && String(v).toLowerCase()===String(body.identifier).toLowerCase()));
 if (!user || user.registration_status !== 'approved' || !(user.password ? await compare(String(body.password ?? ''), user.password) : body.password === DEMO_PASSWORD)) {
   return {data:{error:'Check the demo login details and try again.'},error:null};
 }
 mockProfileId=user.id;const identity=Object.entries(IDENTITIES).find(([,v])=>v.session.id===user.id);if(identity)sessionStorage.setItem('devmock:as',identity[0]);
 return {data:{session:session()},error:null};
});

// ─────────────────────────────────────────────────────────────────────────────
// storage  (uploads are kept as blob: URLs for the lifetime of the page)
// ─────────────────────────────────────────────────────────────────────────────
const uploaded = new Map<string, string>();
const PLACEHOLDER = '/assets/figma/avatar-stack-1.png';

export const storage = {
  from(bucket: string) {
    const key = (p: string) => `${bucket}/${p}`;
    return {
      async upload(path: string, file: any, _opts?: any) {
        await wait(60);
        try {
          if (file && typeof URL !== 'undefined' && (file instanceof Blob)) uploaded.set(key(path), URL.createObjectURL(file));
        } catch { /* ignore */ }
        return { data: { path, id: `mock-${Date.now()}`, fullPath: key(path) }, error: null };
      },
      async update(path: string, file: any, opts?: any) { return (this as any).upload(path, file, opts); },
      getPublicUrl(path: string) {
        return { data: { publicUrl: uploaded.get(key(path)) ?? PLACEHOLDER } };
      },
      async createSignedUrl(path: string) { return { data: { signedUrl: uploaded.get(key(path)) ?? PLACEHOLDER }, error: null }; },
      async remove(paths: string[]) { paths.forEach(p => uploaded.delete(key(p))); return { data: [], error: null }; },
      async list() { return { data: [], error: null }; },
      async download() { return { data: new Blob([]), error: null }; },
    };
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// realtime  (never fires, never throws)
// ─────────────────────────────────────────────────────────────────────────────
export function channel(name: string) {
  const ch: any = {
    topic: name,
    on() { return ch; },
    subscribe(cb?: (status: string) => void) { if (cb) setTimeout(() => cb('SUBSCRIBED'), 0); return ch; },
    async unsubscribe() { return 'ok'; },
    async send() { return 'ok'; },
    async track() { return 'ok'; },
    async untrack() { return 'ok'; },
    presenceState() { return {}; },
  };
  return ch;
}
export async function removeChannel(_ch?: any) { return 'ok'; }
export async function removeAllChannels() { return ['ok']; }
export const getChannels = () => [] as any[];
