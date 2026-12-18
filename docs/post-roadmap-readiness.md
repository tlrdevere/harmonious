# After Phase 8 · Beta readiness

December 18, 2026 (New York) · `feature/post-roadmap-readiness` from Phase 8 `10baec7` · [Work plan](next-work-plan.md#return-after-the-roadmap) · [Deployment history](deployment-status.md)

**Keep the current beta running. Hold the upgrade and community invitations.** Worker 74 serves the verified Worker 73 code. Public checks passed. The owner confirmed the custom domain and disabled automatic production and preview builds. Hold pushes and merges pending [review of outstanding jobs](#live-worker-and-public-routes). The development branch now verifies the [exact Worker 74 transition](cloud-deployment.md#worker-74-transition). The [18 pending migrations](post-roadmap/migration-review.md) still block release. The owner found no successful backup listed in Supabase. No independent recovery point has been verified. No spending, production write, real invitation, export of member data, backup activation or change to `main` occurred.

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

### Live Worker and public routes

December 18, 2026 UTC · Read-only inspection from `feature/post-roadmap-readiness` at `7ebd688`. Remote `main` was `87b3129`. No push or merge occurred.

| Check | Result |
| --- | --- |
| Access | Cloudflare verified the account token as active. Authenticated GETs succeeded for the Worker, deployments, versions and code. Token policy details returned HTTP 403. No write permission was tested. |
| Traffic | Deployment `eac85c21-72e8-4a97-84be-d7f2acf79dbc` sent 100% to Worker **74** (`eee8597c-ca5a-4d8b-85c0-ebd89723abb2`). This was also the newest upload. Both readings held across the content check. |
| Source | The dashboard created version 74 on December 16 at 23:20 UTC. The change message mentions `APP_ORIGIN`. There is no release tag or commit annotation on 74. Version 73 has the `e0c9edb` commit annotation. |
| Runtime and bindings | Standard runtime, compatibility date `2026-09-08`, no flags. Nine expected bindings. `APP_ORIGIN` changed from secret to plain text and matches `https://projectharmonious.app`. `TEST_ACCOUNT_ADMIN_ID` is a plain-text UUID. The other seven are secrets. Their values and the organizer's identity remain unverified. Neither moderation nor report administration is bound. |
| Public HTTPS | All six [signed-out GETs](../scripts/check-public-beta.mjs) passed without following redirects. The homepage and bootstrap returned 200 and matched the reconstructed client bytes. The session returned 200, configured public signup, no actor and no organizer rights. The workspace returned 401. Both API responses had `no-store`. The four apex responses included HSTS and frame protection. |
| Aliases | Both `www` checks returned 301 to the apex, preserving the root and `/beta-boot.mjs?mode=check&source=www`. Cloudflare reported the `workers.dev` route enabled and version previews disabled. The former hostname was outside this workspace's network allowlist. |

**The historical bundle discrepancy is resolved.** The single JavaScript module from Cloudflare's [content endpoint](https://developers.cloudflare.com/api/workers/legacy/scripts/content/methods/get/) was hashed in memory without multipart headers. Its 1,376,078 bytes matched the [recorded Worker 73 SHA-256](deployment-status.md#current-release--worker-73) exactly. The two versions had different ETags, so we compared the module itself.

A fresh LF build of `e0c9edb` with esbuild 0.25.12 produced `9ecc32427e8b4cb30865c368c0ccaea90451e64c668ab691ebc940e99c8f6087`. The builder embeds client files as strings. Comparing their newline escapes identified CRLF in 49 of 78 files, including 11 with mixed endings. [Restoring just those line endings and rebuilding](post-roadmap/worker-73-build.md) reproduced `2fcffe8c21b56cd6d6ee5be0c55ab059334781aec4b4b715e7b04d39748e6160`. Keep exact byte comparisons for releases. No remote script, credentials or private binding values were saved in the repository.

**Old bookmarks remain a risk.** With network access disabled and fictional settings, the reconstructed module returned the shell and bootstrap on the old `workers.dev` hostname, then rejected session and workspace requests with 403. The same requests on the configured origin returned 200 and 401 respectively. A direct visit to the former hostname may look like a broken sign-in unless an upstream rule intervenes. Check the actual route from an approved network. Keep credentials and API calls on the canonical origin.

**December 18, 14:49 UTC follow-up.** The owner confirmed `projectharmonious.app` as a Custom Domain and reported setting up GitHub in Cloudflare. A fresh read-only check from `6a3cfb5` found the same deployment and newest upload, matching module and all six signed-out checks passing. Remote `main` and the feature branch remained at `87b3129` and `7ebd688` respectively. Cloudflare denied access to [build configuration](https://developers.cloudflare.com/api/builds/workers/methods/get/) and [triggers](https://developers.cloudflare.com/api/builds/triggers/methods/list/) (403) and to build history (401). A build could have started without producing a Worker version.

**December 18, 14:51 UTC · Automatic deployment risk confirmed.** The owner’s screenshot shows the Production tab of [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/) connected to `tlrdevere/harmonious`. The production branch is `main`, **Disable builds** is off and the root is `/`. A matching push can run `npm run build` followed by `npx wrangler deploy`. This bypasses the manual GitHub workflow, its migration check and the reviewed artifact pair. The [Wrangler configuration on main](https://github.com/tlrdevere/harmonious/blob/87b3129910f8de99273c6afb3c6b4308239ce26b/wrangler.jsonc) targets `harmonious-beta` and lacks the candidate’s `keep_vars` protection for dashboard variables.

The fresh read-only check at `b5379d7` found Worker 74 still active at 100% and still the latest upload. Its module digest, origin and binding types matched. All six signed-out checks passed. The API still denied the trigger and domain lists. The screenshot establishes the production configuration only. It does not show pending builds or preview settings.

**December 18, 14:52 UTC · Owner confirmed production builds disabled.** The owner completed the **Builds → Production → Disable builds** step. The read-only recheck at `b144b1f` confirmed the same active deployment and latest upload, matching module, runtime and binding names and types, and all six public checks passing. The API still denied access to build settings and triggers (403) and history (401). The owner’s confirmation applies to the Production tab only.

**Offline release checks.** Both candidate bundles reproduced their recorded digests. With network calls replaced by fixtures, check, deploy and fallback each rejected the 40-file candidate before any provider call. In a separate simulation using the reviewed 22-file tree, all three rejected the observed untagged Worker 74 ID before any write. The release code and reviewed migration tree were unchanged.

**December 18 · Initial preview settings.** The owner’s **Previews Base** screenshot showed **Builds for Preview branches** on. Cloudflare explicitly warns that builds will run with Preview URLs disabled. The configuration uses `npm run build` and `npx wrangler preview` from `/`, with `*` in the include paths. A matching push could consume build minutes. This is separate from the production deploy command. The screenshot shows no build history.

**December 18, 15:01 UTC · Preview builds paused.** The owner confirmed turning off **Builds for Preview branches**. The earlier screenshot already showed Preview URLs disabled. The Worker subdomain API independently confirmed `previews_enabled: false`. This flag controls URLs only. Both build switches are owner-confirmed. Cloudflare denied reads of build configuration and triggers (403) and history (401).

The recheck at `33fe846` found the same deployment and latest upload, 100% of traffic on Worker 74 and the expected module digest, runtime, origin and binding types. All six signed-out checks passed. No build or deployment was triggered by this check.

**Development branch safeguards, December 18.** At `7c861cb`, the promotion helper recognizes only the [pinned dashboard change](cloud-deployment.md#worker-74-transition) in addition to the original baseline and later tagged releases. The [offline tests](../tests/promote-beta.test.mjs) rejected different deployments, settings, content, copied dashboard tags, interrupted uploads and changes during the read. A separate run with the reconstructed module passed the same transition and fallback checks. The tests simulate writes locally. The release workflow on remote `main` is unchanged.

**Still open before a push or merge**

- Check queued or running jobs before pushing. A pause on new builds cannot establish whether earlier jobs have finished. Do not push a test commit.
- The [custom-domain list](https://developers.cloudflare.com/api/workers/domains/methods/list/) returned HTTP 403. The dashboard confirmation covers the apex mapping. The certificate configuration, `www` rule and former hostname still need independent review before release.
- Keep the 22-file migration guard intact. With the 40-file candidate, check, deploy and fallback each stop before the first provider request. Merge and deployment are separate decisions. A push to `main` also runs the GitHub preview workflow.
- Recheck both providers immediately before a separately approved release. Verify protected GitHub environment settings, hosted Auth redirects and email delivery, maintenance controls and recovery. No authenticated walkthrough, release workflow, message, export or backup ran against the live beta.

### Hosted database checks, read-only

- Supabase reported the beta healthy on PostgreSQL `17.11.0.003`. The first 22 migration names match in order through `questionnaire_consent`. The last 11 timestamps differ. The hosted history ends at `20261209174545` and the local prefix at `20261209000000`. Do not replay an applied migration because its timestamp differs.
- Compared SHA-256 digests of the recorded statements against the files after normalizing line endings and trimming outer whitespace and terminal semicolons. Twenty-one matched. For `allow_shared_comparison_judgments` the digest also matched after excluding full-line SQL comments. This checks migration history separately from the current schema.
- The [catalog comparison](post-roadmap/schema-comparison.sql) matched the SHA-256 digests of all eight groups against a disposable database built from the first 22 files. The 191 definitions cover nine tables, 61 columns, 42 constraints, 19 indexes, 18 user triggers, 40 functions and two sequences. There were zero policies. The query covers public objects prefixed with `harmonious_` and excludes participant rows, sequence positions, Auth configuration and privileges. A local change to a column and row security caused the expected mismatches.
- All nine application tables had row security. Neither browser role had direct table, column or application-function access. The 40 application functions used invoker privileges, fixed empty search paths and allowed service-role execution.
- **Counter and service-role privileges remain too broad.** Both browser roles have usage, select and update privileges on the facilitation audit sequence. The browser roles had no access to the Activity sequence. The service role could update both sequences and truncate all nine tables. Counter access alone does not grant access to map text. [Migration 28](../supabase/migrations/20261215060000_sequence_permissions.sql) corrects the grants locally. [Migration 31](../supabase/migrations/20261217010000_service_table_permissions.sql) narrows service table privileges. Neither fix has been applied to the beta.
- The Supabase advisory review flagged [leaked password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) as disabled. The app uses email codes. Confirm whether password paths remain available at the provider. The informational findings were nine [tables without policies](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy), expected for server-only data, seven [unindexed foreign keys](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys) and five [unused indexes](https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index). Review query plans under representative load before adjusting indexes.

[The current database review](post-roadmap/migration-review.md) lists all 18 steps and adds a read-only [effective permission check](post-roadmap/permission-comparison.sql). In the local fixture, rights inherited from other roles survived the direct corrections. Inspect effective grants after each correction. A fictional block also confirmed that Worker 74 still shows a blocked map and comparison. Keep that Worker out of the rollback plan.

### Maintenance and monitoring

Cloudflare returned no cron schedules for this Worker. Logpush was off and no tail consumers were listed. The response did not establish the observability setting. The beta database reported no `pg_cron` extension. These checks leave external jobs, automatic builds and alert delivery unverified.

The released [workspace handler](https://github.com/tlrdevere/harmonious/blob/e0c9edb060f97d4c084350148f6ab625a194429c/worker/account-api.mjs#L60-L75) can create records on the first authenticated GET. [Session identification](https://github.com/tlrdevere/harmonious/blob/e0c9edb060f97d4c084350148f6ab625a194429c/worker/account-auth.mjs#L48-L61) can also renew a session. Blocking POST and PUT alone would leave writers active.

The [offline pause and retry rehearsal](post-roadmap/maintenance.md) blocked 56 cases across four fictional hostnames. An admitted save drained. Provider Auth and queued work required separate stops. Phone Outline and desktop Canvas retained an interrupted draft through retry against the candidate, including tabs opened on the reconstructed Worker 74. A conflicting save preserved the newer map and the local draft. The old phone warning could be offscreen. Advise people to keep unsaved tabs open.

**Live controls are unverified.** No hosted pause was installed. The normal public post-deployment verifier stops on a 503 during maintenance. Prove an isolated verification path and alert receipt before authorization. Verify recovery and stop all independent writers before touching the database.

### Isolated evidence

**All 165 local release checks passed at `7ebd688`.** This included 31 application checks, 75 account checks, one portable export, 55 Chromium browser checks and three build checks. The run used Node 24.22.3, Python 3.12.14 and Playwright 1.62.1 on Linux with the local HTTP preview. The app and SQL were unchanged during the run. The local report is `build/verification/2026-12-18T06-15-47-977Z-2008/summary.json`. After adding the Cloudflare diagnostic, all 32 application checks passed separately, including the [new offline test](../tests/cloudflare-beta.test.mjs). The suite now lists 166 checks. The live diagnostic returned exit 2 for the two denied reads.

- **Database upgrade.** All 18 pending files applied in order to a 22-migration PostgreSQL fixture. All 226 fictional records survived. Both personal save paths worked with 101 private maps and rejected a stale edit. The [permission test](../tests/security-database.test.mjs) verified the 40-migration contract of 22 tables, three counters and 81 functions, including guards against writes to existing records.
- **Worker fallback.** At `d81e18a` the [packaged rehearsal](../scripts/rehearse-community-rollback.mjs) created six private maps across the two Workers and checked retries against the opposite Worker. With communities disabled, each Worker and the earlier Phase 4 build `5ac881b` denied all 12 tested community routes. All 11 community tables stayed unchanged. Personal access survived and blocks held after re-enabling. The strict fallback avoids the independent commit logic. It shares the workspace projection and schema, so a fault in either requires maintenance and repair. Never fall back to a build that ignores blocks.
- **Interface and monitoring.** Six fictional Map, Compass and Discussion previews passed at 390 and 1366 pixels. Local alert checks covered consecutive failures, a missed run, delivery failure, recovery and privacy. Actual alert receipt and physical devices remain unverified.

- **Email and sessions.** [Local Supabase Auth](../scripts/rehearse-signin.mjs) and a loopback mailbox verified numeric codes for signup and return in both public and invite-only modes. Replays and wrong codes failed. The private edit reopened under the same account. Revoking the other session prevented renewal, left the current one working and allowed logout. This exercised the templates with fictional addresses only. Hosted settings, provider limits, delivery and spam filtering remain unverified.
- **Recovery tests.** Disposable encrypted restore drills passed on the 22- and 40-migration fixtures. They included sign-in and selective recovery of one idea without overwriting newer work. The 40-migration drill also confirmed blocks, administrator inspection and report exclusion. This covers a limited fictional dataset. No live backup exists from this work. On December 18 the owner reported no successful backup listed for the beta. The [one-time recovery proposal](recovery.md#one-time-protection-for-the-22-migration-beta) is pending review. The owner deferred the separate testing site and both one-time and ongoing backups.

### Verified artifacts

Clean checkouts at `d81e18a` and `7ebd688` reproduced the rehearsed Worker pair. The four signed-out origin requests passed against each packaged Worker in memory with simulated www redirects. The [offline diagnostic](../scripts/check-release-readiness.mjs) returned exit 2 as expected. It identified 22 reviewed files and 18 pending. The hosted release guard was left unchanged.

| Artifact | Digest or Git tree |
| --- | --- |
| Primary Worker SHA-256 | `210246ec452e617cbf9a9fc93db135cc711a8524a0c9b15bbcf0651a07c3de5b` |
| Strict fallback SHA-256 | `b549e21ba5f50f2eb259e321344cfe63b642b6406fc8ceebbb9315888b3879bb` |
| Reviewed migrations | `716ae060e5778bb1fedd9c13622e2717681fa1e9` |
| Candidate migrations | `b90eb2f262b6ad84d9340a55e8f535f74316ced3` |

### Reproduce the checks

See [runtime setup](release-checks.md#runtime-setup). Use Node 24, the installed test dependencies and Chromium. The optional PostgreSQL exercises require the [isolated Docker setup](recovery.md#rehearse-with-fictional-data). The sign-in script uses cached images only. Run `node scripts/rehearse-signin.mjs --help` for the pinned versions. Keep real identities, connection strings and service credentials out of these tests.

```sh
env -u CLOUDFLARE_API_TOKEN node scripts/verify.mjs --preflight
env -u CLOUDFLARE_API_TOKEN node scripts/verify.mjs
env -u CLOUDFLARE_API_TOKEN node scripts/check-release-readiness.mjs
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

1. **Recheck Cloudflare before merging.** Repeat the [read-only checks](release-checks.md#read-only-cloudflare-check), confirm automatic build settings and domain routes, and confirm the [pinned Worker 74 evidence](cloud-deployment.md#worker-74-transition) still holds. The repository’s [beta workflow](../.github/workflows/deploy-beta.yml) is manual and owner-only on `main`. The [public preview](../.github/workflows/preview.yml) runs separately on pushes to `main`.
2. **Check the current public site.** From a permitted network, `node scripts/check-public-beta.mjs --public` makes signed-out GETs only. Check HTTPS, homepage, client startup module, configured public signup, uncached session and signed-out workspace denial. Verify permanent `www` redirects for the root and a deep link with its query intact. No redirects are followed. Reserve the revision-specific live release check for an approved release. It sends POST requests.
3. **Agree on [maintenance and recovery](post-roadmap/maintenance.md#before-scheduling).** Establish a way to pause writes, account changes and jobs, monitor failure rates, reach an operator, and verify service before reopening. Test alerts to an approved destination. Review the risk that lost live work may be unrecoverable. Stop before any cost, backup or live change without authorization.
4. **Review the [full database change](post-roadmap/migration-review.md).** Freeze the candidate. Reconcile SQL, existing privileges and schema against current hosted metadata. Rehearse the exact diff. With separate approval and traffic paused, apply only missing files in order, each in a bounded transaction. Capture the provider ID and verify the resulting schema and permissions after each step. Stop on drift, lock waits, unexpected writes or unexpected access. Verify the audit counter correction and all service grants.
5. **Release separately.** Only after independent hosted verification update `reviewedMigrations` and [its test](../tests/promote-beta.test.mjs). Rerun all checks on the exact protected revision. Confirm primary and fallback digests, owner inspection rights, disabled report submission and disabled communities. Review the provider-backed check before any approved deployment. Use the matching strict version only for a save-path failure it covers. Otherwise stay in maintenance and repair the fault.
6. **Verify before reopening.** With approved test accounts verify signup, codes, delivery, private edits and reload, logout, stale sessions, blocks, owner moderation, direct links, mobile Outline and conversations on real phones. Verify the served build, redirects and alert delivery. Record results and monitor after reopening. Decide separately about community invitations, the retention policy and wider publication.
