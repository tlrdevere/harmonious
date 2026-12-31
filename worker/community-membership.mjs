import {AccountError} from './account-policy.mjs';
import {accountBody} from './account-auth.mjs';
import {TEST_ACCOUNT_DOMAIN,canManageTestAccounts} from './test-accounts.mjs';
import {isTestSpace,testSpaces} from './test-spaces.mjs';
import {uuid,revision,text,fields} from './community-api.mjs';

export const membershipConfigured=env=>env.COMMUNITY_MAPS==='enabled'&&typeof env.COMMUNITY_INVITE_KEY==='string'
  &&env.COMMUNITY_INVITE_KEY.trim().length>=32;
const validEmail=value=>text(value,254)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  &&!value.toLowerCase().endsWith('@'+TEST_ACCOUNT_DOMAIN);
// AccountAuth already requires a confirmed email and applies beta admission.
// Never use profile metadata, a submitted address or an invitation as login.
export const membershipEnabled=(env,actor)=>membershipConfigured(env)&&!!actor&&!actor.testAccount&&validEmail(actor.email);
// This beta pilot grants no invitation, management or moderation capability.
// Both designated accounts must still agree. Explicit community configuration
// (including "disabled") takes precedence over this limited release.
export const testSpacesEnabled=(env,actor)=>env.COMMUNITY_MAPS===undefined&&
  env.COMMUNITY_INVITE_KEY===undefined&&env.COMMUNITY_CREATOR_IDS===undefined&&
  canManageTestAccounts(env,actor)&&actor.id===env.MODERATION_ADMIN_ID&&validEmail(actor.email);

const scope=['communityId','membershipId','permissionRevision'];
const target=[...scope,'targetId','targetRevision'];
const commands={
  create:['name','purpose','requestId'],preview:['code'],join:['code','invitationId'],decline:['code','invitationId'],
  detail:scope,invite:[...scope,'email'],revoke:[...scope,'invitationId'],role:[...target,'role'],
  offer:target,remove:target,leave:scope,archive:scope,
  'accept-transfer':[...scope,'transferId'],'decline-transfer':[...scope,'transferId'],'cancel-transfer':[...scope,'transferId']
};
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const utf8=new TextEncoder();
async function digests(secret,email,code){
  const key=await crypto.subtle.importKey('raw',utf8.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sign=async value=>hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,utf8.encode(value))));
  return {recipientHash:await sign('recipient:'+email.trim().toLowerCase()),codeHash:await sign('code:'+code)};
}

function check(ok){
  if(!ok)throw new AccountError('Check the community request.',400);
}
function validate(command,body,actor){
  check(fields(body,'actorId',...commands[command]));
  if(body.actorId!==actor.id)throw new AccountError('Your signed-in account changed. Reopen Harmonious.',409);
  if('communityId' in body)check(uuid(body.communityId)&&uuid(body.membershipId)&&revision(body.permissionRevision));
  for(const key of ['requestId','targetId','invitationId','transferId'])if(key in body)check(uuid(body[key]));
  if('targetId' in body)check(revision(body.targetRevision));
  if(command==='role')check(['member','facilitator'].includes(body.role));
  if(command==='create')check(text(body.name,100)&&!/[\r\n]/.test(body.name)&&text(body.purpose,300));
}

const role=value=>['member','facilitator','owner'].includes(value);
const expires=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const summary=(row,...extra)=>fields(row,'id','name','purpose','role','membershipId','permissionRevision',...extra)
  &&uuid(row.id)&&uuid(row.membershipId)&&revision(row.permissionRevision)&&role(row.role)
  &&text(row.name,100)&&(row.purpose===''||text(row.purpose,300));
const member=row=>fields(row,'membershipId','name','role','permissionRevision')&&uuid(row.membershipId)
  &&text(row.name,100)&&role(row.role)&&revision(row.permissionRevision);
