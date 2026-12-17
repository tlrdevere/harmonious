import {checkAvailability} from './check-availability.mjs';
import {clientAssets} from './client-assets.mjs';

const interval=5*60_000,grace=60_000;
const sensitive=new Set(['unexpected-session','signup-mode','cache']);
const validTime=at=>Number.isSafeInteger(at)&&at>=0;

// In-memory rehearsal. A separate clock calls watch even when check never runs.
// Scheduled slots are UTC milliseconds. The probe supplies only fixed reason
// codes, so no URL, response body or transport exception reaches the outbox.
export function availabilityMonitor({environment,firstDue,origin,expectedSignup,send}){
  if(!['staging','beta'].includes(environment)||!validTime(firstDue))throw Error('Invalid monitor setup.');
  let next=firstDue,missed=false,failures=0,sending=false;
  const pending=[],open=new Set();
  function alert(at,event,details={}){
    pending.push(Object.freeze({environment,at,event,...details}));
  }
  function watch(now){
    if(!validTime(now))throw Error('Invalid clock.');
    if(now<next+grace)return;
    if(!missed)alert(next+grace,'missed');
    missed=true;
    failures=0; // A skipped slot breaks the streak without clearing an open issue.
    next+=(1+Math.floor((now-next-grace)/interval))*interval;
  }
  async function check(due){
    if(!validTime(due)||(due-firstDue)%interval!==0)throw Error('Invalid check time.');
    if(due<next)return;
    watch(due);
    const result=await checkAvailability({origin,expectedSignup,send});
    if(due<next)return; // Late or duplicate result cannot clear a newer incident.
    next=due+interval;
    if(missed)alert(due,'resumed');
    missed=false;
    if(result.ok){
      if(open.size)alert(due,'recovered');
      open.clear();
      failures=0;
      return;
    }
    const {stage,reason}=result;
    const urgent=stage==='session'&&sensitive.has(reason);
    failures=urgent?0:failures+1;
    const key=urgent?reason:'outage';
    if(!open.has(key)&&(urgent||failures>=2)){
      open.add(key);
      alert(due,urgent?'privacy':'outage',{stage,reason});
    }
  }
  // A failed or unacknowledged delivery stays ahead of any later recovery.
  async function deliver(notify){
    if(sending)return false;
    sending=true;
    try{
      while(pending.length){
        if(await notify(pending[0])!==true)return false;
        pending.shift();
      }
      return true;
    }catch{return false;}
    finally{sending=false;}
  }
  return {check,watch,deliver};
}

async function rehearse(){
  const assets=await clientAssets(),events=[];
  let failure=false,mode='invite';
  const monitor=availabilityMonitor({environment:'staging',firstDue:0,
    origin:'https://rehearsal.example',expectedSignup:'invite',send:request=>{
      if(failure)return new Response(null,{status:503});
      const path=new URL(request.url).pathname;
      if(path==='/api/session')return Response.json({configured:true,actor:null,canManageTestAccounts:false,
        signup:{mode}},{headers:{'cache-control':'no-store'}});
      return new Response(assets[path].body,{headers:{'content-type':assets[path].type}});
    }});
  await monitor.check(0);
  failure=true;
  await monitor.check(interval);
  await monitor.check(2*interval);
  const retry=!(await monitor.deliver(()=>false));
  monitor.watch(3*interval+grace);
  failure=false;
  await monitor.check(4*interval);
  mode='public';
  await monitor.check(5*interval);
  mode='invite';
  await monitor.check(6*interval);
  const delivered=await monitor.deliver(({event})=>{events.push(event);return true;});
  return {ok:retry&&delivered&&events.join(',')==='outage,missed,resumed,recovered,privacy,recovered',events};
}

if(import.meta.main){
  const result=process.argv.length===2?await rehearse().catch(()=>({ok:false})):{ok:false};
  console.log(JSON.stringify({offline:true,...result}));
  if(!result.ok)process.exitCode=1;
}
