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
import {openMapImport} from './map-file-ui.mjs';
import {GuestWorkspace} from './guest-workspace.mjs';
import {openHomeStory} from './home-story.mjs';
import {libraryMapOrder} from './library-summary.mjs';
import {PILOT_VERSION,LOCAL_VERSION,offeredQuestionnaires,findQuestionnaire,questionnaireOffered,questionnaireTitle} from './questionnaire-catalog.mjs';
import {canStartQuestionnaire} from './questionnaire-model.mjs';

const homeElement=id=>document.getElementById(id);
export const questionnairePrompts=Object.freeze({
  status:'How accurately does this describe the present?',
  action:'How much do you agree with this action or its expected effect?',
  goal:'Would this describe a future you want?',
  philosophy:'How much do you agree with this underlying belief or principle?'
});
const homeFrames=[
  ['Status Quo','What’s happening now?','Describe something you notice about the world. Add what led you to see it that way.'],
  ['Transformative Action','What could we change?','Suggest a change, then link it to the part of the world you want to improve.'],
  ['Goal State','What do you hope for?','Describe the future you hope for. What would tell you that the change worked?']
];

export function betaSignupNotice(signup){
  if(signup?.mode==='public')return 'Anyone can join the beta by verifying their email.';
  if(signup?.mode==='invite')return 'You need an invitation to join the beta.';
  return '';
}

