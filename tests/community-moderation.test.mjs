import assert from 'node:assert/strict';
import {handleAccountAPI} from '../worker/account-api.mjs';
import {membershipFixture} from './community-membership-fixture.mjs';
import {newId} from '../dist/workspace.mjs';
import {createOwnedMap,synchronizeIdeas} from '../dist/adoption.mjs';
import {createChildStatement} from '../dist/model.mjs';
import {accountChanges,ownedAccountRecords} from '../dist/account-model.mjs';

const {db,env,store,auth,owner,guest,third:admin,outsider:facilitator,calls}=await membershipFixture();
env.MODERATION_ADMIN_ID=admin.id;
const caps='community-safety-v1,community-workspace-v1,community-questionnaire-v1,community-conversations-v1';
const uuid=()=>crypto.randomUUID();
async function send(path,status=200,{person=admin,body,method=body?'POST':'GET',config=env,headers,backend=store}={}){
  const response=await handleAccountAPI(new Request(env.APP_ORIGIN+'/api/communities/'+path,{
    method,body:body&&JSON.stringify(body),headers:{origin:env.APP_ORIGIN,'content-type':'application/json',
      'X-Harmonious-Capabilities':caps,...headers}
  }),config,{store:backend,auth:auth(person)});
  const data=await response.json();
  assert.equal(response.status,status,path+' '+(data.error||''));
  assert.equal(response.headers.get('cache-control'),'no-store');
  if(status!==200)assert.deepEqual(Object.keys(data),['error']);
  return data;
}
const review=(action,input,status,options={})=>send('moderation/'+action,status,
  {body:{actorId:options.person?.id||admin.id,...input},...options});
