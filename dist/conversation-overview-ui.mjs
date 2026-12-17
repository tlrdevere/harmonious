import {conversationOverview,conversationCounts} from './interaction-presentation.mjs';
import {discussionSource,discussionTargetLabel} from './discussion.mjs';
import {referenceLocation} from './interaction-nodes-ui.mjs';
import {RELATION_TYPES} from './model.mjs';
import {stableJSON} from './account-model.mjs';

const el=(tag,text='',cls='')=>{const node=document.createElement(tag);node.textContent=text;node.className=cls;return node;};
const button=(label,click,cls='')=>{const node=el('button',label,cls);node.type='button';node.onclick=click;return node;};
const modes={compare:'Compare',inquiry:'Inquiry',argument:'Argument'};
const pageSize=20;
const excerpt=text=>text.length>140?text.slice(0,137).trimEnd()+'…':text;
const countLabel=n=>n+' '+(n===1?'conversation':'conversations');

// The overview is scoped to one comparison. Its filters live only in this
// panel and its return button. Reopening always reads the current projection.
export class ConversationOverviewUI{
  constructor(d){this.d=d;}
  open({target=null,query='',mode='',history=false,limit=pageSize,selected=null,control=null}={}){
    const d=this.d;
    if(d.saving||!d.canLeave())return;
    d.search.close(false);
    d.target=target;d.returnFocus=d.conversationsButton;d.overviewTrail=null;
    d.shell(history?'Withdrawn interactions':'Conversations');
    this.scope=d.thread()?.id;this.actor=d.actor();
    this.target=target;this.history=history;this.limit=limit;this.control=control;
    const panel=this.panel=el('section','','conversation-overview');
    d.overview=this;d.host.append(panel);
    if(target)panel.append(button('All conversations',()=>this.open({control}),'conversation-back'));
    const filters=el('div','','conversation-filters');
    const search=this.search=el('input');search.type='search';search.value=query;
    search.placeholder='Node, message or person';search.setAttribute('aria-label','Search conversations');
    const filter=this.filter=el('select');filter.setAttribute('aria-label','Conversation mode');
    filter.append(new Option('All modes',''));
    for(const [key,name]of Object.entries(modes))filter.append(new Option(name,key));
    filter.value=mode;
    // Searching is read-only. The shared discussion host treats form input
    // as unsaved work, which would otherwise stop access refreshes.
    filters.oninput=event=>{event.stopPropagation();this.limit=pageSize;this.render();};
    filters.append(search,filter);
    this.status=el('p','','conversation-count');this.status.setAttribute('role','status');
    this.results=el('div','','conversation-results');
    this.more=button('Show more conversations',()=>{
      const first=this.limit;this.limit+=pageSize;this.render();
      this.results.querySelectorAll('.conversation-root')[first]?.focus();
    });
    this.toggle=button(history?'Back to active interactions':'Withdrawn interactions',()=>{
      this.open({...this.options(),history:!history,limit:pageSize});
    },'conversation-back');
    panel.append(filters,this.status,this.results,this.more,this.toggle);
    this.render();d.draw();d.positionPopover();
    const row=selected&&[...this.results.querySelectorAll('[data-entry]')].find(node=>node.dataset.entry===selected);
    if(row){
      row.focus({preventScroll:true});row.scrollIntoView({block:'nearest'});
    }else{
      d.host.querySelector('header button')?.focus({preventScroll:true});
      d.interactions.showPanel();
    }
  }
  options(){
    return {target:this.target,query:this.search.value,mode:this.filter.value,history:this.history,limit:this.limit,control:this.control};
  }
  render(){
    const d=this.d,ws=d.c.workspace;
    if(!this.panel.isConnected||d.host.hidden)return;
    if(d.actor()!==this.actor||d.thread()?.id!==this.scope){d.close({focus:false});return;}
    const {mode,query,history,target}=this.options();
    const groups=conversationOverview(ws,this.scope,{mode,query,history,authorName:id=>d.name(id)})
      .filter(group=>!target||stableJSON(group.target)===stableJSON(target));
    const previous=document.activeElement?.closest('[data-entry]');
    const total=groups.reduce((n,g)=>n+g.threads.length,0);
    this.status.textContent=total?countLabel(total):query.trim()||mode?'No conversations match these filters.':history?'No withdrawn interactions.':'No conversations yet. Select a node or connection to get started.';
    this.results.replaceChildren();
    let remaining=this.limit;
    for(const group of groups){
      const section=this.heading(group.target);
      // The same claim can appear on both maps. Include its location when
      // a member navigates the results by button, skipping the headings.
      const description=[...section.children].map((node,i)=>node.id=`conversation-source-${this.results.childElementCount}-${i}`).join(' ');
      for(const thread of group.threads.slice(0,remaining)){
        const result=this.thread(thread,query);
        for(const link of result.querySelectorAll('button'))link.setAttribute('aria-describedby',description);
        section.append(result);
      }
      this.results.append(section);
      remaining-=group.threads.length;
      if(remaining<=0)break;
    }
    this.more.hidden=total<=this.limit;
    if(!history){
      const withdrawn=conversationCounts(ws,this.scope,{history:true});
      this.toggle.hidden=target?!withdrawn.has(stableJSON(target)):!withdrawn.size;
    }
    if(previous&&!previous.isConnected){
      const row=[...this.results.querySelectorAll('[data-entry]')].find(node=>node.dataset.entry===previous.dataset.entry);
      (row||this.search).focus({preventScroll:true});
    }
    d.positionPopover();
  }
  heading(target){
    const d=this.d,ws=d.c.workspace,section=el('section','','conversation-group');
    const source=discussionSource(ws,target);
    if(source){
      section.dataset.mapId=target.mapId;
      if(target.type==='node')section.dataset.nodeId=target.nodeId;
      else section.dataset.edgeId=target.edgeId;
      const location=target.type==='node'?referenceLocation(d,source.map,source.item):
        [d.name(source.map.ownerId),source.map.name,RELATION_TYPES[source.item.type]?.label||'Connection'].join(' · ');
      section.append(el('small',location));
    }
    section.append(el('h3',source?.label||discussionTargetLabel(ws,target)));
    return section;
  }
  thread({entry,presentation,replies},query){
    const box=el('article','','conversation-thread'),d=this.d;
    const row=button('',()=>this.select(entry.id),'discussion-list-item conversation-root');
    row.dataset.entry=entry.id;row.dataset.mode=presentation.mode;
    row.append(el('small',modes[presentation.mode]+' · '+d.name(entry.authorId)),el('strong',presentation.label));
    if(presentation.preview!==entry.targetLabel&&presentation.preview!==presentation.label)row.append(el('span',excerpt(presentation.preview)));
    box.append(row);
    if(replies.length){
      // Prefer the answer containing the search term, even in a long exchange.
      const terms=query.toLocaleLowerCase().split(/\s+/).filter(word=>word&&!presentation.searchText.includes(word));
      const match=terms.length&&replies.findLast(r=>terms.every(word=>r.presentation.searchText.includes(word)));
      const {entry:reply,presentation:p}=match||replies.at(-1);
      const link=button('',()=>this.select(reply.id),'conversation-reply');
      link.dataset.entry=reply.id;
      const label=replies.length===1?'1 response':replies.length+' responses · '+(match?'Match':'Latest');
      const text=reply.body||reply.interaction?.otherText||(p.citationLabel&&'Cites “'+p.citationLabel+'”');
      link.append(el('small',label+' · '+d.name(reply.authorId)),el('span',excerpt([p.label,text].filter(Boolean).join(' · '))));
      box.append(link);
    }
    return box;
  }
  async select(id){
    const d=this.d,options=this.options();
    if(d.c.account?.community&&(!await d.checkCommunityPair(id)||d.overview!==this||
      options.query!==this.search.value||options.mode!==this.filter.value))return;
    if(!d.revealInteraction(id))return;
    d.overviewTrail={actor:this.actor,comparison:this.scope,entry:id,options:{...options,selected:id}};
    const back=d.restoreOverviewLink(id);
    d.positionPopover();d.interactions.showPanel(true);
    if(!d.c.presentation?.outline)back?.focus({preventScroll:true});
  }
}