export class HomeUI{
  constructor(account,panel){
    this.account=account;
    this.card=panel.querySelector('.account-card');
    this.card.hidden=true;
    this.start=null;
    panel.insertAdjacentHTML('afterbegin',`
      <header class="home-header">
        <a class="home-brand" href="/" aria-label="Harmonious home">Harmonious</a>
        <nav aria-label="Homepage" id="home-nav" hidden>
          <button type="button" id="home-how">How it works</button>
          <a href="/about">About</a>
          <div class="home-account">
            <button type="button" id="home-signin">Sign in</button>
            <button type="button" id="home-register">Register</button>
          </div>
        </nav>
        <button type="button" id="home-back" hidden>Back to home</button>
      </header>
      <div class="home-status"><p role="status" id="home-status">Opening Harmonious…</p>
        <button id="home-retry" type="button" aria-describedby="home-status" hidden>Try again</button>
        <button id="home-export" type="button" hidden>Export outline</button>
      </div>
      <section id="home-intro" aria-labelledby="home-title" hidden>
        <h1 id="home-title">Think together.<br><em>Act together.</em></h1>
        <p><span class="home-step">Map your worldview.</span> <span class="home-step">Exchange ideas with others.</span> <span class="home-step">Build consensus and act.</span></p>
        <div class="home-choices">
          <button type="button" id="home-questionnaire">Get started
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
          </button>
        </div>
        <div class="home-private">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2"/></svg>
          Your map stays private until you share it.
        </div>
      </section>
      <section id="home-guide" aria-labelledby="home-guide-title" hidden>
        <h1 id="home-guide-title" tabindex="-1">How it works</h1>
        <h2>Map your worldview</h2>
        <p>Answer a questionnaire or write in your own words. Connect what you see today with the changes you’d make and the future you hope for.</p>
        <h2>Understand each other</h2>
        <p>Compare maps and ask about a specific idea. You can respond with an idea already on your map or add a new one.</p>
        <h2>Find a step you both support</h2>
        <p>You may share a goal and disagree about how to reach it. Talk through one proposed change and see which parts you can agree to try.</p>
        <button type="button" id="home-example">See an example</button>
        <h2>Three questions to start your map</h2>
        ${homeFrames.map(([frame,title,text])=>`<details><summary>${title}</summary><p><strong>${frame}</strong> · ${text}</p></details>`).join('')}
      </section>`);
    const logo=document.querySelector('.brand-logo').cloneNode();
    logo.className='home-logo';logo.alt='';
    panel.querySelector('.home-brand').prepend(logo.cloneNode());
    homeElement('home-intro').prepend(logo);
    this.back=homeElement('home-back');
    this.back.onclick=()=>{
      if(!this.card.hidden&&!account.cancelAuthAttempt())return;
      this.clearForms();
      this.start=null;
      if(account.pendingGuest)return account.pendingGuest.resume();
      this.show('intro');
      homeElement(this.origin||'home-signin').focus({preventScroll:true});
    };
    homeElement('home-how').onclick=()=>{
      this.origin='home-how';this.show('guide');homeElement('home-guide-title').focus({preventScroll:true});
    };
    homeElement('home-example').onclick=()=>openHomeStory();
    homeElement('home-signin').onclick=()=>this.authenticate();
    homeElement('home-register').onclick=()=>this.authenticate(null,{register:true});
    homeElement('home-questionnaire').onclick=()=>this.choose();
    homeElement('home-export').onclick=()=>account.pendingGuest?.export();
    homeElement('home-retry').onclick=()=>{
      homeElement('home-export').hidden=true;
      homeElement('home-retry').hidden=true;homeElement('home-status').textContent='Opening Harmonious…';account.initialize();
    };
  }
  // Preview the same catalog in both places. Never fetch a map or collect
  // answers in the picker. Only the chosen version travels through sign-in.
  choose(){
    const member=this.account.actor?.id;
    const picker=document.createElement('dialog');
    picker.id='questionnaire-chooser';
    picker.setAttribute('aria-labelledby','chooser-title');
    const forms=offeredQuestionnaires();
    // Preserve a saved account destination when someone follows a deep link.
    const guest=!member&&!this.hasDestination()&&!new URLSearchParams(location.hash.slice(1)).has('space');
    const tryMap=version=>{
      if(!guest||this.account.actor||this.account.loading||this.account.pendingGuest)return;
      picker.close();
      new GuestWorkspace(this.account).start(version);
    };
    picker.innerHTML=`
      <header>
        <h2 id="chooser-title" tabindex="-1" autofocus>${member?'Choose a questionnaire':'Build your worldview map'}</h2>
        <button type="button" id="chooser-close" aria-label="Close">×</button>
      </header>
      <div class="chooser-options"></div>
      <div class="chooser-alternatives">
        ${guest&&!forms.length?'<p id="chooser-temporary">Temporary maps disappear when you reload or close this tab.</p>':''}
        <select id="chooser-version" aria-label="Choose another questionnaire" hidden></select>
        <details id="chooser-scratch">
          <summary>Start from scratch</summary>
          <p id="chooser-warning">A blank map won’t be placed on the political Compass automatically. The Compass needs ratings from a scored questionnaire.</p>
          ${guest?'<button type="button" id="chooser-guest-blank" aria-describedby="chooser-warning chooser-temporary">Try a blank map without an account</button>':''}
          <button type="button" id="chooser-blank" aria-describedby="chooser-warning">${guest?'Sign in or register for a blank map':'Continue with a blank map'}</button>
        </details>
        ${guest?'<button type="button" class="text-button" id="chooser-import">Import map file</button>':''}
      </div>`;
    const proceed=choice=>{
      picker.close();
      if(member!==this.account.actor?.id)return;
      if(member)this.begin(choice);
      else this.authenticate(choice);
    };
    const options=picker.querySelector('.chooser-options');
    const switcher=picker.querySelector('#chooser-version');
    const showForm=form=>{
      const {items,version,ratingLabels}=form,pilot=version===PILOT_VERSION;
      const card=document.createElement('article');
      card.innerHTML=`
        <h3 tabindex="-1"></h3>
        <p class="chooser-description"></p>
        <details>
          <summary>Preview a statement</summary>
          <blockquote></blockquote>
          <p class="chooser-prompt"></p>
          <div class="chooser-scale"><span></span><span></span></div>
          <p class="chooser-counts"></p>
          <p>Each response becomes an editable idea on your private map. ${guest?'Guests can pause in this tab. With an account, choose <strong>Save draft</strong> to return later.':'Choose <strong>Save draft</strong> to pause.'} You can answer skipped questions even after you submit.</p>
          <p>If you share your map, everyone in the beta, including people who join later, can read its ideas, answers and notes. Conversations stay between map owners.</p>
        </details>
        ${guest?`<button type="button" class="primary" id="chooser-guest" aria-describedby="chooser-temporary">Try without an account</button>
        <p class="chooser-signin" id="chooser-temporary">Save to an account or export before closing or reloading this tab.</p>`:''}
        ${guest?'<div class="chooser-links">':''}
          <button type="button" class="${guest?'chooser-account':'primary'}" data-account-start></button>
          ${!member?'<button type="button" id="chooser-example">See an example</button>':''}
        ${guest?'</div>':''}
        ${member||guest?'':'<p class="chooser-signin">Next, sign in or register. Your map starts private.</p>'}`;
      const heading=card.querySelector('h3'),button=card.querySelector('[data-account-start]');
      if(guest)card.querySelector('#chooser-guest').onclick=()=>tryMap(version);
      if(!member)card.querySelector('#chooser-example').onclick=()=>openHomeStory();
      heading.id='chooser-name-'+version;
      heading.textContent=pilot?'Worldview questionnaire · U.S. pilot':questionnaireTitle(form);
      card.setAttribute('aria-labelledby',heading.id);
      const core=items.filter(item=>item.core).length;
      const count=core&&core<items.length?`${core} core statements and ${items.length-core} additional statements`:
        items.length===1?'1 statement':`${items.length} statements`;
      card.querySelector('.chooser-counts').textContent='This questionnaire has '+count+'.';
      const outcome=form.scoring?'With enough ratings, you’ll see an estimate of where you fall on the political compass.':'This questionnaire creates a map without a Compass score.';
      card.querySelector('.chooser-description').textContent=
        [pilot?'Your answers become ideas on your map.':form.description,'Skip any question and come back later.',outcome].filter(Boolean).join(' ');
      const example=items.find(item=>item.frame==='status')||items[0];
      const preview=card.querySelector('details');
      button.id=pilot?'chooser-continue':version===LOCAL_VERSION?'chooser-local':'chooser-'+version;
      preview.id=pilot?'chooser-preview':button.id+'-preview';
      preview.querySelector('blockquote').textContent=example.statement;
      preview.querySelector('.chooser-prompt').textContent=questionnairePrompts[example.frame];
      preview.querySelector('span:first-child').textContent='1 · '+ratingLabels[1];
      preview.querySelector('span:last-child').textContent='5 · '+ratingLabels[5];
      button.textContent=guest?'Sign in or register':pilot?'Take the questionnaire':'Start '+questionnaireTitle(form);
      button.onclick=()=>proceed(version);
      options.replaceChildren(card);
      switcher.hidden=forms.length<2;
      switcher.replaceChildren(new Option('Choose another questionnaire',''));
      for(const other of forms)if(other!==form)switcher.add(new Option(questionnaireTitle(other),other.version));
    };
    if(forms.length)showForm(forms.find(f=>f.version===PILOT_VERSION)||forms[0]);
    else picker.querySelector('#chooser-scratch').open=true;
    switcher.onchange=()=>{
      const form=forms.find(f=>f.version===switcher.value);
      if(!form)return;
      showForm(form);
      picker.querySelector('#chooser-scratch').open=false;
      options.querySelector('h3').focus();
    };
    if(guest){
      picker.querySelector('#chooser-guest-blank').onclick=()=>tryMap(null);
      picker.querySelector('#chooser-import').onclick=()=>openMapImport(this.account,{onGuest:({workspace,map})=>{
        picker.close();
        new GuestWorkspace(this.account).openTemporary(workspace,map);
      }});
    }
    picker.querySelector('#chooser-close').onclick=()=>picker.close();
    picker.querySelector('#chooser-blank').onclick=()=>proceed('blank');
    picker.onclose=()=>picker.remove();
    (member?document.body:homeElement('account-gate')).append(picker);
    picker.showModal();
  }
  clearForms(){
    for(const id of ['account-email-form','account-code-form','test-login-form'])homeElement(id).reset();
    homeElement('account-feedback').textContent='';
  }
  show(view){
    homeElement('home-status').parentElement.hidden=view!=='loading';
    homeElement('home-nav').hidden=homeElement('home-intro').hidden=view!=='intro';
    homeElement('home-guide').hidden=view!=='guide';
    this.card.hidden=view!=='auth';
    this.back.hidden=view!=='guide'&&view!=='auth';
    if(view!=='loading')window.scrollTo(0,0);
  }
  hasDestination(){
    const route=new URLSearchParams(location.hash.slice(1));
    return ['comparison','map','source','pod','library'].some(key=>route.has(key));
  }
  signedOut(){
    this.account.controller.library.resetVisit();
    homeElement('home-explore')?.remove();
    if(this.hasDestination())this.authenticate();
    else this.show('intro');
  }
  unavailable(message){
    if(!document.body.classList.contains('account-locked')||!this.card.hidden)return;
    homeElement('home-status').textContent=message;
    homeElement('home-export').hidden=!this.account.pendingGuest;
    homeElement('home-retry').hidden=false;
  }
  authenticate(start=null,{register=false}={}){
    const account=this.account;
    this.start=start;
    const form=findQuestionnaire(start);
    this.origin=start?'home-questionnaire':register?'home-register':'home-signin';
    this.show('auth');
    homeElement('account-title').textContent=start===PILOT_VERSION?'Worldview questionnaire':form?questionnaireTitle(form):
      start?'Start from scratch':register?'Your Harmonious account':'Make room for your worldview.';
    homeElement('account-signup-help').textContent=[betaSignupNotice(account.signup),'Your first map is private. If you share it, people who join later can see it too.'].filter(Boolean).join(' ');
    account.setAuthIntent(start||register?'signup':'signin');
    const feedback=homeElement('account-feedback');
    if(form)feedback.textContent='After you verify your email, you can start the questionnaire or resume a saved draft.';
    else if(start)feedback.textContent='After you verify your email, you can add your first idea to a blank map.';
    else if(register)feedback.textContent='';
    else feedback.textContent=account.signup?.mode==='public'?'Enter your email to sign in, or choose Create account.':'Enter your invited email to sign in, or choose Create account.';
    const config=account.signup?.turnstile;
    if(config&&!this.mounting){
      this.mounting=account.challenge.mount(config).catch(error=>{feedback.textContent=error.message;}).finally(()=>{this.mounting=null;});
    }
  }
  signedIn(restoreDestination){
    const start=this.start;
    this.start=null;
    this.clearForms();
    this.back.textContent='Back to home';
    // The account gate is reused while switching facilitator workspaces.
    this.show('loading');
    // Restore the exact destination first, including a selected shared node.
    if(start&&!restoreDestination)this.begin(start);
  }
  begin(start){
    const c=this.account.controller;
    if(!this.account.actor||!c.ready||this.account.facilitator?.context||this.account.community)return;
    if(start!=='blank'&&!questionnaireOffered(start))return;
    const maps=c.library.ownedMaps(),version=start==='blank'?null:start;
    const drafts=version?maps.filter(map=>map.questionnaire?.version===version&&map.questionnaire.status==='draft'):[];
    if(drafts.length>1){
      this.chooseDraft(drafts,version);
      return;
    }
    // A sole matching draft resumes even if the owner has other finished maps.
    // Never pick among multiple empty maps or replace an existing idea.
    const map=drafts[0]||(maps.length===1&&canStartQuestionnaire(maps[0])?maps[0]:null);
    if(map){
      if(c.library.openMap(map.id)!==false&&version)c.questionnaire.open(map.id,null,false,null,version);
      return;
    }
    c.showMapDialog(false,{questionnaireVersion:version});
  }
  chooseDraft(drafts,version){
    const owner=this.account.actor.id;
    const picker=document.createElement('dialog');
    picker.id='questionnaire-drafts';picker.setAttribute('aria-labelledby','drafts-title');
    picker.innerHTML='<header><h2 id="drafts-title" tabindex="-1" autofocus>Resume a draft</h2><button type="button" aria-label="Close">×</button></header><p></p>';
    picker.querySelector('p').textContent=questionnaireTitle(findQuestionnaire(version))+' · Choose a private draft to continue.';
    picker.querySelector('button').onclick=()=>picker.close();
    const c=this.account.controller;
    const inScope=()=>this.account.actor?.id===owner&&!this.account.community&&!this.account.facilitator?.context&&c.ready;
    const when=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
    for(const [index,map] of libraryMapOrder(drafts).entries()){
      const resume=document.createElement('button'),info=document.createElement('small');
      const count=Object.keys(map.questionnaire.answers).length,updated=Date.parse(map.updatedAt);
      info.id='draft-info-'+index;
      info.textContent=count+(count===1?' answer':' answers')+(Number.isFinite(updated)?' · Updated '+when.format(updated):'');
      resume.type='button';resume.textContent=map.name;
      resume.setAttribute('aria-label',map.name);resume.setAttribute('aria-describedby',info.id);
      resume.append(info);
      resume.onclick=()=>{
        picker.close();
        if(!inScope())return;
        const current=c.library.ownedMaps().find(candidate=>candidate.id===map.id);
        if(current?.questionnaire?.version!==version||current.questionnaire.status!=='draft')
          return c.message('This draft has changed. Reopen it from My maps.');
        if(c.library.openMap(map.id)!==false)c.questionnaire.open(map.id);
      };
      picker.append(resume);
    }
    const fresh=document.createElement('button');
    fresh.type='button';fresh.textContent='Start on a new map';fresh.className='text-button';
    fresh.onclick=()=>{picker.close();if(inScope())c.showMapDialog(false,{questionnaireVersion:version});};
    picker.append(fresh);
    picker.onclose=()=>picker.remove();
    document.body.append(picker);picker.showModal();
  }
}
