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
import {fullAccountWorkspace,initialAccountChanges} from '../../worker/account-policy.mjs';
import {activityEventForChange} from '../../worker/activity-events.mjs';
import {PILOT_VERSION,startQuestionnaire,submitQuestionnaire} from '../../dist/questionnaire-model.mjs';
import {synchronizeIdeas} from '../../dist/adoption.mjs';
import {startComparisonThread} from '../../dist/workspace.mjs';
import {makeDiscussion} from '../../dist/discussion.mjs';

// A fresh, fictional personal workspace. The snapshot stays inside the local
// account store. Only pass a viewer's projected workspace and Activity to the UI.
export function seedWorld(members,prompts=[]){
  // The same fictional account can enter several independent exercises.
  const actors=members.map(({name,actorId=crypto.randomUUID()})=>({id:actorId,name:name.trim()}));
  if(new Set(actors.map(a=>a.id)).size!==actors.length)
    throw Error('Each fictional account can join a space only once.');
  if(actors.some(a=>!a.name)||new Set(actors.map(a=>a.name)).size!==actors.length)
    throw Error('Give every fictional person a distinct name.');
  const snapshot={revision:1,records:[]},events=[];
  function add(kind,value,ownerId){
    const row={kind,id:value.id,ownerId,revision:1,value};
    snapshot.records.push(row);
    return row;
  }

  // All the maps predate the messages. Leave gaps between messages so that
  // sorting on creation time preserves the order in every browser.
  const first=Date.now()-(prompts.length*2+1)*60000;
  const at=step=>new Date(first+step*60000).toISOString();
  for(const [i,actor] of actors.entries()){
    const {ratings,notes={}}=members[i];
    const answers=Object.fromEntries(Object.entries(ratings).map(([id,rating])=>[id,{rating,note:notes[id]??''}]));
    for(const id of Object.keys(notes))if(!Object.hasOwn(answers,id))answers[id]={note:notes[id]};
    const changes=initialAccountChanges(actor);
    const map=changes.find(c=>c.kind==='map').value;
    map.name=actor.name+' · My worldview';
    startQuestionnaire(map,PILOT_VERSION);
    submitQuestionnaire(map,answers);
    map.visibility='shared';
    map.updatedAt=at(-members.length+i);
    // Seed each original map independently. There are no copies or co-signs.
    const own={ideas:[]};
    synchronizeIdeas(own,map);
    for(const {kind,value} of changes)add(kind,value,actor.id);
    for(const idea of own.ideas){
      idea.versions[0].createdAt=map.updatedAt;
      add('idea',idea,actor.id);
    }
  }

  const ws=fullAccountWorkspace(snapshot);
  function post(actor,comparisonId,step,input){
    const message=makeDiscussion(ws,{kind:'interaction',comparisonId,...input},actor.id);
    message.createdAt=message.updatedAt=at(step);
    ws.discussions.push(message);
    const event=activityEventForChange(snapshot,null,add('discussion',message,actor.id));
    if(!event)throw Error('This fictional message has no recipient.');
    events.push({...event,id:String(events.length+1),createdAt:message.createdAt,read:false,suppressed:false});
    return message;
  }
  for(const [i,{from,to,item,ask,reply}] of prompts.entries()){
    const source=ws.maps[from],destination=ws.maps[to];
    if(!source||!destination||from===to||!ask?.trim())throw Error('Invalid fictional conversation '+(i+1)+'.');
    const node=destination.nodes.find(n=>n.questionnaireItem===item);
    if(!node)throw Error('Choose a non-Philosophy item on '+actors[to].name+'’s map. Item '+item+' is unavailable.');
    const target={type:'node',mapId:destination.id,nodeId:node.id};
    const previous=ws.comparisonThreads.length;
    const thread=startComparisonThread(ws,source.id,destination.id,actors[from].id,{createdAt:at(2*i)});
    if(ws.comparisonThreads.length>previous)add('comparison_thread',thread,thread.createdBy);
    const question=post(actors[from],thread.id,2*i,{
      action:'request_explanation',target,body:ask,interaction:{mode:'inquiry',options:[]}
    });
    if(reply?.trim())post(actors[to],thread.id,2*i+1,{
      action:'respond',target:{type:'entry',entryId:question.id},body:reply,
      interaction:{mode:'inquiry',options:['answer'],reference:target}
    });
  }
  return {snapshot,events,actors};
}
