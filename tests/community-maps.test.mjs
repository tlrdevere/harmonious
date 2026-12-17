import assert from 'node:assert/strict';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {communityFixture} from './community-fixture.mjs';

const f=await communityFixture();
const {db,env,store,auth,beta,oak,river,alice,bob,dual,outsider,calls}=f;
const id=()=>crypto.randomUUID();
const rows=async(sql,args=[])=>(await db.query(sql,args)).rows;
const mapState=()=>rows('select * from harmonious_community_maps order by id');
async function administer(sql,args=[]){
  await db.exec('reset role');
  try{return await rows(sql,args);}finally{await db.exec('set role service_role');}
}
async function request(actor,space,status=200,{body,headers,method=body?'PUT':'GET',config=env,query='',source=store}={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/communities/'+space+'/maps'+query,{
    method,headers:{origin:env.APP_ORIGIN,'content-type':'application/json','X-Harmonious-Capabilities':'community-maps-v1',...headers},
    body:body&&JSON.stringify(body)
  }),config,{auth:auth(actor),store:source});
  const data=await response.json();
  assert.equal(response.status,status,actor?.name+' '+method+' '+JSON.stringify(data).slice(0,195));
  assert.equal(response.headers.get('cache-control'),'no-store');
  if(status!==200)assert.deepEqual(Object.keys(data),['error']);
  return data;
}
const batch=({membershipId,permissionRevision},...changes)=>({membershipId,permissionRevision,changes});
const write=async(actor,view,change,status=200)=>request(actor,view.communityId,status,{body:batch(view,change)});
const create=title=>({action:'create',requestId:id(),name:'Same title',nodes:[{frame:'status',title}]});
const modify=(map,action,extra={})=>({action,mapId:map.id,expectedRevision:map.revision,...extra});
const edit=(map,nodes)=>modify(map,'edit',{name:map.name,nodes});
const query=({membershipId,permissionRevision,next})=>'?'+new URLSearchParams({membershipId,permissionRevision,after:next});

