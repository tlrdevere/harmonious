// Inspect shared material in the Safety dialog only. Do not open it in the
// member's workspace or give a source URL a navigation target.
export function moderationButton({el,button,actions,run,request,page,content,status,manage}){
  const pageSize=25;
  function list(query='',offset=0,returnId=null){
    const form=el('form'),label=el('label','Search by map or owner name');
    const search=el('input','','safety-inspect-search');
    search.type='search';search.maxLength=100;search.value=query;label.htmlFor=search.id;
    const submit=el('button','Search','safety-inspect-submit');submit.type='submit';
    form.className='safety-evidence';form.setAttribute('role','search');form.setAttribute('aria-label','Shared maps');
    form.append(label,search,submit);
    form.onsubmit=event=>{event.preventDefault();list(search.value.trim());};
    page('Shared maps',button('Back to Safety',manage),
      el('p','This read-only admin view includes all shared maps, even when a block is in place.'),form);
    run(()=>request('shared',{query,offset}),({items,more})=>{
      status.textContent=items.length?'Page '+(offset/pageSize+1)+' · '+items.length+' shared '+(items.length===1?'map':'maps'):
        offset?'No more shared maps.':query?'No shared maps match your search.':'No maps are shared.';
      for(const map of items){
        const row=el('article');row.className='safety-evidence safety-shared-map';
        const inspect=button('Inspect',()=>read(map.id,query,offset));
        inspect.className='safety-inspect-map';
        inspect.setAttribute('aria-label','Inspect '+map.name+' by '+map.owner.name);
        row.append(el('h3',map.name),actions(el('p','By '+map.owner.name),inspect));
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
    run(()=>request('inspect',{mapId}),({name,owner,nodes})=>{
      const heading=el('section','','safety-map-heading');
      heading.append(el('h3',name),el('p','By '+owner.name+' · Read only'));
      page('Shared map',button('Back to results',()=>list(query,offset,mapId),'safety-inspect-back'),heading);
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
  return button('Inspect shared maps',()=>list(),'safety-inspect');
}
