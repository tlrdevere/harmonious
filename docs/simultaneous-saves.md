# Phase 1D · Simultaneous saves

December 15, 2026 · `feature/phase-1-scalability` · implementation `768c30a` on [Phase 1C](selective-loading.md) with `main` at `87b3129`. [Worker 73](deployment-status.md) remains live.

**Eight independent edits saved on their first attempt.** In the previous [controlled test](scalability-assessment.md), four of eight saved after 26 total attempts. The new path also handled separate edits to private maps owned by one person and edits to different shared maps. Two different edits to the same map still require one participant to review the conflict.

## What changed

The database increments one installation-wide revision, called the generation, for each content transaction. Previously, every intervening write invalidated an entire validated batch. Even edits to unrelated private maps could exhaust the four allowed attempts.

1. The [Worker](../worker/account-api.mjs) still validates the signed-in participant’s complete batch, permissions, expected revisions, history and current sources. It chooses the new operation for eligible direct edits from current clients, including first sign-in. A request body cannot select the write path.
2. The [new database function](../supabase/migrations/20261215050000_independent_saves.sql) acquires the existing generation lock. When the generation has advanced, a separate statement checks the newly committed data after waiting. It verifies every edited key, owner and revision, including the continued absence of proposed new keys.
3. For a batch to proceed on that newer generation, the edits must be self-contained. Wording must originate on the edited map. Each edited idea must accompany its origin map. Profile and original Philosophy edits can also qualify. The database checks remaining room for new wording and Philosophy entries under the lock, even if another write left the map revision untouched. A partial index supports counts by origin map.
4. The original commit function writes the whole batch at the locked generation. Existing triggers, per-record revisions, attribution, Activity publication and rollback behavior remain in force. If independence cannot be established, the Worker reloads and revalidates. An exact retry can acknowledge the saved values without writing again.

**Map settings** now send only the map being renamed. Submitting unchanged settings leaves the workspace clean. A combined rename and sharing edit increments the map revision once. Portable files retain participant-name propagation across that person’s maps. Account display-name changes still update the profile alone. Other people’s views and downloads use the current profile name even when a tab saved a map with the earlier name.

## Measured results

The [Worker and PGlite benchmark](../scripts/measure-save-conflicts.mjs) aligns every initial read before allowing writes. It checks saved content, owners, acknowledgements, untouched maps and the final generation. These counts apply to each of three cases with 101 maps. They cover separate owners’ private maps, one owner’s separate private maps and separate owners’ shared maps.

| Simultaneous writers | Previous attempts | Previous saves | Phase 1D attempts | Phase 1D saves |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 3 | 2 | 2 | 2 |
| 4 | 10 | 4 | 4 | 4 |
| 8 | 26 | 4 | 8 | 8 |
| 16 | 58 | 4 | 16 | 16 |
| 32 | 122 | 4 | 32 | 32 |

All 186 independent writes committed once. Two competing edits produced one commit and one 409 response. Two identical edits produced one commit and one replay acknowledgement. PGlite queues calls internally.

- **Separate PostgreSQL sessions.** The [PostgreSQL 17.7 check](../scripts/measure-postgres-saves.mjs) held the generation lock until all eight connections were waiting. On the first database call, the old function accepted one rename and requested seven fresh reads. The new function accepted eight renames and, in another round, eight two-record map and idea batches. A two-session collision on one map committed exactly one batch and left no orphan idea. Worker revalidation rejected the losing edit and acknowledged an exact retry.
- **Browser recovery.** The [two-tab check](../scripts/measure-browser-saves.mjs) paused both requests after validation. Separate maps both saved. For the same map, the losing tab displayed its unsaved edit and downloaded a workspace containing it. The winner’s value remained in PostgreSQL. The [settings walkthrough](../tests/map-capacity-browser.test.mjs) also checked Canvas, Outline, visibility, a private questionnaire draft and portable files.
- **Dependency changes.** [Forced races](../tests/save-dependencies.test.mjs) covered copy permission, co-sign freshness, hidden linked wording, comparison access, stale batches and replay. [Account checks](../tests/independent-saves.test.mjs) exercised eight first sign-ins, two tabs initializing the same participant, original wording edits, profile changes, older clients and a failed database request. [Database checks](../tests/independent-saves-database.test.mjs) verified unchanged records across the migration, service-only privileges, ownership and the last available slot at each content limit.
- **Scale.** In the [private library controls](../scripts/measure-scalability.mjs) at 1,000, 10,000 and 100,000 maps, both rename and new wording commits visited four canonical records with the current generation and five with a deliberately older generation. These transaction-local counters exclude the earlier validation read and other tables. The built Worker opened, polled and saved at all four fixture sizes.

## Remaining limits

The lock still serializes commits. These local tests measure correctness under specific overlaps and do not establish hosted throughput. Multi-page reads still restart on generation changes. Copied or linked wording, visibility transitions, questionnaires, deletions, comparisons, co-signs, facilitated actions and clients missing capabilities retain stricter freshness checks. They can still exhaust the retry budget under sustained writes. No automatic merge occurs for different edits to one map.

## Verification and release

All **91 local release checks passed** with Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and Chromium over loopback. The local report is `build/verification/2026-12-15T19-36-07-246Z-44512/summary.json`. The account suite also passed separately after the final display-name change. The rebuilt standalone questionnaire opened with both sample compass points. Hosted checks, live migrations and deployment remain pending.

Run from the repository root with the [existing development tools](../README.md#development). The optional PostgreSQL check uses a local Docker socket on Linux and a pinned official image. Docker may fetch the image on first use. The container runs with networking disabled, temporary storage, no published ports and no host mounts. It is removed after the run. The image can remain cached. The other checks use fictional, disposable fixtures without Docker.

```sh
node scripts/verify.mjs
node scripts/measure-save-conflicts.mjs
node scripts/measure-postgres-saves.mjs
node scripts/measure-browser-saves.mjs
node --expose-gc scripts/measure-scalability.mjs 1000
node --expose-gc scripts/measure-scalability.mjs 10000 --fixed
node --expose-gc scripts/measure-scalability.mjs 100000
node scripts/build-cloudflare.mjs
node scripts/measure-worker.mjs
```

For an owner-approved release, rehearse [the four Phase 1C migrations](selective-loading.md#verification-and-release-notes) followed by [20261215050000_independent_saves.sql](../supabase/migrations/20261215050000_independent_saves.sql). Check index build time, unchanged records and service-role grants before deploying the Worker and client. The previous strict commit function remains available to the Phase 1C build if rollback is needed. Reverting to Worker 73 would restore the earlier installation limits.

The next decision is whether to start backups and restore testing. The security assessment and production rollout remain separate.
