# Beta database upgrade review

## Signed-in test spaces

On December 31, 2026, [step 41](../../supabase/migrations/20261231151349_community_test_members.sql) from `518b689` was applied to Harmonious beta as `20261231151831`. The reviewed SQL tree is `62e9dada32035545cf5d4e3e47f40ede12f48368`. The recorded SQL digest matched the checked-in file. Do not replay it under the local timestamp.

The application still requires an authenticated account for every ordinary membership. Each reserved space allows one active real owner and fictional members with a space-specific name and no login. Names appear only in an authorized workspace. Existing membership checks, map visibility, conversations, row security and grants remain in effect. This migration does not enroll anyone.

All eight [catalog groups](schema-comparison.sql) matched step 40 before and step 41 after the change. The 22 application tables retained row security. The 11 [permission checks](permission-comparison.sql) passed, and the additional 1,512 effective permissions matched the disposable PostgreSQL fixture. Auth, identity and personal record counts were unchanged. The Supabase security advisor reported the same categories before and after the migration. Worker 79 remained active.

The [local account test](../../tests/signed-spaces.test.mjs) checks the [separate provisioning transaction](../../scripts/fictional-spaces/provision.mjs). Only use the confirmed owner's account identifier in a private operator session. Never log generated SQL. The transaction checks each fictional roster on retry and rejects conflicting or incomplete installations. Do not reset either space to repair access.

## Original upgrade

