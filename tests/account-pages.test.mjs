import assert from 'node:assert/strict';
import {fixture,alice,bob} from './facilitation-fixture.mjs';
import {initialAccountChanges,checkLegacyCapacity} from '../worker/account-policy.mjs';
import {accountWorkspace,saveAccountChanges} from '../worker/account-api.mjs';
import {readAccountSnapshot,SupabaseStore} from '../worker/supabase-store.mjs';
import {SCOPED_RECORDS_CAPABILITY} from '../dist/account-model.mjs';

const {db,store,env}=await fixture();
try{
  const add=initialAccountChanges(alice)[1];
  add.value.visibility='shared';
  await saveAccountChanges(store,alice.id,[add]);
  const edits=[{...add,expectedRevision:1}];
  const page=async input=>{
    const {p_actor,p_changes,p_after,p_limit}=input;
    const result=await db.query('select harmonious_account_snapshot($1,$2,$3,$4) as data',
      [p_actor,JSON.stringify(p_changes),p_after&&JSON.stringify(p_after),p_limit]);
    const {data}=result.rows[0];
    assert(data.records.length<=p_limit);
    return data;
  };
  const complete=await store.accountSnapshot(bob.id,edits);
  assert.equal(complete.records.length,6);
  assert.equal(complete.conflicts[0].id,add.id);
  for(const limit of [1,2,3,5,6,7]){
    let calls=0;
    const paged=await readAccountSnapshot(async input=>{calls++;return page(input);},bob.id,edits,limit);
    assert.deepEqual(paged,complete);
    assert.equal(calls,Math.ceil(complete.records.length/limit));
  }

  // A previously shared source on an earlier page goes private in the middle
  // of a read. Both the records and metadata of that generation must be lost.
  let starts=0,changed=false;
  const refreshed=await readAccountSnapshot(async input=>{
    if(!input.p_after)starts++;
    else if(!changed){
      changed=true;
      await saveAccountChanges(store,alice.id,[{...edits[0],value:{...add.value,visibility:'private'}}]);
    }
    return page(input);
  },bob.id,[],2);
  assert.equal(starts,2);
  assert.deepEqual(refreshed,await store.accountSnapshot(bob.id));
  assert(!JSON.stringify(refreshed).includes(add.id));
  assert.deepEqual(refreshed.conflicts,[]);

  let requests=0;
  await assert.rejects(()=>readAccountSnapshot(async input=>{
    const data=await page(input);
    data.revision=++requests;
    return data;
  },bob.id,[],2),e=>e.status===409);
  assert.equal(requests,8);
  await assert.rejects(()=>readAccountSnapshot(async()=>({revision:1,records:[add]}),bob.id),e=>e.status===503);
  let repeats=0;
  await assert.rejects(()=>readAccountSnapshot(async()=>{
    const next={kind:'profile',id:String(++repeats%2)};
    return {revision:1,records:[next],next};
  },bob.id),e=>e.status===503);
  assert.equal(repeats,3);
  await assert.rejects(()=>readAccountSnapshot(async()=>({revision:1,records:[],next:{kind:'profile',id:'stuck'}}),bob.id),e=>e.status===503);

  // Exercise the production adapter with a failed second page. Never retry
  // a scoped failure against the installation-wide function.
  let failed=0;
  const adapter=new SupabaseStore(env,async(url,options)=>{
    assert.equal(url,env.SUPABASE_URL+'/rest/v1/rpc/harmonious_account_snapshot');
    const input=JSON.parse(options.body);
    assert.equal(input.p_actor,bob.id);
    if(input.p_after){failed++;return Response.json({message:'unavailable'},{status:503});}
    return Response.json(await page({...input,p_limit:2}));
  });
  await assert.rejects(()=>accountWorkspace(adapter,bob),e=>e.status===503);
  assert.equal(failed,1);
}finally{
  await db.close();
}

const view={maps:[],participants:[],ideas:[],endorsements:[],definitions:[],discussions:[],argumentNodes:[],argumentEdges:[]};
const old={scopedRecordsCapable:false};
for(const [key,kind,limit] of [['ideas','idea',15000],['endorsements','endorsement',10000],
  ['discussions','discussion',10000],['argumentNodes','argument_node',2000],['argumentEdges','argument_edge',5000]]){
  const records=Array.from({length:limit},(_,i)=>({id:String(i)})),current={...view,[key]:records};
  const newRecord={kind,id:'new',expectedRevision:0};
  const update=e=>e.status===409&&e.code==='CLIENT_UPDATE_REQUIRED'&&e.requiredCapability===SCOPED_RECORDS_CAPABILITY;
  checkLegacyCapacity(current,old,[{kind,id:'0',expectedRevision:1}]);
  assert.throws(()=>checkLegacyCapacity(current,old,[newRecord]),update);
  records.push(newRecord);
  assert.throws(()=>checkLegacyCapacity(current,old),update);
  checkLegacyCapacity(current);
}
console.log('Account keyset pages preserve consistent revisions, restart on privacy changes and fail closed.');