const search={query:'',offset:0};
const oak=uuid(),river=uuid(),empty=uuid();
const sign=async(communityId,person,role='member')=>{
  const membershipId=uuid();
  await db.query('insert into harmonious_community_memberships(id,community_id,account_id,role) values ($1,$2,$3,$4)',
    [membershipId,communityId,person.id,role]);
  return {membershipId,permissionRevision:1};
};
const audit=async()=>(await db.query('select * from harmonious_community_audit order by created_at,id')).rows;
const without=(data,...values)=>{
  for(const value of values)assert(!JSON.stringify(data).includes(value),'Unexpected disclosure of '+value);
};
try{
  for(const [space,name] of [[oak,'Oak Street'],[river,'River Club'],[empty,'No shares']]){
    await db.query('insert into harmonious_communities(id,name) values($1,$2)',[space,name]);
    await sign(space,owner,'owner');
  }
  const member=await sign(oak,guest),inspector=await sign(oak,admin);
  await sign(oak,facilitator,'facilitator');
  const view=person=>send(oak+'/workspace?'+new URLSearchParams(person===guest?member:inspector),200,{person});
  const ws=(await view(guest)).workspace;
  const map=createOwnedMap(ws,{name:'Open spaces',ownerId:member.membershipId});
  map.visibility='private';
  const node=createChildStatement(map.nodes,'status',newId('node')).node;
  Object.assign(node,{title:'A library',summary:'Free to use',details:'Open Thursdays',
    sourceTitle:'Branch hours',sourceUrl:'https://library.example/hours'});
  map.nodes.push(node);synchronizeIdeas(ws,map);
  const changes=accountChanges(ownedAccountRecords(ws,member.membershipId).filter(r=>r.kind!=='profile'),new Map(),{});
  await send(oak+'/workspace',200,{method:'PUT',person:guest,body:{...member,changes}});
  const share=(visibility,expectedRevision)=>send(oak+'/sharing',200,{person:guest,
    body:{...member,mapId:map.id,visibility,expectedRevision}});
  const shared={...search,communityId:oak},inspect={communityId:oak,mapId:map.id};

  // The site owner's pinned, verified account is the only identity that
  // can inspect. A community role, report permission or grant cannot do so.
  const before=calls.length;
  for(const person of [owner,guest,facilitator,{...admin,testAccount:true},{...admin,email:''}]){
    await review('list',search,403,{person});
    await review('shared',shared,403,{person});
    await review('inspect',inspect,403,{person});
  }
  await review('inspect',inspect,401,{person:null});
  for(const config of [{...env,MODERATION_ADMIN_ID:owner.id},{...env,TEST_ACCOUNT_ADMIN_ID:owner.id},
    {...env,REPORT_ADMIN_ID:admin.id,MODERATION_ADMIN_ID:''}])await review('inspect',inspect,403,{config});
  for(const key of ['X-Harmonious-Participant','X-Harmonious-Grant-Version'])
    await review('inspect',inspect,403,{headers:{[key]:guest.id}});
  await review('inspect',inspect,404,{config:{...env,COMMUNITY_MAPS:'disabled'}});
  await review('inspect',inspect,409,{headers:{'X-Harmonious-Capabilities':'community-membership-v1'}});
  await review('inspect',{...inspect,actorId:owner.id},409);
  await review('inspect',inspect,403,{headers:{origin:'https://elsewhere.example'}});
  await send('moderation/inspect',405);
  await review('list?query=oops',search,400);
  await review('shared',{...shared,offset:-1},400);
  await review('list',{...search,query:'x'.repeat(101)},400);
  await review('inspect',{...inspect,communityId:null},400);
  await review('inspect',{...inspect,visibility:'private'},400);
  await review('inspect',{...inspect,mapId:''},400);
  assert.equal(calls.length,before);
  assert.deepEqual(await audit(),[]);

  assert.deepEqual(await review('list',search),{items:[],more:false});
  const unavailable=await review('inspect',inspect,404);
  assert.deepEqual(await review('inspect',{communityId:uuid(),mapId:map.id},404),unavailable);
  assert.deepEqual(await review('shared',{...shared,communityId:empty},404),unavailable);
  await share('shared',1);
  assert((await view(admin)).workspace.maps.some(m=>m.id===map.id));
  await store.block(guest.id,admin.id,true);
  without(await view(admin),map.id,node.title,member.membershipId);
  const ordinary=await view(admin),original=await view(guest);
  assert.deepEqual(await review('list',{...search,query:' oAk '}),{items:[{id:oak,name:'Oak Street'}],more:false});
  const result=await review('shared',{...shared,query:guest.name.toLowerCase()});
  assert.deepEqual(result,{communityId:oak,name:'Oak Street',items:[{id:map.id,name:map.name,owner:{name:guest.name}}],more:false});
  const data=await review('inspect',inspect);
  assert.deepEqual(data.nodes.at(-1),{title:node.title,summary:node.summary,details:node.details,
    sourceTitle:node.sourceTitle,sourceUrl:node.sourceUrl});
  without(data,guest.id,admin.id,member.membershipId,inspector.membershipId,node.id,'block','questionnaire');
  assert.deepEqual(await view(admin),ordinary);
  assert.deepEqual(await view(guest),original);
  assert.deepEqual(await review('inspect',{...inspect,communityId:river},404),unavailable);
  const records=await audit();
  assert.deepEqual(records.map(r=>r.action),['moderation-list','moderation-list','moderation-shared','moderation-inspect']);
  assert(records.every(r=>r.actor_id===admin.id&&r.community_id===(r.action==='moderation-list'?null:oak)));
  without(records,'oAk',guest.name.toLowerCase(),node.title,map.id,guest.id);

  // A failure to record the review must prevent release of the text.
  await db.exec(`reset role;
    create function public.fixture_no_audit() returns trigger language plpgsql as $$
      begin raise exception using errcode='PT403',message='Audit unavailable'; end $$;
    create trigger no_review before insert on harmonious_community_audit
      for each row execute function public.fixture_no_audit();
    set role service_role;`);
  without(await review('inspect',inspect,403),node.title,map.name);
  assert.deepEqual(await audit(),records);
  await db.exec('reset role;drop trigger no_review on harmonious_community_audit;drop function public.fixture_no_audit();set role service_role');
  await share('private',2);
  assert.deepEqual(await review('inspect',inspect,404),unavailable);
  await share('shared',3);

  // Inject malformed or retired records directly into the disposable
  // database. Even a draft mislabeled as shared must stay inaccessible.
  const seed=async(space,ownerId,name,extra={},kind='map')=>{
    const id=newId(kind);
    const value={...map,id,ownerId,name,visibility:'shared',...extra};
    await db.query('insert into harmonious_community_records(community_id,membership_id,kind,id,revision,content) values ($1,$2,$3,$4,1,$5)',
      [space,ownerId,kind,id,JSON.stringify(value)]);
    return id;
  };
  const oakId=member.membershipId;
  for(const id of [
    await seed(oak,oakId,'Hidden draft',{questionnaire:{status:'draft'}}),
    await seed(oak,oakId,'Hidden deletion',{deletedAt:'yesterday'}),
    await seed(oak,oakId,'Hidden ownership',{ownerId:inspector.membershipId}),
    await seed(oak,inspector.membershipId,'Hidden self'),
    await seed(oak,oakId,'Hidden message',{body:'Separate private exchange'},'discussion')
  ])assert.deepEqual(await review('inspect',{communityId:oak,mapId:id},404),unavailable);
  assert.deepEqual((await review('shared',{...shared,query:'Hidden'})).items,[]);
  const other=await sign(river,guest);
  const otherId=await seed(river,other.membershipId,'Another share',{
    questionnaire:{status:'submitted'},philosophyNodes:[{title:'Shared answer',details:'Shared note',questionnaireItem:'original-id'}]
  });
  const otherView=await review('inspect',{communityId:river,mapId:otherId});
  assert.equal(otherView.nodes.at(-1).details,'Shared note');
  without(otherView,'original-id','Hidden','Separate private exchange');
  await db.query("update harmonious_communities set status='archived' where id=$1",[river]);
  await review('inspect',{communityId:river,mapId:otherId},404);
  for(let i=0;i<25;i++)await seed(oak,oakId,'Same name');
  const first=await review('shared',shared),last=await review('shared',{...shared,offset:25});
  assert.equal(first.items.length,25);assert(first.more);assert(!last.more);assert.equal(last.items.length,1);
  assert.equal(new Set([...first.items,...last.items].map(item=>item.id)).size,26);
  for(const invalid of [{...data,communityId:river},{...data,id:otherId},{...data,nodes:[{...data.nodes[0],raw:'Private'}]}]){
    const denied=await review('inspect',inspect,503,{backend:{communitySafety:async()=>invalid}});
    without(denied,'Private',node.title,otherId);
  }
  await db.query('update harmonious_community_memberships set ended_at=now() where id=$1',[oakId]);
  assert.deepEqual(await review('list',search),{items:[],more:false});
  await review('inspect',inspect,404);
  console.log('Community moderation passed for pinned admin, read-only cross-block inspection, minimal audit, paging and withdrawal.');
}finally{await db.close();}
