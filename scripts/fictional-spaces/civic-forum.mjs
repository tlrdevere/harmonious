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
// Fictional answers to us-pilot-v1. Each person answered questions 3, 7, 11 and 16.
export const members = [
  {
    name: "Elena Park",
    ratings: {3:2,4:5,5:2,6:5,7:4,9:2,10:4,11:5,16:1},
    notes: {
      11: "I think a fair tax asks people to give up roughly the same amount of comfort. A small share of a big bonus could keep another household’s heat on all winter.",
      3: "I count care as available only if someone can actually get to it. A clinic open during the same hours as my shift might as well be closed.",
      7: "I think donors usually get their way by helping pick which bills reach a vote. A popular idea can die without anyone having to vote against it.",
      16: "If two of us need the same care, I’d give the slot to whoever has waited longer."
    }
  },
  {
    name: "Marcus Bell",
    ratings: {3:2,4:2,5:3,6:5,7:2,9:5,10:4,11:1,16:2},
    notes: {
      11: "My income can swing from a great year to a terrible one. I’d tax my average earnings over several years and put the money into clinics everyone can use instead of cash payments.",
      3: "I’ve had insurance through work and still had to put off treatment until I could cover the deductible. I suspect that barrier is widespread.",
      7: "Donors can buy a meeting, but I think voters usually win a clear split. A representative still has to explain a recorded vote back home.",
      16: "If the doctor’s hours stay the same, selling an earlier slot makes someone else wait."
    }
  },
  {
    name: "Beth Anders",
    ratings: {3:4,4:4,5:4,6:3,7:4,9:1,10:2,11:5,16:2},
    notes: {
      11: "A lot of the work of caring for a family goes unpaid. I’d use a tax on the top part of high incomes to give low-income caregivers a monthly payment.",
      3: "I think most full-time workers have a way to see a doctor when they need one. Getting time off for a sick child seems tougher.",
      7: "A donor can keep calling through every rewrite of a bill. I think that persistence usually wins after voters have moved on."
    }
  },
  {
    name: "Omar Finch",
    ratings: {3:1,4:1,5:1,6:5,7:5,9:4,10:5,11:2,16:4},
    notes: {
      11: "A nurse picking up overtime could owe more while a wealthy neighbor borrows against investments. I’d change what counts as taxable income before asking high earners to fund checks.",
      3: "I include dental and mental health care. Finding someone taking new patients at a price a worker can afford seems far out of reach for too many people.",
      7: "I’d look at little exemptions tucked into big bills. I suspect that’s where donors win most often, even when people agree on the broad policy.",
      16: "I’d let a clinic sell Saturday appointments if the fees pay for an extra shift and the weekday list keeps moving."
    }
  },
  {
    name: "Dara Stuart",
    ratings: {3:3,4:4,5:3,6:4,7:2,9:3,10:4,11:4,16:3},
    notes: {
      11: "Cash makes sense to me if the payment tapers off slowly. Taking a better job should always leave a family with more to spend.",
      3: "My colleagues get same-day visits in town. My sister works full time in a county where getting a scan takes a day of travel, so I’m unsure about the national picture.",
      7: "When a majority really wants a change, I think local organizing usually carries it. It’s harder to tell when voters barely care either way."
    }
  },
  {
    name: "Patrick Ong",
    ratings: {3:4,4:2,5:5,6:2,7:3,9:4,10:2,11:1,16:5},
    notes: {
      11: "I’d set a generous tax-free amount and charge everyone the same rate above it. Keeping more of a small paycheck seems fairer to me than a separate program of transfers.",
      3: "My sense is that most full-time workers can get needed treatment through a job plan or a family plan. I’m less confident about people between jobs.",
      7: "I can see a donor changing the wording of a rule and voters deciding whether the rule survives. How would we count that outcome?",
      16: "I’d welcome an option to pay for a faster visit. Missing another day of work can cost someone more than the fee."
    }
  },
  {
    name: "Vera James",
    ratings: {3:2,4:3,5:4,6:3,7:5,9:2,10:2,11:4,16:1},
    notes: {
      11: "A family short on rent may have enough food this month. I’d trust them to choose where the payment goes and ask more of households with plenty left after expenses.",
      3: "A plan may cover the exam while leaving the prescription unaffordable. I don’t think most workers can count on getting both.",
      7: "I think the need to raise money for the next election affects even the bills a member of Congress is willing to introduce."
    }
  },
  {
    name: "Hector Ruiz",
    ratings: {3:5,4:3,5:2,6:4,7:2,9:4,10:5,11:2,16:2},
    notes: {
      11: "I’m willing to pay more as my business grows. I’d spend that money on reliable child care so a parent can take a shift without losing most of the pay.",
      3: "I believe most full-time workers can get the treatment they need. I’m counting the walk-in clinics and video appointments people use when their usual doctor is booked.",
      7: "I think most lawmakers would rather disappoint a contributor than lose a district full of voters on a clear choice."
    }
  },
  {
    name: "Leila Ford",
    ratings: {3:1,4:5,5:1,6:5,7:4,9:1,10:5,11:5,16:1},
    notes: {
      11: "Public schools and roads helped me earn a good living. Paying a higher rate on my last dollars so another family can get through a rough month feels like a fair return.",
      3: "I’ve seen people keep a full-time job they dislike just to stay in a network, then wait months for a referral. I don’t think the system delivers care reliably.",
      7: "Big donors often have a say in which challengers can afford to run. By election day I think the range of choices already leans their way."
    }
  },
  {
    name: "Silas Green",
    ratings: {3:2,4:1,5:4,6:2,7:4,9:5,10:1,11:2,16:1},
    notes: {
      11: "I favor help after a layoff, but I’d fund it through a common insurance pool. People who pay in during good years should be able to draw on it during bad ones.",
      3: "A full-time job can come with a long probation period before benefits start. I think coverage gaps and medical bills leave workers going without basics.",
      7: "I suspect the donors usually win because they can pay someone to follow every hearing. I have to be at work.",
      16: "We already have enough ways for money to buy better care. I want one waiting list."
    }
  },
  {
    name: "Nell Wilkins",
    ratings: {3:3,4:2,5:3,6:4,7:3,9:2,10:5,11:5,16:4},
    notes: {
      11: "A household supporting three children on one paycheck needs more room than a single person on the same wage. I’d scale the payment to household size and fund it from the highest brackets.",
      3: "I’d want to separate urgent visits from ongoing treatment. I can imagine different answers for the same worker depending on which kind of care they need.",
      7: "I’m unsure how often donors agree with each other. On a drug pricing bill the donors might include both drug makers and employers paying for coverage.",
      16: "I could support a faster paid option if each booking also funds a free slot for someone else."
    }
  },
  {
    name: "Ari Wallace",
    ratings: {3:4,4:2,5:2,6:5,7:5,9:5,10:5,11:1,16:4},
    notes: {
      11: "I’d give each taxpayer the same basic deduction and keep rates low. Direct payments tied to income make me worry about people on either side of an arbitrary cutoff.",
      3: "I think most workers can reach routine and emergency care. I’d still like to see how often specialists turn them away.",
      7: "It seems to me the same contributors can get a hearing from both parties. That gives them an advantage even if voters replace the incumbent."
    }
  },
  {
    name: "Luz Howard",
    ratings: {3:2,4:5,5:5,6:2,7:2,9:2,10:3,11:4,16:3},
    notes: {
      11: "I’d tax high salaries and investment income at the same rate. That would make it easier for me to support a cash benefit for people getting by on very little.",
      3: "A full workweek split across two jobs can still leave you without benefits. I think we miss a lot of people if we focus on one big employer at a time.",
      7: "A vote to cut a popular benefit can follow a legislator for years. I think that risk usually matters more than keeping a big donor happy."
    }
  },
  {
    name: "Diego Navarro",
    ratings: {3:3,4:4,5:2,6:5,7:4,9:5,10:4,11:3,16:2},
    notes: {
      11: "I could back a payment to cover a sudden loss of income. I’m torn about using the same tax to fund a permanent monthly check.",
      3: "Do we count care someone gets by going into debt? My answer changes depending on whether we mean a visit or an affordable visit.",
      7: "My hunch is that donors usually get the rules they want by providing the first draft. It’s easier to defend a paragraph that’s already there."
    }
  },
  {
    name: "Fiona Gray",
    ratings: {3:4,4:2,5:3,6:4,7:1,9:1,10:3,11:4,16:4},
    notes: {
      11: "I’d like a refundable credit that arrives when bills are due. Funding it from the highest incomes seems fair as long as a small raise never wipes out the credit.",
      3: "I think care is generally available to people working full time, though they often have too little choice about which doctor to see.",
      7: "I’m skeptical that donors usually prevail in a direct clash. Campaigns have to persuade voters, and a well-funded candidate can still lose on an unpopular position."
    }
  },
  {
    name: "Nate Coe",
    ratings: {3:2,4:3,5:4,6:4,7:4,9:5,10:2,11:2,16:4},
    notes: {
      11: "I’d put a bigger share of the tax bill on expensive land. A high salary in a city with steep rents can leave less to spare than a modest income and a paid-off home.",
      3: "I’m thinking about people who need physical therapy twice a week. I doubt most employers can accommodate that schedule without a hit to pay.",
      7: "If a committee chair needs backing in a close race, I think a small set of donors can often keep a popular reform bottled up."
    }
  },
  {
    name: "Yuna Stone",
    ratings: {3:5,4:5,5:2,6:4,7:3,9:3,10:5,11:4,16:2},
    notes: {
      11: "Sales taxes take a bite out of every trip to the store. A payment funded by higher earners could give that money back to households spending nearly everything on necessities.",
      3: "I’m confident that most people with steady full-time work can get care. My bigger concern is how quickly someone can lose that access after a layoff.",
      7: "I’d want to see what happens on both high-profile votes and quiet amendments before deciding whose interests usually prevail."
    }
  },
  {
    name: "Jasper Young",
    ratings: {3:2,4:1,5:1,6:5,7:2,9:5,10:4,11:1,16:3},
    notes: {
      11: "I’d exempt basic living costs from tax and let people keep what they earn beyond a modest flat rate. I worry about making families report every change in earnings to keep a payment.",
      3: "I’m thinking about how far a person can travel for a specialist while keeping a full-time schedule. I think a lot of needed treatment gets postponed indefinitely.",
      7: "On issues where voters have a definite preference, I think the threat of a primary challenge usually carries more weight than a donation."
    }
  },
  {
    name: "Nicole Yu",
    ratings: {3:1,4:4,5:5,6:1,7:5,9:1,10:1,11:4,16:1},
    notes: {
      11: "Income can fall to zero while a parent cares for a sick child. I’d pay a basic benefit quickly and settle any difference on the annual tax return.",
      3: "I wouldn’t call a worker’s care accessible if they have to choose between filling a prescription and buying food. I think that tradeoff is common enough to reject the statement.",
      7: "In my view, donors usually have the upper hand because they can keep pushing a proposal through several election cycles.",
      16: "I’d reserve cancellations for the next person with the same level of need, even if someone offers to pay double."
    }
  },
  {
    name: "Trevor Page",
    ratings: {3:4,4:2,5:4,6:3,7:2,9:4,10:2,11:3,16:5},
    notes: {
      11: "I like the idea of helping households through a bad year. I’d need to see how the tax treats someone who sells a small business to fund retirement.",
      3: "My view is that most full-time employees can get treatment, even when the paperwork and billing are a mess.",
      7: "I think donors often back candidates who already share their views. When public opinion shifts, I’d expect most members of Congress to follow their voters."
    }
  },
  {
    name: "Mira Kent",
    ratings: {3:3,4:5,5:1,6:5,7:4,11:3,16:1},
    notes: {
      11: "I support higher taxes on people with plenty to spare. I’m undecided whether the money should go to cash payments or housing that stays affordable.",
      3: "It’s easy to remember the worst story from my workplace. I’m less sure how typical those experiences are across the country.",
      7: "I’d look at which concerns get a public hearing. I think donors often win by getting their issue scheduled first."
    }
  },
  {
    name: "Alvin Woods",
    ratings: {3:2,4:2,6:4,7:5,9:3,10:4,11:2,16:2},
    notes: {
      11: "The fairest tax system to me would collect what people already owe before raising rates. I’d start by closing deductions that only someone with a specialist accountant can use.",
      3: "A warehouse shift can change at short notice. I don’t think most workers can count on getting through a course of care when appointments have to be booked weeks ahead.",
      7: "I think donors usually come out ahead on the details that cost money. Few of us have time to track a tax provision from one draft to the next."
    }
  },
  {
    name: "Sophie Shaw",
    ratings: {3:4,5:4,6:2,7:3,9:2,11:5,16:4},
    notes: {
      11: "I’d count bonuses and gains from selling shares alongside wages. If I can earn money both ways, I should help fund the same income floor for other households either way.",
      3: "I believe most full-time workers have a workable path to care. How much strain the bill puts on a family is a separate question for me.",
      7: "A policy can pass after donors bargain for a long delay. I’m not sure whether I’d call that a win for the donors or the voters.",
      16: "I’d allow an extra fee for a new evening appointment if the revenue keeps a neighborhood practice open."
    }
  },
  {
    name: "Ravi Gupta",
    ratings: {3:3,4:1,5:5,7:4,9:4,10:3,11:2,16:3},
    notes: {
      11: "I’d rather use a progressive tax to pay for a basic package of health care. Two families with the same income can face wildly different medical costs.",
      3: "I’m unsure where to draw the line on waiting. A month for a checkup may work, but a month in pain feels like going without care.",
      7: "I think major contributors usually win when they can tie a policy to a promise of local jobs. That gives a representative a reason to defend the choice at home."
    }
  }
];

