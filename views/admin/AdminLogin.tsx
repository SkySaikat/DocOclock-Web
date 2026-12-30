import React, {useState} from 'react';
import {ArrowRight, ShieldCheck} from 'lucide-react';
import {useAuth} from '../../AuthContext';
import {adminPortals, roleHome} from '../../utils/routes';

export function AdminLogin({portal, onNavigate}: {portal?: typeof adminPortals[number]; onNavigate:(path:string)=>void}) {
  const {login} = useAuth();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);

  async function submit(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!portal || busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const result = await login(String(fields.get('email')).trim(),String(fields.get('password')),portal.role);
      if (result.success) onNavigate(roleHome(portal.role));
      else setError(result.error || 'Check your sign-in details.');
    } catch {
      setError('Unable to sign in. Check your connection and try again.');
    } finally { setBusy(false); }
  }

  const input = 'mt-1.5 block w-full rounded-xl border border-ink-300 px-4 py-3 focus:border-primary-600 focus:outline-primary-600';
  return <main className="mx-auto w-full max-w-md px-4 py-16">
    <div className="rounded-3xl border border-primary-100 bg-white p-6 shadow-lg shadow-primary-900/5 sm:p-8">
      <ShieldCheck className="mb-4 text-primary-700" size={28} aria-hidden="true"/>
      <h1 className="font-display text-3xl font-bold">{portal ? portal.title + ' sign-in' : 'Staff sign-in'}</h1>
      {portal ? <form className="mt-6 space-y-4" onSubmit={submit}>
        <label className="block font-semibold">Email<input className={input} name="email" type="email" autoComplete="username" required /></label>
        <label className="block font-semibold">Password<input className={input} name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <button disabled={busy} className="w-full rounded-xl bg-primary-700 p-3 font-semibold text-white disabled:opacity-60">{busy ? 'Signing in…' : 'Sign in'}</button>
        <div className="flex flex-wrap justify-between gap-3 text-sm font-semibold text-primary-700 underline"><a href="/forgot-password">Forgot password?</a><a href="/admin-login">Other staff portals</a></div>
      </form> : <nav aria-label="Staff sign-in portals" className="mt-5 grid gap-2">
        {[...adminPortals,{title:'Doctor',path:'/doctor/login'}].map(item=><a key={item.path} href={item.path} className="flex items-center justify-between rounded-xl border border-ink-200 px-4 py-3 font-semibold hover:bg-primary-50">{item.title}<ArrowRight size={16}/></a>)}
      </nav>}
    </div>
  </main>;
}
