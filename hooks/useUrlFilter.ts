import {useEffect,useState} from 'react';
/** Only non-personal filter values go in query strings; patient/name searches stay in memory. */
export function useUrlFilter<T extends string>(key:string, fallback:T, allowed:readonly T[]) {
 const read=()=>{const value=new URLSearchParams(window.location.search).get(key) as T;return allowed.includes(value)?value:fallback;};
 const [value,setValue]=useState<T>(read);
 useEffect(()=>{const restore=()=>setValue(read());window.addEventListener('popstate',restore);return ()=>window.removeEventListener('popstate',restore);},[key]);
 useEffect(()=>{const url=new URL(window.location.href);if(value===fallback)url.searchParams.delete(key);else url.searchParams.set(key,value);window.history.replaceState({},'',url.pathname+url.search+url.hash);},[key,value,fallback]);
 return [value,setValue] as const;
}