// Prompt subjects are discussion starters. The ratings and IDs always refer
// to the original statements in the U.S. pilot, including for Compass scores.
export const title='Civic Forum';
export const topics=[
  {item:11,label:'Fair taxes',question:'What would make a tax system fair to people with very different incomes?'},
  {item:3,label:'Health care',question:'What should the health care system guarantee to everyone?'},
  {item:7,label:'Money in politics',question:'How much influence should campaign donors have over public policy?'},
  {item:16,label:'Waiting lists',question:'When, if ever, should paying more get someone an earlier appointment?'}
];
export const prompts=[
  {from:0,to:1,item:11,
    ask:'If we averaged earnings over several years, would you still object to a higher rate on the highest incomes?',
    reply:'I could accept that rate. My strongest objection is to the payments. I want a clinic nearby even in years when I earn too much to qualify for help.'},
  {from:1,to:0,item:3,
    ask:'We both think workers go without care. Would longer clinic hours help if people still had to meet a high deductible?',
    reply:'Only partway. I’d try evening appointments with no upfront charge for primary care and track who still postpones treatment.'},
  {from:1,to:0,item:7,
    ask:'I was thinking of recorded votes. How would we find out which bills never got a hearing because donors objected?'},
  {from:3,to:0,item:16,
    ask:'What if the extra payment covered the cost of a new Saturday shift? Would that change your view?'},
  {from:2,to:3,item:11,
    ask:'Would you support a caregiver payment if the tax also covered investment income?',
    reply:'I’d consider it. I want two households with the same means to pay similar amounts even if one earns a salary and the other owns shares.'},
  {from:5,to:4,item:7,
    ask:'How would you tell the difference between a campaign changing people’s minds and a campaign following what voters already wanted?'}
];
