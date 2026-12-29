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
import {offerMapFile} from './map-file-ui.mjs';
import {roots} from './data.mjs';
import {RELATION_TYPES} from './model.mjs';
import {outlineMap} from './outline-projection.mjs';
import {questionnaireDefinition,questionnaireTitle} from './questionnaire-catalog.mjs';
import {explainQuestionnaireScore,questionnaireAnswers,questionnaireRatingLabel} from './questionnaire-model.mjs';

function element(tag,text,className){
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  if(className)el.className=className;
  return el;
}

// Use the map, never the visible rows. A filter, a fold or the current Canvas
// position must not drop part of a branch from the downloaded outline.
function outline(map,includeNotes){
  const {version,status}=map.questionnaire||{};
  const definition=version&&questionnaireDefinition(version);
  const answers=questionnaireAnswers(map);
  const nodes=[...map.nodes,...(map.philosophyNodes||[])];
  const article=element('article',null,'guest-outline');
  const text=[];
  function line(parent,tag,value,style,indent=''){
    parent.append(element(tag,value,style));
    text.push(indent+value.replaceAll('\n','\n'+indent));
  }
  line(article,'p','Harmonious · Worldview outline','eyebrow');
  line(article,'h3',map.name||'My worldview');
  if(definition){
    line(article,'p',questionnaireTitle(definition)+(status==='draft'?' · Draft':''));
    if(status==='draft'){
      // A draft has answers but no answer nodes yet. Project them for this
      // preview only, preserving the version and the unsubmitted draft.
      nodes.push({id:'philosophy',parent:null,title:'Philosophy'});
      for(const item of definition.items){
        const answer=answers[item.id];
        if(answer)nodes.push({id:'draft-'+item.id,parent:item.frame,title:item.statement,
          questionnaireItem:item.id,questionnaireRating:answer.rating,details:answer.note});
      }
    }else{
      const score=explainQuestionnaireScore(answers,version);
      if(score?.plottable){
        const axis=({value,count,items})=>Number(value.toFixed(1))+' ('+count+'/'+items.length+' rated)';
        line(article,'p','Compass estimate · Economic '+axis(score.axes.x)+' · Social '+axis(score.axes.y),'guest-outline-score');
      }
    }
  }

  const tree=outlineMap({id:map.id,nodes},{roots:[...roots,'philosophy']});
  const numbers=new Map();
  for(const {id,depth,node,parentId,frameId} of tree.allRows){
    // Number every row once. Parent references retain exact hierarchy even
    // when indentation stops growing on a narrow page.
    const number=numbers.size+1;
    numbers.set(id,number);
    const row=element('div',null,depth?'guest-outline-idea':'guest-outline-frame');
    if(!depth)row.dataset.frame=frameId;
    const indent='  '.repeat(Math.min(depth,4));
    row.style.setProperty('--indent',Math.min(depth,4));
    text.push('');
    line(row,depth?'strong':'h4',number+'. '+node.title,null,indent);
    const info=[];
    if(depth>1)info.push('Under '+numbers.get(parentId));
    let label;
    if(node.questionnaireItem!==undefined){
      label=questionnaireRatingLabel(node.questionnaireRating,version);
      info.push(node.questionnaireRating==null?label:node.questionnaireRating+'/5 · '+label);
    }
    if(node.confidence!=null)info.push('Confidence '+node.confidence+'%');
    if(info.length)line(row,'p',info.join(' · '),'guest-outline-info',indent);
    if(node.summary&&node.summary!==label)line(row,'p',node.summary,null,indent);
    if(includeNotes){
      if(node.details)line(row,'p',node.details,'guest-outline-note',indent);
      const source=[node.sourceTitle,node.sourceUrl].filter(Boolean).join(' · ');
      if(source)line(row,'p','Source · '+source,'guest-outline-note',indent);
    }
    article.append(row);
  }
  let first=true;
  for(const edge of map.relations||[]){
    if(!numbers.has(edge.from)||!numbers.has(edge.to))continue;
    if(first){text.push('');line(article,'h4','Connections');first=false;}
    const label=RELATION_TYPES[edge.type].label.toLowerCase();
    line(article,'p',numbers.get(edge.from)+' '+label+' '+numbers.get(edge.to));
    if(includeNotes&&edge.note)line(article,'p',edge.note,'guest-outline-note','  ');
  }
  return {article,text:text.join('\n')+'\n'};
}

export function openGuestExport(map){
  const dialog=document.createElement('dialog');
  dialog.id='guest-export';
  dialog.setAttribute('aria-labelledby','guest-export-title');
  dialog.setAttribute('aria-describedby','guest-export-help');
  dialog.innerHTML=`
    <header>
      <h2 id="guest-export-title" tabindex="-1" autofocus>Export outline</h2>
      <button type="button" id="guest-export-close" aria-label="Close">×</button>
    </header>
    <p id="guest-export-help">Anyone with this file can read it. To save a PDF, choose that option in your browser’s print dialog.</p>
    <label><input id="guest-export-notes" type="checkbox"> Include notes and sources</label>
    <div class="guest-export-actions">
      <button type="button" id="guest-export-download" class="primary">Download text</button>
      <button type="button" id="guest-export-print">Print or save PDF</button>
    </div>
    <div class="map-file-option">
      <p>Want to edit this map again? The map file includes all notes and sources.</p>
      <button type="button" id="guest-map-file">Export map file</button>
    </div>`;
  dialog.querySelector('#guest-map-file').onclick=()=>offerMapFile(map,map.ownerId);
  const notes=dialog.querySelector('#guest-export-notes');
  let preview=outline(map,false);
  dialog.append(preview.article);
  notes.onchange=()=>{
    const next=outline(map,notes.checked);
    preview.article.replaceWith(next.article);
    preview=next;
  };
  dialog.querySelector('#guest-export-download').onclick=()=>{
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([preview.text],{type:'text/plain;charset=utf-8'}));
    link.download='harmonious-outline.txt';
    dialog.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
  dialog.querySelector('#guest-export-print').onclick=()=>window.print();
  dialog.querySelector('#guest-export-close').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
