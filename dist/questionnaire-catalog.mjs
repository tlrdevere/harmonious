// Issued definitions are part of the application. A saved map references
// exactly one version. New wording or scoring requires a new definition.
export const PILOT_VERSION='us-pilot-v1';
export const RATING_LABELS=Object.freeze({1:'Strongly disagree',2:'Disagree',3:'Neither agree nor disagree',4:'Agree',5:'Strongly agree'});

export const PILOT_ITEMS=Object.freeze([
  [1,"status","Economy and work","Hourly workers at large companies can turn down a last-minute shift change without losing future shifts."],
  [2,"goal","Economy and work","Hourly workers at large companies can turn down a last-minute shift change without losing future shifts."],
  [3,"status","Public services","In the U.S., most people who work full time can get the health care they need."],
  [4,"action","Public services","We should use local taxes to make city buses free to ride."],
  [5,"goal","Rights and justice","Police can keep license plate camera records for a month without a judge’s approval, even for cars unrelated to an investigation."],
  [6,"philosophy","Rights and justice","Consenting adults have a right to make private choices without government interference, even when most people disapprove."],
  [7,"status","Democracy and power","When most voters and major campaign donors want different policies, Congress usually sides with the donors."],
  [8,"philosophy","Democracy and power","An elected representative should vote according to their own judgment even when most voters in their district disagree."],
  [9,"goal","Environment and energy","Private investors own the utilities that supply electricity."],
  [10,"action","Environment and energy","We should allow peaceful demonstrations about energy projects on public sidewalks without a police permit."],
  [11,"action","Economy and work","We should use taxes on high incomes to fund payments to households with low incomes."],
  [12,"philosophy","International affairs","People’s willingness to help depends more on shared identity than on how urgently help is needed."],
  [13,"action","Economy and work","We should adjust the state minimum wage each year to keep pace with the cost of living."],
  [14,"philosophy","Economy and work","Equal contributions deserve equal pay even when one worker has more bargaining power."],
  [15,"goal","Economy and work","A full-time wage covers basic living costs in the community where the worker lives."],
  [16,"goal","Public services","Patients with the same medical need can pay extra for an earlier appointment."],
  [17,"philosophy","Public services","Fairness in education requires spending more on students who face greater barriers to learning."],
  [18,"action","Public services","Making city buses free to ride would encourage people to drive less."],
  [19,"status","Rights and justice","In the U.S., defendants who can afford more legal help usually get better outcomes than those facing similar evidence on the same charge."],
  [20,"action","Rights and justice","We should use supervised community service in place of short jail terms for first-time, nonviolent property offenses."],
  [21,"philosophy","Rights and justice","People have a right to privacy about their movements even when each trip takes place in public."],
  [22,"goal","Democracy and power","Residents decide by direct vote how to spend five percent of their city’s budget."],
  [23,"action","Democracy and power","We should require eligible citizens to cast a ballot in national elections, with the option to submit it blank."],
  [24,"status","Democracy and power","Residents of my city or county can influence budget decisions before officials finalize them."],
  [25,"status","Environment and energy","The air where I live is cleaner than it was five years ago."],
  [26,"philosophy","Environment and energy","Those who contribute most to pollution have the greatest duty to pay for reducing it."],
  [27,"goal","Environment and energy","Nuclear power supplies a larger share of U.S. electricity than it does today."],
  [28,"status","International affairs","U.S. allies have substantial influence over the foreign policy decisions the U.S. makes today."],
  [29,"goal","International affairs","The U.S. offers permanent refuge to people who would face persecution if they returned to their home country."],
  [30,"action","International affairs","We should offer to mediate when two governments in a dispute stop speaking to each other."]
].map(([id,frame,topic,statement])=>Object.freeze({id,frame,topic,statement,core:id<=12})));

// Agreement moves in the positive direction for +1 and the negative for −1.
// Keep the scoring identity independent of the questionnaire's identity.
function axis(negative,positive,pairs){
  return Object.freeze({negative,positive,minimum:2,
    items:Object.freeze(pairs.map(([id,direction])=>Object.freeze({id,direction})))});
}
const pilotScoring=Object.freeze({
  version:'us-compass-v1',formula:'signed-mean-v1',neutral:3,multiplier:5,
  axes:Object.freeze({
    x:axis('Economic left','Economic right',[[4,-1],[9,1],[11,-1]]),
    y:axis('Libertarian','Authoritarian',[[5,1],[6,-1],[10,-1]])
  })
});

// Register only reviewed definitions. A map-only version uses scoring:null.
// Keep earlier versions here after retiring them from the start menu.
const definitions=[
  Object.freeze({id:'us-pilot',version:PILOT_VERSION,title:'U.S. worldview questionnaire',
    items:PILOT_ITEMS,ratingLabels:RATING_LABELS,scoring:pilotScoring})
];
const byVersion=new Map();
for(const definition of definitions){
  const {version,items,scoring}=definition;
  const ids=new Set(items.map(item=>item.id));
  if(!version||byVersion.has(version)||!items.length||ids.size!==items.length)
    throw Error('Invalid questionnaire catalog entry.');
  if(scoring){
    const used=new Set();
    for(const axis of [scoring.axes.x,scoring.axes.y]){
      if(!Number.isInteger(axis.minimum)||axis.minimum<1||axis.minimum>axis.items.length)
        throw Error('Invalid questionnaire scoring coverage.');
      for(const {id,direction} of axis.items){
        if(!ids.has(id)||used.has(id)||![1,-1].includes(direction))
          throw Error('Invalid questionnaire scoring item.');
        used.add(id);
      }
    }
  }
  byVersion.set(version,definition);
}

export function findQuestionnaire(version){
  return byVersion.get(version)??null;
}

export function questionnaireDefinition(version){
  const definition=findQuestionnaire(version);
  if(!definition)throw Error('Unknown worldview questionnaire version.');
  return definition;
}
