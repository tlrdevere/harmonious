# Phase 1B scalability assessment

December 15, 2026 · `feature/phase-1-scalability` · implementation `18ed067` on [Phase 1A](map-capacity.md) and `main` at `f8d42ae`. [Worker 73](deployment-status.md) remains live.

This page records the Phase 1B baseline. See [Phase 1C](selective-loading.md) for subsequent changes to the queries, limits and measurement scripts. Use `18ed067` to reproduce the original assessment.

**Phase 1B finding.** With ten participants, the same person received exactly 2,098 bytes and saw just one private map at both 101 and 10,000 maps. Opening the workspace rose from 5.9 to 476 ms. Renaming that map rose from 10.9 to 821 ms. The browser saw none of the other maps. The Worker still retrieved and processed them all.

**Participant 501 can now start an account.** The shared validator still checks unique participant IDs, names, map owners and references. The Worker still enforces ownership and visibility. Current clients send `large-roster-v1` alongside `large-library-v1`. Older tabs that would read or create a roster above 500 receive `409 CLIENT_UPDATE_REQUIRED` with guidance to preserve unsaved work. The compatibility check happens before saving a starter. Names still populate the existing chooser and Pods. There was no schema, stack or user workflow change.

**Recommendation.** Review Phase 1C before increasing the beta audience. Start with workspace and Activity reads, then repeat the fixed-participant comparison. Include the database check for deleted references in the review. Keep the save retry redesign, backups, security assessment and deployment separate.

## Which limits matter

The [boundary tests](../tests/scale-limits.test.mjs) check the last allowed value and the next value for the aggregate, map, batch and request limits. The [browser checks](../tests/map-capacity-browser.test.mjs) cover account creation, downloads, both import paths and private copies.

| Resource | Current development behavior | Implication |
| --- | --- | --- |
| Maps and participants | Installation counts of 100 and 500 removed on this branch | Use current clients and an updated portable reader for larger views. |
| Wording identities | 15,000 across the combined workspace | New original wording can fail even in an unrelated private map. Editing an existing wording version chain does not consume a new identity. |
| Co-signs | 10,000 records combined | The count includes withdrawn and superseded records. Retain source, participant and history checks when scoping reads. |
| Philosophy entries | 2,000 combined, including archived entries | Even though each reader sees their own bank, saves check every author's entries. Keep pinned reference versions available. |
| Discussions | 10,000 combined | Includes map context and withdrawn contributions. Preserve reply chains and current source access. |
| Argument nodes and connections | 2,000 nodes and 5,000 connections combined | Separate comparisons compete for the same allowance. Preserve proposal revisions and endpoint checks. |
| Nodes per map | 2,000 including frames | Retained. Questionnaire philosophy nodes count toward the same total. |
| Account save | 1–500 changed records, up to 2,000,000 bytes | Both the Worker and database check batch length. The Worker counts streamed bytes. Facilitation also has a separate 30-change guard. |
| Workspace file | Both readers accept 2,000,000 bytes and reject 2,000,001 | Download size can exceed the import limit. A downloaded view cannot restore the service. |

The combined checks run on account saves in [account-policy.mjs](../worker/account-policy.mjs) through [validateWorkspace](../dist/workspace.mjs). The same validators run on visible workspaces and imports. No shared content limits were raised. Additional checks include 1,000 versions per Philosophy entry and 50,000 facilitation history rows when present. These two were identified by inspection.

The [populated series](map-capacity.md) uses four blank starters, then four original ideas, one wording revision and one connection per additional map. At 1,000 maps the database response was 5,339,648 bytes. Extending that series in memory to 3,754 maps produced 15,000 identities and a 20,040,384-byte snapshot. A different person's rename passed Worker validation. Adding their first idea failed. The precise map count depends on content and reuse. At the same density 10,000 maps would need 39,984 identities and 100,000 would need 399,984.

## Private library measurements

The [lighter series](../tests/scale-fixture.mjs) deliberately keeps the wording count low. Every map has three frames and every tenth map adds one original position. Other participants own all growing private libraries. The observer always has one starter and an empty inbox. The ten-person control isolates map growth from changes in the participant list.

