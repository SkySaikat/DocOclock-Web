/**
 * Drop-in replacement for /supabase.ts used ONLY by `npx vite --config vite.mock.config.ts`.
 *
 * vite.mock.config.ts aliases every relative import of the app's supabase module (`./supabase`,
 * `../supabase`, `../../supabase`, and the dynamic `import('../../supabase')`) to this file, so no
 * app source is modified and no request can reach the real backend: this module does not import
 * @supabase/supabase-js at all.
 *
 * Exports the same name as the real module (`supabase`) plus a few dev helpers.
 */
import './model-rpcs';
import { BOOKING_DOCTORS } from './fixtures/people';
import { buildSeed } from './fixtures';
import { seedStore, store, TABLE_META } from './engine/db';
import { QueryBuilder } from './engine/queryBuilder';
import { auth, channel, functions, getChannels, removeAllChannels, removeChannel, rpc, storage, registerRpc, registerFunction } from './engine/clientStubs';

seedStore(buildSeed());
store.public_doctors=store.profiles.filter(p=>p.role==='DOCTOR' && p.registration_status==='approved').map(p=>({...p,review_count:store.doctor_reviews?.filter(r=>r.doctor_id===p.id).length || 0}));
store.appointments.forEach(a=>{a.queue_position=a.serial_number;a.booking_source=a.patient_id?.startsWith('walk-in-')?'walk_in':'online';a.serial_fee_status='legacy';a.booking_owner_id=a.patient_id?.startsWith('walk-in-')?null:a.patient_id;});

// Carry visits created with the five booking accounts across role changes and
// reloads in this tab. The generated daily histories are always seeded afresh.
const visitStorage = 'devmock:booking-demo-visits:v1';
function restoreDemoVisits() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(visitStorage) || '{}');
    for (const name of ['appointments','prescriptions','prescription_medicines']) {
      if (Array.isArray(saved[name])) store[name].push(...saved[name]);
    }
  } catch { sessionStorage.removeItem(visitStorage); }
}
restoreDemoVisits();
window.addEventListener('pagehide', () => {
  const appointments = store.appointments.filter(row => row.request_id && BOOKING_DOCTORS.some(doc => doc.id === row.doctor_id));
  const visits = new Set(appointments.map(row => row.id));
  const prescriptions = store.prescriptions.filter(row => visits.has(row.appointment_id));
  const rxIds = new Set(prescriptions.map(row => row.id));
  const prescription_medicines = store.prescription_medicines.filter(row => rxIds.has(row.prescription_id));
  sessionStorage.setItem(visitStorage, JSON.stringify({appointments,prescriptions,prescription_medicines}));
});

// Editing a fixture or engine file must reload the whole page. Left alone, Vite would hot-swap the importers of this module
// (AuthContext, ThemeContext, ...) while this module re-runs with a fresh store, which surfaces as
// "useAuth must be used within an AuthProvider". Making this module the (only) HMR boundary and reloading in its
// accept callback keeps the app tree untouched until the reload.
if ((import.meta as any).hot) (import.meta as any).hot.accept(() => location.reload());

const client = {
  from: (tableName: string) => new QueryBuilder(tableName),
  rpc,
  auth,
  storage,
  functions,
  channel,
  removeChannel,
  removeAllChannels,
  getChannels,
  /** `supabase.schema('public').from(...)` */
  schema: (_name?: string) => client,
  /** Present on the real client; handy for code that pokes at it. */
  realtime: { channel, removeChannel, removeAllChannels, getChannels, setAuth() { /* noop */ }, connect() { /* noop */ }, disconnect() { /* noop */ } },
  supabaseUrl: 'http://mock.supabase.invalid',
};

export const supabase = client;
export { registerRpc, registerFunction };

// Debug handle:  __MOCK_DB__.dump('appointments')  /  __MOCK_DB__.tables()  /  __MOCK_DB__.reset()
if (typeof window !== 'undefined') {
  (window as any).__MOCK_DB__ = {
    store,
    tables: () => Object.fromEntries(Object.entries(store).map(([k, v]) => [k, v.length])),
    dump: (name: string) => JSON.parse(JSON.stringify(store[name] ?? [])),
    reset: () => { seedStore(buildSeed()); return 'store re-seeded'; },
    meta: TABLE_META,
  };
}

export const getRecoveryAuth = () => ({
  resetPasswordForEmail: async () => ({error: new Error('Recovery emails are unavailable in the local mock preview.')}),
  exchangeCodeForSession: async () => ({data: {session: null, user: null}, error: new Error('Mock preview')}),
  verifyOtp: auth.verifyOtp,
  setSession: auth.setSession,
});
