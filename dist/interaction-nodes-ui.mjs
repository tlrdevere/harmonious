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
import {conversationAnchor} from './conversation-tree.mjs';
import {discussionSource,discussionSourceSnapshot} from './discussion.mjs';
import {interactionReferenceChoices} from './interaction-grammar.mjs';
import {interactionPresentation} from './interaction-presentation.mjs';
import {questionnaireNodeSummary} from './questionnaire-model.mjs';
import {stableJSON} from './account-model.mjs';
import {RELATION_TYPES,frameOf} from './model.mjs';
import {startComparisonThread} from './workspace.mjs';

const frames={status:'Status Quo',action:'Transformative Action',goal:'Goal State'};
const el=(tag,text='',cls='')=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node;};
const button=(text,click)=>{const node=el('button',text);node.type='button';node.onclick=click;return node;};
const field=(host,text,control,id)=>{
  control.id=id;const label=el('label',text);label.htmlFor=id;host.append(label,control);return label;
};
const sameNode=(a,b)=>a.mapId===b.mapId&&a.nodeId===b.nodeId;

function wording(host,text,cls=''){
  if(!text)return;
  const p=el('p',text,'discussion-body '+cls);
  if(text.length<=320){host.append(p);return;}
  const more=el('details');more.append(el('summary',text.slice(0,160)+'… Read more'),p);host.append(more);
}

// The topic follows the original interaction, even when the message being
// answered or its citation points elsewhere. Authorize against the live view.
export function interactionContext(d,target,{record,replyTo,dispute=false}={}){
  const ws=d.c.workspace,entries=d.allEntries(),anchor=conversationAnchor(entries,{target});
  const source=anchor&&discussionSource(ws,anchor),box=el('section','','interaction-context');
  box.setAttribute('aria-label','Conversation context');
  if(!source){box.append(el('p','Original source unavailable','review-warning'));return {box,anchor:null};}
  const edge=anchor.type==='edge',type=edge?RELATION_TYPES[source.item.type]?.label||'Connection':'Worldview node';
  // Two questionnaire items can have the same wording in different frames.
  const frame=!edge&&frames[frameOf(source.map.nodes,source.item.id)];
  box.append(el('small',[type,d.name(source.map.ownerId),source.map.name,frame].filter(Boolean).join(' · ')),el('strong',source.label));
  const summary=edge?source.item.note:questionnaireNodeSummary(source.item);
  wording(box,summary,dispute&&!edge?'disputed-node-description':'');
  if(target.type==='entry'||target.type==='inference'){
    const id=replyTo?.entryId||target.entryId,entry=entries.find(r=>r.id===id);
    const version=replyTo?.version??record?.sourceSnapshots?.[0]?.wording?.version??entry?.version;
    const message=entry?.status==='active'&&[entry,...entry.history].find(r=>r.version===version);
    const quote=el('div','','interaction-addressed');box.append(quote);
    if(!message)quote.append(el('p','The addressed message is no longer available.','review-warning'));
    else{
      const p=interactionPresentation(ws,message);
      const revision=version>1||entry.version!==version?' · version\u00a0'+version:'';
      quote.append(el('small','Replying to '+d.name(message.authorId)+' · '+p.label+revision));
      const choices=p.choices.filter(label=>label!==p.label);
      if(choices.length)quote.append(el('p',choices.join(' · ')));
      wording(quote,[message.interaction?.otherText,message.body].filter(Boolean).join('\n'));
      const ref=message.interaction?.reference;
      if(ref&&interactionReferenceChoices(ws,entry.comparisonId).some(r=>sameNode(r.target,ref.target))){
        quote.append(el('p','Cited in this message · '+ref.snapshot.label,'field-help'));
      }
      if(entry.version!==version)quote.append(el('p','This message has since been edited.','field-help'));
    }
  }
  return {box,anchor};
}

function mapIndex(map){return new Map(map.nodes.map(n=>[n.id,n]));}
function path(nodes,item,compact=false){
  const parts=[];let parent=nodes.get(item.parent);
  // Keep the results list short. The chosen node has its full parent path.
  while(parent&&parts.length<nodes.size){
    parts.push(parent.title);parent=nodes.get(parent.parent);
    if(compact&&parent&&parts.length===2){parts.push('…');break;}
  }
  return parts.reverse().join(' / ');
}
export function referenceLocation(d,map,item){
  return [d.name(map.ownerId),map.name,path(mapIndex(map),item)].filter(Boolean).join(' · ');
}

