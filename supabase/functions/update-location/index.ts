// Retired (PR1 audit finding 20): IP-geolocation write to profiles (last_known_ip/city/location); its only caller was the unmounted FindDoctorsNearMe component, and docs/SECURITY-AND-RELEASE.md says it is not deployed and needs a privacy review before enabling.
// No live caller invokes 'update-location' (verified by import/invoke graph, 2027-01-02).
// Kept as a 410 stub until the owner deletes this function directory and
// undeploys it — see dead-code-owner-deletions.md. Do not restore the old
// implementation from git history without a fresh review.
Deno.serve(() => new Response(JSON.stringify({error:'This endpoint is retired. Update the application.'}),{status:410,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}}));
