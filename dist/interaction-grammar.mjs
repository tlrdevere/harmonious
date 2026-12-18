import {frameOf,graphEdges} from './model.mjs';
import {stableJSON} from './account-model.mjs';

// CSV grammar v4, with the subsequently agreed prototype decisions. IDs and
// hidden signals are storage vocabulary; labels/helpers are presentation only.
export const INTERACTION_ACTIONS={compare:[['endorse','Agree'],['disagree','Disagree'],['decline','No position']],inquiry:[['request_reason','Request reason'],['request_explanation','Request explanation'],['propose_alternative','Propose alternative'],['offer_reason','Offer reason']],argument:[['dispute','Dispute reasoning']]};
const option=(id,label,helper='',signal=null,group='About the claim')=>({id,label,helper,group,...(signal?{signal}:{})});
const base=(id,label,signal,helper='')=>option(id,label,helper,signal);
export const INTERACTION_DISPUTES={
 status:[base('false',"It's false",'Factual'),base('overstated',"It's overstated",'Factual','True only in some cases (hasty generalization)'),base('omission','It leaves out something important','Factual','True but misleading by omission'),base('value_as_fact',"It's a value judgment presented as fact",'Values'),base('conflicting_claim','It conflicts with another claim','Logical','Point to the other claim on any map you both can access'),base('double_standard','It uses a standard not applied elsewhere','Logical','Double standard')],
 goal:[base('conflicting_goal','It conflicts with another goal','Logical'),base('unachievable',"It isn't achievable",'Factual'),base('different_value','It serves a value I weigh differently','Values'),base('double_standard','It uses a standard not applied elsewhere','Logical','Double standard')],
 action:[base('side_effects','It has harmful side effects','Factual'),base('better_alternative',"There's a better alternative",'Mixed','False dilemma, if only two options were considered'),base('infeasible',"It isn't practically or politically feasible",'Factual'),base('cost',"It costs more than it's worth",'Mixed'),base('conflicts_goal','It conflicts with a goal','Logical')],
 source:[base('data_inaccurate','The data is inaccurate or misreported','Factual'),base('data_outdated','The data is outdated','Factual'),base('unrepresentative',"It's unrepresentative or cherry-picked",'Factual','Including a single anecdote'),base('source_expertise',"The source isn't credible or lacks relevant expertise",'Factual','Appeal to authority'),base('source_conflict','The source has a conflict of interest','Factual'),base('sources_disagree','Other sources disagree','Factual')].map(o=>({...o,group:'About the source'})),
 reason:[base('irrelevant','Not relevant','Logical','Including attacking the person rather than the claim (ad hominem)'),base('insufficient','Not enough on its own','Logical','Hasty generalization'),base('hidden_assumption','Relies on a hidden assumption','Logical','State the assumption'),base('false_analogy','The cases differ in an important way','Logical',"False analogy (e.g., 'it worked in another city')"),base('circular','The reason assumes the conclusion','Logical','Circular reasoning'),base('equivocation','A key term shifts meaning','Logical','Equivocation'),base('exception',"There's an exception",'Logical','Usually true, but not in this case')],
 cause:[base('correlation',"It's correlation, not cause",'Factual','False cause'),base('third_factor','Something else explains it','Factual','A third factor drives both'),base('mechanism',"The mechanism doesn't work",'Factual'),base('exception',"There's an exception",'Factual')],
 addresses:[base('ineffective',"It won't address the problem",'Factual'),base('symptom',"It treats a symptom, not the cause",'Factual'),base('unstated_conditions','It only works under conditions not stated','Factual')],
 enables:[base('ineffective',"It won't achieve the goal",'Factual'),base('symptom',"It treats a symptom, not the cause",'Factual'),base('unstated_conditions','It only works under conditions not stated','Factual')]
};
const other=()=>option('other','Other','','','Other'),choices=rows=>rows.map(([id,label])=>option(id,label,'',null,'Choices'));
export const INTERACTION_CHOICES={
 endorse:choices([['already_hold','I already hold this'],['own_reason','For my own reason']]),
 decline:choices([['dont_know',"I don't know"],['need_information','I need more information'],['not_considered',"I haven't considered this"]]),
 request_reason:choices([['reason','A reason'],['source','Evidence or a source']]),
 request_explanation:choices([['term','A word or term'],['scope','How broadly it applies']]),
 propose_alternative:choices([['narrower','Narrower'],['clearer','Clearer wording'],['neutral','More neutral wording']]),
 propose_edge:choices([['condition','Only under a condition'],['weaker','A weaker connection']]),
 respond_request:choices([['answer','Answer'],['dont_know',"I don't know"]]),
 respond_dispute:choices([['accept','Accept'],['partly_accept','Partly accept'],['reject','Reject'],['misrepresented',"You've misrepresented my claim"]]),
 respond_proposal:choices([['accept','Accept'],['reject','Reject']])
};
// Keep the saved v4 vocabulary intact. Version 8 is used only for a new
// request choice or for the map owner's feedback on a restatement.
const inquiryChoices={
 request_reason:choices([['assumption','Underlying assumption'],['change_mind','What would change your mind?']]),
 request_explanation:choices([['example','A concrete example'],['exception','An exception'],['understanding','Check my understanding']]),
 respond:choices([['accurate','That captures my view'],['partly_accurate','Partly accurate'],['misunderstood','That misses my view'],['unsure',"I'm not sure"]])
};
const usesInquiryChoice=(action,options)=>Object.hasOwn(inquiryChoices,action)&&inquiryChoices[action].some(o=>options.includes(o.id));
export const isUnderstandingCheck=r=>r?.kind==='interaction'&&r.action==='request_explanation'&&r.interaction?.version===8&&r.interaction.options?.length===1&&r.interaction.options[0]==='understanding';
const eq=(a,b)=>stableJSON(a)===stableJSON(b),check=(ok,message)=>{if(!ok)throw Error(message);};
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
export const interactionActions=mode=>(INTERACTION_ACTIONS[mode]||[]).map(([id,label])=>({id,label}));
export function interactionLabel(value){
 if(isUnderstandingCheck(value))return inquiryChoices.request_explanation.find(o=>o.id==='understanding').label;
 if([6,7].includes(value?.interaction?.version))return 'Reply';
 const action=typeof value==='string'?value:value?.action;
 return action==='respond'?'Respond':Object.values(INTERACTION_ACTIONS).flat().find(([id])=>id===action)?.[1]||'Interaction';
}
export const interactionMode=record=>record?.kind==='interaction'?record.interaction?.mode:null;
export const interactionSource=(ws,target)=>{const map=ws.maps.find(m=>m.id===target?.mapId&&!m.unavailable);const item=target?.type==='node'?map?.nodes.find(n=>n.id===target.nodeId):target?.type==='edge'&&map?graphEdges(map.nodes,map.relations).find(e=>e.id===target.edgeId):null;return item?{map,item}:null;};
export function interactionClassification(ws,target){
 const parent=['entry','inference'].includes(target?.type)?ws.discussions?.find(r=>r.id===target.entryId):null;
 if(parent)return {targetType:target.type,frame:null,edgeType:target.type==='inference'?'reason':null,hasSource:false,parentAction:parent.action};
 const source=interactionSource(ws,target);if(!source)return null;
 const {map,item}=source;
 return {targetType:target.type,frame:target.type==='node'?frameOf(map.nodes,item.id):null,edgeType:target.type==='edge'?({causal:'cause',motivates:'addresses',aims_for:'enables'}[item.type]||item.type):null,hasSource:target.type==='node'&&!!(item.sourceTitle?.trim()||item.sourceUrl?.trim()),parentAction:null};
}
export const ARGUMENT_CATEGORIES=[
 option('factual_basis','Factual basis','Is the claim accurate and supported by evidence?',null,'What do you dispute?'),
 option('reasoning','Reasoning','Does the conclusion follow from the reasons and assumptions?',null,'What do you dispute?'),
 option('consequences','Consequences','What results or side effects would follow?',null,'What do you dispute?'),
 option('feasibility','Feasibility','Can the proposed action or goal realistically be achieved?',null,'What do you dispute?')
];
// The saved version selects the catalog when rendering earlier contributions.
export function optionsForClassification(c,action,version=4){
 if(!c)return [];
 if(version===8){
  if(action==='respond')return c.targetType==='entry'&&c.parentAction==='request_explanation'?inquiryChoices.respond.map(o=>({...o})):[];
  if(c.targetType!=='node'||!['request_reason','request_explanation'].includes(action))return [];
  return [...INTERACTION_CHOICES[action],...inquiryChoices[action],other()].map(o=>({...o}));
 }
 if([6,7].includes(version))return action==='respond'&&c.targetType==='entry'&&c.parentAction==='dispute'?choices([['reply','Reply']]):[];
 const node=c.targetType==='node',edge=c.targetType==='edge'||c.targetType==='inference';
 let rows=[];
 if(action==='dispute'){
  if(version===5)return (node&&['status','action','goal'].includes(c.frame)||edge&&['reason','cause','addresses','enables'].includes(c.edgeType))?ARGUMENT_CATEGORIES.map(o=>({...o})):[];
  rows=node?[...(INTERACTION_DISPUTES[c.frame]||[]),...(c.hasSource?INTERACTION_DISPUTES.source:[])]:edge?INTERACTION_DISPUTES[c.edgeType]||[]:[];
  if(!rows.length)return [];
 }else if(action==='respond'){
  const key=['request_reason','request_explanation'].includes(c.parentAction)?'respond_request':['propose_alternative','offer_reason'].includes(c.parentAction)?'respond_proposal':c.parentAction==='dispute'?'respond_dispute':null;
  if(!key)return [];rows=INTERACTION_CHOICES[key];
 }else if(action==='endorse')rows=node?INTERACTION_CHOICES.endorse:[];
 else if(action==='request_explanation')rows=node?INTERACTION_CHOICES.request_explanation:[];
 else if(action==='propose_alternative')rows=node?INTERACTION_CHOICES.propose_alternative:INTERACTION_CHOICES.propose_edge;
 else rows=INTERACTION_CHOICES[action]||[];
 return [...rows,...(rows.length||action==='endorse'?[other()]:[])].map(o=>({...o,...(edge&&action==='dispute'?{group:'About the connection'}:{})}));
}
export function interactionOptions(ws,target,action){
 const request=target?.type==='node'&&['request_reason','request_explanation'].includes(action);
 const feedback=action==='respond'&&target?.type==='entry'&&isUnderstandingCheck(ws.discussions?.find(r=>r.id===target.entryId));
 return optionsForClassification(interactionClassification(ws,target),action,request||feedback?8:action==='dispute'?5:4);
}
export function interactionRecipient(ws,target,action,actor=null,version=4){const parent=ws.discussions?.find(r=>r.id===target?.entryId);return parent?[6,7].includes(version)&&parent.authorId===actor?parent.interaction?.recipientId:parent.authorId:interactionSource(ws,target)?.map.ownerId||null;}
export const canRespondInteraction=(r,actor)=>r?.kind==='interaction'&&r.status==='active'&&r.interaction?.recipientId===actor&&['request_reason','request_explanation','propose_alternative','offer_reason','dispute'].includes(r.action);
export const canReplyArgument=(r,actor)=>r?.kind==='interaction'&&r.action==='dispute'&&r.status==='active'&&r.interaction?.mode==='argument'&&[r.authorId,r.interaction.recipientId].includes(actor);
export function interactionReferenceChoices(ws,comparisonId){
 const thread=ws.comparisonThreads?.find(t=>t.id===comparisonId);if(!thread)return [];
 return ws.maps.filter(m=>!m.unavailable&&thread.participants.every(actor=>m.ownerId===actor||m.visibility==='shared')).flatMap(map=>map.nodes.filter(n=>n.parent!==null).map(n=>({target:{type:'node',mapId:map.id,nodeId:n.id},label:n.title,mapId:map.id,mapName:map.name,ownerId:map.ownerId})));
}
export function interactionReference(ws,comparisonId,target){
 if(!target)return null;target=target.target||target;
 check(exact(target,['type','mapId','nodeId'])&&interactionReferenceChoices(ws,comparisonId).some(c=>eq(c.target,target)),'Point to one node on a map both participants can access.');
 const {map,item}=interactionSource(ws,target);
 return {target:structuredClone(target),snapshot:{label:item.title,frame:frameOf(map.nodes,item.id),wording:Object.fromEntries(['title','summary','details','kind','sourceTitle','sourceUrl'].map(key=>[key,item[key]||'']))}};
}
export function interactionHealth(ws,r){
 if(r.kind!=='interaction')return {state:'current'};
 const classification=interactionClassification(ws,r.target);if(!classification)return {state:'unavailable'};
 let changed=!eq(classification,r.interaction.classification);
 if(r.interaction.reference){try{changed=!eq(interactionReference(ws,r.comparisonId,r.interaction.reference.target),r.interaction.reference)||changed;}catch{return {state:'unavailable'};}}
 return {state:changed?'changed':'current'};
}
export function makeInteraction(ws,input,actor,version){
 const classification=interactionClassification(ws,input.target),parent=ws.discussions?.find(r=>r.id===input.target?.entryId),selected=input.options||[];
 if(version===undefined){
  if(input.action==='dispute')version=5;
  else if(input.action==='respond')version=isUnderstandingCheck(parent)?8:Array.isArray(selected)&&selected.includes('reply')?(input.replyTo?7:6):4;
  else version=Array.isArray(selected)&&usesInquiryChoice(input.action,selected)?8:4;
 }
 const allowed=optionsForClassification(classification,input.action,version);
 check(Array.isArray(selected)&&selected.every(id=>allowed.some(o=>o.id===id))&&new Set(selected).size===selected.length,'Choose options that apply to this source.');
 const options=allowed.filter(o=>selected.includes(o.id)).map(o=>o.id),mode=input.action==='respond'?parent?.interaction?.mode:input.mode;
 return {version,mode,options,...(version===7?{replyTo:structuredClone(input.replyTo)}:{}),...(input.placement!==undefined?{placement:input.placement}:{}),otherText:options.includes('other')?(input.otherText||'').trim():'',reference:interactionReference(ws,input.comparisonId,input.reference),recipientId:interactionRecipient(ws,input.target,input.action,actor,version),classification,signals:allowed.filter(o=>selected.includes(o.id)&&o.signal).map(o=>({optionId:o.id,tag:o.signal}))};
}
export function validateInteractionRecord(r){
 if(r.kind!=='interaction'){check(!r.interaction,'Interaction metadata belongs only to a grammar interaction.');return;}
 const m=r.interaction,c=m?.classification;
 if(m?.version===7)check(exact(m.replyTo,['entryId','version'])&&typeof m.replyTo.entryId==='string'&&m.replyTo.entryId!==r.id&&Number.isSafeInteger(m.replyTo.version)&&m.replyTo.version>0,'Invalid reply target.');
 check(exact(m,['version','mode','options','otherText','reference','recipientId','classification','signals',...(m?.version===7?['replyTo']:[]),...(m&&Object.hasOwn(m,'placement')?['placement']:[])])&&(m.version===4||m.version===5&&r.action==='dispute'||[6,7].includes(m.version)&&r.action==='respond'&&m.mode==='argument'||m.version===8&&m.mode==='inquiry')&&Object.hasOwn(INTERACTION_ACTIONS,m.mode),'Invalid interaction metadata.');
 if(Object.hasOwn(m,'placement'))check(m.version===7&&['right','above','below'].includes(m.placement),'Invalid reply placement.');
 if([6,7].includes(m.version))check(typeof r.body==='string'&&r.body.trim().length>0,'Write a reply before sending.');
 check(exact(c,['targetType','frame','edgeType','hasSource','parentAction'])&&c.targetType===r.target.type&&typeof c.hasSource==='boolean','Invalid interaction source classification.');
 check(r.action==='respond'||interactionActions(m.mode).some(a=>a.id===r.action),'Choose an interaction for this mode.');
 const allowed=optionsForClassification(c,r.action,m.version),selected=m.options;
 check(Array.isArray(selected)&&eq(selected,allowed.filter(o=>selected.includes(o.id)).map(o=>o.id)),'Choose options that apply to this source.');
 check(r.action!=='respond'||selected.length===1,'Choose one response outcome.');
 if(m.version===8){
  check(usesInquiryChoice(r.action,selected),'Choose an inquiry option for this source.');
  check(typeof r.body==='string'&&r.body.length<=10000,'Use up to 10,000 characters.');
  if(selected.includes('understanding')){
   check(selected.length===1,'Send your understanding check separately from other questions.');
   check(r.body.trim().length>0,'Describe their view in your own words.');
  }
  if(['partly_accurate','misunderstood'].includes(selected[0]))check(r.body.trim().length>0,'Explain what needs correcting.');
 }
 check(r.action!=='dispute'||selected.length>0,'Choose at least one dispute option.');
 check(typeof m.otherText==='string'&&m.otherText.length<=10000&&(selected.includes('other')||m.otherText===''),'Invalid free-form interaction text.');
 check(typeof m.recipientId==='string'&&m.recipientId!==r.authorId,'Direct this interaction to the other person.');
 check(eq(m.signals,allowed.filter(o=>selected.includes(o.id)&&o.signal).map(o=>({optionId:o.id,tag:o.signal}))),'Interaction signals must match the selected options.');
 if(m.reference!==null){const ref=m.reference;check(exact(ref,['target','snapshot'])&&exact(ref.target,['type','mapId','nodeId'])&&ref.target.type==='node'&&typeof ref.target.mapId==='string'&&typeof ref.target.nodeId==='string'&&exact(ref.snapshot,['label','frame','wording'])&&typeof ref.snapshot.label==='string'&&ref.snapshot.label.length<=2000&&['status','action','goal'].includes(ref.snapshot.frame)&&exact(ref.snapshot.wording,['title','summary','details','kind','sourceTitle','sourceUrl'])&&Object.values(ref.snapshot.wording).every(v=>typeof v==='string'&&v.length<=10000),'Invalid referenced node snapshot.');}
 check(!r.premise&&!r.adoption&&!r.reflection&&!r.definitionRefs&&!r.referenceUrl,'Use the interaction fields for this contribution.');
}
function checkIdentity(r,v){
 check(v.action===r.action&&v.interaction.mode===r.interaction.mode&&v.interaction.recipientId===r.interaction.recipientId,'An interaction keeps its action, mode, and recipient.');
}
// Run the same identity check on loaded history and on incoming writes. Never
// reinterpret a regular answer as feedback, even after a question is revised.
export function validateInquiryThread(r,parent){
 if(r.kind!=='interaction')return;
 const feedback=isUnderstandingCheck(parent)&&r.action==='respond';
 if(!feedback&&r.interaction.version!==8&&!r.history.some(v=>v.interaction.version===8))return;
 const restatement=isUnderstandingCheck(r);
 for(const v of [...r.history,r]){
  checkIdentity(r,v);
  check(isUnderstandingCheck(v)===restatement,'Start a separate question to change the type of understanding check.');
  check((v.interaction.version===8&&v.action==='respond')===feedback,'Use understanding feedback only in response to the original check.');
  if(feedback)check(v.authorId===parent.interaction.recipientId&&v.interaction.recipientId===parent.authorId,'Only the person whose view was described can give feedback.');
 }
}
export function validateInteractionEdit(ws,old,r,actor){
 if(r.kind!=='interaction'){check(!r.interaction,'Interaction metadata belongs only to a grammar interaction.');return;}
 for(const v of [...r.history,r]){validateInteractionRecord(v);checkIdentity(r,v);}
 if(old)checkIdentity(r,old);
 if(old)check(([6,7].includes(old.interaction.version)||[6,7].includes(r.interaction.version))?old.interaction.version===r.interaction.version:true,'A reply keeps its original type.');
 if(r.interaction.version===7){
  const ref=r.interaction.replyTo,addressed=ws.discussions.find(e=>e.id===ref.entryId);
  for(const v of r.history){check(eq(v.interaction.replyTo,ref),'A reply keeps its original target.');check(v.interaction.placement===r.interaction.placement,'A reply keeps its original placement.');}
  check(!old||old.interaction.placement===r.interaction.placement,'A reply keeps its original placement.');
  check(!old||eq(old.interaction.replyTo,ref),'A reply keeps its original target.');
  check(addressed&&addressed.id!==r.id&&addressed.comparisonId===r.comparisonId&&(addressed.id===r.target.entryId||addressed.kind==='interaction'&&addressed.action==='respond'&&addressed.target.entryId===r.target.entryId),'Choose a contribution in this dispute.');
  check(old||addressed.status==='active'&&addressed.version===ref.version,'The reply target changed or was withdrawn. Reopen it before sending.');
  const seen=new Set([r.id]);let current=addressed;
  while(current?.interaction?.version===7){check(!seen.has(current.id),'Reply targets cannot form a cycle.');seen.add(current.id);current=ws.discussions.find(e=>e.id===current.interaction.replyTo.entryId);}
 }
 check(r.action!=='dispute'||r.interaction.version===5,'Refresh Harmonious and choose the current dispute categories.');
 const parent=ws.discussions.find(e=>e.id===r.target.entryId),source=interactionSource(ws,r.target);
 validateInquiryThread(r,parent);
 if(r.action==='respond')check(r.target.type==='entry'&&([6,7].includes(r.interaction.version)?canReplyArgument(parent,actor):canRespondInteraction(parent,actor)),'Only the intended recipient can respond, or either dispute participant can reply.');
 else check((source&&source.map.ownerId!==actor&&(r.target.type!=='node'||source.item.parent!==null))||(['entry','inference'].includes(r.target.type)&&parent?.authorId!==actor&&parent?.kind==='argument'&&parent.action==='reason'),'Select the other person’s ordinary node or connection.');
 const expected=makeInteraction(ws,{...r,...r.interaction},actor);
 check(eq(expected,r.interaction),'The interaction source or referenced node changed. Reopen it before saving.');
}
