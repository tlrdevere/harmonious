# Phase 1E — Backups and recovery

**December 18, 2026. No verified recovery point.** The owner checked the Harmonious beta under **Database → Backups** and reported that no successful backup was listed. No independent copy has been verified. The owner deferred backup work during live testing and plans to revisit it well before public launch. Loss of live work may be irreversible. No export, backup activation, paid plan or test site has been authorized.

**December 17, 2026.** The owner also declined the one-time beta export for the Phase 4 release. No backup was taken. Fictional rehearsals cannot recover live work. See the [beta preflight](phase-4-release-readiness.md#beta-preflight).

**December 15, 2026. Local drill passed. Live recovery remains unverified.** The tools in this branch run outside the Worker. No production copy was taken, scheduler installed, paid service enabled or restore attempted. A workspace download omits account and permission state. Keep using it for personal copies only.

**Owner decision — defer backup activation and stay on Free.** No manual or automatic backup routine is in effect from this work. The proposals below are for future consideration. See the [readiness record](production-readiness.md) for the rehearsal through all 28 migrations.

## What is known about the beta

Before the December 18 database upgrade, a read-only review of the Harmonious beta project found a Free organization, PostgreSQL 17.11.0.003, nine application tables and 22 migrations through questionnaire consent. The connected tools do not list successful backups. The latest usable recovery point, effective retention, independent storage, alert delivery and time to restore the hosted service are unknown.

The dashboard observation does not establish whether an independent copy exists elsewhere. Before relying on any existing copy, confirm its UTC recovery point, coverage, retention, key access and successful isolated restore. Keep evidence free of credentials and participant data.

### One-time protection for the 22-migration beta

**Deferred proposal.** Recheck the deployed schema and coverage when the owner revisits backups. The scope below describes the historical 22-migration beta. The [live schema now has 40 migrations](post-roadmap/migration-review.md). It is separate from approval for a testing deployment.

1. Name the operator, private off-site destination, authorized readers, independent key custodian and deletion date. Confirm that the location and handling of sensitive member and identity data are permitted. Check storage, transfer, compute and provider limits. Stop for separate approval before any cost. Do not send keys, credentials or archives through chat.
2. Rehearse on an approved isolated host with fictional data first. Confirm PostgreSQL 17 tools, the read-only role, the exact 22-migration prefix and the [operator setup](#operator-setup-for-a-future-approved-deployment). Estimate the window for both capture and verification. Authorize a specific window and one copy separately from any database or release decision.
3. Once [writers are paused and drained](post-roadmap/maintenance.md#during-a-separately-authorized-window), capture one encrypted snapshot of the nine application tables and email identities, including the migration record and counter state. Retain the matching source separately. Sessions and provider settings are outside this copy. Require full readback from independent storage, authentication and an isolated restore check. Record only UTC time, aggregate results and duration. Never restore over the live project as a test.
4. Confirm a viable hosted recovery route, identity continuity and who can authorize it. A successful local load alone cannot confirm hosted recovery. Reassess the cutoff if writes resume. One copy cannot recover work saved after its snapshot. This scope excludes scheduling, a plan upgrade, live restore, migration, changes to the Worker and invitations.

[Supabase's backup guide](https://supabase.com/docs/guides/platform/backups) recommends regular off-site exports for Free projects. Managed daily backups provide 7 days on Pro, 14 on Team and up to 30 on Enterprise. A daily backup can lose a day's work. Point-in-time recovery (PITR) is an additional paid option with its own retention and compute requirements. Obtain a current quote for the whole configuration before choosing it. Keep the independent copy even with managed recovery.

### Decisions before activation

These are **proposed targets**, pending owner approval and timed tests on a representative installation. The clock for lost work starts at the last recoverable snapshot. Restoration time runs from the incident through successful sign-in and verified service.

| Use | Maximum lost work | Time to restore | Proposed protection |
| --- | --- | --- | --- |
| Small pilot | 24 hours | 8 hours | Independent capture every 12 hours, managed daily recovery when funded |
| Paid sessions | 15 minutes | 4 hours | Assess managed PITR and test the actual restore path before promising this |

If PITR is unaffordable, measure hourly independent captures against a newly agreed loss budget. Hourly copies can lose an hour plus delays. They cannot meet a 15-minute target. Agree on a named operator and alternate, independent storage and key custodians, data location, retention, deletion obligations, alert destination, provider budget and maintenance window. Confirm client consent before copying real data to a new location.

## Rehearse with fictional data

Use Node 24, the installed development dependencies and a trusted local Linux Docker daemon at `/var/run/docker.sock`. The commands need no live credentials or database client on the host.

```sh
node scripts/backup.mjs drill --worker-73
node scripts/backup.mjs drill
```

The first command uses the Worker 73 migration prefix and the current Worker's legacy database path. The second uses all migrations on this branch. The [sandbox](../scripts/recovery-sandbox.mjs) pulls digest-pinned PostgreSQL 17.7 and Supabase Auth 2.186.0 images before generating identities. Containers use temporary memory-backed storage, no published ports, no external network, no persistent log driver and no SMTP. Docker retains the images. The rehearsal removes its key, archive, scratch files and containers on normal completion or a handled failure. Check for leftovers after any interruption.

The [fixture](../tests/recovery-fixture.mjs) creates four fictional accounts. The [rehearsal](../scripts/rehearse-recovery.mjs) exports a snapshot at application generation 16. While that snapshot is open it deletes a private map and saves newer work. The dump must recover exactly the earlier state. Both changes fall outside that recovery point. A separate exercise copies one reviewed private idea into the later database and checks every pre-existing record, including the tombstone and newer work, remains unchanged.

The verification compares all 11 table counts and content hashes, column signatures, generation, foreign keys, both identity sequences, triggers, row security and access grants. It then checks a real Supabase Auth email code issued inside the sandbox and three password logins with their original UUIDs. It checks both participants' maps, consent withdrawal, private answers, idea history, co-signs, comparisons, discussions, read and muted activity, facilitator permissions, pending drafts and attribution. Approving a restored draft must append a correctly attributed audit entry and notification. The fixture simulates organizer eligibility in the Worker's Auth admin lookup. Email delivery, production network routing, actual project settings and hosted recovery are outside this test.

### Timed local results on December 15, 2026

Implementation `a580d2d` on `feature/phase-1-scalability` passed all 94 local release checks. The three backup suites also passed separately after final CLI and timestamp checks. Both drills ran separately from the release runner. An additional empty-database check exercised unused sequences and the operator's `restore-check` against a separate disposable PostgreSQL cluster.

| Schema | UTC capture start | Capture, two later writes and age check | Restore and verification | Selective copy and checks |
| --- | --- | --- | --- | --- |
| Worker 73, 22 migrations | 20:04:36.010 | 0.903 s | 5.544 s | 1.004 s |
| Phase 1D, 27 migrations | 20:05:02.955 | 1.017 s | 5.620 s | 0.956 s |

Both recovered generation 16 with no missing or changed rows at that point. Restore timing starts with the encrypted archive and a running empty PostgreSQL instance. It includes decryption, Auth setup, schema creation, import, verification, fresh sign-ins and draft approval. Each fictional dump was about 13 kB. These measurements exclude incident detection, remote retrieval, machine provisioning, deployment, real mail and traffic cutover. Measure all of those separately before setting service expectations.

## Coverage and limits

| Included in an encrypted archive | Recovery details |
| --- | --- |
| `harmonious_records`, `harmonious_generation` | All record types, profiles and owner IDs, history, visibility, revisions, deleted maps and current generation |
| `harmonious_facilitation_{grants,operations,drafts,audit}` | Grants, operation receipts, private drafts, attribution and the audit sequence |
| `harmonious_activity_{events,recipients,mutes}` | Event history, read and suppression state, mutes and the event sequence |
| `harmonious_blocks` after the Phase 4C migration | Existing blocks at the recovery point. Reconcile newer blocks and account closures before restoring access. |
| `auth.users`, `auth.identities` | Email identities, UUIDs, metadata and sensitive Auth fields including password hashes and transient verification state |
| Encrypted manifest | Source reference, conservative UTC job start, PostgreSQL version, schema and data fingerprints, sequence positions, observed migration names and versions, matching local migration SQL |

The Phase 4C report queue is excluded. The archive contains no `harmonious_reports` rows. Restoring recreates an empty queue, so pending reports are lost and resolved or expired evidence cannot reappear from this archive. The original map or message can still exist in the application records. Backup activation remains deferred.

The database tools require PostgreSQL 17 and an ordered prefix of the reviewed migration names starting with the 22 Worker 73 migrations. Hosted version timestamps can differ from Git. The manifest retains those source versions. Migration text comes from Git. Matching names alone cannot certify live functions or grants. Check for manual DDL changes and retain the matching Git revision and locked dependencies separately. Restore runs only trusted, matching checkout migrations. Provider Auth migrations come from the pinned Auth image. A schema mismatch requires review and a compatible sandbox before relying on the copy.

The capture refuses unexpected `public.harmonious_*` tables or sequences, unfamiliar migrations, non-email identities, MFA enrollment, phone, SSO and anonymous accounts. Revisit the inventory whenever features change, including future pods and their isolation tests. The archive excludes sessions, refresh tokens, Auth audit logs, custom database roles and passwords, platform configuration, Worker secrets, billing, DNS and object storage. Use fresh sessions. Preserve configuration and credential recovery procedures separately. If uploads are added, back up the actual Storage objects plus metadata, access policies, versions and deletion state separately and test them together.

## Operator setup for a future approved deployment

Use a dedicated hardened POSIX host, a reviewed read-only checkout, Node 24 and PostgreSQL 17 `psql` and `pg_dump` on a trusted PATH. Run outside the application and ordinary development or CI jobs. Use a dedicated, access-controlled off-site account independent of Supabase and the deployer. Require protected versions or immutable snapshots controlled by a separate principal. Keep archives, credentials, temporary plaintext and recovery keys outside Git, preview assets, build output and chat.

1. Provide a restricted database login that can read every covered row, the two sequences, `auth.mfa_factors` and the migration ledger and can export a snapshot. Require schema usage, complete visibility under RLS and no application writes. Confirm these rights with the provider. Never grant them to a browser or the Worker. The preflight disables silent RLS filtering and requests read-only transactions. A Worker API key cannot perform this job.
2. Supply a private POSIX off-site filesystem with hard links, atomic publication and directory sync. Verify the intended mount and account are available before each job. A local fallback directory would give false confidence. Test readback from a second operator host. Reserve a separate directory under independent key custody. Both directories must be owned by the operator with mode 0700. No object-store client is bundled.
3. Set `HARMONIOUS_BACKUP_PROJECT` to the expected 20-character project reference from the approved inventory, `HARMONIOUS_BACKUP_DIR` to the absolute off-site directory dedicated to this project and `HARMONIOUS_BACKUP_KEY_FILE` to an absolute path in the separate key directory. Generate a new key once. Escrow a restricted recovery copy independently and test retrieval. A lost key makes its archives unusable. On rotation, use a new path and retain the keys needed by older copies.
4. Only the capture job needs libpq settings. Use `PGHOST=db.<project-ref>.supabase.co` with a plain `PGUSER`, or the Supabase session pooler hostname and `PGUSER=<role>.<project-ref>`. Require `PGPORT=5432`, `PGDATABASE=postgres`, `PGSSLMODE=verify-full`, absolute `PGSSLROOTCERT` for the trusted CA and an absolute `PGPASSFILE` restricted to this host, database and role (0400 or 0600). Use the provider's session settings. Transaction pooling cannot keep the snapshot open. Keep credentials out of arguments and logs.
5. For a restore check use a dedicated operator-owned 0700 `HARMONIOUS_RESTORE_TEMP` on encrypted storage or tmpfs. Disable unencrypted swap and core dumps. Require a trusted isolated Docker host. A decrypted dump exists in private staging until the check finishes. The PostgreSQL sandbox has a 512 MiB tmpfs including WAL and indexes. Check space against expanded database size. Increase capacity through a reviewed change and rehearse again if needed.

```sh
# One-time key setup
node scripts/backup.mjs init-key

# Capture and check the newest completed copy
node scripts/backup.mjs create
node scripts/backup.mjs status

# Use the exact basename returned by create and the corresponding key
node scripts/backup.mjs verify "$BACKUP_NAME"
node scripts/backup.mjs restore-check "$BACKUP_NAME"
node scripts/backup.mjs retention
```

`create` uses a single exported repeatable-read snapshot for the fingerprints and data-only custom dump. It streams into 1 MiB AES-256-GCM frames with a separate HKDF-derived key per archive. An authenticated final manifest commits to the SHA-256 and byte count. Only a successful dump, closed snapshot and complete readback can publish the file. Existing copies cannot be overwritten by these commands. Full-table hashing plus the dump reads the data twice. Schedule outside peak hours, monitor load and avoid concurrent schema changes. The snapshot session has a 15-minute idle timeout. Abort and review long runs or capacity failures.

`verify` authenticates the selected archive, project, recovery time and migration compatibility. `restore-check` additionally loads data into a fresh, isolated local database and compares it to the recorded snapshot. It accepts no restore destination. It runs no participant sign-ins or sample writes. It uses local superuser privileges to suppress triggers during loading, checks foreign keys afterward and destroys the sandbox. Hosted Supabase can require a provider-assisted recovery route. A successful cryptographic check alone says nothing about hosted restorability.

## Schedule, alerts and retention

If the owner chooses the automated pilot proposal, configure the following jobs only after approval. Use UTC and a trusted scheduler with timeouts, overlap prevention and an independent missed-run alarm. The [optional systemd templates](../ops/backup/README.md#optional-scheduled-capture-and-monitoring) contain no site settings. Keep all credentials, actual environment files and notification destinations outside the repository.

| Schedule | Job | Alert condition |
| --- | --- | --- |
| 00:00 and 12:00 | Check the mount, run `create`, record the completed basename and run `verify` against the off-site copy | Any nonzero result, timeout, missing completion within 30 minutes or unreadable remote copy |
| Every 15 minutes on an independent monitor | Check the mount and run `status` with `HARMONIOUS_MAX_AGE_HOURS=18` | Any failure, no heartbeat for 30 minutes or age above 18 hours. Escalate before the 24-hour limit |
| Weekly and after each rotation | Run `retention`, verify an older protected copy with its escrowed key and reconcile missed periods | Missing copy, broken key retrieval, deletion policy conflict or failed integrity check |
| Monthly, before paid use and after schema, Auth or provider changes | Run both fictional drills. Separately use an approved recovery host for an off-site `restore-check` and periodic end-to-end recovery test | Any mismatch, missing privilege, broken login, alert delivery failure or recovery time beyond target |

Only record a success heartbeat after the job exits zero. Send the primary operator and alternate a job identifier, UTC time, last good recovery point and failure state. Never forward raw tool errors, rows, tokens or credentials. Test the alert route by withholding a synthetic heartbeat and using a corrupted disposable copy. No scheduler, alert destination or remote storage is provisioned by the CLI.

`status` reads back the newest completed archive, including every tie, and checks the project, timestamp, format, metadata and age. The default age limit is 24 hours. A damaged newest copy fails even if yesterday's copy is intact. Older copies need separate verification. `retention` proposes keeping the newest copy for each of the latest 30 occupied UTC days and 12 occupied weeks starting Monday. The same copy can satisfy both. Set `HARMONIOUS_KEEP_HOURLY` to retain additional occupied hours if approved. The lists use filenames for older copies. Neither command deletes anything. Review protected versions, old keys, gaps, contractual limits and deletion requests before any separately authorized expiry.

On failure, preserve the last known good copy and suspend expiry. Confirm the remote mount, clock, free space, key access, certificate, read rights, client versions, snapshot duration and schema compatibility. Inspect only restricted operator diagnostics. After interruption check for stranded containers and private staging directories beginning with `.harmonious-` or `harmonious-restore-`. Remove only confirmed abandoned resources using the approved secure cleanup procedure. Retry, verify from the independent location and record the gap. Escalate to the owner immediately if there is no confirmed recovery point or sensitive data might have escaped.

## Recover the whole service

1. Declare the incident, record UTC times, restrict access and pause writes and outbound messages. Preserve evidence and take a protected copy of the current state if safe. Determine the last good point before the incident, its schema and exact Worker revision. Quantify later work at risk and obtain owner approval for the recovery point and outage.
2. Prefer an available managed backup or PITR restored into a separate restricted project when supported. If the independent archive is required, retrieve it and its key separately. Verify it and run `restore-check` first. Work with Supabase on a compatible isolated target, the Auth version, UUID-preserving import, schema privileges, trigger handling, sequence positions and migration history. Rebuild the approved migration prefix from Git and reconcile the seeded generation row. Never pipe a dump into a running beta or expose the local sandbox to clients.
3. Keep mail, webhooks and notifications disabled and deny public access during review. Check table and column fingerprints before any new writes. Check all Auth references, owner and organizer UUIDs, roles, grants, RLS, RPCs, triggers and sequences. Reconcile later deletions, consent withdrawals, access revocations, bans and other privacy changes before reopening. Expire pending codes and recovery links, revoke previous sessions, rotate credentials as needed and require fresh sign-in. Escalate any gap in the audit trail.
4. Restore the matching Worker from the [deployment record](deployment-status.md) and [release process](cloud-deployment.md). Recover the exact HTTPS `APP_ORIGIN`, Auth Site URL and redirects, project URL, publishable and server-only keys, `SIGNUP_MODE`, invitation list when used, `TEST_ACCOUNT_ADMIN_ID`, Auth rate limits and challenge settings from restricted configuration records. Restore custom SMTP and the [email code template](../supabase/templates/magic-link.html). Review [beta settings](independent-beta.md) and DNS. Keep credentials separate from the Git revision.
5. Test with approved disposable identities and a controlled mail sink. Verify sign-in, private and shared views, questionnaire consent, facilitator access and attribution, activity, a save and reload, and rejection of unauthorized access. Have an independent reviewer confirm the restored state. Only the owner authorizes cutover. Keep the previous system isolated and read-only as a fallback, prevent two writers and reconcile any new writes before reversing a cutover.
6. Resume traffic and outbound services in stages. Check error rates, sign-ins, writes and alert delivery, then confirm a new off-site backup. Record actual lost work, recovery time, outstanding discrepancies and cleanup. Dispose of temporary copies under the retention policy.

## Recover one deleted map or a related group

Verify the requester and owner, authorization, affected IDs, deletion time, consent and dependencies. Check existing revisions, the deletion marker and owner-held downloads first. Preserve current work. Inspect the last good point in a restricted recovery environment with outbound traffic disabled. The CLI's disposable check destroys its target, so use an approved separate investigation environment for any real extraction.

For a simple private map, review the content with the owner and create a private copy with new map, node and idea IDs through the normal validated save path. Preserve the deletion marker. Check the owner can read the copy, others cannot, and later work is intact. Re-sharing requires new consent. For linked records, review the complete dependency set including ideas, versions, comparisons, co-signs, attribution and other owners. Rehearse a minimal, authorized change against a copy of the current state with revision checks and a rollback plan. Never restore withdrawn access or replay notifications automatically. Record the decision and remove temporary material. The drill covers one private idea. General selective import remains a reviewed incident-specific operation.
