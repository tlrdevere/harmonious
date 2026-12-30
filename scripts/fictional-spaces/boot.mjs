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
// This module is bundled into a standalone exercise only. The two files
// have separate fictional rosters and no account provider or network access.
import {handleAccountAPI} from '../../worker/account-api.mjs';
import {AccountError} from '../../worker/account-policy.mjs';
import {accountKey} from '../../dist/account-model.mjs';
import {withMemoryActivity} from '../../tests/activity-memory-store.mjs';
import {seedWorld} from './seed.mjs';

export function openSpace({members,prompts,title,topics=[]}){
  const handoff='fictional-space:'+title+':'+location.pathname;
  // Only a deliberate switch carries work across a reload. A normal refresh
  // starts a fresh exercise. Consume the handoff before loading the editor.
  let saved;
  try{
    const raw=sessionStorage.getItem(handoff);
    sessionStorage.removeItem(handoff);
    if(raw)saved=JSON.parse(raw);
  }catch{/* Unavailable storage still allows a single-person walkthrough. */}
  const {snapshot,events,actors,index=0}=saved||seedWorld(members,prompts);
  const mutes=new Map((saved?.mutes||[]).map(([k,ids])=>[k,new Set(ids)]));
  const actor=actors[index];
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
  document.getElementById('demo-space').textContent=title+' · Fictional demo';
  const questions=document.getElementById('demo-topics');
  questions.hidden=!topics.length;
  for(const {item,question} of topics){
    const li=document.createElement('li');
    li.textContent=question+' (Q'+item+')';
    questions.querySelector('ul').append(li);
  }
  document.title=title+' · Harmonious offline demo';
  history.replaceState(null,'','#library=maps&home=1');
  function change(next){
    choose.value=String(index);
    if(next===index)return;
    const busy=document.querySelector('#storage-status[data-state="dirty"],dialog[open]');
    // Ask the editor's own draft guards before staging any handoff.
    if(busy||!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))){
      alert('Finish editing or close the open window before switching.');return;
    }
    if(next===null&&!confirm('Reset this fictional space? All changes in this demo will be lost.'))return;
    if(next===null){
      try{sessionStorage.removeItem(handoff);}catch{/* No handoff to clear. */}
    }else{
      try{
        sessionStorage.setItem(handoff,JSON.stringify({snapshot,actors,events,index:next,
          mutes:[...mutes].map(([k,ids])=>[k,[...ids]])}));
      }catch{
        alert('Switching members requires temporary tab storage. Your current exercise is still open.');return;
      }
    }
    location.reload();
  }
  choose.onchange=()=>change(Number(choose.value));
  document.getElementById('demo-reset').onclick=()=>change(null);
}
