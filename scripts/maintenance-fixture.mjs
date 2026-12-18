// Fictional edge response shared by the offline API and browser rehearsals.
export function maintenanceResponse(request){
  const headers={'Retry-After':'60','Cache-Control':'no-store','Content-Type':'application/json'};
  const body=request?.method==='HEAD'?null:JSON.stringify({
    error:'Harmonious is paused for maintenance. Please retry in a minute.'
  });
  return new Response(body,{status:503,headers});
}
