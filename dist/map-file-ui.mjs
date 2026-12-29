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
*/
import {prepareMapFile,importMapFile,MAP_FILE_MAX_BYTES} from './map-file.mjs';
import {createGuestTransfer} from './guest-transfer.mjs';

// These dialogs only handle one personal map. Workspace backups have their
// own importer, with different identity and sharing semantics.
function fileDialog(title,primary,host=document.body){
  const dialog=document.createElement('dialog');
  dialog.className='account-settings-dialog map-file-dialog';
  dialog.setAttribute('aria-labelledby','map-file-title');
  dialog.innerHTML=`<h2 id="map-file-title" tabindex="-1" autofocus></h2>
    <p class="map-file-help"></p>
    <section class="map-file-preview" hidden aria-live="polite">
      <h3></h3><p></p><ul></ul>
    </section>
    <p class="map-file-status" role="status"></p>
    <div class="dialog-actions">
      <button type="button" class="map-file-cancel">Cancel</button>
      <button type="button" class="primary" id="map-file-confirm" disabled></button>
    </div>`;
  const get=selector=>dialog.querySelector(selector);
  get('h2').textContent=title;
  const confirm=get('#map-file-confirm'),cancel=get('.map-file-cancel');
  confirm.textContent=primary;
  cancel.onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  host.append(dialog);
  return {dialog,confirm,cancel,help:get('.map-file-help'),status:get('[role=status]'),preview:get('section')};
}

function describe(preview,map,summary){
  preview.querySelector('h3').textContent=map.name;
  preview.querySelector('p').textContent=summary.questionnaire||'No questionnaire';
  const count=(n,label)=>n+' '+label+(n===1?'':'s');
  const items=[count(summary.answers,'answer'),count(summary.floating,'independent node'),count(summary.links,'connection')];
  preview.querySelector('ul').replaceChildren(...items.map(text=>{
    const item=document.createElement('li');item.textContent=text;return item;
  }));
  preview.hidden=false;
}

export function offerMapFile(map,ownerId){
  const {dialog,confirm,help,status,preview}=fileDialog('Export map file','Download map file');
  help.textContent='Use this file to reopen your map in Harmonious. Anyone with the file can read your answers, notes, confidence ratings and sources.';
  try{
    const {text,summary}=prepareMapFile(map,ownerId);
    describe(preview,map,summary);
    status.textContent='Sharing, conversations and priority marks stay out of the file.';
    confirm.disabled=false;
    confirm.onclick=()=>{
      const link=document.createElement('a');
      const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
      link.href=url;link.download='harmonious-map.json';
      dialog.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      dialog.close();
    };
  }catch(error){
    status.textContent=error.message;
    confirm.hidden=true;
  }
  dialog.showModal();
}

export function openMapImport(account,{onGuest,file}={}){
  const actor=account.actor,guest=!!onGuest,c=account.controller;
  const current=()=>!account.community&&!account.facilitator?.context&&!account.spaces?.leaving&&
    !c.guest&&!account.pendingGuest&&(guest?!account.actor&&!account.verifying:
      c.ready&&actor?.id&&actor.id===account.actor?.id);
  if(!current())return;
  const label=guest?'Open temporary map':'Save private copy';
  const {dialog,confirm,cancel,help,status,preview}=fileDialog('Import map file',label,
    guest?document.getElementById('account-gate'):document.body);
  help.textContent='Choose a Harmonious map file (.json, up to 2 MB). You can review it here before opening it.';
  const input=document.createElement('input');
  input.type='file';input.id='map-file-input';input.accept='.json,application/json';
  input.setAttribute('aria-label','Choose a Harmonious map file');
  help.after(input);
  let opened,transfer,saving=false,selection=0;
  async function read(source){
    const token=++selection;
    opened=transfer=null;confirm.disabled=true;preview.hidden=true;status.textContent='';
    if(!source)return;
    try{
      if(source.size>MAP_FILE_MAX_BYTES)throw Error('Choose a map file no larger than 2 MB.');
      status.textContent='Checking your file…';
      let text;
      try{text=new TextDecoder('utf-8',{fatal:true}).decode(await source.arrayBuffer());}
      catch{throw Error('Choose a readable UTF-8 map file.');}
      if(token!==selection||!dialog.open)return;
      if(!current())throw Error('The workspace changed. Close this window and reopen the file.');
      const parsed=importMapFile(text);
      // Prepare IDs once per confirmed destination. A retry reuses this
      // transfer even if the response to the first write never arrived.
      if(!guest)transfer=createGuestTransfer(parsed.map,actor);
      describe(preview,parsed.map,parsed.summary);
      status.textContent=guest?'This copy stays in this tab. Export or save it before closing or reloading.':
        'Save a new private map for '+actor.name+'? Your other maps will stay as they are.';
      opened=parsed;
      confirm.disabled=false;
    }catch(error){
      if(token===selection&&dialog.open){
        status.textContent=error.message;
        input.value='';
      }
    }
  }
  input.onchange=()=>read(input.files[0]);
  dialog.oncancel=event=>{if(saving)event.preventDefault();};
  confirm.onclick=async()=>{
    if(!opened||saving||confirm.disabled)return;
    if(!current()){
      status.textContent='The workspace changed. Close this window and reopen the file.';
      confirm.disabled=true;return;
    }
    if(guest){
      dialog.close();
      onGuest(opened);
      return;
    }
    if(c.editor.hasDraft()||c.comparisonDirty||c.discussion?.dirty||c.argument?.dirty){
      status.textContent='Finish your current edits before importing a map.';return;
    }
    saving=true;input.disabled=confirm.disabled=cancel.disabled=true;
    status.textContent='Saving your private copy…';
    try{
      await transfer.save(account);
    }catch(error){
      saving=false;cancel.disabled=confirm.disabled=false;
      status.textContent=error.message;
      confirm.textContent='Retry save';
      return;
    }
    dialog.close();
    if(current()){
      c.library.openMap(transfer.mapId);
      c.message('Your private copy is in My maps.');
    }
  };
  dialog.showModal();
  if(file)read(file);
}
