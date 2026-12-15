// Disposable private libraries for capacity tests. The four built-in accounts
// keep one starter each. No real database URL or credentials are accepted.
import assert from 'node:assert/strict';
import {fixture} from './facilitation-fixture.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';
import {exampleMap} from '../dist/data.mjs';

export const levels=[[10,101],[100,1000],[1000,10000],[10000,100000]];
export const reader=n=>({id:'55555555-5555-4555-8555-'+String(n).padStart(12,'0'),name:'Reader '+n});
const position=exampleMap().find(n=>n.id==='s1');

export async function scaleFixture(participants,maps){
  assert(participants>4&&maps>=participants);
  const f=await fixture(),{db}=f;
  try{
    const people=Array.from({length:participants-4},(_,i)=>reader(i+5));
    await db.exec('reset role');
    await db.query('insert into auth.users(id) select unnest($1::uuid[])',[people.map(p=>p.id)]);
    await db.exec('set role service_role');
    // Bulk setup is outside measurements. Keep batches small even for 100k maps.
    let rows=[];
    async function flush(){
      await db.query(`insert into public.harmonious_records(kind,id,owner_id,revision,content)
        select kind,content->>'id',owner,1,content from
        jsonb_to_recordset($1::jsonb) as r(kind text,owner uuid,content jsonb)`,[JSON.stringify(rows)]);
      rows=[];
    }
    for(const person of people){
      rows.push({kind:'profile',owner:person.id,content:person});
      if(rows.length===500)await flush();
    }
    // Insert wording before its maps so the deletion check during seeding
    // doesn't repeatedly scan the growing map table. All triggers stay on.
    const owner=n=>people[(n-5)%people.length],started=new Map();
    for(let n=10;n<=maps;n+=10){
      const actor=owner(n),map=initialAccountChanges(actor)[1].value,ws={ideas:[]};
      map.nodes.push({...position});
      synchronizeIdeas(ws,map);
      started.set(n,map);
      rows.push({kind:'idea',owner:actor.id,content:ws.ideas[0]});
      if(rows.length===500)await flush();
    }
    for(let n=5;n<=maps;n++){
      const actor=owner(n),map=started.get(n)||initialAccountChanges(actor)[1].value;
      map.name='Private example '+n;
      rows.push({kind:'map',owner:actor.id,content:map});
      if(rows.length===500)await flush();
    }
    if(rows.length)await flush();
    await db.exec('reset role; analyze public.harmonious_records; set role service_role');
    return f;
  }catch(error){
    await db.close();
    throw error;
  }
}
