# Phase 1C · Selective loading

December 15, 2026 · `feature/phase-1-scalability` · implementation `97e4ebd` following [Phase 1B](scalability-assessment.md). [Worker 73](deployment-status.md) remains live.

With ten people and one map visible to the reader, increasing the installation from 101 to 10,000 maps left the database response at **3,197 bytes**. The previous read returned 11,853,616 bytes at 10,000 maps. The browser received the same 2,098-byte workspace in both implementations. The new reader also opened, polled and saved against 100,000 private maps in local PostgreSQL.

## What each operation loads

- **Workspace and save validation.** The [account query](../supabase/migrations/20261215020000_scoped_accounts.sql) selects owned records including history, shared maps, relevant wording and co-signs, comparison threads involving the participant, their proposals, arguments, discussions and related facilitation history. The participant list still supplies names for the chooser and Pods. Private Philosophy banks stay with their authors. The [Worker](../worker/account-policy.mjs) applies ownership, visibility, revision, history and questionnaire checks before returning a view or accepting changes.
- **References.** A private comparison source can appear as an unavailable placeholder. The query provides identifiers and status for relevant withdrawn questionnaires, deletions and private co-sign placements. The Worker strips private placement details and redacts unpublished wording versions. A submitted key that collides with a hidden record returns a conflict marker to the Worker without retrieving its value. The [deletion trigger](../supabase/migrations/20261215010000_deleted_map_lookup.sql) looks up referenced IDs, including historical references and saved parents, against an index of tombstones.
- **Paging.** The [database adapter](../worker/supabase-store.mjs) retrieves up to 1,000 records per request in `(kind, id)` order. The first page includes validation metadata. Every page must have the same generation. A concurrent commit discards the partial view and restarts the read, with four attempts before a 409. A missing or repeated cursor fails the read. Production has no fallback to an installation-wide read. The browser still receives a complete authorized workspace, preserving offline downloads, imports and autosave.
- **Activity.** The [inbox query](../supabase/migrations/20261215030000_scoped_activity.sql) loads the recipient’s event identities, mutes, referenced labels and relevant thread content. An empty inbox without mutes skips the records table. The Worker checks current visibility, including historical citations and hidden replies, before grouping, counting unread items or paging by 50. Opening an event and muting a thread still use the full participant view in one transaction.
- **Facilitation and administration.** The [facilitation query](../supabase/migrations/20261215040000_scoped_facilitation.sql) limits menus to eligible grants, names and drafts. A delegated operation checks its permission and version, then retrieves the represented participant’s validation context when needed, the relevant draft and the matching retry record. The administrator’s test account page requests only its displayed names.

## Limits and compatibility

Two valid libraries can exceed a single combined limit when a map becomes shared. The [shared validators](../tests/scale-limits.test.mjs) now count 15,000 wording identities per origin map, 10,000 co-sign records per signer, 2,000 Philosophy entries per author, 10,000 discussions per comparison or map context, and 2,000 argument nodes and 5,000 argument edges per comparison. Histories still count where previously included. Existing field, identity and reference checks remain.

Current clients advertise `scoped-records-v1`. Older tabs that would read or add records beyond their combined limits receive `409 CLIENT_UPDATE_REQUIRED` with instructions to preserve unsaved work. The earlier map and participant compatibility checks still apply. A map still permits 2,000 nodes. The 500-change save limit and 2,000,000-byte request and file reader limits remain. A large download can exceed the import limit.

In a populated 3,754-map fixture, other participants had already saved 15,000 wording identities. Adding a first private idea and reopening the workspace succeeded, bringing the total to 15,001. The pre-save read used 21,021 bytes.

## Repeatable local measurements

The [private library fixture](../tests/scale-fixture.mjs) adds one position every tenth map. Other participants own every additional map. The observer has one starter, no ideas and an empty inbox. The table shows medians of three trials after a warm-up in Node with the full migration sequence in PGlite. Times include database execution and application work. Local machine load varied during testing. Treat bytes and record visits as the more reproducible measures. These tests used fictional data and no hosted endpoints.

