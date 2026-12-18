import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtemp,mkdir,readFile,writeFile,copyFile,rm} from 'node:fs/promises';
import {approveProposal,applyReview,checkReleases} from '../scripts/review-questionnaire.mjs';
import {createProposal,inspectProposal,proposalDigest} from '../scripts/questionnaire-publication.mjs';
import {originalQuestionnaires,LOCAL_VERSION,PILOT_VERSION} from '../dist/questionnaire-catalog.mjs';
import {scoreQuestionnaire,explainQuestionnaireScore} from '../dist/questionnaire-model.mjs';

const ratings={4:{rating:5},5:{rating:2},6:{rating:1},9:{rating:4},10:{rating:2},11:{rating:2}};
assert.equal(explainQuestionnaireScore(ratings,LOCAL_VERSION),null);
const exact=explainQuestionnaireScore(ratings,PILOT_VERSION);
assert(exact.complete&&exact.plottable);
for(const a of ['x','y']){
  const sum=exact.axes[a].items.reduce((total,item)=>total+item.contribution,0);
  assert(Math.abs(sum-exact[a])<1e-10);
}
const partial=explainQuestionnaireScore({4:{rating:3},5:{note:'A note only'}},PILOT_VERSION);
assert(!partial.complete&&!partial.plottable);
assert.equal(partial.axes.x.count,1);
assert.equal(partial.axes.x.items[0].contribution,0);
assert.equal(partial.axes.y.items[0].contribution,null);

const pilot=originalQuestionnaires[0];
const change={action:'publish',id:pilot.id,title:'A fictional revision',description:'For a test only.',author:'Test author',
  items:pilot.items.map(item=>({...item,direction:({4:'right',5:'up',6:'down',9:'right',10:'down',11:'left'})[item.id]||'none'}))};
// The test creates a fresh release history. It remains independent of the
// number of real signed reviews in the checkout.
const baseline={definitions:originalQuestionnaires,active:originalQuestionnaires.map(d=>d.version)};
const proposal=await createProposal(change,baseline);
const {previous,definition}=await inspectProposal(proposal,baseline);
assert.equal(previous,pilot);
assert.equal(definition.version,'us-pilot-v2');
assert.notEqual(definition.scoring.version,pilot.scoring.version);
assert.deepEqual(definition.ratingLabels,pilot.ratingLabels);
for(const patch of [{id:'unsafe/slug'},{author:''},{ratingLabels:{1:'Change'}},{version:PILOT_VERSION},
  {items:[change.items[2],change.items[2]]},{items:[{...change.items[2],frame:'extra'}]},
  {items:[change.items[3]]},{items:[change.items[2],{...change.items[2],id:99}]}])
  await assert.rejects(createProposal({...change,...patch}));
await assert.rejects(inspectProposal({...proposal,feedback:'private'}));
await assert.rejects(inspectProposal({...proposal,base:'stale'}),/stale/);

const folder=await mkdtemp(join(tmpdir(),'harmonious-review-'));
const path=file=>join(folder,file);
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
try{
  for(const dir of ['scripts','dist','supabase/migrations'])await mkdir(path(dir),{recursive:true});
  for(const file of ['questionnaire-model.mjs','questionnaire-catalog.mjs','data.mjs'])
    await copyFile('dist/'+file,path('dist/'+file));
  await writeFile(path('scripts/questionnaire-reviewers.json'),JSON.stringify({'test-admin':publicKey.export({type:'spki',format:'pem'})}));
  await writeFile(path('scripts/questionnaire-reviews.json'),'[]');
  const modulePath=path('dist/questionnaire-releases.mjs');
  await writeFile(modulePath,'// Generated from the signed questionnaire review history. Keep previous versions.\nexport const reviewedReleases=[];\n');
  const when={folder,now:new Date('2027-02-01T00:00:00Z')};
  const digest=await proposalDigest(proposal);
  await assert.rejects(approveProposal(proposal,digest,'outsider',privateKey,when),/administrator/);
  await assert.rejects(approveProposal(proposal,digest,'test-admin',generateKeyPairSync('ed25519').privateKey,when),/signing key/);
  await assert.rejects(approveProposal(proposal,'unchecked','test-admin',privateKey,when),/fingerprint/);
  const stale=await createProposal({action:'retire',author:'Test author',version:PILOT_VERSION},baseline);
  const staleReview=await approveProposal(stale,await proposalDigest(stale),'test-admin',privateKey,when);
  const signed=await approveProposal(proposal,digest,'test-admin',privateKey,when);
  await assert.rejects(applyReview({...signed,answers:ratings},folder),/Unexpected/);
  const forged=structuredClone(signed);
  forged.record.proposal.change.title='Altered after approval';
  await assert.rejects(applyReview(forged,folder),/signature/);
  await applyReview(signed,folder);
  await assert.rejects(applyReview(staleReview,folder),/stale/);
  await assert.rejects(applyReview(signed,folder),/stale/);
  const first=await checkReleases(folder);
  const retirement={...stale,base:await proposalDigest(first.state)};
  const retire=await approveProposal(retirement,await proposalDigest(retirement),'test-admin',privateKey,
    {folder,now:new Date('2027-02-01T00:00:01Z')});
  const migration=await applyReview(retire,folder);
  const {state,reviews}=await checkReleases(folder);
  assert.deepEqual(state.active,[LOCAL_VERSION,definition.version]);
  assert.equal(reviews[1].record.reviewer,'test-admin');
  assert.equal(reviews[1].record.proposal.change.author,'Test author');
  const sql=await readFile(path('supabase/migrations/'+migration),'utf8');
  assert.equal(sql.split(PILOT_VERSION).length,2); // Known to readers, closed to starts.
  const q=await import(pathToFileURL(path('dist/questionnaire-model.mjs')).href);
  assert.throws(()=>q.startQuestionnaire({},PILOT_VERSION),/closed/);
  assert.deepEqual(q.scoreQuestionnaire(ratings,PILOT_VERSION),scoreQuestionnaire(ratings,PILOT_VERSION));
  assert.notEqual(q.scoreQuestionnaire(ratings,definition.version).x,exact.x);
  await writeFile(modulePath,(await readFile(modulePath,'utf8')).replace('A fictional revision','Changed'));
  await assert.rejects(checkReleases(folder),/differs/);
}finally{await rm(folder,{recursive:true,force:true});}
console.log('Questionnaire review, signatures, stale approvals, versioned keys, retirement and historical scoring passed.');
