import {isUnderstandingCheck,optionsForClassification} from './interaction-grammar.mjs';
import {discussionHealth,discussionSource} from './discussion.mjs';

// An understanding check belongs to one direction of one comparison. A
// response addresses the saved paraphrase, even if the author edits it later.
export function understandingChecks(entries,check,actor){
  if(!isUnderstandingCheck(check)||check.status!=='active'||![check.authorId,check.interaction.recipientId].includes(actor))return [];
  const rows=new Map(),byTime=(a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id);
  for(const r of entries){
    if(!isUnderstandingCheck(r)||r.status!=='active'||r.comparisonId!==check.comparisonId||
      r.authorId!==check.authorId||r.interaction.recipientId!==check.interaction.recipientId||
      r.target.mapId!==check.target.mapId||r.target.nodeId!==check.target.nodeId)continue;
    rows.set(r.id,{question:r,replies:[]});
  }
  if(!rows.has(check.id))return [];
  for(const r of entries){
    if(r.kind!=='interaction'||r.action!=='respond'||r.interaction?.version!==8||r.status!=='active'||
      r.comparisonId!==check.comparisonId||r.authorId!==check.interaction.recipientId||
      r.interaction.recipientId!==check.authorId)continue;
    rows.get(r.target.entryId)?.replies.push(r);
  }
  for(const row of rows.values())row.replies.sort(byTime);
  return [...rows.values()].sort((a,b)=>byTime(a.question,b.question));
}

function element(tag,text,cls=''){
  const e=document.createElement(tag);e.textContent=text;e.className=cls;return e;
}

function wording(text){
  if(text.length<=240)return element('p',text,'discussion-body');
  const details=element('details','');
  details.append(element('summary',text.slice(0,200)+'… Read full text'),element('p',text,'discussion-body'));
  return details;
}

export function showUnderstandingReview(d,check,again,privatePair){
  const ws=d.c.workspace,rows=understandingChecks(d.allEntries(),check,d.actor());
  if(!rows.length||discussionSource(ws,check.target)?.map.ownerId!==check.interaction.recipientId)return;
  const own=check.authorId===d.actor(),section=element('section','','understanding-review');
  section.setAttribute('aria-label','Understanding over time');
  section.append(element('h3','Understanding over time'),
    element('p','How closely each restatement matches the author’s view. You can understand each other and still disagree.','field-help'));
  const list=element('ol',''),scope={community:!!d.c.account?.community};
  for(const {question,replies} of rows){
    const item=element('li','');item.dataset.checkId=question.id;
    item.append(element('strong',d.name(question.authorId)),wording(question.body));
    const current=discussionHealth(ws,question,scope).state==='current';
    if(!current)item.append(element('p','Earlier wording · the source has changed or is unavailable.','review-warning'));
    for(const reply of replies){
      const original=reply.sourceSnapshots?.[0]?.wording;
      if(!current||original?.version!==question.version||discussionHealth(ws,reply,scope).state!=='current'){
        if(current)item.append(element('p','Earlier wording · this response refers to a previous version.','review-warning'));
        continue;
      }
      const choice=optionsForClassification(reply.interaction.classification,'respond',8).find(o=>o.id===reply.interaction.options[0]);
      if(!choice)continue;
      item.append(element('strong',d.name(reply.authorId)+' · '+choice.label));
      if(reply.body)item.append(wording(reply.body));
    }
    if(current&&!replies.length)item.append(element('p',privatePair?'Only you can see this check while your map is private.':'Waiting for a response','field-help'));
    list.append(item);
  }
  section.append(list);
  if(own&&rows.some(r=>r.replies.length)){
    const button=element('button','Check again');button.type='button';
    button.onclick=()=>again(check.target);
    section.append(button);
  }
  d.host.append(section);
}
