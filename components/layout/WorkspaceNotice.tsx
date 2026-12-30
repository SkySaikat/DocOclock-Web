import React from 'react';

export function workspaceErrorMessage(error:unknown) {
  const code=(error as {code?:string})?.code;
  if (code==='PGRST202' || code==='42883') return 'Hospital management needs a database update. Ask the project owner to install the hospital accounts migration.';
  if (code==='42501') return 'Your account could not access this facility. Ask your administrator to check your assignment.';
  return 'The workspace could not load. Check your connection and retry.';
}

export function WorkspaceNotice({message,retry,signOut}:{message:string;retry:()=>void;signOut?:()=>void}) {
  return <section role="alert" className="mx-auto my-8 max-w-xl rounded-2xl border border-ink-200 bg-white p-6 shadow-sm">
    <h2 className="text-xl font-bold">Workspace unavailable</h2><p className="my-3 text-content-secondary">{message}</p>
    <div className="flex flex-wrap gap-4"><button onClick={retry} className="rounded-xl bg-primary-700 px-4 py-2 font-semibold text-white">Retry</button>
      {signOut && <button onClick={signOut} className="underline">Sign out</button>}</div>
  </section>;
}
