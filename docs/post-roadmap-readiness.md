# After Phase 8 · Beta readiness

December 18, 2026 (New York) · `feature/post-roadmap-readiness` from Phase 8 `10baec7` · [Work plan](next-work-plan.md#return-after-the-roadmap) · [Deployment history](deployment-status.md)

**Keep the current beta running. Hold the upgrade and community invitations.** The simultaneous private-save problem improved locally. The owner left automatic deletion and administrative retention limits undecided. The live database still has 22 migrations, the candidate needs 40, and the current Cloudflare deployment could not be verified. No spending, production write, real invitation, export of member data, backup activation or change to `main` occurred.

## 1. Simultaneous community saves

Eight fictional authors in the same community each created a private map, then added a node to their own map. Each burst deliberately started from the same community revision. The [rehearsal](../scripts/rehearse-community-retries.mjs) runs the account handler and store against disposable PostgreSQL 17.7 through a local SQL adapter. It simulates authentication. Counts exclude manual retries and the later replay checks.

| Action | Phase 8 first requests saved | Candidate first requests saved | Worker reads per burst | Worker commit attempts per burst |
| --- | ---: | ---: | ---: | ---: |
| Create separate private maps | 4 of 8 | 8 of 8 | 26 → 8 | 26 → 8 |
| Add a node to each | 4 of 8 | 8 of 8 | 26 → 8 | 26 → 8 |

Two consecutive candidate runs passed. Replaying all 16 requests in each run left exactly eight maps and no duplicate additions. A stale edit to the same map failed. Withdrawing a share forced a fresh check. Removing the author stopped the write. No deadlocks occurred. The counts describe calls from the Worker. The database can still re-read under lock, and these figures do not predict hosted throughput.

### What changed

- For an eligible original private map and its ideas, [migration 40](../supabase/migrations/20261218030000_community_private_saves.sql) fingerprints the full, single-page view the Worker validated, excluding the overall revision. The Worker keeps the fingerprint server-side. If the group revision changes, the database locks the community, checks membership and compares a fresh authorized view. Only an unchanged view permits reuse. The existing transaction still checks ownership, record revisions and the complete batch.
- Other changes, including shared maps, questionnaires, copied content, conversations and multi-page reads, retain the strict path. The [strict database rehearsal](../scripts/rehearse-community-workspace.mjs) still needed six retries in one synchronized eight-session run. The new result applies to independent private saves only.
- When the community stays busy through the automatic attempts, the app explains that changes are unsaved and offers a retry without discarding the current draft. This is in-tab protection. Closing the tab can lose an unsaved draft. A genuine conflicting edit still requires review.
- The [pilot walkthrough](../tests/community-pilot-browser.test.mjs) forced busy responses during map creation, node editing, questionnaire work and conversation entry. It also checked access, withdrawal and independent copies. See the phone views for [map creation](post-roadmap/retry.png) and [adding a node](post-roadmap/retry-node-390.png).

## 2. Retention and deletion

[Current behavior and open decisions](retention-and-deletion.md) · [Past work on a phone](post-roadmap/past-work.png)

Leaving closes the conversation for both people. It remains stored. The former member can read or delete their own past work. Confirming deletion removes both sides of the associated conversation. Independent copies on other maps survive. The app now explains these effects before the relevant decisions. The account-closure test preserves content already on other people’s maps under **[Deleted User]** where attribution is linked. Closure remains a fixture-only exercise.

The owner deferred both automatic deletion and administrative time limits. No new timer or automatic purge was added. The read-only age calculations are examples in a disposable test. Existing invitation validity and the disabled report prototype’s inbox window do not establish a retention policy. Verify provider retention and settle member disclosures before inviting people.

## 3. Release evidence

### Hosted checks, read-only

- Supabase reported the beta healthy on PostgreSQL `17.11.0.003`. The first 22 migration names match in order through `questionnaire_consent`. The last 11 timestamps differ. The hosted history ends at `20261209174545` and the local prefix at `20261209000000`. Do not replay an applied migration because its timestamp differs.
- Compared SHA-256 digests of the recorded statements against the files after normalizing line endings and trimming outer whitespace and terminal semicolons. Twenty-one matched. For `allow_shared_comparison_judgments` the digest also matched after excluding full-line SQL comments. This verifies the recorded history only. Independently check the actual schema for later drift.
- All nine application tables had row security. Neither browser role had direct table, column or application-function access. The 40 application functions used invoker privileges and were callable by the service role.
- **One counter has excess permissions.** Both browser roles have usage, select and update privileges on the facilitation audit sequence. The Activity sequence was restricted. Counter access alone does not grant access to map text. [Migration 28](../supabase/migrations/20261215060000_sequence_permissions.sql) corrects the grants locally. [Migration 31](../supabase/migrations/20261217010000_service_table_permissions.sql) narrows service table privileges. Neither fix has been applied to the beta.
- The Supabase advisory review flagged [leaked password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) as disabled. The app uses email codes. Confirm whether password paths remain available at the provider. The informational findings were nine [tables without policies](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy), expected for server-only data, seven [unindexed foreign keys](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys) and five [unused indexes](https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index). Review query plans under representative load before adjusting indexes.
- The published workspace network policy blocked public requests to the site. No Cloudflare management connection was available. This does not establish an outage. Worker 73 at `e0c9edb` is the last recorded application release. The domain change may have created another version. A clean local rebuild again produced SHA-256 `9ecc3242…`, differing from the [recorded release digest](deployment-status.md#current-release--worker-73) `2fcffe8c…`. Compare against the original restricted artifact before relying on either value. The local rebuild passed the four signed-out origin checks with a simulated redirect for the alias.

### Isolated evidence

**All 165 local release checks passed.** This included 31 application checks, 75 account checks, one portable export, 55 Chromium browser checks and three build checks. The run used Node 24.22.3, Python 3.12.14 and Playwright 1.62.1 on Linux with the local HTTP preview. The app and SQL were unchanged during the run. The revised availability, promotion, workspace and packaging checks also passed separately. The local report is `build/verification/2026-12-18T05-08-45-676Z-484321/summary.json`.

- **Database upgrade.** All 18 pending files applied in order to a 22-migration PostgreSQL fixture. All 226 fictional records survived. Both personal save paths worked with 101 private maps and rejected a stale edit. The [permission test](../tests/security-database.test.mjs) verified the 40-migration contract of 22 tables, three counters and 81 functions, including guards against writes to existing records.
- **Worker fallback.** At `d81e18a` the [packaged rehearsal](../scripts/rehearse-community-rollback.mjs) created six private maps across the two Workers and checked retries against the opposite Worker. With communities disabled, each Worker and the earlier Phase 4 build `5ac881b` denied all 12 tested community routes. All 11 community tables stayed unchanged. Personal access survived and blocks held after re-enabling. The strict fallback avoids the independent commit logic. It shares the workspace projection and schema, so a fault in either requires maintenance and repair. Never fall back to a build that ignores blocks.
- **Interface and monitoring.** Six fictional Map, Compass and Discussion previews passed at 390 and 1366 pixels. Local alert checks covered consecutive failures, a missed run, delivery failure, recovery and privacy. Actual alert receipt and physical devices remain unverified.

- **Email and sessions.** [Local Supabase Auth](../scripts/rehearse-signin.mjs) and a loopback mailbox verified numeric codes for signup and return in both public and invite-only modes. Replays and wrong codes failed. The private edit reopened under the same account. Revoking the other session prevented renewal, left the current one working and allowed logout. This exercised the templates with fictional addresses only. Hosted settings, provider limits, delivery and spam filtering remain unverified.
- **Recovery tests.** Disposable encrypted restore drills passed on the 22- and 40-migration fixtures. They included sign-in and selective recovery of one idea without overwriting newer work. The 40-migration drill also confirmed blocks, administrator inspection and report exclusion. This covers a limited fictional dataset. No live backup exists from this work. The owner deferred the separate testing site and both one-time and ongoing backups.

### Verified artifacts

The clean checkout at `d81e18a` reproduced the rehearsed Worker pair. The four signed-out origin requests passed against each packaged Worker in memory with simulated www redirects. The [offline diagnostic](../scripts/check-release-readiness.mjs) returned exit 2 as expected. It identified 22 reviewed files and 18 pending. The hosted release guard was left unchanged.

| Artifact | Digest or Git tree |
| --- | --- |
| Primary Worker SHA-256 | `210246ec452e617cbf9a9fc93db135cc711a8524a0c9b15bbcf0651a07c3de5b` |
| Strict fallback SHA-256 | `b549e21ba5f50f2eb259e321344cfe63b642b6406fc8ceebbb9315888b3879bb` |
| Reviewed migrations | `716ae060e5778bb1fedd9c13622e2717681fa1e9` |
| Candidate migrations | `b90eb2f262b6ad84d9340a55e8f535f74316ced3` |

### Reproduce the checks

See [runtime setup](release-checks.md#runtime-setup). Use Node 24, the installed test dependencies and Chromium. The optional PostgreSQL exercises require the [isolated Docker setup](recovery.md#rehearse-with-fictional-data). The sign-in script uses cached images only. Run `node scripts/rehearse-signin.mjs --help` for the pinned versions. Keep real identities, connection strings and service credentials out of these tests.

```sh
node scripts/verify.mjs --preflight
node scripts/verify.mjs
node scripts/check-release-readiness.mjs
```

The last command works offline on a clean checkout. It checks the committed SQL history, the verified build pair and a fresh rebuild. **Exit 2 means the migration guard blocks promotion.** It is the expected result for this branch. Exit 1 means the diagnostic failed. Exit 0 means only that the local check passed and the guard matches. It never establishes the state of a hosted service.

```sh
node scripts/rehearse-migrations.mjs --upgrade-only
node scripts/rehearse-community-retries.mjs
node scripts/rehearse-community-workspace.mjs
node scripts/rehearse-community-membership.mjs
node scripts/rehearse-community-contacts.mjs
node scripts/rehearse-community-questionnaire.mjs
node scripts/rehearse-community-conversations.mjs
node scripts/rehearse-community-conversations.mjs --understanding
node scripts/rehearse-community-rollback.mjs
node scripts/rehearse-signin.mjs
node scripts/check-availability.mjs
node scripts/availability-alerts.mjs
```

## Release sequence

These steps require separate release authorization. The [Phase 4 checklist](phase-4-release-readiness.md#release-sequence) records an earlier nine-file review. Use the inventory from the actual candidate for every release.

1. **Verify Cloudflare first.** Confirm the active deployment serving all traffic, latest upload, source, binding names and types, `APP_ORIGIN`, domain routes, TLS and automatic build triggers. Record IDs and digests without secrets. Dashboard changes can create a new version. The [promotion code](../scripts/promote-beta.mjs) stops on an unrecognized version. Reconcile any discrepancy before merging. The repository’s [beta workflow](../.github/workflows/deploy-beta.yml) is manual and owner-only on `main`. The [public preview](../.github/workflows/preview.yml) runs separately on pushes to `main`.
2. **Check the current public site.** From a permitted network, `node scripts/check-public-beta.mjs --public` makes signed-out GETs only. Check HTTPS, homepage, client startup module, configured public signup, uncached session and signed-out workspace denial. Verify permanent `www` redirects for the root and a deep link with its query intact. No redirects are followed. Use the revision-specific live release check only from the matching source.
3. **Agree on maintenance and recovery.** Establish a way to pause writes, account changes and jobs, monitor failure rates, reach an operator, and verify service before reopening. Test alerts to an approved destination. Review the risk that lost live work may be unrecoverable. Stop before any cost, backup or live change without authorization.
4. **Review the full database change.** Freeze the candidate. Reconcile SQL, existing privileges and schema against current hosted metadata. Rehearse the exact diff. With separate approval and traffic paused, apply only missing files in order, each in a bounded transaction. Capture the provider ID and verify the resulting schema and permissions after each step. Stop on drift, lock waits, unexpected writes or unexpected access. Verify the audit counter correction and all service grants.
5. **Release separately.** Only after independent hosted verification update `reviewedMigrations` and [its test](../tests/promote-beta.test.mjs). Rerun all checks on the exact protected revision. Confirm primary and fallback digests, owner inspection rights, disabled report submission and disabled communities. Review the provider-backed check before any approved deployment. Use the matching strict version only for a save-path failure it covers. Otherwise stay in maintenance and repair the fault.
6. **Verify before reopening.** With approved test accounts verify signup, codes, delivery, private edits and reload, logout, stale sessions, blocks, owner moderation, direct links, mobile Outline and conversations on real phones. Verify the served build, redirects and alert delivery. Record results and monitor after reopening. Decide separately about community invitations, the retention policy and wider publication.
