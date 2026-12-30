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
import {QUESTIONNAIRE_CATALOG_CAPABILITY,findQuestionnaire} from './questionnaire-catalog.mjs';
import {HomeUI,betaSignupNotice} from './home-ui.mjs';
import {installCommunities} from './communities-ui.mjs';
import {WorkspaceSpaces} from './workspace-spaces.mjs';
import {communityMapDialog} from './community-sharing-ui.mjs';
import {installMemberSafety} from './member-safety-ui.mjs';
import {installAccountAccess} from './account-access-ui.mjs';
import {installSharingReview} from './sharing-review-ui.mjs';
import {FacilitatorUI} from './facilitator-ui.mjs';
import {openMapImport} from './map-file-ui.mjs';
import {detachQuestionnaire} from './questionnaire-model.mjs';
import {ActivityUI} from './activity-ui.mjs';
import {comparisonPairKey} from './workspace.mjs';
import {AccountChallenge} from './account-challenge.mjs';
import {TestAccountsUI} from './test-accounts-ui.mjs';
import {validateWorkspace,newId} from './workspace.mjs';
import {synchronizeIdeas} from './adoption.mjs';
import {discussionSource} from './discussion.mjs';
import {LARGE_LIBRARY_CAPABILITY,LARGE_ROSTER_CAPABILITY,SCOPED_RECORDS_CAPABILITY,INQUIRY_CAPABILITY,accountKey,accountClone,stableJSON,ownedAccountRecords,accountChanges} from './account-model.mjs';
const accountUI=id=>document.getElementById(id);
const accountText=(id,text)=>{const node=accountUI(id);if(node.textContent!==text)node.textContent=text;};
const accountOption=(value,label)=>{const o=document.createElement('option');o.value=value;o.textContent=label;return o;};
function accountDiscussionAccess(workspace,d){
  const ids=new Set(workspace.discussions.map(r=>r.id));
  const available=target=>!target||(['entry','inference'].includes(target.type)?
    ids.has(target.entryId):!!discussionSource(workspace,target));
  return {ids,unavailable:!!d&&(!available(d.target)||!available(d.groupTarget)||
    !!d.viewId&&!ids.has(d.viewId)||!!d.editingContributionId&&!ids.has(d.editingContributionId))};
}
export class AccountWorkspace{
  constructor(controller){
    this.controller=controller;this.actor=null;this.baseline=new Map();this.revisions={};this.ownedKeys=[];this.timer=null;this.draftTimer=null;this.saving=false;this.blocked=false;this.loading=false;
    this.authIntent='signin';this.authEpoch=0;this.pendingCode=null;this.codeCooldowns=new Map();this.verifyCooldowns=new Map();this.sending=false;this.verifying=false;
    // A practice label only changes audience copy. The fictional entry
    // point supplies its own isolated store and never uses a beta session.
    this.practice=globalThis.HARMONIOUS_PRACTICE||null;
    this.community=null;this.communityBusy=false;this.spaces=new WorkspaceSpaces(this);
    this.mount();this.install();this.facilitator=new FacilitatorUI(this);this.activity=new ActivityUI(this);
  }
  mount(){
    document.body.classList.add('accounts','account-locked');
    const topbar=document.querySelector('.topbar'),tabs=document.querySelector('.mode-tabs'),primaryNav=document.createElement('nav');
    primaryNav.className='topbar-primary-nav';primaryNav.setAttribute('aria-label','Main navigation');tabs.classList.add('topbar-tabs');primaryNav.append(tabs);topbar.insertBefore(primaryNav,accountUI('storage-status'));
    const panel=accountUI('account-gate')||document.createElement('main');panel.id='account-gate';panel.className='account-gate';
    const footer=panel.querySelector('.site-footer');
    panel.innerHTML=`<section class="account-card" aria-labelledby="account-title"><div class="eyebrow">HARMONIOUS BETA</div><h1 id="account-title">Make room for your worldview.</h1><p id="account-intro">Sign in with a code sent to your email. No password to remember.</p><div id="account-intents" class="account-intents" role="group" aria-label="Choose sign in or account creation"><button id="account-intent-signin" type="button" aria-pressed="true">Sign in</button><button id="account-intent-signup" type="button" aria-pressed="false">Create account</button></div><form id="account-email-form">
      <div id="account-name-group" hidden>
        <p class="field-help" id="account-signup-help"></p>
        <label for="account-name">Display name</label>
        <input id="account-name" autocomplete="nickname" maxlength="100" pattern=".*\\S.*" title="Enter a display name with at least one visible character" aria-describedby="account-name-help account-signup-help">
        <p class="field-help" id="account-name-help">Everyone in the beta can see this name, even if you keep your maps private. You can change it later. Your email stays private.</p>
      </div>
      <label for="account-email">Email address</label>
      <input id="account-email" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" required maxlength="254" pattern=".+@.+[.].+" title="Use a complete address such as name@example.com" aria-describedby="account-email-error">
      <p id="account-email-error" class="account-field-error" role="status"></p>
    </form>
    <div id="account-challenge"></div>
    <div id="account-send-actions">
      <button class="primary" id="account-send" type="submit" form="account-email-form" aria-describedby="account-code-wait">Email me a sign-in code</button>
      <button class="text-button" id="account-use-code" type="button">I already have a code</button>
    </div>
    <form id="account-code-form" hidden>
      <p id="account-code-destination" class="field-help"></p>
      <label for="account-code">Code from your email</label>
      <input id="account-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" minlength="6" maxlength="10" required title="Enter the 6 to 10 digits from your email" aria-describedby="account-code-destination account-code-error account-feedback">
      <p id="account-code-error" class="account-field-error" role="status"></p>
      <p id="account-verify-wait" class="field-help" role="timer" hidden></p>
      <button class="primary" id="account-verify" type="submit" aria-describedby="account-verify-wait">Verify code and sign in</button>
      <div class="account-code-actions">
        <button id="account-resend" type="button" aria-describedby="account-code-wait">Resend code</button>
        <button id="account-change-email" type="button" class="text-button">Change email</button>
      </div>
    </form>
    <p id="account-code-wait" class="field-help" role="timer"></p>
    <p id="account-feedback" role="status" aria-live="polite">Opening your account…</p>
    <details id="account-access-help">
      <summary>Trouble signing in?</summary>
      <p>Check the address and your spam folder. Use the newest code. If it expired, choose <strong>Resend code</strong> when the wait ends.</p>
      <p>To open your saved maps, use the email you signed up with. If you lost access to that inbox, recover it through your email provider. A different email opens a separate account.</p>
    </details></section>`;
    if(footer)panel.append(footer);
    topbar.after(panel);
    const controls=document.createElement('details');controls.className='account-controls account-menu';
    controls.innerHTML='<summary aria-labelledby="account-display account-menu-label"><span id="account-display">Account</span><span hidden id="account-menu-label">Account menu</span></summary><div class="account-menu-content"><button id="account-signout" type="button">Sign out</button></div>';
    topbar.append(controls);
    const summary=controls.querySelector('summary'),menu=controls.querySelector('.account-menu-content');
    menu.prepend(document.querySelector('.workspace-files'));
    // Close before a button opens a dialog so the browser can return focus
    // to the visible summary, even after an asynchronous save.
    const closeMenu=()=>{controls.open=false;summary.focus();};
    menu.addEventListener('click',event=>{if(event.target.closest('button'))closeMenu();},true);
    controls.addEventListener('keydown',event=>{
      if(controls.open&&event.key==='Escape'){
        event.preventDefault();event.stopPropagation();closeMenu();
      }
    });
    const dismissOutside=event=>{if(controls.open&&!controls.contains(event.target))controls.open=false;};
    document.addEventListener('focusin',dismissOutside);
    document.addEventListener('pointerdown',dismissOutside);
    accountUI('reset').hidden=true;accountUI('open-workspace').textContent='Import maps';accountUI('reload-workspace').hidden=false;accountUI('reload-workspace').textContent='Refresh maps';
    const backup=accountUI('download-workspace');
    backup.title='Keep the file private. Anyone with it can read the maps and conversations it contains.';
    backup.setAttribute('aria-description',backup.title);
    document.querySelector('#editor-main .workspace-header').append(document.querySelector('.map-switcher'));
    document.querySelector('.prototype').textContent=this.practice?'Practice':'Beta';document.querySelector('.participant-control').hidden=true;
    document.querySelector('.participation-subnav > span').textContent='Your co-signs are recorded under your account';
    accountUI('map-settings').textContent='Map settings';accountUI('map-settings').setAttribute('aria-label','Map settings, name and sharing');
    accountUI('map-dialog').setAttribute('aria-labelledby','map-dialog-title');
    const sharing=document.createElement('div');sharing.id='account-sharing';sharing.innerHTML='<label for="map-visibility">Who can see this map?</label><select id="map-visibility" aria-describedby="map-audience"><option value="private">Only me</option><option value="shared">All beta participants</option></select><p id="map-audience" class="field-help" role="status"></p>';
    accountUI('map-start-group').after(sharing);
    // The security check stays mounted before the actions it enables,
    // including resend when the email form is hidden.
    this.challenge=new AccountChallenge(accountUI('account-challenge'),message=>{this.renderAuth();if(message)accountUI('account-feedback').textContent=message;});
    accountUI('account-email-form').onsubmit=e=>{e.preventDefault();this.sendCode();};accountUI('account-code-form').onsubmit=e=>{e.preventDefault();this.verifyCode();};
    accountUI('account-change-email').onclick=()=>{if(!this.cancelAuthAttempt())return;accountUI('account-feedback').textContent='Enter the email address you want to use.';accountUI('account-email').focus();};
    accountUI('account-resend').onclick=()=>this.sendCode(true);
    accountUI('account-use-code').onclick=()=>this.useExistingCode();
    accountUI('account-code').oninput=()=>{accountUI('account-code').removeAttribute('aria-invalid');accountText('account-code-error','');};
    for(const intent of ['signin','signup'])accountUI('account-intent-'+intent).onclick=()=>this.setAuthIntent(intent);
    accountUI('account-email').addEventListener('input',()=>{accountText('account-email-error','');this.renderAuth();});
    accountUI('account-signout').onclick=()=>this.signOut();
    this.testAccounts=new TestAccountsUI(this);
    this.safety=installMemberSafety(this,menu);
    installAccountAccess(this,menu);
    installSharingReview(this,menu);
    this.communities=installCommunities(this,menu);
    this.home=new HomeUI(this,panel);
    window.addEventListener('beforeunload',event=>{
      if(this.pendingGuest){event.preventDefault();event.returnValue='';}
    });
    // Never restore a guest's political answers on a shared device via Back.
    window.addEventListener('pageshow',event=>{
      if(event.persisted&&(this.controller.guest||this.pendingGuest)){
        this.pendingGuest=null;this.controller.workspaceDirty=false;this.controller.ready=false;
        this.controller.editor.discardDraft();this.controller.questionnaire.close();location.replace('/');
      }
    });
    this.renderAuth();
    const rename=document.createElement('button');rename.id='change-display-name';rename.type='button';rename.textContent='Change display name';controls.querySelector('.account-menu-content').prepend(rename);
    const profileDialog=document.createElement('dialog');profileDialog.id='display-name-dialog';profileDialog.className='account-settings-dialog';profileDialog.setAttribute('aria-labelledby','display-name-title');
    profileDialog.innerHTML='<form id="display-name-form"><h2 id="display-name-title">Change display name</h2><p id="display-name-help">Everyone in the beta can see this name, even if your maps are private. Your login details stay the same.</p><label for="display-name-value">Display name</label><input id="display-name-value" autocomplete="nickname" maxlength="100" required aria-describedby="display-name-help display-name-error"><p id="display-name-error" role="status" aria-live="polite"></p><div class="dialog-actions"><button id="display-name-cancel" type="button">Cancel</button><button id="display-name-save" class="primary" type="submit">Save display name</button></div></form>';document.body.append(profileDialog);
    const nameField=accountUI('display-name-value');
    rename.onclick=()=>{if(!this.actor)return;nameField.value=this.actor.name;nameField.removeAttribute('aria-invalid');accountUI('display-name-error').textContent='';profileDialog.showModal();nameField.focus();nameField.select();};
    nameField.oninput=()=>{nameField.removeAttribute('aria-invalid');accountUI('display-name-error').textContent='';};
    const closeProfile=()=>{if(this.profileSaving)return;profileDialog.close();nameField.value='';};
    accountUI('display-name-cancel').onclick=closeProfile;
    profileDialog.addEventListener('cancel',event=>{event.preventDefault();closeProfile();});
    accountUI('display-name-form').onsubmit=event=>{event.preventDefault();this.saveDisplayName();};
    accountUI('edit-form').addEventListener('input',()=>this.scheduleDraft());accountUI('edit-form').addEventListener('change',()=>this.scheduleDraft());
    accountUI('comparison-form').addEventListener('input',()=>this.status());accountUI('comparison-form').addEventListener('change',()=>this.status());
    window.addEventListener('online',()=>{if(this.controller.workspaceDirty&&!this.blocked)this.schedule();});
    this.poll=setInterval(()=>{if(!document.hidden&&!this.community)this.refresh();},30000);
  }
  install(){
    const c=this.controller;
    c.initialize=()=>this.initialize();c.save=()=>this.save();c.status=message=>this.status(message);c.openFile=file=>this.importFile(file);
    const mark=c.markDirty.bind(c);c.markDirty=()=>{mark();if(c.ready){for(const e of c.workspace.endorsements)if(e.participantId===this.actor?.id&&!this.baseline.has(accountKey('endorsement',e.id)))e.method='authenticated';for(const m of c.workspace.maps)if(m.ownerId===this.actor?.id&&!m.visibility)m.visibility='private';this.schedule();}};
    const load=c.loadMap.bind(c);c.loadMap=id=>{if(this.facilitator?.context&&c.workspaceDirty&&id!==c.activeMapId){c.message('Review this facilitator contribution before opening another map.');return;}const map=c.workspace.maps.find(m=>m.id===id);if(!map||map.unavailable||this.actor&&map.ownerId!==this.actor.id)return;load(id);this.renderAccountName();};
    const populate=c.populateMaps.bind(c);c.populateMaps=()=>{populate();const picker=accountUI('map-select');picker.replaceChildren(accountOption('','Choose a map…'),...c.workspace.maps.filter(m=>m.ownerId===this.actor?.id&&!m.unavailable).map(m=>accountOption(m.id,m.name)));picker.value=c.activeMapId||'';};
    const sharing=accountUI('map-visibility'),sharingHelp=accountUI('map-audience'),confirmMap=accountUI('confirm-map');
    if(this.practice)sharing.querySelector('[value="shared"]').textContent='Everyone in '+this.practice.name;
    const setSharingOptions=()=>{
      const existing=c.renameMap?c.activeMap():null;
      const status=existing?existing.questionnaire?.status:c.startingQuestionnaire()?'draft':null;
      sharing.disabled=status==='draft'||Boolean(status&&this.facilitator?.context);
      if(status==='draft')sharing.value='private';
      const shared=sharing.value==='shared',wasShared=existing?.visibility==='shared';
      // A soft keyboard can submit the form without sending a keydown.
      confirmMap.type=shared&&!wasShared?'button':'submit';
      if(existing){
        accountUI('map-dialog-title').textContent='Map name and sharing';
        confirmMap.textContent=shared===wasShared?'Save changes':shared?'Share map':'Make map private';
      }else if(status!=='draft')confirmMap.textContent=shared?'Create shared map':'Create map';
      if(this.practice){
        sharingHelp.textContent=(shared?'Everyone in '+this.practice.name+' can read and copy your nodes, ratings and notes. ':'Only this fictional member can see the map. ')+
          'Practice stays in this tab. Anyone using the demo can switch members.';
      }else if(status==='draft'){
        sharingHelp.textContent='Your draft is private. If you share the finished map, everyone in the beta can read its nodes, answers and notes. Conversations stay between map owners.';
      }else if(shared){
        const answers=status!=='submitted'?'':findQuestionnaire(existing.questionnaire.version)?.scoring?
          ' Your answers, notes and any Compass position are shared too.':' Your answers and notes are shared too.';
        const prior=existing&&!wasShared?' A comparison partner may now see earlier messages.':'';
        sharingHelp.textContent=[betaSignupNotice(this.signup),'Current and future members can read, copy and co-sign nodes, including those you add in replies. They can keep copies.'+answers+prior+' Only the two map owners can read their conversation.'].filter(Boolean).join(' ');
      }else if(wasShared){
        sharingHelp.textContent='Other participants will lose access to this map and its conversations. They may keep copies and earlier comparison records they already have.';
      }else{
        sharingHelp.textContent='Only you can see this map. If you share it, everyone in the beta can read its nodes, including nodes you create in replies. Conversations stay between map owners.';
      }
    };
    for(const field of [sharing,accountUI('map-start-input'),accountUI('map-type-input')])field.addEventListener('change',setSharingOptions);
    // Naming a map must not implicitly confirm a new audience.
    accountUI('map-name-input').addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!event.isComposing&&sharing.value==='shared'&&(!c.renameMap||c.activeMap()?.visibility!=='shared')){
        event.preventDefault();sharing.focus();
      }
    });
    const show=c.showMapDialog.bind(c);c.showMapDialog=(rename=false,options={})=>{if(this.facilitator?.context&&this.facilitator.pending()){c.message('Review this facilitator contribution before changing maps.');return;}if(this.community)return communityMapDialog(this,rename,options);show(rename,options);accountUI('map-owner-input').replaceChildren(accountOption(this.actor.id,this.actor.name));accountUI('map-owner-input').disabled=true;accountUI('map-person-input').value=this.actor.name;accountUI('map-person-input').required=false;accountUI('map-person-group').hidden=true;accountUI('map-owner-input').hidden=true;document.querySelector('label[for="map-owner-input"]').hidden=true;sharing.value=rename?(c.activeMap().visibility||'private'):'private';setSharingOptions();};
    const mapForm=accountUI('map-dialog-form'),submit=mapForm.onsubmit;
    mapForm.onsubmit=e=>{
      if(confirmMap.type==='button'){e.preventDefault();sharing.focus();return;}
      saveMap(e);
    };
    confirmMap.onclick=e=>{
      if(confirmMap.type==='button'&&mapForm.reportValidity())saveMap(e);
    };
    const saveMap=e=>{
      const questionnaireStart=!!c.startingQuestionnaire();
      const visibility=questionnaireStart||c.renameMap&&c.activeMap()?.questionnaire?.status==='draft'?'private':sharing.value;
      const previousRevision=c.renameMap?c.activeMap()?.revision:null;
      submit(e);
      if(!questionnaireStart&&!accountUI('map-dialog').open){
        const map=c.activeMap();
        if(map.visibility===visibility)return;
        map.visibility=visibility;
        // A combined rename and visibility change is one map edit.
        if(c.renameMap&&map.revision===previousRevision)map.revision++;
        c.loadMap(c.activeMapId);c.markDirty();
      }
    };
    const action=c.participation.refreshAction.bind(c.participation);c.participation.refreshAction=()=>{action();if(c.participation.pending?.mode!=='copy')accountUI('adoption-meaning').textContent+=this.sharingSpace?' Your display name and co-sign are visible to members of '+this.sharingSpace.name+' who can view this source. A private destination map stays private.':' Your display name and co-sign are visible to beta participants who can view this source. A private destination map stays private.';};
    const record=c.record.bind(c);c.record=async()=>{await record();if(accountUI('comparison-error').dataset.state==='success')accountUI('comparison-error').textContent=this.practice?'Judgment recorded in this tab.':'Judgment recorded. Saving to your account…';};
  }
  async request(path,body,method='POST'){
    if(this.controller.guest)throw Error('Guest maps stay in this tab.');
    if(this.community&&!path.startsWith('/api/communities')&&!path.startsWith('/api/auth/')&&path!=='/api/session')
      return this.spaces.request(path,body,method);
    const epoch=this.facilitator?.epoch,context=this.facilitator?.context,delegated=context&&(path==='/api/workspace'||path==='/api/comparisons');
    if(context&&path==='/api/workspace'&&body!==undefined)throw Error('Review this contribution before publishing it for the participant.');
    const communityCapability=path.startsWith('/api/communities')?', community-membership-v1, community-workspace-v1, community-questionnaire-v1, community-conversations-v1, community-safety-v1':'';
    const response=await fetch(path,{method:body===undefined?'GET':method,cache:'no-store',headers:{'X-Harmonious-Capabilities':'comparison-reasoning-v1, comparison-adoption-v1, comparison-premise-v1, comparison-reflection-v1, interaction-grammar-v4, counterpart-integrity-v1, argument-categories-v1, argument-replies-v1, argument-dialogue-v1, argument-placement-v1, map-deletion-v1, argument-standstill-v1, facilitation-v1, philosophy-v1, questionnaire-v1, '+QUESTIONNAIRE_CATALOG_CAPABILITY+', '+LARGE_LIBRARY_CAPABILITY+', '+LARGE_ROSTER_CAPABILITY+', '+SCOPED_RECORDS_CAPABILITY+', '+INQUIRY_CAPABILITY+communityCapability,...(delegated?{'X-Harmonious-Participant':context.participantId,'X-Harmonious-Grant-Version':String(context.version)}:{}),...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}).catch(cause=>{
      const workspacePath=this.community?'/api/communities/'+this.community.id+'/workspace':'/api/workspace';
      if(!(cause instanceof TypeError)||path.split('?')[0]!==workspacePath)throw cause;
      const error=Error('Could not reach Harmonious. Check your connection and try again.',{cause});
      error.code='WORKSPACE_UNREACHABLE';
      throw error;
    });
    let data;try{data=await response.json();}catch{throw Error('The service could not be reached. Your work is still on this page.');}
    if(delegated&&epoch!==this.facilitator.epoch)throw Error('Participant context changed.');
    if(!response.ok){
      const error=Error(data.error||'Please try again.');error.status=response.status;error.code=data.code;
      if(response.status===429)error.retryAfterSeconds=data.retryAfterSeconds;
      if(error.code==='CLIENT_UPDATE_REQUIRED'){this.blocked=true;this.controller.message(error.message);this.status('Update needed · Your work is still on this page');}
      throw error;
    }
    return data;
  }
  setCommunityVisibility(mapId,visibility,expectedRevision){return this.spaces.share(mapId,visibility,expectedRevision);}
  async startComparison(aMapId,bMapId){
    await this.save();
    if(this.loading||this.saving||this.blocked||this.controller.workspaceDirty)throw Error('Your maps need to finish saving or refreshing before starting the comparison.');
    this.loading=true;
    try{
      const result=await this.request('/api/comparisons',{aMapId,bMapId,...(this.facilitator?.context?{operationId:crypto.randomUUID()}: {})}),thread=result.comparisonThread,key=accountKey('comparison_thread',thread.id);
      const threads=this.controller.workspace.comparisonThreads??=[];
      if(!threads.some(item=>item.id===thread.id))threads.push(thread);
      this.baseline.set(key,accountClone(thread));this.revisions[key]=result.revision;
      return thread;
    }finally{this.loading=false;if(this.controller.workspaceDirty&&!this.blocked)this.schedule();}
  }
  async openActivity(id){
    const c=this.controller,actorId=this.actor?.id,epoch=this.facilitator?.epoch;
    const unfinished=()=>this.saving||this.blocked||c.workspaceDirty||c.editor.hasDraft()||c.comparisonDirty||c.discussion?.dirty||c.argument?.dirty||c.library.definitions?.dirty||[...document.querySelectorAll('dialog[open]')].some(dialog=>dialog.id!=='activity-dialog');
    if(!actorId||this.facilitator?.context||this.loading||unfinished())throw Error('Finish saving or cancel your current edit before opening activity. Your work and unread status are unchanged.');
    this.loading=true;
    try{
      const data=await this.request('/api/activity/open',{id});
      if(this.actor?.id!==actorId||this.facilitator?.epoch!==epoch||this.facilitator?.context)return false;
      if(data.actorId!==actorId||data.workspaceEnvelope?.actor?.id!==actorId){this.activity.clearUnavailable('Your signed-in account changed. Reopen Harmonious to read its activity.');return false;}
      // Recheck after the request: a user may have started typing while it ran.
      if(unfinished())throw Error('Finish saving or cancel your current edit before opening activity. Your work and unread status are unchanged.');
      if(this.accept(data.workspaceEnvelope)===false)return false;
      const route=data.item.route,d=c.discussion;
      if(route.source)return c.library.openSource(route.source,route.node,{from:{kind:'activity',id,scroll:this.activity.dialog.scrollTop}});
      const thread=c.workspace.comparisonThreads.find(item=>item.id===route.comparison);
      if(!thread||d.dialogue.active&&!d.dialogue.close({route:false})||!c.showMode('compare')||!c.openComparisonPair(comparisonPairKey(thread)))return false;
      if(route.view==='dialogue'){
        if(!await d.dialogue.open({type:'node',mapId:route.map,nodeId:route.node},{entry:route.entry}))return false;
      }else d.reasoning.setFocus(route.view);
      return d.revealInteraction(route.entry);
    }finally{this.loading=false;this.status();if(c.workspaceDirty&&!this.blocked)this.schedule();}
  }
  get sharingSpace(){return this.community||this.practice;}
  renderAccountName(){
    if(!this.actor)return;const c=this.controller,person=c.workspace.participants.find(p=>p.id===this.actor.id);if(person)this.actor={...this.actor,name:person.name};accountUI('account-display').textContent=this.actor.name;
    const map=c.activeMap();if(map)accountUI('map-person').textContent=`${c.workspace.participants.find(p=>p.id===map.ownerId)?.name||map.person} · ${map.mapType==='reference'?'Reference map':'Personal worldview'} · ${this.sharingSpace?(map.visibility==='shared'?'Shared with '+this.sharingSpace.name:'Only me'):map.visibility==='shared'?'Shared with beta participants':'Only you'}`;
  }
  async saveDisplayName(){
    const c=this.controller,name=accountUI('display-name-value').value.trim(),error=accountUI('display-name-error');
    if(!name||name.length>100){
      error.textContent='Enter a display name between 1 and 100 characters.';
      accountUI('display-name-value').setAttribute('aria-invalid','true');accountUI('display-name-value').focus();return;
    }
    if(!this.actor||this.loading||this.saving||this.blocked){error.textContent='Finish saving your earlier changes, then try again. Your name has not been changed.';return;}
    const id=this.actor.id,key=accountKey('profile',id),value={id,name},change={kind:'profile',id,expectedRevision:this.revisions[key],value};
    this.profileSaving=true;this.loading=true;for(const field of accountUI('display-name-form').querySelectorAll('input,button'))field.disabled=true;error.textContent='Saving display name…';
    try{
      const result=await this.request('/api/workspace',{changes:[change]},'PUT');
      const person=c.workspace.participants.find(p=>p.id===id);person.name=name;this.baseline.set(key,accountClone(value));this.revisions={...this.revisions,...result.revisions};this.renderAccountName();
      c.populateMaps();if(c.mode==='compare')c.renderComparison();if(['discover','pods'].includes(c.mode))c.participation.refresh();if(c.mode==='argument')c.argument.render();c.discussion?.interactions?.refreshArgumentLog();
      accountUI('display-name-dialog').close();accountUI('display-name-value').value='';c.message('Display name updated.');
    }catch(e){error.textContent=e.status===409?'Your profile changed in another session. Cancel, refresh your account, and try again. Your entered name is still here.':e.message;}
    finally{
      this.profileSaving=false;this.loading=false;
      for(const field of accountUI('display-name-form').querySelectorAll('input,button'))field.disabled=false;
      if(accountUI('display-name-dialog').open)accountUI('display-name-value').focus();
      this.status();if(c.workspaceDirty&&!this.blocked)this.schedule();
    }
  }
  async confirmMapDeletion(id){
    const c=this.controller;
    if(this.facilitator?.context||this.loading||this.saving||c.editor.hasDraft()||c.comparisonDirty||c.discussion?.dirty||c.argument?.dirty){c.message('Finish your current changes before deleting a map.');return;}
    await this.save();
    const map=c.workspace.maps.find(m=>m.id===id&&!m.unavailable&&m.ownerId===this.actor?.id);
    if(!map||this.blocked||c.workspaceDirty)return;
    document.getElementById('delete-map-dialog')?.remove();
    const dialog=document.createElement('dialog');dialog.id='delete-map-dialog';dialog.className='account-settings-dialog';dialog.setAttribute('aria-labelledby','delete-map-title');
    dialog.innerHTML='<form><h2 id="delete-map-title">Delete map?</h2><p id="delete-map-name"></p><p id="delete-map-effect">This removes the map from your library and shared browsing. Comparisons using it become unavailable. Harmonious keeps a private record of the map for earlier references. People keep existing copies. You cannot undo this.</p><p id="delete-map-error" role="status" aria-live="polite"></p><div class="dialog-actions"><button type="button" id="delete-map-cancel">Cancel</button><button type="submit" id="delete-map-confirm" aria-describedby="delete-map-name delete-map-effect" class="danger">Delete map</button></div></form>';
    document.body.append(dialog);dialog.querySelector('#delete-map-name').textContent=map.name;
    const request={id,expectedRevision:this.revisions[accountKey('map',id)]},actorId=this.actor.id;
    let busy=false;
    const close=()=>{if(!busy){dialog.close();c.library.render();document.querySelector('#library-results button')?.focus();}};
    dialog.querySelector('#delete-map-cancel').onclick=close;dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    dialog.querySelector('form').onsubmit=async event=>{
      event.preventDefault();if(busy)return;
      if(this.actor?.id!==actorId||this.facilitator?.context||c.workspaceDirty){dialog.querySelector('#delete-map-error').textContent='Your account or map changed. Cancel and review it before deleting.';return;}
      busy=true;this.loading=true;dialog.querySelectorAll('button').forEach(b=>b.disabled=true);dialog.querySelector('#delete-map-error').textContent='Deleting map…';
      try{
        const data=await this.request('/api/maps/delete',request);
        this.accept(data,true);dialog.close();c.library.open('maps');c.message('Map deleted.');document.querySelector('#library-results button, #library-create button')?.focus();
      }catch(error){dialog.querySelector('#delete-map-error').textContent=error.message;}
      finally{busy=false;this.loading=false;dialog.querySelectorAll('button').forEach(b=>b.disabled=false);this.status();}
    };
    dialog.showModal();dialog.querySelector('#delete-map-cancel').focus();
  }
  cancelAuthAttempt(){
    // A verification response sets cookies: do not offer a competing identity
    // change until that request has finished. Code sends may be abandoned safely.
    if(this.verifying||this.testAccounts?.signingIn)return false;
    this.authEpoch++;this.pendingCode=null;
    for(const field of document.querySelectorAll('.account-card .account-field-error'))field.textContent='';
    accountUI('account-code').value='';accountUI('account-code').removeAttribute('aria-invalid');
    accountUI('account-access-help').open=false;this.renderAuth();return true;
  }
  setAuthIntent(intent){
    if(!['signin','signup'].includes(intent)||!this.cancelAuthAttempt())return;
    this.authIntent=intent;if(this.testAccounts?.testLogin)this.testAccounts.switchLogin(false);
    this.renderAuth();accountUI('account-feedback').textContent='';accountUI(intent==='signup'?'account-name':'account-email').focus();
  }
  useExistingCode(){
    if(this.authIntent!=='signin'||this.pendingCode||this.sending||this.verifying||this.testAccounts?.testLogin||this.testAccounts?.signingIn)return;
    if((this.signup?.turnstile&&!this.challenge.token)||!accountUI('account-email-form').reportValidity())return;
    // An interrupted sign-in can reuse the code already sent to this address.
    // The server still has to verify it before opening a session.
    const email=accountUI('account-email').value.trim().toLowerCase();
    this.pendingCode=Object.freeze({email,intent:'signin'});
    accountUI('account-code').value='';
    accountUI('account-feedback').textContent='Use the latest code for this address. No new email was sent.';
    this.renderAuth();accountUI('account-code').focus();
  }
  retryDeadline(seconds){
    return Date.now()+1000*(Number.isInteger(seconds)&&seconds>=1&&seconds<=3600?seconds:60);
  }
  renderAuth(){
    const test=!!this.testAccounts?.testLogin,signup=this.authIntent==='signup',pending=this.pendingCode,locked=this.verifying||!!this.testAccounts?.signingIn;
    const email=pending?.email||accountUI('account-email').value.trim().toLowerCase();
    const remaining=deadlines=>Math.max(0,Math.ceil(((deadlines.get(email)||0)-Date.now())/1000));
    const wait=remaining(this.codeCooldowns),verifyWait=pending?remaining(this.verifyCooldowns):0;
    accountUI('account-intents').hidden=test;accountUI('account-challenge').hidden=test;accountUI('account-name-group').hidden=!signup;accountUI('account-name').required=signup&&!test;accountUI('account-name').disabled=!signup||locked||this.sending;
    accountUI('account-email-form').hidden=accountUI('account-send-actions').hidden=test||!!pending;accountUI('account-code-form').hidden=test||!pending;
    accountUI('account-email').disabled=locked||this.sending;accountUI('account-code').disabled=locked||this.sending;
    // Cooldowns tick every second. Keep unchanged names and descriptions
    // stable for people reading or editing the form while the timer runs.
    accountText('account-intro',test?'Use the login details your test organizer gave you.':signup?'Create your account with an email code. No password to remember.':'Sign in with a code sent to your email. No password to remember.');
    for(const intent of ['signin','signup']){const button=accountUI('account-intent-'+intent);button.setAttribute('aria-pressed',String(intent===this.authIntent));button.disabled=locked;}
    const challengeNeeded=!!this.signup?.turnstile&&!this.challenge.token;
    accountUI('account-access-help').hidden=test;
    accountUI('account-use-code').hidden=signup||test;
    accountUI('account-use-code').disabled=locked||this.sending||!!pending||challengeNeeded||!accountUI('account-email').validity.valid;
    accountUI('account-send').disabled=locked||this.sending||wait>0||challengeNeeded;
    accountText('account-send',signup?'Email me an account code':'Email me a sign-in code');
    accountText('account-verify',signup?'Verify code and continue':'Verify code and sign in');
    accountUI('account-resend').disabled=locked||this.sending||!pending||wait>0||challengeNeeded;
    accountUI('account-verify').disabled=locked||this.sending||!pending||verifyWait>0;accountUI('account-change-email').disabled=locked;
    accountText('account-code-destination',pending?'Enter the code sent to '+pending.email+'.':'');
    const waitLabel=accountUI('account-code-wait');waitLabel.textContent=wait?`You can request another code in ${wait} second${wait===1?'':'s'}.`:'';waitLabel.hidden=test||!wait;
    const verifyLabel=accountUI('account-verify-wait');
    verifyLabel.textContent=verifyWait?`You can try your code again in ${verifyWait} second${verifyWait===1?'':'s'}.`:'';
    verifyLabel.hidden=test||!verifyWait;
    if(this.testAccounts)this.testAccounts.switchButton.disabled=locked;
    if(this.home)this.home.back.disabled=locked;
    clearTimeout(this.codeCooldownTimer);if((wait||verifyWait)&&!test&&!this.home?.card.hidden)this.codeCooldownTimer=setTimeout(()=>this.renderAuth(),1000);
  }
  async sendCode(resend=false){
    if(this.sending||this.verifying||this.testAccounts?.testLogin||!!this.pendingCode!==resend)return;
    const attempt=resend?this.pendingCode:{email:accountUI('account-email').value.trim().toLowerCase(),intent:this.authIntent,...(this.authIntent==='signup'?{name:accountUI('account-name').value.trim()}:{})};
    if(!attempt||(!resend&&!accountUI('account-email-form').reportValidity()))return;
    if((this.codeCooldowns.get(attempt.email)||0)>Date.now()){this.renderAuth();return;}
    if(this.signup?.turnstile&&!this.challenge.token){accountUI('account-feedback').textContent='Complete the security check first.';return;}
    const epoch=this.authEpoch,body={...attempt,...(this.signup?.turnstile?{captchaToken:this.challenge.token}:{})};
    const errorField=resend?'account-code-error':'account-email-error';
    accountText(errorField,'');this.sending=true;this.renderAuth();accountUI('account-feedback').textContent='Sending your code…';
    try{
      const data=await this.request('/api/auth/code',body);
      this.codeCooldowns.set(attempt.email,this.retryDeadline(data.resendAfterSeconds));
      if(epoch!==this.authEpoch)return;
      this.pendingCode=Object.freeze({...attempt});accountUI('account-email').value=attempt.email;
      accountUI('account-code').value='';accountUI('account-code').removeAttribute('aria-invalid');
      accountUI('account-feedback').textContent=data.message;
    }catch(error){
      if(error.status===429)this.codeCooldowns.set(attempt.email,this.retryDeadline(error.retryAfterSeconds));
      if(epoch===this.authEpoch){
        accountText('account-feedback','');
        accountText(errorField,error.status?error.message:'Could not reach Harmonious. Check your connection and try again.');
      }
    }finally{
      this.sending=false;this.challenge.reset();this.renderAuth();
      if(epoch===this.authEpoch&&document.activeElement===document.body)accountUI(this.pendingCode?'account-code':'account-email').focus();
    }
  }
  async verifyCode(){
    if(this.verifying||this.sending||!this.pendingCode||this.testAccounts?.testLogin||!accountUI('account-code-form').reportValidity())return;
    if((this.verifyCooldowns.get(this.pendingCode.email)||0)>Date.now()){this.renderAuth();return;}
    const pending=this.pendingCode,epoch=this.authEpoch,code=accountUI('account-code').value.trim();accountText('account-code-error','');this.verifying=true;this.renderAuth();accountUI('account-feedback').textContent='Checking your code…';
    try{
      await this.request('/api/auth/verify',{email:pending.email,code});
      if(epoch!==this.authEpoch)return;
      this.pendingCode=null;accountUI('account-code').value='';await this.initialize();
    }catch(error){
      if(error.status===429)this.verifyCooldowns.set(pending.email,this.retryDeadline(error.retryAfterSeconds));
      if(epoch!==this.authEpoch)return;
      if(error.status===400)accountUI('account-code').setAttribute('aria-invalid','true');
      accountText('account-feedback','');
      accountText('account-code-error',error.status?error.message:'Could not reach Harmonious. Check your connection and try again.');
    }finally{
      this.verifying=false;this.renderAuth();
      if(epoch===this.authEpoch&&!this.home.card.hidden&&document.activeElement===document.body)accountUI(this.pendingCode?'account-code':'account-email').focus();
    }
  }
  async initialize(){
    if(this.controller.guest)return;
    const c=this.controller,previousReady=c.ready;clearTimeout(this.timer);this.loading=true;c.ready=false;
    // Credentials were already accepted. A failed load should retry the
    // session and workspace, without asking for a spent code or password.
    const signingIn=this.verifying||this.testAccounts.signingIn;
    if(signingIn){this.home.show('loading');accountUI('home-status').textContent='Opening your account…';}
    try{
      const session=await this.request('/api/session');this.signup=session.signup;this.testAccount=!!session.testAccount;this.safety.session(session);this.communities?.session(session);this.testAccounts.session(session);this.facilitator?.session(session);
      this.renderAuth();
      if(!session.actor){
        this.spaces?.clearPositions();
        document.body.classList.add('account-locked');
        if(signingIn||this.pendingGuest){
          this.home.show('auth');
          accountUI('account-feedback').textContent='Your session could not start. Check that cookies are allowed for this site, then sign in again.';
        }else this.home.signedOut();
        this.status('Sign in to open your maps');return;
      }
      if(this.pendingGuest)history.replaceState(null,'',location.pathname);
      if(this.spaces&&!await this.spaces.start(session))return;
      const data=await this.request('/api/workspace'),restoreDestination=this.home.hasDestination();
      if(this.spaces?.leaving)return;
      c.message();if(this.accept(data,true)===false){c.ready=previousReady;return;}this.blocked=false;
      this.authEpoch++;this.pendingCode=null;accountUI('account-code').value='';accountUI('account-name').value='';clearTimeout(this.codeCooldownTimer);
      document.body.classList.remove('account-locked');accountUI('account-display').textContent=this.actor.name;accountUI('account-feedback').textContent='';this.facilitator?.render();this.status();
      this.home.signedIn(restoreDestination);
      this.spaces?.afterLoad();
      this.pendingGuest?.confirmDestination();
    }catch(error){
      if(this.spaces?.leaving)return;
      const message=error instanceof TypeError?'Could not reach Harmonious. Check your connection and try again.':error.message;
      this.home.unavailable(message);
      if(!accountUI('home-retry').hidden)accountUI('home-retry').focus();
      accountUI('account-feedback').textContent=message;c.message(message);this.status('Account unavailable');
    }
    finally{this.loading=false;this.activity?.sync();}
  }
  accept(data,reset=false){
    if(this.spaces?.leaving)return false;
    if(this.community&&this.community.membershipId!==data.actor.id)return this.spaces.unavailable();
    if(this.community&&data.questionnaireSetting)this.community.questionnaireSetting=data.questionnaireSetting;
    const actorChanged=!!this.actor&&this.actor.id!==data.actor.id;
    if(actorChanged){
      this.communities?.sync(data.actor.id);this.spaces?.forgetGroups();
      this.controller.questionnaire?.feed?.close();
      this.controller.questionnaire?.priorities.clear();
    }
    if(actorChanged&&(this.controller.workspaceDirty||this.controller.comparisonDirty||this.controller.discussion?.dirty||this.controller.argument?.dirty||this.controller.editor.hasDraft())){this.blocked=true;this.controller.message('Another account is signed in. Download your unsaved work before reopening Harmonious. The current account and drafts have been kept on this page.');this.status('Account changed · Download your unsaved work');return false;}
    reset=reset||actorChanged;
    const c=this.controller,workspace=validateWorkspace(data.workspace),oldMap=c.activeMap(),oldContent=oldMap?stableJSON(oldMap):'';
    const resumeLibrary=!reset&&c.mode==='library'?c.library?.preserveReadingPosition():null;
    const d=c.discussion,{ids:visibleEntries,unavailable}=accountDiscussionAccess(workspace,d);
    const lostConversation=(c.workspace.discussions||[]).some(r=>!visibleEntries.has(r.id));
    if(this.community&&!reset&&d?.dirty&&unavailable){
      d.preserveUnsentText();d.dirty=false;
    }
    if(reset){c.consensus?.close?.(false);c.mapHistory?.reset();c.argument?.reset();c.library.resetVisit();}
    if(d&&(reset||!d.dirty&&(lostConversation||unavailable))){
      d.dirty=false;d.viewId=null;d.editingContributionId=null;d.target=null;d.groupTarget=null;
      d.overview=null;d.overviewTrail=null;d.reasoning?.reset();
      if(d.host){d.host.hidden=true;d.host.replaceChildren();}
    }
    c.workspace=workspace;this.revisions=data.revisions;this.ownedKeys=data.ownedKeys;this.actor=data.actor;
    this.renderAccountName();this.facilitator?.render();this.communities?.sync(this.actor.id);
    this.baseline=new Map(ownedAccountRecords(workspace,this.actor.id,this.ownedKeys).map(r=>[accountKey(r.kind,r.id),r.value]));
    c.ready=true;c.cloudLoaded=true;c.workspaceDirty=false;document.body.classList.remove('account-locked');this.activity?.sync();
    if(reset){c.activeComparisonPair=null;c.activeMapId=null;c.editor.discardDraft();c.clearComparison();c.sides={a:{mapId:null,nodeId:null},b:{mapId:null,nodeId:null}};c.mode='library';c.updateNavigation?.();}
    else if(c.activeMapId&&!workspace.maps.some(m=>m.id===c.activeMapId&&m.ownerId===this.actor.id&&!m.unavailable)){c.activeMapId=null;if(c.mode==='individual')c.library.open('maps');}
    if(!reset&&this.community){
      c.clearUnavailableComparison();
      this.activity?.pruneCommunity(workspace);
    }
    if(c.editingRecord&&!workspace.comparisons.some(record=>record.id===c.editingRecord))c.clearComparison();
    if(c.activeMapId&&(reset||oldContent!==stableJSON(c.activeMap())))c.loadMap(c.activeMapId);
    const selected=workspace.comparisons.find(record=>record.id===c.editingRecord);
    if(selected&&!c.comparisonDirty){c.sides={a:{mapId:selected.aMapId,nodeId:selected.aNodeId},b:{mapId:selected.bMapId,nodeId:selected.bNodeId}};c.loadComparisonForm(selected);}
    c.populateMaps();if(c.mode==='compare')c.renderComparison();c.participation.actorId=this.actor.id;c.participation.peopleSelection=null;c.participation.refresh();if(c.mode==='argument')c.argument.render();
    d?.interactions?.refreshArgumentLog();d?.interactions?.refreshAudience?.();d?.overview?.render();
    resumeLibrary?.();c.consensus?.sync?.();if(reset)c.openComparisonRoute();return true;
  }
  status(message=null){
    if(this.spaces?.leaving)return;
    if(this.controller.guest){accountText('storage-status','Temporary map · Only in this tab');return;}
    const c=this.controller;c.mapHistory?.refresh();accountText('save-workspace',this.blocked?'Retry save':'Save now');
    const busy=this.blocked&&this.communityBusy;
    if(this.spaces?.saveRetry){
      this.spaces.saveRetry.hidden=!busy||c.editor.hasChildDraft?.();
      this.spaces.saveRetry.disabled=this.saving||this.loading;
    }
    if(busy&&!this.saving&&!message)message='Community busy · Changes not saved yet';
    accountUI('storage-status').dataset.state=c.workspaceDirty?'dirty':'saved';
    const text=message||(!this.actor?'Sign in to open your maps':this.saving?'Saving…':this.blocked?'Save needs attention':c.workspaceDirty?'Changes waiting to save':c.editor.hasChildDraft?.()?'Child node draft · Add child node to save':c.editor.hasDraft()?'Node changes waiting to save':c.discussion?.dirty?(this.community?'Unsaved conversation draft':'Conversation draft · Add to map to save'):c.argument?.dirty?'Argument draft - Save the form':c.comparisonDirty?'Comparison draft · Record to save':this.practice?'Saved in this tab':'All changes saved');
    accountText('storage-status',text);
  }
  schedule(){if(this.facilitator?.context){this.status('Facilitator changes waiting for review');return;}clearTimeout(this.timer);if(this.actor&&!this.blocked&&!this.loading)this.timer=setTimeout(()=>this.save(false),900);}
  scheduleDraft(){this.status();clearTimeout(this.draftTimer);this.draftTimer=setTimeout(()=>{if(this.controller.ready&&!this.controller.editor.hasChildDraft?.()&&accountUI('edit-form').checkValidity()&&accountUI('connection-form').hidden){this.controller.editor.flushDraft();this.controller.captureActive();this.status();}},1100);}
  async save(flush=true){
    if(this.facilitator?.context)return this.facilitator.save(flush);
    const c=this.controller;if(!this.actor||!c.ready||this.loading||this.spaces?.leaving)return;if(this.saving){this.schedule();return;}
    clearTimeout(this.timer);if(flush&&!c.editor.flushDraft())return;c.captureActive();
    const records=ownedAccountRecords(c.workspace,this.actor.id,this.ownedKeys),changes=accountChanges(records,this.baseline,this.revisions);
    if(!changes.length){
      if(this.communityBusy){this.communityBusy=false;this.blocked=false;c.message();}
      c.workspaceDirty=false;this.status();return;
    }
    // A Philosophy attachment changes what readers see on a map. Bind
    // both records to the exact audience reviewed in this tab, even when
    // none of the map's own node text changed.
    if(this.community){
      const targets=new Set(changes.filter(r=>r.kind==='discussion'&&r.value.kind==='context').map(r=>r.value.target.mapId));
      for(const r of changes)if(r.kind==='map')targets.delete(r.id);
      for(const r of records)if(r.kind==='map'&&targets.has(r.id))
        changes.push({...r,expectedRevision:this.revisions[accountKey('map',r.id)]||0});
    }
    this.saving=true;accountUI('save-workspace').disabled=true;this.status();
    try{
      validateWorkspace(c.workspace);
      this.saveRequest=this.request('/api/workspace',{changes},'PUT');
      const result=await this.saveRequest;this.revisions={...this.revisions,...result.revisions};if(result.facilitationHistory)c.workspace.facilitationHistory=result.facilitationHistory;
      for(const r of changes){const key=accountKey(r.kind,r.id);this.baseline.set(key,accountClone(r.value));if(!this.ownedKeys.includes(key))this.ownedKeys.push(key);}
      this.blocked=false;this.communityBusy=false;c.workspaceDirty=accountChanges(ownedAccountRecords(c.workspace,this.actor.id,this.ownedKeys),this.baseline,this.revisions).length>0;c.message();this.activity?.refresh({force:true});
    }catch(error){
      if(this.spaces?.leaving)return;
      this.blocked=true;c.workspaceDirty=true;
      this.communityBusy=!!this.community&&error.code==='community_busy';
      if(this.communityBusy)c.message('Your changes are still in this tab. Retry the save before leaving.');
      else c.message(this.community?'Your changes are still in this space. '+error.message:`${error.message} Download a backup to keep your current work.${error.status===401?' Sign in again in a new tab, then retry this save.':''}`);
    }
    finally{this.saveRequest=null;this.saving=false;if(this.spaces?.leaving)return;accountUI('save-workspace').disabled=false;this.status();if(c.workspaceDirty&&!this.blocked)this.schedule();}
  }
  // A reviewed choice stays staged until the whole account batch is acknowledged. The
  // callback can reuse its exact batch after a lost response; it first sees the
  // latest account, so an already-saved fulfillment is found before retrying.
  async commitCandidate(prepare){
    if(this.facilitator?.context)return this.facilitator.commit(prepare);
    // A new questionnaire can be ready to save before its starter map PUT
    // finishes. Wait for that write instead of submitting it again.
    if(this.saveRequest){
      const actor=this.actor?.id,epoch=this.facilitator?.epoch;
      try{await this.saveRequest;}catch{throw Error('The earlier save failed. Your draft is still here. Check the save warning and try again.');}
      if(!actor||this.actor?.id!==actor||this.facilitator?.epoch!==epoch||!this.controller.ready||this.blocked)
        throw Error('The workspace changed during the earlier save. Your draft has been kept.');
    }
    const c=this.controller;await this.save();
    if(!this.actor||this.loading||this.saving||this.blocked||c.workspaceDirty)throw Error('Finish saving your earlier changes before saving this choice.');
    const reviewed=this.community?this.spaces.audiences():null;
    const actor=this.actor.id,wasInert=document.body.inert;this.loading=true;this.saving=true;document.body.inert=true;this.status('Checking and saving your choice…');
    try{
      const current=await this.request('/api/workspace');
      if(current.actor.id!==actor)throw Error('Another account is signed in. Your draft has been kept; reopen your original account before continuing.');
      if(this.accept(current)===false)throw Error('Your account needs attention before this choice can be saved.');
      const prepared=await prepare(c.workspace);
      const changes=prepared.changes||accountChanges(ownedAccountRecords(prepared.workspace,actor,this.ownedKeys),this.baseline,this.revisions);
      prepared.changes=changes;
      if(!changes.length)return prepared;
      const body=this.community&&prepared.copySource?{changes,copySource:prepared.copySource}:{changes};
      if(reviewed)this.spaces.bindAudience(body,reviewed);
      else if(prepared.reviewedPair)body.reviewedPair=prepared.reviewedPair;
      const result=await this.request('/api/workspace',body,'PUT');
      // Merge only acknowledged records into the fresh read, retaining newer
      // foreign records even when this was an exact retry of an earlier batch.
      const workspace=accountClone(c.workspace),collections={profile:'participants',map:'maps',idea:'ideas',endorsement:'endorsements',comparison_thread:'comparisonThreads',comparison:'comparisons',argument_node:'argumentNodes',argument_edge:'argumentEdges',discussion:'discussions',definition:'definitions'};
      if(result.facilitationHistory)workspace.facilitationHistory=result.facilitationHistory;
      const ownedKeys=new Set(this.ownedKeys);
      for(const change of changes){const records=workspace[collections[change.kind]],index=records.findIndex(r=>r.id===change.id);if(index<0)records.push(accountClone(change.value));else records[index]=accountClone(change.value);ownedKeys.add(accountKey(change.kind,change.id));}
      this.accept({actor:current.actor,workspace,revisions:{...this.revisions,...result.revisions},ownedKeys:[...ownedKeys]});c.message();return prepared;
    }finally{document.body.inert=wasInert;this.loading=false;this.saving=false;this.status();this.activity?.refresh({force:true});}
  }
  async refreshForNavigation(){
    const c=this.controller,actor=this.actor?.id,epoch=this.facilitator?.epoch;
    const current=()=>c.ready&&actor&&this.actor?.id===actor&&this.facilitator?.epoch===epoch&&!this.blocked;
    // Wait for an acknowledged edit before checking access. Never flush a form
    // draft or route a facilitator contribution through the ordinary autosave.
    if(this.saveRequest){
      try{await this.saveRequest;}catch{return false;}
    }
    if(!current()||this.facilitator?.context&&this.facilitator.pending())return false;
    if(c.workspaceDirty&&!this.facilitator?.context&&!c.editor.hasDraft())await this.save(false);
    if(!current())return false;
    const refreshed=await this.refresh();
    return Boolean(refreshed&&current());
  }
  async refresh({checkPair=false}={}){
    const c=this.controller,editing=()=>c.workspaceDirty||c.comparisonDirty||c.discussion?.dirty||c.argument?.dirty||c.editor.hasDraft()||
      document.querySelector('dialog[open]:not(#questionnaire-dialog[data-read-only="true"]):not(#questionnaire-dialog:has(.people-to-think-with)):not(#consensus-dialog):not(#people-feed)');
    const selected=checkPair&&this.community&&c.mode==='compare'&&c.activeComparisonPair;
    if(!this.actor||this.saving||this.loading||this.blocked||editing()&&!selected)return;
    this.loading=true;
    try{
      this.refreshRequest=this.request('/api/workspace');
      const data=await this.refreshRequest;
      // A draft may pause ordinary refresh, but cannot hold a withdrawn
      // source on screen. Leave the form untouched while access is intact.
      const revoked=selected&&c.activeComparisonPair===selected&&!c.workspaceDirty&&
        (!data.workspace.comparisonThreads.some(t=>comparisonPairKey(t)===selected)||
          accountDiscussionAccess(data.workspace,c.discussion).unavailable);
      if(!editing()||revoked){const accepted=this.accept(data);this.status();return accepted;}
    }catch(error){
      c.consensus?.close?.(false);
      if(c.questionnaire?.feed?.session){
        c.questionnaire.feed.close();
        c.message('Could not check shared maps. Reopen People to think with to try again.');
      }
      if(!this.spaces?.leaving&&error.status===401)c.message('Your session ended. Sign in again in a new tab to continue saving.');
    }finally{this.refreshRequest=null;this.loading=false;if(c.workspaceDirty&&!this.blocked)this.schedule();}
  }
  async signOut(){
    const c=this.controller;await this.save();if((c.workspaceDirty||c.comparisonDirty||c.discussion?.dirty||c.argument?.dirty||c.editor.hasDraft())&&!confirm('Some work has not been saved. Sign out and discard it?'))return;
    try{await this.request('/api/auth/logout',{});this.spaces?.clearPositions();c.ready=false;c.consensus?.close?.(false);c.mapHistory?.reset();this.actor=null;this.communities?.session({});this.activity?.sync();c.workspaceDirty=false;c.comparisonDirty=false;c.editor.discardDraft();history.replaceState(null,'',location.pathname+location.search);location.reload();}catch(error){c.message(error.message);}
  }
  async importFile(file){
    if(this.community)return;
    const c=this.controller;if(this.facilitator?.context){c.message('Exit facilitation before importing maps.');return;}if(!file)return;
    try{
      if(file.size>2_000_000)throw Error('This file exceeds the 2 MB import limit.');
      const actorId=this.actor?.id,raw=JSON.parse(await file.text());
      if(!actorId||this.actor?.id!==actorId||this.community||this.facilitator?.context||this.spaces?.leaving)return;
      if(raw?.format==='harmonious-map')return openMapImport(this,{file});
      const source=validateWorkspace(raw);
      if(!confirm(`Import ${source.maps.length} maps as private copies owned by you? The original file keeps its participant identities and co-signs; those will not be recorded as authenticated choices.`))return;
      if(!c.editor.beforeLeave())return;c.captureActive();const candidate=accountClone(c.workspace),mapping=new Map();
      for(const original of source.maps){const map=detachQuestionnaire(accountClone(original));map.id=newId('map');mapping.set(original.id,map.id);map.name=map.name.slice(0,88)+' (imported)';map.ownerId=this.actor.id;map.person=this.actor.name;map.visibility='private';delete map.unavailable;delete map.interactionApplications;map.revision=1;map.updatedAt=new Date().toISOString();for(const n of map.nodes){delete n.ideaId;delete n.ideaVersion;delete n.copiedFrom;delete n.deletedSource;delete n.reuseMode;if(original.ownerId!==this.actor.id)n.confidence=null;}candidate.maps.push(map);synchronizeIdeas(candidate,map);}
      // Historical judgments remain in the original backup. Importing a map
      // does not assert a fresh comparison against possibly changed sources.
      validateWorkspace(candidate);c.workspace=candidate;c.loadMap(mapping.values().next().value);c.populateMaps();c.markDirty();c.message('Private map copies imported. Your original file retains the earlier comparisons, arguments, participant identities, and co-signs.');
    }catch(error){c.message(`File was not imported: ${error.message}`);}finally{accountUI('workspace-file').value='';}
  }
}
