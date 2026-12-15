# Map capacity and baseline measurements

Phase 1A and the first Phase 1B measurements are on `feature/phase-1-scalability` at `b95ec4b`, based on `main` at `f8d42ae`. The [live beta](deployment-status.md) remains on Worker 73. This change uses the existing client, Worker and PostgreSQL schema.

## What changed

Previously, signing in for the first time with 100 active maps anywhere in the installation returned HTTP 503 on the first workspace request. The profile and private starter map failed validation together. With 101 maps in a disposable database, even editing a single private starter in another account failed.

The shared validator now checks each map's structure independently of the number of maps. The creation and copy actions also accept libraries of more than 100 maps. No existing maps, owners, revisions, sharing settings or histories need conversion.

Current clients advertise `large-library-v1`. Older tabs can still work with up to 100 maps in their own view. An older tab that would receive or create a larger library gets `409 CLIENT_UPDATE_REQUIRED` with guidance to preserve local work and open a fresh tab. Unavailable comparison placeholders count for this compatibility check because older readers count them too. Other people's private maps do not count. For portable backups with more than 100 maps, use an updated standalone reader.

Map size, save and import protections still apply. Maps allow 2,000 nodes, account saves allow 500 record changes per batch, and requests and file imports retain their existing byte limits (2 MB for ordinary saves and workspace files). An export can exceed the import limit. Check file size before relying on a round trip. Workspace downloads contain the user's current view and cannot restore the entire service.

## Reproduce the baseline

Run `node scripts/measure-map-capacity.mjs` from the repository root with the installed development dependencies. It uses the test suite's disposable PGlite database and the complete migration sequence. Only the generator and aggregate results are kept. The script closes the database even if a check fails.

One account opens its single starter map, lists an empty Activity inbox and edits its own map name. The other maps are private. The fixture starts with four blank maps. Each additional map has three frames, four content nodes including a child, one cross-frame connection and a wording revision. Text comes from the existing fictional examples. The 1,000-map sample also increases the number of participants.

| Participants | Maps | Records | Workspace snapshot, bytes | Workspace response, bytes | Open, ms | Activity, ms | Save, ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 10 | 44 | 38,399 | 2,098 | 2.4 | 3.1 | 5.8 |
| 10 | 99 | 489 | 513,228 | 2,098 | 18.2 | 19.6 | 31.9 |
| 10 | 100 | 494 | 518,566 | 2,099 | 18.1 | 19.6 | 36.6 |
| 10 | 101 | 499 | 523,902 | 2,099 | 17.7 | 20.0 | 30.7 |
| 100 | 1,000 | 5,084 | 5,339,648 | 7,950 | 221.5 | 236.8 | 352.4 |

These are local medians of five sequential calls after one warm-up per operation on Node 24.22.3. Timings cover application logic and embedded PostgreSQL. They exclude network travel, authentication and browser rendering. Byte counts measure compact JSON before compression. Activity's database snapshot grew from 38,422 to 5,339,671 bytes while its response stayed at 200 bytes. This baseline cannot establish live capacity or concurrent throughput.

## Verification and next decision

All 82 local release checks passed with `node scripts/verify.mjs` on December 15, 2026. The run used Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and system Chromium over loopback. The local report is `build/verification/2026-12-15T18-23-34-640Z-5746/summary.json`. The standalone questionnaire starter and both compass points also passed a separate browser check. Hosted CI and deployment remain pending.

- [Account and database checks](../tests/map-capacity.test.mjs) cover new accounts at the boundary, private and shared libraries, retries, authorization, deletion, unavailable sources, facilitation, Activity and older readers.
- [Browser checks](../tests/map-capacity-browser.test.mjs) exercise a first login, private questionnaire, reload, 101-map download, standalone opening and private-copy import.
- Additional in-memory checks opened one new account from four simultaneous requests after 100 private maps. All four returned the same single starter. A separate fixture accepted participant 500 and rejected 501 under the Phase 1A participant check.

The [Phase 1B assessment](scalability-assessment.md) subsequently removed the 500-participant check on this branch. The Worker still reads installation-wide snapshots and the shared limits of 15,000 wording identities and 10,000 co-signs remain. Selective loading is the next decision. Keep production deployment separate. Once the installation exceeds 100 active maps, a rollback to Worker 73 can block saves. Prepare a compatible fallback before a live rollout.