| People | Maps | Stored records | Returned records | Pages | Database bytes for workspace | Open ms | Empty Activity ms | Rename ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 101 | 121 | 11 | 1 | 3,197 | 3.2 | 3.5 | 6.9 |
| 10 | 10,000 | 11,010 | 11 | 1 | 3,197 | 6.6 | 5.0 | 9.8 |
| 100 | 1,000 | 1,200 | 101 | 1 | 21,018 | 10.8 | 1.5 | 8.8 |
| 1,000 | 10,000 | 12,000 | 1,001 | 2 | 200,215 | 30.2 | 1.8 | 34.0 |
| 10,000 | 100,000 | 120,000 | 10,001 | 11 | 2,001,080 | 199.0 | 1.5 | 356.3 |

The ten-person, 10,000-map comparison ran both read paths on the same migrated database. The former path needed 629 ms to open and 1,261 ms to rename in this run. The [earlier baseline](scalability-assessment.md) recorded 476 ms and 821 ms. The script checks that both paths deliver equal workspace and Activity results. At 100,000 maps the old query previously exhausted local memory. All new measurements at this size came from the paged database query.

### Database work and transfer

The [scale script](../scripts/measure-scalability.mjs) runs `EXPLAIN ANALYZE` and sums transaction-local sequential and indexed tuple visits to `harmonious_records` across the actual pages. Counts include repeated visits. Commits are measured separately and rolled back. Small tables can favor a sequential scan. At 1,000 maps and above, the script fails if any measured operation visits as many records as the full table.

| People / maps | Open | Read before rename | Read before new wording | Commit rename | Commit new wording |
| --- | ---: | ---: | ---: | ---: | ---: |
| 10 / 101 | 123 | 132 | 133 | 4 | 4 |
| 10 / 10,000 | 12 | 13 | 14 | 4 | 4 |
| 100 / 1,000 | 102 | 103 | 104 | 4 | 4 |
| 1,000 / 10,000 | 1,005 | 1,006 | 1,007 | 4 | 4 |
| 10,000 / 100,000 | 10,033 | 10,034 | 10,035 | 4 | 4 |

In the ten-person, 10,000-map control the earlier commit for a new node and wording visited 11,014 records. Empty Activity polls now visit zero account records and transfer 182 bytes in this series. The separate [Activity fixture](../scripts/measure-activity.mjs) checked the first two pages, counts and cursors against the original results. At 1,000 co-sign events the new query transferred 722,392 bytes, down from 2,646,957. The browser still received 50 items on page one. Median polling time was 51.8 ms.

Under Phase 1B’s example of ten visible tabs polling both endpoints every 30 seconds for one hour a day over 30 days, 1,000 people and 10,000 maps would use **7.21 GB** of raw database responses, down from 868.88 GB. At 10,000 people and 100,000 maps the estimate rises to 72.05 GB and 432,000 database calls for 72,000 browser requests. These estimates exclude compression, authentication, retries, real inbox activity and provider billing rules.

### Runtime and browser checks

The [built Worker](../scripts/measure-worker.mjs) ran in local workerd with a fictional session, captured database pages and a real disposable commit. At 100,000 maps it made 11 page requests to open and 11 to validate the save. Sampled JavaScript heap rose from 4.5 MB initially to 11.0 MB after open and 17.2 MB after save. Samples can miss peaks. The separate [Chromium run](../scripts/measure-browser-scale.mjs) exercised real SQL through the account API at each size. At 100,000 maps the median library load was 1.09 seconds and autosave took 1.24 seconds including its 900 ms delay. The separate in-memory compass control retained all 1,000 shared questionnaire choices.

The [shared library control](../scripts/measure-shared-library.mjs) kept 100 people and 1,000 maps fixed. With 0, 100 and 999 other maps shared, the database returned 21,018, 138,437 and 1,203,958 bytes respectively. With all 999 shared, the two pages contained all 1,200 records. The browser received 1,044,421 bytes. Every view matched the previous reader and a private rename still worked.

