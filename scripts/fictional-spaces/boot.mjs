/*
The contents of this file are subject to the Common Public Attribution License Version
1.0 (the “License”); you may not use this file except in compliance with the License.
You may obtain a copy of the License at
https://github.com/tlrdevere/harmonious/blob/main/LICENSE.md. The License is based on
the Mozilla Public License Version 1.1 but Sections 14 and 15 have been added to cover
use of software over a computer network and provide for limited attribution for the
Original Developer. In addition, Exhibit A has been modified to be consistent with
Exhibit B.

Software distributed under the License is distributed on an “AS IS” basis, WITHOUT
WARRANTY OF ANY KIND, either express or implied. See the License for the specific
language governing rights and limitations under the License.

The Original Code is Harmonious.

The Original Developer is the Initial Developer.

The Initial Developer of the Original Code is Tyler DeVere. All portions of the code
written by Tyler DeVere are Copyright (c) 2026 Tyler DeVere. All Rights Reserved.

Exhibit B attribution: Based on Harmonious by Tyler DeVere
https://projectharmonious.app/
For previously released MIT material, see LICENSES/MIT.txt.
*/
// Only the standalone exercises and /practice use this entry. Each document
// binds its Worker adapter to a single fictional membership for its lifetime.
import {handleAccountAPI} from '../../worker/account-api.mjs';
import {AccountError} from '../../worker/account-policy.mjs';
import {accountKey} from '../../dist/account-model.mjs';
import {withMemoryActivity} from '../../tests/activity-memory-store.mjs';
import {seedWorld} from './seed.mjs';

export function openSpace(sample){
  openExercise(()=>({
    worlds:[{title:sample.title,topics:sample.topics,...seedWorld(sample.members,sample.prompts)}],
    world:0,index:0
  }),()=>[{world:0}]);
}

export function openExercise(create,memberships){
  // One handoff per tab and document. Never reuse a beta identifier, cookie,
  // snapshot or browser preference. Reload without a switch resets the demo.
  const handoff='fictional-space:v2:'+location.pathname;
  let saved;
  try{
    const raw=window.sessionStorage.getItem(handoff);
    window.sessionStorage.removeItem(handoff);
    if(raw)saved=JSON.parse(raw);
  }catch{/* With storage disabled a fresh exercise still works. */}
  const {worlds,world,index}=saved||create();
  const current=worlds[world];
  const {title,topics=[],snapshot,events,actors}=current;
  const actor=actors[index];
  const spaces=memberships(worlds,actor.id);
  const mutes=new Map((current.mutes||[]).map(([k,ids])=>[k,new Set(ids)]));
  const settings=new Map();
  globalThis.practiceStorage={
    getItem:key=>settings.get(key)??null,
    setItem:(key,value)=>settings.set(key,String(value)),
    removeItem:key=>settings.delete(key)
  };
  const store=withMemoryActivity({
    async snapshot(){return structuredClone(snapshot);},
    async commit(ownerId,revision,changes){
      if(revision!==snapshot.revision){
        const error=new AccountError('snapshot_changed',409);
        error.snapshotChanged=true;throw error;
      }
      const revisions={};
      for(const {kind,id,value} of changes){
        let row=snapshot.records.find(r=>r.kind===kind&&r.id===id);
        if(!row){row={kind,id,ownerId,revision:0};snapshot.records.push(row);}
        row.value=structuredClone(value);
        revisions[accountKey(kind,id)]=++row.revision;
      }
      return {revision:++snapshot.revision,revisions};
    }
  },{events,mutes});

  const env={APP_ORIGIN:'https://offline.invalid',SUPABASE_URL:'https://store.invalid',
    SUPABASE_PUBLISHABLE_KEY:'fictional',SUPABASE_SECRET_KEY:'fictional',SIGNUP_MODE:'public'};
  const auth={identify:async()=>({actor,cookies:[]})};
  globalThis.HARMONIOUS_ACCOUNTS=true;
  globalThis.HARMONIOUS_PRACTICE=Object.freeze({name:title});
  // Route only the operations needed for this exercise to the actual Worker
  // handler. All unsupported operations fail closed. CSP also forbids fetch.
  globalThis.offlineRequest=async(path,options={})=>{
    const url=new URL(path,env.APP_ORIGIN);
    if(url.origin!==env.APP_ORIGIN||!/^\/api\/(session|workspace|maps\/delete|comparisons|activity(\/(open|read|mute))?)$/.test(url.pathname))
      return Response.json({error:'This account action is unavailable in the fictional demo.'},{status:403});
    // Simulate the incoming Worker request. Browsers add Origin in transit,
    // and this local adapter never sends anything over the network.
    const {method,body}=new Request(url,options);
    const headers=new Headers(options.headers);
    headers.set('origin',env.APP_ORIGIN);
    return handleAccountAPI({url:url.href,method,body,headers},env,{auth,store});
  };
  const choose=document.getElementById('demo-person');
  for(const [i,p] of actors.entries()){
    const profile=snapshot.records.find(r=>r.kind==='profile'&&r.id===p.id);
    choose.add(new Option(profile.value.name,String(i)));
  }
  choose.value=String(index);
  const space=document.getElementById('demo-space');
  for(const entry of spaces)space.add(new Option(worlds[entry.world].title,String(entry.world)));
  space.value=String(world);
  space.disabled=spaces.length===1;
  if(worlds.length===1){
    space.parentElement.hidden=true;
    document.getElementById('demo-title').textContent=title+' · Fictional demo';
  }else if(space.disabled){
    const back=document.getElementById('demo-return');
    back.hidden=false;
    back.textContent='View as '+actors[0].name+' to switch spaces';
    back.onclick=()=>change(world,0);
  }
  const questions=document.getElementById('demo-topics');
  questions.hidden=!topics.length;
  for(const {item,question} of topics){
    const li=document.createElement('li');
    li.textContent=question+' (Q'+item+')';
    questions.querySelector('ul').append(li);
  }
  document.title=title+' · Harmonious practice';
  history.replaceState(null,'','#library=maps&home=1');
  function change(destination,next){
    choose.value=String(index);
    space.value=String(world);
    if(destination===world&&index===next)return;
    if(destination!==null){
      if(destination===world){
        if(!actors[next])return;
      }else if(!spaces.some(m=>m.world===destination&&m.index===next))return;
    }
    const busy=document.querySelector('#storage-status[data-state="dirty"],dialog[open]');
    // Ask the editor's own draft guards before staging any handoff.
    if(busy||!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))){
      alert('Finish editing or close the open window before switching.');return;
    }
    if(destination===null&&!confirm('Reset the demo? This discards your changes in all practice spaces.'))return;
    if(destination===null){
      try{window.sessionStorage.removeItem(handoff);}catch{/* No handoff to clear. */}
    }else{
      try{
        current.mutes=[...mutes].map(([k,ids])=>[k,[...ids]]);
        window.sessionStorage.setItem(handoff,JSON.stringify({worlds,world:destination,index:next}));
      }catch{
        alert('Switching members requires temporary tab storage. Your current exercise is still open.');return;
      }
    }
    location.reload();
  }
  choose.onchange=()=>change(world,Number(choose.value));
  space.onchange=()=>{
    const target=spaces.find(m=>String(m.world)===space.value);
    if(target)change(target.world,target.index);
    else space.value=String(world);
  };
  document.getElementById('demo-reset').onclick=()=>change(null,null);
}
