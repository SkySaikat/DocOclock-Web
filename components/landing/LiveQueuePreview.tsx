import React, { useEffect, useState } from 'react';
import { ArrowRight, BatteryFull, Building2, CalendarDays, Check, MousePointer2, Pause, Play, Radio, RotateCcw, Signal, Wifi } from 'lucide-react';
import './phone-preview.css';
import {sampleQueue} from './SerialPreview';

const steps = [
  { title: 'Find your doctor', action: 'Book appointment', caption:'Choose a specialist and open their chamber.' },
  { title: 'Review your visit', action: 'Choose patient', caption:'Choose a chamber and a visiting day.' },
  { title: 'Patient details', action: 'Confirm booking', caption:'Review who the visit is for and confirm the fee.' },
  { title: 'Booking confirmed', action: 'Track my serial', caption:'Your booking gets serial 07 and an estimated arrival time.' },
  ...sampleQueue.map((row,i)=>({title:['Live queue','Queue update','You’re next','It’s your turn'][i],action:i===3?'Replay demo':'Next update',caption:[
    'Serial 04 is with the doctor. Serials 05 and 06 are ahead of you.',
    'The doctor called 05. Only one waiting patient remains ahead of you.',
    'Serial 06 is in consultation. Be ready near the chamber.',
    'The doctor called your serial. Go to the consultation room.',
  ][i]})),
];
const portrait = '/assets/figma/badge-photo-1.webp';

export function LiveQueuePreview() {
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const playing = !paused && !reduced;

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReduced(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setStep(current => (current + 1) % steps.length), 4500);
    return () => window.clearInterval(timer);
  }, [playing]);

  function showStep(index: number) {
    setPaused(true);
    setStep(index);
  }

  const queue = sampleQueue[step-4];
  return (
    <section aria-label="Interactive booking demo" className="phone-demo" data-playing={playing}>
      <div className="demo-orbit" aria-hidden="true" />
      <div className="demo-device">
        <div className="demo-display">
          <div className="demo-status" aria-hidden="true"><span>9:41</span><i /><span><Signal size={12} /><Wifi size={12} /><BatteryFull size={16} /></span></div>
          <div className="demo-masthead">
            <span className="inline-flex items-center gap-1.5"><img src="/assets/figma/logo-mark.svg" width="22" height="22" alt="" />Dococlock</span>
            <span className="text-xs font-medium text-content-secondary">Booking demo</span>
          </div>
          <div className="demo-page" key={step} aria-live={playing ? 'off' : 'polite'}>
            <h2>{steps[step].title}</h2>
            {step === 0 && <div className="demo-profile">
              <img src={portrait} alt="" width="260" height="200" />
              <div><p>Dr. Sarah Rahman</p><span>Cardiology</span></div>
            </div>}
            {step === 1 && <>
              <div className="demo-doctor"><img src={portrait} alt="" /><div><strong>Dr. Sarah Rahman</strong><small>Cardiology</small></div></div>
              <dl className="demo-details">
                <div><dt><Building2 size={15} /> Chamber</dt><dd>City Clinic</dd></div>
                <div><dt><CalendarDays size={15} /> Visit</dt><dd>Today</dd></div>
              </dl>
              <p className="demo-note">Your serial and estimated time are assigned in booking order.</p>
            </>}
            {step === 2 && <dl className="demo-details"><div><dt>Patient</dt><dd>Nadia · Self</dd></div><div><dt>Visit type</dt><dd>First visit</dd></div><div><dt>Pay at chamber</dt><dd>৳800</dd></div></dl>}
            {step === 3 && <><div className="demo-ticket"><span><Check size={15}/> Your serial</span><strong>07</strong><p>Dr. Sarah Rahman · City Clinic</p></div><dl className="demo-details"><div><dt>Estimated arrival</dt><dd>4:30 PM</dd></div></dl></>}
            {queue && <><div className="demo-ticket"><span><Radio size={15}/> Now in consultation</span><strong>#{queue.serving}</strong><p>{queue.note}</p></div>
              <dl className="demo-details"><div><dt>Your serial</dt><dd>#07</dd></div><div><dt>Queue status</dt><dd>{queue.wait}</dd></div></dl></>}

          </div>
          <button className="demo-action" onClick={() => showStep((step + 1) % steps.length)}>
            {steps[step].action}{step === steps.length - 1 ? <RotateCcw size={16} /> : <ArrowRight size={16} />}
            {playing && <span key={step} aria-hidden="true" className="demo-cursor"><MousePointer2 size={24} fill="white" /></span>}
          </button>
          <div className="demo-homebar" aria-hidden="true" />
        </div>
      </div>
      <div className="demo-caption"><span>Booking walkthrough · {step+1} of {steps.length}</span><p>{steps[step].caption}</p></div>
      <div className="demo-controls" role="group" aria-label="Booking demo controls">
        {steps.map((item, index) => <button key={item.title} type="button" aria-label={item.title} aria-pressed={step === index} onClick={() => showStep(index)}><span /></button>)}
        {!reduced && <button type="button" className="demo-play" aria-label={paused ? 'Play booking demo' : 'Pause booking demo'} onClick={() => setPaused(value => !value)}>{paused ? <Play size={14} /> : <Pause size={14} />}</button>}
      </div>
    </section>
  );
}
