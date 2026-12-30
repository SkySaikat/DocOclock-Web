import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {publicPages} from './seo-pages.mjs';
import {loadEnv} from 'vite';
const env={...loadEnv('production',process.cwd(),''),...process.env};
const origin=new URL(env.VITE_SITE_URL || 'https://dococlock.netlify.app').origin;
if(!origin.startsWith('https://')) throw new Error('VITE_SITE_URL must use HTTPS');
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let pages=[...publicPages];
if(env.SEO_FETCH_DOCTORS==='1') {
  if(!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) throw new Error('Public Supabase configuration is required to generate doctor pages');
  const response=await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/public_doctors?select=id,full_name,specialty,degrees,bmdc_number,experience_years,about`,{headers:{apikey:env.VITE_SUPABASE_ANON_KEY},signal:AbortSignal.timeout(15000)});
  if(!response.ok) throw new Error('Public doctor directory could not be fetched; refusing to publish a stale sitemap');
  const doctors=await response.json();
  pages.push(...doctors.map(d=>({path:`/doctor/${d.id}`,title:`${d.full_name} — ${d.specialty} | DocOclock`,description:`View ${d.full_name}'s qualifications, chamber schedule and appointment availability on DocOclock.`,heading:d.full_name,body:`${d.specialty}. Qualifications: ${d.degrees || 'Not supplied'}. BMDC: ${d.bmdc_number || 'Not supplied'}. Experience: ${d.experience_years || 0} years. ${d.about || ''} View the chamber schedule to book an appointment. Fees are payable at the chamber.`})));
}
const template=await readFile('dist/index.html','utf8');
for(const page of pages) {
  const canonical=origin+page.path;
  const schema={'@context':'https://schema.org','@type':'WebPage',name:page.title,description:page.description,url:canonical,isPartOf:{'@type':'WebSite',name:'DocOclock',url:origin}};
  const metadata=`<title>${escape(page.title)}</title>\n<meta name="description" content="${escape(page.description)}">\n<meta name="robots" content="index,follow">\n<link rel="canonical" href="${escape(canonical)}">\n<meta property="og:type" content="website"><meta property="og:title" content="${escape(page.title)}"><meta property="og:description" content="${escape(page.description)}"><meta property="og:url" content="${escape(canonical)}"><meta name="twitter:card" content="summary">\n<script type="application/ld+json">${JSON.stringify(schema).replace(/</g,'\\u003c')}</script>`;
  const nav=publicPages.map(p=>`<a href="${p.path}">${escape(p.heading)}</a>`).join(' · ');
  const content=`<main><h1>${escape(page.heading)}</h1><p>${escape(page.body)}</p><nav aria-label="Public pages">${nav}</nav><p><a href="/website.md">Read the website guide</a></p></main>`;
  const html=template.replace(/<title>.*?<\/title>/s,metadata).replace('<div id="root"></div>',`<div id="root">${content}</div>`);
  const folder=page.path==='/'?'dist':`dist${page.path}`;
  await mkdir(folder,{recursive:true}); await writeFile(`${folder}/index.html`,html);
}
// Private SPA fallback starts noindex; public paths have their own generated HTML.
await writeFile('dist/app.html',template.replace('</head>','<meta name="robots" content="noindex,nofollow"></head>'));
await writeFile('dist/404.html','<!doctype html><html lang="en"><head><meta name="robots" content="noindex"><title>Page not found | DocOclock</title></head><body><h1>Page not found</h1><a href="/">Return to DocOclock</a></body></html>');
const xml=`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(p=>`  <url><loc>${escape(origin+p.path)}</loc></url>`).join('\n')}\n</urlset>\n`;
const robots=`User-agent: *\nAllow: /\nDisallow: /patient/appointments\nDisallow: /patient/prescriptions\nDisallow: /patient/medicine-tracker\nDisallow: /patient/more\nDisallow: /live-serial\nDisallow: /doctor/dashboard\nDisallow: /doctor/serial-manager\nDisallow: /doctor/appointments\nDisallow: /doctor/prescription\nDisallow: /doctor/profile\nDisallow: /doctor/manual-booking\nDisallow: /doctor/analytics\nDisallow: /doctor/practice-settings\nDisallow: /doctor/payment\nDisallow: /assistant/\nDisallow: /admin/\nDisallow: /hospital-admin/\nDisallow: /branch-manager/\nDisallow: /login\nDisallow: /doctor/login\nDisallow: /doctor-login\nDisallow: /admin-login\nDisallow: /reset-password\n\nSitemap: ${origin}/sitemap.xml\n`;
const markdown=`# DocOclock\n\n> Doctor appointment booking and live serial tracking for Bangladesh.\n\n${pages.filter(p=>!p.path.startsWith('/doctor/') && p.path!=='/for-doctors').map(p=>`## [${p.heading}](${origin+p.path})\n\n${p.body}\n`).join('\n')}\n## Booking and privacy\n\n- Sign-in is required to book, track a personal serial, or access prescriptions.\n- Consultation fees are paid at the chamber. Eligible online serials have a separate fee shown before booking; paid serials are confirmed only after payment validation. See the pricing and cancellation pages for free bookings and credits.\n- Queue estimates use active appointments, consultation duration and reported delays. They are not guaranteed arrival times.\n- Patient records, prescriptions, contact details and account pages are private and are not part of this public guide or sitemap.\n- Listings are not a diagnosis or an independent endorsement. Verify credentials with BMDC and the clinic.\n`;
for(const dir of ['public','dist']) {
 await writeFile(`${dir}/sitemap.xml`,xml); await writeFile(`${dir}/robots.txt`,robots);
 await writeFile(`${dir}/website.md`,markdown);
 await writeFile(`${dir}/llms.txt`,`# DocOclock\n\n> Doctor appointments and live serial tracking in Bangladesh.\n\n## Public resources\n\n- [Website guide](${origin}/website.md): How booking, payment and queue tracking work.\n- [Doctor directory](${origin}/patient/doctors): Public doctor listings.\n- [Sitemap](${origin}/sitemap.xml): Public indexable URLs only.\n\nPatient records and account data require authentication and must not be indexed.\n`);
}
console.log(`Generated ${pages.length} public HTML pages, sitemap.xml, robots.txt, website.md and llms.txt for ${origin}`);
