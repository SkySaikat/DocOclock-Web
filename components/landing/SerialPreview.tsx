import React, {useEffect,useState} from 'react';
import {Pause, Play, ChevronRight} from 'lucide-react';

export const sampleQueue = [
  {serving:'04', wait:'2 waiting ahead', note:'Estimated call in 30–45 min'},
  {serving:'05', wait:'1 waiting ahead', note:'Estimated call in 15–30 min'},
  {serving:'06', wait:'You’re next', note:'Be ready near the chamber'},
  {serving:'07', wait:'It’s your turn', note:'Go to the consultation room'},
];

export function SerialPreview({active}:{active:boolean}) {
  const [step,setStep]=useState(0);
  const [paused,setPaused]=useState(false);
  const [reduced,setReduced]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(()=>{
    const media=window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync=()=>setReduced(media.matches);
    media.addEventListener('change',sync);
    return ()=>media.removeEventListener('change',sync);
  },[]);
  useEffect(()=>{
    if (!active || paused || reduced) return;
    const timer=window.setInterval(()=>setStep(value=>(value+1)%sampleQueue.length),3200);
    return ()=>window.clearInterval(timer);
  },[active,paused,reduced]);
  const state=sampleQueue[step];
  return <div className="w-full rounded-2xl border border-primary-100 bg-white/95 p-4">
    <div className="flex items-center justify-between gap-2 text-sm font-semibold">
      <span>Sample queue · Your serial #07</span>
      {!reduced && <button aria-label={paused?'Play serial animation':'Pause serial animation'} onClick={()=>setPaused(v=>!v)} className="grid size-8 place-items-center rounded-full bg-primary-50 text-primary-800">{paused?<Play size={14}/>:<Pause size={14}/>}</button>}
    </div>
    <div className="my-3 flex gap-1.5" aria-hidden="true">{sampleQueue.map((row,i)=><span key={row.serving} className={`flex-1 rounded-lg py-1 text-center font-bold tabular-nums motion-safe:transition-colors ${i===step?'bg-primary-700 text-white':i<step?'bg-ink-100 text-content-tertiary':'bg-primary-50 text-primary-800'}`}>{row.serving}</span>)}</div>
    <div className="flex items-center justify-between gap-2"><div aria-live={paused || reduced?'polite':'off'}><p className="text-sm font-bold">Calling #{state.serving} · {state.wait}</p><p className="text-xs text-content-secondary">{state.note}</p></div>
      <button aria-label="Advance sample queue" onClick={()=>{setPaused(true);setStep(v=>(v+1)%sampleQueue.length);}} className="grid size-8 shrink-0 place-items-center rounded-full border border-primary-100"><ChevronRight size={16}/></button></div>
  </div>;
}
