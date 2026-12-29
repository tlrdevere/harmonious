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
import {createOwnedMap,synchronizeIdeas} from './adoption.mjs';
import {roots} from './data.mjs';
import {NODE_KINDS,STRUCTURAL_TYPES,RELATION_TYPES} from './model.mjs';
import {validConfidence} from './confidence.mjs';
import {questionnaireDefinition,questionnaireOffered,questionnaireTitle} from './questionnaire-catalog.mjs';
import {questionnaireAnswers,validateQuestionnaireMap} from './questionnaire-model.mjs';
import {validateWorkspace} from './workspace.mjs';

// This is one person's current map, not a snapshot of a workspace. The
// questionnaire version identifies issued questions independently of the
// file version. Only IDs inside the file connect one placement to another.
export const MAP_FILE_MAX_BYTES=2_000_000;
const frames=[...roots,'philosophy'];
const nodeFields=['id','parent','kind','structuralType','title','summary','details','timeScope','sourceTitle','sourceUrl','confidence'];

function check(ok,message='This map file contains invalid or unsupported content.'){
  if(!ok)throw Error(message);
}
function fields(value,names){
  check(value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===names.length&&names.every(name=>Object.hasOwn(value,name)));
}
const text=value=>typeof value==='string'&&value.isWellFormed()&&!value.includes('\0');
function checkSize(value){
  check(typeof value==='string'&&value.length<=MAP_FILE_MAX_BYTES&&new TextEncoder().encode(value).length<=MAP_FILE_MAX_BYTES,
    'Choose a map file no larger than 2 MB.');
}
function checkAnswer(id,rating,note){
  check(Number.isSafeInteger(id)&&(rating===null||Number.isSafeInteger(rating))&&text(note)&&
    note.length<=10000&&(rating!==null||note.trim()),'Each answer needs a question ID and a rating or note of up to 10,000 characters.');
}

function readQuestionnaire(data){
  const draft=data?.status==='draft';
  fields(data,draft?['version','status','answers']:['version','status']);
  check((draft||data.status==='submitted')&&questionnaireOffered(data.version),
    'This questionnaire version or status is unavailable for new maps.');
  const meta={version:data.version,status:data.status};
  if(draft){
    const definition=questionnaireDefinition(meta.version);
    check(Array.isArray(data.answers)&&data.answers.length<=definition.items.length);
    meta.answers={};
    for(const answer of data.answers){
      fields(answer,['questionId','rating','note']);
      const {questionId,rating,note}=answer;
      checkAnswer(questionId,rating,note);
      check(!Object.hasOwn(meta.answers,questionId),'A question appears twice in this draft.');
      meta.answers[questionId]={rating,note};
    }
  }
  return meta;
}

function readNode(row,ids){
  const answer=Object.hasOwn(row,'questionId');
  fields(row,answer?[...nodeFields,'questionId','rating']:nodeFields);
  const {id,parent,kind,structuralType,title,summary,details,timeScope,sourceTitle,sourceUrl,confidence}=row;
  const frame=frames.includes(id);
  check(frame?parent===null&&kind==='frame'&&structuralType===null:
    ids.has(parent)&&text(kind)&&Object.hasOwn(NODE_KINDS,kind)&&text(structuralType)&&Object.hasOwn(STRUCTURAL_TYPES,structuralType),
    'A node has an invalid frame, parent or type.');
  check([title,summary,details,sourceTitle,sourceUrl].every(text)&&title.trim()&&validConfidence(confidence)&&
    ['present','history','likely_future'].includes(timeScope),'Check the wording, confidence and time perspective of each node.');
  if(sourceUrl){
    let url;
    try{url=new URL(sourceUrl);}catch{}
    check(url&&['http:','https:'].includes(url.protocol)&&!url.username&&!url.password,
      'Use a complete HTTP or HTTPS source link without sign-in details.');
  }
  const node={id:ids.get(id),parent:frame?null:ids.get(parent),kind,structuralType,title,summary,details,timeScope,sourceTitle,sourceUrl,confidence};
  if(answer){
    checkAnswer(row.questionId,row.rating,details);
    node.questionnaireItem=row.questionId;
    node.questionnaireRating=row.rating;
  }
  return node;
}

