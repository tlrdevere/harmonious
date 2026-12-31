import {RATING_LABELS} from './questionnaire-model.mjs';
import {findQuestionnaire,questionnaireTitle} from './questionnaire-catalog.mjs';
import {DELETED_SOURCE_NAME} from './account-model.mjs';

// Membership is deliberately separate from the selected map, beta autosave
// and exports. No community details or invitation codes survive this dialog.
export function installCommunities(account,menu){
  const el=(tag,text='',className='')=>{
    const node=document.createElement(tag);
    node.textContent=text;if(className)node.className=className;return node;
  };
  const button=(label,action,className='')=>{
    const b=el('button',label,className);b.type='button';b.onclick=action;return b;
  };
  const group=(className,...nodes)=>{
    const div=el('div','',className);div.append(...nodes);return div;
  };
  const actions=(...nodes)=>group('community-actions',...nodes);
  const note=text=>el('p',text);
  const badge=role=>el('span',role[0].toUpperCase()+role.slice(1),'community-role');
  const nameOf=community=>el('h3',community.name,'community-name');
  const expires=at=>'Expires '+new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
  const ref=id=>'#'+id.slice(0,8).toUpperCase();
  function repeatedNames(items){
    const seen=new Set(),duplicates=new Set();
    for(const {name} of items){
      if(seen.has(name))duplicates.add(name);
      seen.add(name);
    }
    return duplicates;
  }
  const trigger=button('Communities',open);
  trigger.id='account-communities';trigger.setAttribute('aria-haspopup','dialog');
  let enabledFor;
  function sync(actorId){
    if(!enabledFor||enabledFor!==actorId||account.facilitator?.context){
      trigger.remove();
      document.getElementById('communities-dialog')?.close();
    }else if(!trigger.isConnected)menu.prepend(trigger);
  }
  function session(info){
    enabledFor=info.communities===true&&!info.testSpaces&&!info.testAccount?info.actor?.id:null;
    sync(account.actor?.id);
  }
  function open(){
    const actorId=account.actor?.id,epoch=account.facilitator?.epoch;
    const eligible=()=>actorId&&actorId===enabledFor&&actorId===account.actor?.id&&account.controller.ready&&
      !account.facilitator?.context&&account.facilitator?.epoch===epoch;
    if(!eligible()||document.getElementById('communities-dialog'))return;
    const dialog=el('dialog','','account-settings-dialog'),header=el('header');
    const title=el('h2','Communities'),close=button('Close',()=>dialog.close());
    const status=el('p'),content=el('div');
    dialog.id='communities-dialog';title.id='communities-title';content.id='communities-content';
    title.tabIndex=-1;title.autofocus=true;dialog.setAttribute('aria-labelledby',title.id);
    status.id='communities-status';status.setAttribute('role','status');status.tabIndex=-1;
    header.append(title,close);dialog.append(header,status,content);document.body.append(dialog);
    dialog.oncancel=event=>{if(close.disabled)event.preventDefault();};
    const clear=()=>{dialog.close();dialog.remove();};
    // Ordinary beta refresh pauses while a dialog is open. Check membership
    // independently, leaving focus and unfinished forms alone if still valid.
    let active=null,listed=null,past=null,checkId=0;
    const listState=({communities,canCreate})=>JSON.stringify([canCreate,communities]);
    async function checkAccess(){
      if(document.hidden||!dialog.open||dialog.hasAttribute('aria-busy'))return;
      const id=++checkId;
      try{
        if(past){
          // A different tab can delete an old membership’s work. Check the
          // account and version without loading any map text on a poll.
          const {groups}=await post('retained/list');
          if(id!==checkId||!dialog.open)return;
          if(!eligible())return clear();
          const unchanged=past.membershipId?groups.some(item=>item.membershipId===past.membershipId&&
            item.revision===past.revision):past.state===JSON.stringify(groups);
          if(!unchanged){
            pastList(groups);
            notify('Your past work changed. Here’s what’s still available.');
          }
          return;
        }
        const data=await account.request('/api/communities');
        if(id!==checkId||!dialog.open)return;
        if(!eligible()||data.actorId!==actorId)return clear();
        const withdrawn=active&&!data.communities.some(item=>item.membershipId===active.membershipId&&
          item.permissionRevision===active.permissionRevision);
        if(withdrawn||(listed!==null&&listed!==listState(data))){
          list(data);
          notify('Your access changed. Here are your current communities.');
        }
      }catch(error){
        if(id!==checkId||!dialog.open)return;
        if([401,403,404,409].includes(error.status))return clear();
        if(past)page('Communities',all());
        notify('Couldn’t check access. Reconnect and reopen Communities before continuing.');
      }
    }
    const poll=setInterval(checkAccess,30000);
    window.addEventListener('focus',checkAccess);
    document.addEventListener('visibilitychange',checkAccess);
    window.addEventListener('pagehide',clear);
    dialog.onclose=()=>{
      clearInterval(poll);
      window.removeEventListener('focus',checkAccess);
      document.removeEventListener('visibilitychange',checkAccess);
      window.removeEventListener('pagehide',clear);
      dialog.remove();
    };
    dialog.showModal();

    function page(label,...nodes){
      checkId++;listed=null;past=null;
      title.textContent=label;status.textContent='';content.replaceChildren(...nodes);
      title.focus({preventScroll:true});dialog.scrollTop=0;
    }
    function notify(message,error=false){
      status.textContent=message;status.classList.toggle('community-error',error);
      if(error){status.focus({preventScroll:true});dialog.scrollTop=0;}
    }
    const post=(command,params)=>account.request('/api/communities/'+command,{actorId,...params});
    const scoped=(community,command,params={})=>post(command,{
      communityId:community.id,membershipId:community.membershipId,permissionRevision:community.permissionRevision,...params
    });
    const all=()=>button('All communities',()=>refresh(),'text-button');
    // Never act on a new account's list or reuse a membership that ended in
    // another tab. Re-read the new permission revision after every change.
    async function load(id){
      const data=await account.request('/api/communities');
      account.spaces?.update(data);
      if(data.actorId!==actorId)throw Object.assign(Error('Your account changed. Reopen Harmonious.'),{status:401});
      const match=data.communities.find(item=>item.id===id);
      if(!match)return ()=>list(data);
      const detail=await scoped(match,'detail');
      return ()=>show(detail,repeatedNames(data.communities).has(detail.name));
    }
    async function run(task,{write=false,preview=false,retry=false}={}){
      if(dialog.hasAttribute('aria-busy'))return;
      if(!eligible())return dialog.close();
      checkId++;
      close.disabled=write;content.inert=true;dialog.setAttribute('aria-busy','true');
      notify(write?'Saving…':'Checking…');
      let render;
      try{
        render=await task();
      }catch(error){
        render=()=>{
          const message=error.status?error.message:'Couldn’t confirm the result. Check your connection and try again.';
          if(error.status===401)page('Communities');
          else if(preview&&[400,404].includes(error.status))enter();
          else if([403,404,409].includes(error.status)||(!retry&&error.status!==400))page('Communities',all());
          notify(message,true);
        };
      }finally{
        close.disabled=false;content.inert=false;dialog.removeAttribute('aria-busy');
      }
      if(!dialog.open)return;
      if(!eligible())return dialog.close();
      render();
    }
    function refresh(id){return run(()=>load(id));}
    function save(request,id,message){
      return run(async()=>{
        const result=await request();
        const render=await load(result.communityId||id);
        return ()=>{render();notify(message);};
      },{write:true});
    }

    function list({communities,canCreate}){
      active=null;
      const rows=group('community-stack'),duplicates=repeatedNames(communities);rows.id='communities-list';
      for(const community of communities){
        const row=button('',()=>run(async()=>{
          const detail=await scoped(community,'detail');return ()=>show(detail,duplicates.has(detail.name));
        }),'community-choice');
        row.dataset.communityId=community.id;
        const name=el('strong',community.name,'community-name');
        // A short reference distinguishes groups even when their names,
        // purposes and the member's roles are identical.
        const label=group('community-line',name,badge(community.role));
        row.append(label,el('span',community.purpose,'community-purpose'));
        if(duplicates.has(community.name))row.append(el('span',ref(community.id),'community-ref'));
        rows.append(row);
      }
      if(!communities.length)rows.append(note('You have no active communities. Enter a code from an organizer to review an invitation.'));
      const options=actions(button('Enter invitation',enter,'primary'));
      if(canCreate)options.append(button('Create community',create));
      page('Communities',rows,options,group('community-section',
        group('community-line',el('h3','Previous memberships'),button('Past work',loadPast))));
      listed=listState({communities,canCreate});
    }
    function loadPast(){
      return run(async()=>{
        const {groups}=await post('retained/list');
        return ()=>pastList(groups);
      });
    }
    const ended=item=>'Ended '+new Date(item.endedAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})+
      ' · '+ref(item.membershipId);
    const mapCount=count=>count+(count===1?' map':' maps');
    function pastList(groups){
      active=null;
      const rows=group('community-stack');rows.id='past-memberships';
      for(const item of groups){
        const open=button('',()=>run(async()=>{
          const work=await post('retained/open',{membershipId:item.membershipId});
          return ()=>pastWork(work);
        }),'community-choice');
        open.append(group('community-line',el('strong',item.name,'community-name'),badge(mapCount(item.mapCount))),
          el('span',ended(item),'community-purpose'));
        rows.append(open);
      }
      page('Past work',actions(all()),note(groups.length?
        'Your saved work stays here until you delete it. Only you can read it. Rejoining starts a separate membership.':
        'You have no saved work from previous memberships.'),rows);
      past={state:JSON.stringify(groups)};
    }
    // Render only the server’s text projection. Never import past work into
    // the current workspace, routes, drafts, or account download.
    function pastMap(map,index){
      const frames={status:'Status Quo',action:'Transformative Action',goal:'Goal State',philosophy:'Philosophy'};
      const body=group('community-stack'),toggle=button('',()=>expand(body.hidden),'community-choice');
      body.id='past-map-'+index;toggle.setAttribute('aria-controls',body.id);
      const action=el('span','','community-ref');
      const definition=findQuestionnaire(map.questionnaireVersion);
      const kind=map.status?(map.status==='draft'?'Questionnaire draft':'Submitted questionnaire'):'Map';
      const label=definition?kind+' · '+questionnaireTitle(definition):kind;
      toggle.append(el('strong',map.name,'community-name'),group('community-line',el('span',label,'community-purpose'),action));
      function expand(open){
        toggle.setAttribute('aria-expanded',String(open));body.hidden=!open;
        action.textContent=open?'Hide':'Show';
      }
      expand(index===0);
      for(const [key,label] of Object.entries(frames)){
        const nodes=map.nodes.filter(node=>node.frame===key);
        if(!nodes.length)continue;
        const section=group('community-panel',el('h3',label));
        for(const node of nodes){
          const row=group('community-row',el('strong',node.title));
          if(node.depth){
            row.style.marginInlineStart=Math.min(node.depth,4)*.65+'rem';
            row.setAttribute('aria-label','Level '+(node.depth+1));row.setAttribute('role','group');
          }
          if(node.rating)row.append(actions(badge((definition?.ratingLabels??RATING_LABELS)[node.rating])));
          if(node.deletedSource===true)row.append(note('Copied from '+DELETED_SOURCE_NAME+'.'));
          if(node.summary)row.append(note(node.summary));
          if(node.details)row.append(note(node.details));
          section.append(row);
        }
        body.append(section);
      }
      if(map.notes?.length)body.append(group('community-panel',el('h3','Connection notes'),...map.notes.map(note)));
      if(!map.nodes.length&&!map.notes?.length)body.append(note('There’s no saved text for this map.'));
      return group('community-stack',toggle,body);
    }
    function pastWork(work){
      const {membershipId,revision,maps,definitions=[]}=work;
      const summary=label=>group('community-stack',group('community-line',nameOf(work),badge(label)),note(ended(work)));
      const items=group('community-stack');items.id='past-work';
      maps.forEach((map,i)=>items.append(pastMap(map,i)));
      if(definitions.length){
        const section=group('community-panel',el('h3','Definitions'));
        for(const item of definitions)section.append(group('community-row',el('strong',item.title),note(item.body)));
        items.append(section);
      }
      const remove=button('Delete past work',()=>{
        const scroll=dialog.scrollTop;
        const cancel=button('Cancel',()=>{show();dialog.scrollTop=scroll;remove.focus();});
        const confirm=button('Delete permanently',()=>run(async()=>{
          await post('retained/delete',{membershipId,revision});
          const {groups}=await post('retained/list');
          return ()=>{pastList(groups);notify('Your work from that membership was deleted.');};
        },{write:true}),'community-danger');
        const selected=summary(mapCount(maps.length));
        for(const map of maps.slice(0,2))selected.append(el('strong',map.name));
        if(maps.length>2)selected.append(note('And '+(maps.length-2)+' more.'));
        const effect=note('This permanently deletes your maps, answers, drafts and definitions from this membership. It also erases both sides of your closed conversations, including the other person’s replies. Independent copies and work from other memberships remain. We keep a record of the membership and deletion. You can’t undo this.');
        effect.id='past-delete-effect';confirm.setAttribute('aria-describedby',effect.id);
        page('Delete past work?',selected,effect,actions(cancel,confirm));
        past={membershipId,revision};
      },'danger');
      function show(){
        page('Past work',actions(button('Previous memberships',loadPast,'text-button')),summary('Read only'),items,
          group('community-section',note('Only you can read this work. Closed conversations remain stored but neither person can open them. Deleting this work erases those conversations for both people.'),actions(remove)));
        past={membershipId,revision};
      }
      show();
    }
    function field(id,label,max,kind='text'){
      const input=el(kind==='textarea'?'textarea':'input'),caption=el('label',label);
      if(kind==='textarea')input.rows=3;else input.type=kind;
      input.id='community-'+id;input.required=true;input.maxLength=max;input.autocomplete='off';
      input.oninput=()=>input.setCustomValidity('');
      caption.htmlFor=input.id;
      return {input,host:group('community-field',caption,input)};
    }
    function form(heading,intro,fields,submit,action,cancel=()=>refresh()){
      const form=el('form'),save=button(submit,null,'primary');save.type='submit';
      form.autocomplete='off';
      form.append(...fields.map(field=>field.host),actions(button('Cancel',cancel),save));
      form.onsubmit=event=>{
        event.preventDefault();
        for(const {input} of fields){
          if(!input.value.trim()){input.setCustomValidity('Please fill in this field.');input.reportValidity();return;}
        }
        action(...fields.map(field=>field.input.value.trim()));
      };
      page(heading,...intro,form);fields[0].input.focus();
    }
    function create(){
      let last;
      form('Create community',[note('You’ll be the owner. Invited people can see the name and purpose before they join.'),
        note('A site admin can inspect shared content for safety, even across a block. This review excludes private maps, drafts and conversations.')],
        [field('name','Community name',100),field('purpose','What is this community for?',300,'textarea')],'Create community',(name,purpose)=>{
          if(last?.name!==name||last.purpose!==purpose)last={name,purpose,requestId:crypto.randomUUID()};
          run(async()=>{
            const {communityId}=await post('create',last);
            const render=await load(communityId);
            return ()=>{render();notify('Community created.');};
          },{write:true,retry:true});
        });
    }
    function enter(){
      const code=field('code','Invitation code',64);
      code.input.spellcheck=false;code.input.autocapitalize='characters';
      form('Enter invitation',[note('Use the account with the email address your organizer invited. You can review the invitation before joining.')],
        [code],'Review invitation',value=>run(async()=>{
          const invitation=await post('preview',{code:value});return ()=>preview(invitation,value);
        },{preview:true,retry:true}));
    }
    function preview(invitation,code){
      const view=group('community-panel',nameOf(invitation),note(invitation.purpose),
        note('Invited by '+invitation.inviterName+'\n'+expires(invitation.expiresAt)));
      view.id='community-preview';
      const respond=command=>save(()=>post(command,{code,invitationId:invitation.invitationId}),null,
        command==='join'?'You joined the community.':'Invitation declined.');
      page('Review invitation',view,
        note('Joining shares none of your maps. The owner can see your display name on the member list.'),
        note('Current and future members can see and copy shared work. A site admin can inspect shared content for safety, even across a block. Private maps, drafts and conversations stay out of this review.'),
        note('Leaving ends sharing and closes conversations for both people. Your own work stays under Past work until you delete it. That also erases both sides of your closed conversations. Independent copies remain.'),
        note('We record when you join or decline. Close to decide later.'),
        actions(button('Decline',()=>respond('decline')),button('Join',()=>respond('join'),'primary')));
    }
    function invite(community){
      const email=field('email','Recipient’s email address',254,'email');
      email.input.spellcheck=false;email.input.autocapitalize='none';
      form('Invite member',[nameOf(community),note('Only an account verified with this address can join. Send the single-use code privately. It expires in seven days. Harmonious won’t send email.'),
        note('We keep an invitation record after the code expires. It includes a protected fingerprint of the address and code.'),
        note('A block prevents use of a code. After unblocking, send a new invitation.'),
        note(community.role==='owner'?'A new code replaces any pending invitation here for this address.':'A new code replaces your previous invitation here for this address.')],
        [email],'Create invitation',address=>run(async()=>{
          const result=await scoped(community,'invite',{email:address});
          return ()=>issued(community,result);
        },{write:true}),()=>refresh(community.id));
    }
    function issued(community,invitation){
      const fieldCode=field('code','Invitation code',64,'textarea'),code=fieldCode.input;
      code.readOnly=true;code.required=false;code.rows=2;code.spellcheck=false;
      code.value=invitation.code.replace(/[ -]/g,'').match(/.{1,4}/g).join(' ');
      const copy=button('Copy code',async()=>{
        try{
          await navigator.clipboard.writeText(code.value);
          if(code.isConnected)notify('Code copied.');
        }catch{
          if(!code.isConnected)return;
          notify('Select Copy to copy the highlighted code.');code.focus();code.select();
        }
      });
      page('Invitation ready',nameOf(community),
        note('Copy this code now. It’s only shown once. Send it privately to the person you invited.'),
        fieldCode.host,note('Invitation '+ref(invitation.id)+'\n'+expires(invitation.expiresAt)),
        note('Ask them to sign in, open Communities in their account menu and choose Enter invitation.'),
        actions(copy,button('Done',()=>refresh(community.id),'primary')));
    }

    // Keep all consequential changes one explicit confirmation away from
    // their menu buttons. Cancel restores focus to the originating row.
    function decision(community,label,subject,effect,command,params,message,destructive=false){
      const tone=destructive?'danger':'';
      return button(label,event=>{
        const opener=event.currentTarget,prior=[...content.children],scroll=dialog.scrollTop;
        const cancel=button('Cancel',()=>{
          page('Communities',...prior);dialog.scrollTop=scroll;opener.focus();
        });
        const confirm=button(label,()=>save(()=>scoped(community,command,params),
          command==='leave'||command==='archive'?null:community.id,message),destructive?'community-danger':'primary');
        const cancelsOffer=community.transfer&&['role','remove','leave'].includes(command);
        const explanation=note(effect+(cancelsOffer?(command==='leave'?' Your ownership offer will end too.':' Any offer of ownership to this member will also end.'):''));
        explanation.id='community-effect';confirm.id='community-confirm';
        confirm.setAttribute('aria-describedby',explanation.id);
        const context=group('community-panel',nameOf(community),note(ref(community.id)));
        if(subject)context.append(el('strong',subject));
        page(label+'?',context,explanation,actions(cancel,confirm));
      },tone);
    }
    function ownership(community){
      const {transfer}=community,params={transferId:transfer.id};
      const panel=group('community-panel',el('h3','Ownership offer'));
      if(transfer.incoming){
        panel.append(note(transfer.fromName+' has offered you ownership. You’ll manage invitations, roles and membership. This won’t give you access to anyone’s private maps.'),
          actions(decision(community,'Decline offer',transfer.fromName,'The current owner will stay in charge. You’ll keep your role.',
            'decline-transfer',params,'Offer declined.'),
          decision(community,'Accept ownership',transfer.fromName,'You’ll be the sole owner. You must transfer ownership or archive the community before leaving. The previous owner will become a member and their pending invitations will be revoked.',
            'accept-transfer',params,'You’re now the owner.')));
      }else{
        panel.append(note('Waiting for '+transfer.toName+' to accept. You’re still the owner.'),
          actions(decision(community,'Cancel offer',transfer.toName,'They’ll no longer be able to accept. You’ll stay the owner.',
            'cancel-transfer',params,'Offer cancelled.')));
      }
      return panel;
    }
    function invitations(community){
      const owner=community.role==='owner';
      const panel=group('community-section',group('community-line',el('h3',owner?'Invitations':'Your invitations'),
        button('Invite member',()=>invite(community),'primary')));
      for(const invitation of community.invitations){
        const label='Invitation '+ref(invitation.id);
        const body=group('community-stack',el('strong',label),note('By '+invitation.issuerName+'\n'+expires(invitation.expiresAt)));
        const revoke=decision(community,'Revoke',label+' · '+invitation.issuerName,
          'This code will stop working immediately. You can create a new invitation later.',
          'revoke',{invitationId:invitation.id},'Invitation revoked.',true);
        const row=group('community-line community-row',body,revoke);row.dataset.invitationId=invitation.id;
        row.setAttribute('role','group');row.setAttribute('aria-label',label);panel.append(row);
      }
      if(!community.invitations.length)panel.append(note('No pending invitations.'));
      return panel;
    }
    function roster(community){
      const panel=group('community-section',el('h3','Members')),duplicates=repeatedNames(community.members);
      for(const member of community.members){
        const targetId=member.membershipId,self=targetId===community.membershipId;
        const target={targetId,targetRevision:member.permissionRevision};
        const subject=duplicates.has(member.name)?member.name+' · '+ref(targetId):member.name;
        const label=el('strong',member.name,'member-name');
        const who=group('community-line',label,badge(member.role));
        if(self||duplicates.has(member.name))who.append(el('span',self?'You':ref(targetId),'community-ref'));
        const row=group('community-row',who);row.dataset.memberId=targetId;
        row.setAttribute('role','group');row.setAttribute('aria-label',subject);
        if(!self){
          const choices=actions();
          if(member.role==='facilitator'){
            choices.append(decision(community,'Make member',subject,
              'They’ll stay in the community. They’ll lose invitation privileges and all their pending invitations will be revoked.',
              'role',{...target,role:'member'},'Facilitator access removed.'));
          }else{
            choices.append(decision(community,'Make facilitator',subject,
              'They’ll be able to invite members and revoke their own invitations. They won’t be able to manage roles or see private work.',
              'role',{...target,role:'facilitator'},'Facilitator access granted.'));
          }
          if(!community.transfer)choices.append(decision(community,'Offer ownership',subject,
            'You’ll stay the owner until they accept. Then they’ll be the sole owner, you’ll become a member and your pending invitations will be revoked. A block between you cancels a pending offer.',
            'offer',target,'Ownership offered.'));
          choices.append(decision(community,'Remove',subject,
            'They’ll lose access and their pending invitations will be revoked. Their shared maps will disappear. Neither person can reopen their conversations. They can read or delete their own Past work. Deletion erases both sides of those conversations. Independent copies remain. A new invitation starts a fresh membership.',
            'remove',target,'Member removed.',true));
          row.append(choices);
        }
        panel.append(row);
      }
      return panel;
    }
    function show(community,duplicate){
      active=community;
      const detail=group('community-stack');detail.id='community-detail';
      const summary=group('community-panel',group('community-line',all(),badge(community.role)),
        nameOf(community),note(community.purpose));
      if(duplicate)summary.append(el('span',ref(community.id),'community-ref'));
      detail.append(summary);
      if(community.transfer)detail.append(ownership(community));
      if(community.role==='owner'||community.role==='facilitator')detail.append(invitations(community));
      const bottom=group('community-section');
      if(community.role==='owner'){
        detail.append(roster(community));
        bottom.append(note('Transfer ownership before leaving. Archiving closes the community for everyone.'),
          actions(decision(community,'Archive community','',
            'Everyone will lose access. All invitations and ownership offers will be revoked, all shares withdrawn and conversations closed. Each person can read or delete their own Past work. Deleting it erases both sides of their closed conversations. Independent copies remain. You can’t undo this.',
            'archive',{},'Community archived.',true)));
      }else{
        bottom.append(note('Your personal maps stay separate. You can leave at any time.'),
          actions(decision(community,'Leave community','',
            'You’ll lose access. Your shared maps will disappear and pending invitations will be revoked. Neither person can reopen your conversations. Your work stays under Past work until you delete it. That erases both sides of those conversations. Independent copies remain. Rejoining requires a new invitation and starts a fresh membership.',
            'leave',{},'You left the community.',true)));
      }
      detail.append(bottom);
      page('Communities',detail);
    }
    refresh();
  }
  return {session,sync};
}
