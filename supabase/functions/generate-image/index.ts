// Retired (PR1 audit finding 20): super-admin image generation via a paid upstream key + public bucket upload, with no UI caller.
// No live caller invokes 'generate-image' (verified by import/invoke graph, 2027-01-02).
// Kept as a 410 stub until the owner deletes this function directory and
// undeploys it — see dead-code-owner-deletions.md. Do not restore the old
// implementation from git history without a fresh review.
Deno.serve(() => new Response(JSON.stringify({error:'This endpoint is retired. Update the application.'}),{status:410,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}}));