// Never merge an imported object into the live workspace. Preview and guest
// mode both use this isolated private copy. Account saves assign a new owner
// and map through the same confirmed transfer as an ordinary guest map.
export function importMapFile(value){
  checkSize(value);
  let file;
  try{file=JSON.parse(value);}catch{throw Error('Choose a valid Harmonious map file in JSON format.');}
  check(file?.format==='harmonious-map'&&file.fileVersion===1,'This file is not a supported Harmonious map version.');
  fields(file,['format','fileVersion','name','questionnaire','nodes','links']);
  check(text(file.name)&&file.name.trim()===file.name&&file.name.length>0&&file.name.length<=100&&!/[\r\n]/.test(file.name),
    'The map needs a name of 1 to 100 characters.');
  check(Array.isArray(file.nodes)&&file.nodes.length<=2000&&Array.isArray(file.links)&&file.links.length<=2000,
    'A map file can contain up to 2,000 nodes and 2,000 links.');
  const workspace={schemaVersion:6,maps:[],ideas:[],participants:[],endorsements:[],comparisons:[],
    comparisonThreads:[],argumentNodes:[],argumentEdges:[],discussions:[],definitions:[]};
  const map=createOwnedMap(workspace,{name:file.name,personName:'Guest'});
  map.visibility='private';
  if(file.questionnaire!==null)map.questionnaire=readQuestionnaire(file.questionnaire);

  const ids=new Map();
  for(const row of file.nodes){
    const id=row?.id;
    check(text(id)&&(frames.includes(id)||/^n[1-9]\d{0,3}$/.test(id))&&!ids.has(id),'A node ID is missing, invalid or repeated.');
    ids.set(id,frames.includes(id)?id:'node-'+crypto.randomUUID());
  }
  map.nodes=[];
  for(const row of file.nodes){
    const node=readNode(row,ids);
    if(node.id==='philosophy'||node.parent==='philosophy')(map.philosophyNodes??=[]).push(node);
    else map.nodes.push(node);
  }
  const links=new Set();
  for(const link of file.links){
    fields(link,['id','from','to','type','note']);
    const {id,from,to,type,note}=link;
    check(text(id)&&/^l[1-9]\d{0,3}$/.test(id)&&!links.has(id),'A link ID is missing, invalid or repeated.');
    links.add(id);
    check(ids.has(from)&&ids.has(to),'A link points to a missing node.');
    check(text(type)&&Object.hasOwn(RELATION_TYPES,type)&&text(note),'A link has an invalid type or note.');
    map.relations.push({id:'relation-'+crypto.randomUUID(),from:ids.get(from),to:ids.get(to),type,note});
  }
  const meta=map.questionnaire,draft=meta?.status==='draft';
  if(draft)check(map.nodes.every(n=>!n.summary&&!n.details),'A draft cannot contain edited frame descriptions.');
  synchronizeIdeas(workspace,map);
  validateWorkspace(workspace);
  const answers=Object.keys(questionnaireAnswers(map)).length;
  const floating=file.nodes.filter(n=>n.parent!==null&&!Object.hasOwn(n,'questionId')).length;
  const questionnaire=meta?questionnaireTitle(questionnaireDefinition(meta.version))+(draft?' · Draft':''):'';
  return {workspace,map,summary:{answers,floating,links:links.size,questionnaire}};
}

export function prepareMapFile(map,ownerId){
  check(ownerId&&map?.ownerId===ownerId&&map.mapType==='personal'&&!map.unavailable&&!map.deletedAt,
    'Choose one of your own personal maps to export.');
  validateQuestionnaireMap(map);
  // File IDs deliberately cannot identify people or other maps. Refuse a
  // partial export or a copy that would lose its attribution on reopening.
  const all=[...map.nodes,...(map.philosophyNodes||[])];
  const copied=new Set((map.interactionApplications||[]).filter(r=>r.operation==='copy').flatMap(r=>r.nodeIds));
  check(!all.some(n=>n.copiedFrom||n.deletedSource||n.redacted||n.deletedAt||copied.has(n.id)||
    (n.reuseMode!==undefined&&n.reuseMode!=='original')),
    'This map includes copied, linked or adapted ideas. A map file cannot preserve their attribution.');
  const meta=map.questionnaire;
  const questionnaire=meta?{version:meta.version,status:meta.status}:null;
  if(meta?.status==='draft'){
    questionnaire.answers=Object.entries(questionnaireAnswers(map)).map(([id,{rating,note}])=>({questionId:Number(id),rating,note}));
  }
  const ids=new Map(all.map((n,i)=>[n.id,n.parent===null?n.id:'n'+(i+1)]));
  check(ids.size===all.length,'This map has repeated node IDs.');
  const nodes=all.map(n=>{
    const row={id:ids.get(n.id),parent:n.parent===null?null:ids.get(n.parent),kind:n.kind,
      structuralType:n.structuralType??null,title:n.title,summary:n.summary,details:n.details,timeScope:n.timeScope??'present',
      sourceTitle:n.sourceTitle??'',sourceUrl:n.sourceUrl??'',confidence:n.confidence};
    if(n.questionnaireItem!==undefined){
      row.questionId=n.questionnaireItem;
      row.rating=n.questionnaireRating;
    }
    return row;
  });
  const links=map.relations.map((edge,i)=>({id:'l'+(i+1),from:ids.get(edge.from),to:ids.get(edge.to),type:edge.type,note:edge.note??''}));
  const value=JSON.stringify({format:'harmonious-map',fileVersion:1,name:map.name,questionnaire,nodes,links});
  // Never offer a file that this version cannot reopen in full.
  return {text:value,summary:importMapFile(value).summary};
}

export function exportMapFile(map,ownerId){
  return prepareMapFile(map,ownerId).text;
}
