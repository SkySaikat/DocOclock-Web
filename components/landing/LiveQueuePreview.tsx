import React, { useEffect, useState } from 'react';
import { ArrowRight, BatteryFull, Building2, CalendarDays, Check, MousePointer2, Pause, Play, Radio, RotateCcw, Signal, Wifi } from 'lucide-react';
import './phone-preview.css';

const steps = [
  { title: 'Find your doctor', action: 'Book appointment' },
  { title: 'Review your visit', action: 'Confirm booking' },
  { title: 'Booking confirmed', action: 'Track my serial' },
  { title: 'You’re next', action: 'Replay demo' },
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
            {step >= 2 && <>
              <div className="demo-ticket">
                <span>{step === 2 ? <Check size={15} /> : <Radio size={15} />} Your serial</span>
                <strong>07</strong>
                <p>{step === 2 ? 'Dr. Sarah Rahman · City Clinic' : 'Please be ready near the chamber.'}</p>
              </div>
              <dl className="demo-details">
                <div><dt>In consultation</dt><dd>{step === 2 ? '04' : '06'}</dd></div>
                <div><dt>Waiting ahead</dt><dd>{step === 2 ? '2 patients' : '0 patients'}</dd></div>
              </dl>
            </>}
          </div>
          <button className="demo-action" onClick={() => showStep((step + 1) % steps.length)}>
            {steps[step].action}{step === steps.length - 1 ? <RotateCcw size={16} /> : <ArrowRight size={16} />}
            {playing && <span key={step} aria-hidden="true" className="demo-cursor"><MousePointer2 size={24} fill="white" /></span>}
          </button>
          <div className="demo-homebar" aria-hidden="true" />
        </div>
      </div>
      <div className="demo-controls" role="group" aria-label="Booking demo controls">
        {steps.map((item, index) => <button key={item.title} type="button" aria-label={item.title} aria-pressed={step === index} onClick={() => showStep(index)}><span /></button>)}
        {!reduced && <button type="button" className="demo-play" aria-label={paused ? 'Play booking demo' : 'Pause booking demo'} onClick={() => setPaused(value => !value)}>{paused ? <Play size={14} /> : <Pause size={14} />}</button>}
      </div>
    </section>
  );
}
