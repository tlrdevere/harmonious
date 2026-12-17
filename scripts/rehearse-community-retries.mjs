// Eight simultaneous private saves in one community. Real Worker handler + store + SQL, fake Auth and
// a loopback psql adapter instead of PostgREST. No hosted requests.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {withRecoverySandbox} from './recovery-sandbox.mjs';
import {prepareCommunitySandbox} from './community-sandbox.mjs';
import {createOwnedMap} from '../dist/adoption.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {SupabaseStore} from '../worker/supabase-store.mjs';

const id=randomUUID(),members=Array.from({length:8},(_,i)=>{
  const membershipId=randomUUID(),actor={id:randomUUID(),name:'Reader',email:'person'+i+'@example.test'};
  const ws={maps:[],ideas:[],participants:[{id:membershipId,name:actor.name}]};
  const map=createOwnedMap(ws,{name:'Private map '+i,ownerId:membershipId});
  map.visibility='private';
  return {membershipId,actor,map,attempts:0};
});
const env={APP_ORIGIN:'https://harmonious.example',SUPABASE_URL:'https://fixture.supabase.co',
  SUPABASE_PUBLISHABLE_KEY:'public-test',SUPABASE_SECRET_KEY:'server-test',COMMUNITY_MAPS:'enabled',
  COMMUNITY_INVITE_KEY:randomUUID(),SIGNUP_MODE:'public'};
const headers={origin:env.APP_ORIGIN,'content-type':'application/json',
  'X-Harmonious-Capabilities':'community-workspace-v1,community-membership-v1,community-conversations-v1,community-questionnaire-v1,community-safety-v1'};
const json=v=>"'"+JSON.stringify(v).replaceAll("'","''")+"'::jsonb";
const result=await withRecoverySandbox(async({source:db})=>{
  const {version}=await prepareCommunitySandbox(db);
  await db.sql(`insert into auth.users(id) values ${members.map(p=>"('"+p.actor.id+"')").join(',')};
    insert into public.harmonious_records(kind,id,owner_id,revision,content)
      select 'profile',id::text,id,1,jsonb_build_object('id',id,'name','Reader') from auth.users;
    insert into public.harmonious_communities(id,name) values ('${id}','Oak');
    insert into public.harmonious_community_memberships(community_id,id,account_id,role) values
      ${members.map((p,i)=>`('${id}','${p.membershipId}','${p.actor.id}','${i?'member':'owner'}')`).join(',')};
    create function public.test_save(uuid,uuid,uuid,bigint,bigint,jsonb) returns jsonb
      language plpgsql security invoker as $$
      begin
        return public.harmonious_community_save($1,$2,$3,$4,$5,$6);
      exception when sqlstate 'PT403' or sqlstate 'PT404' or sqlstate 'PT409' then
        return jsonb_build_object('code',SQLSTATE,'message',SQLERRM);
      end $$;`);
  const gate=Promise.withResolvers(),first=new Set(),revisions=new Set();
  const timeout=setTimeout(()=>gate.reject(new Error('Eight concurrent initial snapshots required')),20000).unref();
  const transport=async(url,{body,method})=>{
    assert.equal(method,'POST');
    const rpc=new URL(url).pathname.split('/').at(-1),p=JSON.parse(body);
    const member=members.find(m=>m.actor.id===p.p_actor);
    assert.equal(p.p_community,id);
    assert.equal(member.membershipId,p.p_membership);
    const args=`'${p.p_actor}','${p.p_community}','${p.p_membership}',${p.p_permission_revision}`;
    const read=rpc==='harmonious_community_workspace';
    let expr;
    if(read) {
      assert.equal(p.p_after,null);
      expr=`public.harmonious_community_workspace(${args}, p_changes=>${json(p.p_changes)}, p_after=>null, p_limit=>${p.p_limit})`;
    } else {
      assert.equal(rpc,'harmonious_community_save');
      member.attempts++;
      expr=`public.test_save(${args},${p.p_revision},${json(p.p_changes)})`;
    }
    const data=JSON.parse(await db.sql('set role service_role; select '+expr+';'));
    if(read&&!first.has(p.p_actor)){
      first.add(p.p_actor);
      revisions.add(data.revision);
      if(first.size===members.length){clearTimeout(timeout);gate.resolve();}
      await gate.promise;
    }
    return Response.json(data,{status:data.code?Number(data.code.slice(2)):200});
  };
  const store=new SupabaseStore(env,transport);
  const perform=async({actor,membershipId,map},reading=false)=>{
    const auth={identify:async()=>({actor,cookies:[]})};
    const scope={membershipId,permissionRevision:1};
    const url=env.APP_ORIGIN+'/api/communities/'+id+'/workspace'+(reading?'?'+new URLSearchParams(scope):'');
    const input={...scope,changes:[{kind:'map',id:map.id,value:map,expectedRevision:0}]};
    const req=new Request(url,{headers,method:reading?'GET':'PUT',body:reading?undefined:JSON.stringify(input)});
    const response=await handleAccountAPI(req,env,{store,auth});
    const data=await response.json();
    assert([200,409].includes(response.status),response.status+' '+JSON.stringify(data));
    return {status:response.status,data};
  };
  const commands=await Promise.all(members.map(p=>perform(p)));
  const attempts=members.map(p=>p.attempts),conflicts=members.filter((m,i)=>commands[i].status===409);
  assert.equal(revisions.size,1);
  for(const p of conflicts){
    assert.equal(p.attempts,4);
    assert.equal((await perform(p)).status,200);
  }
  for(const p of members){
    const view=await perform(p,true);
    assert.equal(view.status,200);
    assert.deepEqual(view.data.workspace.maps.map(m=>m.id),[p.map.id]);
    assert.equal((await perform(p)).data.replayed,true);
  }
  const stored=Number(await db.sql("select count(*) from public.harmonious_community_records where kind='map' and revision=1 and content->>'visibility'='private';"));
  const deadlocks=Number(await db.sql('select deadlocks from pg_stat_database where datname=current_database();'));
  assert.equal(stored,8);
  assert.equal(deadlocks,0);
  return {version,authors:members.length,initialRevisions:revisions.size,attempts,
    firstRequestSuccess:members.length-conflicts.length,manualRetries:conflicts.length,
    finalStored:stored,replayed:members.length,deadlocks};
});
console.log(JSON.stringify(result));
