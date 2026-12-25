import React from 'react';
import {usePatientLanguage} from '../../hooks/usePatientLanguage';
export function PatientLanguageToggle(){const {language,setLanguage}=usePatientLanguage();return <div className="flex gap-1" role="group" aria-label="Language"><button className="rounded-lg border bg-white px-3 py-2 text-slate-900" aria-pressed={language==='en'} onClick={()=>setLanguage('en')}>English</button><button lang="bn" className="rounded-lg border bg-white px-3 py-2 text-slate-900" aria-pressed={language==='bn'} onClick={()=>setLanguage('bn')}>বাংলা</button></div>;}
