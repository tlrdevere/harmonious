import {DISCUSSION_LABELS,discussionHealth} from './discussion.mjs';
import {counterpartState,sameCounterpartSource} from './counterparts.mjs';
import {interactionLabel,isUnderstandingCheck,optionsForClassification} from './interaction-grammar.mjs';
import {graphEdges} from './model.mjs';
import {stableJSON} from './account-model.mjs';
import {standstillState,STANDSTILL_ACTIONS} from './standstill.mjs';

const parentTarget=target=>['entry','inference'].includes(target?.type);
const modes=new Set(['compare','inquiry','argument']);
const timestamp=value=>{const time=Date.parse(value);return Number.isFinite(time)?time:0;};
const activity=record=>Math.max(timestamp(record.createdAt),timestamp(record.updatedAt));
const idOrder=(a,b)=>String(a.id)<String(b.id)?-1:String(a.id)>String(b.id)?1:0;
const readable=value=>String(value||'Earlier contribution').replace(/[_-]+/g,' ').replace(/^./,c=>c.toUpperCase());
const isResponse=record=>record?.kind==='reply'||record?.kind==='interaction'&&record.action==='respond'||record?.kind==='reflection'&&record.action==='outcome';

// A withdrawal of the most recent assessment clears it; it must not silently
// resurrect an older opinion. The original records remain available in history.
export function nodeAssessment(workspace,comparisonId,target,authorId){
  const thread=workspace.comparisonThreads?.find(t=>t.id===comparisonId),source=accessibleSource(workspace,target);
  const empty={state:'unassessed',label:'Not assessed',record:null,needsReview:false,authorId};
  if(!source||!thread?.participants.includes(authorId)||source.map.ownerId===authorId||![thread.aMapId,thread.bMapId].includes(target.mapId))return empty;
  const record=(workspace.discussions||[]).filter(r=>r.comparisonId===comparisonId&&r.authorId===authorId&&r.kind==='interaction'&&r.interaction?.mode==='compare'&&['endorse','disagree','decline'].includes(r.action)&&sameCounterpartSource(r.target,target)).sort((a,b)=>timestamp(b.createdAt)-timestamp(a.createdAt)||idOrder(b,a))[0];
  if(!record||record.status!=='active')return empty;
  const state={endorse:'agree',disagree:'disagree',decline:'no-position'}[record.action];
  return {state,label:interactionLabel(record),record,needsReview:discussionHealth(workspace,record).needsReview,authorId};
}

export function counterpartAssessment(workspace,comparisonId,target){
  const display=counterpartDisplay(workspace,comparisonId,target);
  return display&&['agree','disagree'].includes(display.state)?display:null;
}

// A display state is not a new opinion or relationship record. In particular,
// missing information must never acquire the meaning of an explicit disagreement.
export function counterpartDisplay(workspace,comparisonId,target){
  const pairs=counterpartState(workspace,comparisonId,target).pairs;
  if(pairs.length!==1)return null;
  const other=pairs[0].other,source=accessibleSource(workspace,target),opposite=accessibleSource(workspace,other);
  if(!source||!opposite||source.map.ownerId===opposite.map.ownerId||target.type!=='node'||other.type!=='node')return null;
  if([target,other].some(t=>!workspace.maps.find(m=>m.id===t.mapId)?.nodes.find(n=>n.id===t.nodeId)?.parent))return null;
  const reverse=counterpartState(workspace,comparisonId,other).pairs;
  if(reverse.length!==1||!sameCounterpartSource(reverse[0].other,target))return null;
  const a=nodeAssessment(workspace,comparisonId,target,opposite.map.ownerId),b=nodeAssessment(workspace,comparisonId,other,source.map.ownerId);
  const state=a.needsReview||b.needsReview?'review':[a,b].some(s=>s.state==='unassessed')?'unassessed':a.state===b.state?a.state:'mixed';
  const label={agree:'Both agree',disagree:'Both disagree','no-position':'Both no position',mixed:'Mixed positions',unassessed:'Awaiting assessment',review:'Needs review'}[state];
  return {state,label,assessments:[a,b],target,other};
}

export const isConversationRoot=record=>!!record&&!['context','standstill'].includes(record.kind)&&!isResponse(record);

