import React, {useEffect, useState} from 'react';
import {Check, Clock, Radio, Pause, Play, ArrowRight} from 'lucide-react';

const stages = [
 {title:'Booking confirmed',detail:'Your place is saved. Follow the queue from here.',serving:'04',ahead:2,wait:30},
 {title:'Your queue is moving',detail:'One less person ahead. Stay updated from anywhere.',serving:'05',ahead:1,wait:15},
 {title:'You’re next',detail:'Please be ready near the chamber.',serving:'06',ahead:0,wait:0},
 {title:'It’s your turn',detail:'The doctor is ready to see you.',serving:'07',ahead:0,wait:0},
];

/** Fictional, stable serial; the queue progresses without changing the patient's identity. */
export function LiveQueuePreview() {
 const [step,setStep]=useState(0);
 const [paused,setPaused]=useState(false);
 const [reduced,setReduced]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches);
 useEffect(()=>{const media=window.matchMedia('(prefers-reduced-motion: reduce)');const change=()=>setReduced(media.matches);media.addEventListener('change',change);return ()=>media.removeEventListener('change',change);},[]);
 useEffect(()=>{if(paused || reduced)return;const timer=setInterval(()=>setStep(s=>(s+1)%stages.length),4500);return ()=>clearInterval(timer);},[paused,reduced]);
 const stage=stages[step];
 return <section aria-label="Illustrated booking and live queue" className="w-full min-w-0 rounded-[28px] border border-primary-100 bg-primary-50/40 p-5 sm:p-7">
  <div className="mb-5 flex items-center justify-between gap-3">
   <p className="text-xs font-medium text-ink-500">Illustration · sample queue</p>
   <button type="button" aria-label={paused || reduced?'Play queue preview':'Pause queue preview'} onClick={()=>reduced?setStep(s=>(s+1)%stages.length):setPaused(p=>!p)} className="grid size-10 shrink-0 place-items-center rounded-full border border-primary-200 bg-white text-primary-700 hover:bg-primary-50">
    {paused || reduced?<Play size={15}/>:<Pause size={15}/>}
   </button>
  </div>
  <div className="rounded-2xl border border-ink-100 bg-white p-5 shadow-sm sm:p-6">
   <div key={step} className="flex min-h-[86px] items-start gap-3 motion-safe:animate-in motion-safe:fade-in">
    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-50 text-primary-600">{step===3?<Check size={22}/>:<Radio size={22}/>}</span>
    <div><h2 className="text-xl font-semibold text-ink-900">{stage.title}</h2><p className="mt-1 text-sm leading-relaxed text-ink-500">{stage.detail}</p></div>
   </div>
   <div className="my-5 flex items-end justify-between gap-4 border-y border-ink-100 py-5">
    <div><p className="text-xs font-semibold uppercase tracking-wider text-ink-500">Your serial</p><p className="mt-1 text-7xl font-extrabold tracking-tight text-primary-600">07</p></div>
    <div className="rounded-xl bg-primary-50 px-4 py-3 text-right"><p className="text-xs text-primary-700">In consultation</p><p className="mt-1 text-3xl font-bold tabular-nums text-primary-700">{stage.serving}</p></div>
   </div>
   <div className="grid grid-cols-2 gap-4">
    <div><p className="text-sm text-ink-500">Waiting ahead</p><p className="mt-1 text-3xl font-bold tabular-nums text-ink-900">{stage.ahead}<span className="ml-2 text-sm font-normal">patients</span></p></div>
    <div><p className="flex items-center gap-1 text-sm text-ink-500"><Clock size={14}/>Estimated wait</p><p className="mt-1 text-3xl font-bold tabular-nums text-ink-900">{stage.wait?`~${stage.wait}`:'0'}<span className="ml-2 text-sm font-normal">min</span></p></div>
   </div>
   <p className="mt-4 text-xs leading-relaxed text-ink-500">Example: 15 minutes per waiting patient. The current consultation is excluded; actual times may vary.</p>
  </div>
  <div className="mt-5 flex items-center justify-between gap-3">
   <div className="flex gap-2" aria-label="Preview steps">{stages.map((s,i)=><button key={s.title} type="button" aria-label={`Show ${s.title.toLowerCase()}`} aria-pressed={step===i} onClick={()=>{setStep(i);setPaused(true);}} className="grid h-10 w-8 place-items-center"><span className={`h-1.5 w-full rounded-full transition-colors ${i===step?'bg-primary-600':'bg-primary-200'}`}/></button>)}</div>
   <button type="button" onClick={()=>{setStep(s=>(s+1)%stages.length);setPaused(true);}} className="flex min-h-10 items-center gap-2 text-sm font-semibold text-primary-700">Next <ArrowRight size={16}/></button>
  </div>
 </section>;
}