try{
  const initial=await beta.snapshot();
  const events=()=>rows('select * from harmonious_activity_events order by id');
  const beforeEvents=await events();
  await request(null,oak,401);
  for(const flag of [undefined,'false','true'])await request(alice,oak,404,{config:{...env,COMMUNITY_MAPS:flag}});
  await request(alice,oak,409,{headers:{'X-Harmonious-Capabilities':'facilitation-v1'}});
  await request({...dual,testAccount:true},oak,403);
  for(const header of ['X-Harmonious-Participant','X-Harmonious-Grant-Version'])
    await request(dual,oak,403,{headers:{[header]:alice.id}});
  await request(alice,oak,403,{body:{},headers:{origin:'https://another.example'}});
  await request(alice,oak,405,{method:'POST',body:{}});
  await request(alice,oak,400,{query:'?actorId='+dual.id});
  assert.deepEqual(calls,[]);

  const unavailable=await request(outsider,oak,404);
  assert.deepEqual(await request(outsider,id(),404),unavailable);
  assert.deepEqual(await request(bob,oak,404),unavailable);
  assert.deepEqual(await request(alice,river,404),unavailable);
  const a=await request(alice,oak),b=await request(bob,river),sam=await request(dual,oak);
  assert.deepEqual(a.maps,[]);
  const oakCreate=create('Only in Oak'),riverCreate=create('Only in River');
  const receipt=await write(alice,a,oakCreate);
  assert.deepEqual(await write(alice,a,oakCreate),receipt);
  await write(alice,a,{...oakCreate,name:'Different request'},409);
  await write(bob,b,riverCreate);
  const [left]=(await request(alice,oak)).maps,[right]=(await request(bob,river)).maps;
  assert.equal(left.visibility,'private');
  assert(left.owned);
  assert.deepEqual(receipt.changes,[{id:left.id,revision:1}]);
  assert.deepEqual((await request(dual,oak)).maps,[]);
  await write(alice,a,modify(left,'share'));
  await write(bob,b,modify(right,'share'));
  const visible=await request(dual,oak),[shared]=visible.maps;
  assert.deepEqual(visible.maps,[{...left,owned:false,visibility:'shared',revision:2}]);
  assert(!JSON.stringify(visible).includes('River'));
  assert(!JSON.stringify(visible).includes(alice.id));
  assert(!JSON.stringify(visible).includes(a.membershipId));
  assert(!JSON.stringify(visible).includes(oakCreate.requestId));
  assert.equal((await request(dual,river)).maps[0].id,right.id);

  // Reject an incompatible or malformed RPC response instead of exposing
  // new fields, hidden maps or a continuation from another space.
  for(const page of [
    {...visible,communityId:river},{...visible,participants:[bob.id]},
    {...visible,maps:[{...shared,visibility:'private'}]},
    {...visible,maps:[{...shared,nodes:[{...shared.nodes[0],privateNote:'Other account'}]}]},
    {...visible,next:right.id},{...visible,maps:[shared,shared]}
  ])await request(dual,oak,503,{source:{communityMaps:async()=>page}});
  await request(alice,oak,503,{body:batch(a,oakCreate),source:{
    commitCommunityMaps:async()=>({...receipt,unrelatedMap:right})
  }});

  // Only a map owner can change the map. No participant or community ID
  // supplied in place of the current admission can confer that right.
  const prior=await mapState();
  for(const actor of [outsider,bob,dual])
    assert.deepEqual(await write(actor,a,modify(shared,'withdraw'),404),unavailable);
  assert.deepEqual(await write(dual,sam,modify(shared,'withdraw'),404),unavailable);
  await write(alice,a,modify(left,'withdraw'),409);
  await write(alice,a,oakCreate,409);
  await write(alice,a,edit(shared,right.nodes),404);
  await write(alice,a,edit(shared,[...left.nodes,...left.nodes]),404);
  for(const change of [
    {...create('X'),visibility:'shared'}, {...create('X'),ownerId:alice.id},
    {...create('X'),nodes:right.nodes}, {...create('X'),nodes:[{frame:'status',title:'X',copiedFrom:right.id}]},
    {...edit(shared,left.nodes),communityId:river},edit(shared,[{frame:'invalid',title:'X'}]),
    {...modify(shared,'withdraw'),nodes:[]}, {...modify(shared,'share'),expectedRevision:0}
  ])await write(alice,a,change,400);
  await request(alice,oak,404,{body:batch(a,modify(shared,'withdraw'),modify(right,'share'))});
  assert.deepEqual(await mapState(),prior);
  assert.deepEqual(await events(),beforeEvents);
  assert.deepEqual(await beta.snapshot(),initial);

  // Preserve the existing node's identity, and allocate new IDs for additions.
  await write(alice,a,edit(shared,[{...left.nodes[0],title:'Updated'}, {frame:'goal',title:'More shade'}]));
  const [changed]=(await request(dual,oak)).maps;
  assert.equal(changed.nodes[0].id,left.nodes[0].id);
  assert.equal(changed.nodes[0].title,'Updated');
  assert.notEqual(changed.nodes[0].id,changed.nodes[1].id);
  await write(alice,a,modify(changed,'withdraw'));
  assert.deepEqual((await request(dual,oak)).maps,[]);
  await write(alice,a,modify((await request(alice,oak)).maps[0],'share'));

  // Even the owner cannot inspect a private member map. Existing two-way
  // blocks prevent both directions of ordinary access in a shared space.
  await write(dual,sam,create('Sam private'));
  assert.equal((await request(alice,oak)).maps.length,1);
  const mine=(await request(dual,oak)).maps.find(m=>m.owned);
  await write(dual,sam,modify(mine,'share'));
  assert.equal((await request(alice,oak)).maps.length,2);
  await beta.block(dual.id,alice.id,true);
  for(const person of [dual,alice]){
    const view=await request(person,oak);
    assert.equal(view.maps.length,1);
    assert(view.maps[0].owned);
  }
  assert.equal((await request(dual,river)).maps.length,1);
  await beta.block(dual.id,alice.id,false);

  // The next page requires both a still-visible cursor and a current
  // membership. No record from another community can act as a cursor.
  await administer(`insert into harmonious_community_maps(community_id,membership_id,visibility,content)
    select $1,$2,'shared',jsonb_build_object('name','Oak '||n,'nodes','[]'::jsonb) from generate_series(1,30) n`,[oak,a.membershipId]);
  const page=await request(dual,oak);
  assert.equal(page.maps.length,25);
  assert.equal(page.next,page.maps.at(-1).id);
  const end=await request(dual,oak,200,{query:query(page)});
  assert.equal(end.next,null);
  assert.equal(new Set([...page.maps,...end.maps].map(m=>m.id)).size,32);
  const remaining=(await rows('select id from harmonious_community_maps where membership_id=$1 order by id',
    [a.membershipId])).map(m=>m.id);
  assert.equal(remaining.length,31);
  async function allRemaining(person){
    const first=await request(person,oak);
    const last=await request(person,oak,200,{query:query(first)});
    assert.equal(last.next,null);
    assert.deepEqual([...first.maps,...last.maps].map(m=>m.id),remaining);
    return first;
  }
  await request(dual,oak,404,{query:query({...page,next:right.id})});
  await request(dual,river,404,{query:query(page)});
  await administer('update harmonious_community_memberships set permission_revision=permission_revision+1 where id=$1',[sam.membershipId]);
  await request(dual,oak,404,{query:query(page)});
  await write(dual,sam,create('Stale'),404);
  const current=await request(dual,oak);
  await administer('update harmonious_community_memberships set ended_at=now() where id=$1',[sam.membershipId]);
  await request(dual,oak,404);
  await write(dual,current,modify({...mine,revision:2},'withdraw'),404);
  await allRemaining(alice);
  await administer("insert into harmonious_community_memberships(community_id,account_id,role) values ($1,$2,'facilitator')",[oak,dual.id]);
  const rejoined=await allRemaining(dual);
  assert.notEqual(rejoined.membershipId,current.membershipId);
  assert(rejoined.maps.every(m=>!m.owned&&m.id!==mine.id));
  await write(dual,current,create('Stale period'),404);
  await write(dual,rejoined,modify({...mine,revision:2},'share'),404);
  await write(dual,rejoined,modify(rejoined.maps[0],'withdraw'),404);
  // A page can no longer be continued from a now-private cursor.
  await write(alice,a,modify(rejoined.maps.at(-1),'withdraw'));
  await request(dual,oak,404,{query:query(rejoined)});
  await administer("update harmonious_communities set status='archived' where id=$1",[oak]);
  await request(alice,oak,404);
  await write(dual,rejoined,create('After archive'),404);
  assert.equal((await request(dual,river)).maps.length,1);
  const riverAdmission=await request(dual,river);
  await administer('update harmonious_community_memberships set ended_at=now() where id=$1',[b.membershipId]);
  await request(dual,river,404);
  await write(dual,riverAdmission,create('Owner missing'),404);
  assert.deepEqual(await events(),beforeEvents);
  console.log('Community isolation passed for reads, writes, blocking, revisions, paging, rejoining and archival.');
}finally{await db.close();}
