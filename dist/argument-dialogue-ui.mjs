import {questionnaireNodeSummary} from './questionnaire-model.mjs';
import {presentationRoute} from './presentation-route.mjs';
import {frameOf} from './model.mjs';
import {comparisonNodeKey} from './comparison-layout.mjs';
import {ComparisonCanvas} from './compare-canvas.mjs';
import {dialogueRecords,dialogueTree,dialoguePath,layoutDialogue,dialogueLine} from './argument-dialogue.mjs';
import {interactionPresentation} from './interaction-presentation.mjs';
import {interactionSource,interactionOptions,canReplyArgument} from './interaction-grammar.mjs';

const dialogueEl=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;return e;};
const dialogueButton=(text,fn)=>{const e=dialogueEl('button',text);e.type='button';e.onclick=fn;return e;};
class DialogueCanvas extends ComparisonCanvas{
 constructor(host,options){super(host,()=>{},()=>{},{single:true,autoFitOnResize:false,...options});this.surface.setAttribute('aria-label','Node argument dialogue. Drag empty space to pan; scroll to zoom; F fits the dialogue.');this.surface.classList.add('dialogue-canvas');this.hint.textContent='Disputes branch from the claim · Other connections mean responds to';this.focusButton.hidden=true;const fit=this.surface.querySelector('[aria-label="Fit map"]');fit.textContent='Fit dialogue';fit.setAttribute('aria-label','Fit dialogue');}
 drawGeometry(){}
 fit(){if(!this.layout)return;this.stopAnimation();this.camera=this.fitCamera();this.drawCamera();}
}
export class ArgumentDialogueUI{
 constructor(d){
  this.d=d;this.c=d.c;this.active=false;this.sessions=new Map();this.cards=new Map();
  this.host=dialogueEl('section','','argument-dialogue');this.host.hidden=true;this.host.setAttribute('aria-label','Argument dialogue');this.comparisonHost=document.getElementById('compare-canvas');this.comparisonHost.after(this.host);
  this.header=dialogueEl('header','','dialogue-header');this.backButton=dialogueButton('Back to comparison',()=>this.close());this.heading=dialogueEl('strong');this.logButton=dialogueButton('Chronological log',()=>this.log());this.header.append(this.backButton,this.heading,this.logButton);this.host.append(this.header);
  this.canvasHost=dialogueEl('div','','dialogue-canvas-host');this.host.append(this.canvasHost);
  this.canvas=new DialogueCanvas(this.canvasHost,{onBlankClick:()=>d.host.hidden||d.close({focus:false}),afterCamera:()=>this.positionPopover()});
  // The inherited topic picker is for worldview maps. A dialogue has no topic list.
  this.canvas.topicFocus.controls.closest('.topic-source-options')?.remove();
  this.branch=dialogueEl('nav','','dialogue-branch');this.branch.setAttribute('aria-label','Dialogue branch');
  this.canvasHost.before(this.branch);
  this.canvas.world.addEventListener('focusin',event=>this.keepVisible(event.target));
 }
 get selected(){return this.currentId;}
 set selected(id){
  if(this.currentId===id)return;
  this.currentId=id;
  if(this.active&&this.cards.has(id))this.drawBranch();
 }
 drawBranch(){
  // Keep the way back to the last reply while inspecting one of its ancestors.
  let path=dialoguePath(this.tree,this.state.branchEnd);
  if(!path.some(n=>n.id===this.selected)){
   path=dialoguePath(this.tree,this.selected);this.state.branchEnd=this.selected;
  }
  const focused=this.branch.contains(document.activeElement)&&document.activeElement.dataset.branchEntry;
  this.branch.replaceChildren();
  this.host.querySelector('.dialogue-card[aria-current]')?.removeAttribute('aria-current');
  this.cards.get(this.selected)?.setAttribute('aria-current','true');
  const ids=new Set(path.map(n=>n.id));
  for(const line of this.canvas.world.querySelectorAll('line'))line.classList.toggle('dialogue-branch-line',ids.has(line.dataset.child));
  for(const {id,record}of path){
   let title='Original claim';
   if(record){
    const summary=record.action==='dispute'?'Dispute':record.body||interactionPresentation(this.c.workspace,record).label;
    const revision=record.version>1?' · v'+record.version:'',status=record.status==='withdrawn'?' · Withdrawn':'';
    title=this.d.name(record.authorId)+status+revision+' · '+summary.replace(/\s+/g,' ').trim();
   }
   const button=dialogueButton(title,()=>{
    if(this.d.canLeave())this.reveal(id);
    else this.d.host.querySelector('#interaction-comment, #standstill-explanation')?.focus({preventScroll:true});
   });
   button.dataset.branchEntry=id;button.title=title;
   if(id===this.selected)button.setAttribute('aria-current','step');
   if(this.branch.childElementCount){
    const separator=dialogueEl('span','›');separator.setAttribute('aria-hidden','true');this.branch.append(separator);
   }
   this.branch.append(button);
  }
  if(path.length===1&&this.tree.nodes.size>1)this.branch.append(dialogueEl('small','Select a dispute or reply to trace its branch.'));
  const active=[...this.branch.children].find(el=>el.dataset.branchEntry===focused);
  active?.focus({preventScroll:true});
  const current=active||this.branch.querySelector('[aria-current]');
  if(current)this.branch.scrollLeft=current.offsetLeft+current.offsetWidth/2-this.branch.clientWidth/2;
 }
 keepVisible(button){
  // The camera owns panning. Native scrolling of a transformed canvas would
  // offset its controls and its popover independently of the cards.
  const {surface,camera}=this.canvas;
  if(!surface.clientHeight||!button.matches(':focus-visible'))return;
  const box=button.getBoundingClientRect(),view=surface.getBoundingClientRect();
  const dx=box.left<view.left+8||box.right>view.right-8?view.left+(view.width-box.width)/2-box.left:0;
  const dy=box.top<view.top+36||box.bottom>view.bottom-60?view.top+(view.height-box.height)/2-box.top:0;
  if(dx||dy){camera.x+=dx;camera.y+=dy;this.canvas.drawCamera();}
 }
 focusSelected(){
  const button=this.cards.get(this.selected)?.querySelector('.dialogue-main')||this.backButton;
  button.focus({preventScroll:true});return true;
 }
 key(target=this.target){return JSON.stringify([this.d.actor(),this.d.thread()?.id,target?.mapId,target?.nodeId]);}
 url(entry=null){const p=presentationRoute({comparison:this.d.thread().id,view:'dialogue',map:this.target.mapId,node:this.target.nodeId});if(entry&&entry!=='claim')p.set('entry',entry);return location.pathname+location.search+'#'+p;}
 async open(target,{entry=null,route=true}={}){
  const requestedProposal=entry&&this.d.standstills?.proposal(entry);if(requestedProposal){if(JSON.stringify(requestedProposal.target)!==JSON.stringify(target)){this.c.message('This standstill belongs to another source.');return false;}entry=requestedProposal.standstill.anchor.entryId;}
  const source=interactionSource(this.c.workspace,target);let thread=this.d.thread();
  if(!thread&&source&&source.item.parent!==null&&[this.c.sides.a.mapId,this.c.sides.b.mapId].includes(target.mapId)){try{thread=await this.c.ensureComparison();}catch(error){this.c.message(error.message);return false;}}
  if(!thread||!source||source.item.parent===null||![thread.aMapId,thread.bMapId].includes(target.mapId)){this.c.message('This node is unavailable in this comparison.');return false;}
  if(!this.d.canLeave())return false;
  if(this.active)this.detach();else this.comparisonCamera={...this.c.canvas.camera};
  this.target={...target};this.scope=this.key();this.state=this.sessions.get(this.scope)||{collapsed:new Set(),expanded:new Set(),camera:null};this.sessions.set(this.scope,this.state);
  this.active=true;this.selected=entry||this.state.selected||'claim';this.d.activateMode('argument');this.host.hidden=false;this.comparisonHost.hidden=true;this.c.canvas.surface.hidden=true;
  this.d.canvas.layerControls.hidden=true;this.d.viewOptions.hidden=true;this.canvas.surface.append(this.d.host,this.d.search.host);
  this.heading.textContent=source.item.title+' · '+this.d.name(source.map.ownerId);this.refresh(true);
  this.canvas.camera=this.state.camera?{...this.state.camera}:{x:40-(this.canvas.layout.positions.get('claim')?.x||0)*.85,y:50-(this.canvas.layout.positions.get('claim')?.y||0)*.85,z:.85};this.canvas.drawCamera();
  if(entry)this.reveal(entry,{route:false});history[route?'pushState':'replaceState'](null,'',this.url(requestedProposal?.id||this.selected));
  if(requestedProposal)this.d.standstills.open(requestedProposal.id);else this.backButton.focus({preventScroll:true});return true;
 }
 detach(){
  this.state.selected=this.selected;this.clearBranch();
  this.state.camera={...this.canvas.camera};this.host.hidden=true;this.comparisonHost.hidden=false;this.c.canvas.surface.hidden=false;this.c.canvas.surface.append(this.d.host,this.d.search.host);this.d.canvas.layerControls.hidden=false;this.d.viewOptions.hidden=false;this.active=false;
 }
 clearBranch(){this.canvas.world.replaceChildren();this.cards.clear();this.branch.replaceChildren();this.tree=null;this.signature=null;}
 close({route=true}={}){
  if(!this.active)return true;if(!this.d.canLeave())return false;
  const target=this.target;this.detach();this.c.canvas.camera={...this.comparisonCamera};this.c.canvas.drawCamera();
  if(route)history.replaceState(null,'',location.pathname+location.search+'#'+presentationRoute({comparison:this.d.thread()?.id||'',view:'argument'}));
  this.d.selectTarget(target);const side=['a','b'].find(side=>this.c.sides[side].mapId===target.mapId);this.d.returnFocus=this.c.canvas.cards.get(comparisonNodeKey(side,target.nodeId))?.querySelector('.node-main');this.d.host.querySelector('header button')?.focus({preventScroll:true});return true;
 }
 root(r){return r.action==='dispute'?r:this.c.workspace.discussions.find(e=>e.id===r.target.entryId);}
 reply(r,placement=undefined){
  if(!this.d.canLeave())return;this.d.target={type:'entry',entryId:this.root(r).id};
  const root=this.root(r),first=r.id===root.id&&root.interaction.recipientId===this.d.actor()&&!this.d.interactions.responses(root.id).length;
  this.selected=r.id;this.d.interactions.compose(first?'respond':'reply',null,{replyTo:{entryId:r.id,version:r.version},placement});this.positionPopover();this.d.host.querySelector('#interaction-comment')?.focus({preventScroll:true});
 }
 inspect(id){
  if(!this.d.canLeave())return;
  this.selected=id;
  if(id==='claim'){this.d.target={...this.target};this.d.interactions.sourceActions();}
  else this.d.interactions.open(id);
  this.reveal(id);this.positionPopover();
  if(!this.c.presentation?.outline)this.d.host.querySelector('header button')?.focus({preventScroll:true});
 }
 log(){
  if(!this.d.canLeave())return;
  this.selected='claim';this.d.target={...this.target};this.d.shell('Chronological dispute log');
  this.d.interactions.argumentLog();this.positionPopover();this.d.host.querySelector('header button')?.focus({preventScroll:true});
 }
 reveal(id,{route=true}={}){
  if(!this.active||!this.tree)return;
  const path=dialoguePath(this.tree,id);if(!path.length)return;
  for(const n of path.slice(0,-1))this.state.collapsed.delete(n.id);
  this.selected=id;this.refresh();
  const p=this.canvas.layout.positions.get(id);if(p){const z=Math.max(.65,this.canvas.camera.z);this.canvas.camera={z,x:this.canvas.surface.clientWidth/2-(p.x+p.w/2)*z,y:this.canvas.surface.clientHeight/2-(p.y+p.h/2)*z};this.canvas.drawCamera();}
  if(route)history.replaceState(null,'',this.url(id));this.focusSelected();
 }
 refresh(force=false){
  if(!this.active)return;
  if(this.scope!==this.key()||this.d.mode()!=='argument'){if(!this.d.dirty)this.close({route:false});return;}
  const source=interactionSource(this.c.workspace,this.target);
  if(!source){this.clearBranch();this.heading.textContent='Source unavailable';if(!this.d.dirty){this.d.canLeave();this.detach();}this.c.message('This source is no longer available. Any unfinished reply has been kept.');return;}
  const records=dialogueRecords(this.c.workspace,this.d.thread().id,this.target),signature=JSON.stringify([source.item,records,this.c.workspace.discussions.filter(r=>r.kind==='standstill'&&r.comparisonId===this.d.thread().id),this.c.workspace.participants,[...this.state.collapsed],[...this.state.expanded]]);
  if(!force&&signature===this.signature)return;const refreshDetail=!force&&!this.d.dirty&&!this.d.saving&&!this.d.host.hidden&&!this.d.host.querySelector('form')&&this.d.viewId;this.signature=signature;this.heading.textContent=source.item.title+' · '+this.d.name(source.map.ownerId);
  const old=this.canvas.layout?.positions.get(this.selected),focus=document.activeElement,focusId=this.canvas.world.contains(focus)&&focus.closest('[data-dialogue-entry]')?.dataset.dialogueEntry,focusLabel=focus?.textContent;
  this.tree=dialogueTree(records,this.state.collapsed);this.canvas.world.replaceChildren();this.cards.clear();
  if(!this.tree.nodes.has(this.selected))this.selected='claim';
  const svg=this.canvas.svgElement('svg',{class:'comparison-lines dialogue-lines'});this.canvas.world.append(svg);const sizes=new Map();
  for(const id of this.tree.visible){
   const n=this.tree.nodes.get(id),r=n.record,card=dialogueEl('article','','dialogue-card reasoning-card');card.dataset.dialogueEntry=id;card.dataset.status=r?.status||'active';card.dataset.owner=r?.authorId||source.map.ownerId;card.dataset.identity=card.dataset.owner===this.c.workspace.maps.find(m=>m.id===this.d.thread().aMapId)?.ownerId?'one':'two';
   for(const event of ['pointerdown','wheel'])card.addEventListener(event,e=>e.stopPropagation());
   const p=r&&interactionPresentation(this.c.workspace,r),title=r?[(r.action==='dispute'?'Dispute':p.label),...p.choices.filter(choice=>choice!==p.label)].filter(Boolean).join(' · '):source.item.title;
   const main=dialogueButton(title,()=>this.inspect(id));main.className='dialogue-main';main.setAttribute('aria-label','Read '+title);card.append(main,dialogueEl('small',this.d.name(r?.authorId||source.map.ownerId)+(r?' · '+new Date(r.createdAt).toLocaleString():' · Original claim · '+({status:'Status Quo',action:'Transformative Action',goal:'Goal State'}[frameOf(source.map.nodes,source.item.id)]||'')),'dialogue-author'));
   if(r?.status==='withdrawn')card.append(dialogueEl('strong','Withdrawn','dialogue-withdrawn'));
   const text=r?[r.body,r.interaction.otherText].filter(Boolean).join('\n\n'):[questionnaireNodeSummary(source.item),source.item.details].filter(Boolean).join('\n\n');
   const body=dialogueEl('p',text||'No additional explanation.','dialogue-text');if(id!=='claim'&&!this.state.expanded.has(id))body.classList.add('dialogue-preview');card.append(body);
   const author=card.querySelector('.dialogue-author');author.id='dialogue-author-'+this.cards.size;
   body.id='dialogue-body-'+this.cards.size;main.setAttribute('aria-describedby',author.id+' '+body.id);main.dataset.dialogueControl='read';
   if(text.length>180&&id!=='claim'){
    const expanded=this.state.expanded.has(id),button=dialogueButton(expanded?'Less text':'Full text',()=>{
     if(!this.d.dirty)this.selected=id;
     expanded?this.state.expanded.delete(id):this.state.expanded.add(id);this.refresh(true);
    });
    button.dataset.dialogueControl='text';button.setAttribute('aria-expanded',String(expanded));card.append(button);
   }
   if(r?.interaction.version===6)card.append(dialogueEl('small','Earlier response — no specific reply target recorded','dialogue-history-note'));
   if(r?.interaction.replyTo){
    const ref=r.interaction.replyTo,addressed=this.tree.nodes.get(ref.entryId)?.record;
    if(addressed&&addressed.version!==ref.version)card.append(dialogueEl('small','Answered version '+ref.version+' of '+this.d.name(addressed.authorId)+'’s message. The card now shows version '+addressed.version+'.','dialogue-history-note'));
   }
   this.d.standstills?.dialogueMarkers(card,id,this.tree);
   const actions=dialogueEl('footer');
   if(!r&&source.map.ownerId!==this.d.actor()&&interactionOptions(this.c.workspace,this.target,'dispute').length)actions.append(dialogueButton('Dispute reasoning',()=>{if(!this.d.canLeave())return;this.selected='claim';this.d.target={...this.target};this.d.interactions.compose('dispute');}));
   if(r&&r.status==='active'&&canReplyArgument(this.root(r),this.d.actor())){
    const replies=dialogueEl('div','','dialogue-reply-actions');replies.setAttribute('role','group');replies.setAttribute('aria-label','Add a response');
    replies.append(dialogueButton(r.action==='dispute'&&r.interaction.recipientId===this.d.actor()&&!this.d.interactions.responses(r.id).length?'Respond':'Reply',()=>this.reply(r)));
    if(r.action==='respond')for(const side of ['above','below'])replies.append(dialogueButton('Reply '+side,()=>this.reply(r,side)));
    actions.append(replies);
   }
   if(r)this.d.standstills?.resumeControls(actions,id);
   if(r)actions.append(dialogueButton('Details',()=>this.inspect(id)));
   if(!r)actions.append(dialogueButton('Propose standstill',()=>this.d.standstills.choose(this.target)));
   else if(this.d.standstills?.eligible(id))actions.append(dialogueButton('Propose standstill',()=>this.d.standstills.compose(id)));
   if(n.count){const collapsed=this.state.collapsed.has(id),button=dialogueButton(collapsed?'Expand · '+n.count:'Collapse · '+n.count,()=>{if(this.d.dirty){this.c.message('Finish or close this draft before collapsing the dialogue.');return;}this.selected=id;collapsed?this.state.collapsed.delete(id):this.state.collapsed.add(id);this.refresh(true);});button.dataset.dialogueControl='branch';button.setAttribute('aria-expanded',String(!collapsed));actions.append(button);}
   card.append(actions);this.canvas.world.append(card);this.cards.set(id,card);sizes.set(id,{w:card.offsetWidth,h:card.offsetHeight});
  }
  this.canvas.layout=layoutDialogue(this.tree,sizes);
  for(const [id,p]of this.canvas.layout.positions){this.cards.get(id).style.transform='translate('+p.x+'px,'+p.y+'px)';const parent=this.tree.nodes.get(id).parent,a=this.canvas.layout.positions.get(parent);if(a){const line=this.canvas.svgElement('line',{...dialogueLine(a,p),stroke:'#8195a7','stroke-width':1.5});line.dataset.child=id;line.append(this.canvas.svgElement('title'));line.firstChild.textContent=parent==='claim'?'Disputes':'Responds to';svg.append(line);}}
  this.drawBranch();
  const next=this.canvas.layout.positions.get(this.selected);if(old&&next){this.canvas.camera.x+=(old.x-next.x)*this.canvas.camera.z;this.canvas.camera.y+=(old.y-next.y)*this.canvas.camera.z;}this.canvas.drawCamera();
  if(refreshDetail){const scroll=this.d.host.scrollTop;this.d.open(refreshDetail);this.d.host.scrollTop=scroll;}
  if(focusId&&this.cards.has(focusId)){
   const control=focus.dataset.dialogueControl,card=this.cards.get(focusId);
   const nextButton=[...card.querySelectorAll('button')].find(b=>control?b.dataset.dialogueControl===control:!b.dataset.dialogueControl&&b.textContent===focusLabel);
   (nextButton||card.querySelector('.dialogue-main')).focus({preventScroll:true});
  }
 }
 positionPopover(){
  if(this.c.presentation?.outline){this.c.presentation.mountPanels();this.c.presentation.schedule();return;}
  if(!this.active||this.d.host.hidden)return;
  const canvas=this.canvas,p=canvas.layout?.positions.get(this.selected),w=Math.min(350,canvas.surface.clientWidth-24);this.d.host.style.width=w+'px';this.d.host.style.maxHeight=Math.max(100,canvas.surface.clientHeight-28)+'px';
  let x=p?canvas.camera.x+(p.x+p.w)*canvas.camera.z+12:12,y=p?canvas.camera.y+p.y*canvas.camera.z:12;
  this.d.host.style.left=Math.max(12,Math.min(canvas.surface.clientWidth-w-12,x))+'px';this.d.host.style.top=Math.max(12,Math.min(canvas.surface.clientHeight-this.d.host.offsetHeight-12,y))+'px';
 }
}
