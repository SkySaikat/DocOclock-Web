import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {publicPages} from './seo-pages.mjs';
const sitemap=await readFile('dist/sitemap.xml','utf8');
for(const page of publicPages) {
 const html=await readFile(`dist${page.path==='/'?'':page.path}/index.html`,'utf8');
 assert.ok(html.includes('<h1>'));assert.ok(html.includes('rel="canonical"'));assert.ok(html.includes('name="description"'));assert.ok(sitemap.includes(page.path==='/'?'https://dococlock.netlify.app/</loc>':page.path));
}
for(const path of ['/live-serial','/patient/prescriptions','/patient/appointments','/doctor/dashboard']) assert.ok(!sitemap.includes(path));
assert.ok((await readFile('dist/app.html','utf8')).includes('noindex,nofollow'));
assert.ok((await readFile('dist/robots.txt','utf8')).includes('Sitemap:'));
const guide=await readFile('dist/website.md','utf8');
assert.ok(guide.includes('Consultation fees are paid at the chamber'));
assert.ok(!/BMDC-200[146]|S1234|\/doctor\/[0-9a-f]{8}-/i.test(guide),'the guide must not publish individual doctor identifiers');
assert.ok(!/SUPER_ADMIN|HOSPITAL_ADMIN|\/doctor\/dashboard|\/admin\//.test(guide));
assert.ok((await readFile('dist/llms.txt','utf8')).includes('/website.md'));
console.log('PASS: crawlable public HTML, canonical metadata, private route exclusion, sitemap, robots, Markdown and llms.txt');
