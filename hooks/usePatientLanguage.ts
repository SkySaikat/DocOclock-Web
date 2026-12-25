import {useEffect,useState} from 'react';
export function usePatientLanguage(){
 const read=()=>localStorage.getItem('dococlock-language')==='bn'?'bn':'en';
 const [language,setLanguage]=useState(read);
 useEffect(()=>{const sync=()=>setLanguage(read());window.addEventListener('dococlock-language',sync);return ()=>window.removeEventListener('dococlock-language',sync);},[]);
 const change=(value:string)=>{localStorage.setItem('dococlock-language',value);setLanguage(value);window.dispatchEvent(new Event('dococlock-language'));};
 return {language,setLanguage:change,t:(english:string,bangla:string)=>language==='bn'?bangla:english};
}
