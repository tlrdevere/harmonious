# Phase 6 · Questionnaire choices and Compass feedback

December 17, 2026 · [Implementation 6e058f5](https://github.com/tlrdevere/harmonious/tree/6e058f5e7fc65802e053c5e1a17ff19970fd5a54) · `feature/phase-6-questionnaires` · [Roadmap](next-work-plan.md)

**Development branch only.** The participant app now offers two ways to build a map from a questionnaire. Existing maps continue to use their original questions and scoring rules. Nothing in this work changes the live site or hosted database.

| | U.S. pilot | Local participation |
| --- | --- | --- |
| What it covers | Views on U.S. issues | Whose voices shape local decisions |
| Length | 12 core statements and 18 additional statements | Four statements, one per frame |
| Result | Editable map and a Compass point with enough ratings | Editable map, always without a point |
| When shared | List and, if eligible, Compass in the same space | List in the same space |

[See the chooser](phase-6/review-chooser.png) · [Try the offline editor](https://github.com/tlrdevere/harmonious/raw/6c14349d122e7fc72e4f62033a0c87d73d228e80/docs/phase-6/Harmonious-questionnaire-editor.html) · [Authoring guide](phase-6-authoring.md)

## 6C · Starting and finishing a map

Before sign-in, preview a statement and see the length, expected output and audience. Blank maps remain available. Browsing other people’s maps requires signing in. A requested link takes priority when returning to the app.

Drafts belong to the signed-in person, the current personal or community space and the exact questionnaire version. One matching draft resumes directly. Multiple matches give the person a choice. The application can use a single eligible empty map or create a new private one. It leaves populated maps alone.

A rating, a note or both creates a node. Skipped items remain available after submission. Revising an answer preserves its node ID, so citations and conversations still lead to it. Saving a duplicate request after a lost response keeps the first nodes. The same wording in two frames has a different prompt in each.

![Local participation at phone width, with a private workspace download and four questions.](phase-6/review-local.png)

This screenshot uses a standalone file. In account mode, drafts save to the account and remain private. In a standalone file anyone holding the file can read its contents.

## 6D · Authoring and approval

The [editor](phase-6-authoring.md) supports a blank form, a copy, a new revision or a retirement proposal. Authors can review the differences, try the participant view and compare fictional results. Trial answers stay out of the saved proposal.

We chose an offline editor and administrator-signed releases. This keeps editing separate from participant access. Publishing records the author credit, reviewer, time, version and rules in a reviewed repository change. Retiring stops new starts and allows existing drafts to be finished. No administrator signing key is configured. The signing and release tests used disposable keys in isolated copies.

## 6E · Understanding a result

Open **How this is calculated** for each contributing rating, its direction, its share of the average and the reason for a missing point. In the [example calculation](phase-6/review-score.png), two economic ratings contribute −5 and +2.5. The result is −2.5. A neutral rating contributes zero and counts toward coverage. A note by itself supplies no rating.

Each axis needs two ratings. The six U.S. questions and their rules are unchanged across [all 46,656 combinations](phase-6b-compatibility.md#verification). Discovery uses accessible, shared maps from the current space. Separate questionnaires and scoring keys have separate plots, even when two results coincide. Unscored maps never appear at the center.

Owners and facilitators can choose one community questionnaire for new maps, switch it or pause starts. Members can finish prior work and decide separately whether to share each map. Leaving and rejoining creates a new membership. The previous membership’s retained work remains separate.

## 6F · Private reflection

**Review my point privately** is optional for someone viewing their own calculated point. It asks what fits, what is missing and whether seeing the ratings changes their assessment. The result shows whether all scored questions contributed. The [reflection screen](phase-6/review-reflection.png) clears when the person leaves or the result changes.

There is no feedback collection. Responses do not enter the account, map, browser storage, downloads, shared views, community summaries or moderation. The calculated point stays fixed. We have no participant evidence yet about how representative people find their points. That would require a separately consented study.

## 6G · Compatibility and privacy rehearsal

All **151 release checks** passed with Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and Chromium on Linux. The checks covered 28 application tests, 73 account tests, one standalone export, 46 browser walkthroughs and three build checks. All six separate preview cases passed for Map, Compass and Discussion at 390 and 1,366 pixels.

The Activity check was extended during the run. We reran the affected personal and community tests and the [packaged fallback rehearsal](../scripts/check-fallback.mjs) with those changes. The last build check confirmed the final artifacts matched the retested pair. The editor and signed history checks also passed separately after the approval validation was tightened.

The [new database migration](../supabase/migrations/20261218010000_questionnaire_versions.sql) distinguishes a recognized version from one that people may start. The checks cover personal and community saves, settings and revision conflicts. Earlier migrations remain unchanged.

| Check | Result |
| --- | --- |
| PostgreSQL 17.7 upgrade | Applied migrations 23 through 38 to a disposable 226-record installation built at the Worker 73 baseline. Earlier records and permissions survived. A 101-map library remained usable through the fallback. |
| Simultaneous community changes | Both version-switch orders passed under real database locks. One stale start failed. An earlier draft remained editable after the switch. No deadlocks occurred. |
| Both packaged Workers | The primary and strict-save fallback read each other’s writes with 1,001 fictional participants and 1,103 maps. The draft, replay, submission, skipped item, sharing and withdrawal tests passed. |
| Older clients | Workspace reads and Activity links ask for a refresh when a visible questionnaire needs a newer reader. Other people’s private work cannot trigger that warning. A withdrawn map leaves the old reader usable again. |
| Approval | Unknown reviewers, wrong keys, altered files, stale approvals and changes to immutable definitions were rejected. A signed fictional revision produced an additive migration and loaded in a separate app build. Its new key left earlier results untouched. |
| Browsers | Chromium checked desktop and phone layouts, keyboard controls, touch, overlapping drafts, two tabs, delayed replies and private reflection. The editor and standalone example opened without external requests. |

The two packaged artifacts were identified by SHA-256.

| Artifact | Digest |
| --- | --- |
| Primary Worker | `7eab4655a5e48ab7f9c2139ef080c139a045371be197a80edcc3f8ef351c98e4` |
| Strict-save fallback | `5b74165f934d24388a8666248bce704aa54a7e02924c0901f4bf6434bbfe7500` |

The fallback includes the same catalog and permission checks. A pre-Phase 6 server cannot safely interpret the newer version. Keep the matching pair if the change is ever released. Local HTTP and intercepted pages were used in Chromium. Physical phones and direct opening from disk remain unverified here.

## Repeat the checks

Use the [development setup](../README.md#development). The last two commands use disposable local PostgreSQL instances. The upgrade rehearsal skips backup and Auth setup.

```sh
node scripts/verify.mjs --preflight
node scripts/verify.mjs
node scripts/build-questionnaire-editor.mjs
node scripts/build-preview.mjs
node scripts/check-preview.mjs
node scripts/rehearse-migrations.mjs --upgrade-only
node scripts/rehearse-community-questionnaire.mjs
```

To try the participant flow locally, open `review/Harmonious-questionnaire.html` after verification. Choose **Start questionnaire** on the empty sample map and select **Local participation**. Try submitting one answer and returning to the other three. The [downloadable editor](phase-6/Harmonious-questionnaire-editor.html) is a separate offline tool for reviewing proposals.

## What comes next

Phase 7 tests how well the interaction process and Argument canvases help people understand one another. The owner deferred [community save retries, retention and release readiness](next-work-plan.md#return-after-the-roadmap) until after Phase 8. Keep real feedback collection, live deployment, backup activation and public community invitations separate.
