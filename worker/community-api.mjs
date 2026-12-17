import {AccountError} from './account-policy.mjs';
import {accountBody} from './account-auth.mjs';

export const COMMUNITY_CAPABILITY='community-maps-v1';
export const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
export const revision=value=>Number.isSafeInteger(value)&&value>0;
export const text=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max&&!value.includes('\0');
export const fields=(value,...names)=>value&&typeof value==='object'&&!Array.isArray(value)
  &&Object.keys(value).length===names.length&&names.every(name=>Object.hasOwn(value,name));
const statement=node=>['status','action','goal'].includes(node.frame)&&text(node.title,300);
const savedNode=node=>fields(node,'id','frame','title')&&uuid(node.id)&&statement(node);
function requireValid(ok){
  if(!ok)throw new AccountError('Check the community map request.',400);
}

// This proof accepts only first-level statements in the three existing frames.
// No ownership, links, copies, questionnaire or arbitrary workspace payloads.
function validateBatch(input){
  requireValid(fields(input,'membershipId','permissionRevision','changes')&&uuid(input.membershipId)
    &&revision(input.permissionRevision)&&Array.isArray(input.changes)&&input.changes.length>=1&&input.changes.length<=25);
  const seen=new Set();
  for(const change of input.changes){
    const action=change?.action;
    if(action==='create'){
      requireValid(input.changes.length===1&&fields(change,'action','requestId','name','nodes')&&uuid(change.requestId));
    }else{
      requireValid(uuid(change?.mapId)&&revision(change.expectedRevision)&&!seen.has(change.mapId));
      seen.add(change.mapId);
      if(action==='share'||action==='withdraw'){
        requireValid(fields(change,'action','mapId','expectedRevision'));
        continue;
      }
      requireValid(action==='edit'&&fields(change,'action','mapId','expectedRevision','name','nodes'));
    }
    requireValid(text(change.name,100)&&Array.isArray(change.nodes)&&change.nodes.length<=100);
    for(const node of change.nodes){
      requireValid(fields(node,'frame','title')&&statement(node)||action==='edit'&&savedNode(node));
    }
  }
}

// Keep the v1 response closed even if a later RPC adds private fields.
// A bad page must never turn into an empty or partially usable library.
function validPage(page,communityId,cursor){
  if(!fields(page,'communityId','membershipId','permissionRevision','maps','next')
    ||page.communityId!==communityId||!uuid(page.membershipId)||!revision(page.permissionRevision)
    ||!Array.isArray(page.maps)||page.maps.length>25)return false;
  if(cursor&&(cursor.membershipId!==page.membershipId||cursor.permissionRevision!==page.permissionRevision))return false;
  let previous=cursor?.after??'';
  for(const map of page.maps){
    if(!fields(map,'id','owned','revision','visibility','name','nodes')
      ||!uuid(map.id)||map.id<=previous||!revision(map.revision)||typeof map.owned!=='boolean'
      ||!(map.visibility==='shared'||map.visibility==='private'&&map.owned)
      ||!text(map.name,100)||!Array.isArray(map.nodes)||map.nodes.length>100||!map.nodes.every(savedNode))return false;
    previous=map.id;
  }
  return page.next===null||page.maps.length===25&&page.next===previous;
}

export async function handleCommunityMaps(request,env,actor,store,declared){
  const {pathname,searchParams}=new URL(request.url);
  const match=/^\/api\/communities\/([^/]+)\/maps$/.exec(pathname);
  if(env.COMMUNITY_MAPS!=='enabled'||!uuid(match?.[1]))throw new AccountError('Not found.',404);
  if(actor.testAccount||request.headers.has('X-Harmonious-Participant')||request.headers.has('X-Harmonious-Grant-Version'))
    throw new AccountError('Use your own account to open a community.',403);
  if(!declared.includes(COMMUNITY_CAPABILITY))throw new AccountError('This action requires an updated client.',409);
  const communityId=match[1];
  if(request.method==='GET'){
    let cursor=null;
    if(searchParams.size){
      const after=searchParams.get('after'),membershipId=searchParams.get('membershipId');
      const permissionRevision=Number(searchParams.get('permissionRevision'));
      requireValid(searchParams.size===3&&uuid(after)&&uuid(membershipId)&&revision(permissionRevision));
      cursor={after,membershipId,permissionRevision};
    }
    const result=await store.communityMaps(actor.id,communityId,cursor);
    if(!validPage(result,communityId,cursor))throw new AccountError('Could not verify the community view.',503);
    return result;
  }
  if(request.method!=='PUT')throw new AccountError('Method not allowed.',405);
  requireValid(!searchParams.size);
  const body=await accountBody(request,256_000);
  validateBatch(body);
  const result=await store.commitCommunityMaps(actor.id,communityId,body);
  if(!fields(result,'changes')||!Array.isArray(result.changes)||result.changes.length!==body.changes.length
    ||!result.changes.every((ack,index)=>{
      const change=body.changes[index];
      return fields(ack,'id','revision')&&uuid(ack.id)&&revision(ack.revision)
        &&(change.action==='create'?ack.revision===1:ack.id===change.mapId&&ack.revision===change.expectedRevision+1);
    }))throw new AccountError('Could not confirm the save. Reopen the community to check your maps.',503);
  return result;
}
