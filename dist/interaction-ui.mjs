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
import {showUnderstandingReview} from './inquiry-review.mjs';
import {isUnderstandingCheck,interactionActions,interactionOptions,optionsForClassification,interactionMode,interactionLabel,interactionReferenceChoices,canReplyArgument} from './interaction-grammar.mjs';
import {makeDiscussion,discussionSource,discussionTargetLabel,discussionSourceSnapshot,discussionHealth} from './discussion.mjs';
import {conversationAnchor} from './conversation-tree.mjs';
import {validateWorkspace} from './workspace.mjs';
import {synchronizeIdeas} from './adoption.mjs';
import {questionnaireNodeSummary} from './questionnaire-model.mjs';
import {stableJSON} from './account-model.mjs';
import {interactionContext,InteractionNodesUI,referencePreview,messageAudience,hasPrivateSource} from './interaction-nodes-ui.mjs';
import {InteractionApplicationUI} from './interaction-application-ui.mjs';
import {interactionPresentation,conversationThreads} from './interaction-presentation.mjs';

const interactionEl=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;return e;};
const interactionButton=(text,run,cls='')=>{const e=interactionEl('button',text,cls);e.type='button';e.onclick=run;return e;};
const interactionField=(host,text,input,id)=>{input.id=id;const label=interactionEl('label',text);label.htmlFor=id;host.append(label,input);return input;};
const nodeRequestLabels={source:'Request a source',pair:'Ask about two views'};

