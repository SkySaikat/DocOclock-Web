import React, {useEffect, useState} from 'react';
import {getRecoveryAuth} from '../../supabase';
import {exchangeRecoveryLink, invalidRecoveryLink} from '../../utils/recoveryLink';

export function AccountRecovery({reset = false}: {reset?: boolean}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [userId, setUserId] = useState('');
  const [invalid, setInvalid] = useState(false);
  const exchange = React.useRef<Promise<string> | null>(null);

  useEffect(() => {
    if (!reset) return;
    let active = true;
    if (!exchange.current) {
      const url = new URL(window.location.href);
      window.history.replaceState(window.history.state, '', url.pathname);
      exchange.current = exchangeRecoveryLink(getRecoveryAuth(), url);
    }
    exchange.current.then(id => { if (active) setUserId(id); }).catch(() => {
      if (active) { setInvalid(true); setMessage(invalidRecoveryLink); }
    });
    return () => { active = false; };
  }, [reset]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      if (reset) {
        const {data, error} = await getRecoveryAuth().getUser();
        if (error || !userId || data.user?.id !== userId) { setInvalid(true); throw new Error(invalidRecoveryLink); }
        const updated = await getRecoveryAuth().updateUser({password});
        if (updated.error) throw updated.error;
        setPassword('');
        setDone(true);
        setMessage('Password updated. You can now sign in with your new password.');
        await getRecoveryAuth().signOut({scope:'local'}).catch(() => undefined);
      } else {
        const {error} = await getRecoveryAuth().resetPasswordForEmail(email.trim(), {redirectTo: new URL('/reset-password', window.location.origin).href});
        if (error) throw error;
        setDone(true);
        setMessage('If this address is registered for email sign-in, you’ll receive a recovery link. Open the newest email in this browser.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The request failed. Check your connection and retry.');
    } finally { setBusy(false); }
  }

  const field = 'mt-1 block w-full rounded border p-3';
  return <section className="mx-auto max-w-md rounded-2xl bg-white p-8">
    <h1 className="mb-4 text-2xl">{reset ? 'Choose a new password' : 'Recover your account'}</h1>
    {reset && !userId && !invalid && <p role="status">Checking your recovery link…</p>}
    {!done && !invalid && (!reset || userId) && <form onSubmit={submit} className="space-y-4">
      {reset ? <label className="block">New password (at least 12 characters)<input className={field} type="password" autoComplete="new-password" minLength={12} required value={password} onChange={e => setPassword(e.target.value)}/></label> :
        <label className="block">Account email<input className={field} type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)}/></label>}
      <button className="rounded bg-primary-600 p-3 text-white" disabled={busy}>{busy ? 'Please wait…' : reset ? 'Save password' : 'Send recovery link'}</button>
    </form>}
    {message && <p role="status" className="mt-4">{message}</p>}
    {invalid && <a className="mt-4 inline-block underline" href="/forgot-password">Request a new recovery link</a>}
    {done && reset && <div className="mt-4 flex flex-wrap gap-4 underline"><a href="/admin-login">Admin sign-in</a><a href="/login">Patient sign-in</a><a href="/doctor-login">Doctor sign-in</a></div>}
  </section>;
}
