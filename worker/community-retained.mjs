import {AccountError} from './account-policy.mjs';
import {accountBody} from './account-auth.mjs';
import {fields,uuid,text} from './community-api.mjs';
import {membershipConfigured,membershipEnabled} from './community-membership.mjs';
import {QUESTIONNAIRE_CATALOG_CAPABILITY,PILOT_VERSION,questionnaireDefinition} from '../dist/questionnaire-catalog.mjs';
import {questionnaireAnswers,questionnaireRatingLabel,validateQuestionnaireMap} from '../dist/questionnaire-model.mjs';
import {exampleMap} from '../dist/data.mjs';

const validRevision=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const group=g=>fields(g,'membershipId','name','endedAt','mapCount','revision')&&uuid(g.membershipId)
  &&text(g.name,100)&&typeof g.endedAt==='string'&&Number.isFinite(Date.parse(g.endedAt))
  &&Number.isSafeInteger(g.mapCount)&&g.mapCount>=0&&validRevision(g.revision);
const frames=['status','action','goal','philosophy'];
const defaults=new Map(exampleMap().filter(n=>n.parent===null).map(n=>[n.id,n.summary]));

function verify(condition){
  if(!condition)throw new AccountError('Could not verify this retained work. Try again.',503);
}
function plain(value){
  verify(typeof value==='string');
  return value;
}

// Build a static outline. A linked placement is still somebody else's
// source. Keep any independent children, without the source or an empty
// placeholder. Drop all identifiers, references, citations and live controls.
function retainedMap(value,simple,membershipId,catalog){
  verify(text(value?.name,100)&&Array.isArray(value.nodes));
  const map={name:value.name,status:null,nodes:[],notes:[]};
  if(simple){
    for(const n of value.nodes){
      verify(frames.includes(n.frame));
      map.nodes.push({frame:n.frame,depth:0,title:plain(n.title),summary:'',details:'',rating:null});
    }
    return map;
  }
  verify(value.ownerId===membershipId&&Array.isArray(value.relations));
  try{validateQuestionnaireMap(value);}catch{verify(false);}
  const children=new Map(),visible=new Set();
  for(const n of [...value.nodes,...value.philosophyNodes||[]]){
    if(n.parent===null){
      verify(frames.includes(n.id));
      visible.add(n.id);
      const summary=n.summary===defaults.get(n.id)?'':plain(n.summary);
      if(summary||n.details)map.nodes.push({frame:n.id,depth:0,title:'Frame details',summary,details:plain(n.details),rating:null});
      continue;
    }
    if(!children.has(n.parent))children.set(n.parent,[]);
    children.get(n.parent).push(n);
  }
  if(value.questionnaire){
    if(catalog)map.questionnaireVersion=value.questionnaire.version;
    else if(value.questionnaire.version!==PILOT_VERSION)
      throw new AccountError('Refresh Harmonious to open this retained work.',409);
    map.status=value.questionnaire.status;
    if(map.status==='draft'){
      const answers=questionnaireAnswers(value);
      for(const {id,frame,statement} of questionnaireDefinition(value.questionnaire.version).items){
        const answer=answers[id];
        if(answer)map.nodes.push({frame,depth:0,title:statement,summary:'',details:answer.note,rating:answer.rating});
      }
      return map;
    }
  }
  const stack=[];
  function enqueue(parent,frame,depth){
    const branch=children.get(parent)||[];
    for(let i=branch.length-1;i>=0;i--)stack.push({node:branch[i],frame,depth});
  }
  for(const frame of frames.slice().reverse())enqueue(frame,frame,0);
  const visited=new Set();
  while(stack.length){
    const {node:n,frame,depth}=stack.pop();
    verify(!visited.has(n.id));visited.add(n.id);
    const linked=n.reuseMode==='linked';
    enqueue(n.id,frame,linked?depth:depth+1);
    if(linked)continue;
    verify(['original','adapted'].includes(n.reuseMode)||frame==='philosophy');
    visible.add(n.id);
    const rating=n.questionnaireRating??null;
    const duplicateLabel=n.questionnaireItem!==undefined&&n.summary===questionnaireRatingLabel(rating,value.questionnaire.version);
    map.nodes.push({frame,depth,title:plain(n.title),summary:duplicateLabel?'':plain(n.summary),
      details:plain(n.details),rating,...(n.deletedSource===true?{deletedSource:true}:{})});
  }
  for(const edge of value.relations){
    if(visible.has(edge.from)&&visible.has(edge.to)&&edge.note)map.notes.push(plain(edge.note));
  }
  return map;
}

function project(result,membershipId,catalog){
  verify(fields(result,'group','records')&&group(result.group)&&result.group.membershipId===membershipId&&Array.isArray(result.records));
  const {name,endedAt,revision,mapCount}=result.group;
  const maps=[],definitions=[];
  for(const {kind,value} of result.records){
    if(kind==='definition'){
      verify(value?.authorId===membershipId&&Array.isArray(value.versions)&&value.versions.length);
      const {title,body}=value.versions.at(-1);
      definitions.push({title:plain(title),body:plain(body)});
    }else{
      verify(kind==='map'||kind==='simple');
      maps.push(retainedMap(value,kind==='simple',membershipId,catalog));
    }
  }
  verify(maps.length===mapCount);
  return {membershipId,name,endedAt,revision,maps,definitions};
}

export async function handleRetained(request,env,actor,store,declared){
  const {pathname,search}=new URL(request.url),command=pathname.split('/').at(-1);
  if(!membershipConfigured(env))throw new AccountError('Not found.',404);
  if(!membershipEnabled(env,actor)||request.headers.has('X-Harmonious-Participant')||request.headers.has('X-Harmonious-Grant-Version'))
    throw new AccountError('Use your own verified account to open retained work.',403);
  if(!declared.includes('community-safety-v1'))throw new AccountError('Refresh Harmonious to open retained work.',409);
  if(request.method!=='POST')throw new AccountError('Method not allowed.',405);
  const body=await accountBody(request,1024);
  const commands={list:[],open:['membershipId'],delete:['membershipId','revision']};
  if(search||!Object.hasOwn(commands,command)||!fields(body,'actorId',...commands[command])||
     command!=='list'&&!uuid(body.membershipId)||command==='delete'&&!validRevision(body.revision))
    throw new AccountError('Check the retained work request.',400);
  const {actorId,...input}=body;
  if(actorId!==actor.id)throw new AccountError('Your signed-in account changed. Reopen Harmonious.',409);
  const result=await store.communitySafety(actor.id,'retained',command,input);
  if(command==='open')return project(result,input.membershipId,declared.includes(QUESTIONNAIRE_CATALOG_CAPABILITY));
  if(command==='list')verify(fields(result,'groups')&&Array.isArray(result.groups)&&result.groups.every(group));
  else verify(fields(result,'ok')&&result.ok===true);
  return result;
}
