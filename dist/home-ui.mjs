import {canStartQuestionnaire} from './questionnaire-model.mjs';

const homeElement=id=>document.getElementById(id);
const homeFrames=[
  ['Status Quo','What’s happening now?','Describe something you notice about the world. Add what led you to see it that way.'],
  ['Transformative Action','What could we change?','Suggest a change, then link it to the part of the world you want to improve.'],
  ['Goal State','What do you hope for?','Describe the future you hope for. What would tell you that the change worked?']
];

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
      <div class="home-status"><p role="status" id="home-status">Opening Harmonious…</p><button id="home-retry" type="button" hidden>Try again</button></div>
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
    for(const choice of ['questionnaire','blank'])homeElement('home-'+choice).onclick=()=>this.authenticate(choice);
    homeElement('home-retry').onclick=()=>{
      homeElement('home-retry').hidden=true;homeElement('home-status').textContent='Opening Harmonious…';account.initialize();
    };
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
    this.origin='home-'+(start||'signin');
    this.show('auth');
    homeElement('account-title').textContent=start==='questionnaire'?'Worldview questionnaire':start?'Start from scratch':'Make room for your worldview.';
    account.setAuthIntent(start?'signup':'signin');
    const feedback=homeElement('account-feedback');
    if(start==='questionnaire')feedback.textContent='U.S. pilot · 12 core statements and 18 optional ones. Your answers become a private map you can edit.';
    else if(start)feedback.textContent='Start with a private map and add ideas in your own words.';
    else feedback.textContent=account.signup?.mode==='public'?'Enter your email to sign in, or choose Create account.':'Enter your invited email to sign in, or choose Create account.';
    const config=account.signup?.turnstile;
    if(config&&!this.mounting){
      this.mounting=account.challenge.mount(config).catch(error=>{feedback.textContent=error.message;}).finally(()=>{this.mounting=null;});
    }
  }
  signedIn(restoreDestination){
    const c=this.account.controller,start=this.start;
    this.start=null;
    this.clearForms();
    // The account gate is reused while switching facilitator workspaces.
    this.show('loading');
    if(!homeElement('home-explore')){
      const explore=document.createElement('button');
      explore.type='button';explore.id='home-explore';explore.textContent='Explore maps';
      explore.onclick=()=>{if(this.account.actor&&c.ready)c.library.openDiscovery('list');};
      homeElement('library-create').append(explore);
    }
    // A verified link takes precedence. Never guess between maps, overwrite work
    // or save an extra map simply because someone picked a starting point.
    if(!start||restoreDestination)return;
    const maps=c.library.ownedMaps();
    if(maps.length===1&&canStartQuestionnaire(maps[0])){
      if(c.library.openMap(maps[0].id)!==false&&start==='questionnaire')c.questionnaire.open(maps[0].id);
      return;
    }
    c.showMapDialog();
    if(start==='questionnaire'&&homeElement('map-dialog').open){
      const input=homeElement('map-start-input');
      input.value='questionnaire';input.dispatchEvent(new Event('change',{bubbles:true}));
    }
  }
}