export function referencePreview(d,target,{snapshot=null}={}){
  const source=discussionSource(d.c.workspace,target);
  const preview=el('section','','interaction-reference-preview');
  if(!source)return preview;
  const {map,item}=source;
  preview.append(el('small',snapshot?'Referenced node':'Selected node'),el('strong',item.title),el('p',referenceLocation(d,map,item),'field-help'));
  if(snapshot&&snapshot.label!==item.title)preview.append(el('p','Cited as “'+snapshot.label+'”','field-help'));
  wording(preview,questionnaireNodeSummary(item));
  if(item.details||item.sourceTitle||item.sourceUrl){
    const details=el('details');details.append(el('summary','Details and source'));
    wording(details,[item.details,item.sourceTitle,item.sourceUrl].filter(Boolean).join('\n'));preview.append(details);
  }
  return preview;
}

function comparisonMaps(d,ws){
  const t=d.thread();
  return [t?.aMapId||d.c.sides.a.mapId,t?.bMapId||d.c.sides.b.mapId].map(id=>ws.maps.find(m=>m.id===id&&!m.unavailable));
}

function comparisonVisibility(d,ws){
  return comparisonMaps(d,ws).map(m=>m&&[m.id,m.visibility]).sort((a,b)=>String(a?.[0]).localeCompare(String(b?.[0])));
}

function pickerChoices(d,ws=d.c.workspace){
  const thread=d.thread(),maps=comparisonMaps(d,ws);
  // A community reply can only cite one of the two maps in the pair.
  // The grammar also requires that both members can read the cited node.
  const eligible=d.c.account?.community?{maps:maps.filter(Boolean),comparisonThreads:ws.comparisonThreads}:ws;
  if(thread)return interactionReferenceChoices(eligible,thread.id);
  // Before the first message a comparison may still be a local selection.
  // Use the normal participant and eligibility rules without saving a thread.
  const [a,b]=maps;
  if(!a||!b||a.id===b.id||![a.ownerId,b.ownerId].includes(d.actor()))return [];
  const preview={maps:eligible.maps,comparisonThreads:[]};
  const pair=startComparisonThread(preview,a.id,b.id,d.actor());
  return interactionReferenceChoices(preview,pair.id);
}

export function hasPrivateSource(d,maps=comparisonMaps(d,d.c.workspace)){
  return d.c.accountMode&&!d.c.fileMode&&maps.some(map=>map?.visibility!=='shared');
}

// Keep the audience the author saw, including on a retry. Checking only
// the current maps would let a second tab turn a private save into a send.
export function reviewPairAudience(d){
  const space=d.c.account?.community;
  if(!space)return ()=>{};
  const actor=d.actor(),pair=d.thread()?.id,visibility=stableJSON(comparisonVisibility(d,d.c.workspace));
  return ws=>{
    if(space!==d.c.account?.community||actor!==d.actor()||pair&&d.thread()?.id!==pair||
      !comparisonMaps(d,ws).every(Boolean)||stableJSON(comparisonVisibility(d,ws))!==visibility)
      throw Error('Access to this comparison changed. Reopen it to review who can read your contribution.');
  };
}

export function messageAudience(d){
  if(d.c.fileMode)return 'This comparison and its messages stay in the workspace file. Anyone with the file can read them.';
  if(!d.c.accountMode)return 'The message stays in this workspace with the comparison.';
  const maps=comparisonMaps(d,d.c.workspace),other=maps.find(m=>m&&m.ownerId!==d.actor());
  if(!maps.every(Boolean)||other&&other.visibility!=='shared')return 'Access to this comparison depends on both maps.';
  if(!other)return 'Only you can read this comparison.';
  const name=d.name(other.ownerId);
  if(d.c.account?.community&&d.c.account.spaces?.testSpaces)
    return 'This conversation stays in '+d.c.account.community.name+'. '+name+' is fictional and can’t reply.';
  if(hasPrivateSource(d,maps))return 'Only you can read this comparison while your map is private. If you share it later, '+name+' can read earlier messages too.'+
    (d.c.account?.community?' Saving privately sends no alert.':'');
  return 'Only you and '+name+' can read messages in this comparison.';
}

