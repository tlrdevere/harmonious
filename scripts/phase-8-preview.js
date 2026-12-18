// Each reload creates new local maps. Run the real search with its default
// settings so the evidence links lead to the original, fictional answers.
async function showConsensusExample(c){
  const workspace={schemaVersion:6,participants:[],maps:[],ideas:[],endorsements:[],comparisons:[],comparisonThreads:[],argumentNodes:[],argumentEdges:[],discussions:[],definitions:[]};
  const viewer=createOwnedMap(workspace,{name:'My worldview',personName:'You'});
  viewer.visibility='private';
  const owners=new Map();
  function share(personName,version,name,values){
    const map=createOwnedMap(workspace,{name,personName,ownerId:owners.get(personName)});
    owners.set(personName,map.ownerId);
    map.visibility='private';
    map.nodes=map.nodes.map(node=>({...node,summary:'',details:''}));
    map.questionnaire={version,status:'draft',answers:{}};
    const answers={};
    values.forEach((rating,i)=>{if(rating!=null)answers[i+1]={rating,note:''};});
    submitQuestionnaire(map,answers);
    map.visibility='shared';
    synchronizeIdeas(workspace,map);
  }
  // Two groups disagree about access to local decisions. Casey skipped
  // that statement and matches both groups on the other three.
  for(const [name,access] of [['Alex',2],['Blair',2],['Casey',null],['Devon',4],['Ellis',4]]){
    share(name,LOCAL_VERSION,'Local participation',[access,5,4,4]);
  }
  // The second questionnaire illustrates the effect of the 90% threshold.
  const pilot=[2,5,2,4,1,5,4,2,3,4];
  share('Alex',PILOT_VERSION,'U.S. issues',pilot);
  share('Blair',PILOT_VERSION,'U.S. issues',pilot);
  share('Devon',PILOT_VERSION,'U.S. issues',[...pilot.slice(0,9),5]);
  c.workspace=validateWorkspace(workspace);
  c.participation.actorId=viewer.ownerId;
  await c.initialize();
  c.library.openDiscovery('list');
  c.message('Fictional example. Reload to start over.');
  await c.consensus.open('discovery');
  document.querySelector('#consensus-dialog header small').textContent='Fictional maps';
  document.getElementById('consensus-run').click();
}
showConsensusExample(workspaceController);
