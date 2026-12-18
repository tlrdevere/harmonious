# Beta database upgrade review

December 18, 2026 · `feature/post-roadmap-readiness` at `d429f9b` · [Release assessment](../post-roadmap-readiness.md#release-sequence)

**Live testing release.** The [hosted baseline](../post-roadmap-readiness.md#hosted-database-checks-read-only) ends at step 22, `questionnaire_consent`. The [candidate SQL tree](../../supabase/migrations) is `b90eb2f262b6ad84d9340a55e8f535f74316ced3`. Leave the promotion guard at 22. No live SQL, backup or deployment ran in this review.

## Ordered inventory

The counts are cumulative application tables, sequences and functions in the local fixture. Use the filenames in Git order. Earlier hosted timestamps differ from Git, so reconcile by name, order, statements and actual definitions before deciding what is missing.

| Step | Migration | Tables / sequences / functions | Verify |
| ---: | --- | --- | --- |
| 23 | `deleted_map_lookup` | 9 / 2 / 41 | Deleted source references still fail. |
| 24 | `scoped_accounts` | 9 / 2 / 43 | Paging preserves ownership and hides private placements. |
| 25 | `scoped_activity` | 9 / 2 / 44 | Activity checks the current recipient and source access. |
| 26 | `scoped_facilitation` | 9 / 2 / 47 | Revocation and private questionnaire restrictions hold. |
| 27 | `independent_saves` | 9 / 2 / 48 | Conflicting edits still require review. |
| 28 | [sequence_permissions](../../supabase/migrations/20261215060000_sequence_permissions.sql) | 9 / 2 / 48 | Check both counters and their positions. |
| 29 | `member_blocks` | 10 / 2 / 56 | Both directions hide blocked content. |
| 30 | `member_reports` | 11 / 2 / 59 | Queue starts empty. Keep intake off. |
| 31 | [service_table_permissions](../../supabase/migrations/20261217010000_service_table_permissions.sql) | 11 / 2 / 59 | Check all nine original tables and column grants. |
| 32 | `community_maps` | 14 / 2 / 61 | No one is enrolled automatically. |
| 33 | `community_membership` | 17 / 2 / 62 | Invitations, transfers and audit start empty. |
| 34 | `community_workspace` | 18 / 2 / 66 | Records stay within their membership and community. |
| 35 | `community_questionnaire` | 19 / 2 / 68 | Missing settings keep intake off. |
| 36 | `community_conversations` | 21 / 3 / 71 | Check pair visibility, recipient access and the new counter. |
| 37 | `community_safety` | 22 / 3 / 77 | Verify retained-work deletion permissions and contact triggers. |
| 38 | `questionnaire_versions` | 22 / 3 / 79 | Existing questionnaires keep their version and consent. |
| 39 | `inquiry_checks` | 22 / 3 / 80 | Earlier interaction formats remain valid. |
| 40 | `community_private_saves` | 22 / 3 / 81 | Require a complete single-page view and recheck membership. |

## Local evidence and failure cases

- The pinned Docker images were absent. No images were pulled. A local adaptation of [the upgrade-only rehearsal](../../scripts/rehearse-migrations.mjs) used PGlite 0.5.8 (PostgreSQL 18.3), four mock identities and broad default grants. Each file ran in a separate transaction. After each step, fingerprints matched for the nine original tables (including 226 fictional records) and two mock identity tables. The generation and both original counter states stayed unchanged. New tables stayed empty. Both personal save paths worked with 101 private maps and a stale edit failed.
- [The security test](../../tests/security-database.test.mjs) passed through step 40 with write guards on existing tables. The [catalog query](schema-comparison.sql) matched all 191 baseline definitions. Its local inventory at step 40 counted 455 definitions, including 139 columns, 115 constraints, 72 indexes and 23 user triggers. The query now includes both the step 22 and step 40 digests. The test also detected a row security change with no change in table count.
- **Direct grants and inherited grants differ.** Step 28 removed direct browser access to the audit counter and service updates on both counters. Step 31 removed broad service rights on the nine tables. In a separate fixture, deliberately inherited audit counter usage and records truncation survived both corrections through step 40. The [effective permission check](permission-comparison.sql) also detected access inherited for just one column. Inheritance on the beta is unverified.
- **Worker 74 is unsafe after blocking.** The `e0c9edb` account reader returned the expected shared map and comparison and hid a private questionnaire at every step before blocking. At step 40 a fictional author blocked the other member. The candidate hid the map and comparison. The old reader still returned both. Only the matching tested strict build is a fallback for independent save failures. A shared schema or access defect requires maintenance and repair.

## Read-only checks for the operator

- Run the [schema comparison](schema-comparison.sql) against the intended database. Before step 23 require all eight groups to pass `matches_22`. After step 40 require all eight to pass `matches_40`. A mix of matches is insufficient. Investigate any mismatch, including differences in how PostgreSQL versions render the same definition.
- Use the [permission comparison](permission-comparison.sql) to check the objects targeted by steps 28 and 31. It reads only the catalog and computes effective rights for `anon`, `authenticated` and `service_role`. Save the initial exceptions. After step 28 require both counter rows to pass. After step 31 and again at step 40 require 11 rows with all three checks true. Treat any missing object, missing role, query error or null result as unresolved. Trace excess rights to public grants, individual grants and group memberships before proposing a fix.
- These two queries omit records, counter positions, Auth configuration and role membership details. Check the additional tables, functions and new community counter separately against the [full permission contract](../../tests/security-database.test.mjs). Neither query applies SQL changes or updates the promotion guard.

## Before a separately authorized change

1. With owner approval, use a quiet testing window. Finish saves and sign-in attempts first. Check current locks and activity, monitor for concurrent writes and stop on unexpected activity. The owner deferred backups during testing. A full pause and representative load testing remain available for higher-risk changes before general use.
2. Bound lock and statement waits per transaction. Steps 23–27 build nine indexes on existing tables. New foreign keys can delay Auth changes. Record each provider migration ID and stop on a timeout, drift, unexpected write or changed access.
3. Require row security and no browser grants on application objects. Verify service `USAGE` and `SELECT` only on counters, no table truncation, and Activity recipient updates limited to `read_at` and `suppressed`. Only `harmonious_community_retained(uuid,text,jsonb)` should use definer rights. Verify its owner and empty search path. Deny direct service execution of the erasure and fresh-alert helpers.
