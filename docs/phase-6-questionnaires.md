# Phase 6 · Questionnaires and Compass feedback

December 17, 2026 · [Working study 57e0098](https://github.com/tlrdevere/harmonious/tree/57e00982739f0625e420f611f3bff80a2af2dcea) · `feature/phase-6-questionnaires` · [Roadmap](next-work-plan.md)

**Phase 6 is implemented on the development branch.** See the [participant walkthrough and verification](phase-6-completion.md) and [offline editor](phase-6-authoring.md). The original 6A study below preserves the earlier design alternatives.

**Try the original study** · [Download the standalone HTML](https://github.com/tlrdevere/harmonious/raw/57e00982739f0625e420f611f3bff80a2af2dcea/docs/phase-6/Harmonious-questionnaire-study.html) and open it in a browser. If GitHub shows the [source file](phase-6/Harmonious-questionnaire-study.html), use **Download raw file**. Choose **See a sample result** to go straight to a fictional map.

This is an offline exploration. Use fictional answers. Your work stays in memory in one tab. Reloading clears drafts, answers, versions and comments. The study has no accounts, publication or sharing. It leaves the existing application, database, U.S. pilot and saved maps unchanged.

![Harmonious offers a short U.S. questionnaire, a longer version and a map without a Compass.](phase-6/1366-library.png)

## What to try

| Try | Look for |
| --- | --- |
| **U.S. essentials** | Try the 12 core statements. The first two use identical wording. One asks about the present and the other asks what you want for the future. Each creates a separate node in its own frame. |
| **U.S. worldview** | The full 30 statements include the same six scored questions. A rating or note creates a node. A skipped statement creates none. Return to **Answer skipped** or **Change answer** after seeing the outline. |
| **Local participation** | This [four-statement example](phase-6/390-local.png) covers all four frames. It gives people a way to describe their views without assigning a political position. The wording is a proposed example. |
| **See a sample result** | Open [the sample point](phase-6/320-point.png). Expand **How this is calculated**. Each scored statement shows its frame, direction and contribution. Edit the rating on question 4 from strongly agree to neutral. Economic changes from −6.7 to −3.3. Social stays at −3.3. |
| **Review my point** | Choose how closely the point reflects your views and optionally explain what it misses. [Feedback](phase-6/390-feedback.png) stays separate from the outline. It cannot move the point. Clear it, change an answer or reload to remove it. No one receives it. |
| **Open editor** | Start from [a template or a blank questionnaire](phase-6/390-editor.png). Add or remove statements and choose a frame for each. Keep all statements map only or select the direction agreement moves each scored statement. **Try this version** adds a separate version to the library with blank answers. |

### Why version the scoring rules?

In the editor, keep the default template and change statement 4 from **Economic left** to **Economic right**. Select **Test scoring**. With the same fictional answer of strongly agree throughout, that one change moves the economic result from −3.3 to +3.3. The social result stays at −3.3. The point can move even though the person has not changed any views.

![A fictional response scored with the original rules and the draft rules.](phase-6/390-trial.png)

The editor compares the same statements in the same frames. If they change, the preview shows the draft alone. It never imports another version’s answers or feedback. A title-only edit can reuse the previous key. Changing the questions or their scoring creates a fresh key for a scored draft. A point from an experimental key has no established political validity.

## What the pilot tells us

The [baseline analysis](../scripts/analyze-questionnaire.mjs) enumerates the possible inputs to the [existing scoring function](../dist/questionnaire-model.mjs). It uses no participant data.

- Six fully rated questions allow 15,625 answer combinations but only 169 distinct points. **361 different combinations land at the exact center.** Someone with opposing strong views can share a point with someone who answered every item neutrally.
- Allowing skips yields 46,656 combinations. Of those, 40,000 meet the minimum of two ratings per axis. They produce 289 distinct points before rounding. These counts describe possibilities. They say nothing about how frequently people choose them.
- Moving one rating by one step shifts an axis by 2.5 with two ratings, or about 1.67 with three. A neutral answer contributes zero and counts toward coverage. A note alone creates a node without supplying a rating.
- Completing the additional 18 items took one fictional map from 12 to 30 answer nodes without changing the point. Rewording a node or changing a note also leaves its rating intact.

**Recommendation.** Keep one U.S. questionnaire with a 12-statement start and 18 optional statements, as in the [current pilot](questionnaire-pilot.md). The two lengths appear separately in the study so they can be compared. In the application, offer a genuinely different second choice, initially a map-only questionnaire. Show the contributing answers and coverage with each point. People can then judge whether the point is useful for understanding the map.

## Implementation plan

**6A · Baseline and working study — complete locally.** The study demonstrates all four topics in the roadmap. The following sections preserve the acceptance criteria. [Phases 6C–6G](phase-6-completion.md) were completed in development using the four-question Local participation example, offline authoring and private reflection. No live release is part of this plan.

### 6B · Preserve every existing questionnaire

**Complete on the development branch.** The [compatibility record](phase-6b-compatibility.md) covers the original pilot, saved drafts and submissions, independent copies and both directions of the file test. Phase 6C uses the Local participation example.

Give each questionnaire a permanent identity and a version. Keep stable question IDs within each version. A definition records the wording, frame, rating labels and optional scoring key. Pin the key’s axes, direction, scale, coverage minimum and formula. The existing `us-pilot-v1` maps and drafts continue to resolve exactly as they do today.

Start by routing the current pilot through one trusted catalog shared by the client and Worker. Update the [application assets](../scripts/client-assets.mjs) and [standalone exporter](../scripts/export-standalone.py) together. Keep definitions out of participant-supplied map fields. Recalculate results from ratings. Reject unknown or mismatched versions and prevent changes to a saved map’s version.

**Pass when** the original pilot still produces identical scores for every rating and skip pattern. Earlier drafts resume, submitted maps keep edited wording, IDs, citations and connections, and independent copies retain text without another person’s questionnaire identity or point.

### 6C · Choose and finish a questionnaire

Add one approved map-only questionnaire alongside the pilot. Explain the scope, question count, output and audience before starting. Preserve the [sign-in and draft rules](phase-3c-onboarding.md). Keep creating a blank map available and offer browsing after sign-in. Match drafts to the signed-in person, space and exact version. Use an empty private map or a new one.

Preserve the current four frames and display their prompts when wording repeats. Support private drafts, partial submission, returning to skipped questions, later edits and clear sharing decisions. Questions and replies in the application still attach to map nodes. Leave merging into populated maps and manual point placement for separate decisions.

**Pass when** a participant can complete both paths on a phone in Outline and on a desktop, resume after interruption, retry without duplicate nodes and share or withdraw without revealing a different map. An unscored map stays in List and never appears at the center of the Compass.

### 6D · Author and review definitions

Start with the site administrator approving what becomes available. Offer draft creation from a blank form or a copy. Validate frame assignments, wording, IDs, rating labels, duplicates and coverage. Let authors try fictional responses, inspect version differences and preview the participant view. Record the author, reviewer and version before publication. Retiring a version stops future starts and preserves prior access to saved work.

**Pass when** an author can preview and revise without changing existing maps. Reject stale publication attempts, unauthorized changes and edits to a released definition. Authoring a questionnaire gives no access to other people’s drafts, answers or feedback.

### 6E · Explain scores and protect comparison boundaries

Start a new scoring version whenever the meaning or calculation changes. Show which ratings count, their contributions and coverage, including why a point is missing. Keep discovery inside the current space. Group only maps with the same questionnaire and scoring versions until a specific cross-version comparison has been evaluated and approved.

Extend the [community settings](phase-5d-questionnaires.md) to select from approved definitions. Apply the same membership, blocking, withdrawal, removal and administrator rules as map access. A paused offering should still allow existing work to be completed.

**Pass when** changing a scoring rule leaves older results untouched and an unrelated group cannot discover a point, count, note, title or draft. A new version must never silently replace an earlier one.

### 6F · Learn whether the Compass fits

Start with voluntary private reflection. Ask participants what feels accurate, what is missing and whether viewing the underlying answers changes their assessment. Compare complete and partial coverage separately. Keep an optional self-selected position distinct from the calculated score if that idea is revisited.

If collecting feedback becomes useful, first decide who can read it, what to retain, how to withdraw it and how to prevent identification in small groups. Require a separate affirmative choice before sending anything. Never put feedback in map notes, downloads, copies, moderation views or community summaries. Keep feedback tied to the exact result reviewed.

**Pass when** declining has no effect on mapping or sharing, previous comments cannot be mistaken for reactions to later results and no feedback is transmitted without explicit consent.

### 6G · Rehearse compatibility and privacy

Before enabling new account writes, review the [personal consent rules](../supabase/migrations/20261209000000_questionnaire_consent.sql), [community settings](../supabase/migrations/20261217050000_community_questionnaire.sql) and [community save function](../supabase/migrations/20261217060000_community_conversations.sql). They currently expect the pilot. Use new additive migrations. Recheck [account validation](../worker/account-policy.mjs), [community saves](../worker/community-workspace.mjs) and [former members’ work](../worker/community-retained.mjs).

Use disposable fixtures to exercise both Worker builds, old clients, keyboard and phone layouts, two tabs, delayed replies, simultaneous saves, copying, withdrawal and rejoining. Older clients must handle an authorized unfamiliar version safely. An inaccessible version must not reveal its existence. Test switching off new starts without losing access to existing maps. Keep [the postponed operational work](next-work-plan.md#return-after-the-roadmap) separate.

**Pass when** older data and permissions survive the rehearsal and a fallback can preserve all authorized work. Record the tested versions and unresolved risks before considering any deployment.


## Questions for a future walkthrough

Use fictional examples. Ask the participant to talk through their choices. No collection of real answers or feedback is built into this study.

1. Before choosing a questionnaire, can the participant tell which options produce a Compass point and which can be finished most quickly?
2. Give the same statement different ratings for the present and the desired future. Can the participant explain why both answers belong on the same map?
3. Ask them to find a skipped question, then predict what will happen when they add a note, choose neutral or change a scored rating.
4. Have them open the sample point. What feels right or missing? Does seeing the contributing statements help? Can they tell who would see their feedback?
5. In the editor, change one scoring direction and test the same response again. Can the author distinguish a changed key from a changed opinion?

## Verification

These checks cover the original Phase 6A study. See the [later application checks](phase-6-completion.md#6g--compatibility-and-privacy-rehearsal) for the completed branch.

All 145 local release checks passed, including 25 application checks, 73 account checks, one standalone export, 43 browser checks and three build checks. The six existing preview cases passed over local HTTP at 390 and 1366 pixels. The built primary and fallback Workers match the [Phase 5G hashes](phase-5g-pilot.md#reproducing-the-checks) exactly. The live site was untouched.

The [model tests](../tests/questionnaire-study.test.mjs) compare both U.S. paths with the current account model for all 46,656 rated and skipped patterns. They also cover invalid versions, map-only results, notes, corrections, title edits and changing scoring rules. The [browser test](../tests/questionnaire-study-browser.test.mjs) exercises keyboard and touch, draft isolation, creating from scratch, editing the scoring key, feedback, clean reload and literal rendering of markup-like input. It rejects network requests beyond the document and checks browser storage, cookies, URLs and the page title.

A separate layout sweep passed 96 checks over 11 widths from 320 to 1,920 pixels, including long titles, doubled text and forced colors. The generated document matched the [downloadable copy](phase-6/Harmonious-questionnaire-study.html) byte for byte. Chromium loaded that file over local HTTP and passed sample, edit and reset checks without external requests. The managed browser blocks direct `file://` navigation. Direct file opening, physical phones and participant judgments remain unverified.

### Repeat locally

Use the [project dependencies](release-checks.md) and run these commands from the repository root.

```sh
node scripts/analyze-questionnaire.mjs
node tests/questionnaire-study.test.mjs
node tests/questionnaire-study-browser.test.mjs
node scripts/build-questionnaire-study.mjs
node scripts/verify.mjs
node scripts/build-preview.mjs
node scripts/check-preview.mjs
```

The [study builder](../scripts/build-questionnaire-study.mjs) writes `review/Harmonious-questionnaire-study.html`. Use `--snapshot` only when deliberately updating the checked-in study. The script embeds Harmonious’s existing logo, fonts, statement wording and Compass renderer. Study code lives under [scripts/questionnaire-study](../scripts/questionnaire-study) and is excluded from the account application, both Worker builds and the two existing standalone demos.
