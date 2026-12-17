# Phase 4F · Release decision for projectharmonious.app

December 17, 2026, New York · Worker `1993b77` and service permissions `48152f5` on `feature/phase-4-public-readiness` · Initial assessment at `49ac685` · [Last recorded application release](deployment-status.md) at `e0c9edb`.

**Keep the existing beta running. Hold the software upgrade.** The address works for the owner. Moving the site to the new address kept the existing application and database. The improvements below are still in development.

**Step 1 is complete locally.** The unsafe historical fallback has been replaced in development. The owner can inspect currently shared maps from a separate read-only view when explicitly designated. Report submission stays off. Blocking remains mutual for normal use. The scenario concerns future blocks once this feature ships.

## Progress on the five steps

| Step | Verified | Still needed |
| --- | --- | --- |
| 1. Privacy and rollback | All 120 release checks and six preview checks passed. Both builds protected blocks and admin access. | Confirm the designated owner and the actual serving version before deployment. |
| 2. Separate testing | [Harmonious staging](phase-4-staging.md#staging-database-verification) is healthy on Supabase Free with 31 verified migrations. Three invitation-only builds passed local Wrangler dry runs. | Connect the separate test Worker and verify hosted email and database operations. |
| 3. Devices, mail and alerts | Twelve additional Chromium checks across six sizes and two text scales, simulated rotation, delivery to a local mail sink and [failure alerts](phase-4-monitoring.md) passed. | Physical devices, assistive software, external email delivery, real alert destination and scheduling remain unverified. |
| 4. Recovery | Both encrypted recovery drills passed. Blocks survived, private content stayed hidden and the pending test report was excluded. All nine pending changes preserved the 226 fictional records during the local rehearsal. | A fresh recovery point for the beta needs an approved private destination, a separate recovery key, direct database access and verification. No participant data was exported. |
| 5. Publish | Both builds passed 98 simulated post-release checks each. The workflow rejected mismatched bundles, admin IDs and extra permissions. The migration guard stopped all three operations before contacting a provider. | Obtain the hosted evidence, verify the active deployment and automatic build settings, then follow the release sequence below. No merge, hosted migration or release occurred. |

**Next step.** Arrange access limited to the staging Worker. Keep the existing beta running. Stop before any expense.

### Current staging evidence

At `48152f5` the new [service grant correction](../supabase/migrations/20261217010000_service_table_permissions.sql) passed hosted permission checks. The staging database has 31 migrations, the beta has 22 and the release guard remains unchanged. Sixteen focused local suites passed, including the new hosted-grant regression and both Worker variants. The 22-to-31 migration drill preserved 226 fictional records. The current encrypted recovery drill verified the block and admin rules. Local email sign-in and private saves survived a second login. Hosted sign-in and saves remain untested.

### Earlier evidence for the Worker build

- The [fallback rehearsal](../scripts/check-fallback.mjs) ran the primary and strict versions against a single migrated database with 1,001 fictional participants and 1,103 maps. Both directions preserved independent copies, recent saves, two-way and reciprocal blocks, revoked facilitator grants, private messages and Activity restrictions. Only the designated owner could inspect current shares. The fallback covers independent-save failures. Shared defects require maintenance and repair.
- The primary SHA-256 is `480858e6fb76ecafef8b1a8eebb372862f57d5d61dcedb03758211029691a160`. The strict fallback SHA-256 is `f85cae1540a1d079521b201f9d431fda6cae6c11ccd64d58669b553c8abd1746`. The [packaging check](../scripts/verify-release-pair.mjs) verifies both digests and the precise difference between them. After tightening this check, a separate run rejected a stale manifest, swapped bytes and a modified bundle with a matching digest. The full local report is `build/verification/2026-12-17T04-20-33-690Z-234174/summary.json`.
- With all 30 migrations, isolated Supabase Auth and a local SMTP sink, signup and returning sign-in used **Confirm signup** and **Magic Link** respectively. Both templates delivered a numeric code. Reusing either code failed. A private edit was present in the second session. Revoking the other session blocked renewal and left the current session usable. No mail left the sandbox.
- The full recovery rehearsal restored and verified the 22-migration fixture in 7.7 seconds and the 30-migration fixture in 9.7 seconds. The latter covered a member blocking the owner, the owner's restricted shared view and an omitted pending report. These timings exclude hosted provisioning, retrieval, traffic changes and any review of later work.

## What members would get

| Area | Changes since Worker 73 | Keep in place |
| --- | --- | --- |
| Large libraries | Remove the installation-wide 100-map and 500-member limits, load relevant records in pages, and allow independent edits without overwriting a competing change. | Existing accounts, map IDs, links, ownership and conflict checks. |
| Mobile and discussions | Edit children beside the parent in Outline. Open a conversation at its original claim and reply with a new or existing node. | Desktop Canvas and existing conversations. Phone testing focuses on Outline and conversations. |
| Getting started | “Think together. Act together.” homepage, guided questionnaire, return to skipped answers on the same map, and clearer Library and Compass navigation. | Blank maps and signed-in browsing remain available. Guests cannot explore member maps. |
| Privacy and accessibility | Review or withdraw shares, keep private discussions within the pair, recover interrupted sign-in, sign out other devices, block members and improve keyboard access. | Independent copies survive withdrawal or blocking. Admin inspection is limited to current shares and specifically submitted evidence. |

The U.S. questionnaire, Compass, Outline and Activity already existed. No new audience, group discussions, Ideas page, self-service account deletion, custom mailboxes or hosting migration is proposed. Keep Cloudflare Workers, Supabase Auth and PostgreSQL, and the current email provider. Keep the existing signup and CAPTCHA settings for this upgrade.

Public signup already lets people who join tomorrow see earlier shared maps, including notes. Before inviting a larger audience, let members review shares and explain copies. Require fresh consent per map for any distinct public audience. Never publish a private conversation by widening map access. See [existing audiences](phase-4-public-readiness.md) and [account closure](phase-4b-accounts.md).

Before offering account deletion, verify removal of the account and its data, with existing contributions on other people's maps retained as `[Deleted User]`. Confirm the proposed removal of both sides of a private conversation tied to a deleted map. Rehearse interrupted closure, revocation, provider retention and recovery without recreating a deleted account.

## Original findings at `49ac685`

The following comparisons explain why the previous versions remain unsuitable. The fixes described above supersede the original recommendations.

### 1. A rollback could reveal blocked content

In a disposable database, one member shared a map and had a comparison with a second member. Both the map and discussion were initially visible. After a block, the development version hid both. We queried the same database as the second member using the account code from two earlier revisions.

| Account code | Shared map after block | Comparison after block | Decision |
| --- | --- | --- | --- |
| `49ac685` | Hidden | Hidden | Expected behavior |
| `e0c9edb`, Worker 73 source | Visible | Visible | Unsafe after blocks, also restores the old limits |
| `97e4ebd`, previous fallback | Visible | Visible | Unsafe despite passing the larger-library tests |

These were local source comparisons. They did not access the live Worker or any real conversations. Keeping the block records in the database is insufficient if the application ignores them.

**Original recommendation.** Build and retain a known, independently tested fallback that enforces the same privacy policy on the upgraded database. A useful option is the current access policy with the earlier, stricter save path. Exercise the packaged versions in both directions on the same fictional data, including a new edit made after switching. Test both sides of a block, direct links, stale tabs, replayed saves, Activity, revoked facilitator rights, independent copies and a third member. Repeat above both former limits. Verify that switching back preserves new edits, grants and blocks. Until this passes, use a maintenance screen if the upgrade fails.

### 2. Blocking the admin could prevent moderation

The original [account service](../worker/member-safety.mjs) used the same permission for reviewing reports and inspecting a shared map after a block. Inspection failed without `REPORT_ADMIN_ID`. The normal blocked view stayed hidden. The previous deployment workflow accepted exactly nine settings and excluded that one. The revised [deployment workflow](../scripts/promote-beta.mjs) verifies an independent moderation designation.

**Original recommendation.** Separate the owner's read-only inspection of currently shared maps from accepting reports. Require explicit server-side authorization of the verified, non-test owner. Keep ordinary browsing subject to blocks, even for the owner. Align the Worker, interface, staging configuration and deployment checks. Test missing, mismatched and changed identities, an owner blocked by a member, withdrawn shares, private maps and unrelated messages. No other account should gain access.

Keep the [report inbox](phase-4c-safety.md) off until the owner agrees to handling and response times, urgent issues, appeals, retention and the loss of pending reports during recovery. Rehearse scheduled deletion and verify that expired rows are removed. The proposed 30 days has not been approved. Reports go only to the owner, including a report about the owner when the sender explicitly agrees to send it directly. The inbox is separate from email alerts.

## Cost and decision points

| Decision | Recommendation | Cost and authorization |
| --- | --- | --- |
| Prepare the two fixes | Completed locally with the migration guard intact. | $0 additional hosting cost. No provider changes. |
| Rehearse separately | Use one invitation-only test Worker and a fresh Supabase project with fictional accounts, separate secrets and restricted mail delivery. | Supabase quoted $0 per month and the test database was created. Confirm Worker and mail allowances before use. |
| Protect real data | Keep the owner's current backup deferral. Before changing the database, propose one fresh encrypted recovery point with a verified restore. | Agree on storage, access, key custody, cost, deletion date and recovery time first. No paid plan or recurring backup is assumed. If declined, postpone the database upgrade. |
| Detect failures | Rehearse alerts to the owner and agree on a backup contact and response plan. | Check monitoring, email and capacity allowances. No monitoring subscription or alert address has been configured. |
| Publish the beta | Review the final evidence, exact version, interruption window and fallback with the owner. | Obtain explicit approval for the database change and the application release. Widening participation is a separate decision. |

The Supabase organization remains on Free with two active projects and two inactive projects. Keep the inactive projects untouched.

## Release sequence

1. **Verify the release pair.** Rerun the permanent regression checks on the exact proposed revision. Review the Worker build, nine SQL files, account policies, release scripts and dependencies. Store tested release and fallback artifacts with their digests in restricted storage. Keep credentials out of Git.
2. **Reconcile the current site before merging.** Check the Cloudflare deployment serving all traffic, latest upload, active configuration, domain routes and original build evidence. Resolve any version or build discrepancy below. Verify that direct Cloudflare builds cannot publish on a push to `main`. The [manual release workflow](cloud-deployment.md) controls only its own actions. Confirm protected GitHub production access, review the current remote tip and run hosted checks on the exact proposed code. Stop if the source, settings or trigger changes unexpectedly.
3. **Rehearse the upgrade on approved [staging](phase-4-staging.md).** Isolate app, database, mail, identities and secrets. Test a fresh install and a populated 22-to-31 upgrade with synthetic data. Check locks, permissions, session expiry, code delivery and retry limits, sign-out on other devices, new and returning accounts, independent and conflicting saves, withdrawal, blocks and admin access. Run the fallback and recovery drills. Check actual phones, software keyboards and screen readers using the [device checklist](user-testing-checklist.md). Confirm reliable maintenance controls that allow operator checks while preventing public access.
4. **Prepare operations.** Test the [availability check](phase-4-monitoring.md) first in staging. A proposed starting point is every five minutes for the homepage, startup script and signed-out session with the expected signup mode. Alert after two failed checks, on a missed run and on recovery. Treat unexpected account access or signup changes as urgent. Keep status and timing only. Check aggregate save errors, email failures, rate limits, database capacity and Worker resource limits. Test the alert path. Set an agreed stop time from the rehearsal, including verification and workflow time.
5. **With approval, begin maintenance.** Announce the interruption and ask members to save work. Pause public app access, Auth changes and background jobs. Even opening a workspace can initialize data. Keep a single authorized operator. Verify the project and migration history again. Record counts, fingerprints, schema, revision and counter positions privately. Obtain a fresh approved [recovery point](recovery.md) and prove it restores in an isolated environment with the same account IDs and access rules. Keep real data out of development and fictional staging. Stop if any prerequisite fails.
6. **Apply and verify the database work separately.** Apply each reviewed migration in order in its own transaction with bounded lock and statement waits. Record the actual provider migration ID and check the original data and schema after every step. Verify permissions and the new tables below. Halt on drift, timeouts or unexpected access. Keep maintenance in place during review.
7. **Release the reviewed build only.** After independent verification of all nine changes on the beta, update `reviewedMigrations` and its [test](../tests/promote-beta.test.mjs) to the verified tree. Review the final commit, rerun all checks on protected `main` and confirm the Worker bytes match the rehearsal. The owner runs **check** with provider verification, reviews the result, then authorizes **deploy**. The workflow switches 100% of traffic. It does not roll back automatically. Provide a tested path for the workflow and operator to verify the deployment during maintenance.
8. **Verify before reopening.** Check actual serving version, release digest, assets, access restrictions, sign-in, prior maps, a reversible private save and reload, blocking and moderation with designated accounts. Verify the canonical domain, harmless old bookmarks and `www` deep links. Reopen only when checks pass and the operator can respond. Watch errors and alerts through the agreed observation period. Record the deployed IDs, results, recovery coverage and any exceptions in [deployment status](deployment-status.md).

**If a check fails**, keep the site closed and identify the active version and last successful transaction before retrying. Before any SQL change, resume the unchanged beta only after verifying it. After any partial change, review the exact database state and use a tested compatible version or repair forward. After new writes, prefer switching application code while preserving the latest database. Never blindly reverse SQL or reactivate a version that ignores blocks. A full restore requires a separate decision about lost work. Reconcile later blocks, withdrawn shares, permission changes, account closures and sessions before reopening. Keep member reports out of archives and logs.

## Original technical evidence at `49ac685`

### Release baseline

- The remote `main` tip was `87b3129`. The local review revision `49ac685c2b00f38f3ee915fc32c4f86510caa886` was 70 commits ahead. Compared with `e0c9edb`, 289 files changed, including 49 client files, nine Worker files and eight migrations. Local development and hosted releases are separate.
- The recorded Worker 73 SHA-256 starts with `2fcffe8c`. A local rebuild from its source produced `9ecc3242`, consistent with the [earlier discrepancy](production-readiness.md). This cannot identify today's deployed bytes. The owner changed `APP_ORIGIN` in Cloudflare, which may have created a later version. The workflow recognizes the recorded version ID or a later release tagged `harmonious-main`. Review any intervening upload and its provenance before trusting it.
- The local candidate Worker SHA-256 is `e5b9f112e17ed29172b3257931c52849b637c9d99bea2a408b57e400e288fe0b`. The migration guard expects `716ae060e5778bb1fedd9c13622e2717681fa1e9`. This revision contains `70812d282fe9b359c9bb89ac9bea5bce2a03c79f`. With simulated workflow inputs, both operations stopped at the migration check with zero provider requests. Do not bypass it.
- The owner reported success on the new domain, including account access and the `www` homepage redirect. No authenticated live walkthrough, Cloudflare configuration audit or provider restore was performed as part of this review. Verify Auth Site URL, allowed redirects and the former Worker address independently. Keep one app origin and avoid forwarding credentials or API calls through aliases.

### Database review

Read-only Supabase metadata showed a healthy Free project on PostgreSQL 17.11.0.003. The first 22 migration names match in order through `questionnaire_consent`. The hosted entry is `20261209174545` and the local file is `20261209000000`. Matching names do not establish identical SQL. Review the actual history before applying anything. No participant rows or counter values were read.

All nine hosted application tables had row security enabled and the tested browser roles had no direct table or column access. All 40 application functions checked were invoker functions executable by the service role and unavailable to those browser roles. Excess counter privileges remain on the beta. Recheck inherited and direct grants after the correction.

| Order | Pending file in [supabase/migrations](../supabase/migrations/) | Verify |
| --- | --- | --- |
| 1 | `20261215010000_deleted_map_lookup.sql` | Lookups respect removed maps and existing references. |
| 2 | `20261215020000_scoped_accounts.sql` | An account reads its permitted workspace across pages. |
| 3 | `20261215030000_scoped_activity.sql` | Alerts and counts respect current access. |
| 4 | `20261215040000_scoped_facilitation.sql` | Delegation is limited to authorized records. |
| 5 | `20261215050000_independent_saves.sql` | Independent edits succeed and stale competing edits fail. |
| 6 | `20261215060000_sequence_permissions.sql` | Remove extra browser privileges on the audit counter and service update rights on both counters. Preserve required usage and reads. |
| 7 | `20261216010000_member_blocks.sql` | Blocks start empty, remain private and revoke access in both directions. |
| 8 | `20261216020000_member_reports.sql` | Reports start empty, stay private and expire according to policy. Submission remains off. |

Target the complete 30-migration schema even when report intake is disabled. Compare the [permission contract](../tests/security-database.test.mjs) on 11 application tables, two counters and 59 functions against the actual hosted results. Include row security, column privileges, fixed search paths, worker-only execution and browser denial. Verify both safety tables directly for emptiness. Reports are intentionally excluded from independent backup statistics.

### Local verification with fictional accounts

Preflight and all **117 of 117** checks in `node scripts/verify.mjs` passed on Node 24 and Python 3 with Chromium. The ignored local report is `build/verification/2026-12-17T00-21-31-205Z-176852/summary.json`. The separate historical rollback comparison exposed the privacy failure described above. It is outside the standard suite.

| Check | Observation and limit |
| --- | --- |
| `node scripts/rehearse-migrations.mjs` | PostgreSQL 17.7 and Supabase Auth 2.186.0 in an isolated sandbox. All eight transactions preserved the 226 fictional application records, original table fingerprints, column signature, generation 16 and two counter positions. With 101 private maps, saves worked across the strict and independent paths and rejected a stale edit. The initial archive restored and verified in 7.1 seconds. |
| `node scripts/backup.mjs drill --worker-73` and `node scripts/backup.mjs drill` | Restored 11 and 12 archived tables respectively, with two counters in both. Verified three password sign-ins, a simulated email code and recovery of a deleted idea without losing newer work. Restore and verification took 7.7 and 8.2 seconds locally. These times exclude obtaining a hosted environment, retrieving the archive and key, actual email delivery and switching traffic. |
| Additional safety rehearsal | Seed a shared node and comparison with the [recovery fixture](../tests/recovery-fixture.mjs). Submit one report, block the other member and owner, compare the three versions above and restore the encrypted fixture in a separate database. Both blocks survived, the comparison stayed hidden, and only the owner could inspect the shared map. The one pending report disappeared. This exclusion prevents a restore from bringing resolved evidence back into the queue. |
| `node scripts/check-fallback.mjs` | The older `97e4ebd` version passed 1,001 participants, 1,103 maps, four strict saves and 19 page continuations. That test does not establish safety after a block. |
| `node scripts/measure-worker.mjs` | The packaged Worker opened a private workspace, read Activity and saved at 101, 1,000, 10,000 and 100,000 installation-wide maps. The largest fixture had 10,000 fictional participants. Precomputed provider responses exclude database execution, actual network latency and concurrent users. |
| Preview and deployment rehearsals | Six local Chromium walkthroughs passed across 390 and 1366 pixels. All 98 release verification requests and three public-mode availability requests passed against the packaged Worker in memory. The separate offline invitation-only availability check also passed. No external alert was sent. |

These results provide no guarantee about production capacity, deployment time or recovery time. Live backups remain unverified and deferred. Continued operations on the current beta carry a risk of permanent data loss.
