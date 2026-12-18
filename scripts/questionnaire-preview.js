// This disposable workspace is only embedded in the local questionnaire preview.
const previewRoute=new URLSearchParams(location.hash.slice(1));
const previewWorkspace={schemaVersion:6,participants:[],maps:[],ideas:[],endorsements:[],comparisons:[],comparisonThreads:[],argumentNodes:[],argumentEdges:[],discussions:[],definitions:[]};
const previewStarter=createOwnedMap(previewWorkspace,{name:'My worldview',personName:'You'});
previewStarter.visibility='private';
for(const [name,personName,ratings] of [
  ['Sample map A','Example participant A',{2:3,4:5,5:4,6:5,9:2,10:4,11:4}],
  ['Sample map B','Example participant B',{1:4,4:2,5:3,6:4,9:5,10:4,11:3}]
]){
  const sample=createOwnedMap(previewWorkspace,{name,personName});
  sample.visibility='private';
  // These examples represent existing pilot responses. They must still
  // render when a later release closes the pilot to new participants.
  sample.nodes=sample.nodes.map(node=>({...node,summary:'',details:''}));
  sample.questionnaire={version:PILOT_VERSION,status:'draft',answers:{}};
  const answers=Object.fromEntries(Object.entries(ratings).map(([id,rating])=>[id,{rating,note:''}]));
  submitQuestionnaire(sample,answers);
  sample.visibility='shared';
  synchronizeIdeas(previewWorkspace,sample);
}
workspaceController.workspace=validateWorkspace(previewWorkspace);
workspaceController.participation.actorId=previewStarter.ownerId;
workspaceController.initialize().then(()=>{
  if(previewRoute.get('browse')==='compass')workspaceController.library.openDiscovery('compass');
  else workspaceController.library.openMap(previewStarter.id);
  workspaceController.message('Local preview with two fictional sample maps. Use Save workspace file to keep your edits.');
});
