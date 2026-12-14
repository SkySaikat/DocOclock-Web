import {useEffect} from 'react';
import {publicPages} from '../scripts/seo-pages.mjs';
import {isDoctorProfilePath} from '../utils/routes';
const origin=import.meta.env.VITE_SITE_URL || 'https://dococlock.netlify.app';
export function SeoMetadata({path}:{path:string}) {
 useEffect(()=>{
  const page=publicPages.find(p=>p.path===path);
  const publicProfile=isDoctorProfilePath(path);
  const existingCanonical=document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  const preserveProfile=publicProfile && existingCanonical===new URL(path,origin).href;
  if(!preserveProfile) document.title=page?.title || (publicProfile ? 'Doctor profile | DocOclock' : 'My account | DocOclock');
  const meta=(name:string,value:string)=>{let el=document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);if(!el){el=document.createElement('meta');el.name=name;document.head.append(el);}el.content=value;};
  meta('robots',page || publicProfile?'index,follow':'noindex,nofollow');
  if(!preserveProfile) meta('description',page?.description || (publicProfile?'View doctor qualifications, chamber schedule and booking availability.':'Sign in to manage your DocOclock account.'));
  for(const [property,content] of Object.entries({'og:title':document.title,'og:description':document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.content || '', 'og:url':new URL(path,origin).href})) {let el=document.head.querySelector<HTMLMetaElement>(`meta[property="${property}"]`); if(!el){el=document.createElement('meta');el.setAttribute('property',property);document.head.append(el);}el.content=content;}
  document.head.querySelectorAll('script[type="application/ld+json"]').forEach(el=>el.remove());
  if(page){const schema=document.createElement('script');schema.type='application/ld+json';schema.textContent=JSON.stringify({'@context':'https://schema.org','@type':'WebPage',name:page.title,url:new URL(path,origin).href});document.head.append(schema);}
  let link=document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if(!page && !publicProfile) {link?.remove();document.head.querySelectorAll('script[type="application/ld+json"]').forEach(el=>el.remove());}
  else {if(!link){link=document.createElement('link');link.rel='canonical';document.head.append(link);}link.href=new URL(path,origin).href;}
 },[path]);
 return null;
}