// Categories describe presentation, not a conversion to the earlier grammar.
export function interactionCategory(record){
  if(record?.kind==='standstill')return 'standstills';
  if(isResponse(record))return 'responses';
  if(record?.kind==='interaction')return {compare:'positions',inquiry:'questions',argument:'challenges'}[record.interaction?.mode]||'earlier';
  if(record?.kind==='relationship')return 'positions';
  if(record?.kind==='inquiry')return 'questions';
  if(record?.kind==='counterpart')return 'counterparts';
  if(record?.kind==='argument')return record.action==='reason'?'reasons':'challenges';
  return 'earlier';
}

function recordContext(records){
  const byId=new Map(records.map(record=>[record.id,record])),modeCache=new Map(),anchorCache=new Map();
  const modeOf=record=>{
    if(!record)return 'compare';
    if(modeCache.has(record.id))return modeCache.get(record.id);
    const seen=new Set(),path=[];let current=record,mode='compare';
    while(current&&!seen.has(current.id)){
      if(modeCache.has(current.id)){mode=modeCache.get(current.id);break;}
      seen.add(current.id);path.push(current.id);
      if(current.kind==='interaction'&&modes.has(current.interaction?.mode)){mode=current.interaction.mode;break;}
      if(current.kind==='inquiry'){mode='inquiry';break;}
      if(['argument','reflection','standstill'].includes(current.kind)||current.kind==='reply'&&current.layer==='arguments'||current.target?.type==='inference'){mode='argument';break;}
      if(!parentTarget(current.target))break;
      current=byId.get(current.target.entryId);
    }
    for(const id of path)modeCache.set(id,mode);
    return mode;
  };
  const anchorOf=record=>{
    if(!record)return null;
    if(anchorCache.has(record.id))return anchorCache.get(record.id);
    const seen=new Set(),path=[];let current=record,anchor=null;
    while(current&&!seen.has(current.id)){
      if(anchorCache.has(current.id)){anchor=anchorCache.get(current.id);break;}
      seen.add(current.id);path.push(current.id);
      if(!parentTarget(current.target)){anchor=current.target||null;break;}
      const parent=byId.get(current.target.entryId);
      if(!parent)break;
      if(['relationship','correspondence'].includes(parent.kind)){anchor=current.target;break;}
      current=parent;
    }
    for(const id of path)anchorCache.set(id,anchor);
    return anchor;
  };
  return {byId,modeOf,anchorOf};
}

export const entryMode=(records,record)=>recordContext(records).modeOf(record);

function accessibleSource(workspace,target){
  const map=(workspace.maps||[]).find(candidate=>candidate.id===target?.mapId&&!candidate.unavailable);
  if(!map)return null;
  const nodes=map.nodes||[];
  if(target.type==='node'){const node=nodes.find(candidate=>candidate.id===target.nodeId);return node?{map,label:node.title}:null;}
  if(target.type==='edge'){
    const edge=graphEdges(nodes,map.relations||[]).find(candidate=>candidate.id===target.edgeId);
    return edge?{map,label:`${nodes.find(node=>node.id===edge.from)?.title||'Node'} → ${nodes.find(node=>node.id===edge.to)?.title||'Node'}`}:null;
  }
  return null;
}

function referenceText(workspace,record,sourceOf){
  const reference=record.interaction?.reference;
  if(!reference)return '';
  const source=sourceOf(reference.target),thread=workspace.comparisonThreads?.find(item=>item.id===record.comparisonId);
  // The server is the authority for access. This additional check prevents a
  // stale client record from indexing a saved snapshot after access refresh.
  if(!source||source.map.deletedAt||!thread?.participants?.length||!thread.participants.every(id=>source.map.ownerId===id||source.map.visibility==='shared'))return '';
  const wording=reference.snapshot?.wording;
  return [reference.snapshot?.label,...['title','summary','details','sourceTitle','sourceUrl'].map(key=>wording?.[key])].filter(Boolean).join(' ');
}

