// Only the copies already in someone else's workspace survive. Never carry
// over the source's version list, identity or private questionnaire metadata.
import {nodeWording} from '../dist/adoption.mjs';

export async function preserveMapContent(db,actorId){
  const retiring=(await db.query('select kind,id from retiring_records')).rows;
  const ids=kind=>new Set(retiring.filter(r=>r.kind===kind).map(r=>r.id));
  const maps=ids('map'),ideas=ids('idea'),messages=ids('discussion');
  const others=(await db.query(`select owner_id,kind,id,content,revision from harmonious_records
    where owner_id<>$1 and kind in ('map','definition')`,[actorId])).rows;
  for(const {owner_id,kind,id,content,revision} of others){
    if(kind==='definition'){
      if(content.copiedFrom?.authorId!==actorId)continue;
      delete content.copiedFrom;
      content.deletedSource=true;
      // Attribution is immutable under normal saves. Rebuild this fictional
      // record with the same ID, owner and versions inside the transaction.
      await db.query("delete from harmonious_records where kind='definition' and id=$1",[id]);
      await db.query(`insert into harmonious_records(kind,id,owner_id,content,revision)
        values('definition',$1,$2,$3,$4::bigint+1)`,[id,owner_id,content,revision]);
      continue;
    }
    let changed=false;
    const placements=[];
    for(const node of content.nodes){
      const linked=ideas.has(node.ideaId);
      if(!linked&&!maps.has(node.copiedFrom?.mapId)&&!ideas.has(node.copiedFrom?.ideaId))continue;
      if(linked){
        // Freeze precisely this placement, even when the source has newer
        // private revisions. Its new owner can now edit it independently.
        const idea={id:'idea-'+crypto.randomUUID(),originMapId:id,originNodeId:node.id,
          versions:[{version:1,content:nodeWording(content,node),createdAt:new Date().toISOString()}]};
        placements.push(idea);
        node.ideaId=idea.id;node.ideaVersion=1;
      }
      delete node.copiedFrom;
      node.deletedSource=true;node.reuseMode='adapted';changed=true;
    }
    if(content.interactionApplications?.some(r=>messages.has(r.interactionId))){
      content.interactionApplications=content.interactionApplications.filter(r=>!messages.has(r.interactionId));
      changed=true;
    }
    if(!changed)continue;
    content.revision++;
    if(content.deletedAt){
      // Deleted maps are immutable. Rebuild only the fictional row in this
      // transaction, keeping it private throughout and reapplying the same
      // deletion date before commit. The deletion trigger stays enabled.
      const {deletedAt,...privateCopy}=content;
      await db.query("delete from harmonious_records where kind='map' and id=$1",[id]);
      await db.query(`insert into harmonious_records(kind,id,owner_id,content,revision)
        values('map',$1,$2,$3,$4)`,[id,owner_id,privateCopy,revision]);
    }
    for(const idea of placements){
      await db.query(`insert into harmonious_records(kind,id,owner_id,content,revision)
        values('idea',$1,$2,$3,1)`,[idea.id,owner_id,idea]);
    }
    if(content.deletedAt){
      const context={method:'direct',operatorId:owner_id,participantId:owner_id,operationId:crypto.randomUUID()};
      await db.query("select set_config('harmonious.acting_context',$1,true)",[JSON.stringify(context)]);
    }
    await db.query(`update harmonious_records set content=$1,revision=revision+1,updated_at=now()
      where kind='map' and id=$2`,[content,id]);
    if(content.deletedAt)await db.exec("select set_config('harmonious.acting_context','',true)");
  }
}