const pending=row=>fields(row,'id','issuerName','expiresAt')&&uuid(row.id)&&text(row.issuerName,100)&&expires(row.expiresAt);
function validResult(command,data,input){
  switch(command){
    case 'list':return fields(data,'communities')&&Array.isArray(data.communities)&&data.communities.every(item=>summary(item));
    case 'detail':{
      if(!summary(data,'members','invitations','transfer')||data.id!==input.communityId||
        data.membershipId!==input.membershipId||data.permissionRevision!==input.permissionRevision)return false;
      const {members,invitations,transfer}=data;
      return Array.isArray(members)&&members.every(member)&&(data.role==='owner'||!members.length)
        &&Array.isArray(invitations)&&invitations.every(pending)&&(data.role!=='member'||!invitations.length)
        &&(transfer===null||(fields(transfer,'id','fromName','toName','incoming')&&uuid(transfer.id)
          &&text(transfer.fromName,100)&&text(transfer.toName,100)&&transfer.incoming===(data.role!=='owner')));
    }
    case 'invite':return fields(data,'id','expiresAt')&&uuid(data.id)&&expires(data.expiresAt);
    case 'preview':return fields(data,'invitationId','name','purpose','inviterName','expiresAt')
      &&uuid(data.invitationId)&&text(data.name,100)&&(data.purpose===''||text(data.purpose,300))
      &&text(data.inviterName,100)&&expires(data.expiresAt);
    case 'join':case 'create':return fields(data,'communityId')&&uuid(data.communityId);
    default:return fields(data,'ok')&&data.ok===true;
  }
}

export async function handleMembership(request,env,actor,store,declared){
  const {pathname,search}=new URL(request.url);
  const listing=pathname==='/api/communities',command=listing?'list':pathname.split('/').at(-1);
  const pilot=testSpacesEnabled(env,actor);
  if(!(membershipConfigured(env)||pilot&&listing)||!listing&&!Object.hasOwn(commands,command))throw new AccountError('Not found.',404);
  if(!(membershipEnabled(env,actor)||pilot)||request.headers.has('X-Harmonious-Participant')||request.headers.has('X-Harmonious-Grant-Version'))
    throw new AccountError('Use your own verified account to open Communities.',403);
  if(!declared.includes('community-membership-v1'))throw new AccountError('Refresh Harmonious to use Communities.',409);
  if(request.method!==(listing?'GET':'POST'))throw new AccountError('Method not allowed.',405);
  check(!search);
  const canCreate=(env.COMMUNITY_CREATOR_IDS||'').split(',').some(id=>id.trim()===actor.id);
  let input={},code;
  if(!listing){
    const body=await accountBody(request,4096);
    validate(command,body,actor);
    const {actorId,...params}=body;
    if(isTestSpace(params.communityId))throw new AccountError('Not found.',404);
    input=params;
    if(command==='create'){
      if(!canCreate)throw new AccountError('Community creation is limited to selected accounts.',403);
      input.name=input.name.trim();
      input.purpose=input.purpose.trim();
    }else if(command==='invite'){
      const email=typeof input.email==='string'?input.email.trim().toLowerCase():'';
      if(!validEmail(email)||email===actor.email.toLowerCase())throw new AccountError('Enter another person’s email address.',400);
      code=hex(crypto.getRandomValues(new Uint8Array(16))).toUpperCase();
      delete input.email;
      Object.assign(input,await digests(env.COMMUNITY_INVITE_KEY,email,code));
    }else if('code' in input){
      const raw=typeof input.code==='string'?input.code.replace(/[\s-]/g,'').toUpperCase():'';
      if(!/^[0-9A-F]{32}$/.test(raw))throw new AccountError('Check the invitation code and try again.',400);
      delete input.code;
      Object.assign(input,await digests(env.COMMUNITY_INVITE_KEY,actor.email,raw));
    }
  }
  const result=await store.communityMembership(actor.id,command,input);
  switch(result?.error){
    case 'unavailable':throw new AccountError('This community or invitation is unavailable.',404);
    case 'forbidden':throw new AccountError('Your role does not allow that action.',403);
    case 'stale':throw new AccountError('Access or an invitation changed. Reopen the community and try again.',409);
    case 'limit':throw new AccountError('Too many attempts. Please wait before trying again.',429);
  }
  if(!validResult(command,result,input))throw new AccountError('Could not confirm the community response. Reopen Communities.',503);
  if(listing){
    const communities=result.communities.filter(row=>pilot
      ?row.role==='owner'&&testSpaces.some(space=>space.id===row.id&&space.name===row.name)
      :!isTestSpace(row.id));
    return {communities,actorId:actor.id,canCreate:!pilot&&canCreate};
  }
  return command==='invite'?{...result,code}:result;
}
