import {IDEA_PAGE_SIZE,ideaPage,sharedDiscoveryMaps} from './idea-discovery.mjs';
import {presentationRoute} from './presentation-route.mjs';

const frames={all:'All frames',status:'Status Quo',action:'Transformative Action',goal:'Goal State'};
const byId=id=>document.getElementById(id);
function element(tag,text='',style=''){
  const el=document.createElement(tag);
  el.textContent=text;
  if(style)el.className=style;
  return el;
}
function button(text,action,style){
  const el=element('button',text,style);
  el.type='button';el.onclick=action;
  return el;
}
const resultKey=(map,node)=>JSON.stringify([map,node]);

export class IdeaBrowser{
  constructor(library){
    this.library=library;
    this.c=library.c;
    this.visits=new Map();
    this.back=button('Back to ideas',()=>{
      this.returning=history.state?.ideaVisit;
      history.back();
    },'citation-back');
    this.back.id='back-to-ideas';this.back.hidden=true;
    byId('reference-detail').before(this.back);
    this.reset();
  }
  reset(visit=null){
    this.frame=visit?.frame||'all';this.limit=visit?.limit||IDEA_PAGE_SIZE;this.disclosed=new Set(visit?.disclosed);
    this.include=visit&&this.available(visit)?visit:null;
  }
  checkIdentity(){
    const scope=this.scope();
    if(this.identity===scope)return;
    this.identity=scope;this.visits.clear();this.reset();this.leaveSource();
    if(this.library.browsing&&this.library.discoveryView==='ideas')byId('library-search').value=this.library.query='';
  }
  actor(){return this.c.accountMode?this.c.account?.actor?.id:this.c.participation.actorId;}
  scope(){
    return JSON.stringify([this.actor(),this.c.account?.facilitator?.epoch]);
  }
  maps(){return sharedDiscoveryMaps(this.c.workspace,this.actor());}
  available(visit){
    if(!visit||visit.scope!==this.scope())return false;
    const map=this.maps().find(m=>m.id===visit.mapId);
    return !!map?.nodes.some(n=>n.parent!=null&&n.id===visit.nodeId);
  }
  searchChanged(){
    this.limit=IDEA_PAGE_SIZE;
    this.disclosed.clear();
  }
  findCard(mapId,nodeId){
    return [...byId('library-results').querySelectorAll('.idea-card')].find(
      card=>card.dataset.map===mapId&&card.dataset.node===nodeId);
  }
  render(host,maps,previous){
    const {items,more}=ideaPage(maps,{query:this.library.query,frame:this.frame,limit:this.limit,include:this.include});
    this.include=null;
    this.limit=Math.max(this.limit,Math.ceil(items.length/IDEA_PAGE_SIZE)*IDEA_PAGE_SIZE);
    const tools=element('div','','idea-tools');
    const label=element('label','Frame');label.htmlFor='idea-frame';
    const filter=element('select');filter.id='idea-frame';
    for(const [key,text] of Object.entries(frames))filter.add(new Option(text,key));
    filter.value=this.frame;
    filter.onchange=()=>{
      this.frame=filter.value;this.searchChanged();this.library.render();
      byId('idea-frame').focus({preventScroll:true});
    };
    const count=element('span',more?'Showing the first '+items.length+' ideas':items.length+(items.length===1?' idea':' ideas'));
    count.setAttribute('role','status');
    tools.append(label,filter,count);host.append(tools);
    items.forEach((item,index)=>host.append(this.card(item,index)));
    if(!items.length){
      const empty=element('div','','library-empty');
      const filtered=this.frame!=='all'||this.library.query;
      empty.append(element('h2',filtered?'No matching ideas':'No shared ideas yet'),
        element('p',filtered?'Try different words or another frame.':'Ideas appear here when shared maps have nodes under their three main frames.'));
      if(filtered){
        const clear=button('Clear filters',()=>{
          this.reset();this.library.query='';byId('library-search').value='';
          this.library.render();byId('library-search').focus();
        });
        clear.id='idea-clear';empty.append(clear);
      }
      host.append(empty);
    }
    if(more){
      const next=button('Show more ideas',()=>{
        const offset=this.limit;this.limit+=IDEA_PAGE_SIZE;
        this.library.render();
        byId('library-results').querySelectorAll('.idea-open')[offset]?.focus();
      });
      next.id='idea-more';host.append(next);
    }
    // Account polling redraws the cards. Keep the same action focused even
    // if a newly shared map changed the order of the results.
    if(previous){
      const card=previous.closest('.idea-card');
      const target=card?this.findCard(card.dataset.map,card.dataset.node)?.querySelector(
        previous.matches('summary')?'summary':'.idea-open'):byId(previous.id);
      (target||byId('library-search')).focus({preventScroll:true});
    }
  }
  card({map,node,frame,parentTitle,summary},index){
    const card=element('article','','idea-card');
    card.dataset.map=map.id;card.dataset.node=node.id;card.dataset.frame=frame;
    const key=resultKey(map.id,node.id);
    card.append(element('span',frames[frame],'idea-frame'));
    if(parentTitle)card.append(element('p','Under “'+parentTitle+'”','idea-parent'));
    const title=element('h2',node.title);title.id='idea-title-'+index;
    card.append(title);
    if(summary)card.append(node.questionnaireItem?element('p','Response · '+summary,'idea-response'):element('p',summary,'idea-summary'));
    const actions=element('div','','idea-actions');
    const source=element('details','','idea-source');
    source.open=this.disclosed.has(key);
    const label=element('summary','Show source');label.setAttribute('aria-describedby',title.id);
    source.append(label);
    // Resolve labels only on disclosure. A map owner may have copied or
    // adapted the wording, or rated the statement in disagreement.
    const identify=()=>{
      label.textContent=source.open?'Hide source':'Show source';
      if(source.open){
        this.disclosed.add(key);
        source.append(element('p',map.name),element('p','Map owner · '+this.library.name(map)));
      }else{
        this.disclosed.delete(key);
        source.querySelectorAll('p').forEach(p=>p.remove());
      }
    };
    if(source.open)identify();
    source.ontoggle=()=>{if(source.isConnected&&source.open!==!!source.querySelector('p'))identify();};
    const open=button('Open idea',()=>this.open(map.id,node.id),'idea-open');
    open.setAttribute('aria-describedby',title.id);
    actions.append(source,open);card.append(actions);
    return card;
  }
  snapshot(mapId,nodeId){
    return {mapId,nodeId,scope:this.scope(),query:byId('library-search').value,
      frame:this.frame,limit:this.limit,disclosed:new Set(this.disclosed)};
  }
  remember(key,visit){
    this.visits.set(key,visit);
    if(this.visits.size>12)this.visits.delete(this.visits.keys().next().value);
  }
  reopen(key,route){
    // After a reload the authenticated workspace and node URL remain, but
    // the previous search and source disclosures are gone.
    const visit={mapId:route.get('source'),nodeId:route.get('node'),scope:this.scope()};
    if(!this.available(visit)){this.unavailable(visit);return;}
    this.remember(key,visit);
    this.library.openSource(visit.mapId,visit.nodeId,{ideaVisit:key});
  }
  async open(mapId,nodeId){
    if(this.pending)return;
    const visit=this.snapshot(mapId,nodeId),url=location.href;
    this.pending=true;
    try{
      const fresh=!this.c.account||await this.c.account.refresh();
      if(url!==location.href||this.c.mode!=='library'||visit.scope!==this.scope()||
        visit.query!==byId('library-search').value||visit.frame!==this.frame)return;
      if(!fresh){this.accessError();return;}
      this.c.message();
      if(!this.available(visit)){this.unavailable(visit);return;}
      // History carries an opaque key. Search text and source disclosures
      // stay on this page and are discarded when the account changes.
      const key=crypto.randomUUID();
      this.remember(key,visit);
      this.library.openSource(mapId,nodeId,{ideaVisit:key,push:true});
    }finally{this.pending=false;}
  }
  enterSource(key,push){
    const visit=this.visits.get(key);
    this.current=visit;this.back.hidden=!visit;
    if(!visit)return;
    const state={ideaVisit:key};
    if(push){
      history.replaceState(state,'','#'+presentationRoute({library:'comparisons',browse:'ideas'}));
      history.pushState(state,'','#'+presentationRoute({source:visit.mapId,node:visit.nodeId}));
    }
    requestAnimationFrame(()=>{
      if(this.c.mode!=='discover'||this.current!==visit)return;
      this.c.presentation?.refresh();
      this.back.focus({preventScroll:true});this.back.scrollIntoView({block:'start'});
    });
  }
  leaveSource(){this.current=null;this.back.hidden=true;}
  accessError(){
    this.c.message('Unable to check access. Finish saving or check your connection and try again.');
    byId('workspace-message').scrollIntoView({block:'nearest'});
  }
  restore(visit){
    if(!this.library.openDiscovery('ideas',visit))return;
    const match=this.findCard(visit.mapId,visit.nodeId);
    const focus=match?.querySelector('.idea-open')||byId('library-search');
    focus.focus({preventScroll:true});(match||focus).scrollIntoView({block:'center'});
  }
  unavailable(visit){
    this.leaveSource();
    if(visit.scope===this.scope())this.restore(visit);
    else this.library.openDiscovery('ideas');
    this.c.message('This idea is unavailable. Its map may no longer be shared.');
  }
  async revisit(route,oldURL){
    // Forward can reopen an idea after the reader changed the previous
    // entry to Compass or List. The explicit button still means Ideas.
    const returning=this.returning;this.returning=null;
    const key=returning||history.state?.ideaVisit,visit=this.visits.get(key);
    if(!visit||visit.scope!==this.scope())return false;
    const source=!returning&&route.get('source')===visit.mapId&&route.get('node')===visit.nodeId;
    if(!returning&&!source&&route.get('browse')!=='ideas')return false;
    const url=location.href;
    const fresh=!this.c.account||await this.c.account.refresh();
    if(location.href!==url||visit.scope!==this.scope())return true;
    if(!fresh){
      // Stay on the previous screen. Recreate a failed Back step so a
      // second attempt can still return to the original results.
      if(this.current===visit)history.pushState({ideaVisit:key},'',oldURL);
      else history.replaceState(null,'',oldURL);
      this.c.presentation?.routeChanged();
      this.accessError();
      return true;
    }
    this.c.message();
    if(!this.available(visit))this.unavailable(visit);
    else if(source)this.library.openSource(visit.mapId,visit.nodeId,{ideaVisit:key});
    else this.restore(visit);
    return true;
  }
}
