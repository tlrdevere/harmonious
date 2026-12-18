// Eight simultaneous private saves in one community. Real Worker handler + store + SQL, fake Auth and
// a loopback psql adapter instead of PostgREST. No hosted requests.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {withRecoverySandbox} from './recovery-sandbox.mjs';
import {prepareCommunitySandbox} from './community-sandbox.mjs';
import {accountChanges,accountKey,ownedAccountRecords} from '../dist/account-model.mjs';
import {addNode} from '../tests/accounts.test.mjs';
import {createOwnedMap} from '../dist/adoption.mjs';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {SupabaseStore} from '../worker/supabase-store.mjs';

const id=randomUUID(),members=Array.from({length:8},(_,i)=>{
  const membershipId=randomUUID(),actor={id:randomUUID(),name:'Reader',email:'person'+i+'@example.test'};
  const ws={maps:[],ideas:[],participants:[{id:membershipId,name:actor.name}]};
  const map=createOwnedMap(ws,{name:'Private map '+i,ownerId:membershipId});
  map.visibility='private';
  return {membershipId,actor,map};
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
    create function public.test_save(uuid,uuid,uuid,bigint,bigint,jsonb,text) returns jsonb
      language plpgsql security invoker as $$
      begin
        if $7 is not null then
          return public.harmonious_community_save_private($1,$2,$3,$4,$5,$6,$7);
        end if;
        return public.harmonious_community_save($1,$2,$3,$4,$5,$6);
      exception when sqlstate 'PT403' or sqlstate 'PT404' or sqlstate 'PT409' then
        return jsonb_build_object('code',SQLSTATE,'message',SQLERRM);
      end $$;`);
  // Each HTTP request gets its own counter and barrier. A barrier after
  // the first read forces even a very slow machine to reproduce the race.
  const perform=async({actor,membershipId},changes,afterRead)=>{
    let attempts=0,reads=0,independentAttempts=0,witness;
    const transport=async(url,{body,method})=>{
      assert.equal(method,'POST');
      const rpc=new URL(url).pathname.split('/').at(-1),p=JSON.parse(body);
      assert.equal(p.p_actor,actor.id);
      assert.equal(p.p_community,id);
      assert.equal(p.p_membership,membershipId);
      const args=`'${p.p_actor}','${p.p_community}','${p.p_membership}',${p.p_permission_revision}`;
      const read=rpc==='harmonious_community_workspace';
      let expr;
      if(read){
        assert.equal(p.p_after,null);
        expr=`public.harmonious_community_workspace(${args}, p_changes=>${json(p.p_changes)}, p_after=>null, p_limit=>${p.p_limit})`;
      }else{
        const independent=rpc==='harmonious_community_save_private';
        if(independent){
          independentAttempts++;
          assert.match(p.p_witness,/^[0-9a-f]{64}$/);
          assert.equal(p.p_witness,witness);
        }else assert.equal(rpc,'harmonious_community_save');
        attempts++;
        expr=`public.test_save(${args},${p.p_revision},${json(p.p_changes)},${independent?"'"+p.p_witness+"'":"null"})`;
      }
      const data=JSON.parse(await db.sql('set role service_role; select '+expr+';'));
      if(read){
        witness=data.privateWitness;
        reads++;
        await afterRead?.(data,reads);
      }
      return Response.json(data,{status:data.code?Number(data.code.slice(2)):200});
    };
    const store=new SupabaseStore(env,transport),auth={identify:async()=>({actor,cookies:[]})};
    const scope={membershipId,permissionRevision:1};
    const sharing=changes&&!Array.isArray(changes);
    const route=sharing?'sharing':changes?'workspace':'workspace?'+new URLSearchParams(scope);
    const body=changes?JSON.stringify({...scope,...(sharing?changes:{changes})}):undefined;
    const req=new Request(env.APP_ORIGIN+'/api/communities/'+id+'/'+route,{headers,method:sharing?'POST':changes?'PUT':'GET',body});
    const response=await handleAccountAPI(req,env,{store,auth});
    const data=await response.json();
    assert([200,404,409].includes(response.status),response.status+' '+JSON.stringify(data));
    assert(!JSON.stringify(data).includes('privateWitness'));
    if(witness)assert(!JSON.stringify(data).includes(witness));
    return {status:response.status,data,attempts,reads,independentAttempts};
  };

  const burst=async requests=>{
    const gate=Promise.withResolvers(),revisions=[];
    const timeout=setTimeout(()=>gate.reject(new Error('Missing concurrent snapshots')),20000).unref();
    const start=performance.now();
    try{
      const commands=await Promise.all(requests.map(({member,changes})=>perform(member,changes,({revision},count)=>{
        if(count!==1)return;
        assert(Number.isSafeInteger(revision));
        revisions.push(revision);
        if(revisions.length===requests.length)gate.resolve();
        return gate.promise;
      })));
      assert.equal(revisions.length,requests.length);
      assert.equal(new Set(revisions).size,1);
      return {commands,elapsedMs:Math.round(performance.now()-start)};
    }finally{clearTimeout(timeout);}
  };

  const read=async member=>{
    const response=await perform(member);
    assert.equal(response.status,200);
    const {workspace}=response.data;
    assert.deepEqual(workspace.maps.map(m=>m.id),[member.map.id]);
    assert.equal(workspace.maps[0].visibility,'private');
    for(const other of members)if(other!==member){
      assert(!JSON.stringify(response.data).includes(other.map.id));
      assert(!JSON.stringify(response.data).includes(other.membershipId));
    }
    return response.data;
  };
  async function independent(requests){
    const {commands,elapsedMs}=await burst(requests);
    const firstRequestSuccess=commands.filter(c=>c.status===200).length;
    const attempts=commands.map(c=>c.attempts);
    assert.equal(firstRequestSuccess,requests.length,'First HTTP request failed. SQL attempts '+attempts);
    for(const command of commands){
      assert.equal(command.independentAttempts,1);
      assert.equal(command.attempts,1);
      assert.equal(command.reads,1);
    }
    for(const {member,changes} of requests){
      const replay=await perform(member,changes);
      assert.equal(replay.status,200);
      assert.equal(replay.data.replayed,true);
      assert.equal(replay.attempts,0);
    }
    return {firstRequestSuccess,attempts,reads:commands.map(c=>c.reads),elapsedMs,replayed:requests.length};
  }

  const creation=await independent(members.map(member=>({member,
    changes:[{kind:'map',id:member.map.id,value:member.map,expectedRevision:0}]})));
  const additions=[];
  for(const member of members){
    const {workspace,actor,ownedKeys,revisions}=await read(member);
    const own=ws=>ownedAccountRecords(ws,actor.id,ownedKeys);
    const baseline=new Map(own(workspace).map(r=>[accountKey(r.kind,r.id),r.value]));
    const candidate=structuredClone(workspace);
    const node=addNode(candidate,actor,'Private idea '+member.map.name);
    candidate.maps[0].revision++;
    additions.push({member,node,changes:accountChanges(own(candidate),baseline,revisions)});
  }
  const edits=await independent(additions);
  for(const {member,node} of additions){
    const {workspace,revisions}=await read(member);
    assert.equal(revisions[accountKey('map',member.map.id)],2);
    assert.deepEqual(workspace.maps[0].nodes.filter(n=>n.parent!==null).map(n=>n.id),[node.id]);
    assert.deepEqual(workspace.ideas.map(i=>i.id),[node.ideaId]);
  }

  // A genuine same-map collision still rejects the losing edit. A stale
  // tab must never see the retryable busy message or overwrite the winner.
  const rename=(member,map,name)=>({member,changes:[{kind:'map',id:map.id,
    expectedRevision:2,value:{...map,name}}]});
  const [owner,guest]=members;
  const map=(await read(owner)).workspace.maps[0];
  const alternatives=['First tab','Second tab'].map(name=>rename(owner,map,name));
  const {commands}=await burst(alternatives);
  assert.deepEqual(commands.map(c=>c.status).sort(),[200,409]);
  const loser=commands.findIndex(c=>c.status===409);
  assert.notEqual(commands[loser].data.code,'community_busy');
  const stale=await perform(owner,alternatives[loser].changes);
  assert.equal(stale.status,409);
  assert.notEqual(stale.data.code,'community_busy');
  assert.equal(stale.attempts,0);
  const final=await read(owner);
  assert.equal(final.workspace.maps[0].name,alternatives[1-loser].changes[0].value.name);
  assert.equal(final.revisions[accountKey('map',map.id)],3);

  // Withdrawing a visible map changes the validation input. The Worker
  // must read again, discard the old context and check admission on retry.
  const before=(await read(guest)).workspace.maps[0];
  const share=async(visibility,expectedRevision)=>{
    const result=await perform(owner,{mapId:map.id,visibility,expectedRevision});
    assert.equal(result.status,200);
    assert.equal(result.independentAttempts,0);
  };
  await share('shared',3);
  const target={communityId:id,membershipId:owner.membershipId,permissionRevision:1,
    targetId:guest.membershipId,targetRevision:1};
  const removed=await perform(guest,rename(guest,before,'Forbidden edit').changes,async({records},count)=>{
    const visible=records.some(r=>r.kind==='map'&&r.id===map.id);
    if(count===1){
      assert(visible);
      return share('private',4);
    }
    assert.equal(count,2);
    assert(!visible);
    await db.sql(`set role service_role; select public.harmonious_community_membership(
      '${owner.actor.id}','remove',${json(target)});`);
  });
  assert.equal(removed.status,404);
  assert.deepEqual(Object.keys(removed.data),['error']);
  assert.equal(removed.reads,2);
  assert.equal(removed.attempts,2);
  assert.equal(removed.independentAttempts,2);
  assert.equal(await db.sql(`select count(*) from public.harmonious_community_records
    where id='${guest.map.id}' and revision=2 and content->>'name'='${guest.map.name}';`),'1');
  const stored=Number(await db.sql("select count(*) from public.harmonious_community_records where kind='map' and content->>'visibility'='private';"));
  const deadlocks=Number(await db.sql('select deadlocks from pg_stat_database where datname=current_database();'));
  assert.equal(stored,members.length);
  assert.equal(deadlocks,0);
  return {version,authors:members.length,creation,edits,staleConflicts:1,recheckedAfterWithdrawal:1,deniedAfterRemoval:1,finalStored:stored,deadlocks};
});
console.log(JSON.stringify(result));
