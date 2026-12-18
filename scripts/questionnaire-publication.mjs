// Used by the isolated editor and by the administrator's release tool.
// A proposal contains only a definition or retirement and its catalog base.
import {questionnaireDefinitions,offeredQuestionnaires,RATING_LABELS} from '../dist/questionnaire-catalog.mjs';
import {createRevision} from './questionnaire-study/model.mjs';

export function canonical(value){
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(
    name=>JSON.stringify(name)+':'+canonical(value[name])).join(',')+'}';
  return JSON.stringify(value);
}
export async function proposalDigest(value){
  const bytes=new TextEncoder().encode(canonical(value));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    b=>b.toString(16).padStart(2,'0')).join('');
}

function exact(value,keys){
  if(!value||typeof value!=='object'||Array.isArray(value)||
      Object.keys(value).length!==keys.length||!keys.every(key=>Object.hasOwn(value,key)))
    throw Error('Unexpected proposal fields. Use a proposal from the questionnaire editor.');
}
function text(value,max,name){
  if(typeof value!=='string'||!value.trim()||value.trim().length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/u.test(value))
    throw Error('Enter '+name+' between 1 and '+max+' characters.');
  return value.trim();
}
function normalize(input){
  const retire=input?.action==='retire';
  exact(input,retire?['action','author','version']:['action','author','id','title','description','items']);
  const {action,id}=input,author=text(input.author,80,'an author name');
  if(retire)return {action,author,version:text(input.version,80,'a version')};
  if(action!=='publish')throw Error('Choose publication or retirement.');
  if(typeof id!=='string'||id.length>48||!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id))
    throw Error('Start the questionnaire ID with a lowercase letter. Use up to 48 lowercase letters, numbers and single hyphens.');
  const title=text(input.title,90,'a title'),description=text(input.description,240,'a description');
  if(!Array.isArray(input.items)||input.items.length>30)throw Error('Include between 1 and 30 statements.');
  const items=input.items.map(item=>{
    exact(item,['id','frame','direction','statement','core','topic']);
    if(typeof item.core!=='boolean')throw Error('Choose core or additional for each statement.');
    return {...item,topic:text(item.topic,60,'a topic'),statement:text(item.statement,500,'a statement')};
  });
  // Same ID, duplicate wording, direction, frame and coverage checks as the trial.
  createRevision({title,items});
  if(!items.some(i=>i.core))throw Error('Include at least one core statement.');
  return {action,author,id,title,description,items};
}
function current(){
  return {definitions:questionnaireDefinitions(),active:offeredQuestionnaires().map(d=>d.version)};
}
export async function createProposal(input,state=current()){
  const change=normalize(input),base=await proposalDigest(state);
  return {base,change};
}
function scoring(items,version){
  if(items.every(i=>i.direction==='none'))return null;
  function axis(negative,positive,minus,plus){
    return {negative,positive,minimum:2,items:items.filter(i=>[minus,plus].includes(i.direction))
      .map(({id,direction})=>({id,direction:direction===plus?1:-1}))};
  }
  return {version,formula:'signed-mean-v1',neutral:3,multiplier:5,axes:{
    x:axis('Economic left','Economic right','left','right'),
    y:axis('Libertarian','Authoritarian','down','up')
  }};
}
export async function inspectProposal(proposal,state=current()){
  exact(proposal,['base','change']);
  const change=normalize(proposal.change);
  if(canonical(change)!==canonical(proposal.change))throw Error('Reopen and save the normalized proposal before review.');
  if(proposal.base!==await proposalDigest(state))throw Error('This proposal is stale. Review the latest catalog before continuing.');
  const {definitions,active}=state;
  if(change.action==='retire'){
    const previous=definitions.find(d=>d.version===change.version);
    if(!previous||!active.includes(previous.version))throw Error('Choose an active version to retire.');
    return {previous,definition:null};
  }
  const {id,title,description,items}=change;
  const versions=definitions.filter(d=>d.id===id);
  const previous=versions.at(-1)??null;
  const revision=versions.length+1,version=id+'-v'+revision;
  const definition={id,version,title,description,ratingLabels:RATING_LABELS,
    items:items.map(({direction,...item})=>item),scoring:scoring(items,id+'-compass-v'+revision)};
  if(definitions.some(d=>d.version===version||definition.scoring&&definition.scoring.version===d.scoring?.version))
    throw Error('Choose a different questionnaire ID. A version is already in use.');
  return {previous,definition};
}
