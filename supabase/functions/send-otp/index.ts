// Deprecated. Verification uses Supabase Auth; prescriptions use the authorized transactional RPC.
Deno.serve(() => new Response(JSON.stringify({error:'This endpoint is retired. Update the application.'}),{status:410,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}}));