Shared maps, display names, owned histories and busy inboxes can still grow large. Record pagination bounds rows per request, while large records and first-page metadata can still produce large responses. The Worker still assembles an entire authorized view. The compass still receives complete eligible maps before drawing the points. Delegated workspace reads and Activity open or mute use unpaged participant snapshots inside their database operation. Hosted latency, subrequest budgets, concurrent memory use and densely shared libraries need separate testing.

## Verification and release notes

All 88 local release checks passed on December 15, 2026 with Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and system Chromium over loopback. The ignored report is `build/verification/2026-12-15T19-04-33-758Z-27729/summary.json`. The application and account suites passed again after the final cursor and query adjustments. The expanded migration test and the standalone questionnaire starter and both compass points also passed separately. The subsequent merge of `main` at `87b3129` changed documentation only. Hosted checks, live migrations and deployment remain pending.

The migration test applied all four changes to populated tables and verified an unchanged canonical snapshot. The new tests cover [deleted references](../tests/deleted-map-lookup.test.mjs), [paging and mid-read privacy changes](../tests/account-pages.test.mjs), [account parity](../tests/selective-loading.test.mjs), [Activity](../tests/scoped-activity.test.mjs) and [facilitation](../tests/scoped-facilitation.test.mjs). They include service-role restrictions, unavailable sources, historical visibility, private placements, withdrawn questionnaires, retry identity and revoked permissions. The earlier broad queries remain available for regression comparisons and previous Workers.

Run from the repository root with the [existing dependencies](../README.md#development). Scale runs are opt-in. Each process closes its in-memory database. Only generators and aggregate results are retained. The 100,000-map run requires substantial local memory.

```sh
node scripts/verify.mjs
node --expose-gc scripts/measure-scalability.mjs 101
node --expose-gc scripts/measure-scalability.mjs 1000
node --expose-gc scripts/measure-scalability.mjs 10000
node --expose-gc scripts/measure-scalability.mjs 10000 --fixed --legacy
node --expose-gc scripts/measure-scalability.mjs 100000
node scripts/measure-shared-library.mjs
node scripts/measure-activity.mjs
node scripts/measure-save-conflicts.mjs
node scripts/measure-map-capacity.mjs --wording
node scripts/build-cloudflare.mjs
node scripts/measure-worker.mjs
node scripts/measure-browser-scale.mjs
```

For a future owner-approved release, rehearse the database changes in a separate environment first. Check for index-build locks, schema history, service-only execute privileges and unchanged canonical records. Apply the migrations in order before the new Worker and client.

1. [20261215010000_deleted_map_lookup.sql](../supabase/migrations/20261215010000_deleted_map_lookup.sql) adds the reference helper and partial index and replaces the deletion check.
2. [20261215020000_scoped_accounts.sql](../supabase/migrations/20261215020000_scoped_accounts.sql) adds the account reader, co-sign metadata helper and lookup indexes.
3. [20261215030000_scoped_activity.sql](../supabase/migrations/20261215030000_scoped_activity.sql) adds the recipient reader.
4. [20261215040000_scoped_facilitation.sql](../supabase/migrations/20261215040000_scoped_facilitation.sql) adds the draft, grant and name readers and operator indexes.

Before any rollout, prepare a fallback build compatible with the new limits and readers. Reverting to Worker 73 can block saves above 100 maps or 500 people. Reverting to the Phase 1B reader can fail on combined content limits or database size. Keep the database functions in place during a Worker rollback. Recheck first sign-in, privacy withdrawal, Activity, facilitation, saved work and older tabs with disposable accounts.

## Save conflicts observed in Phase 1C

The [controlled save races](../scripts/measure-save-conflicts.mjs) aligned initial reads for unrelated edits. Two of two and four of four committed. At eight simultaneous starts, four committed and four exhausted the existing retry budget. Competing edits to one map produced a single commit and one conflict. Identical retries produced a single commit and one acknowledgement. PGlite queues these requests, so these counts describe the forced ordering only.

[Phase 1D](simultaneous-saves.md) subsequently changed how independent saves use the generation lock and added a fifth migration on this branch. Use `97e4ebd` to reproduce the original Phase 1C results. Operational backups, recovery drills, the security assessment and deployment remain separate work.
