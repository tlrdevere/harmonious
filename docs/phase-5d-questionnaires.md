# Phase 5D · Community questionnaires and Compass

December 17, 2026 · [Implementation 8b674c0](https://github.com/tlrdevere/harmonious/commit/8b674c057dee2ba0d4d5ec1f41effa2f3969ff86) · `feature/phase-5-communities` · [Phase 5 plan](phase-5-communities.md)

**Each community can decide whether to offer the U.S. questionnaire.** In this walkthrough Alice answered the same question differently in Oak Street and River Club. She shared her Oak Street map. Bob could see it in Oak Street. Even as a River Club facilitator, he could see neither her private River Club answers nor a point for them.

The screenshots use fictional accounts in a local build. Community access stays off by default, and each community starts with the questionnaire off. The live site, signup rules and hosted database are unchanged.

## Walkthrough

1. As an owner or facilitator, open **My maps** in the selected community. Open [Questionnaire settings](phase-5d/settings.png), check the group name and choose **Enable questionnaire**. Organizers have the same access to members’ answers as other members.
2. As a member, choose **Start questionnaire** in the [Map Library](phase-5d/library.png). You can also use an empty private starter map. **Create map** and **Explore maps** work even if the questionnaire is off.
3. In the [phone view](phase-5d/intake-phone.png), check the map name, community and **Only me** above the form. Rate a statement, add a note or skip it. The existing pilot has 12 core and 18 optional statements. **Save draft** lets you return later.
4. Choose **Submit questionnaire** to build a private map. Ratings and notes become nodes under their assigned frames. Reopen **Questionnaire results** to change an answer or return to skipped questions. You can see your own result here before anyone else sees it.
5. Sharing takes a separate [confirmation naming the community](phase-5d/share-phone.png). **Share with Oak Street** lets current and future Oak Street members see the map, answers, notes, subsequent edits and any Compass point. A draft cannot be shared.
6. Open **Explore maps → Compass**. Select a point to read shared answers or open the map. If several maps have the same position, [choose one on the phone](phase-5d/coincident-phone.png). A fresh check determines which maps you can still read.
7. Under **Review sharing**, choose **Make private**. The next authorized view removes the map, its answers and its contribution to counts. Members can keep independent copies they already made. Previously displayed content may remain on an offline screen.

![Oak Street’s Compass with two points. The selected point opens Bob’s map, scores, coverage and four shared answers.](phase-5d/compass.png)

## What counts toward the Compass

- The [existing scoring rules](questionnaire-pilot.md#scoring) apply. A map needs ratings on at least two of three economic items and two of three social items. A neutral rating counts. Written explanations and skipped ratings do not contribute to either score.
- Only shared submissions of the selected version in this community contribute points. Even the author’s private maps are excluded from **Explore maps**. Shared maps with too few ratings remain in **List**. An independent copy keeps wording without assigning the source author’s ratings to the person making the copy.
- **Disable new starts** stops new questionnaires in this community. Existing drafts can still be finished. Members can edit answers and review, share or withdraw their results. Existing shares stay in place until the author changes them or access ends.

## Verification

All 132 local release checks passed with Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and Chromium. During the run we tightened checks for stale points and copies and added interrupted-save coverage. We reran the affected browser, policy, workspace and packaged Worker checks. All six standalone preview cases passed at 390 and 1366 pixels over loopback HTTP. The demos cover the existing sample map, Compass and conversations. The community walkthrough used the signed-in local application. Physical phones and hosted services were outside this test.

| Check | Result |
| --- | --- |
| [Browser walkthrough](../tests/community-questionnaire-browser.test.mjs) | Desktop keyboard navigation and simulated 320 and 390 pixel phone layouts passed. Two groups kept distinct drafts, answers, nodes and positions. Editing a rating separated two coincident points. Withdrawing a map removed its preview and count after refresh. |
| Interrupted saves | Dropping a draft request before it reached the server and losing the response after a successful write both kept the note in the form. Retrying produced one saved draft at the expected revision. |
| [Workspace API](../tests/community-questionnaire.test.mjs) | Private submission, skipped questions, stale edits, filtering, blocks, loss of membership and older client behavior passed. A copy in progress stopped when its source was withdrawn, including for a map containing only Philosophy answers. |
| [Concurrent changes in PostgreSQL 17.7](../scripts/rehearse-community-questionnaire.mjs) | Two organizers enabled the questionnaire simultaneously. One change took effect and only the original request could repeat it. A draft saved before a pause survived. A queued start after the pause and a setting change after demotion were refused. Two groups stayed independent. No deadlocks occurred. |
| [Workspace load rehearsal](../scripts/rehearse-community-workspace.mjs) | Eight sessions saved across two groups, six after a retry. Adding 100 and then 100,000 unrelated maps left the selected response identical at 2,064 bytes. With 1,204 maps and one profile in the selected group, the database returned two pages of 1,000 and 205 records. These are local results. |
| [Membership](../scripts/rehearse-community-membership.mjs) and [map saves](../scripts/rehearse-community-saves.mjs) | The earlier PostgreSQL rehearsals passed on the new schema. No duplicate admissions or deadlocks occurred. Stale permissions after a role change, withdrawal or readmission could not authorize a new save. |
| [Older applications](../tests/community-legacy.test.mjs) | The Phase 4 (`5ac881b`) and 5C (`15b202d`) applications ran with communities disabled against the extended schema. Beta operations left community drafts and shared submissions separate. |
| [Permissions](../tests/security-database.test.mjs) and [recovery inventory](../tests/backup.test.mjs) | The candidate with 35 migrations passed checks covering 19 application tables, two sequences and 68 functions. No participant data was exported. |

A separate local check alternated the packaged primary and fallback Workers against the same disposable database. In either order they agreed on availability, retrying a save, handling an older client, finishing a draft after a pause, sharing, scoring, withdrawal and removal. The checks used simulated authentication and fictional data.

## Implementation and release boundary

- [Migration 35](../supabase/migrations/20261217050000_community_questionnaire.sql) records the selected version (`us-pilot-v1`), availability and revision per group. It leaves existing maps alone. Authorized changes and map saves take the same community lock. Browser database roles have no direct access.
- The [Worker](../worker/community-workspace.mjs) checks the current membership and setting before a new start. It verifies a source map again before creating an independent copy. A client without questionnaire support must refresh when its authorized workspace includes a questionnaire. Another member’s private draft cannot trigger that prompt.
- This remains a development branch. No migration, deployment, paid service, testing site or backup was activated. Custom questionnaire design belongs to Phase 6. The next proposed milestone is [5E · Two-person conversations about a map node](phase-5-communities.md#5e--ask-and-respond-on-an-idea). [Former-member access](phase-5-communities.md#when-access-changes) remains open for 5F.
