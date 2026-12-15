// Optional local check with independent backends, outside release verification.
// Run with Node from the repository root. Docker fetches the pinned official
// image if absent. There is no external database option, port or bind mount.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,readdir} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {initialAccountChanges,validateAccountChanges} from '../worker/account-policy.mjs';
import {saveAccountChanges} from '../worker/account-api.mjs';
import {reader} from '../tests/scale-fixture.mjs';
import {addNode} from '../tests/accounts.test.mjs';

const image='docker.io/library/postgres:17.7-bookworm@sha256:86e0b703649d7a792bd9243ee28afc9d8f7c6b2b5638077c9d6882d4d472bbfd';
const run=promisify(execFile);
const docker=(...args)=>run('docker',['--host=unix:///var/run/docker.sock',...args],{timeout:60000});
const people=Array.from({length:8},(_,i)=>reader(i+5));
const json=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`;
let container;
function sql(input){
  const result=docker('exec','-i',container,'psql','-XqAt','-h','/tmp','-U','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose');
  result.child.stdin.end(input);
  return result;
}
const query=async expression=>JSON.parse((await sql(`set role service_role; select ${expression};`)).stdout);
const snapshot=()=>query('public.harmonious_snapshot()');
function edit(state,person,name,addIdea=false){
  const map=state.records.find(r=>r.kind==='map'&&r.ownerId===person.id);
  const value={...structuredClone(map.value),name};
  const changes=[{kind:'map',id:map.id,expectedRevision:map.revision,value}];
  if(addIdea){
    const ws={maps:[value],ideas:structuredClone(state.records.filter(r=>r.kind==='idea'&&r.ownerId===person.id).map(r=>r.value))};
    const node=addNode(ws,person,name+' example');
    const idea=ws.ideas.find(i=>i.id===node.ideaId);
    changes.push({kind:'idea',id:idea.id,expectedRevision:0,value:idea});
  }
  return {actor:person.id,changes:validateAccountChanges(state,person.id,changes)};
}

// Hold the generation row until every writer is actively waiting on a lock.
// This avoids timing assumptions about process startup or database speed.
async function concurrent(rpc,state,writes){
  const {revision}=state;
  const gate=sql(`
    begin;
    select 1 from public.harmonious_generation where id for update;
    do $$
    declare deadline timestamptz:=clock_timestamp()+interval '15 seconds';
    begin
      loop
        perform pg_stat_clear_snapshot();
        exit when (select count(*) from pg_stat_activity where application_name='test_writer'
          and state='active' and wait_event_type='Lock')=${writes.length};
        if clock_timestamp()>deadline then raise exception 'Writers did not overlap'; end if;
        perform pg_sleep(0.01);
      end loop;
    end $$;
    commit;
  `);
  const ready=new Promise(resolve=>gate.child.stdout.once('data',resolve));
  await Promise.race([gate,ready]);
  const sessions=writes.map(({actor,changes})=>sql(`
    set role service_role;
    set application_name='test_writer';
    set statement_timeout='20s';
    select public.${rpc}('${actor}',${revision},${json(changes)});
  `));
  const [results]=await Promise.all([Promise.allSettled(sessions),gate]);
  for(const result of results)if(result.status==='rejected')assert.match(result.reason.stderr,/PT409:\s+snapshot_changed/);
  const saved=results.flatMap((r,i)=>r.status==='fulfilled'?[{...writes[i],result:JSON.parse(r.value.stdout)}]:[]);
  const after=await snapshot();
  assert.equal(after.revision,revision+saved.length);
  assert.equal(after.records.length,state.records.length+saved.flatMap(s=>s.changes).filter(c=>!c.expectedRevision).length);
  assert.deepEqual(saved.map(s=>s.result.revision).sort((a,b)=>a-b),saved.map((_,i)=>revision+i+1));
  for(const {actor,changes} of saved)for(const change of changes){
    const record=after.records.find(r=>r.kind===change.kind&&r.id===change.id);
    assert.equal(record.ownerId,actor);
    assert.equal(record.revision,change.expectedRevision+1);
    assert.deepEqual(record.value,change.value);
  }
  console.log(JSON.stringify({rpc,concurrentSessions:writes.length,recordsPerSave:writes[0].changes.length,initialGeneration:revision,
    firstAttemptSaves:saved.length,snapshotChanged:writes.length-saved.length}));
  return {saved,after};
}

async function checkSaves(){
  const migrations=(await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort();
  const setup=['create role anon; create role authenticated; create role service_role bypassrls;',
    'create schema auth; create table auth.users(id uuid primary key);'];
  for(const file of migrations)setup.push(await readFile('supabase/migrations/'+file,'utf8'));
  setup.push(`insert into auth.users values ${people.map(p=>`('${p.id}')`).join(',')}; set role service_role;`);
  for(const person of people)setup.push(`select public.harmonious_commit('${person.id}',
    (select revision from public.harmonious_generation where id),${json(initialAccountChanges(person))});`);
  await sql(setup.join('\n'));
  let state=await snapshot();
  const independent='harmonious_commit_independent';
  for(const [rpc,addIdea] of [['harmonious_commit',false],[independent,false],[independent,true]]){
    const writes=people.map(p=>edit(state,p,p.name+' revision '+state.revision,addIdea));
    const {saved,after}=await concurrent(rpc,state,writes);
    assert.equal(saved.length,rpc===independent?people.length:1);
    state=after;
  }
  const competing=['First tab','Second tab'].map(name=>edit(state,people[0],name,true));
  const {saved,after}=await concurrent(independent,state,competing);
  assert.equal(saved.length,1);
  const winner=saved[0],loser=competing.find(w=>w.changes!==winner.changes);
  // Revalidate the same batches through the actual Worker. Neither may issue
  // another write. The winning browser could have lost its first response.
  const store={accountSnapshot:(actor,changes)=>query(`public.harmonious_account_snapshot('${actor}',${json(changes)})`)};
  await assert.rejects(()=>saveAccountChanges(store,loser.actor,loser.changes),e=>e.status===409);
  const replay=await saveAccountChanges(store,winner.actor,winner.changes);
  assert.equal(replay.replayed,true);
  assert.deepEqual(replay.revisions,winner.result.revisions);
  assert.deepEqual(await snapshot(),after);
  console.log('Stale edit returned 409. Exact replay acknowledged without another write.');
}

try{
  container=(await docker('run','--detach','--rm','--network=none','--user=postgres','--read-only',
    '--tmpfs=/var/lib/postgresql/data:rw,nosuid,nodev,noexec,size=256m,mode=1777',
    '--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=16m,mode=1777',
    '--entrypoint=sh',image,'-c',`initdb -D "$PGDATA/db" --auth-local=peer --auth-host=reject >/dev/null &&
      exec postgres -D "$PGDATA/db" -k /tmp -c listen_addresses=`)).stdout.trim();
  for(let i=0;;i++){
    try{await docker('exec',container,'pg_isready','-q','-h','/tmp');break;}
    catch(error){if(i>=80)throw error;await sleep(100);}
  }
  await checkSaves();
}finally{
  if(container)await docker('stop',container);
}