function present(workspace,record,context,authorName,sourceOf=target=>accessibleSource(workspace,target)){
  if(record.kind==='standstill'){
    const proposal=record.action==='propose_standstill'?record:context.byId.get(record.target.entryId),state=proposal&&standstillState(workspace,proposal),source=state?.context?.available&&accessibleSource(workspace,proposal.target),label=record.action==='propose_standstill'?(state?.label||'Unavailable'):STANDSTILL_ACTIONS[record.action]||'Standstill',preview=source?record.body||proposal.body:'Source unavailable',targetLabel=source?.label||'Unavailable source';
    const searchText=[label,state?.label,authorName(record.authorId),targetLabel,source&&preview,source&&record.action==='propose_standstill'&&state.events.flatMap(event=>[event.body,authorName(event.authorId),STANDSTILL_ACTIONS[event.action]]).join(' ')].filter(Boolean).join(' ').toLocaleLowerCase();
    return {label,choices:[],preview,searchText,mode:'argument',anchor:proposal?.target||null,response:record.action!=='propose_standstill',category:'standstills'};
  }
  const response=isResponse(record),category=interactionCategory(record),mode=context.modeOf(record),anchor=context.anchorOf(record);
  const metadata=record.interaction;
  // Saved classification keeps an earlier ground intelligible when its source
  // moves frame, loses a citation, or is subsequently revised.
  const options=record.kind==='interaction'?optionsForClassification(metadata?.classification,record.action,metadata?.version):[];
  const choices=(metadata?.options||[]).map(id=>options.find(option=>option.id===id)?.label||readable(id));
  // An accuracy judgment belongs to the paraphrase that was actually read.
  // Keep the warning even when the author edits their reply afterwards.
  const parent=response&&metadata?.version===8?context.byId.get(record.target.entryId):null;
  const earlier=response&&metadata?.version===8&&(!isUnderstandingCheck(parent)||parent.status!=='active'||
    record.sourceSnapshots?.[0]?.wording?.version!==parent.version);
  const actionLabel=interactionLabel(record),label=earlier?'Earlier wording · '+choices[0]:record.kind==='interaction'?(response?(choices[0]||'Response'):actionLabel==='Interaction'?readable(record.action):actionLabel):DISCUSSION_LABELS[record.action]||readable(record.action);
  const anchorRecord=parentTarget(anchor)?context.byId.get(anchor.entryId):null;
  const source=sourceOf(anchorRecord?.target||anchor);
  const targetLabel=source?(record.targetLabel||source.label):'Unavailable source';
  const compactChoices=choices.slice(0,2).join(' · ')+(choices.length>2?` · +${choices.length-2} more`:'');
  const detail=[metadata?.otherText,record.body].filter(value=>typeof value==='string'&&value.trim()).join(' · ');
  const preview=[response||isUnderstandingCheck(record)?'':compactChoices,detail].filter(Boolean).join(' — ')||targetLabel;
  const earlierMetadata=record.kind==='reflection'?[readable(record.reflection?.category),readable(record.reflection?.result),record.reflection?.nextStep]:[];
  // Never stringify interaction metadata: Signals and redacted history are
  // deliberately absent, and references are indexed only while accessible.
  const citation=referenceText(workspace,record,sourceOf);
  const searchText=[label,...choices,detail,authorName(record.authorId),targetLabel,source?.label,citation,...earlierMetadata,...['title','summary','details'].map(key=>record.premise?.wording?.[key])].filter(Boolean).join(' ').toLocaleLowerCase();
  const citationLabel=citation?metadata.reference.snapshot.label:'';
  return {label,choices,preview,searchText,mode,anchor,response,category,citationLabel};
}

export function interactionPresentation(workspace,record,{authorName=id=>id}={}){
  return present(workspace,record,recordContext(workspace.discussions||[]),authorName);
}

function orderedRoots(context,{mode,history=false}){
  const latest=new Map(),children=new Map();
  // Responses (including those to a withdrawn initiator) affect the activity
  // of their thread, but never become additional counted threads themselves.
  for(const record of context.byId.values()){latest.set(record.id,activity(record));const parent=parentTarget(record.target)&&context.byId.get(record.target.entryId);if(parent)children.set(parent.id,(children.get(parent.id)||0)+1);}
  const pending=[...context.byId.values()].filter(record=>!children.has(record.id));
  for(let index=0;index<pending.length;index++){
    const record=pending[index],parent=parentTarget(record.target)&&context.byId.get(record.target.entryId);
    if(!parent)continue;
    latest.set(parent.id,Math.max(latest.get(parent.id),latest.get(record.id)));
    children.set(parent.id,children.get(parent.id)-1);if(children.get(parent.id)===0)pending.push(parent);
  }
  return [...context.byId.values()].filter(record=>isConversationRoot(record)&&record.status===(history?'withdrawn':'active')&&(!mode||context.modeOf(record)===mode)).sort((a,b)=>(latest.get(b.id)||0)-(latest.get(a.id)||0)||idOrder(a,b));
}

export function conversationThreads(records,options={}){
  return orderedRoots(recordContext(records),options);
}

