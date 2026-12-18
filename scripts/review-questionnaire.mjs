// Offline, release-based publication. No server path accepts proposals or keys.
// The trusted administrator public keys live in a separately reviewed file.
import {createPublicKey,createPrivateKey,sign,verify} from 'node:crypto';
import {readFile,writeFile,readdir,rename,unlink,mkdir,open} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {originalQuestionnaires} from '../dist/questionnaire-catalog.mjs';
import {canonical,inspectProposal,proposalDigest} from './questionnaire-publication.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const registry='scripts/questionnaire-reviewers.json',history='scripts/questionnaire-reviews.json';
const generated='dist/questionnaire-releases.mjs';
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const payload=record=>Buffer.from('Harmonious questionnaire release v1\n'+canonical(record));
const initial=()=>({definitions:[...originalQuestionnaires],active:originalQuestionnaires.map(d=>d.version)});
// These two versions predate the review log. Do not edit them in place.
const originalDigest='2e4b73f9b0cf89cdb4cd00a9a0c87b685b64a75a45e96f8ecd3bd99631556827';
const render=releases=>'// Generated from the signed questionnaire review history. Keep previous versions.\n'+
  'export const reviewedReleases='+JSON.stringify(releases).replaceAll('<','\\u003c')+';\n';

function administrator(reviewers,reviewer){
  if(typeof reviewer!=='string'||!Object.hasOwn(reviewers,reviewer)||!/^[a-z][a-z0-9-]{0,63}$/.test(reviewer))
    throw Error('Only a registered site administrator can approve a release.');
  const pem=reviewers[reviewer];
  if(typeof pem!=='string'||!pem.startsWith('-----BEGIN PUBLIC KEY-----'))throw Error('Expected a public key.');
  const key=createPublicKey(pem);
  if(key.asymmetricKeyType!=='ed25519')throw Error('An Ed25519 administrator key is required.');
  return key;
}
function migration(release,state){
  // IDs come from normalized catalog slugs, never directly from a file name.
  const fn=(name,versions)=>{
    if(!versions.every(v=>/^[a-z][a-z0-9-]*-v[1-9][0-9]*$/.test(v)))throw Error('Invalid release ID.');
    const check=versions.length?"coalesce(p_version in ("+versions.map(v=>"'"+v+"'").join(',')+"),false)":'false';
    return 'create or replace function public.harmonious_questionnaire_'+name+'(p_version text)\n'+
      " returns boolean language sql immutable security invoker set search_path='' as $$\n select "+check+'\n$$;\n';
  };
  return '-- Questionnaire review '+release+'. Existing maps keep their versions.\n'+
    fn('known',state.definitions.map(d=>d.version))+fn('offered',state.active);
}

async function accept(review,state,reviewers){
  // Only the signed record and signature belong in the public history.
  if(Object.keys(review).sort().join(',')!=='record,signature'||
     Object.keys(review.record).sort().join(',')!=='digest,proposal,reviewedAt,reviewer')
    throw Error('Unexpected questionnaire review fields.');
  const {record,signature}=review;
  const {reviewer,proposal,reviewedAt,digest}=record;
  if(typeof signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(signature)||
      !verify(null,payload(record),administrator(reviewers,reviewer),Buffer.from(signature,'base64')))
    throw Error('Invalid site administrator signature.');
  const {definition,previous}=await inspectProposal(proposal,state);
  const release=definition?{definition}:{retire:previous.version};
  if(digest!==await proposalDigest(release)||new Date(reviewedAt).toISOString()!==reviewedAt)
    throw Error('The approved definition or review time changed.');
  if(definition){
    state.definitions.push(definition);
    state.active.push(definition.version);
  }else state.active=state.active.filter(v=>v!==previous.version);
  return {release,sql:migration(digest,state),file:reviewedAt.replace(/\D/g,'').slice(0,14)+'_questionnaire_release.sql'};
}
export async function checkReleases(folder=root){
  if(await proposalDigest(initial())!==originalDigest)
    throw Error('The original questionnaire definitions changed. Publish a new version.');
  const reviewers=await json(join(folder,registry)),reviews=await json(join(folder,history));
  for(const name of Object.keys(reviewers))administrator(reviewers,name);
  const state=initial(),releases=[],files=[];
  for(const review of reviews){
    const {release,sql,file}=await accept(review,state,reviewers);
    if(file<=(files.at(-1)||'20261218010000_questionnaire_versions.sql')||
        await readFile(join(folder,'supabase/migrations',file),'utf8')!==sql)
      throw Error('Database rules differ from the signed questionnaire history.');
    releases.push(release);
    files.push(file);
  }
  if(await readFile(join(folder,generated),'utf8')!==render(releases))
    throw Error('Questionnaire catalog differs from the signed release history.');
  const migrations=await readdir(join(folder,'supabase/migrations'));
  if(migrations.some(file=>file.endsWith('_questionnaire_release.sql')&&!files.includes(file)))
    throw Error('Missing a signed questionnaire review.');
  return {state,releases,reviews,reviewers};
}

