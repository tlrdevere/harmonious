/*
The contents of this file are subject to the Common Public Attribution License Version
1.0 (the “License”); you may not use this file except in compliance with the License.
You may obtain a copy of the License at
https://github.com/tlrdevere/harmonious/blob/main/LICENSE.md. The License is based on
the Mozilla Public License Version 1.1 but Sections 14 and 15 have been added to cover
use of software over a computer network and provide for limited attribution for the
Original Developer. In addition, Exhibit A has been modified to be consistent with
Exhibit B.

Software distributed under the License is distributed on an “AS IS” basis, WITHOUT
WARRANTY OF ANY KIND, either express or implied. See the License for the specific
language governing rights and limitations under the License.

The Original Code is Harmonious.

The Original Developer is the Initial Developer.

The Initial Developer of the Original Code is Tyler DeVere. All portions of the code
written by Tyler DeVere are Copyright (c) 2026 Tyler DeVere. All Rights Reserved.

Exhibit B attribution: Based on Harmonious by Tyler DeVere
https://projectharmonious.app/
For previously released MIT material, see LICENSES/MIT.txt.
*/
import {createHash} from 'node:crypto';
import {uuid} from '../../worker/community-api.mjs';
import {validateCommunityChanges} from '../../worker/community-policy.mjs';
import {testSpaces} from '../../worker/test-spaces.mjs';
import * as civic from './civic-forum.mjs';
import * as oak from './oak-street.mjs';
import {seedWorld} from './seed.mjs';

// Use the same private creation and explicit sharing checks as the Worker.
// Profiles are local validation inputs only. A fictional member has no
// Auth identity, beta profile, personal map or ability to log in.
function fixture({id,name},{title,members}){
  if(!uuid(id)||name!==title||members.length!==24)throw Error('Unexpected test space definition.');
  const {actors,snapshot}=seedWorld(members);
  const people=actors.map(({id,name})=>{
    const own=snapshot.records.filter(row=>row.ownerId===id);
    const profile=own.find(r=>r.kind==='profile');
    const records=own.filter(r=>r.kind==='map'||r.kind==='idea');
    const map=records.find(r=>r.kind==='map');
    const changes=records.map(({kind,id,value})=>({kind,id,expectedRevision:0,
      value:kind==='map'?{...value,visibility:'private'}:value}));
    const created=validateCommunityChanges({records:[profile]},id,changes);
    const saved=created.map(c=>({...c,ownerId:id,revision:1}));
    validateCommunityChanges({records:[profile,...saved]},id,
      [{kind:'map',id:map.id,value:map.value,expectedRevision:1}],{sharing:true});
    // Stable order for the database's check of these exact generated records.
    return {id,name,records:records.sort(byId).map(({kind,id,value})=>[kind,id,value])};
  }).sort(byId);
  return {id,name,people,key:'test-spaces-v1:'+id+':'+
    createHash('sha256').update(JSON.stringify(members)).digest('hex')+':'};
}
function byId(a,b){return a.id<b.id?-1:a.id>b.id?1:0;}

// For an independently verified owner. Pass the result directly to the
// privileged SQL connection. Do not log it, commit it or publish an endpoint.
// One transaction creates both spaces or neither. A retry verifies the exact
// original fictional rows while leaving all of the owner's work untouched.
export function provisionSQL(ownerId){
  if(!uuid(ownerId))throw Error('A verified owner UUID is required.');
  if(testSpaces.length!==2||testSpaces[0].id===testSpaces[1].id)throw Error('Expected two distinct test spaces.');
  const spaces=testSpaces.map((space,i)=>fixture(space,[civic,oak][i]));
  // Only a UUID and base64 enter SQL literals. Even quotes or dollar tags in
  // the example answers cannot change the structure of the DO block.
  const payload=Buffer.from(JSON.stringify(spaces)).toString('base64');
  return `do $provision$
declare
  owner_account constant uuid := '${ownerId}';
  spaces constant jsonb := convert_from(decode('${payload}','base64'),'UTF8')::jsonb;
  description constant text := 'Private test space with 24 fictional members. Your work is saved here. Fictional members cannot reply.';
  spec jsonb;
  cid uuid;
  existing integer;
  owner_member uuid;
  roster jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('harmonious:provision-test-spaces',0));
  if not exists(select from auth.users where id=owner_account) then
    raise exception 'Missing test space owner';
  end if;
  select count(*) into existing from public.harmonious_communities c
    where c.id in (select (item->>'id')::uuid from jsonb_array_elements(spaces) item);
  if existing=1 then raise exception 'Incomplete test space installation'; end if;
  for spec in select * from jsonb_array_elements(spaces) loop
    cid:=(spec->>'id')::uuid;
    if existing=0 then
      insert into public.harmonious_communities(id,name,purpose,create_key)
        values(cid,spec->>'name',description,
          (spec->>'key')||encode(sha256(convert_to((spec->'people')::text,'UTF8')),'hex'));
      insert into public.harmonious_community_memberships(community_id,account_id,role)
        values(cid,owner_account,'owner') returning id into owner_member;
      insert into public.harmonious_community_audit(actor_id,community_id,action)
        values(owner_account,cid,'create');
      perform public.harmonious_community_questionnaire(owner_account,cid,owner_member,1,'us-pilot-v1',true,0);
      insert into public.harmonious_community_memberships(community_id,id,account_id,role,fictional_name)
        select cid,(person->>'id')::uuid,null,'member',person->>'name'
        from jsonb_array_elements(spec->'people') person;
      insert into public.harmonious_community_records(community_id,membership_id,kind,id,revision,content)
        select cid,(person->>'id')::uuid,entry->>0,entry->>1,1,entry->2
        from jsonb_array_elements(spec->'people') person,
          lateral jsonb_array_elements(person->'records') entry;
    end if;

    -- Membership and workspace saves also lock this row before writing.
    perform 1 from public.harmonious_communities c where c.id=cid for update;
    select jsonb_agg(jsonb_build_object('id',m.id,'name',m.fictional_name,'records',(
      select jsonb_agg(jsonb_build_array(r.kind,r.id,r.content) order by r.id collate "C")
      from public.harmonious_community_records r where r.community_id=cid and r.membership_id=m.id
    )) order by m.id) into roster
    from public.harmonious_community_memberships m where m.community_id=cid
      and m.account_id is null and m.role='member' and m.ended_at is null;

    if not exists(select from public.harmonious_communities c
        join public.harmonious_community_memberships m on m.community_id=c.id
        join public.harmonious_community_questionnaires q on q.community_id=c.id
        where c.id=cid and c.name=spec->>'name' and c.purpose=description and c.status='active'
          and c.create_key=(spec->>'key')||encode(sha256(convert_to(roster::text,'UTF8')),'hex')
          and m.role='owner' and m.account_id=owner_account and m.ended_at is null
          and q.version='us-pilot-v1' and q.enabled)
      or (select count(*) from public.harmonious_community_memberships where community_id=cid)<>25
      or (select count(*) from public.harmonious_community_audit where community_id=cid
           and actor_id=owner_account and action='create')<>1
      or exists(select from public.harmonious_community_records r
        join public.harmonious_community_memberships m on m.id=r.membership_id
        where r.community_id=cid and m.account_id is null and r.revision<>1)
      or exists(select from public.harmonious_community_invitations where community_id=cid)
      or exists(select from public.harmonious_community_transfers where community_id=cid)
    then raise exception 'Conflicting or incomplete test space installation'; end if;
  end loop;
end
$provision$;`;
}
