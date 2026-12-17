# Backups and production readiness

**Historical Phase 1 review.** Use the [Phase 4 release assessment](phase-4-release-readiness.md) for the current eight migrations, safety requirements and release order. The fallback tested below ignores member blocks.

December 15, 2026 · `feature/phase-1-scalability` · implementation `724a2a8` · includes `main` at `87b3129`.

**Owner decision on December 15 — defer backup activation and stay on Supabase Free.** No participant data was exported, subscription changed, timer installed, hosted permission changed, migration applied or release made. The [deployment record](deployment-status.md) still identifies Worker 73.

There is no verified live recovery point. In a serious data loss event, some or all work could be unrecoverable. The owner has deferred both manual and automatic backups for the current pilot. Revisit recovery before changing the live database or expanding the pilot. The [existing recovery notes](recovery.md) and [inactive operator tools](../ops/backup/README.md) are available for a future review.

## Evidence for the operator

### Read-only checks on the beta

- The project reported PostgreSQL 17.11.0.003 and the expected first 22 migration names in order, ending at `questionnaire_consent`. An aggregate comparison of relation and column names, underlying type names, type modifiers, generated and identity flags and nullability matched the local Worker 73 database for 61 columns on nine application tables and 44 columns on two Auth tables. This does not check participant rows, provider settings or complete schema equivalence.
- All nine application tables had row security enabled. Neither browser role had direct table or column privileges in the checks. All 40 application functions passed the execution, invoker and fixed search path checks. This is a limited comparison with the existing [role contract](security-assessment.md).
- Two ID counters had broader permissions than the local contract. Client roles had extra privileges on the facilitation audit counter and the service role had update permission on both counters. No counter or participant values were read. The [sixth pending migration](../supabase/migrations/20261215060000_sequence_permissions.sql) removes the excess privileges and retains service usage and read access. The [permission test](../tests/security-database.test.mjs) simulates the broader grants before applying the fix. Recheck effective permissions after application, including any inherited privileges.
- The Supabase connector did not expose backup history. The cloud network returned HTTP 403 for the dashboard, beta homepage and hosted release checks. Confirm existing jobs and available restore points independently. The private GitHub environment, target account permissions, deployed version, Auth and mail settings, actual alert delivery and hosted restore path remain unverified here.

### Local evidence with fictional data

Preflight and all 97 local release checks passed on December 15. The two affected backup suites also passed separately after the manual option was added during the run. The final application bundle retained the [previous SHA-256](dependency-review.md#december-15-2026). The ignored release report is `build/verification/2026-12-15T21-20-54-595Z-137611/summary.json`. No hosted release was attempted.

Use the [recovery sandbox prerequisites](recovery.md#rehearse-with-fictional-data) and a checkout containing the pinned fallback revision. No service URLs or operator credentials are accepted by the rehearsals.

```sh
node scripts/backup.mjs drill --worker-73
node scripts/backup.mjs drill
node scripts/rehearse-migrations.mjs
node scripts/check-fallback.mjs
```

- Both backup drills recovered generation 16, all 11 tables and both sequences, verified three password sign-ins and one email code and recovered a private idea without overwriting newer work. Restore and verification took 7.905 seconds on 22 migrations and 6.142 seconds on 28. These small local tests exclude provisioning, retrieval, real mail, recovery approval and cutover.
- The [upgrade rehearsal](../scripts/rehearse-migrations.mjs) captured a 22-migration backup at 21:26:51 UTC, then applied the four scoped data changes, independent saves and the permission correction in order. All 226 fictional records and the other table fingerprints, column signature, generation and sequence positions were unchanged after each transaction. The six local transactions took 25.230 ms combined on this small fixture. They do not predict lock or build time on the beta. Switching between save paths preserved private edits with 101 owned maps and rejected a stale save. Restoring the initial backup into a separate empty database and verifying access and sign-ins took 6.979 seconds.
- The [fallback check](../scripts/check-fallback.mjs) built the Worker at `97e4ebd` and ran it in local workerd against a migrated PGlite database and simulated provider. With 1,001 participants and 1,103 active maps it passed first sign-in, pagination, older tab handling, strict saves, replay and conflict handling, private views, sharing withdrawal, Activity, grant revocation and reading its edit with the current code. The local candidate SHA-256 is `f88d3d2eebdf10b081591e950881a253b3088154ab459820e67ed4a6aa4aba79`. It remains under ignored `build/fallback/`, separate from deployable assets. Rebuild and approve it separately before operational use.
- The manual and scheduled job tests covered missing or changed mounts, wrong keys, readback failures, stale or corrupt archives and reporting failures using local fixtures. Both timer expressions were checked in UTC. Offline user-mode unit validation passed for both instances. The cloud host could not run the system-mode verifier. Repeat verification on the actual hosts and demonstrate alert delivery before enabling timers.

### Conditions for a release

1. Choose an acceptable amount of lost work and downtime. Approve private storage and data location, operator, key recovery, frequency, retention, deletion obligations and contact arrangements. Follow [operator setup](../ops/backup/README.md). Demonstrate a current verified off-site copy and a timed restore from separately retrieved files. For automation, test a failed and a missed job. Confirm a path back to hosted Supabase with original account identifiers. Preserve configuration separately.
2. Reconcile the [Worker 73 digest](deployment-status.md#current-release--worker-73) against the original restricted build artifact and release environment. A clean local rebuild of `e0c9edb` produced `9ecc32427e8b4cb30865c368c0ccaea90451e64c668ab691ebc940e99c8f6087`. The recorded hash starts with `2fcffe8c`. Earlier local dry-run sources reproduce the local result. This comparison cannot establish the bytes currently deployed. Do not replace the historical record with the local digest.
3. Review hosting, protected deployment access, Auth settings, data sharing expectations, monitoring, operator availability and rollback with the owner. Confirm the exact release revision and hosted checks. Rehearse on a restricted representative target and review migration lock times. Preserve a verified compatible fallback outside the development machine. Returning directly to Worker 73 after growth can reintroduce both installation limits.
4. Obtain separate authorization for the migration window. Pause writes, take a fresh verified recovery point and record the current schema and data fingerprints privately. Apply the reviewed six migrations in order. Verify preserved content, policies, grants and counter permissions before resuming. Stop on discrepancies. The existing promotion guard still pins Worker 73's migration tree `716ae06`. The prepared tree is `755032f`. Change the guard only after independent review and hosted verification.
5. Follow the separate [owner-initiated release procedure](cloud-deployment.md). Check sign-in, access, privacy, sharing withdrawal, saves, Activity and recovery coverage after release. Keep a single writer. If a change fails, pause writes and use the verified compatible Worker or the [recovery procedure](recovery.md#recover-the-whole-service) as appropriate. A restore to an older point requires an explicit decision about more recent work and privacy changes.
