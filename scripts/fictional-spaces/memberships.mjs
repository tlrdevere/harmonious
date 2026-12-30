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
import * as civic from './civic-forum.mjs';
import * as oak from './oak-street.mjs';
import {seedWorld} from './seed.mjs';

// A roster entry represents one membership. Look up the actor by ID even
// when several spaces have members with the same name or roster position.
export function memberships(worlds,actorId){
  const matches=[];
  for(const [world,{actors}] of worlds.entries()){
    const index=actors.findIndex(actor=>actor.id===actorId);
    if(index!==-1)matches.push({world,index});
  }
  return matches;
}

export function createPractice(){
  const sam={actorId:crypto.randomUUID(),name:'Sam Rivera'};
  function join({title,topics=[],members,prompts},map,question){
    // Sam is first in the switcher. Preserve every original conversation.
    const conversations=prompts.map(p=>({...p,from:p.from+1,to:p.to+1}));
    conversations.push({from:1,to:0,...question});
    const seeded=seedWorld([{...sam,...map},...members],conversations);
    return {title,topics:structuredClone(topics),...seeded};
  }
  const forum=join(civic,{
    ratings:{3:2,5:3,6:4,7:2,9:2,10:4,11:4,16:2},
    notes:{
      3:'I could get an appointment the day I called. My coworker had to wait three months for a specialist who took our insurance.',
      7:'When voters pay close attention, I think they usually win. I’d expect campaign donors to have more influence on bills that get little coverage.',
      11:'I’d pay a higher rate on the part of my income above a generous threshold if it helped households cover rent between jobs.',
      16:'I’d worry about clinics keeping slots open for people who can afford an extra fee.'
    }
  },{
    item:7,
    ask:'How would you count bills that never reach a vote because campaign donors oppose them? Voters might never hear about those bills.'
  });
  const street=join(oak,{
    ratings:{1:2,2:4,3:2,4:2,5:3,6:4,7:2,8:4,9:2,10:4,11:4,13:4,15:5,18:3,20:4,21:4,22:5,24:2},
    notes:{
      4:'I’d cap bus fares at the cost of two rides a day. People making several transfers would save money and the city could still collect some revenue.',
      18:'I already ride every day. I’d like to know how many people who currently drive would try the bus if fares went away.',
      22:'I’d like our block to be able to vote on safer crossings near the bus stop.',
      24:'By the time I saw the notice for the budget hearing, the council had already chosen which projects to consider.'
    }
  },{
    item:4,
    ask:'Would you still cap bus fares at two rides a day if the first two fares were enough to keep someone from getting to work?'
  });
  return {worlds:[forum,street],world:0,index:0};
}
