# Phase 7 · Understanding another person’s view

December 17, 2026 · [Implementation 9996f27](https://github.com/tlrdevere/harmonious/tree/9996f2749481a1c26e94b8eb30d29b44a7bb60ee) · `feature/phase-7-interactions` · [Roadmap](next-work-plan.md)

**Development branch only.** Alex and Blair disagree about when to hold meetings. Alex thinks Blair wants a new time every week. Blair clarifies that the change would be monthly. Alex tries again, Blair confirms the new wording and Alex still prefers a different schedule. This fictional exchange illustrates the distinction between understanding a proposal and agreeing to it.

[Download the offline walkthrough](https://github.com/tlrdevere/harmonious/raw/4bdd51a9871f542cd5c590b07e6abb1b7ddd2d93/docs/phase-7/Harmonious-discussion.html) · [View the phone example](phase-7/understanding.png) · [View the Argument canvas](phase-7/argument-branch.png)

Open the downloaded HTML file in a browser. **Understanding** shows the two attempts on Blair’s node. Choose **Check again** as Alex, send a practice restatement, then switch **Preview as** to Blair and respond. **Argument** opens a different branch of the discussion on the same node. Follow the path back to the original claim or use Outline to read the quoted replies. Reload to start over.

The file runs locally, includes both fictional identities and sends no messages to a service. Use invented text. Anyone with a saved workspace file can read its contents. Sign-in, Activity delivery and owner-only history are exercised separately in disposable account tests.

## Questions and requests

Choose another participant’s node and open **Inquiry**. Existing options remain available. The new questions apply to ordinary worldview nodes. A frame heading, connecting line or general conversation cannot be the subject of an understanding check.

| What you want to know | Where to go | Possible question |
| --- | --- | --- |
| Why the proposed change would help | Request reason → Underlying assumption | Are you assuming members can plan a month ahead? |
| What evidence might affect the view | Request reason → What would change your mind? | Would attendance on different nights affect the schedule you prefer? |
| What the idea looks like in practice | Request explanation → A concrete example | When would we meet in April and May? |
| Where the idea stops applying | Request explanation → An exception | Would urgent votes follow a different schedule? |
| Whether you understood the author | Check my understanding | Do you mean one meeting a month, alternating between daytime and evening? |

People can combine ordinary choices. A check asks for a restatement in the sender’s own words and goes separately. An answer can cite an existing node or create a node on the respondent’s own shared map. A citation supplies context. The conversation stays on the original node.

## How to read the feedback

Only the person whose view was described can respond to the check. **That captures my view** and **I’m not sure** allow an optional comment. **Partly accurate** and **That misses my view** require an explanation. The author can flag a missing qualification even when they agree with another part of the restatement.

**Check again** starts a fresh restatement on the same node. The comparison shows the attempts in order with the author’s explicit feedback. It keeps different pairs, nodes and directions separate. There is no score. No response, uncertainty and withdrawal provide no evidence that someone understood the view. Feedback never changes either person’s map position, resolves a dispute or publishes a message to other people.

- Earlier feedback stays attached to the version the recipient saw. Editing a check labels its earlier responses. Withdrawing a response removes it from the progression. Changes to the underlying claim or an attached definition call for review.
- A private save follows the existing audience rules. It can become readable by the other participant if the map is later shared. The comparison remains limited to its two owners in the ordinary account view. Existing reporting and moderation controls still apply.
- These are conversation records subject to the usual access checks. The app does not collect a separate study dataset. The [paired walkthrough](user-testing-checklist.md#phase-7--two-people-and-one-claim) describes how to test the idea with willing participants.

## Following an Argument

![A selected reply, its path from the original claim and a sibling reply below the main branch.](phase-7/argument-branch.png)

| What happened in the original walkthrough | What changed |
| --- | --- |
| Two different messages from one person appeared to have the same reply target. | Outline quotes the version being answered. An edit has a link to current wording. A withdrawn target loses its excerpt. Older replies without an exact target do not acquire an invented one. |
| A deep keyboard jump scrolled the canvas container independently of its visible map. Closing Details or folding a branch could leave focus on the page body. | The canvas highlights the selected card and the route to it. The path remains available while inspecting an ancestor. Keyboard focus follows the card through collapse, expansion and closing Details. |
| A phone link could open below the visible area. A second Activity alert could return focus to the first alert’s reply. | Outline brings the addressed contribution into view. Closing Details returns to the correct action after an Activity jump, citation or direct link. |

The desktop walkthrough includes a 16-message branch and a sibling. The phone walkthrough uses Outline at 320 and 390 pixels. The original four dispute categories, explicit standstill process and meaning of reply placement are unchanged.

## Reviewing a map’s wording

| An earlier reply in Outline | An owner comparing two versions |
| --- | --- |
| ![A reply to an edited message and a separate withdrawn target.](phase-7/reply-outline.png) | ![The map owner compares an earlier title and description with the next saved version.](phase-7/wording-history.png) |

In a signed-in map, open **Wording history**, choose a node, then choose a pair of consecutive versions. The view shows only fields that changed, including titles, descriptions, details, source text, frame, time perspective and node kind. It uses existing accepted versions for original nodes still on this map. It excludes other people’s maps, independent copies, removed nodes, partial histories, unsaved edits and delegated sessions.

This first version is read-only. It cannot recover deleted content or roll back a whole map. Layout, links and confidence changes do not have a complete version trail in the existing wording records. A complete map timeline would need a separate decision about retention and deletion.


## Compatibility and checks

**All 158 local release checks passed.** The run covered 29 application checks, 75 account checks, one standalone export, 50 browser walkthroughs and three build checks. All six separate preview cases passed for Map, Compass and Discussion at 390 and 1,366 pixels. The offline example also passed at 320 and 1,280 pixels with both fictional roles, sending a long restatement, correcting it, switching views and keeping a cancelled draft.

The run used Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and Chromium. The attachment comparison, draft protection and discussion review checks were extended during verification. The affected checks passed separately, and the final release check matched both Worker builds to the tested pair. The local verification report is `build/verification/2026-12-18T03-53-08-726Z-400650/summary.json`.

The [interaction grammar](interaction-grammar-v4.md) uses version 8 only for the new question choices and understanding feedback. The [migration](../supabase/migrations/20261218020000_inquiry_checks.sql) changes validation functions and adds a scoped community trigger. It preserves earlier records. Both Worker packages support the new vocabulary. Once people have used it, an older server may be unable to interpret their records. Keep the tested pair together for any future release.

| Local check | Evidence |
| --- | --- |
| [Question and feedback workflow](../tests/inquiry-checks-browser.test.mjs) | Two accounts, Activity, phone Outline, a cited node, a new node, a correction and another check. A stale draft survives a conflicting edit. The original disagreement remains. |
| [Argument canvas](../tests/argument-navigation-browser.test.mjs) and [Outline](../tests/outline-dialogue-browser.test.mjs) | Deep and sibling branches, exact reply targets, edits and withdrawals, folding, focus, navigation, and draft protection. |
| [Map history](../tests/map-history-browser.test.mjs) | A signed-in owner compared revisions on 320 and 1,280 pixel layouts. A failed save hid the control until the retry succeeded. Sign-out cleared the dialog. Another reader could not open it. |
| [Database rules](../tests/inquiry-database.test.mjs) | Both storage paths enforce the recipient, option order, required text, intact history and original source. Public attachment wording is checked without exposing the community author’s private revision number. |
| PostgreSQL 17.7 upgrade | Applied migrations 23–39 to a disposable database. Preserved 226 fixture records at generation 16. Checked permissions across 22 tables, three sequences and 80 functions. |
| [Concurrent community saves](../scripts/rehearse-community-conversations.mjs) | Ran ordinary questions and understanding checks separately. A conflicting save, block, membership removal or visibility change left no partial reply. Retrying after access returned stored one reply. No duplicate events, third-party alerts or deadlocks. |
| [Worker scale check](../scripts/measure-worker.mjs) | Open, Activity and save passed for four fictional installations ranging from 101 maps to 100,000 maps. In the largest, with 10,000 people, the selected account still received only its own map. This exercise used prepared database responses and cannot predict live speed. |
| [Worker compatibility](../scripts/check-fallback.mjs) | 1,001 fictional people and 1,103 maps. A check written through one package could be answered through the other. Older clients received a refresh prompt on relevant records, including opening Activity. Hidden checks did not cause a prompt for other people. |
| [Facilitated contributions](../tests/facilitation.test.mjs) | A participant-directed check could include its own newly cited node. Missing attestation, an unrelated edit, an unsupported draft and replay by an older client were refused. |

The first full run found a regression on an invalid community questionnaire retry. The Worker now checks the member’s visible discussion records on a write without first building a workspace from the unvalidated draft. The invalid retry again returns a validation error. The community and personal questionnaire checks were repeated.

### Reproducing the review

Use the [development setup](../README.md#development) and Node 24. The extra database rehearsals use only disposable PostgreSQL. The upgrade-only option skips backup setup and participant export.

```sh
node scripts/verify.mjs --preflight
node scripts/verify.mjs
node scripts/measure-worker.mjs
node scripts/build-preview.mjs
node scripts/check-preview.mjs
node scripts/build-discussion-review.mjs
node scripts/check-discussion-review.mjs
node scripts/rehearse-migrations.mjs --upgrade-only
node scripts/rehearse-community-conversations.mjs --understanding
node scripts/rehearse-community-conversations.mjs
node scripts/rehearse-community-questionnaire.mjs
```

The downloadable walkthrough is a fixed example. To regenerate it locally, use `review/Harmonious-discussion.html` from the review build. The hosted application never loads the walkthrough script.

### Remaining evidence and next decision

We have no study results from real participants. The browser checks used Chromium on Linux with local HTTP or intercepted requests and emulated screen widths. Direct opening from disk and physical phones remain unverified here. No hosted database, Cloudflare settings, accounts or plans changed. The [last recorded beta](deployment-status.md) is separate from this development branch.

Phase 8 can start with an example of what a group view should say when two people can explain each other’s position but still prefer different actions. Keep [the deferred items](next-work-plan.md#return-after-the-roadmap) separate.