December 18, 2026 · `feature/post-roadmap-readiness` · [Release assessment](../post-roadmap-readiness.md#release-sequence)

**Applied to Harmonious beta and verified.** The owner approved the 18 changes from the [22-migration baseline](../post-roadmap-readiness.md#hosted-database-checks-read-only) to [step 40](../../supabase/migrations). Worker 74 remained active. Never replay steps 23–40 because their provider timestamps differ from Git. No Worker deployment, backup or staging change was part of the database operation.

## Hosted verification

- The approved source was `c361805`, SQL tree `b90eb2f262b6ad84d9340a55e8f535f74316ced3`. Supabase applied each file separately, in order, from 15:39:41 to 15:47:50 UTC. Each request prefixed the Git SQL with a transaction-local 5-second lock timeout and 60-second statement timeout. All 18 recorded statement digests matched that input after normalizing line endings and trimming outer whitespace and terminal semicolons.
- At the baseline and after every step, the ledger, eight catalog groups and effective permissions matched the corresponding local fixture. We compared the original nine tables by counts and row transaction IDs and compared both original counter states. The fingerprints and aggregate Auth write statistics stayed unchanged. We observed no competing locks on the watched relations at the checkpoints. This sampled a quiet testing window. It did not enforce a site-wide pause or copy private records.
- The final [catalog comparison](schema-comparison.sql) matched all 455 definitions at step 40. All 22 application tables had row security. All 13 newly created tables were empty. The [permission check](permission-comparison.sql) passed for both original counters after step 28 and all nine original tables after step 31. It passed again at step 40.
- Checks of the additional tables, third counter and all 81 functions matched the reviewed access rules. No direct browser access or service-role table truncation remained. Only `harmonious_community_retained(uuid,text,jsonb)` used definer rights, with the expected owner. All functions had fixed empty search paths. The two private helpers denied direct service execution.
- The [Supabase security review](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy) still lists tables with row security and no browser policies, as expected for server-only access. [Leaked password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) remains a separate Auth setting. No provider settings changed.
- After hosted verification, `5809538` advanced the release guard and its regression test. The clean offline diagnostic returned 0 with all 40 files reviewed, no pending migration and both Worker digests unchanged.

## Ordered inventory

The counts are cumulative application tables, sequences and functions in the local fixture. The provider IDs are the Supabase ledger versions in UTC. Reconcile by name, order, statements and actual definitions.

| Step | Provider ID | Migration | Tables / sequences / functions | Verify |
| ---: | --- | --- | --- | --- |
| 23 | `20261218153941` | `deleted_map_lookup` | 9 / 2 / 41 | Deleted source references still fail. |
| 24 | `20261218153953` | `scoped_accounts` | 9 / 2 / 43 | Paging preserves ownership and hides private placements. |
| 25 | `20261218154001` | `scoped_activity` | 9 / 2 / 44 | Activity checks the current recipient and source access. |
| 26 | `20261218154007` | `scoped_facilitation` | 9 / 2 / 47 | Revocation and private questionnaire restrictions hold. |
| 27 | `20261218154017` | `independent_saves` | 9 / 2 / 48 | Conflicting edits still require review. |
| 28 | `20261218154030` | [sequence_permissions](../../supabase/migrations/20261215060000_sequence_permissions.sql) | 9 / 2 / 48 | Check both counters and their positions. |
| 29 | `20261218154040` | `member_blocks` | 10 / 2 / 56 | Both directions hide blocked content. |
| 30 | `20261218154047` | `member_reports` | 11 / 2 / 59 | Queue starts empty. Keep intake off. |
| 31 | `20261218154053` | [service_table_permissions](../../supabase/migrations/20261217010000_service_table_permissions.sql) | 11 / 2 / 59 | Check all nine original tables and column grants. |
| 32 | `20261218154108` | `community_maps` | 14 / 2 / 61 | No one is enrolled automatically. |
| 33 | `20261218154301` | `community_membership` | 17 / 2 / 62 | Invitations, transfers and audit start empty. |
| 34 | `20261218154307` | `community_workspace` | 18 / 2 / 66 | Records stay within their membership and community. |
| 35 | `20261218154317` | `community_questionnaire` | 19 / 2 / 68 | Missing settings keep intake off. |
| 36 | `20261218154325` | `community_conversations` | 21 / 3 / 71 | Check pair visibility, recipient access and the new counter. |
| 37 | `20261218154719` | `community_safety` | 22 / 3 / 77 | Verify retained-work deletion permissions and contact triggers. |
| 38 | `20261218154739` | `questionnaire_versions` | 22 / 3 / 79 | Existing questionnaires keep their version and consent. |
| 39 | `20261218154744` | `inquiry_checks` | 22 / 3 / 80 | Earlier interaction formats remain valid. |
| 40 | `20261218154750` | `community_private_saves` | 22 / 3 / 81 | Require a complete single-page view and recheck membership. |
| 41 | `20261231151831` | `community_test_members` | 22 / 3 / 81 | Keep fictional members confined to two reserved spaces. |

## Local evidence and failure cases

- The pinned Docker images were absent. No images were pulled. A local adaptation of [the upgrade-only rehearsal](../../scripts/rehearse-migrations.mjs) used PGlite 0.5.8 (PostgreSQL 18.3), four mock identities and broad default grants. Each file ran in a separate transaction. After each step, fingerprints matched for the nine original tables (including 226 fictional records) and two mock identity tables. The generation and both original counter states stayed unchanged. New tables stayed empty. Both personal save paths worked with 101 private maps and a stale edit failed.
- [The security test](../../tests/security-database.test.mjs) passed through step 40 with write guards on existing tables. The [catalog query](schema-comparison.sql) matched all 191 baseline definitions. Its local inventory at step 40 counted 455 definitions, including 139 columns, 115 constraints, 72 indexes and 23 user triggers. The query now includes both the step 22 and step 40 digests. The test also detected a row security change with no change in table count.
- **Direct grants and inherited grants differ.** Step 28 removed direct browser access to the audit counter and service updates on both counters. Step 31 removed broad service rights on the nine tables. In a separate fixture, deliberately inherited audit counter usage and records truncation survived both corrections through step 40. The [effective permission check](permission-comparison.sql) also detected access inherited for just one column. No effective excess rights remained on the beta after the corrections.
- **Worker 74 is unsafe after blocking.** The `e0c9edb` account reader returned the expected shared map and comparison and hid a private questionnaire at every step before blocking. At step 40 a fictional author blocked the other member. The candidate hid the map and comparison. The old reader still returned both. Only the matching tested strict build is a fallback for independent save failures. A shared schema or access defect requires maintenance and repair.

## Read-only checks for the operator

- Run the [schema comparison](schema-comparison.sql) against the intended database. Require all eight groups in the applicable column, `matches_22`, `matches_40` or `matches_41`. A mix of matches is insufficient. Investigate any mismatch, including differences in how PostgreSQL versions render the same definition.
- Use the [permission comparison](permission-comparison.sql) to check the objects targeted by steps 28 and 31. It reads only the catalog and computes effective rights for `anon`, `authenticated` and `service_role`. Save the initial exceptions. After step 28 require both counter rows to pass. After step 31 and again at step 40 require 11 rows with all three checks true. Treat any missing object, missing role, query error or null result as unresolved. Trace excess rights to public grants, individual grants and group memberships before proposing a fix.
- These two queries omit records, counter positions, Auth configuration and role membership details. Check the additional tables, functions and new community counter separately against the [full permission contract](../../tests/security-database.test.mjs). Neither query applies SQL changes or updates the promotion guard.

## Procedure used for this upgrade

1. With owner approval, use a quiet testing window. Finish saves and sign-in attempts first. Check current locks and activity, monitor for concurrent writes and stop on unexpected activity. The owner deferred backups during testing. A full pause and representative load testing remain available for higher-risk changes before general use.
2. Bound lock and statement waits per transaction. Steps 23–27 build nine indexes on existing tables. New foreign keys can delay Auth changes. Record each provider migration ID and stop on a timeout, drift, unexpected write or changed access.
3. Require row security and no browser grants on application objects. Verify service `USAGE` and `SELECT` only on counters, no table truncation, and Activity recipient updates limited to `read_at` and `suppressed`. Only `harmonious_community_retained(uuid,text,jsonb)` should use definer rights. Verify its owner and empty search path. Deny direct service execution of the erasure and fresh-alert helpers.
