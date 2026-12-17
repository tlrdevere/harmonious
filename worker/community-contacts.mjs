import {AccountError} from './account-policy.mjs';
import {accountBody} from './account-auth.mjs';
import {fields,revision,uuid} from './community-api.mjs';
import {membershipConfigured,membershipEnabled} from './community-membership.mjs';

// Membership IDs are only meaningful within their original space. Resolve
// the target in the same database transaction as the account-wide block.
export async function handleCommunityContacts(request,env,actor,store,declared){
  const {pathname,search}=new URL(request.url);
  if(!membershipConfigured(env)||pathname!=='/api/communities/contacts/block')
    throw new AccountError('Not found.',404);
  if(!membershipEnabled(env,actor)||request.headers.has('X-Harmonious-Participant')||request.headers.has('X-Harmonious-Grant-Version'))
    throw new AccountError('Use your own verified account to manage blocks.',403);
  if(!declared.includes('community-safety-v1'))throw new AccountError('Refresh Harmonious to manage blocks.',409);
  if(request.method!=='POST')throw new AccountError('Method not allowed.',405);
  const body=await accountBody(request,2048);
  if(search||!fields(body,'actorId','communityId','membershipId','permissionRevision','targetId')||
     !uuid(body.communityId)||!uuid(body.membershipId)||!uuid(body.targetId)||!revision(body.permissionRevision)||
     body.membershipId===body.targetId)throw new AccountError('Check the community block request.',400);
  const {actorId,...input}=body;
  if(actorId!==actor.id)throw new AccountError('Your signed-in account changed. Reopen Harmonious.',409);
  const result=await store.communitySafety(actor.id,'contacts','block',input);
  if(!fields(result,'blocked')||result.blocked!==true)
    throw new AccountError('Could not confirm the change. Check Safety before trying again.',503);
  return {blocked:true};
}