export class InteractionUI{
  constructor(d){this.d=d;this.c=d.c;this.application=new InteractionApplicationUI(this);}
  // Both the shared map inspector and the comparison panel use this list.
  // Carry only IDs and revisions through the comparison chooser.
  requestButtons(map,node,start){
    if(node.parent===null||map.ownerId===this.d.actor()||map.visibility!=='shared'||!this.c.library.eligibleMap(map))return [];
    const button=kind=>interactionButton(nodeRequestLabels[kind],()=>start({
      kind,actor:this.d.actor(),owner:map.ownerId,revision:map.revision,version:node.ideaVersion,mapId:map.id,nodeId:node.id
    }));
    const buttons=[button('source')];
    if(map.nodes.some(n=>n.parent!==null&&n.id!==node.id))buttons.push(button('pair'));
    return buttons;
  }
  requestAvailable(request,ws=this.c.workspace){
    const map=ws.maps.find(m=>m.id===request.mapId),node=map?.nodes?.find(n=>n.id===request.nodeId);
    return this.d.actor()===request.actor&&this.c.library.eligibleMap(map)&&map.ownerId===request.owner&&
      map.visibility==='shared'&&map.revision===request.revision&&node&&node.parent!==null&&node.ideaVersion===request.version;
  }
  startRequest(request){
    if(!this.requestAvailable(request)){
      this.c.message('This view changed or is no longer shared. Review it before starting a question.');return;
    }
    if(![this.c.sides.a.mapId,this.c.sides.b.mapId].includes(request.mapId))return;
    this.compose(request.kind==='source'?'request_reason':'request_explanation',null,{request});
    this.d.draw();
  }
  sourceActions(){
    const d=this.d,ws=this.c.workspace,target=d.target,source=discussionSource(ws,target);
    d.shell(discussionTargetLabel(ws,target));
    if(!source){d.host.append(interactionEl('p','Select a node or connection.'));return;}
    const own=source.map.ownerId===d.actor(),ordinary=target.type==='edge'||source.item.parent!==null;
    d.host.append(interactionEl('p',d.name(source.map.ownerId),'discussion-byline'));
    if(d.mode()==='argument'&&target.type==='node'){if(ordinary&&!d.dialogue?.active)d.host.append(interactionButton('Open argument canvas',()=>d.dialogue.open(target),'primary'));this.argumentLog();}
    const wording=[questionnaireNodeSummary(source.item),source.item.details,source.item.note].filter(Boolean).join('\n');
    if(wording)d.host.append(interactionEl('p',wording,'discussion-body source-wording'));
    if(source.item.sourceTitle||source.item.sourceUrl){const citation=interactionEl('p',source.item.sourceTitle||'Source','field-help');if(source.item.sourceUrl){const a=interactionEl('a','Open source');a.href=source.item.sourceUrl;a.target='_blank';a.rel='noopener noreferrer';citation.append(' · ',a);}d.host.append(citation);}
    if(ordinary&&!own){
      const actions=interactionActions(d.mode()).filter(action=>action.id!=='dispute'||interactionOptions(ws,target,'dispute').length>0);
      const buttons=actions.map(action=>interactionButton(action.label,()=>this.compose(action.id)));
      if(d.mode()==='inquiry'&&target.type==='node')buttons.splice(2,0,interactionButton('Check my understanding',()=>this.compose('request_explanation',null,{checkTarget:target})));
      d.actionGroup({compare:'Your position',inquiry:'Ask or offer',argument:'Critique'}[d.mode()],buttons);
      if(d.mode()!=='argument'&&target.type==='node'){
        const shortcuts=this.requestButtons(source.map,source.item,request=>this.startRequest(request));
        // Use the same mode switch as the toolbar, retaining this exact
        // source even when two questionnaire items have the same wording.
        if(d.mode()==='compare')shortcuts.push(interactionButton('Ask a question',()=>{
          d.reasoning.setFocus('inquiry');
          this.showPanel(true);
        }));
        d.actionGroup(d.mode()==='compare'?'Inquiry':'Quick questions',shortcuts);
      }
      if(d.mode()==='argument'&&!actions.length)d.host.append(interactionEl('p','This is an organizational connection. Select a node or a typed reasoning connection to dispute.','field-help'));
    }
    if(own&&target.type==='node'&&ordinary){
      const actions=[interactionButton('Edit in my map',()=>{if(d.canLeave())this.c.library.openMap(source.map.id,source.item.id);})];
      d.actionGroup('Your node',actions);
    }
    if(target.type==='node'&&source?.map.nodes.find(n=>n.id===source.item.parent)?.parent===null)d.actionGroup('View',[interactionButton('Focus this branch',()=>{if(d.canLeave())d.canvas.topicFocus.focus(source.map.id,source.item.id);})]);
    const context=(ws.discussions||[]).find(r=>r.kind==='context'&&r.status==='active'&&stableJSON(r.target)===stableJSON(target));
    const definitions=[];if(own&&ordinary)definitions.push(interactionButton('Philosophy',()=>{if(d.canLeave())this.c.library.definitions.choose(target);}));else if(context)definitions.push(interactionButton('Philosophy',()=>d.openContexts(target)));d.actionGroup('Foundations',definitions);
    if(d.mode()==='compare'&&target.type==='node'&&ordinary){
      d.host.append(interactionEl('p',d.counterparts.state(target).label,'field-help counterpart-state'));
      d.actionGroup('Counterparts',d.counterparts.actions(target));
    }
    const attached=conversationThreads(d.allEntries(),{mode:d.mode()}).filter(r=>stableJSON(conversationAnchor(ws.discussions,r))===stableJSON(target));
    const remaining=attached.filter(r=>!(d.mode()==='argument'&&target.type==='node'&&r.kind==='interaction'&&r.action==='dispute'));
    if(remaining.length)d.host.append(interactionButton(`View ${remaining.length} attached ${remaining.length===1?'interaction':'interactions'}`,()=>this.list(target),'discussion-text-action'));
    if(!own&&target.type==='node')this.c.account?.safety?.add(d.host,{kind:'node',mapId:source.map.id,nodeId:source.item.id},source.map);
    d.positionPopover();
  }
  responses(id){return this.d.allEntries().filter(r=>r.kind==='interaction'&&r.action==='respond'&&r.target.entryId===id).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));}
  argumentLog(){
    const d=this.d,ws=this.c.workspace,section=interactionEl('section','','argument-log');
    const entries=d.recentConversations(d.allEntries().filter(r=>r.kind==='interaction'&&r.action==='dispute'&&stableJSON(r.target)===stableJSON(d.target)));
    const active=entries.filter(r=>r.status==='active'),withdrawn=entries.filter(r=>r.status==='withdrawn');
    section.append(interactionEl('h3',`Disputes (${active.length})`));
    if(discussionSource(ws,d.target)?.item.parent!==null)d.standstills.sourceControls(section,d.target);
    if(!active.length)section.append(interactionEl('p','No disputes recorded on this node yet.','field-help'));
    const render=r=>{
      const p=interactionPresentation(ws,r),replies=this.responses(r.id),current=replies.filter(reply=>reply.status==='active'),latest=current.at(-1);
      const card=interactionEl('details','','argument-log-entry'),summary=interactionEl('summary'),body=interactionEl('div','','argument-log-detail');
      card.dataset.dispute=r.id;
      summary.append(interactionEl('strong',`${d.name(r.authorId)} · ${p.choices.join(' · ')}`),interactionEl('small',new Date(r.createdAt).toLocaleString(),'argument-log-date'));
      const excerpt=text=>text.length>160?text.slice(0,157)+'…':text;
      if(r.body||r.interaction.otherText)summary.append(interactionEl('span',excerpt([r.body,r.interaction.otherText].filter(Boolean).join(' · ')),'argument-log-preview'));
      const outcome=latest?interactionPresentation(ws,latest).label:null;
      summary.append(interactionEl('span',latest?`${current.length} ${current.length===1?'response':'responses'} · Latest: ${d.name(latest.authorId)} — ${outcome}`:'No response yet','argument-log-response'));
      if(latest?.body)summary.append(interactionEl('span',excerpt(latest.body),'argument-log-preview'));
      summary.append(interactionEl('span','Details','argument-log-expand'));
      if(r.status==='withdrawn')body.append(interactionEl('p','Withdrawn dispute','discussion-state'));
      this.content(r,body);
      body.append(interactionEl('h4','Responses'));
      if(!replies.length)body.append(interactionEl('p','No response yet.','field-help'));
      for(const reply of replies){
        const response=interactionEl('section','','argument-log-reply');response.dataset.response=reply.id;
        response.append(interactionEl('strong',`${d.name(reply.authorId)}${reply.status==='withdrawn'?' · Withdrawn response':''}`),interactionEl('small',new Date(reply.createdAt).toLocaleString(),'argument-log-date'));
        this.content(reply,response);this.replyControl(reply,response,'Reply to this response');d.standstills.pointControls(response,reply);
        if(reply.authorId===d.actor()&&reply.status==='active')response.append(interactionButton('Manage response',()=>this.open(reply.id),'discussion-text-action'));
        body.append(response);
      }
      this.replyControl(r,body);d.standstills.pointControls(body,r);
      if(r.authorId===d.actor())body.append(interactionButton('Manage dispute',()=>this.open(r.id),'discussion-text-action'));
      card.append(summary,body);card.addEventListener('toggle',()=>d.positionPopover());return card;
    };
    for(const r of active)section.append(render(r));
    if(withdrawn.length){const history=interactionEl('details','','argument-log-history');history.append(interactionEl('summary',`Withdrawn disputes (${withdrawn.length})`));for(const r of withdrawn)history.append(render(r));section.append(history);}
    section.argumentSnapshot=stableJSON(ws);d.host.append(section);
  }
  refreshArgumentLog(){
    const d=this.d,old=d.host?.querySelector('.argument-log');
    if(!old||d.host.hidden||d.mode()!=='argument'||d.target?.type!=='node'||d.dirty||d.saving||d.host.querySelector('form'))return;
    if(old.argumentSnapshot===stableJSON(this.c.workspace))return;
    const open=new Set([...old.querySelectorAll('details[open][data-dispute]')].map(el=>el.dataset.dispute)),standstillOpen=new Set([...old.querySelectorAll('details[open][data-standstill-history]')].map(el=>el.dataset.standstillHistory)),historyOpen=old.querySelector('.argument-log-history')?.open;
    const focused=document.activeElement,focusId=old.contains(focused)&&focused.closest('[data-dispute]')?.dataset.dispute,responseId=focused?.closest('[data-response]')?.dataset.response,scroll=d.host.scrollTop;
    this.argumentLog();const next=d.host.querySelector('.argument-log:last-child');old.replaceWith(next);
    for(const el of next.querySelectorAll('[data-dispute]'))el.open=open.has(el.dataset.dispute);
    for(const el of next.querySelectorAll('[data-standstill-history]'))el.open=standstillOpen.has(el.dataset.standstillHistory);
    const history=next.querySelector('.argument-log-history');if(history)history.open=!!historyOpen;
    if(focusId){const card=[...next.querySelectorAll('[data-dispute]')].find(el=>el.dataset.dispute===focusId),scope=responseId?[...card?.querySelectorAll('[data-response]')||[]].find(el=>el.dataset.response===responseId):card,button=focused.matches('button')&&[...scope?.querySelectorAll('button')||[]].find(el=>el.textContent===focused.textContent);(button||card?.querySelector('summary'))?.focus({preventScroll:true});}
    d.positionPopover();d.host.scrollTop=scroll;
  }
  replyControl(record,host,label=null){
    const d=this.d,root=record.action==='respond'?this.c.workspace.discussions.find(r=>r.id===record.target.entryId):record;
    if(!canReplyArgument(root,d.actor())||record.status!=='active')return false;
    const first=root.interaction.recipientId===d.actor()&&!this.responses(root.id).length;
    host.append(interactionButton(label||(first?'Respond':'Reply'),()=>{d.target={type:'entry',entryId:root.id};this.compose(first?'respond':'reply',null,{replyTo:{entryId:record.id,version:record.version}});},'primary'));return true;
  }
  content(r,host){
    const d=this.d,ws=this.c.workspace,p=interactionPresentation(ws,r);
    if(r.interaction.replyTo){const addressed=ws.discussions.find(e=>e.id===r.interaction.replyTo.entryId);if(addressed){host.append(interactionButton('Replying to '+d.name(addressed.authorId)+' · version '+r.interaction.replyTo.version,()=>{const root=ws.discussions.find(e=>e.id===r.target.entryId);if(d.dialogue?.active){this.open(addressed.id);d.dialogue.reveal(addressed.id);}else if(root?.target.type==='node')d.dialogue.open(root.target,{entry:addressed.id});else this.open(addressed.id);},'discussion-text-action'));}}
    if(!isUnderstandingCheck(r))for(const label of p.choices)host.append(interactionEl('p',label,'interaction-selected'));
    for(const text of [r.interaction.otherText,r.body].filter(Boolean))host.append(interactionEl('p',text,'discussion-body'));
    if(r.interaction.reference){
      const ref=r.interaction.reference,accessible=interactionReferenceChoices(ws,r.comparisonId).some(choice=>stableJSON(choice.target)===stableJSON(ref.target));
      if(accessible){
        const box=referencePreview(d,ref.target,{snapshot:ref.snapshot});
        box.append(interactionButton('Show referenced node',()=>this.c.library.followCitation(r)));
        host.append(box);
      }else host.append(interactionEl('p','Reference no longer available','field-help'));
    }
    const health=discussionHealth(ws,r,{community:!!this.c.account?.community});if(['changed','unavailable'].includes(health.state))host.append(interactionEl('p',health.label,'review-warning'));
    // The opened contribution and each entry in the argument log use this
    // same renderer. A reply must target its own author, never the root.
    if(r.status==='active'&&r.authorId!==d.actor())this.c.account?.safety?.add(host,{kind:'discussion',id:r.id},r);
    if(r.history.length){const history=interactionEl('details','','interaction-history');history.append(interactionEl('summary','Earlier versions'));for(const revision of r.history){const section=interactionEl('section'),presentation=interactionPresentation(ws,revision);section.append(interactionEl('strong',`Version ${revision.version}`));for(const label of presentation.choices)section.append(interactionEl('p',label,'interaction-selected'));for(const text of [revision.interaction.otherText,revision.body].filter(Boolean))section.append(interactionEl('p',text,'discussion-body'));history.append(section);}host.append(history);}
  }
  compose(action,old=null,{replyTo=null,placement=undefined,checkTarget=null,request=null}={}){
    const d=this.d;if(!d.canLeave())return;
    const continuation=action==='reply'||[6,7].includes(old?.interaction.version);if(continuation)action='respond';
    const target=request?{type:'node',mapId:request.mapId,nodeId:request.nodeId}:old?.target||checkTarget||d.target;
    const ws=this.c.workspace,parent=target.type==='entry'?ws.discussions.find(r=>r.id===target.entryId):null;
    replyTo=old?.interaction.replyTo||replyTo||(continuation&&!old&&parent?{entryId:parent.id,version:parent.version}:null);
    placement=old?old.interaction.placement:placement;
    const mode=request?'inquiry':old?interactionMode(old):action==='respond'?interactionMode(parent):d.mode();
    const pair=request?.kind==='pair',sourceRequest=request?.kind==='source';
    const checkOnly=!!checkTarget||isUnderstandingCheck(old),feedback=action==='respond'&&isUnderstandingCheck(parent);
    d.activateMode(mode);d.target=target;d.shell(request?nodeRequestLabels[request.kind]:checkTarget?'Check my understanding':old?'Edit '+interactionLabel(old):continuation?'Reply':interactionLabel(action));
    const converting=action==='dispute'&&old?.interaction.version===4;
    const {box,anchor}=interactionContext(d,target,{record:old,replyTo,dispute:action==='dispute'});
    const claim=anchor&&discussionSourceSnapshot(ws,anchor);
    d.host.append(box);
    if(placement)d.host.append(interactionEl('p',`Place ${placement==='right'?'to the right':placement} of this response. Placement does not change the meaning of your reply.`,'field-help'));
    const form=interactionEl('form','','interaction-form');
    const choices=continuation||checkOnly||request?[]:interactionOptions(ws,target,action).filter(o=>!old||o.id!=='understanding');
    const selected=new Set(sourceRequest?['source']:checkOnly?['understanding']:continuation?['reply']:converting?[]:old?.interaction.options||[]);
    if(sourceRequest)form.append(interactionEl('p','Ask for evidence or a source for this view.','field-help'));
    if(feedback)form.append(interactionEl('p','How well does this describe your view? You can correct the wording without taking a position on their views.','field-help'));
    if(old&&action==='dispute'&&!choices.length){d.host.append(interactionEl('p','This source no longer offers dispute choices. You can keep the saved interaction or withdraw it from its details.','review-warning'),interactionButton('Back to interaction',()=>this.open(old.id)));d.positionPopover();return;}
    const reviewed=discussionSourceSnapshot(ws,target),recordId=old?.id||'discussion-'+crypto.randomUUID(),nodeId='node-'+crypto.randomUUID();
    let stagedEdit=null,stagedDraft=null;
    const previousChoices=old?optionsForClassification(old.interaction.classification,action,old.interaction.version):[],earlierChoices=!old||continuation||checkOnly?[]:[...selected].filter(id=>!choices.some(option=>option.id===id)).map(id=>previousChoices.find(option=>option.id===id)||{id,label:id.replaceAll('_',' ')});
    if(converting){form.append(interactionEl('p','This argument used the earlier dispute choices. Choose one or more current categories to save an edit. Its previous wording and choices stay in history.','review-warning'),interactionEl('p','Earlier choices: '+old.interaction.options.map(id=>previousChoices.find(o=>o.id===id)?.label||id).join(' · '),'field-help'));}
    const groups=new Map();if(earlierChoices.length){form.append(interactionEl('p','The source changed since this interaction was saved. Clear the earlier choices below before saving an updated interaction. The previous version keeps its original choices.','review-warning'));groups.set('Earlier choices',earlierChoices);}
    for(const option of choices){const group=action==='respond'?'Your response':option.group||'Options';if(!groups.has(group))groups.set(group,[]);groups.get(group).push(option);}
    const other=interactionEl('textarea');other.rows=3;other.maxLength=10000;other.value=old?.interaction.otherText||'';const otherWrap=interactionEl('div');interactionField(otherWrap,'Other',other,'interaction-other');
    const syncOther=()=>{otherWrap.hidden=!selected.has('other');d.positionPopover();};
    for(const [name,options]of groups){const fieldset=interactionEl('fieldset','','interaction-options');fieldset.append(interactionEl('legend',name));
      for(const option of options){const label=interactionEl('label','','interaction-choice'),control=interactionEl('input');control.type=action==='respond'?'radio':'checkbox';control.name='interaction-option';control.value=option.id;control.checked=selected.has(option.id);const text=interactionEl('span');text.append(interactionEl('span',option.label));if(option.helper)text.append(interactionEl('small',option.helper,'field-help'));label.append(control,text);fieldset.append(label);control.onchange=()=>{
          if(action==='respond')selected.clear();
          if(control.checked&&action==='request_explanation'){
            for(const input of form.querySelectorAll('input[name="interaction-option"]')){
              if(input!==control&&(option.id==='understanding'||input.value==='understanding')){
                input.checked=false;selected.delete(input.value);
              }
            }
          }
          control.checked?selected.add(option.id):selected.delete(option.id);
          d.dirty=true;syncPrompt();syncOther();
        };
      }
      form.append(fieldset);
    }
    form.append(otherWrap);syncOther();
    const comment=interactionEl('textarea');comment.rows=3;comment.maxLength=10000;comment.required=continuation;
    comment.value=pair?'How do these two views fit together?':converting?[old.body,old.interaction.otherText].filter(Boolean).join('\n\n'):old?.body||'';
    const prompt=pair?'Your question':sourceRequest?'Comment (optional)':continuation?'Reply':action.startsWith('request_')?'Your question (optional)':action==='propose_alternative'?'Proposed wording or comment (optional)':'Comment (optional)';
    interactionField(form,prompt,comment,'interaction-comment');
    const guidance=interactionEl('p','','field-help');guidance.id='check-guidance';form.append(guidance);
    const syncPrompt=()=>{
      const restating=selected.has('understanding'),correcting=feedback&&(selected.has('misunderstood')||selected.has('partly_accurate'));
      comment.required=pair||continuation||restating||correcting;
      form.querySelector('label[for="interaction-comment"]').textContent=restating?'Their view in your own words (required)':correcting?'What needs correcting? (required)':prompt;
      guidance.hidden=!restating;
      if(restating){
        guidance.textContent='Describe what you think the author means. They can tell you what you got right or missed. This check is sent separately from other questions.';
        comment.setAttribute('aria-describedby',guidance.id);
      }else comment.removeAttribute('aria-describedby');
    };
    syncPrompt();
    // Keyboard users can tab directly into a response. Associate the
    // original node and addressed contribution with that first group.
    // Refer to the visible text so withdrawing access also removes it.
    const context=[...box.querySelectorAll(':scope > small,:scope > strong,.interaction-addressed > small,.interaction-addressed > p,.interaction-addressed summary')];
    const first=form.querySelector('fieldset')||comment;
    if(context.length)first.setAttribute('aria-describedby',context.map((el,i)=>el.id='interaction-context-'+i).join(' '));
    const label=this.c.account?.community&&hasPrivateSource(d)?'Save for myself':old?'Save changes':mode==='compare'?'Record position':
      hasPrivateSource(d)?'Save for myself':continuation?'Send reply':action==='respond'?'Send response':
      'Send '+(action==='dispute'?'dispute':action==='offer_reason'?'offer':action==='propose_alternative'?'proposal':'request');
    const submit=interactionButton(label,null,'primary');
    const nodes=new InteractionNodesUI(d,form,old?.interaction.reference?.target,creating=>{
      submit.textContent=creating?label+(this.c.accountMode?' and add shared node':' and add node'):label;
    },request);
    if(pair){
      form.prepend(nodes.host);
      if(context.length)nodes.search.setAttribute('aria-describedby',context.map(el=>el.id).join(' '));
    }
    submit.setAttribute('aria-describedby',nodes.audience.id);
    form.append(submit);d.host.append(form);
    if(request)form.append(interactionButton('Cancel',()=>d.close(),'discussion-text-action'));
    // Only activating the button can write. A soft keyboard can submit a
    // form without dispatching an Enter key event on the title field.
    form.onsubmit=e=>e.preventDefault();
    submit.onclick=async()=>{
      if(d.saving||!form.reportValidity())return;
      if(nodes.needsSecondView()){
        this.error(nodes.host,'Choose a second view from this map before sending.');
        d.positionPopover();return;
      }
      if(pair&&!comment.value.trim()){this.error(form,'Write a question about these two views.');return;}
      if(earlierChoices.some(option=>selected.has(option.id))){this.error(form,'Clear the earlier choices that are no longer offered for this source before saving.');d.positionPopover();return;}d.saving=true;d.dirty=true;d.host.inert=true;
      try{
        if(!this.c.editor.flushDraft())throw Error('Finish your map edit first.');this.c.captureActive();
        const {reference,newNode}=nodes.read();
        const thread=await this.c.ensureComparison();
        const input={id:recordId,kind:'interaction',action,target,comparisonId:thread.id,body:comment.value,interaction:{mode,...(continuation&&replyTo?{replyTo}:{}),...(placement!==undefined?{placement}:{}),options:[...selected],otherText:other.value,reference}};
        const draft=stableJSON({input,newNode});
        const prepare=workspace=>{
          const already=workspace.discussions.find(r=>r.id===recordId);
          if(!old&&already){
            if(stagedDraft&&draft!==stagedDraft)throw Error('Your earlier message was saved, but this draft has further changes. Your draft is still here. Copy it before reopening the saved message.');
            return {workspace,record:already};
          }
          if(old&&stableJSON(already)!==stableJSON(old)){
            if(stagedEdit&&stableJSON(already)===stableJSON(stagedEdit)){
              if(draft===stagedDraft)return {workspace,record:already};
              throw Error('Your earlier edit was saved, but this draft has further changes. Your draft is still here. Copy it before closing and reopening the saved interaction.');
            }
            throw Error('This interaction was edited in another session. Your draft is still here. Copy it before closing and reopening the latest interaction.');
          }
          nodes.checkReference(workspace);
          if(request&&!this.requestAvailable(request,workspace))throw Error('This view changed or is no longer shared. Review it before sending. Your draft is still here.');
          if(stableJSON(discussionSourceSnapshot(workspace,target))!==stableJSON(reviewed))throw Error('The source changed. Close this form and review it before sending. Your draft is still here.');
          // Responses target entries. Check the underlying claim as well.
          if(!anchor||!claim||stableJSON(discussionSourceSnapshot(workspace,anchor))!==stableJSON(claim))throw Error('The original claim changed or is unavailable. Review it before sending. Your draft is still here.');
          const candidate=structuredClone(workspace);
          if(newNode){
            const map=candidate.maps.find(m=>m.id===newNode.mapId&&m.ownerId===d.actor()&&m.visibility==='shared'&&!m.unavailable&&!m.deletedAt);
            if(!map||this.c.account?.community&&![thread.aMapId,thread.bMapId].includes(map.id))throw Error('Choose your shared map in this comparison.');
            if(!map.nodes.some(n=>n.id===newNode.frame&&n.parent===null))throw Error('Choose a frame on your map.');
            map.nodes.push({id:nodeId,parent:newNode.frame,title:newNode.title.trim(),summary:'',details:'',kind:'position',structuralType:'nesting',timeScope:'present',sourceTitle:'',sourceUrl:'',confidence:null});
            map.revision++;map.updatedAt=new Date().toISOString();synchronizeIdeas(candidate,map);input.interaction.reference={type:'node',mapId:map.id,nodeId};
          }
          const record=makeDiscussion(candidate,input,d.actor(),old);candidate.discussions=candidate.discussions.filter(r=>r.id!==record.id);candidate.discussions.push(record);validateWorkspace(candidate);if(old)stagedEdit=structuredClone(record);stagedDraft=draft;
          const prepared={workspace:candidate,record};
          if(request&&this.c.account&&!this.c.account.community){
            prepared.reviewedPair=[thread.aMapId,thread.bMapId].map(id=>{
              const map=workspace.maps.find(m=>m.id===id&&!m.unavailable&&!m.deletedAt);
              if(!map)throw Error('One of these maps is no longer available.');
              return {id,visibility:map.visibility,revision:map.revision};
            });
          }
          return prepared;
        };
        const result=this.c.account?await this.c.account.commitCandidate(prepare):prepare(this.c.workspace);
        if(result.facilitatorDraft){d.dirty=false;d.saving=false;d.close();return;}
        if(!this.c.account){this.c.workspace=result.workspace;this.c.markDirty();if(this.c.activeMapId)this.c.loadMap(this.c.activeMapId);}
        d.dirty=false;d.saving=false;this.c.library.render();this.c.renderComparison();this.open(result.record.id);if(d.dialogue?.active){d.dialogue.refresh();d.dialogue.reveal(result.record.id);}
        this.showPanel(true);
      }catch(error){
        // The fresh account projection may hide a question and its citation
        // together. Retain only the author's editable fields in that case.
        if(!discussionSource(this.c.workspace,anchor)||[target.entryId,replyTo?.entryId].some(id=>id&&!d.allEntries().some(r=>r.id===id&&r.status==='active'))){
          box.replaceChildren(interactionEl('p','The original node or message is unavailable. Your draft is still here.','review-warning'));
        }
        this.error(form,error.code==='community_busy'
          ?'This community is busy. Your draft is still here. Choose “'+submit.textContent+'” again to retry.'
          :error.message);
      }finally{d.saving=false;d.host.inert=false;this.c.status();d.positionPopover();}
    };d.positionPopover();this.showPanel(true);
  }
  showPanel(focus=false){
    const d=this.d,header=d.host.querySelector('header');
    d.host.scrollTop=0;
    // The old control disappears when changing panels. Start at the
    // context, without opening a phone keyboard or skipping the question.
    const close=header?.querySelector('button');
    if(focus&&!d.host.inert)close?.focus({preventScroll:true});
    // Saves release inert after the redraw. Never steal focus back if
    // the member has already moved on to another field or a new panel.
    requestAnimationFrame(()=>{
      if(!header?.isConnected||d.host.hidden)return;
      if(focus&&document.activeElement===document.body)close?.focus({preventScroll:true});
      if(this.c.presentation?.outline&&document.activeElement===close)header.scrollIntoView({block:'start'});
    });
  }
  error(host,message){
    let alert=host.querySelector('[role=alert]');
    if(!alert){
      alert=interactionEl('p');alert.setAttribute('role','alert');alert.tabIndex=-1;
      // Tab from a validation error should reach the choices in this form.
      if(host.tagName==='FORM')host.prepend(alert);else host.append(alert);
    }
    alert.textContent=message;
    // The submission lock is lifted by the caller's finally block.
    queueMicrotask(()=>{
      if(!alert.isConnected||this.d.host.hidden)return;
      alert.focus({preventScroll:true});alert.scrollIntoView({block:'nearest'});
    });
  }
  refreshAudience(){
    const d=this.d,label=d.host.querySelector('.interaction-saved-audience');
    if(!label||!d.viewId)return;
    const text=messageAudience(d);
    if(label.textContent!==text)label.textContent=text;
  }
  open(id,{selectedResponse=null}={}){
    const d=this.d;if(!d.canLeave())return;const r=this.c.workspace.discussions.find(r=>r.id===id);if(!r)return;
    d.activateMode(interactionMode(r));d.target={type:'entry',entryId:id};d.shell(interactionPresentation(this.c.workspace,r).label);d.viewId=id;if(d.dialogue?.active){d.dialogue.selected=id;d.dialogue.refresh();}
    const question=r.action.startsWith('request_');
    if(r.action==='respond'||question){
      d.host.append(interactionContext(d,r.target,{record:r,replyTo:r.interaction.replyTo}).box);
      d.host.append(interactionEl('p',(question?'Asked by ':'')+d.name(r.authorId),'discussion-byline'));
    }else d.host.append(interactionEl('p',d.name(r.authorId)+' · '+r.targetLabel,'discussion-byline'));
    d.host.append(interactionEl('p',messageAudience(d),'interaction-audience interaction-saved-audience'));
    const parent=r.target.type==='entry'?this.c.workspace.discussions.find(p=>p.id===r.target.entryId):null;
    this.content(r,d.host);
    const argumentReply=this.replyControl(r,d.host);
    if(r.interaction?.mode==='argument')d.standstills.pointControls(d.host,r);
    if(!argumentReply&&r.status==='active'&&r.action!=='respond'&&['request_reason','request_explanation','propose_alternative','offer_reason','dispute'].includes(r.action)&&r.interaction.recipientId===d.actor())d.actionGroup('Your response',[interactionButton('Respond',()=>this.compose('respond'))]);
    if(r.status==='withdrawn')d.host.append(interactionEl('p','Withdrawn','discussion-state'));
    const replies=this.responses(id);
    if(replies.length){d.host.append(interactionEl('h3','Responses'));for(const reply of replies){const row=this.row(reply);if(reply.id===selectedResponse){row.setAttribute('aria-current','true');row.dataset.selectedResponse=reply.id;}d.host.append(row);}}
    if(r.status==='active'&&r.interaction.version===8&&(isUnderstandingCheck(r)||isUnderstandingCheck(parent))){
      showUnderstandingReview(d,parent||r,checkTarget=>this.compose('request_explanation',null,{checkTarget}),hasPrivateSource(d));
    }
    if(parent)d.host.append(interactionButton(isUnderstandingCheck(parent)?'Back to the restatement':'Back to '+interactionPresentation(this.c.workspace,parent).label,()=>this.follow(parent.id),'discussion-text-action'));
    // The separate beta map-application receipt is not a community record.
    // Replies can still link or add a node directly in the response form.
    if(!this.c.account?.community)this.application.actions(r);
    if(r.status==='active'&&r.authorId===d.actor())d.actionGroup('Manage',[interactionButton('Edit',()=>this.compose(r.action,r)),interactionButton('Withdraw',()=>{if(confirm('Withdraw this interaction?'))d.save({...r,status:'withdrawn'},r);})]);
    d.draw();d.positionPopover();if(selectedResponse)d.host.querySelector('[data-selected-response]')?.focus({preventScroll:true});
  }
  async follow(id){
    const d=this.d,trail=d.host.querySelector('.conversation-return')&&d.overviewTrail;
    if(this.c.account?.community&&!await d.checkCommunityPair(id))return;
    if(!d.revealInteraction(id))return;
    if(trail){
      trail.entry=id;
      d.restoreOverviewLink(id);
    }
    // A response may have been several screens down its parent's list.
    this.showPanel(true);
  }
  row(r){const d=this.d,p=interactionPresentation(this.c.workspace,r,{authorName:id=>d.name(id)}),button=interactionButton('',()=>this.follow(r.id),'discussion-list-item');button.dataset.entry=r.id;button.append(interactionEl('strong',`${p.label} · ${d.name(r.authorId)}${r.status==='withdrawn'?' · Withdrawn':''}`),interactionEl('small',r.targetLabel),interactionEl('p',p.preview));return button;}
  async list(target=null,records=null,{category=null,history=false}={}){
    const d=this.d;
    if(this.c.account?.community&&!await d.checkCommunityPair())return;
    if(!d.canLeave())return;d.target=target;d.shell({compare:'Compare interactions',inquiry:'Inquiry interactions',argument:'Argument interactions'}[d.mode()]);
    d.groupTarget=target;d.groupCategory=category;
    const allowed=records&&new Set(records.map(r=>r.id)),matches=r=>(!allowed||allowed.has(r.id))&&(!target||records||stableJSON(conversationAnchor(d.allEntries(),r))===stableJSON(target))&&(!category||d.attachmentCategory(r)===category);
    const entries=conversationThreads(d.allEntries(),{mode:d.mode(),history}).filter(matches);
    if(history)d.host.append(interactionEl('h3','Withdrawn interactions'));
    if(!entries.length)d.host.append(interactionEl('p',history?'No withdrawn interactions.':'No interactions here yet. Select another person’s node or connection to begin.'));for(const r of entries)d.host.append(this.row(r));
    if(!records){const earlier=conversationThreads(d.allEntries(),{mode:d.mode(),history:!history}).filter(matches);if(earlier.length||history)d.host.append(interactionButton(history?'Back to active interactions':'Withdrawn interactions',()=>this.list(target,null,{category,history:!history}),'discussion-text-action'));}
    d.draw();d.positionPopover();
  }
}
