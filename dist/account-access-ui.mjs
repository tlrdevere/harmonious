// Account controls stay outside the editor. Revoking other sessions must
// neither submit the current draft nor discard it.
export function installAccountAccess(account,menu){
  const trigger=document.createElement('button');
  trigger.id='account-access';trigger.type='button';trigger.textContent='Account access';
  trigger.setAttribute('aria-haspopup','dialog');menu.prepend(trigger);
  let last;
  trigger.onclick=()=>{
    if(!account.actor||!account.controller.ready||account.facilitator?.context)return;
    const actorId=account.actor.id,epoch=account.facilitator?.epoch;
    if(last?.actorId!==actorId||last.epoch!==epoch)last={actorId,epoch,pending:null,retryAt:0};
    const state=last;
    const dialog=document.createElement('dialog');
    dialog.id='account-access-dialog';dialog.className='account-settings-dialog';
    dialog.setAttribute('aria-labelledby','account-access-title');
    dialog.innerHTML=`<header><h2 id="account-access-title" tabindex="-1" autofocus>Account access</h2>
      <button type="button" id="account-access-close">Close</button></header>
      <h3>Getting back in</h3>
      <p id="account-recovery"></p>
      <h3>Other devices</h3>
      <p id="account-access-warning">This browser stays signed in. People using your account elsewhere may still see your maps until their current access expires. Signing out won’t remove downloaded copies.</p>
      <button type="button" id="signout-others" aria-describedby="account-access-warning">Sign out other devices</button>
      <p id="account-access-status" role="status" tabindex="-1"></p>
      <details id="account-data">
        <summary>What happens to my data?</summary>
        <p>Signing out keeps your account and saved work. Deleting a map removes it from view and keeps a private record. Independent copies on other people’s maps remain.</p>
        <p>Account closure isn’t available in the app yet.</p>
      </details>`;
    dialog.querySelector('#account-recovery').textContent=account.testAccount?
      'Use your test username and password. Ask the organizer for a new password if you lose yours.':
      'Sign in with the same email address to get a new code. If you lose access to your inbox, contact your email provider. A new account won’t restore your maps.';
    const status=dialog.querySelector('[role=status]'),action=dialog.querySelector('#signout-others');
    const current=()=>account.controller.ready&&account.actor?.id===actorId&&!account.facilitator?.context&&account.facilitator?.epoch===epoch;
    function waitForRetry(){
      action.disabled=true;
      const seconds=Math.ceil((state.retryAt-Date.now())/1000);
      status.textContent='Too many attempts. Please wait '+seconds+(seconds===1?' second.':' seconds.');
      const timer=setTimeout(()=>{
        action.disabled=false;
        status.textContent='You can try again now.';
      },state.retryAt-Date.now());
      dialog.addEventListener('close',()=>clearTimeout(timer),{once:true});
    }
    // A request may outlive the dialog if someone closes it with Escape.
    // Reopening observes the same attempt and cannot issue a second one.
    async function observe(attempt){
      action.disabled=true;
      status.textContent='Signing out other devices…';
      status.focus();
      try{
        const result=await attempt;
        if(result?.signedOutOthers!==true)throw Error();
        status.textContent='You’re still signed in here. Other devices will need a new sign-in when their current access expires.';
      }catch(error){
        if(error.status===429){
          state.retryAt=Date.now()+1000*(error.retryAfterSeconds||60);
          if(dialog.open)waitForRetry();
        }else if(error.status===401){
          status.textContent='Your session ended. Sign in again in a new tab before trying again.';
        }else if(error.status===409){
          status.textContent='The signed-in account changed. Reopen Harmonious and try again.';
        }else{
          status.textContent='Couldn’t sign out other devices. Please try again.';
          action.disabled=false;
        }
      }finally{
        if(state.pending===attempt)state.pending=null;
        if(dialog.open&&!current())dialog.close();
      }
    }
    dialog.querySelector('#account-access-close').onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    action.onclick=()=>{
      if(state.pending||Date.now()<state.retryAt)return;
      if(!current())return dialog.close();
      state.pending=account.request('/api/auth/signout-others',{actorId});
      observe(state.pending);
    };
    document.body.append(dialog);dialog.showModal();
    if(state.pending)observe(state.pending);
    else if(state.retryAt>Date.now())waitForRetry();
  };
}
