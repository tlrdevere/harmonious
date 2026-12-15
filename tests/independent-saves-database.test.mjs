import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {alice,bob} from './accounts.test.mjs';
import {initialAccountChanges} from '../worker/account-policy.mjs';
import {exampleMap} from '../dist/data.mjs';
import {synchronizeIdeas} from '../dist/adoption.mjs';

const db=new PGlite(),migration='20261215050000_independent_saves.sql';
const apply=async file=>db.exec(await readFile('supabase/migrations/'+file,'utf8'));
const query=async(sql,args=[])=>(await db.query(sql,args)).rows[0];
const generation=async()=>(await query('select revision from public.harmonious_generation')).revision;
const snapshot=async()=>(await query('select public.harmonious_snapshot() as data')).data;
const strict='select public.harmonious_commit($1,$2,$3) as data';
const independent='select public.harmonious_commit_independent($1,$2,$3) as data';
const commit=async(sql,actor,revision,batch)=>(await query(sql,[actor.id,revision,JSON.stringify(batch)])).data;
const stale=e=>e.code==='PT409'&&e.message==='snapshot_changed';
const change=(kind,value,expectedRevision=0)=>({kind,id:value.id,value,expectedRevision});
const definition=(actor,id)=>change('definition',{id,authorId:actor.id,type:'definition',status:'active',
  versions:[{version:1,title:'Access',body:'The ability to take part.',createdAt:new Date().toISOString()}]});
function addPosition(map,revision){
  const ws={ideas:[]},value=structuredClone(map);
  value.nodes.push(exampleMap().find(n=>n.id==='s1'));
  synchronizeIdeas(ws,value);
  return [change('map',value,revision),change('idea',ws.ideas[0])];
}

try{
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key)');
  await db.query('insert into auth.users values ($1),($2)',[alice.id,bob.id]);
  for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')&&f<migration).sort())await apply(file);
  const a=initialAccountChanges(alice),b=initialAccountChanges(bob);
  await db.exec('set role service_role');
  await commit(strict,alice,await generation(),a);
  await commit(strict,bob,await generation(),b);
  const before=await snapshot();
  await db.exec('reset role');
  await apply(migration);
  assert.deepEqual(await snapshot(),before);
  const rename=(starter,name)=>change('map',{...starter[1].value,name},1);
  const aliceEdit=rename(a,'Alice notes'),bobEdit=rename(b,'Bob notes');
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    await assert.rejects(commit(independent,alice,before.revision,[aliceEdit]),e=>e.code==='42501');
    await db.exec('reset role');
  }
  await db.exec('set role service_role');
  const g=before.revision;
  for(const invalid of [null,-1,g+1])await assert.rejects(commit(independent,alice,invalid,[aliceEdit]),stale);
  await commit(strict,bob,g,[bobEdit]);
  await assert.rejects(commit(strict,alice,g,[aliceEdit]),stale);
  const afterBob=await snapshot();
  const profile=change('profile',{...alice,name:'Uncommitted'},1);
  const foreign=change('map',{...bobEdit.value,ownerId:alice.id},2);
  await assert.rejects(commit(independent,alice,g,[profile,foreign]),stale);
  await assert.rejects(commit(independent,alice,g+1,[profile,foreign]),e=>e.code==='PT403');
  assert.deepEqual(await snapshot(),afterBob,'A rejected batch must roll back its first edit');
  assert.equal((await commit(independent,alice,g,[aliceEdit])).revision,g+2);
  await assert.rejects(commit(independent,alice,g,[aliceEdit]),stale);

  // Seed historical identities and bank entries just below both limits.
  // Each competing commit changes the count without changing the map revision.
  const [map,idea]=addPosition(aliceEdit.value,2);
  for(const [record,limit] of [[idea,15000],[definition(alice,'entry'),2000]]){
    await db.query(`insert into public.harmonious_records(kind,id,owner_id,revision,content)
      select $1,'history-'||n,$2,1,$3::jsonb || jsonb_build_object('id','history-'||n)
      from generate_series(1,$4::integer) n`,[record.kind,alice.id,JSON.stringify(record.value),limit-1]);
    const observed=await generation();
    const batch=record.kind==='idea'?[map,record]:[profile,record];
    // Verify that the same stale batch still fits before the competing write.
    await db.transaction(async tx=>{
      await tx.exec('savepoint trial');
      const result=(await tx.query(independent,[alice.id,observed-1,JSON.stringify(batch)])).rows[0].data;
      assert.equal(result.revision,observed+1);
      await tx.exec('rollback to trial');
    });
    const winner=change(record.kind,{...record.value,id:'winner'});
    await commit(strict,alice,observed,[winner]);
    await assert.rejects(commit(independent,alice,observed,batch),stale);
    assert.equal(await generation(),observed+1);
    assert.equal((await query('select count(*) as n from public.harmonious_records where kind=$1',[record.kind])).n,limit);
    assert.equal((await query("select revision from public.harmonious_records where kind='map' and id=$1",[map.id])).revision,2);
    assert.equal((await query("select revision from public.harmonious_records where kind='profile' and id=$1",[alice.id])).revision,1);
  }

  // The same two additions for another author and origin must still fit.
  await db.exec('reset role; analyze public.harmonious_records; set role service_role');
  const revision=await generation();
  const pending=[...addPosition(bobEdit.value,2),definition(bob,'other-entry')];
  await db.transaction(async tx=>{
    const reads=async()=>(await tx.query(`select seq_tup_read+idx_tup_fetch as n from pg_stat_xact_user_tables
      where relname='harmonious_records'`)).rows[0].n;
    const baseline=await reads();
    const result=(await tx.query(independent,[bob.id,revision-1,JSON.stringify(pending)])).rows[0].data;
    assert.equal(result.revision,revision+1);
    assert.equal(Object.keys(result.revisions).length,3);
    assert((await reads())-baseline<100,'A save must skip unrelated histories and definitions');
  });
}finally{
  await db.close();
}
console.log('Independent save migration passed for permissions, generations, ownership, atomicity, scoped limits and read counts.');
