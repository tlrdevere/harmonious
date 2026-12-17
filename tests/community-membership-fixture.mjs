import {fixture,alice,bob,organizer,outsider} from './facilitation-fixture.mjs';
import {communityTransport} from './community-fixture.mjs';

export async function membershipFixture(){
  const f=await fixture();
  const people=Object.fromEntries(Object.entries({owner:alice,guest:bob,third:organizer,outsider})
    .map(([key,actor])=>[key,{...actor,email:key+'@example.test'}]));
  Object.assign(f.env,{
    COMMUNITY_MAPS:'enabled',COMMUNITY_INVITE_KEY:crypto.randomUUID(),COMMUNITY_CREATOR_IDS:people.owner.id
  });
  const {store,calls,inputs}=communityTransport(f.db,f.env);
  // Keep the beta fixture's actual snapshot and commit functions available
  // to the same Worker, including for the signed-in browser walkthrough.
  for(const name of ['communityMembership','communitySafety','communityMaps','commitCommunityMaps','communitySnapshot','communityActivity','saveCommunityWorkspace','setCommunityQuestionnaire'])
    f.store[name]=store[name].bind(store);
  return {...f,...people,calls,inputs};
}
