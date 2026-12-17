// Inspect shared material in the Safety dialog only. Do not open it in the
// member's workspace or give a source URL a navigation target.
export function moderationButton({el,button,actions,run,request,page,content,status,manage,community=false}){
  const pageSize=25;
  const spaceName=(name,id)=>name+' #'+id.slice(0,8).toUpperCase();
  const dialog=content.closest('dialog');
  const closeReview=()=>{if(document.hidden)dialog.close();};
  const stop=()=>{
    document.removeEventListener('visibilitychange',closeReview);
    dialog.removeAttribute('data-community-review');
  };
  const backToSafety=()=>{stop();manage();};
  let space=null,previous;
  function list(query='',offset=0,returnId=null){
    const choosing=community&&!space;
    const form=el('form'),label=el('label',choosing?'Search by community name':'Search by map or owner name');
    const search=el('input','','safety-inspect-search');
    search.type='search';search.maxLength=100;search.value=query;label.htmlFor=search.id;
    const submit=el('button','Search','safety-inspect-submit');submit.type='submit';
    form.className='safety-evidence';form.setAttribute('role','search');form.setAttribute('aria-label',choosing?'Communities':'Shared maps');
    form.append(label,search,submit);
    form.onsubmit=event=>{event.preventDefault();list(search.value.trim());};
    const back=space?button('Back to communities',()=>{
      const id=space.id;space=null;list(previous.query,previous.offset,id);
    }):button('Back to Safety',backToSafety);
    page(choosing?'Community review':'Shared maps',back,
      el('p',choosing?'Choose a community to review its shared maps. This read-only view works across blocks. Reviews are logged.':
        space?'Only current shares appear here. Opening a map records your review.':
        'This read-only admin view includes all shared maps, even when a block is in place.'),form);
    const params=space?{query,offset,communityId:space.id}:{query,offset};
    run(()=>request(choosing?'list':'shared',params),({items,more,name})=>{
      if(space)content.insertBefore(el('h3',spaceName(name,space.id)),form);
      const what=choosing?(items.length===1?'community':'communities'):(items.length===1?'shared map':'shared maps');
      status.textContent=items.length?'Page '+(offset/pageSize+1)+' · '+items.length+' '+what:
        offset?'No more results.':query?'No matches.':choosing?'No communities have shared maps to review.':'No maps are shared.';
      for(const map of items){
        const row=el('article');row.className='safety-evidence safety-shared-map';
        const inspect=choosing?button('View shared maps',()=>{
          space=map;previous={query,offset};list();
        }):button('Inspect',()=>read(map.id,query,offset));
        inspect.className='safety-inspect-map';
        if(choosing){
          const ref=spaceName(map.name,map.id);
          inspect.setAttribute('aria-label','View shared maps in '+ref);
          row.append(el('h3',ref),actions(inspect));
        }else{
          inspect.setAttribute('aria-label','Inspect '+map.name+' by '+map.owner.name);
          row.append(el('h3',map.name),actions(el('p','By '+map.owner.name),inspect));
        }
        content.append(row);
        // The request helper releases inert after this callback returns.
        if(map.id===returnId)queueMicrotask(()=>{
          if(inspect.isConnected){inspect.focus({preventScroll:true});inspect.scrollIntoView({block:'center'});}
        });
      }
      const nav=actions();
      if(offset)nav.append(button('Previous page',()=>list(query,offset-pageSize),'safety-inspect-previous'));
      if(more)nav.append(button('Next page',()=>list(query,offset+pageSize),'safety-inspect-next'));
      if(nav.childElementCount)content.append(nav);
    });
  }
  function read(mapId,query,offset){
    const back=button('Back to results',()=>list(query,offset,mapId),'safety-inspect-back');
    // Clear the prior results before checking the map. A rejected inspection
    // must not leave withdrawn map names or content on the screen.
    if(space)page('Shared map',back);
    run(()=>request('inspect',space?{communityId:space.id,mapId}:{mapId}),({name,owner,nodes,communityName})=>{
      const heading=el('section','','safety-map-heading');
      if(space)heading.append(el('small',spaceName(communityName,space.id)));
      heading.append(el('h3',name),el('p','By '+owner.name+' · Read only'));
      page('Shared map',back,heading);
      const fragment=document.createDocumentFragment();
      for(const node of nodes){
        const card=el('article');card.className='safety-evidence safety-inspect-node';
        card.append(el('h3',node.title));
        for(const text of [node.summary,node.details])if(text)card.append(el('p',text));
        if(node.sourceTitle||node.sourceUrl)card.append(el('small',[node.sourceTitle,node.sourceUrl].filter(Boolean).join(' · ')));
        fragment.append(card);
      }
      content.append(fragment);
    });
  }
  return community?button('Inspect community maps',()=>{
    dialog.setAttribute('data-community-review','');
    dialog.addEventListener('close',stop,{once:true});
    document.addEventListener('visibilitychange',closeReview);
    list();
  },'safety-inspect-community'):button('Inspect shared maps',()=>list(),'safety-inspect');
}
