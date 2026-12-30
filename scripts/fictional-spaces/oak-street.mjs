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
// Fictional U.S. pilot responses. Missing question IDs are skipped answers.
export const members = [
  {
    name: "Maya Chen",
    ratings: {1:2,2:5,3:2,4:5,5:1,6:5,7:4,8:3,9:2,10:4,11:4,12:3,13:5,15:5,17:4,18:4,20:5,21:5,22:4,26:5},
    notes: {
      4: "I used to pay four fares a day to get to class and work. I’d rather pay a little more in local taxes so nobody has to choose which trip to skip.",
      18: "My neighbor would take the bus to work if she could bring her kids to day care on the way without paying again.",
      22: "I’d start with one neighborhood project in each district."
    }
  },
  {
    name: "Leo Brooks",
    ratings: {1:2,2:4,3:3,4:1,5:2,6:5,7:4,8:4,9:4,10:4,11:2,12:4,13:3,15:5,18:2,20:5,21:4,22:4,27:4},
    notes: {
      4: "The last bus leaves before my shift ends. If the city has money to spend, I’d use it to run later buses and keep the fare.",
      18: "Free rides might help on a frequent route. Around here the long wait is why I drive."
    }
  },
  {
    name: "Rosa Patel",
    ratings: {1:1,2:5,3:1,4:5,5:4,6:3,7:5,8:2,9:1,10:2,11:5,12:2,14:5,15:5,16:1,17:5,18:5,23:4,24:2},
    notes: {
      10: "A march can block the only accessible path to a station. I’d want the permit to include a plan for that.",
      16: "My place on the waiting list should depend on how sick I am."
    }
  },
  {
    name: "Caleb Hill",
    ratings: {1:4,2:3,3:4,4:2,5:5,6:2,7:3,8:4,9:5,10:2,11:1,12:4,19:3,21:2,26:4,27:5},
    notes: {
      5: "It took two weeks for us to spot a theft at the shop. A month seems reasonable if every search has to be logged.",
      26: "Cleanup costs belong in the price of doing business."
    }
  },
  {
    name: "Jordan Bell",
    ratings: {1:3,2:4,3:2,4:4,5:2,6:4,7:4,8:3,9:3,10:4,11:4,12:2,13:4,18:3,19:4,20:4,21:4,22:5,23:2,24:4},
    notes: {
      4: "Even if driving hardly changes, people who already ride would have a little more money for groceries.",
      22: "Our block got safer crossings after a public vote. I’d like to see what other neighborhoods would pick."
    }
  },
  {
    name: "Imani Wells",
    ratings: {1:2,2:4,3:2,4:2,5:1,6:5,7:5,8:2,9:4,10:5,11:3,12:4,19:5,20:5,21:5,23:1,29:5},
    notes: {
      21: "Seeing me on a sidewalk once is different from keeping a list of every clinic or place of worship I visit.",
      23: "Sitting out an election can itself be a political choice."
    }
  },
  {
    name: "Owen Park",
    ratings: {1:2,2:5,3:3,4:4,5:4,6:4,7:3,8:5,9:2,10:1,11:5,12:3,13:5,17:5,18:4,23:5,24:2,25:4},
    notes: {
      8: "I elect someone to read the reports and hear witnesses. I expect a public explanation if they go against the district.",
      23: "I’d want a paid hour to vote and a way to return a blank ballot privately."
    }
  },
  {
    name: "Nadia Ellis",
    ratings: {1:3,2:4,3:4,4:2,5:4,6:3,7:2,8:5,9:4,10:3,11:3,12:4,16:4,17:4,18:2,24:5,25:3},
    notes: {
      17: "Our school shares an interpreter across three grades. Equal funding per child leaves that cost uncovered."
    }
  },
  {
    name: "Ben Soto",
    ratings: {1:2,2:5,4:5,5:2,6:5,7:4,8:2,9:1,10:5,11:5,12:2,13:5,14:5,15:5,22:5,26:5,27:3,29:5,30:5},
    notes: {
      9: "I’d like customers to elect the board that sets their electric rates.",
      27: "I’m willing to keep existing plants running. I’m less sure about building new ones."
    }
  },
  {
    name: "Tess Foster",
    ratings: {1:4,2:4,3:3,4:1,5:2,6:4,7:3,8:4,9:5,10:3,11:1,12:4,13:2,14:3,15:4,16:4,18:3,26:3,27:5},
    notes: {
      13: "My café could plan for a small predictable increase. A sudden jump after a year of high inflation would be harder.",
      15: "I want full-time work to cover rent. Allowing apartments near jobs would help."
    }
  },
  {
    name: "Samira Lane",
    ratings: {1:1,2:5,3:2,4:3,5:5,6:2,7:5,8:2,9:2,10:2,11:4,13:5,14:5,15:5,19:5,20:3,21:4},
    notes: {
      5: "I’m comfortable keeping footage briefly if ordinary staff can’t browse it.",
      21: "Following someone’s movements across a whole city should need a judge’s permission."
    }
  },
  {
    name: "Andre Kim",
    ratings: {1:3,2:3,3:4,4:1,5:4,6:2,7:2,8:5,9:4,10:2,11:3,12:5,22:2,23:4,24:4,28:4,29:3,30:5},
    notes: {
      22: "Our water pipes need repairs that are easy to put off. I worry the most visible projects would always win.",
      30: "I’d offer a neutral place for talks and let the two governments choose the mediator."
    }
  },
  {
    name: "Priya Davis",
    ratings: {2:5,3:2,4:4,5:1,6:5,9:4,10:5,11:4,15:5,17:4,19:5,20:5,21:5,29:5},
    notes: {
      20: "A weekend repairing the damage might do more good than losing a job over a short sentence."
    }
  },
  {
    name: "Luis Rivera",
    ratings: {1:2,2:5,3:2,4:4,5:2,6:5,7:4,8:3,9:5,10:4,11:2,12:3,13:4,18:4,22:5,24:3,26:4,27:5},
    notes: {
      4: "I’d pay for free buses through a downtown parking levy. Drivers would benefit from less traffic too.",
      9: "I’m fine with investor ownership if the regulator can fine a utility for repeated outages."
    }
  },
  {
    name: "June Hart",
    ratings: {1:2,2:5,3:3,4:5,5:4,6:3,7:4,8:3,9:3,10:3,11:4,12:4,14:4,15:5,16:2,17:5,18:4,26:4},
    notes: {
      17: "A bus route for students who stay late for tutoring would make that tutoring useful to more families.",
      18: "Our family would probably leave the car at home for weekend trips."
    }
  },
  {
    name: "Eli Grant",
    ratings: {1:4,2:2,3:5,4:1,5:5,6:1,7:2,8:4,9:5,10:1,11:1,12:5,16:5,20:2,21:2,23:4,27:5,28:4},
    notes: {
      16: "If a clinic sells an evening slot to pay for an extra nurse, it could also open more daytime appointments.",
      20: "I’d want to hear from the person who lost property before making that the usual sentence."
    }
  },
  {
    name: "Robin Hayes",
    ratings: {1:2,2:5,3:2,4:2,5:3,6:4,7:4,8:4,9:1,10:3,11:5,12:3,13:5,15:5,17:4,18:2,19:5,29:4},
    notes: {
      4: "I’d give people cash and let them decide whether to spend it on transit, rent or something else.",
      11: "A refundable credit paid monthly would help families cover bills as they come due."
    }
  },
  {
    name: "Kai Martin",
    ratings: {2:4,4:2,5:1,6:5,7:5,8:2,9:5,10:5,11:1,21:5,22:4,23:1,26:5,27:4,30:4},
    notes: {
      10: "The sidewalk is sometimes the only place workers can see a protest. A last-minute decision shouldn’t make a peaceful gathering impossible.",
      26: "I want the company that caused the spill to pay for testing every affected well."
    }
  },
  {
    name: "Greta Cole",
    ratings: {1:3,2:4,3:3,4:4,5:5,6:1,7:3,8:5,9:3,10:1,11:3,12:4,18:4,20:4,23:5,24:5,28:4,30:4},
    notes: {
      24: "At our last budget hearing, staff moved a library repair up a year after neighbors showed photos of the leak."
    }
  },
  {
    name: "Malik Perry",
    ratings: {1:4,2:5,3:3,4:2,5:5,6:3,7:4,8:3,9:3,10:2,11:2,12:4,14:4,15:5,18:2,19:4,20:5,22:4},
    notes: {
      10: "I’d make the permit free and automatic so the city can plan for safe crossings.",
      20: "I’d offer shifts outside work hours so people can finish their service and keep a paycheck."
    }
  },
  {
    name: "Avery Shah",
    ratings: {2:4,3:3,4:4,6:4,7:3,9:2,10:3,18:3,19:4,25:2,26:5,27:2,29:4},
    notes: {
      25: "Summer smoke has made outdoor practice harder here over the past few years.",
      26: "I’d put the first dollars toward communities closest to the plants."
    }
  },
  {
    name: "Clara Reed",
    ratings: {1:2,2:5,3:2,4:3,5:3,6:4,7:5,8:3,10:5,11:2,12:3,13:5,14:4,15:5,19:5,21:4,29:5,30:4},
    notes: {
      11: "I’d put the money toward child care slots. Families on our waiting list can’t find a place even with a subsidy.",
      13: "Small yearly adjustments beat haggling over a large increase every ten years."
    }
  },
  {
    name: "Drew Moss",
    ratings: {1:3,2:5,3:1,5:4,6:2,7:4,9:2,10:3,11:5,16:1,17:5,19:4,22:2,23:4,26:4,28:3},
    notes: {
      3: "Working full time still leaves me choosing between an unpaid afternoon off and waiting weeks for an appointment.",
      16: "I’d rather let a nurse decide which patient needs the next opening."
    }
  },
  {
    name: "Noor Blake",
    ratings: {1:3,2:4,3:4,4:3,5:3,6:2,7:4,8:4,9:4,11:3,12:3,14:4,15:5,17:4,22:3,27:4,29:4,30:5},
    notes: {
      4: "I’d try free rides for a summer before making a permanent change to the city budget.",
      27: "I like the idea of steady power through winter. I’d want a storage plan for the waste first."
    }
  }
];

export const title='Oak Street';
export const prompts=[
  {from:0,to:1,item:4,
    ask:'Would a later last bus change your answer about free fares?',
    reply:'Yes. I would consider free rides once our last bus runs after the evening shift.'},
  {from:4,to:0,item:22,ask:'How would you make sure each neighborhood gets a say in what goes on the ballot?'},
  {from:1,to:0,item:18,ask:'Would you expect fewer people to drive even if the number of buses stayed the same?'}
];
