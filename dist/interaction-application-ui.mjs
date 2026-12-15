import {interactionApplicationPreview,applyInteractionToMap} from './interaction-application.mjs';
import {referencePreview} from './interaction-nodes-ui.mjs';
import {frameOf} from './model.mjs';
import {stableJSON} from './account-model.mjs';
const applicationEl=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;return e;};
const applicationButton=(label,run)=>{const b=applicationEl('button',label);b.type='button';b.onclick=run;return b;};
export class InteractionApplicationUI{
  constructor(ui){this.ui=ui;this.d=ui.d;this.c=ui.c;}
  actions(record){
    let p;try{p=interactionApplicationPreview(this.c.workspace,record.id,this.d.actor());}catch{return;}
    if(this.c.account?.facilitator?.context&&p.operation==='copy'&&p.origin.target.type==='edge'){this.d.host.append(applicationEl('p','Copying both endpoints together is unavailable during facilitation. Add individual nodes through the map editor.','field-help'));return;}
    if(p.receipt){this.d.host.append(applicationEl('p','Applied to your map','field-help'));return;}
    this.d.actionGroup('Your map',[applicationButton(p.operation==='revise'?'Review a revision':p.operation==='reason'?'Review adding this reason':'Review adding to my map',()=>this.form(record.id))]);
  }
  form(id){
    const d=this.d;if(!d.canLeave()||!this.c.editor.beforeLeave())return;this.c.captureActive();
    let preview;try{preview=interactionApplicationPreview(this.c.workspace,id,d.actor());}catch(e){d.shell('Map change unavailable');this.ui.error(d.host,e.message);return;}
    d.target={type:'entry',entryId:id};d.shell('Review change to your map');
    const form=applicationEl('form','','interaction-application-form'),map=preview.destination,operationId='application-'+crypto.randomUUID();
    form.append(applicationEl('p',`Your map · ${map.name}`,'discussion-byline'));
    const source=preview.source.item,edge=preview.origin.target.type==='edge',reason=preview.operation==='reason';
    const cited=reason&&preview.reference?.map.id===map.id?preview.reference.item:null;
    const effect=applicationEl('p','','field-help');effect.id='application-preview';effect.setAttribute('role','status');form.append(effect);
    const field=(text,input,name)=>{input.id='application-'+name;const l=applicationEl('label',text);l.htmlFor=input.id;form.append(l,input);return input;};
    const mode=applicationEl('select');mode.append(new Option(reason&&preview.reference?'Create an independent copy':'Create a node','copy'),new Option('Use an existing node','existing'));
    if(preview.operation!=='revise'&&!(edge&&preview.operation==='copy'))field('How to add it',mode,'mode');
    const parent=applicationEl('select'),existing=applicationEl('select'),byId=new Map(map.nodes.map(n=>[n.id,n]));
    existing.append(new Option('Choose a node…',''));
    for(const node of map.nodes){
      parent.append(new Option(node.title,node.id));
      if(node.parent===null||reason&&!preview.reasonCandidates.has(node.id))continue;
      const label=reason?`${node.title} · ${byId.get(node.parent).title}`:node.title;
      existing.append(new Option(label,node.id));
    }
    // Only an exact map and node match can be preselected. Never fall back
    // to a different idea or create a copy when a cited node cannot be linked.
    if(cited){mode.value='existing';if(preview.reasonCandidates.has(cited.id))existing.value=cited.id;}
    const placementSource=preview.operation==='reason'?preview.reference:!edge?preview.source:null;if(placementSource)parent.value=frameOf(placementSource.map.nodes,placementSource.item.id);
    field('Place under',parent,'parent');field('Existing node',existing,'existing');
    const context=applicationEl('div');context.id='application-existing-context';form.append(context);
    const seed=preview.operation==='reason'?preview.reference?.item:source;
    const title=applicationEl('input'),summary=applicationEl('textarea'),details=applicationEl('textarea');title.maxLength=200;summary.maxLength=10000;details.maxLength=10000;summary.rows=3;details.rows=3;
    title.value=preview.operation==='revise'&&preview.origin.action==='propose_alternative'?(preview.origin.body||preview.origin.interaction.otherText||source.title):seed?.title||preview.origin.body||preview.origin.interaction.otherText||'';
    summary.value=preview.origin.action==='request_explanation'?(preview.record.body||seed?.summary||''):seed?.summary||'';details.value=edge&&preview.operation==='revise'?(preview.origin.action==='request_explanation'?preview.record.body:preview.origin.body||preview.origin.interaction.otherText||source.note||''):seed?.details||'';
    if(preview.operation==='reason'&&preview.origin.action==='request_reason')title.value=seed?.title||preview.record.body||preview.record.interaction.otherText||'';
    if(title.value.length>200){summary.value=[title.value,summary.value].filter(Boolean).join('\n\n');title.value=title.value.slice(0,200).trimEnd();}
    field('Node title',title,'title');field('Explanation (optional)',summary,'summary');field(edge&&preview.operation==='revise'?'Connection wording':'More detail (optional)',details,'details');
    const link=applicationEl('input');link.type='checkbox';link.id='application-counterpart';const linkLabel=applicationEl('label','','interaction-choice');linkLabel.append(link,applicationEl('span','Link as counterparts'));if(preview.operation==='copy'&&!edge)form.append(linkLabel);
    const reasonTitle=applicationEl('textarea');reasonTitle.maxLength=200;reasonTitle.rows=2;
    if(preview.operation==='copy'&&!edge&&preview.origin.interaction.options.includes('own_reason')){
      if(preview.reference)form.append(applicationEl('p',`Supporting reason: ${preview.reference.item.title}${preview.reference.map.id===map.id?' (use your existing node)':' (add an independent copy)'}`,'field-help'));
      else{reasonTitle.value=preview.origin.body;field('Your reason node (optional)',reasonTitle,'own-reason');}
    }
    const show=(input,visible)=>{input.hidden=!visible;form.querySelector(`label[for="${input.id}"]`)?.toggleAttribute('hidden',!visible);};
    if(edge&&preview.operation==='copy')for(const nodeId of [source.from,source.to]){const n=preview.source.map.nodes.find(n=>n.id===nodeId);form.append(applicationEl('strong',n.title),applicationEl('p',[n.summary,n.details].filter(Boolean).join('\n'),'discussion-body'));}
    if(reason&&this.c.accountMode&&map.visibility==='shared')form.append(applicationEl('p','All signed-in beta participants can see changes to this shared map, including people who join later.','field-help'));
    const initialFields=[title,summary,details,reasonTitle].map(control=>[control,control.value]);
    const save=applicationEl('button','Apply to my map','primary');save.type='submit';form.append(save);d.host.append(form);
    const sync=()=>{
      const simple=!(edge&&preview.operation==='copy'),copy=mode.value==='copy',revise=preview.operation==='revise';
      show(parent,!revise&&simple&&copy);show(existing,!revise&&simple&&!copy);
      show(title,simple&&!(revise&&edge)&&(revise||copy));show(summary,simple&&(!edge||reason)&&(revise||copy));show(details,simple&&(revise||copy));
      title.required=!title.hidden;existing.required=!existing.hidden;
      const selected=existing.hidden?null:byId.get(existing.value);
      save.disabled=existing.required&&!selected;
      context.hidden=!selected;
      context.replaceChildren();
      if(selected)context.append(referencePreview(d,{type:'node',mapId:map.id,nodeId:selected.id}));
      if(revise)effect.textContent='Only your wording will change.';
      else if(!simple)effect.textContent='This creates independent copies of both nodes and their connection.';
      else if(!copy&&!selected){
        const warning=cited&&!preview.reasonCandidates.has(cited.id)?cited.id===source.id?'A node cannot be its own reason. ':`“${cited.title}” already supports “${source.title}”. `:'';
        effect.textContent=warning+'Choose an existing node or change how to add it.';
      }else if(reason){
        const change=copy?(preview.reference?`Create an independent copy of “${preview.reference.item.title}”.`:'Create a new node.'):'Use the existing node without copying it.';
        const link=edge?`The explanation stays on the connection “${preview.source.label}”. No new connection will be added.`:`${copy?'The new node':'“'+selected.title+'”'} will support “${source.title}”.`;
        effect.textContent=change+' '+link;
      }else effect.textContent=copy?'This creates an independent node.':`Use “${selected.title}” without changing its wording.`;
      d.positionPopover();
    };
    mode.onchange=existing.onchange=()=>{d.dirty=true;sync();};sync();
    let attemptedChange=null;
    form.onsubmit=async e=>{e.preventDefault();if(d.saving)return;d.saving=true;d.dirty=true;d.host.inert=true;
      try{const input={recordId:id,operationId,reviewed:preview.reviewed,mode:mode.value,parentId:parent.value,nodeId:existing.value,title:title.value,summary:summary.value,details:details.value,reasonTitle:reasonTitle.value,linkCounterpart:link.checked};
        const prepare=workspace=>{
          const change=applyInteractionToMap(workspace,input,d.actor());
          // A receipt after a lost confirmation only confirms the original
          // submission. Keep subsequent edits on screen for the author.
          const signature=stableJSON([input,change.receipt]);
          if(change.alreadyApplied&&attemptedChange!==signature)throw Error('An earlier change was already applied to your map. Your further changes are still here and have not been saved. Copy them before closing, then edit the saved item on your map.');
          attemptedChange=signature;
          return change;
        };
        const result=this.c.account?await this.c.account.commitCandidate(prepare):prepare(this.c.workspace);
        if(!this.c.account){this.c.workspace=result.workspace;this.c.markDirty();if(this.c.activeMapId)this.c.loadMap(this.c.activeMapId);}
        d.dirty=false;d.saving=false;this.c.library.render();this.c.renderComparison();this.ui.open(id);this.ui.showPanel(true);
      }catch(error){
        if(!this.c.workspace.discussions.some(record=>record.id===id)){
          // Do not leave withdrawn source material in the preview or the
          // default copy fields. User edits remain available for copying.
          const edits=initialFields.filter(([control,initial])=>control.value&&control.value!==initial);
          form.onsubmit=event=>event.preventDefault();form.replaceChildren();
          this.ui.error(form,'This interaction is unavailable. Reopen your map to review its saved state.');
          d.dirty=!!edits.length;
          if(edits.length)form.append(applicationEl('p','Copy your edits before closing.','field-help'));
          for(const [control]of edits){
            control.hidden=false;control.readOnly=true;
            field(control===title?'Your title':control===summary?'Your explanation':'Your notes',control,control.id.slice('application-'.length));
          }
        }else this.ui.error(form,error.message);
      }finally{d.saving=false;d.host.inert=false;this.c.status();d.positionPopover();}
    };d.positionPopover();
    if(this.c.presentation?.outline){
      (mode.isConnected?mode:d.host.querySelector('header button'))?.focus({preventScroll:true});
      d.host.scrollIntoView({block:'start'});
    }
  }
}
