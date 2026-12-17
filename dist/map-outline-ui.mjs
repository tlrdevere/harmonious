import {DELETED_SOURCE_NAME} from './account-model.mjs';
import {outlineMap,outlineConnections} from './outline-projection.mjs';
import {topicNodeKey} from './topic-focus-ui.mjs';
import {questionnaireNodeSummary} from './questionnaire-model.mjs';
import {confidenceBadge} from './confidence-ui.mjs';

const mapOutlineEl=(tag,text='',className='')=>{const el=document.createElement(tag);el.textContent=text;el.className=className;return el;};
const mapOutlineButton=(text,action)=>{const b=mapOutlineEl('button',text);b.type='button';b.onclick=action;return b;};

// This is a presentation of the existing map. All commands go back to its controller.
export class MapOutlineUI{
 constructor(c,host,kind='map'){
  this.c=c;this.host=host;this.kind=kind;this.sessions=new Map();
  this.toolbar=mapOutlineEl('div','','outline-toolbar');this.search=mapOutlineEl('input');this.search.type='search';this.search.placeholder='Find a node';this.search.setAttribute('aria-label','Find a node in this outline');
  this.search.oninput=()=>{this.revealed=null;this.state.query=this.search.value;this.state.limit=120;this.render(true);};
  this.expand=mapOutlineButton('Expand all',()=>{this.revealed=null;for(const row of this.projection.rows)this.state.expanded.add(row.id);this.render(true);});
  this.collapse=mapOutlineButton('Collapse all',()=>{this.revealed=null;this.state.expanded=new Set(this.projection.frames.map(f=>f.id));this.render(true);});
  this.toolbar.append(this.search,this.expand,this.collapse);
  if(kind!=='map')this.toolbar.append(mapOutlineButton('Focus selection',()=>this.topicFocus()?.open()));
  this.status=mapOutlineEl('p','','field-help');this.status.setAttribute('role','status');this.list=mapOutlineEl('div','','outline-list');this.detailHost=mapOutlineEl('section','','outline-detail');this.detailHost.id='outline-'+kind+'-detail';this.detailHost.setAttribute('aria-label','Selected node details');
  host.append(this.toolbar,this.status);
  if(kind==='map'){
   // Keep the live editor in the document. Replacing only the rows on either
   // side preserves its selection, composition and native keyboard on redraw.
   const flow=mapOutlineEl('div','','outline-flow');
   this.tail=mapOutlineEl('div','','outline-list');
   flow.append(this.list,this.detailHost,this.tail);host.append(flow);
   this.jump=mapOutlineEl('select');this.jump.setAttribute('aria-label','Jump to frame');
   this.jump.onchange=()=>{
    const id=this.jump.value;this.jump.value='';
    if(!id)return;
    // A later frame may start beyond the rendered page. In that case show
    // its branch, so expanding it also brings its children into the list.
    if(this.projection.rows.length>this.state.limit&&!this.state.query.trim())this.openBranch(id);
    else{this.state.branch=null;this.reveal(id);}
   };
   this.search.after(this.jump);
   this.saveState=mapOutlineEl('span','','outline-save-state');
   this.saveState.setAttribute('role','status');
   this.another=mapOutlineButton('Add another',()=>this.c.editor.addSibling());
   this.another.className='outline-add-another';
   this.retry=mapOutlineButton('Retry save',()=>this.c.save());
   this.editorBar=mapOutlineEl('div','','outline-editor-bar');
   this.editorBar.append(this.saveState,this.retry,this.another);
   this.detailHost.append(this.editorBar);
  }else host.append(this.list,this.detailHost);
 }
 current(){const p=this.c.participation;return this.kind==='map'?(this.c.editor.outlineState().map||this.c.activeMap()):this.kind==='source'?p.source():p.pod?.map;}
 selection(){return this.kind==='map'?this.c.editor.outlineState().selected:this.kind==='source'?this.c.participation.nodeId:this.c.participation.podNodeId;}
 topicFocus(){return this.kind==='map'?this.c.editor.outlineState().topicFocus:(this.kind==='source'?this.c.participation.canvas:this.c.participation.podCanvas).topicFocus;}
 reset(){
  this.sessions.clear();this.key=null;this.signature=null;this.projection=null;this.lastSelected=null;
  this.search.value='';this.list.replaceChildren();this.tail?.replaceChildren();this.status.textContent='';
  this.revealed=null;this.origin=null;this.editing=null;
  if(this.jump){this.jump.replaceChildren();this.another.textContent='';this.saveState.textContent='';}
 }
 card(id){return this.host.querySelector('[data-outline-node="'+CSS.escape(id)+'"]');}
 openBranch(id){
  this.state.branch=id;this.state.expanded.add(id);this.revealed=null;this.render(true);
  this.card(id)?.focus({preventScroll:true});
  this.list.firstElementChild.scrollIntoView({block:'start'});
  this.card(id)?.querySelector('h2,h3')?.scrollIntoView({block:'nearest'});
 }
 reveal(id,{restore=false}={}){
  if(!id||this.host.hidden)return;
  this.revealed=id;
  this.render();
  const card=this.card(id);if(!card)return;
  const origin=restore&&this.origin?.id===id?this.origin:null;
  const control=origin&&[...card.querySelectorAll('button')].find(b=>b.dataset.outlineAction===origin.action&&b.getClientRects().length);
  (control||card).focus({preventScroll:true});
  if(Number.isFinite(origin?.top))window.scrollBy(0,card.getBoundingClientRect().top-origin.top);
  else card.scrollIntoView({block:'start'});
  if(control)control.scrollIntoView({block:'nearest'});
 }
 syncEditor(){
  const face=this.detailHost.querySelector('#node-face-editor:not([hidden])');
  if(!face||!this.projection?.available){this.editing=null;return;}
  // Submission reuses the draft ID, but the form moves to the saved child.
  const editing=JSON.stringify([face.dataset.nodeId,this.selection()]),row=this.projection.byId.get(face.dataset.nodeId);
  const parent=this.projection.byId.get(row?.parentId);
  const blocked=!!this.c.account?.blocked;
  const retry=blocked&&!this.c.editor.hasChildDraft()&&!this.c.account.facilitator?.context;
  if(this.retry.hidden!==!retry)this.retry.hidden=!retry;
  this.retry.disabled=!!this.c.account?.saving;
  const allow=!!parent&&!blocked&&!this.c.account?.facilitator?.context&&this.c.canEditMap(this.c.activeMap());
  if(this.another.hidden!==!allow)this.another.hidden=!allow;
  if(allow){
   const label='Add another under “'+parent.node.title+'”';
   if(this.another.textContent!==label)this.another.textContent=label;
  }
  const error=face.querySelector('#saved.error,#child-error')?.textContent;
  const status=error||(blocked&&this.c.editor.hasChildDraft()?'Save needs attention. Finish or cancel this draft, then retry the save.':document.getElementById('storage-status').textContent);
  this.saveState.classList.toggle('error',!!error||blocked);
  if(this.saveState.textContent!==status)this.saveState.textContent=status;
  if(this.editing!==editing){
   this.editing=editing;
   const start=this.card(this.selection())||face;
   start.scrollIntoView({block:'start'});
   const field=face.querySelector('input:not(:disabled),textarea:not(:disabled)');
   if(face.contains(document.activeElement))document.activeElement.scrollIntoView({block:'nearest'});
   else if(field?.getClientRects().length)field.scrollIntoView({block:'nearest'});
  }
 }
 open(id,action='select'){
  if(this.kind==='map'){
   const top=this.card(id)?.getBoundingClientRect().top;
   if(!this.c.editor.outlineAction(id,action))return;
   this.revealed=null;this.origin={id,action,top};
  }
  else{const p=this.c.participation;if(this.kind==='source'){p.nodeId=id;p.canvas.pick('a',id);p.renderDetail();}else{p.podNodeId=id;p.podCanvas.pick('a',id);p.renderPodDetail();}}
  this.render();this.c.presentation?.mountPanels();
  if(this.kind==='map'&&this.detailHost.querySelector('#node-face-editor:not([hidden])')){this.syncEditor();return;}
  const active=document.activeElement;if(!this.detailHost.contains(active)||!active.getClientRects().length){const controls=[...this.detailHost.querySelectorAll('input:not([disabled]),textarea:not([disabled]),select:not([disabled]),button:not([disabled])')].filter(el=>el.getClientRects().length),detail=controls.find(el=>el.matches('input,textarea,select'))||controls[0];detail?.focus({preventScroll:true});}this.detailHost.scrollIntoView({block:'nearest'});
 }
 render(force=false){
  const map=this.current(),selected=this.selection(),topic=this.topicFocus();
  const key=this.kind+':'+(this.c.account?.actor?.id||'local')+':'+map?.id,sameMap=this.key===key;
  if(!sameMap){this.key=key;this.state=this.sessions.get(key)||{expanded:new Set(['status','action','goal']),query:'',branch:null,limit:120};this.sessions.set(key,this.state);this.search.value=this.state.query;this.signature=null;this.lastSelected=null;this.revealed=null;this.origin=null;this.editing=null;}
  const signature=JSON.stringify([map,this.c.workspace.participants,this.c.workspace.facilitationHistory,selected,topic?.active,[...topic?.members||[]],this.state.query,this.state.branch,[...this.state.expanded],this.state.limit,this.revealed]);
  if(!force&&signature===this.signature)return;this.signature=signature;
  // Never carry another map's focus or disclosure state across a switch.
  // Remember the control, not its label: many rows share the same actions.
  const active=sameMap&&this.host.contains(document.activeElement)?document.activeElement:null;
  const focusId=active?.closest('[data-outline-node]')?.dataset.outlineNode;
  const focusAction=active?.dataset.outlineAction;
  const previousBox=active?.getBoundingClientRect();
  const wasVisible=previousBox?.top<innerHeight&&previousBox.bottom>0;
  const openDetails=sameMap?new Set([...this.host.querySelectorAll('[data-outline-node]>details[open]')].map(d=>d.parentElement.dataset.outlineNode)):new Set();
  const projection=this.projection=outlineMap(map);this.list.replaceChildren();this.tail?.replaceChildren();
  if(!projection.available){this.status.textContent='This map is unavailable.';this.detailHost.hidden=true;return;}this.detailHost.hidden=false;
  const rows=projection.rows,byId=projection.byId,chosen=byId.get(selected),query=this.state.query.trim().toLocaleLowerCase();
  if(this.jump){
   this.jump.replaceChildren(new Option('Go to frame',''),...projection.frames.map(f=>new Option(f.title,f.id)));
   this.expand.hidden=this.collapse.hidden=rows.length===projection.frames.length;
  }
  if(selected!==this.lastSelected){for(const a of chosen?.ancestors||[])this.state.expanded.add(a.id);this.lastSelected=selected;}
  if(this.state.branch&&!byId.has(this.state.branch))this.state.branch=null;
  // Each row keeps a short parent context. Full ancestry for every visible row
  // would grow quadratically on a long branch, even with limited indentation.
  const breadcrumb=row=>{const parts=[];let parent=byId.get(row.parentId);for(let i=0;parent&&i<2;i++){parts.unshift(parent.node.title);parent=byId.get(parent.parentId);}if(parent)parts.unshift((byId.get(row.frameId)?.node.title||row.frameId)+' / …');return parts.join(' / ');};
  if(this.state.branch){
   const branch=byId.get(this.state.branch);
   const back=mapOutlineButton('Back to all frames',()=>{this.state.branch=null;this.reveal(branch.id);});
   this.list.append(back,mapOutlineEl('p',[breadcrumb(branch),branch.node.title].filter(Boolean).join(' / '),'outline-breadcrumb'));
  }
  const matches=row=>!query||[row.node.title,questionnaireNodeSummary(row.node),row.node.details].some(t=>(t||'').toLocaleLowerCase().includes(query));
  // Pre-order rows let visibility follow the parent in one pass. A selected
  // node remains reachable even after changing focus, search or branch scope.
  const inBranch=new Set(),expandedPath=new Set();
  const visible=rows.filter(row=>{
   const branchMember=!this.state.branch||row.id===this.state.branch||inBranch.has(row.parentId);if(branchMember)inBranch.add(row.id);
   const pathOpen=row.node.parent===null||row.id===this.state.branch||expandedPath.has(row.parentId)&&this.state.expanded.has(row.parentId);if(pathOpen)expandedPath.add(row.id);
   if(row.id===selected)return true;
   if(!branchMember)return false;
   if(topic?.active&&!topic.members.has(topicNodeKey(map.id,row.id))&&row.node.parent!==null&&row.id!==selected)return false;
   if(query)return matches(row);
   return pathOpen;
  });
  const count=visible.length-(query&&chosen&&!matches(chosen)?1:0);
  const emptyEditor=this.kind==='map'&&!selected&&!query&&!topic?.active&&rows.length===projection.frames.length&&this.c.canEditMap(map);
  const status=emptyEditor?'To add an idea, choose “Add child node” under a frame.':
   `${count} ${count===1?'node':'nodes'} ${query?'matching your search':'in this outline'}${topic?.active?' · Other topic branches are excluded by focus.':''}`;
  if(this.status.textContent!==status)this.status.textContent=status;
  if(topic?.active)this.list.append(mapOutlineButton('Clear focus',()=>{this.revealed=null;topic.set([]);this.render(true);this.search.focus();}));
  if(chosen&&query&&!matches(chosen))this.list.append(mapOutlineButton('Show selected node (clear search)',()=>{this.search.value=this.state.query='';this.reveal(selected);}));
  if(chosen&&this.state.branch&&!inBranch.has(selected))this.list.append(mapOutlineButton('Show selected node in all frames',()=>{this.state.branch=null;this.reveal(selected);}));
  const limit=this.state.limit,shown=visible.slice(0,limit);
  if(chosen&&!shown.some(row=>row.id===selected)){this.list.append(mapOutlineEl('p','Your selected node is shown first; other nodes continue below.','field-help'));shown.unshift(chosen);}
  const revealed=byId.get(this.revealed);
  if(revealed&&!shown.includes(revealed)){
   this.list.append(mapOutlineEl('p','Showing a node outside this list. Your filters are unchanged.','field-help'));shown.unshift(revealed);
  }
  let group=this.list;
  for(const [index,row] of shown.entries()){
   const n=row.node,card=mapOutlineEl('article','','outline-card outline-node');card.dataset.outlineNode=n.id;card.dataset.nodeId=n.id;card.dataset.mapId=map.id;card.dataset.frame=row.frameId;card.classList.toggle('selected',n.id===selected);card.classList.toggle('outline-context',!!n.podContext);card.style.setProperty('--outline-depth',Math.min(2,row.depth));
   const heading=mapOutlineEl(n.parent===null?'h2':'h3',n.title);
   heading.id=`${this.host.id}-heading-${index}`;card.append(heading);
   card.tabIndex=-1;card.setAttribute('aria-labelledby',heading.id);
   if(n.id===selected)card.setAttribute('aria-current','true');
   if(row.parentId!==null){
    const path=mapOutlineEl('p',breadcrumb(row),'outline-breadcrumb');
    if(this.kind==='map'){
     const up=mapOutlineButton('Parent',()=>{
      if(this.state.branch===row.id)this.state.branch=row.parentId;
      this.reveal(row.parentId);
     });
     up.className='outline-parent';up.dataset.outlineAction='parent';up.setAttribute('aria-label','Go to parent '+byId.get(row.parentId).node.title);
     path.prepend(up);
    }
    card.append(path);
   }
   const wording=questionnaireNodeSummary(n);if(wording)card.append(mapOutlineEl('p',wording,'outline-wording'));
   if(n.details||n.sourceTitle||n.sourceUrl){
    const details=mapOutlineEl('details'),summary=mapOutlineEl('summary','Full context and source');
    summary.dataset.outlineAction='context';details.append(summary);details.open=openDetails.has(n.id);
    if(n.details)details.append(mapOutlineEl('p',n.details,'outline-wording'));
    if(n.sourceTitle)details.append(mapOutlineEl('p',n.sourceTitle));
    if(n.sourceUrl){try{const url=new URL(n.sourceUrl);if(['http:','https:'].includes(url.protocol)){const link=mapOutlineEl('a','Open source');link.dataset.outlineAction='source';link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';details.append(link);}}catch{}}
    card.append(details);
   }
   const owner=this.c.library.name(map);card.append(mapOutlineEl('small',n.podContext?'Context only · Does not meet this threshold':owner));
   if(n.deletedSource===true)card.append(mapOutlineEl('small','Copied from '+DELETED_SOURCE_NAME+'.'));
   const badge=confidenceBadge(n,owner,this.kind==='map'&&this.c.canEditMap(map)?()=>this.open(n.id,'confidence'):null);
   if(badge){if(badge.matches('button'))badge.dataset.outlineAction='confidence';card.append(badge);}
   const actions=mapOutlineEl('div','','outline-actions');
   const action=(key,label,handler=()=>this.open(n.id,key))=>{
    const button=mapOutlineButton(label,handler);button.dataset.outlineAction=key;actions.append(button);return button;
   };
   action('select','Open node');
   if(this.kind==='map'&&this.c.canEditMap(map)){
    action('add','Add child node');
    action('edit',n.parent===null?'Edit frame details':'Edit');
   }
   if(this.kind==='map'&&n.questionnaireItem&&this.c.questionnaire.editable(map))action('answer','Change my answer',()=>this.c.questionnaire.editAnswer(map.id,n.questionnaireItem));
   if(row.children.length){
    const expanded=this.state.expanded.has(n.id);
    const toggle=action('children',`${expanded?'Collapse':'Expand'} children (${row.children.length})`,()=>{
     this.revealed=null;
     expanded?this.state.expanded.delete(n.id):this.state.expanded.add(n.id);this.render();
    });
    toggle.setAttribute('aria-expanded',String(expanded));
    action('branch','Open this branch',()=>this.openBranch(n.id));
   }
   card.append(actions);
   for(const control of card.querySelectorAll('[data-outline-action]'))control.setAttribute('aria-describedby',heading.id);
   group.append(card);
   if(this.tail&&n.id===selected)group=this.tail;
  }
  if(visible.length>limit)group.append(mapOutlineButton(`Show more nodes (${visible.length-limit} remaining)`,()=>{
   this.state.limit=limit+120;this.render(true);
   const first=this.card(visible[limit].id);
   first?.focus({preventScroll:true});first?.scrollIntoView({block:'start'});
  }));
  if(!shown.length)this.list.append(mapOutlineEl('p','No nodes match this selection.'));
  if(this.kind!=='map')this.renderConnections(map,active,wasVisible);
  if(focusId){
   const card=this.card(focusId),control=focusAction&&card?.querySelector('[data-outline-action="'+CSS.escape(focusAction)+'"]');
   const target=control&&control.getClientRects().length?control:card;
   target?.focus({preventScroll:true});
   // Someone can scroll ahead to read without moving keyboard focus.
   if(target&&wasVisible)(target===card?card.firstElementChild:target).scrollIntoView({block:'nearest'});
  }
 }
 renderConnections(map,active,wasVisible){
  const connections=outlineConnections(map);if(!connections.length)return;
  const details=mapOutlineEl('details','','outline-source-connections'),body=mapOutlineEl('div');
  const summary=mapOutlineEl('summary',`Source connections (${connections.length})`);
  details.open=!!this.state.connectionsOpen;details.append(summary,body);this.list.append(details);
  const render=()=>{
   body.replaceChildren();
   const limit=this.state.connectionLimit||80;
   for(const connection of connections.slice(0,limit)){
    const item=mapOutlineEl('article','','outline-connection');
    item.dataset.edgeId=connection.id;
    item.append(mapOutlineEl('p',connection.structural?'Parent structure':'Source relationship','eyebrow'),
     mapOutlineButton(connection.from.node.title,()=>this.open(connection.from.id)),
     mapOutlineEl('span',connection.structural?(connection.forward||'contains'):connection.label),
     mapOutlineButton(connection.to.node.title,()=>this.open(connection.to.id)),
     mapOutlineEl('p',connection.directed?'Direction: first node to second node':'Undirected relationship','field-help'));
    if(connection.edge.note)item.append(mapOutlineEl('p',connection.edge.note,'outline-wording'));
    body.append(item);
   }
   if(connections.length>limit)body.append(mapOutlineButton(`Show more connections (${connections.length-limit} remaining)`,()=>{
    this.state.connectionLimit=limit+80;render();
    body.children[limit]?.querySelector('button')?.focus();
   }));
  };
  details.addEventListener('toggle',()=>{
   if(!details.isConnected)return;
   this.state.connectionsOpen=details.open;
   if(details.open&&!body.childElementCount)render();
  });
  if(details.open)render();
  if(active?.closest('.outline-source-connections')){
   const edge=active.closest('[data-edge-id]');
   const target=edge?body.querySelector('[data-edge-id="'+CSS.escape(edge.dataset.edgeId)+'"]')?.children[Array.from(edge.children).indexOf(active)]
    :active.matches('button')?body.querySelector(':scope>button'):summary;
   (target||summary).focus({preventScroll:!wasVisible});
  }
 }
}
