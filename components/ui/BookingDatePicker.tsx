import React from 'react';
import {clinicDate} from '../../utils/appointments';
import {displayDate} from '../../utils/date';
/** Explicit day/month/year controls avoid browser-dependent MM/DD ambiguity. */
export function BookingDatePicker({value,onChange,min=clinicDate(),label='Appointment date'}:{value:string;onChange:(value:string)=>void;min?:string;label?:string}) {
 const date=/^\d{4}-\d{2}-\d{2}$/.test(value)?value:min;
 const [year,month,day]=date.split('-').map(Number);
 const days=new Date(Date.UTC(year,month,0)).getUTCDate();
 const firstYear=Number(min.slice(0,4));
 const change=(y:number,m:number,d:number)=>{
  const validDay=Math.min(d,new Date(Date.UTC(y,m,0)).getUTCDate());
  const next=`${y}-${String(m).padStart(2,'0')}-${String(validDay).padStart(2,'0')}`;
  onChange(next<min?min:next);
 };
 const cls='min-w-0 rounded-lg border border-slate-300 bg-white p-3 text-slate-900';
 return <fieldset className="space-y-2"><legend className="font-medium">{label}</legend><div className="grid grid-cols-[1fr_1.4fr_1.2fr] gap-2">
  <select aria-label="Day" className={cls} value={day} onChange={e=>change(year,month,Number(e.target.value))}>{Array.from({length:days},(_,i)=><option key={i+1} value={i+1}>{String(i+1).padStart(2,'0')}</option>)}</select>
  <select aria-label="Month" className={cls} value={month} onChange={e=>change(year,Number(e.target.value),day)}>{['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select>
  <select aria-label="Year" className={cls} value={year} onChange={e=>change(Number(e.target.value),month,day)}>{[firstYear,firstYear+1].map(y=><option key={y}>{y}</option>)}</select>
 </div><p className="text-sm text-slate-700">{displayDate(date)} · Bangladesh time</p></fieldset>;
}
