# Phase 5G · Oak Street pilot rehearsal

**December 18 follow-up.** The [new rehearsal](post-roadmap-readiness.md#1-simultaneous-community-saves) improved independent private saves from four to eight first-request successes out of eight. The [retention decisions](retention-and-deletion.md) remain open. The original results below are the Phase 5 baseline.

December 17, 2026 · `feature/phase-5-communities` · [Phase 5 plan](phase-5-communities.md) · [Release status](deployment-status.md)

**Recommendation — keep real invitations on hold.** The fictional pilot worked from joining to leaving. The privacy checks passed, including the case where a private reply creates a shared node. Four of eight simultaneous saves in one community needed a second request. The live service still needs a separately approved upgrade and operational checks.

This was a local rehearsal with fictional accounts. The public site, signup rules, hosted database and release controls stayed unchanged. No mail, invitations to real people, participant exports, backups, new services or purchases were involved.

**Scheduling update.** The owner deferred the [save, retention and release follow-ups](next-work-plan.md#return-after-the-roadmap) until after Phase 8. Real invitations remain on hold.

## Follow Sam and Lee

1. **Join without sharing.** Alice creates two communities. Sam already has a personal map and adds a private one to River Club. Sam [reviews the invitation](phase-5g/invitation.png) to Oak Street. The review identifies Alice, describes who can see shared work and explains how to leave. Sam accepts and sees an [empty library](phase-5g/arrival.png) with a choice of questionnaire, blank map or browsing.
2. **Choose an audience.** Sam answers four questions and adds a note. The [result is private](phase-5g/private.png). Neither Lee nor Alice can see it. Lee builds a map from scratch. Sam [reviews the audience](phase-5g/share.png) and shares *Getting around* with current and future Oak Street members. Lee can now open [Sam’s point and answers](phase-5g/compass.png).
3. **Ask about a specific node.** Lee compares the two maps and [asks who would benefit](phase-5g/question.png) from free bus rides. Sam answers on a phone and adds *Test free rides on two evening routes* to the shared map. Alice can see the node. Only Sam and Lee receive the conversation. Lee opens the reply in Activity, reloads, visits the new node and returns to the same message.

   ![Sam’s phone distinguishes the private reply to Lee from the new node visible to Oak Street.](phase-5g/reply.png)

4. **Leave the group.** Lee makes a private copy before Sam [confirms leaving](phase-5g/leave.png). Sam can read the original map and note under [Past work](phase-5g/past-work.png). The conversation is closed. Sam’s personal library and River Club map remain available.
5. **Revisit an old link.** Lee opens the earlier Activity link in a fresh 320-pixel browser. It yields no message, preview or original map. Lee can still open the [independent copy](phase-5g/copy.png). A desktop link can carry the Canvas setting, so Lee selects Outline on the phone.

## What needs attention before invitations

- **Simultaneous saves.** Eight authors started from the same version in one community. Four saved on the first request. Four reached the limit of four automatic attempts and received a conflict. All four succeeded on their next request. All eight maps stayed private, and repeating each request produced no duplicates. This synchronized burst tests a difficult case. It does not estimate how often people will encounter it.
- **A misleading warning.** We simulated four consecutive conflicts during a single attempt to create a map on a phone. Focus moved to the [warning](phase-5g/retry.png) and the form kept the entered name. Tapping **Create map** again saved exactly one map. “This item changed” is confusing for a map that has never been saved. Before a group exercise, distinguish a busy community from a genuine competing edit and give people a clear retry action. Retest both cases while preserving access checks and preventing stale edits from overwriting newer work.
- **What happens after leaving.** I recommend keeping the member’s own work read-only until they delete it or close their account. Confirm whether deleting that work should also erase both sides of closed conversations, as it does locally. Agree how long to retain closed conversations and administrative records, and explain any provider retention. Independently copied material stays with its new owner. [Account closure](phase-5f-safety.md) remains a rehearsal.

## Verification

**All 143 local release checks passed.** The run covered 24 application checks, 73 account checks, one standalone export, 42 browser checks and three build checks. The additional PostgreSQL and rollback rehearsals below ran separately. All cases used disposable data.

The browser walkthrough used Chromium with keyboard controls on a 1366-pixel desktop, including Canvas and Outline, and touch controls at 390 and 320 pixels. Browser and database fixtures substituted for real sign-in and network services.

| Area | Observation |
| --- | --- |
| [Full journey](../tests/community-pilot-browser.test.mjs) and [isolation](../tests/community-pilot-isolation.test.mjs) | Checked distinct text and IDs across two communities, personal downloads, search, Activity previews, unread counts and site inspection. Signed-out visitors, outsiders, blocked people and removed members saw no protected content through those paths. A member could not export a community through the personal download control. |
| [Membership](../scripts/rehearse-community-membership.mjs) and [questionnaire](../scripts/rehearse-community-questionnaire.mjs) | Concurrent admissions created no duplicate membership. Revocation stopped subsequent acceptance. Ownership changes left one active owner. Competing changes to questionnaire availability committed once. |
| [Conversations](../scripts/rehearse-community-conversations.mjs) and [blocks](../scripts/rehearse-community-contacts.mjs) | Two comparison starts produced one pair. A block or withdrawal ahead of a reply left no new node, idea, reply or alert. Restoring access allowed the reply and its intended alert once. Removal rejected queued saves. Two simultaneous deletions of retained work committed once. No deadlocks were observed. |
| [Workspace size](../scripts/rehearse-community-workspace.mjs) | The small community’s database response was 2,064 bytes with both 100 and 100,000 unrelated maps. Local reads took 12.3 and 10.9 ms. With 1,204 selected maps and one profile, the pages held 1,000 and 205 records (378,405 and 77,613 bytes). The first page took 41.1 ms. These are single local samples. |
| [Concurrent writes](../scripts/rehearse-community-retries.mjs) | Of eight simultaneous saves across two groups, one per group succeeded immediately. All six remaining writes succeeded on fresh reads. A genuinely stale edit still failed. The separate eight-author test above used the Worker, Supabase store and local PostgreSQL in **one** group. |
| [Database upgrade](../scripts/rehearse-migrations.mjs) | Twice, PostgreSQL 17.7 applied nine Phase 4 and six Phase 5 migrations over the recorded 22-migration baseline. All 226 fictional records and generation 16 survived every step. Permission checks passed. On 101 private maps the earlier save method worked and rejected a stale update. |
| [Rollback](../scripts/rehearse-community-rollback.mjs) | Both current builds handled writes and replays across versions. With communities off, each current build and the Phase 4 build refused 12 community requests. All three preserved personal saves, clean downloads and blocks. All 11 community tables stayed unchanged. Re-enabling preserved the block, maps and questionnaire settings. |

The browser checks also cover [two tabs with one login](../tests/community-tabs-browser.test.mjs), [interrupted saves and old Activity links](../tests/community-conversations-browser.test.mjs), [lost access while sharing](../tests/community-workspace-browser.test.mjs), [admin inspection](../tests/community-safety-browser.test.mjs) and [changes of account](../tests/community-retained-browser.test.mjs).

The six standalone preview cases passed at 390 and 1366 pixels over local HTTP. These demos use fictional maps. They do not provide signed-in community access.

## Release decision

**Keep the existing beta running.** After the following checks and a separate owner decision, start with one small group, one organizer and a named safety contact. Keep wider publication separate.

1. **Resolve the [Phase 4 release](phase-4-release-readiness.md#progress-on-the-five-steps) first.** Verify the active Cloudflare version, deployment triggers, permissions, alert delivery and maintenance controls. Reconcile the hosted migration history before planning the nine Phase 4 and six community upgrades separately. The last verified live count was 22. The [promotion script](../scripts/promote-beta.mjs) still rejects the 37-migration tree and unexpected settings. Leave that protection in place until a reviewed release explicitly supports the intended schema, settings and fallback.
2. **Agree on privacy and recovery.** Confirm retention and deletion above. Explain that a display name can appear to other signed-in beta participants and that future group members can read current shares. Provide a private way to reach the site administrator while built-in reports stay off. The separate testing site and one-time backup remain deferred. There is no verified live recovery point. Switching versions cannot restore lost records.
3. **Check real use before inviting anyone.** Resolve the busy-save warning and repeat the simultaneous save and access-change tests. With separate authorization, verify email sign-in, private saves, sharing, blocking and alerts on the intended site. Test on iPhone Safari and Android Chrome, with a desktop keyboard and with assistive technology. The local timings exclude hosted network latency, provider limits and human response time.
4. **Limit the first group.** Keep existing beta signup rules. A reviewed pilot configuration would need the selected verified organizer in `COMMUNITY_CREATOR_IDS`, a strong server-only `COMMUNITY_INVITE_KEY` and the designated moderator. Deliver a seven-day, one-use code privately to each intended verified address. Community access requires `COMMUNITY_MAPS=enabled`. Removing creation rights alone leaves existing memberships active.
5. **If anyone sees the wrong audience, stop the pilot.** Turn `COMMUNITY_MAPS` off, confirm community routes are unavailable and personal saves and blocks still work. Check both the current and fallback versions before resuming. This rehearsal kept the upgraded schema in place. It did not test a live deployment or a database restore.

## Reproducing the checks

[Rehearsal ce3787d](https://github.com/tlrdevere/harmonious/commit/ce3787d3a0353d0dfbd9b533a66606d042e5b8e3) uses the unchanged application, Worker and migrations from [8d2eeed](https://github.com/tlrdevere/harmonious/tree/8d2eeeda747be62448905e0ffac55a41c9b65e8f). The earlier application came from [Phase 4 at 5ac881b](https://github.com/tlrdevere/harmonious/tree/5ac881b2ddb107c53a74bb9c9f02b543e66e466f). Migration tree `7c2c23aee7c7df198a1932d83cd27f9682ce8355`.

| Local Worker build | SHA-256 |
| --- | --- |
| Primary | `260ef66bedc3bb4542194acfd22fd7778a6ddc7d446889804cf9624b9e032a80` |
| Strict saves | `9d544cce273d098424fc5590fb7e755dfc0312597efc7f277c2c07f1b21035f3` |
| Earlier Phase 4 | `6f587d6d9904cfc738a1a1cbda60f71d7c598e0fd1772e37878ca79b6f4bd7ad` |

Use a checkout containing the Phase 4 commit and the [release-check dependencies](release-checks.md). This run used Node 24.22.3, Python 3.12.14 and Playwright 1.62.1 on Linux. The rollback test uses Git, tar, Miniflare, PGlite and Chromium. The database scripts use the local Docker sandbox. Keep `--upgrade-only` to skip backup, restore and Auth. No hosted credentials are required.

```sh
node scripts/verify.mjs --preflight
node scripts/verify.mjs
node scripts/build-preview.mjs
node scripts/check-preview.mjs
node scripts/rehearse-community-rollback.mjs
node scripts/rehearse-migrations.mjs --upgrade-only
node scripts/rehearse-community-saves.mjs
node scripts/rehearse-community-membership.mjs
node scripts/rehearse-community-workspace.mjs
node scripts/rehearse-community-retries.mjs
node scripts/rehearse-community-questionnaire.mjs
node scripts/rehearse-community-conversations.mjs
node scripts/rehearse-community-contacts.mjs
```

For a focused repeat, run `node tests/community-pilot-isolation.test.mjs` and `node tests/community-pilot-browser.test.mjs`. Set `HARMONIOUS_PILOT_SCREENSHOTS` to a local directory such as `build/pilot` to capture screenshots during the latter run.