// A two-view question requires an existing second node from the same map.
// All other references remain optional. The first node is always the target.
export class InteractionNodesUI{
  constructor(d,form,oldReference,onCreationChange,request=null){
    this.d=d;this.onCreationChange=onCreationChange;
    this.request=request;
    this.pair=request?.kind==='pair'?request:null;
    this.host=el('section','','interaction-reference');this.host.setAttribute('aria-label','Node reference');
    this.visibility=stableJSON(comparisonVisibility(d,d.c.workspace));
    const actions=el('div','','interaction-node-actions');
    this.use=button('Use an existing node',()=>this.find());
    this.create=button('Create a node in my map',()=>this.choose('new'));
    actions.append(this.use);
    if(!request)actions.append(this.create);
    this.preview=el('div');this.remove=button('Remove reference',()=>this.choose(null));
    this.remove.className='discussion-text-action';
    this.buildSearch();
    if(!request)this.buildCreation();
    this.host.append(el('strong',this.pair?'Second view':'Node reference (optional)'),actions,this.searchPanel,this.preview);
    if(!request)this.host.append(this.creation,this.remove);
    this.host.hidden=request?.kind==='source';
    this.audience=el('div','','interaction-audience');this.audience.id='interaction-audience';this.audience.setAttribute('aria-live','polite');
    this.title?.setAttribute('aria-describedby',this.audience.id);
    form.append(this.host);
    this.choose(oldReference||null,false);
    if(this.pair)this.find(false);
  }
  buildSearch(){
    const panel=this.searchPanel=el('div','','interaction-node-search');panel.hidden=true;
    const search=this.search=el('input');search.type='search';search.placeholder=this.pair?'Search this map':'Node, map, branch or author';
    field(panel,this.pair?'Choose another view on this map':'Find a node',search,'interaction-node-search');
    const mine=this.mine=el('input');mine.type='checkbox';mine.id='interaction-mine';
    const label=el('label','','interaction-mine');label.append(mine,'My nodes only');
    this.count=el('small');this.count.setAttribute('role','status');
    this.results=el('div','','interaction-node-results');
    this.more=button('Show more nodes',()=>{
      const first=this.limit;this.limit+=20;this.renderResults();
      this.results.children[first]?.focus();
    });
    const dismiss=()=>{this.closeSearch();this.use.focus();this.d.positionPopover();};
    if(!this.pair)panel.append(label);
    panel.append(this.count,this.results,this.more,button('Close search',dismiss));
    panel.onkeydown=e=>{
      if(e.key!=='Escape'||e.isComposing||e.defaultPrevented)return;
      e.preventDefault();e.stopPropagation();dismiss();
    };
    this.use.setAttribute('aria-expanded','false');
    panel.oninput=e=>{e.stopPropagation();this.limit=20;this.renderResults();};
    search.onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
  }
  closeSearch(){
    this.choices=[];this.results.replaceChildren();this.searchPanel.hidden=true;
    if(this.pair)this.use.hidden=false;
    this.use.setAttribute('aria-expanded','false');
  }
  available(ws){
    const choices=pickerChoices(this.d,ws);
    if(!this.pair)return choices;
    return choices.filter(c=>c.mapId===this.pair.mapId&&c.ownerId===this.pair.owner&&c.target.nodeId!==this.pair.nodeId);
  }
  find(focus=true){
    this.limit=20;this.searchPanel.hidden=false;this.use.setAttribute('aria-expanded','true');
    if(this.pair)this.use.hidden=true;
    const d=this.d,ws=d.c.workspace,maps=new Map(ws.maps.map(m=>[m.id,m])),indexes=new Map();
    this.choices=this.available(ws).map(choice=>{
      const map=maps.get(choice.mapId);
      if(!indexes.has(map.id))indexes.set(map.id,mapIndex(map));
      const nodes=indexes.get(map.id),item=nodes.get(choice.target.nodeId);
      const context=[d.name(map.ownerId),map.name,path(nodes,item,true)].join(' · ');
      const summary=questionnaireNodeSummary(item);
      return {...choice,context,summary,search:[item.title,context,summary].join(' ').toLocaleLowerCase()};
    });
    this.renderResults();if(focus)this.search.focus();
  }
  renderResults(){
    const words=this.search.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const matches=this.choices.filter(c=>(!this.mine.checked||c.ownerId===this.d.actor())&&words.every(w=>c.search.includes(w)));
    this.results.replaceChildren();
    for(const choice of matches.slice(0,this.limit)){
      const row=button('',()=>this.choose(choice.target));row.dataset.nodeId=choice.target.nodeId;row.dataset.mapId=choice.mapId;
      row.append(el('strong',choice.label),el('small',choice.context));
      if(choice.summary)row.append(el('span',choice.summary));
      this.results.append(row);
    }
    this.count.textContent=matches.length?matches.length+' accessible '+(matches.length===1?'node':'nodes'):this.pair?'No other views match this search.':'No matching nodes on maps both people can access.';
    this.more.hidden=matches.length<=this.limit;this.d.positionPopover();
  }
  buildCreation(){
    const fields=this.creation=el('div','','interaction-new-node');
    const d=this.d,community=d.c.account?.community;
    const maps=community?comparisonMaps(d,d.c.workspace):d.c.workspace.maps;
    const available=maps.filter(m=>m&&!m.unavailable&&!m.deletedAt&&m.ownerId===d.actor()&&m.visibility==='shared');
    const map=this.map=el('select'),frame=this.frame=el('select'),title=this.title=el('input');title.maxLength=200;
    for(const m of available)map.append(new Option(m.name,m.id));
    const preferred=comparisonMaps(d,d.c.workspace).find(m=>m&&available.includes(m));
    if(preferred)map.value=preferred.id;
    else if(available.length){map.prepend(new Option('Choose a shared map',''));map.value='';}
    for(const [id,label]of Object.entries(frames))frame.append(new Option(label,id));
    field(fields,'Your shared map',map,'interaction-new-map');field(fields,'Frame',frame,'interaction-new-frame');
    this.titleLabel=field(fields,'New node title',title,'interaction-new-title');
    title.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)e.preventDefault();};
    map.onchange=frame.onchange=()=>this.updateAudience();
    if(!available.length){
      this.create.disabled=true;
      this.host.append(el('p',community?'You can link a node both of you can read. To add a new node here, your map in this comparison must be shared.':
        'Creating a node here requires a shared map of your own. Your private maps stay private.','field-help'));
    }
  }
  choose(value,changed=true){
    this.value=value;this.closeSearch();
    if(this.title&&!value&&changed)this.title.value='';
    const creating=value==='new';
    this.onCreationChange(creating);
    if(creating)this.titleLabel.before(this.audience);else if(!this.pair||!changed)this.host.after(this.audience);
    if(this.pair)this.use.textContent=value?'Change second view':'Choose second view';
    if(this.creation){
      this.create.setAttribute('aria-pressed',String(creating));this.creation.hidden=!creating;
      this.title.required=this.map.required=creating;this.remove.hidden=!value;
    }
    this.preview.replaceChildren();this.reviewed=null;
    if(value&&!creating){
      const ws=this.d.c.workspace;
      const accessible=this.available(ws).some(c=>sameNode(c.target,value));
      if(accessible){
        this.reviewed=this.review(ws);
        this.preview.append(referencePreview(this.d,value));
        if(this.pair)this.host.querySelector('[role=alert]')?.remove();
      }else this.preview.append(el('p','Reference unavailable. Remove it or choose another.','interaction-reference-preview review-warning'));
    }
    this.preview.hidden=!this.preview.childElementCount;this.updateAudience();
    if(changed){
      this.d.dirty=true;this.d.c.status();this.d.positionPopover();
      const control=creating?this.title:value?this.preview:this.use;
      if(value&&!creating)this.preview.tabIndex=-1;
      control.focus({preventScroll:true});control.scrollIntoView({block:creating?'center':'nearest'});
    }
  }
  updateAudience(){
    const d=this.d,local=!d.c.accountMode;
    this.audience.replaceChildren(el('p',messageAudience(d)));
    if(this.request&&hasPrivateSource(d))this.audience.append(el('p','Saving this question sends no alert. To send a new question, use a shared map. You can review sharing in Map settings.'));
    if(this.value==='new'){
      const where=this.map.value?' under '+frames[this.frame.value]+' on '+this.map.selectedOptions[0].text:'';
      const audience=d.c.account?.sharingSpace?.name||'the beta';
      this.audience.append(el('p',local?'The new node'+where+' stays in this workspace.':'Everyone in '+audience+' can see the new shared node'+where+'.'));
    }else if(this.reviewed)this.audience.append(el('p','This links the existing node. Neither map changes.'));
    if(d.c.account?.facilitator?.context)this.audience.append(el('p','Facilitator contributions go through review before publication.'));
  }
  needsSecondView(){return this.pair&&(!this.reviewed||!this.searchPanel.hidden);}
  read(){
    if(!this.searchPanel.hidden)throw Error('Choose a node or close the search before sending.');
    if(this.value==='new'){
      if(!this.title.value.trim())throw Error('Enter a title for the node you want to add.');
      return {reference:null,newNode:{mapId:this.map.value,frame:this.frame.value,title:this.title.value}};
    }
    if(this.value&&!this.reviewed)throw Error('Remove the unavailable reference or choose another node.');
    return {reference:this.value,newNode:null};
  }
  review(ws){
    const source=discussionSource(ws,this.value);
    return source&&stableJSON([discussionSourceSnapshot(ws,this.value),referenceLocation(this.d,source.map,source.item)]);
  }
  checkReference(ws){
    if(this.reviewed&&!this.available(ws).some(c=>sameNode(c.target,this.value))){
      this.reviewed=null;this.closeSearch();
      this.preview.replaceChildren(el('p',this.pair?'Second view unavailable. Choose another.':'Reference unavailable. Remove it or choose another.','interaction-reference-preview review-warning'));
      this.updateAudience();
      throw Error('The referenced node is no longer available. Your draft is still here.');
    }
    if(this.visibility!==stableJSON(comparisonVisibility(this.d,ws))){
      this.updateAudience();
      throw Error('Access to the comparison changed. Reopen it to review the audience before sending.');
    }
    if(this.reviewed&&this.review(ws)!==this.reviewed){
      throw Error('The referenced node changed. Review your selection before sending. Your draft is still here.');
    }
  }
}
