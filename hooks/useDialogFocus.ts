import {useEffect,useRef} from 'react';
/** Keep keyboard navigation inside an open modal, then restore its opener. */
export function useDialogFocus(open:boolean,onClose:()=>void) {
 const ref=useRef<HTMLDivElement>(null), close=useRef(onClose); close.current=onClose;
 useEffect(()=>{
  if(!open || !ref.current) return;
  const root=ref.current, previous=document.activeElement as HTMLElement|null;
  const controls=()=>(Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')) as HTMLElement[]).filter(el=>!el.hidden && el.getAttribute('aria-hidden')!=='true');
  (controls()[0] || root).focus();
  const key=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();close.current();}
   if(event.key==='Tab'){
    const list=controls(), first=list[0], last=list.at(-1);
    if(!first){event.preventDefault();root.focus();return;}
    if(event.shiftKey && (document.activeElement===first || !root.contains(document.activeElement))){event.preventDefault();last?.focus();}
    else if(!event.shiftKey && (document.activeElement===last || !root.contains(document.activeElement))){event.preventDefault();first.focus();}
   }
  };
  root.addEventListener('keydown',key);
  return ()=>{root.removeEventListener('keydown',key);previous?.focus();};
 },[open]);
 return ref;
}