| People | Maps | Stored records | Table and indexes, MB | Snapshot, bytes | Workspace reply, bytes | Open, ms | Activity, ms | Save, ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 101 | 121 | 0.24 | 121,460 | 2,098 | 5.9 | 6.6 | 10.9 |
| 100 | 1,000 | 1,200 | 1.69 | 1,204,821 | 7,949 | 41.8 | 46.7 | 71.9 |
| 1,000 | 10,000 | 12,000 | 15.82 | 12,067,833 | 67,350 | 638.0 | 555.5 | 764.5 |
| 10 | 10,000 | 11,010 | 15.56 | 11,853,616 | 2,098 | 476.0 | 495.1 | 820.6 |
| 10,000 | 100,000 | 120,000 | 157.68 | Failed | — | — | — | — |

Every successful empty Activity snapshot added 23 bytes to the workspace snapshot and yielded a 200-byte reply. Workspace replies grow with the participant list. All byte counts use compact uncompressed UTF-8 JSON. MB and GB are decimal. Storage covers `harmonious_records` and its indexes only.

**100,000 maps exceeded the local database's memory while assembling a single JSON result** (PGlite SQLSTATE `53200`). The database contained all 120,000 records. A measurement-only cursor read them in batches of 1,000 to reconstruct the input. Its shape was checked against both actual responses at 101 maps. The reconstructed workspace snapshot was 120,886,845 bytes and the projected reply was 670,351 bytes. Two diagnostic saves sampled 654 and 709 MB of additional Node heap. This test bypasses the failing read and cannot establish an end-to-end success or a hosted PostgreSQL limit.

### Database work

The timings above include embedded PostgreSQL, decoding and the application functions. The separate SQL measurements below use `EXPLAIN ANALYZE` on the actual functions and changes in transaction-local sequential and index tuple counters on `harmonious_records`. Each write is rolled back to a savepoint. Counts include repeated visits. Other tables, query transport and the pre-save snapshot are excluded from the commit columns.

| Maps / people | Workspace SQL, ms | Activity SQL, ms | Record reads per snapshot | Rename commit, reads / ms | Add node and wording commit, reads / ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 101 / 10 | 3.36 | 3.98 | 121 | 4 / 1.02 | 125 / 1.29 |
| 1,000 / 100 | 30.63 | 33.22 | 1,200 | 4 / 1.00 | 1,204 / 2.54 |
| 10,000 / 1,000 | 307.51 | 372.52 | 12,000 | 4 / 0.96 | 12,004 / 5.04 |
| 10,000 / 10 | 451.05 | 423.77 | 11,010 | 4 / 0.83 | 11,014 / 4.57 |

The [workspace snapshot](../supabase/migrations/20260908233252_harmonious_accounts.sql) aggregates all records, and [Activity](../supabase/migrations/20261023223219_activity_notifications.sql) includes that snapshot. Saving first fetches a snapshot too. The second broad read on adding a node is consistent with the [deletion trigger](../supabase/migrations/20261001173221_map_deletion.sql), which checks references against deleted maps for each new wording. Recheck that path with deleted sources and keep the protection intact.

### Worker and browser

The [Node measurements](../scripts/measure-scalability.mjs) subtract time inside database calls, including their decoder. CPU is local process CPU and may include parallel garbage collection. Sampled heap growth includes decoded records. The [built Worker](../scripts/measure-worker.mjs) was also exercised in local Cloudflare workerd with a fresh isolate per level, fictional identity, precomputed JSON responses and a real disposable database commit. Its inspector sampled used JavaScript heap, starting at about 4.5 MB. The following triples are in open / Activity / save order.

