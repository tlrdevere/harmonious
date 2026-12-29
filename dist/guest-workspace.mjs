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
import {createOwnedMap} from './adoption.mjs';
import {validateWorkspace} from './workspace.mjs';
import {createGuestTransfer} from './guest-transfer.mjs';
import {openGuestExport} from './guest-export.mjs';

const byId=id=>document.getElementById(id);

// A guest is never an account actor. The editor has exactly one temporary map
// and no account snapshots. Only an explicit, verified transfer can publish a
// new private copy to an account.
export class GuestWorkspace{
  constructor(account){
    this.a=account;
    this.c=account.controller;
    this.bar=document.createElement('div');
    this.bar.id='guest-tools';
    this.bar.innerHTML=`<span>Guest · This tab only</span>
      <button type="button" id="guest-export-button">Export</button>
      <button type="button" id="guest-save" class="primary">Save to account</button>
      <button type="button" id="guest-clear">Clear &amp; exit</button>`;
    this.bar.querySelector('#guest-export-button').onclick=()=>this.export();
    this.bar.querySelector('#guest-save').onclick=()=>this.authenticate();
    this.bar.querySelector('#guest-clear').onclick=()=>{
      if(!confirm('Clear your temporary map and return home? Your work in this tab will be lost.'))return;
      this.c.ready=false;this.c.workspaceDirty=false;this.c.editor.discardDraft();
      location.replace('/');
    };
  }
  start(version){
    const workspace={schemaVersion:6,maps:[],ideas:[],participants:[],endorsements:[],comparisons:[],
      comparisonThreads:[],argumentNodes:[],argumentEdges:[],discussions:[],definitions:[]};
    const map=createOwnedMap(workspace,{name:'My worldview',personName:'Guest'});
    map.visibility='private';
    this.fromQuestionnaire=!!version;
    this.openTemporary(validateWorkspace(workspace),map,version);
  }
  openTemporary(workspace,map,version=null){
    this.previousWorkspace=this.c.workspace;
    this.mapId=map.id;
    this.workspace=workspace;
    this.resume(!!version);
    if(version)this.c.questionnaire.open(map.id,null,false,null,version);
    else byId('map-heading').focus();
  }
  resume(openingQuestionnaire=false){
    const {a,c}=this;
    if(a.actor||a.verifying||a.community||a.facilitator?.context)return;
    a.pendingGuest=null;
    c.guest=this;c.workspace=this.workspace;
    c.workspaceDirty=!!this.changed;c.cloudLoaded=false;
    c.sides={a:{mapId:null,nodeId:null},b:{mapId:null,nodeId:null}};
    document.body.classList.remove('account-locked');
    document.body.classList.add('guest-mode');
    document.querySelector('.topbar').append(this.bar);
    a.home.back.textContent='Back to home';
    a.home.show('loading');
    c.ready=true;c.mode='individual';c.activeMapId=this.mapId;
    c.updateNavigation();c.loadMap(this.mapId);
    c.message();c.status();c.presentation.refresh();
    if(!openingQuestionnaire)byId('guest-save').focus({preventScroll:true});
  }
  // Only the questionnaire entered from Home gets a Back step. Never put the
  // map ID, form values or an account destination in the URL or history state.
  watchBack(dismiss){
    const url=location.href;
    const enter=()=>history.pushState({guestQuestionnaire:true},'');
    const back=()=>{
      if(location.href!==url||history.state?.guestQuestionnaire)return;
      dismiss();
      // A visitor who chose to stay must be able to use Back again.
      if(this.c.guest===this)enter();
    };
    // Forward can revisit a marker after its form was discarded. Reuse it
    // so that the next Back from Home still reaches the preceding page.
    if(!history.state?.guestQuestionnaire)enter();
    window.addEventListener('popstate',back);
    return ()=>{
      window.removeEventListener('popstate',back);
      if(location.href===url&&history.state?.guestQuestionnaire)history.back();
    };
  }
  returnHome(){
    const {a,c}=this;
    if(c.guest!==this||a.actor)return;
    c.ready=false;c.workspaceDirty=false;c.activeMapId=null;
    c.editor.discardDraft();c.baseline='';c.mode='library';
    c.workspace=this.previousWorkspace;c.guest=null;this.workspace=null;
    c.questionnaire.priorities.clear();
    this.bar.remove();c.message();
    document.body.classList.remove('guest-mode');
    document.body.classList.add('account-locked');
    a.home.show('intro');
    byId('home-questionnaire').focus();
  }
  // Local questionnaire commits use the same validated editing operations.
  // Never pass the candidate to the account save queue.
  commit(prepare){
    const c=this.c;
    if(c.guest!==this||this.a.actor||!c.ready)throw Error('Reopen your temporary map to continue.');
    const {workspace}=prepare(c.workspace);
    this.workspace=c.workspace=workspace;
    c.loadMap(this.mapId);c.markDirty();
  }
  export(){
    if(this.a.pendingGuest===this)openGuestExport(this.workspace.maps[0]);
    else if(this.c.guest===this&&this.c.collectWork())openGuestExport(this.c.activeMap());
  }
  authenticate(){
    const {c,a}=this;
    if(c.guest!==this||!c.collectWork())return;
    // Catch issues while the guest can still correct the map. A real
    // destination and a new ID will be assigned after confirmation.
    try{createGuestTransfer(c.activeMap(),{id:crypto.randomUUID(),name:'Guest'});}
    catch(error){c.message(error.message);return;}
    this.workspace=c.workspace;this.changed=c.workspaceDirty;
    // Detach the map before starting authentication. Resuming after a
    // cancellation restores the same in-memory workspace, including its ID.
    clearTimeout(a.draftTimer);clearTimeout(a.timer);
    a.pendingGuest=this;c.ready=false;c.guest=null;
    c.workspaceDirty=false;c.activeMapId=null;
    this.bar.remove();c.message();
    document.body.classList.remove('guest-mode');
    document.body.classList.add('account-locked');
    history.replaceState(null,'',location.pathname);
    a.home.authenticate(null,{register:true});
    a.home.back.textContent='Back to my map';
    byId('account-title').textContent='Keep your map';
    byId('account-feedback').textContent='After verification, you’ll confirm where to save your private map. Keep this tab open.';
  }
  confirmDestination(){
    const {a,c}=this,actor=a.actor,map=this.workspace.maps[0];
    if(!actor||a.pendingGuest!==this)return;
    const dialog=document.createElement('dialog');
    dialog.className='account-settings-dialog';dialog.id='guest-confirm';
    dialog.setAttribute('aria-labelledby','guest-confirm-title');
    dialog.innerHTML=`<h2 id="guest-confirm-title">Keep this map?</h2>
      <p id="guest-destination"></p>
      <p>Only you can see it. Your map will include any ratings, notes and edits. Importance marks stay in this tab.</p>
      <p role="alert"></p>
      <button type="button" id="guest-confirm-save" class="primary">Save private map</button>
      <button type="button" id="guest-confirm-export">Export outline</button>
      <button type="button" id="guest-confirm-discard">Discard guest copy</button>`;
    document.body.append(dialog);
    byId('guest-destination').textContent='Save a new copy of “'+map.name+'” in the personal account for '+actor.name+'?';
    const buttons=dialog.querySelectorAll('button'),save=byId('guest-confirm-save'),error=dialog.querySelector('[role=alert]');
    let transfer;
    const finish=()=>{
      dialog.close();dialog.remove();a.pendingGuest=null;this.workspace=null;
    };
    const discard=()=>{
      if(!save.disabled&&confirm('Discard the temporary copy in this tab? Any work already saved to your account will remain.')){
        finish();location.replace('/');
      }
    };
    dialog.addEventListener('cancel',event=>{event.preventDefault();discard();});
    byId('guest-confirm-discard').onclick=discard;
    byId('guest-confirm-export').onclick=()=>openGuestExport(map);
    save.onclick=async()=>{
      if(save.disabled)return;
      buttons.forEach(button=>button.disabled=true);
      save.textContent='Saving…';error.textContent='';
      try{
        transfer??=createGuestTransfer(map,actor);
        await transfer.save(a);
      }catch(e){
        error.textContent=e.message;
        buttons.forEach(button=>button.disabled=false);
        save.textContent='Retry save';save.focus();return;
      }
      finish();
      c.questionnaire.transferImportance(map,transfer.mapId);
      c.library.openMap(transfer.mapId);
      c.message('Your map is saved privately. You can find it in My maps.');
      byId('map-heading').focus();
    };
    dialog.showModal();
  }
}
