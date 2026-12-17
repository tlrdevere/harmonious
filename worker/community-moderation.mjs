import {AccountError} from './account-policy.mjs';
import {accountBody} from './account-auth.mjs';
import {safetySettings} from './member-safety.mjs';
import {membershipConfigured,membershipEnabled} from './community-membership.mjs';
import {fields,uuid,text} from './community-api.mjs';

const commands={
  list:['query','offset'],
  shared:['communityId','query','offset'],
  inspect:['communityId','mapId']
};
const invalid=()=>new AccountError('Check the community inspection request.',400);
const nodeFields=['title','summary','details','sourceTitle','sourceUrl'];
const node=n=>fields(n,...nodeFields)&&nodeFields.every(key=>typeof n[key]==='string');
const summary=m=>text(m.id,200)&&text(m.name,100)&&fields(m.owner,'name')&&text(m.owner.name,100);

// A moderation response contains display text, never membership IDs,
// questionnaire drafts, discussion entries, placement links or block status.
// Reject unexpected fields even when a newer database supplies them.
function validResult(action,input,data){
  if(action==='inspect')
    return fields(data,'communityId','communityName','id','name','owner','nodes')&&summary(data)
      &&data.communityId===input.communityId&&data.id===input.mapId&&text(data.communityName,100)
      &&Array.isArray(data.nodes)&&data.nodes.every(node);
  if(!Array.isArray(data?.items)||data.items.length>25||typeof data.more!=='boolean')return false;
  if(action==='list')
    return fields(data,'items','more')&&data.items.every(c=>fields(c,'id','name')&&uuid(c.id)&&text(c.name,100));
  return fields(data,'communityId','name','items','more')&&data.communityId===input.communityId&&text(data.name,100)
    &&data.items.every(m=>fields(m,'id','name','owner')&&summary(m));
}

export async function handleCommunityModeration(request,env,actor,store,declared){
  const {pathname,search}=new URL(request.url),action=pathname.split('/').at(-1);
  if(!membershipConfigured(env)||!Object.hasOwn(commands,action))throw new AccountError('Not found.',404);
  if(!membershipEnabled(env,actor)||!safetySettings(env,actor).inspector||
    request.headers.has('X-Harmonious-Participant')||request.headers.has('X-Harmonious-Grant-Version'))
    throw new AccountError('This review is unavailable.',403);
  if(request.method!=='POST')throw new AccountError('Method not allowed.',405);
  if(!declared.includes('community-safety-v1'))throw new AccountError('Refresh Harmonious to review shared maps.',409);
  const body=await accountBody(request,4096);
  if(search||!fields(body,'actorId',...commands[action]))throw invalid();
  const {actorId,...input}=body;
  if(actorId!==actor.id)throw new AccountError('Your signed-in account changed. Reopen Harmonious.',409);
  if(action!=='list'&&!uuid(input.communityId))throw invalid();
  if(action==='inspect'){
    if(!text(input.mapId,200))throw invalid();
  }else{
    if(typeof input.query!=='string'||input.query.length>100||input.query.includes('\0')
      ||!Number.isSafeInteger(input.offset)||input.offset<0)throw invalid();
    input.query=input.query.trim();
  }
  const result=await store.communitySafety(actor.id,'moderation',action,input);
  if(!validResult(action,input,result))throw new AccountError('Could not verify the review. Try again.',503);
  return result;
}
