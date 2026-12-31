import {moderationButton} from './moderation-ui.mjs';
// Safety controls are account-only. They never become part of map state,
// comparison history, local files or workspace downloads.
export function installMemberSafety(account,menu){
  const c=account.controller;
  const el=(tag,text='',id='')=>{
    const node=document.createElement(tag);node.textContent=text;if(id)node.id=id;return node;
  };
  const button=(text,fn,id='')=>{
    const node=el('button',text,id);node.type='button';node.onclick=fn;return node;
  };
  const trigger=button('Safety',()=>open(),'member-safety');
  trigger.setAttribute('aria-haspopup','dialog');trigger.hidden=true;menu.prepend(trigger);
  let settings,communities=false;
  function session(info){
    settings=info.safety;trigger.hidden=!settings;communities=info.communities===true&&!info.testSpaces;
  }
  function add(host,target,source){
    if(!settings||account.facilitator?.context||!account.actor)return;
    const node=target.kind==='node';
    const record=source||(node?c.workspace.maps.find(m=>m.id===target.mapId):c.workspace.discussions.find(r=>r.id===target.id));
    if(!record||(node?record.visibility!=='shared'||record.unavailable:record.status!=='active'))return;
    const id=node?record.ownerId:record.authorId;
    if(!id||id===account.actor.id)return;
    const person=c.workspace.participants.find(p=>p.id===id);
    if(!person)return;
    const label=account.community?'Block member…':'Report or block';
    const action=button(label,()=>{
      const current=c.workspace.participants.find(p=>p.id===id);
      if(current&&id!==account.actor?.id)open(current,target);
    });
    action.className='member-safety-action text-button';
    action.setAttribute('aria-label',label+' · '+(node?'Node':'Message')+' by '+person.name);
    action.setAttribute('aria-haspopup','dialog');
    host.append(action);
  }
  function open(member=null,target=null){
    if(!c.ready||!account.actor||account.facilitator?.context||!settings||document.getElementById('member-safety-dialog'))return;
    const actorId=account.actor.id,epoch=account.facilitator?.epoch,community=account.community;
    const dialog=el('dialog','','member-safety-dialog'),header=el('header'),title=el('h2','','safety-title');
    const close=button('Close',()=>dialog.close(),'safety-close'),content=el('div','','safety-content');
    const status=el('p','','safety-status');
    dialog.className='account-settings-dialog';dialog.setAttribute('aria-labelledby',title.id);
    title.textContent=member?'Report or block':'Safety';
    title.tabIndex=-1;title.autofocus=true;status.tabIndex=-1;status.setAttribute('role','status');
    header.setAttribute('role','presentation');
    header.append(title,close);dialog.append(header,status,content);document.body.append(dialog);
    let busy=false,submitted=false;
    // A long name or enlarged text can fill a short viewport. Only pin
    // compact headers and reserve their space for keyboard scrolling.
    const resize=new ResizeObserver(()=>{
      const pinned=header.offsetHeight<dialog.clientHeight/3;
      header.style.position=pinned?'sticky':'static';
      dialog.style.scrollPaddingTop=(pinned?header.offsetHeight+8:8)+'px';
    });
    resize.observe(header);resize.observe(dialog);
    dialog.onclose=()=>{resize.disconnect();dialog.remove();};
    dialog.oncancel=event=>{if(close.disabled)event.preventDefault();};
    dialog.showModal();
    const current=()=>dialog.open&&c.ready&&account.actor?.id===actorId&&account.facilitator?.epoch===epoch&&!account.facilitator?.context&&account.community===community;
    const clean=()=>!account.saving&&!account.loading&&!account.blocked&&!c.workspaceDirty&&!c.editor.hasDraft()&&!c.comparisonDirty&&!c.discussion?.dirty&&!c.argument?.dirty&&!c.library.definitions?.dirty&&!c.questionnaire?.session?.dirty;
    function page(heading,...children){
      title.textContent=heading;content.replaceChildren(...children);status.textContent='';
      title.focus({preventScroll:true});dialog.scrollTop=0;
    }
    function notify(text){status.textContent=text;status.focus();dialog.scrollTop=0;}
    function actions(...controls){const group=el('div');group.className='safety-actions';group.append(...controls);return group;}
    function primary(text,fn,id){const b=button(text,fn,id);b.className='primary';return b;}
    const request=(command,input={})=>account.request('/api/safety/'+command,{actorId,...input});
    async function run(task,update,mutating=false){
      if(busy||!current())return;
      busy=true;close.disabled=mutating;dialog.setAttribute('aria-busy','true');content.inert=true;
      status.textContent=mutating?'Saving…':'Checking…';
      try{
        const result=await task();
        if(current())update(result);
      }catch(error){
        if(current())notify(error.status?error.message:'Could not confirm the result. Check your connection and try again.');
      }finally{
        busy=false;close.disabled=false;content.inert=false;dialog.removeAttribute('aria-busy');
        if(dialog.open&&!current())dialog.close();
      }
    }
    function blockButton(person){
      return button('Block…',event=>confirmBlock(person,true,event.currentTarget),'safety-block');
    }
    function choices(){
      const item=target.kind==='node'?'node':'message';
      page('Report or block',el('h3',member.name),
        el('p','A report flags this '+item+' for the Harmonious admin because of a concern such as harassment or exposed private information.'),
        el('p',settings.reporting?'You’ll see what the admin would receive. If the report is about the admin, you’ll be asked separately before sending it to them.':'Reporting is off. You can preview a report, but no one will receive it.'),
        el('p','Blocking stops contact across all maps. You can block someone without making a report.'),
        actions(button(settings.reporting?'Report':'Prepare report',()=>compose(),'safety-report'),blockButton(member)));
    }
    function confirmBlock(person,blocked,opener){
      // Keep the previous screen, including a member search or unsent
      // report, so cancelling returns keyboard users to their exact place.
      const previous=title.textContent,controls=[...content.children];
      const back=()=>{if(!opener)return dialog.close();page(previous,...controls);opener.focus();};
      const label=blocked?'Block':'Unblock';
      const confirm=primary(label,()=>{
        if(!clean())return notify('Finish or cancel your current edit and wait for it to save before changing this setting.');
        // In a community the selected ID belongs to a membership. Resolve
        // it only on the server, with the caller's current permissions.
        const change=()=>community?account.request('/api/communities/contacts/block',{
          actorId:account.spaces.operator,communityId:community.id,...account.spaces.scope,targetId:person.id
        }):request('block',{targetId:person.id,blocked});
        run(change,result=>{
          if(result.blocked!==blocked)return notify('Check Safety to confirm this change.');
          // Discard cached routes and stale conversation panels only after
          // the server acknowledges the block and the editor is clean.
          if(!clean())return notify('Setting saved. Finish your edit, then reload to refresh your maps.');
          if(community)account.spaces.clearPositions();
          history.replaceState(null,'',location.pathname+location.search+'#'+(community?'space='+community.id+'&':'')+'library=maps');
          location.reload();
        },true);
      },blocked?'safety-confirm-block':'safety-confirm-unblock');
      confirm.setAttribute('aria-describedby','safety-title safety-effect safety-exceptions');
      if(community){
        page('Block '+person.name+' everywhere?',
          el('p','You’ll stop seeing each other’s maps, conversations and alerts in '+community.name+' and across Harmonious. You won’t be able to use invitations from each other.','safety-effect'),
          el('p','Independent copies stay on your maps. Facilitation between you ends. A site admin can still review shared content for safety.','safety-exceptions'),
          el('p','To unblock someone, open Safety in your personal workspace.'),
          actions(button('Cancel',back),confirm));
        return;
      }
      const exceptions=['Copies and downloads stay available. Any facilitation between you will end.'];
      if(communities)exceptions.push('The block applies in every community. Invitations and ownership offers between you will stop working.');
      if(settings.moderation)exceptions.push('The admin can still read shared maps for moderation.');
      if(settings.reporting)exceptions.push('The admin can still review submitted reports.');
      page(label+' '+person.name+'?',
        el('p',blocked?'You’ll stop seeing each other’s maps, conversations and alerts. Neither of you can start a comparison, reply or co-sign with the other.':'You may see each other’s shared maps and earlier conversations again. If either person still has a block in place, it remains in effect.','safety-effect'),
        el('p',blocked?exceptions.join(' '):'Earlier alerts won’t return as unread. Facilitator access needs fresh permission.'+
          (communities?' You’ll need new invitations and ownership offers.':''),'safety-exceptions'),
        el('p',blocked&&settings.reporting&&!submitted?'If you want to report an item, do that before blocking. Your map library will reopen.':'Your map library will reopen.'),actions(button('Cancel',back),confirm));
    }
    function compose(previous={}){
      const reason=el('select','','safety-reason'),note=el('textarea','','safety-note');
      const prompt=el('option','Choose a reason');prompt.value='';reason.append(prompt);
      for(const label of ['Harassment','Threats','Private information','Spam','Other'])reason.append(el('option',label));
      reason.value=previous.reason||'';note.value=previous.note||'';note.maxLength=500;note.rows=3;
      const why=el('label','Reason');why.htmlFor=reason.id;reason.required=true;
      const error=el('p','Choose a reason first.','safety-reason-error');error.hidden=true;
      reason.onchange=()=>{
        if(reason.value){error.hidden=true;reason.removeAttribute('aria-invalid');reason.removeAttribute('aria-describedby');}
      };
      const details=el('label','Additional context (optional, 500 characters)');details.htmlFor=note.id;
      const review=primary('Preview report',()=>{
        if(!reason.value){
          error.hidden=false;reason.setAttribute('aria-invalid','true');reason.setAttribute('aria-describedby',error.id);
          reason.focus();return;
        }
        const input={target,reason:reason.value,note:note.value};
        run(()=>request('preview',input),data=>{
          if(data.evidence?.author?.id!==member.id)return notify('This item changed. Refresh your maps.');
          preview(input,data);
        });
      },'safety-preview');
      page('Prepare report',el('p','Leave out unnecessary private details. Harmonious uses your note to prepare the preview. '+(settings.reporting?'Only submit when you’re ready for review.':'Submitting reports is currently off.')),
        why,error,reason,details,note,actions(button('Back',choices),review));
    }
    function evidenceCard(evidence,preview=false){
      const card=el('article','',preview?'safety-evidence':'');card.className='safety-evidence';
      card.append(el('small',evidence.target.kind==='node'?'Map node':'Conversation entry'),
        el('h3',evidence.title),el('p','By '+evidence.author.name));
      if(evidence.text)card.append(el('blockquote',evidence.text));
      card.append(el('strong',evidence.reason),el('p','Reported by '+evidence.reporter.name));
      if(evidence.note)card.append(el('p',evidence.note));
      const ids=el('details');ids.append(el('summary','Included identifiers'));
      ids.append(el('p','Reporter ID '+evidence.reporter.id),el('p','Author ID '+evidence.author.id));
      if(evidence.target.kind==='node')ids.append(el('p','Map ID '+evidence.target.mapId),el('p','Node ID '+evidence.target.nodeId));
      else ids.append(el('p','Message ID '+evidence.target.id));
      card.append(ids);return card;
    }
    function preview(input,data){
      const {evidence,proof,enabled,direct}=data;
      const controls=actions(button('Edit',()=>compose(input)));
      const send=()=>run(()=>request('report',{...input,proof,...(direct?{sendToAuthor:true}:{})}),result=>{
          if(!result.submitted)return notify('The report could not be confirmed.');
          submitted=true;
          page('Report sent',el('p','Your report is in the admin’s private inbox. You can also block '+member.name+'.'),actions(blockButton(member)));
          notify('Report submitted.');
        },true);
      const submit=primary(direct?'Send directly to '+evidence.author.name:'Submit report',send,'safety-submit');
      const retention=()=>el('p','Reports leave the inbox after 30 days, when the admin removes them or when either account closes. Expired records can remain stored until the next cleanup. This service is not for emergencies.','safety-retention');
      submit.setAttribute('aria-describedby',direct?'safety-recipient safety-disclosure safety-retention':'safety-recipient safety-retention');
      if(direct){
        const check=primary('Check recipient',()=>{
          page('Send directly to the person you’re reporting?',
            el('strong',evidence.author.name+' is the Harmonious admin and the only recipient.','safety-recipient'),
            el('p','They will see your display name, account ID, the item, your reason and any note. No one else will review it.','safety-disclosure'),
            retention(),el('p','You can close this window or block them without sending anything.'),
            actions(button('Back',()=>preview(input,data)),blockButton(member),submit));
        },'safety-check-recipient');
        check.setAttribute('aria-describedby','safety-recipient');controls.append(check);
      }else if(enabled)controls.append(submit);
      page('Preview report',el(direct?'strong':'p',direct?'You’re reporting the admin. The person you’re reporting would receive this directly, including your identity.':
        enabled?'Only the Harmonious admin will receive this report. It includes both display names and the item and account IDs.':'The admin can’t receive this report. This preview won’t be submitted.','safety-recipient'),
        evidenceCard(evidence,true));
      if(enabled)content.append(retention());
      content.append(controls);
    }
    function memberSearch(){
      // Search only the names and shared maps already visible to this account.
      const section=el('details'),label=el('label','Member name'),search=el('input','','safety-search');
      const count=el('p'),results=el('div','','safety-matches');
      search.setAttribute('aria-controls',results.id);
      count.setAttribute('role','status');label.htmlFor=search.id;search.type='search';search.autocomplete='off';
      section.append(el('summary','Block a member'),label,search,count,results);
      search.oninput=()=>{
        const query=search.value.trim().toLowerCase();
        count.textContent='';results.replaceChildren();
        if(!query)return;
        const visible=community&&new Set(c.workspace.maps.filter(m=>!m.deletedAt&&!m.unavailable&&m.visibility==='shared').map(m=>m.ownerId));
        const people=c.workspace.participants.filter(p=>p.id!==actorId&&(!visible||visible.has(p.id))&&p.name.toLowerCase().includes(query));
        count.textContent=people.length===1?'1 matching member.':people.length?people.length+' matching members.':'No matching members.';
        if(people.length>10)count.textContent='Showing 10 matches. Enter more of the name to narrow the list.';
        for(const person of people.slice(0,10)){
          const shared=c.workspace.maps.find(m=>m.ownerId===person.id&&!m.unavailable&&m.visibility==='shared');
          const info=el('div'),b=button('Block…',()=>confirmBlock(person,true,b));
          const detail=shared?.name||'Account ending in '+person.id.slice(-6);
          info.append(el('strong',person.name),el('p',detail));
          b.setAttribute('aria-label','Block '+person.name+' · '+detail);
          results.append(actions(info,b));
        }
      };
      return section;
    }
    function manage(){
      if(community){
        const search=memberSearch();search.open=true;
        page('Safety',el('h3',community.name),search,
          el('p','Search for someone whose shared map you can see here. You can also block someone from a node or a conversation.'),
          el('p','A block applies across Harmonious. Manage blocked members in Safety in your personal workspace.'));
        return;
      }
      page('Safety',el('h3','Blocked members'));
      run(()=>request('list'),data=>{
        status.textContent='';
        if(!data.blockedMembers.length)content.append(el('p','You haven’t blocked anyone.'));
        for(const person of data.blockedMembers){
          const b=button('Unblock…',()=>confirmBlock(person,false,b));b.className='safety-unblock';
          b.setAttribute('aria-label','Unblock '+person.name);content.append(actions(el('strong',person.name),b));
        }
        content.append(memberSearch(),el('p','Choose Report or block on a shared node or a conversation entry. To silence alerts for just one comparison, use Mute in Activity.'));
        const admin=[];
        if(data.reviewer)admin.push(button('Review reports',()=>queue(),'safety-queue'));
        if(data.inspector){
          const controls={el,button,actions,run,request,page,content,status,manage};
          admin.push(moderationButton(controls));
          if(communities)admin.push(moderationButton({...controls,community:true,
            request:(action,input)=>account.request('/api/communities/moderation/'+action,{actorId,...input})}));
        }
        if(admin.length)content.append(el('h3','Admin'),actions(...admin));
      });
    }
    function queue(after=null,returnId=null){
      page('Review reports',after?button('First page',()=>queue()):button('Back',manage));
      run(()=>request('queue',after?{after}:{}),data=>{
        status.textContent='';
        if(!data.items.length)content.append(el('p',after?'No more reports.':'No reports awaiting review.'));
        for(const item of data.items){
          const card=evidenceCard(item.evidence);
          if(item.direct)card.prepend(el('strong','About you · sent directly with permission'));
          const resolve=button(item.direct?'Acknowledge…':'Resolve…',()=>{
            const confirm=primary(item.direct?'Acknowledge and remove':'Resolve and remove',()=>run(()=>request(item.direct?'acknowledge':'resolve',{id:item.id}),()=>{
              page('Report removed',button('Return to queue',()=>queue(after)));
            },true),'safety-confirm-resolve');
            confirm.setAttribute('aria-describedby','safety-removal');
            page(item.direct?'Acknowledge this report about you?':'Resolve this report?',el('p','This permanently removes the report. It won’t change either account or send a message.','safety-removal'),
              evidenceCard(item.evidence),actions(button('Cancel',()=>queue(after,item.id)),confirm));
          });
          resolve.className='safety-resolve';
          resolve.setAttribute('aria-label',resolve.textContent+' '+item.evidence.reason+' report by '+item.evidence.reporter.name+' about '+item.evidence.author.name);
          card.append(el('p',new Date(item.createdAt).toLocaleString()),resolve);content.append(card);
          if(item.id===returnId)queueMicrotask(()=>{if(current())resolve.focus();});
        }
        if(data.more){
          const {id,createdAt}=data.items.at(-1);
          content.append(button('Next page',()=>queue({id,createdAt})));
        }
      });
    }
    if(community&&member)confirmBlock(member,true);
    else if(member)choices();else manage();
  }
  return {add,session};
}
