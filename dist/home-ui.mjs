import {libraryMapOrder} from './library-summary.mjs';
import {PILOT_VERSION,questionnaireDefinition} from './questionnaire-catalog.mjs';
import {canStartQuestionnaire} from './questionnaire-model.mjs';

const pilotForm=questionnaireDefinition(PILOT_VERSION);
const pilotCore=pilotForm.items.filter(item=>item.core).length;
const homeElement=id=>document.getElementById(id);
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
        <span class="home-brand">Harmonious</span>
        <nav aria-label="Homepage" id="home-nav" hidden>
          <button type="button" id="home-how">How it works</button>
          <button type="button" id="home-signin">Sign in</button>
        </nav>
        <button type="button" id="home-back" hidden>Back to home</button>
      </header>
      <div class="home-status"><p role="status" id="home-status">Opening Harmonious…</p><button id="home-retry" type="button" aria-describedby="home-status" hidden>Try again</button></div>
      <section id="home-intro" aria-labelledby="home-title" hidden>
        <h1 id="home-title">Think together.<br><em>Act together.</em></h1>
        <p><span class="home-step">Map your worldview.</span> <span class="home-step">Exchange ideas with others.</span> <span class="home-step">Build consensus and act.</span></p>
        <div class="home-choices">
          <button type="button" id="home-questionnaire">Choose a questionnaire
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
          </button>
          <button type="button" id="home-blank">Start from scratch</button>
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
        <h2>Three questions to start your map</h2>
        ${homeFrames.map(([frame,title,text])=>`<details><summary>${title}</summary><p><strong>${frame}</strong> · ${text}</p></details>`).join('')}
      </section>`);
    const logo=document.querySelector('.brand-logo').cloneNode();
    logo.className='home-logo';logo.alt='';
    homeElement('home-intro').prepend(logo);
    this.back=homeElement('home-back');
    this.back.onclick=()=>{
      if(!this.card.hidden&&!account.cancelAuthAttempt())return;
      this.clearForms();
      this.start=null;
      this.show('intro');
      homeElement(this.origin||'home-signin').focus({preventScroll:true});
    };
    homeElement('home-how').onclick=()=>{
      this.origin='home-how';this.show('guide');homeElement('home-guide-title').focus({preventScroll:true});
    };
    homeElement('home-signin').onclick=()=>this.authenticate();
    homeElement('home-questionnaire').onclick=()=>this.choose();
    homeElement('home-blank').onclick=()=>this.authenticate('blank');
    homeElement('home-retry').onclick=()=>{
      homeElement('home-retry').hidden=true;homeElement('home-status').textContent='Opening Harmonious…';account.initialize();
    };
  }
  // One picker for the two account entry points. It only describes supported
  // instruments. Selection stays in memory until the account is ready.
  choose(){
    const member=!!this.account.actor;
    const picker=document.createElement('dialog');
    picker.id='questionnaire-chooser';
    picker.setAttribute('aria-labelledby','chooser-title');
    picker.innerHTML=`
      <header>
        <h2 id="chooser-title" tabindex="-1" autofocus>Choose a questionnaire</h2>
        <button type="button" id="chooser-close" aria-label="Close">×</button>
      </header>
      <article aria-labelledby="chooser-name">
        <h3 id="chooser-name">Worldview questionnaire <span>U.S. pilot</span></h3>
        <p class="chooser-counts">${pilotCore} core statements · ${pilotForm.items.length-pilotCore} additional</p>
        <h4>As you go</h4>
        <p>Rate statements from 1 to 5 or add notes in your own words. Choose <strong>Save draft</strong> to pause. You can answer skipped questions even after you submit.</p>
        <details id="chooser-preview">
          <summary>Preview a statement</summary>
          <blockquote></blockquote>
          <p>How accurately does this describe the present?</p>
          <div class="chooser-scale"><span>1 · ${pilotForm.ratingLabels[1]}</span><span>5 · ${pilotForm.ratingLabels[5]}</span></div>
        </details>
        <h4>When you submit</h4>
        <p>Each response becomes an editable idea on your private map. With enough ratings, you’ll see a political compass estimate. If you share the map, everyone in the beta, including people who join later, can read its nodes, answers and notes. Conversations stay between map owners.</p>
        <button type="button" class="primary" id="chooser-continue">${member?'Start questionnaire':'Continue with U.S. pilot'}</button>
        ${member?'':'<p class="chooser-signin">Next, sign in or create an account.</p>'}
      </article>
      <button type="button" id="chooser-blank">Start from scratch</button>`;
    picker.querySelector('blockquote').textContent=pilotForm.items.find(item=>item.frame==='status').statement;
    const proceed=choice=>{
      picker.close();
      if(member)this.begin(choice);
      else this.authenticate(choice);
    };
    picker.querySelector('#chooser-close').onclick=()=>picker.close();
    picker.querySelector('#chooser-continue').onclick=()=>proceed(PILOT_VERSION);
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
    homeElement('home-retry').hidden=false;
  }
  authenticate(start=null){
    const account=this.account;
    this.start=start;
    this.origin=start===PILOT_VERSION?'home-questionnaire':'home-'+(start||'signin');
    this.show('auth');
    homeElement('account-title').textContent=start===PILOT_VERSION?'Worldview questionnaire':start?'Start from scratch':'Make room for your worldview.';
    homeElement('account-signup-help').textContent=[betaSignupNotice(account.signup),'Your first map is private. If you share it, people who join later can see it too.'].filter(Boolean).join(' ');
    account.setAuthIntent(start?'signup':'signin');
    const feedback=homeElement('account-feedback');
    if(start===PILOT_VERSION)feedback.textContent='After you verify your email, you can start the questionnaire or resume a saved draft.';
    else if(start)feedback.textContent='After you verify your email, you can add your first idea to a blank map.';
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
    // The account gate is reused while switching facilitator workspaces.
    this.show('loading');
    // Restore the exact destination first, including a selected shared node.
    if(start&&!restoreDestination)this.begin(start);
  }
  begin(start){
    const c=this.account.controller;
    if(!this.account.actor||!c.ready||this.account.facilitator?.context)return;
    if(start!=='blank'&&start!==PILOT_VERSION)return;
    const maps=c.library.ownedMaps(),pilot=start===PILOT_VERSION;
    const drafts=pilot?maps.filter(map=>map.questionnaire?.version===start&&map.questionnaire.status==='draft'):[];
    if(drafts.length>1){
      this.chooseDraft(drafts);
      return;
    }
    // A sole matching draft resumes even if the owner has other finished maps.
    // Never pick among multiple empty maps or replace an existing idea.
    const map=drafts[0]||(maps.length===1&&canStartQuestionnaire(maps[0])?maps[0]:null);
    if(map){
      if(c.library.openMap(map.id)!==false&&pilot)c.questionnaire.open(map.id);
      return;
    }
    this.create(pilot);
  }
  chooseDraft(drafts){
    const picker=document.createElement('dialog');
    picker.id='questionnaire-drafts';picker.setAttribute('aria-labelledby','drafts-title');
    picker.innerHTML='<header><h2 id="drafts-title" tabindex="-1" autofocus>Resume a draft</h2><button type="button" aria-label="Close">×</button></header><p>You have more than one private draft of the U.S. pilot. Choose the map to continue.</p>';
    picker.querySelector('button').onclick=()=>picker.close();
    const c=this.account.controller;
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
        if(c.library.openMap(map.id)!==false)c.questionnaire.open(map.id);
      };
      picker.append(resume);
    }
    const fresh=document.createElement('button');
    fresh.type='button';fresh.textContent='Start on a new map';fresh.className='text-button';
    fresh.onclick=()=>{picker.close();this.create(true);};
    picker.append(fresh);
    picker.onclose=()=>picker.remove();
    document.body.append(picker);picker.showModal();
  }
  create(pilot){
    const c=this.account.controller;
    c.showMapDialog();
    if(pilot&&homeElement('map-dialog').open){
      const input=homeElement('map-start-input');
      input.value='questionnaire';input.dispatchEvent(new Event('change',{bubbles:true}));
    }
  }
}