export async function approveProposal(proposal,expected,reviewer,key,{folder=root,now=new Date()}={}){
  const {state,reviewers}=await checkReleases(folder);
  const publicKey=administrator(reviewers,reviewer);
  if(expected!==await proposalDigest(proposal))throw Error('Check the proposal fingerprint against the editor before approving.');
  const {definition,previous}=await inspectProposal(proposal,state);
  const digest=await proposalDigest(definition?{definition}:{retire:previous.version});
  const record={proposal,reviewer,reviewedAt:now.toISOString(),digest};
  if(key.type!=='private'||!publicKey.equals(createPublicKey(key)))throw Error('Use the registered administrator’s signing key.');
  return {record,signature:sign(null,payload(record),key).toString('base64')};
}

export async function applyReview(review,folder=root){
  // Serialize applies and re-read the head inside the lock. The signed proposal
  // can advance exactly one catalog and cannot replace an earlier definition.
  await mkdir(join(folder,'build'),{recursive:true});
  const path=join(folder,'build/questionnaire-release.lock');
  const lock=await open(path,'wx');
  try{
    const {state,releases,reviews,reviewers}=await checkReleases(folder);
    const {release,file,sql}=await accept(review,state,reviewers);
    const migrations=join(folder,'supabase/migrations');
    if((await readdir(migrations)).some(name=>name.endsWith('.sql')&&name.slice(0,14)>=file.slice(0,14)))
      throw Error('Choose a review time after the last migration and sign again.');
    const updates=[[history,JSON.stringify([...reviews,review],null,2)+'\n'],[generated,render([...releases,release])]];
    // Complete temporary writes before exposing any new entry. Both builds
    // check all three files and refuse an interrupted or inconsistent change.
    for(const [target,body] of updates)await writeFile(join(folder,target+'.new'),body,{flag:'wx'});
    await writeFile(join(migrations,file),sql,{flag:'wx'});
    for(const [target] of updates)await rename(join(folder,target+'.new'),join(folder,target));
    await checkReleases(folder);
    return file;
  }finally{await lock.close();await unlink(path);}
}
async function main([command,file,expected,reviewer,keyPath,out]){
  if(command==='check'){await checkReleases();return;}
  if(command==='inspect'){
    const proposal=await json(file);
    const {previous,definition}=await inspectProposal(proposal);
    console.log(JSON.stringify({author:proposal.change.author,previous,definition,base:proposal.base,fingerprint:await proposalDigest(proposal)},null,2));
    return;
  }
  if(command==='approve'){
    const key=createPrivateKey(await readFile(resolve(keyPath)));
    const signed=await approveProposal(await json(file),expected,reviewer,key);
    await writeFile(out,JSON.stringify(signed,null,2)+'\n',{flag:'wx'});
    return;
  }
  if(command==='apply'){console.log('Prepared '+await applyReview(await json(file)));return;}
  throw Error('Choose check, inspect, approve or apply. See docs/phase-6-authoring.md.');
}
if(import.meta.main)main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
