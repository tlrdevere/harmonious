import {accountChanges,accountClone,accountKey,stableJSON} from './account-model.mjs';
import {createOwnedMap,synchronizeIdeas} from './adoption.mjs';
import {questionnaireAnswers,startQuestionnaire,submitQuestionnaire,validateQuestionnaireMap} from './questionnaire-model.mjs';
import {validateWorkspace} from './workspace.mjs';

// Only authored content crosses the boundary. In particular, guest identity,
// local preferences, deleted wording and links to other maps stay out of it.
const fields=(value,keys)=>Object.fromEntries(keys.filter(key=>Object.hasOwn(value,key)).map(key=>[key,value[key]]));
const authoredNode=node=>fields(node,['id','parent','kind','structuralType','title','summary','details',
  'timeScope','sourceTitle','sourceUrl','confidence','questionnaireItem','questionnaireRating']);

function batch(actor,map,ideas,previous=[]){
  validateWorkspace({schemaVersion:6,participants:[actor],maps:[map],ideas,endorsements:[],
    comparisons:[],comparisonThreads:[],argumentNodes:[],argumentEdges:[],discussions:[],definitions:[]});
  const records=[{kind:'map',id:map.id,value:map},...ideas.map(value=>({kind:'idea',id:value.id,value}))];
  const baseline=new Map(previous.map(r=>[accountKey(r.kind,r.id),r.value]));
  // All records in the first submission were just created at revision one.
  // Never adopt newer revision numbers from another tab for an automatic retry.
  const changes=accountChanges(records,baseline,Object.fromEntries([...baseline.keys()].map(key=>[key,1])));
  if(changes.length>500||new TextEncoder().encode(JSON.stringify({changes})).length>2_000_000)
    throw Error('This map is too large to save in one batch. Download your outline to keep a copy.');
  return changes;
}

// Keep a single transfer for a confirmed destination, including after a lost
// reply. All UUIDs and timestamps are assigned once, before the first request.
export function createGuestTransfer(source,actor){
  if(!actor?.id||!actor.name||!source||source.deletedAt||source.unavailable)
    throw Error('Choose a guest map and a signed-in account.');
  const person={id:actor.id,name:actor.name};
  const guest=accountClone(source);
  validateQuestionnaireMap(guest);
  const base=createOwnedMap({maps:[],participants:[person],ideas:[]},{ownerId:person.id,name:guest.name});
  base.visibility='private';
  const map={...base,nodes:guest.nodes.map(authoredNode),
    relations:guest.relations.map(edge=>fields(edge,['id','from','to','type','note']))};
  if(guest.philosophyNodes)map.philosophyNodes=guest.philosophyNodes.map(authoredNode);
  if(guest.questionnaire)map.questionnaire=guest.questionnaire;

  const ideas=[];
  let first;
  if(map.questionnaire?.status==='submitted'){
    // The Worker accepts answers in their issued frames first, then ordinary
    // edits. Rebuild from current answers only, preserving local node IDs for
    // their connections and keeping the same idea through wording changes.
    const answers=questionnaireAnswers(map);
    for(const [number,answer] of Object.entries(answers)){
      if(answer.rating===null&&!answer.note.trim())
        throw Error('Add a rating or note to question '+number+' before saving your map.');
    }
    startQuestionnaire(base,map.questionnaire.version);
    submitQuestionnaire(base,answers);
    for(const node of [...base.nodes,...base.philosophyNodes]){
      if(node.questionnaireItem!==undefined)node.id=answers[node.questionnaireItem].nodeId;
    }
    synchronizeIdeas({ideas},base);
    first=batch(person,base,accountClone(ideas));
    const originals=new Map(base.nodes.map(node=>[node.id,node]));
    for(const node of map.nodes){
      const original=originals.get(node.id);
      if(original?.ideaId)Object.assign(node,{ideaId:original.ideaId,ideaVersion:1,reuseMode:'original',copiedFrom:null});
    }
  }
  synchronizeIdeas({ideas},map);
  if(first&&stableJSON(base)!==stableJSON(map))map.revision++;
  const edits=batch(person,map,ideas,first);
  const create=first||edits,twoSteps=!!first&&edits.length>0;
  const requireAccount=account=>{
    if(account.actor?.id!==person.id||account.community||account.facilitator?.context||account.spaces?.leaving)
      throw Error('Return to the personal account you confirmed before saving this map.');
  };
  let pending,submitted=false;
  async function save(account){
    const commit=()=>account.commitCandidate(workspace=>{
      requireAccount(account);
      const current=workspace.maps.find(m=>m.id===map.id);
      if(!current&&!submitted)return {changes:create,more:twoSteps};
      if(stableJSON(current)===stableJSON(map))return {changes:[]};
      if(!twoSteps||stableJSON(current)!==stableJSON(base))
        throw Error('The destination map changed. Check your saved maps before continuing.');
      submitted=true;
      return {changes:edits};
    });
    try{
      if((await commit()).more){
        submitted=true;
        requireAccount(account);
        await commit();
      }
      requireAccount(account);
    }catch(error){
      if(!submitted)throw error;
      throw Error('Your questionnaire was saved privately, but we couldn’t confirm the later edits. Keep this tab open. '+error.message,{cause:error});
    }
  }
  return {mapId:map.id,async save(account){
    requireAccount(account);
    if(!pending)pending=save(account).finally(()=>{pending=null;});
    return pending;
  }};
}