| Maps | Node application time, ms | Node CPU, ms | Node heap growth, MB | Local workerd sampled heap, MB |
| ---: | --- | --- | --- | --- |
| 101 | 1.0 / 0.9 / 4.0 | 1.1 / 0.9 / 4.1 | 0.7 / 0.7 / 2.5 | 5.0 / 4.8 / 5.1 |
| 1,000 | 5.6 / 5.4 / 32.4 | 5.9 / 5.6 / 34.1 | 3.9 / 3.9 / 19.4 | 6.4 / 7.2 / 11.1 |
| 10,000 | 152.0 / 76.3 / 328.9 | 159.7 / 78.6 / 411.2 | 37.2 / 37.2 / 74.1 | 34.1 / 34.0 / 74.9 |

Local workerd elapsed times at 10,000 maps were 326 / 211 / 365 ms including the local bridge and JSON parsing. Each workerd run used one sequential pass. Heap samples can miss peaks. [Cloudflare's 128 MB per isolate](https://developers.cloudflare.com/workers/platform/limits/#memory) covers concurrent requests and other allocations. Only hosted telemetry can establish production headroom or billable CPU.

[Chromium](../scripts/measure-browser-scale.mjs) used fresh contexts, the account API, PGlite and intercepted local assets. Each load included 1,077,022 uncompressed bytes of static assets. Library time runs from navigation through the first map card and two animation frames. Map time starts from the already loaded library. Autosave runs from confirming a rename through the saved status, including the 900 ms delay. Heap figures follow garbage collection.

| Private maps | Library, ms | Open map, ms | Autosave, ms | Library / map JS heap, MB |
| ---: | ---: | ---: | ---: | --- |
| 101 | 435 | 31 | 952 | 2.70 / 3.40 |
| 1,000 | 511 | 31 | 1,100 | 2.71 / 3.41 |
| 10,000 | 1,487 | 32 | 2,252 | 2.77 / 3.50 |

### Activity, compass and overlapping saves

The [inbox series](../scripts/measure-activity.mjs) holds 1,004 people and 1,004 maps fixed. Each new co-sign comes from a different reader on the same shared position. The database publication trigger creates the notifications. [Activity](../worker/activity-api.mjs) currently filters, resolves and sorts the full inbox before returning up to 50 items. Checks confirmed the unread count and two disjoint pages when available.

| Notifications | Database bytes | First page bytes | Returned | Poll, ms |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 1,391,115 | 200 | 0 | 56.6 |
| 50 | 1,453,855 | 32,586 | 50 | 63.0 |
| 500 | 2,019,006 | 32,857 | 50 | 135.5 |
| 1,000 | 2,647,007 | 32,914 | 50 | 292.8 |

Compass discovery used a separate read-only in-memory store, one shared submitted questionnaire per respondent and four scored answers. Each plotted map had its own selection button in the list, including when multiple maps occupied one point. Initial load includes the shared list. Switching starts with that list already loaded.

| Shared questionnaires | Workspace bytes | Initial load, ms | Switch to compass, ms | Distinct points | Compass JS heap, MB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 45,619 | 437 | 33 | 6 | 3.39 |
| 100 | 442,402 | 435 | 31 | 36 | 3.88 |
| 1,000 | 4,411,330 | 989 | 64 | 81 | 8.19 |

The largest shared API reply already exceeds 2 MB. A file export has a different format, so check its actual byte length before relying on a round trip. A first page, a plotted point or a single private map can each require a much larger underlying read.

The [save races](../scripts/measure-save-conflicts.mjs) aligned the first snapshot for each group of writers at 101 maps and let normal retries run. PGlite serializes database calls. These deliberately colliding starts measure conflict handling. They cannot predict how often users will collide.

| Simultaneous edits | Commit attempts | Stale generations | Writes saved | Conflicts returned | Replays acknowledged |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2 separate maps | 3 | 1 | 2 | 0 | 0 |
| 4 separate maps | 10 | 6 | 4 | 0 | 0 |
| 8 separate maps | 26 | 22 | 4 | 4 | 0 |
| 2 different edits to one map | 2 | 1 | 1 | 1 | 0 |
| 2 identical edits to one map | 2 | 1 | 1 | 0 | 1 |

All acknowledged values and revisions matched the final database. The four-attempt limit could leave unrelated editors needing to retry. [Phase 1D](simultaneous-saves.md) repeats this comparison with independent commits and separate PostgreSQL connections.

## Usage and cost scenario

Assume ten idle, visible, signed-in tabs for one hour a day over 30 days. [Workspace refresh](../dist/account-ui.mjs) and [Activity](../dist/activity-ui.mjs) each run roughly every 30 seconds when eligible. That gives 36,000 polls per endpoint or 72,000 requests a month. Hidden tabs, unsaved work, response times and error backoff affect the actual rates. The calculation excludes initial loads, writes, retries, user-triggered refreshes, authentication and unrelated services.

The estimate multiplies the combined compact JSON bytes per poll pair by 36,000. [Supabase's published uncached egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress) includes 5 GB on Free and 250 GB on Pro. The Pro example assumes the whole quota remains available, overages are enabled and each additional GB costs $0.09. Compression, transport format and other project traffic change actual usage. All costs are illustrative USD **overages only**.

| Workload | Database to Worker, GB/month | Example Pro egress overage |
| --- | ---: | ---: |
| 101 light maps | 8.75 | $0 |
| 1,000 light maps | 86.75 | $0 |
| 1,000 populated maps | 384.46 | $12.10 |
| 10,000 light maps | 868.88 | $55.70 |
| 100,000 light maps, hypothetical reconstructed input | 8,703.85 | $760.85 |

At 10,000 light maps the two browser responses together would total about 2.43 GB per month. Most transfer in this scenario happens between the database and Worker. The failed 100,000-map row illustrates the size of successful repeated transfers if they were possible. The benchmark sent no traffic to the live application or database.

[Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) lists a $5 monthly minimum on Paid, including 10 million requests and 30 million CPU ms on Standard. This polling scenario alone would add $0 in request overage with that allowance available. At 72,000 polls, 30 million CPU ms corresponds to about 417 ms per poll on average. Free allows 100,000 requests per day with a 10 ms CPU budget per invocation. Request count alone cannot establish plan suitability. No provider account, subscription or billing settings were inspected or changed.

## Reproduction and handoff

Use the [development environment](../README.md#development) with the existing lockfile. All measurements are opt-in. The regular release suite includes the limit and browser regressions. Run each benchmark separately from the repository root. The 100,000-map run needs substantial local memory. The scripts use generated fictional accounts, text, links and ratings. IDs and timestamps vary. Only generators and aggregate results are retained. Database fixtures close in `finally` blocks.

```sh
node scripts/measure-map-capacity.mjs --wording
node --expose-gc scripts/measure-scalability.mjs 101
node --expose-gc scripts/measure-scalability.mjs 1000
node --expose-gc scripts/measure-scalability.mjs 10000
node --expose-gc scripts/measure-scalability.mjs 10000 --fixed
node --expose-gc scripts/measure-scalability.mjs 100000
node scripts/build-cloudflare.mjs
node scripts/measure-worker.mjs
node scripts/measure-browser-scale.mjs
node scripts/measure-activity.mjs
node scripts/measure-save-conflicts.mjs
node scripts/verify.mjs
```

SQL, account and inbox timings are medians of three trials after a warm-up. The earlier populated series uses five. Chromium uses three fresh contexts per size. The 100,000-map diagnostic uses one pass per run. Repeating it confirmed the allocation failure. Timing and heap observations vary by host. Local fixtures use PGlite and all repository migrations. External authentication, internet latency and hosted service limits are outside these measurements.

All 83 local release checks passed on December 15, 2026 with Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and system Chromium over loopback. The ignored local report is `build/verification/2026-12-15T18-45-37-535Z-17292/summary.json`. The standalone questionnaire starter and both example compass points also passed a separate browser check. Hosted CI, migration and deployment were outside this assessment.

**Follow-up.** [Phase 1C](selective-loading.md) repeats the ten-person control, checks private and unavailable sources and reports database visits and bytes transferred. Prepare a compatible fallback before any live rollout. Reverting to Worker 73 after crossing either old limit risks blocking users.
