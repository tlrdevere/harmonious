# Phase 6B · Preserving existing questionnaires

December 17, 2026 · [Implementation 39e63c9](https://github.com/tlrdevere/harmonious/tree/39e63c9897c95b5f0fe9f4fb32ef710689111904) · `feature/phase-6-questionnaires` · [Phase 6 plan](phase-6-questionnaires.md#implementation-plan)

The U.S. pilot remains the only questionnaire available to participants. A person who started it can finish the same questions and return to skipped ones. Their original Compass rules follow the map. No one needs to retake the questionnaire or convert a file.

## What stays with a map

| When someone… | What happens |
| --- | --- |
| Resumes a private draft | The app looks up the saved version and restores ratings and notes by question ID. |
| Submits or answers a skipped question | New answer nodes start under their assigned frames. Retrying the same save keeps the node IDs from the first save. |
| Changes an answer | The app recalculates the point from the ratings. Edited wording, citations, connections and references from conversations stay attached to the original nodes. |
| Makes an independent copy | The new map keeps the text. It carries no questionnaire identity, answer IDs, recorded ratings or Compass point from the original map. |
| Opens an unfamiliar version | The app rejects the questionnaire. It never substitutes the current pilot or calculates a point with a different key. |

## How the version is protected

The client and Worker share a [catalog](../dist/questionnaire-catalog.mjs). Each issued version fixes the ordered questions, identifiers, frames, labels and any scoring rules. Future wording or scoring changes require a new version. Keep older versions readable when they leave the start menu. The [Cloudflare asset list](../scripts/client-assets.mjs) and [standalone exporter](../scripts/export-standalone.py) include the same module.

The existing `us-pilot-v1` identifier resolves to questionnaire `us-pilot` and key `us-compass-v1`. The [model](../dist/questionnaire-model.mjs) reads each saved rating, subtracts 3, applies the question’s direction and multiplies the mean by 5. A neutral rating counts. A skip or note alone does not. Each axis needs at least two of its three ratings, and a point requires both axes.

| Axis | Agreement moves toward the negative end | Agreement moves toward the positive end |
| --- | --- | --- |
| Economic | Questions 4 and 11, left | Question 9, right |
| Social | Questions 6 and 10, libertarian | Question 5, authoritarian |

Drafts still store version, status and answers. Submitted maps store version and status, with question IDs and ratings on the nodes. The [Worker](../worker/account-policy.mjs) prevents changing the version of a saved questionnaire and rejects supplied definitions or keys. [Community starts](../worker/community-workspace.mjs) require the enabled version and current settings. [Former members’ work](../worker/community-retained.mjs) uses the original definition to recover draft wording. No schema change, live data access or deployment was needed.

## Verification

All **147 local release checks** passed, covering 27 application tests, 73 account tests, one standalone export, 43 browser walkthroughs and three build checks. Both Worker bundles passed the release comparison. The focused model and compatibility tests also passed after the final check for calls with no answers.

- The [catalog test](../tests/questionnaire-catalog.test.mjs) compares the ordered pilot content and all 46,656 combinations of ratings and skips on the six contributing questions with results recorded from [8bdbcbf](https://github.com/tlrdevere/harmonious/tree/8bdbcbf90be248471fb52e38b15b7be0124dc5ab). Both unrounded coordinates, both counts and eligibility matched for every combination.
- The [portable file test](../tests/questionnaire-compatibility.test.mjs) uses fictional data in the earlier format. It passed against both revisions. It covers the original draft, repeated submissions, later answers, Philosophy, custom wording, citations, comparison conversations and independent copies.
- Tests for [personal accounts](../tests/questionnaire-accounts.test.mjs), [communities](../tests/community-questionnaire.test.mjs) and [retained work](../tests/community-retained.test.mjs) exercise invalid versions, untrusted fields and permission boundaries.
- In an additional browser walkthrough, the earlier standalone app saved a private draft at 1,366 pixels. The new app at 390 pixels resumed four ratings and a note, then submitted the same map. Both apps displayed economic −7.5 and social 2.5, with two ratings per axis and 26 questions left to answer.
- An isolated experiment loaded fictional definitions in memory. A version with identical questions and no scoring key produced no point. The Worker rejected a switch to that version and accepted the original submission. These definitions exist only in the experiment.

Chromium used local HTTP. Direct opening from disk and physical phone testing remain unverified here. The six preview cases passed for Map, Compass and Discussion at 390 and 1,366 pixels.

To repeat the automated checks, follow the [environment setup](release-checks.md) and run from the repository root.

```sh
node scripts/verify.mjs --preflight
node scripts/verify.mjs
node scripts/build-preview.mjs
node scripts/check-preview.mjs
```

## Next decision

Choose the first map-only questionnaire for Phase 6C. The proposed [Local participation example](phase-6-questionnaires.md#what-to-try) has four statements, one per frame. Keep it available in List without a Compass point. A person can still start a blank map.

Before enabling new account writes, check older clients and the database rules that currently allow only the pilot. Canvas, Outline, interaction summaries and retained work use the shared five-point labels. A different scale would also require passing the version to those displays. The [release rehearsal](phase-6-questionnaires.md#6g--rehearse-compatibility-and-privacy) and any live rollout remain separate.
