# Phase 5C · Community maps and sharing

December 17, 2026 · [Implementation f0223ef](https://github.com/tlrdevere/harmonious/commit/f0223efe3a772d6d33072f4396b7a445730c478c) · `feature/phase-5-communities` · [Phase 5 plan](phase-5-communities.md)

**A map belongs to one space.** In the walkthrough Alice had three maps called “My worldview”. She shared the one in Oak Street. Bob could read it in Oak Street. He could also join River Club without seeing Alice’s private map there. Alice’s existing beta map kept its original audience.

Community access is off by default. This walkthrough used local builds and fictional participants. The live site, signup rules and hosted database are unchanged. No invitations were delivered and no paid service, staging site or backup was activated.

## Walkthrough

1. Choose **Harmonious beta** or a community in **Space**. A short reference distinguishes groups with identical names. Use the account menu in Harmonious beta to [manage memberships](phase-5b-membership.md).
2. Open the [empty Library on a phone](phase-5c/empty-phone.png). Choose **Create map** or **Explore maps**. Each new community map starts with **Only me** and three empty frames. Desktop offers Canvas and Outline. The phone walkthrough uses Outline.
3. Add nodes and optionally attach a version of a Philosophy entry. An unattached entry and later revisions stay private. A linked co-sign keeps the selected wording. An independent copy can be edited separately.
4. Choose **Share…** on a saved map. Confirm the group by name. Current and future members can see the shared map, including attached wording and subsequent map edits. If two tabs change the audience and the attachments at the same time, the older action stops for review.
5. Another member can [browse shared maps](phase-5c/explore-phone.png) and make a [private copy](phase-5c/copy-phone.png). The copy has its own map and node IDs. If the original changes before confirmation, reopen the copy dialog to review it again.
6. Open **Review sharing** and choose **Make private** to withdraw a map in one step. Other members lose access to the original. They keep independent copies. Someone who already saw the material may also have saved it outside Harmonious.

![A confirmation shows My worldview changing from Only me to Oak Street and explains who can read it.](phase-5c/share-confirmation.png)

## Switching and losing access

- An unfinished change stays in its current space. Choose **Keep editing**, **Discard changes**, or **Save and switch** when the form supports it. Finish creating a child before switching to keep that draft.
- Each switch opens a fresh page. The tab remembers the route, Library search and scroll position for each account and membership. It rechecks access before restoring a view. Map content and form drafts stay out of this navigation storage. Community imports and workspace downloads are disabled. Personal downloads contain only the existing beta workspace.
- The server checks membership on every request. An open community also checks when the tab regains focus or visibility, on link navigation and every 30 seconds while visible. An unsuccessful connection check offers **Retry** and blocks publication. An offline screen can still show what was already displayed.
- A confirmed removal clears the protected view, including an open form. Unsaved work can be lost. A permission change requires reopening the community. Rejoining starts a new membership without access to the old maps. The old work remains stored separately. The proposed former-member read-only view and deletion controls still need a decision before a pilot.

## What was verified

All 130 local release checks passed with Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and Chromium. The cloud environment used loopback HTTP for the demos. During the full run we tightened the checks for simultaneous edits and restored phone scroll position. We reran the affected database, policy, browser and build checks after those changes. Phone checks used simulated screen sizes. No physical device or hosted service was tested.

| Check | Result |
| --- | --- |
| [Browser walkthrough](../tests/community-workspace-browser.test.mjs) | Desktop keyboard, Canvas and Outline, 320 and 390 pixel phone layouts, duplicate names, save and discard, search and scroll restoration, two tabs, direct links, Back after removal and personal exports passed. |
| [Workspace API](../tests/community-workspace.test.mjs) and [policy](../tests/community-policy.test.mjs) | Private creation, attached versions, hidden provenance, co-signs, stale shares, retry after a lost response, blocks, withdrawal during a copy and fresh membership passed. |
| [PostgreSQL rehearsal](../scripts/rehearse-community-workspace.mjs) | Eight sessions saved across two groups. Two writes succeeded immediately and six succeeded after rechecking their group. There were no deadlocks. A stale edit and queued writes after a block, withdrawal, removal or rejoin were rejected. |
| [Older applications](../tests/community-legacy.test.mjs) | Phase 4 at `5ac881b` and 5B at `ec672fa` ran against the extended schema. Beta reading, delegated editing and deletion left the separate records intact. Disabled workspace and sharing routes returned unavailable. |
| [Database permissions](../tests/security-database.test.mjs) and [recovery inventory](../tests/backup.test.mjs) | The 34-migration candidate passed the checks for 18 application tables, two sequences and 66 functions. Backup activation remains deferred. |

In the local PostgreSQL 17.7 run, adding 100 and then 100,000 unrelated maps left the selected response identical at 1,979 bytes. Single SQL reads took 10.4 and 40.6 ms respectively. Growing the selected space to 1,204 minimal maps plus the owner profile produced two pages of 1,000 and 205 records, with no missing or repeated maps. The first page took 42.3 ms. These are individual local database measurements. They do not predict hosted performance or the cost of opening large maps on a phone.

A separate local run alternated the packaged primary and fallback Workers against the same disposable database. In both directions, a private save, exact retry, explicit share, withdrawal and removal behaved consistently. All six desktop and phone checks passed for the two existing standalone demos. Those demos contain no signed-in community access.

## Implementation and release boundary

- [Migration 34](../supabase/migrations/20261217040000_community_workspace.sql) adds workspace records keyed to a particular membership, separate from beta records and the limited [5A map proof](phase-5a-isolation.md). The proof has no real participant data to transfer. Browser database roles have no direct access.
- The [Worker](../worker/community-workspace.mjs) requires the existing community switch, verified account, invite key, active membership, permission revision and `community-workspace-v1` capability. Test logins and acting on another participant’s behalf are excluded. The [5B fixture](../tests/community-membership-fixture.mjs) supplies disposable configuration.
- Reads and saves use `/api/communities/{id}/workspace`. Sharing uses a separate `/sharing` request under the same community for one saved map revision. A Philosophy attachment also updates that revision. The database checks membership and revisions again during the transaction.
- Community questionnaires and Compass belong to [5D](phase-5-communities.md#5d--offer-a-questionnaire-and-a-community-compass). Node conversations and Activity follow in 5E. The administrator notice describes the intended safety policy. Community moderation, departure and account lifecycle checks remain for 5F. Keep entry disabled until the pilot review. No community migration belongs in the outstanding Phase 4 deployment.

### Repeat the checks

Use the [development setup](../README.md#development) and [release checks](release-checks.md). The PostgreSQL rehearsal uses disposable local Docker containers.

```sh
node tests/community-policy.test.mjs
node tests/community-workspace.test.mjs
node tests/community-workspace-browser.test.mjs
node tests/community-legacy.test.mjs
node scripts/rehearse-community-workspace.mjs
node scripts/verify.mjs
node scripts/build-preview.mjs
node scripts/check-preview.mjs
```
