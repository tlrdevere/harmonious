# Phase 8 · Finding common ground

December 17, 2026 · [Development branch](https://github.com/tlrdevere/harmonious/tree/feature/phase-8-consensus) · [Application revision 5205187](https://github.com/tlrdevere/harmonious/tree/52051870ad0825ab092132cc1dc0868f17912f6b) · [Roadmap](next-work-plan.md)

**Two people can understand one another perfectly and still disagree.** In [Phase 7](phase-7-interactions.md) an author could confirm that a reader had understood a claim. In this view, only the ratings people gave the same questionnaire statements count. Matching answers do not give anyone permission to speak for the group.

[Download the fictional example](https://github.com/tlrdevere/harmonious/raw/8221448b0ac51fbb4948a6b46c9afaed6d5dcfe5/docs/phase-8/Harmonious-consensus.html) · [View a phone example](phase-8/answer-pair.png) · [Try the outline study](phase-8-outline.md)

## Try the example

Save the HTML file and open it in a browser. The example runs locally without an account. Reload to start over.

1. Alex and Blair disagree with the statement about finding out about local decisions in advance. Devon and Ellis agree. Casey skipped the statement. All five chose the same ratings on the other three statements.
2. Look at **What everyone matched on** in both groups. Open a pair with Casey to see the missing answer. The pair can match on 100% of the three ratings both provided even though there are four questions.
3. Try **Exclusive** and run again. The two groups shrink to Alex with Blair, and Devon with Ellis. Casey lacks a rating on one statement. Switch back to **Inclusive** and require the first statement for the same effect.
4. Change the questionnaire to **U.S. worldview questionnaire**. Run at 100%, then 90%. Devon matches Alex and Blair on nine of ten shared ratings. Inspect a pair and select a rating to read its source.
5. Close the search and try **List by → Map owner**. Alex has maps from two questionnaires. They remain separate and their ratings are never combined.

![Two overlapping groups with exact matches on three statements and different answers to the fourth.](phase-8/find-groups.png)

## How the search works

Open **Explore maps → Find groups** in a personal workspace or community. The personal Library also offers **Pods → Find groups**. The existing derived pods still show who explicitly co-signed wording on one map.

| Choice | Behavior in this pilot |
| --- | --- |
| People | Start with the current space and library search. Use shared, submitted personal questionnaire maps, including your own shared answers. Choose one map for anyone with several. The search counts a person once, using their identity in this space. |
| Questionnaire | Compare only one issued version at a time. Start with the version that has the most eligible people. A change of version resets the controls. |
| Scope | Choose any combination of topic, frame and all or core statements. Mark any statements that both people must have rated. A statement outside the current scope cannot be required. |
| Ratings | Exact matching uses the five individual ratings. Direction combines the two degrees of agreement and the two degrees of disagreement. An explicit neutral rating matches only another neutral. |
| Inclusive | By default, each pair needs at least two statements both rated, or one when the scope contains only one. The reader can change the minimum. Opposite ratings always disqualify a pair, including at 90%. Missing ratings on optional statements stay out of the denominator. |
| Exclusive | Every person must rate every statement in scope. At 100% all positions must match. At 90% up to one in ten may differ, including opposite ratings. |
| Required | Every required statement needs a rating from everyone. Its rating counts toward the same threshold. A required answer does not guarantee unanimity at 90%. |

**Every pair must qualify.** The search compares whole counts before rounding for display. For example, eight matches out of nine fall short of 90%. It shows the weakest pair with the number of shared answers. Equal percentages favor showing the pair with less evidence.

With gaps, different pairs may have matched on different statements. The group card separately lists the statements with a matching rating from every member. It warns when there are none. A matching neutral or a shared objection should never be interpreted as support for an action. A search does not create an account relationship, contact anyone or change access.

The [matching code](../dist/consensus-model.mjs) displays groups of two or more that cannot add another selected person without breaking a pair’s match. It allows people to appear in multiple groups. **Choose a subset of this group** selects its members. Uncheck anyone and rerun to inspect a smaller group. This avoids listing all possible subsets by default.

Select up to 40 people per search. In a larger population nobody is automatically selected. Filter the list or move between pages to select people. The search stops after 100 groups or 5,000 search steps, whichever limit it encounters first. A partial search is labeled. A person absent from a partial result may still qualify.

## Access and attribution

The [source selection](../dist/consensus-sources.mjs) uses the same authorized workspace as map browsing. A draft, private map, unreadable author or unavailable record cannot supply a rating. A skipped question, note alone, duplicate answer, missing node, edited statement or move to another frame cannot establish a match. Notes are visible only when deliberately opening an accessible source. Freeform nodes, co-signs, compass position, conversation text and feedback about understanding are outside the calculation.

Opening the search, running it and following an answer check current access. A refresh that changes the available evidence clears results and requests a new search. An unsuccessful access check closes the view. Changes elsewhere can remain visible until the next check. A check already in progress finishes before a new search rechecks access. No search results or selections are added to browser storage, URLs or account records.

| Examine a pair on a phone | Browse by owner |
| --- | --- |
| ![Casey has no rating for one statement. Blair’s rating opens the source.](phase-8/answer-pair.png) | ![The map owner option in a phone Library.](phase-8/map-owners.png) |

## Profile and phone decisions

Keep **Map title** as the default. The optional **Map owner** view groups just the shared maps matching the current search. Two people with the same name keep separate lists. Switching back from a map or comparison preserves the reader’s choice. Opening Explore afresh returns to map titles. There is no new directory of people without shared maps.

Use the [walkthrough](user-testing-checklist.md#phase-8--reading-a-group-result) to see whether a reader can identify a source and find other work by its author in both views. If cross-map context still seems important, test an optional short introduction scoped to the same audience as the maps. Evaluate consent, editing, blocking, removal, and whether a name or image biases interpretation before adding public profile fields. No photos, biographies or extra identity data were collected.

The [phone assessment](phase-8-mobile.md) recommends testing the web app from a home-screen icon first. The development build includes the logo and launch information for supported browsers. Continue to use Outline and conversations on phones. Native apps, installation on actual devices, offline editing, notifications and store distribution remain separate decisions.

The [outline study](phase-8-outline.md) is a local experiment. Preview titles, nesting and frames and try both download formats without writing to an account. Descriptions, links, privacy, authorship and full map history are outside this study. Consider account import only after deciding what a copy should preserve.

## Development evidence

**All 165 local release checks passed.** The run covered 31 application checks, 75 account checks, one portable export, 55 browser walkthroughs and three build checks. The normal and strict-save Workers matched the pair tested in the privacy and save rehearsal. The separate offline example and six standard previews passed too.

The run used Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and Chromium. The local verification report is `build/verification/2026-12-18T04-23-19-563Z-444100/summary.json`. The full run began during development. Focused checks covered the final refresh, filtering and layout changes. The full browser and packaging stages ran on the completed application.

- The matching model passed 200 comparisons with exhaustive subset enumeration, including partial questionnaires, and a stress case with more qualifying groups than the display limit.
- Fictional personal accounts exercised two forms, concurrent refresh, a library larger than 40 people, namesakes, changed access, and the path back to a specific answer. A separate two-community check used the same people with different ratings. It covered a blocked pair, loss of membership and withdrawal while a result was open.
- Chromium verified the downloadable example at widths of 320 and 1,280 pixels, including the overlapping groups, threshold switch and evidence links with the network disabled after loading. All six standard Map, Compass and Discussion previews passed at 390 and 1,366 pixels.
- A separate layout check exercised required answers, the read-only Philosophy source and the owner list at 390 × 844, 768 × 1,024, 844 × 390, and 1,366 × 768. It also passed at 360 × 800 with the root font size increased to 150%.
- These are local checks using intercepted requests or loopback HTTP. Direct file opening on desktop, physical phones and interpretation by real readers remain unverified. There are no participant study results.

### Reproduce locally

Use the [prepared development environment](../README.md#development). The release checks include the model, source filtering and five new browser walkthroughs. Build and test the standalone fictional example separately.

```sh
node scripts/verify.mjs --preflight
node scripts/verify.mjs
node scripts/build-consensus-review.mjs
node scripts/check-consensus-review.mjs
node scripts/build-preview.mjs
node scripts/check-preview.mjs
```

The [saved example](phase-8/Harmonious-consensus.html) corresponds to the [review source at e84b2b8](https://github.com/tlrdevere/harmonious/tree/e84b2b8c8dbf9bf04aaa533b5e9451359f4dd01d). Rebuilding writes to the ignored `review/` directory. The account app never loads the example startup script.

### After the roadmap

The next engineering priority is [community save conflicts](next-work-plan.md#return-after-the-roadmap), followed by retention and the release readiness review. No migration, invitation, publication, hosted test site, paid service or backup activation occurred in Phase 8. The [recorded live beta](deployment-status.md) is separate from this branch.
