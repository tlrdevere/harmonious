import {accountKey} from './account-model.mjs';
import {historyMapAvailable,mapWordingHistory,wordingFields} from './map-history.mjs';

function historyElement(tag,text,className){
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(className)el.className=className;
  return el;
}

function historyPicker(form,id,title){
  const label=historyElement('label',title),select=historyElement('select');
  label.htmlFor=select.id=id;
  label.append(select);
  form.append(label);
  return select;
}

function historyValue(key,text){
  if(key==='frame')return {status:'Status Quo',goal:'Goal State',action:'Transformative Action'}[text];
  if(key==='timeScope'&&text==='likely_future')return 'Likely future';
  return text;
}

function showWordingChange(host,change){
  host.replaceChildren();
  for(const field of change.fields){
    const group=historyElement('section');
    group.append(historyElement('h3',wordingFields[field.key]));
    for(const side of ['before','after']){
      const value=historyValue(field.key,field[side]);
      const box=historyElement('div',undefined,'history-'+side);
      const label=side==='before'?'Before · v'+(change.version-1):'After · v'+change.version;
      box.append(historyElement('h4',label),historyElement('p',value||'Empty',value?'':'history-empty'));
      group.append(box);
    }
    host.append(group);
  }
}

export class MapHistoryUI{
  constructor(controller){
    this.controller=controller;
    this.button=historyElement('button','History');
    this.button.id='map-history';
    this.button.type='button';
    this.button.hidden=true;
    this.button.setAttribute('aria-label','Wording history');
    this.button.setAttribute('aria-haspopup','dialog');
    this.button.onclick=()=>this.open();
    document.getElementById('map-settings').after(this.button);
    this.dialog=historyElement('dialog');
    this.dialog.id='map-history-dialog';
    this.dialog.setAttribute('aria-labelledby','map-history-title');
    this.dialog.addEventListener('close',()=>{if(!this.dialog.open)this.clear();});
    document.body.append(this.dialog);
    window.addEventListener('pagehide',()=>this.clear());
  }

  active(){
    const c=this.controller,a=c.account,map=c.activeMap();
    if(!c.accountMode||c.mode!=='individual'||!c.ready||a?.blocked||a?.facilitator?.context||a?.spaces?.leaving||
      (a?.community&&a.spaces?.retry?.hidden===false)||
      (a?.community&&a.community.membershipId!==a.actor?.id)||!historyMapAvailable(map,a?.actor?.id))return null;
    return map;
  }

  clear(){
    if(this.dialog.open)this.dialog.close();
    this.dialog.replaceChildren();
    this.session=null;
  }

  reset(){
    this.clear();
    this.button.hidden=true;
  }

  refresh(){
    const map=this.active(),a=this.controller.account,s=this.session;
    this.button.hidden=!map;
    if(s&&(!map||s.map!==map||s.baseline!==a.baseline||s.owner!==a.actor.id||
      s.space!==a.community?.id||s.permission!==a.community?.permissionRevision||
      document.body.classList.contains('account-locked')))this.clear();
    return !!this.session;
  }

  open(){
    const map=this.active(),a=this.controller.account,dialog=this.dialog;
    if(!map||document.body.classList.contains('account-locked'))return this.clear();
    this.session={map,baseline:a.baseline,owner:a.actor.id,space:a.community?.id,permission:a.community?.permissionRevision};
    const heading=historyElement('header'),title=historyElement('h2','Wording history'),close=historyElement('button','Close');
    title.id='map-history-title';
    close.type='button';
    close.onclick=()=>this.clear();
    heading.append(title,close);
    const name=a.community?a.community.name+' · '+map.name:map.name;
    dialog.replaceChildren(heading,historyElement('p',name,'history-map-name'));
    if(a.saving||this.controller.workspaceDirty||this.controller.editor.hasDraft()){
      dialog.append(historyElement('p','Some changes are still pending. Reopen history after saving to see them.','history-notice'));
    }
    const history=mapWordingHistory({map,actorId:a.actor.id,baseline:a.baseline,ownedKeys:a.ownedKeys});
    if(history.length)this.renderPickers(history);
    else dialog.append(historyElement('p',a.baseline.has(accountKey('map',map.id))?
      'No earlier wording is available. After you edit and save an original node, you can compare versions here.':
      'Save this map to start keeping wording history.','history-notice'));
    dialog.append(historyElement('p','Only saved wording changes to original nodes still on this map appear here. Copies, deleted nodes and layout changes are excluded.','history-note'));
    dialog.showModal();
  }

  renderPickers(history){
    const controls=historyElement('div',undefined,'history-controls');
    const node=historyPicker(controls,'history-node','Node'),change=historyPicker(controls,'history-change','Compare versions');
    const detail=historyElement('div',undefined,'history-diff');
    detail.setAttribute('aria-live','polite');
    this.dialog.append(controls,detail);
    for(const [i,item] of history.entries())node.add(new Option((i+1)+'. '+item.title,item.id));
    const selectVersion=()=>{
      if(!this.refresh())return;
      const item=history[node.selectedIndex];
      showWordingChange(detail,item.changes[change.selectedIndex]);
    };
    const selectNode=()=>{
      if(!this.refresh())return;
      const item=history[node.selectedIndex];
      change.replaceChildren();
      for(const {version} of item.changes)change.add(new Option('v'+(version-1)+' → v'+version,version));
      selectVersion();
    };
    node.onchange=selectNode;
    change.onchange=selectVersion;
    selectNode();
  }
}