function comparisonContext(workspace,comparisonId){
  const comparison=workspace.comparisonThreads?.find(t=>t.id===comparisonId);
  if(!comparison||[comparison.aMapId,comparison.bMapId].some(id=>id&&!workspace.maps?.some(m=>m.id===id&&!m.unavailable&&!m.deletedAt)))return null;
  return recordContext((workspace.discussions||[]).filter(r=>r.comparisonId===comparisonId));
}

// Count once per comparison render without sorting or generating search text
// for every card in Outline. A response does not add another conversation.
export function conversationCounts(workspace,comparisonId,{history=false}={}){
  const context=comparisonContext(workspace,comparisonId),counts=new Map();
  if(!context)return counts;
  for(const entry of context.byId.values()){
    if(entry.status!==(history?'withdrawn':'active')||!isConversationRoot(entry))continue;
    const target=context.anchorOf(entry);
    if(!target)continue;
    const key=stableJSON(target);
    counts.set(key,(counts.get(key)||0)+1);
  }
  return counts;
}

// A conversation belongs to its original subject within this comparison.
// Neither the node cited in a reply nor the last mode visited changes that.
export function conversationOverview(workspace,comparisonId,{history=false,authorName=id=>id,query='',mode=null}={}){
  const context=comparisonContext(workspace,comparisonId);
  if(!context)return [];
  const words=String(query).trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  // Cache only for this projected view. A long discussion on one edge should
  // not rebuild its map's graph for every single response.
  const groups=new Map(),children=new Map(),sources=new Map();
  const sourceOf=target=>{
    if(!target)return null;
    const key=stableJSON(target);
    if(!sources.has(key))sources.set(key,accessibleSource(workspace,target));
    return sources.get(key);
  };
  for(const entry of context.byId.values()){
    if(!isResponse(entry)||!parentTarget(entry.target))continue;
    const parent=entry.target.entryId;
    if(!children.has(parent))children.set(parent,[]);
    children.get(parent).push(entry);
  }
  const describe=entry=>present(workspace,entry,context,authorName,sourceOf);
  for(const entry of orderedRoots(context,{mode,history})){
    const target=context.anchorOf(entry);
    if(!target)continue;
    // Argument replies retain the dispute as their target even when addressing
    // another reply. Earlier formats may instead nest replies under replies.
    const pending=[entry],replies=[];
    for(let i=0;i<pending.length;i++)for(const child of children.get(pending[i].id)||[]){
      pending.push(child);
      if(child.status==='active')replies.push({entry:child,presentation:describe(child)});
    }
    const presentation=describe(entry),source=sourceOf(target);
    if(source)presentation.searchText+=' '+[authorName(source.map.ownerId),source.map.name].filter(Boolean).join(' ').toLocaleLowerCase();
    // A hit can span the heading, original question and one specific reply.
    // Never combine unrelated replies into a match with no clear destination.
    const remaining=words.filter(word=>!presentation.searchText.includes(word));
    if(remaining.length&&!replies.some(r=>remaining.every(word=>r.presentation.searchText.includes(word))))continue;
    replies.sort((a,b)=>activity(a.entry)-activity(b.entry)||idOrder(a.entry,b.entry));
    // Identity includes the source map and target type. Two nodes with the
    // same title or local ID on opposite sides are separate discussions.
    const key=stableJSON(target);
    if(!groups.has(key))groups.set(key,{target,threads:[]});
    groups.get(key).threads.push({entry,presentation,replies});
  }
  return [...groups.values()];
}

export function searchInteractions(workspace,records,{mode,query='',filter='all',authorName=id=>id,limit=50}={}){
  const context=recordContext(workspace.discussions||[]),words=String(query).trim().toLocaleLowerCase().split(/\s+/).filter(Boolean),results=[];
  // Use current projected records, not stale copies retained by a search UI.
  const selected=new Set(records.map(record=>record.id));
  for(const record of context.byId.values()){
    if(!selected.has(record.id)||record.kind==='context'||record.status!=='active')continue;
    const presentation=present(workspace,record,context,authorName);
    if(mode&&presentation.mode!==mode)continue;
    if(filter==='disputes'&&(!isConversationRoot(record)||presentation.category!=='challenges'))continue;
    if(filter==='standstills'&&record.kind!=='standstill')continue;
    if(!words.every(word=>presentation.searchText.includes(word)))continue;
    results.push({entry:record,...presentation});
  }
  results.sort((a,b)=>activity(b.entry)-activity(a.entry)||idOrder(a.entry,b.entry));
  return {results:results.slice(0,Math.max(1,Number.isFinite(limit)?Math.floor(limit):50)),total:results.length};
}
