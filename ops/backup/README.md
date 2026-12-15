# Operator setup for a manual or scheduled backup

**Deferred by the owner on December 15, 2026.** These optional Linux tools are inactive. Nothing runs automatically from a checkout. See [the readiness record](../../docs/production-readiness.md) and [recovery](../../docs/recovery.md) if backup activation is revisited.

## Prepare once

1. Use a trusted private Linux computer under the operator's control. Manual use needs it only while the job runs. Install Node 24, the PostgreSQL 17 client tools and util-linux with `/usr/bin/findmnt`. Use the audited checkout and a trusted PATH. Exclude this computer's credentials and backup files from Git, browser assets, diagnostics, chat and ordinary device sync. Never give a development workspace the production password.
2. Follow [operator setup](../../docs/recovery.md#operator-setup-for-a-future-approved-deployment) for the read-only database account, TLS certificate, password file, key and archive permissions. Confirm authorization for private maps and Auth records. A personal workspace download covers only part of this data. Test with fictional data first.
3. Mount independently protected storage at a dedicated mount point, for example `/srv/harmonious-backups`. Require encrypted transport or an encrypted device, protected versions, hard links and durable directory sync. The unmounted directory should be root-owned and inaccessible to the operator. The mounted root must belong to the operator with mode 0700. Confirm both the storage account and physical location. A mount name alone cannot prove independence. For a detachable device, use a stable device identity and keep a protected copy away from the computer.
4. Compare the provisioned filesystem with `/usr/bin/findmnt --json -o TARGET,SOURCE --target /srv/harmonious-backups`. Use the exact canonical target and expected source checked against the approved inventory. Never auto-fill the expected source from the current mount. The job checks both again at the end. A subdirectory of a local drive fails this check.
5. Supply these values through a protected operator environment. This example shows names and paths only. Substitute the project reference in both places, the confirmed storage source and the approved login. Session pooler settings are described in the recovery guide.

```ini
HARMONIOUS_BACKUP_DIR=/srv/harmonious-backups
HARMONIOUS_BACKUP_SOURCE=<approved-source>
HARMONIOUS_BACKUP_PROJECT=<project-ref>
HARMONIOUS_BACKUP_KEY_FILE=/var/lib/harmonious-keys/current.backup.key
PGHOST=db.<project-ref>.supabase.co
PGPORT=5432
PGDATABASE=postgres
PGUSER=<restricted-backup-role>
PGSSLMODE=verify-full
PGSSLROOTCERT=/etc/harmonious-backup/ca.crt
PGPASSFILE=/var/lib/harmonious-access/.pgpass
```

The password belongs only in the operator's private password file. Keep the key in a separate operator-owned 0700 directory. Generate it once with `node scripts/backup.mjs init-key` as that operator. Store a second copy of the exact key file separately in a secure vault, check retrieval and limit who can read it. Never replace a key still needed for older copies.

## Manual capture

With the environment above prepared, run from the checkout as the operator.

```sh
node scripts/backup-job.mjs manual
```

The job checks the mount, makes a new encrypted archive, verifies that exact file and the newest archive, then checks the mount again. It prints the filename, UTC recovery point, dump byte count and `"verified":true` on success. It needs no alert hook and sends no messages. It does not check the time since your **previous** run. Use a calendar reminder if you choose a weekly schedule. Check the timestamp after each run and preserve multiple generations under the agreed retention rules.

**First copy and before a release:** retrieve the protected copy and escrowed key independently. On a trusted isolated recovery machine, configure the archive, key and project settings plus a dedicated private `HARMONIOUS_RESTORE_TEMP` as described in [recovery](../../docs/recovery.md). Leave database credentials off this machine. Put the exact basename from the receipt in `BACKUP_NAME`.

```sh
node scripts/backup.mjs verify "$BACKUP_NAME"
node scripts/backup.mjs restore-check "$BACKUP_NAME"
```

The second command imports into a disposable local database and checks it. Record the UTC recovery point, verification, restore time, responsible operator and next due time in restricted operations records. This exercise cannot certify a hosted cutover. If any step fails, keep previous copies and postpone database changes until recovery is demonstrated. Never test a restore over the running beta.

## Optional scheduled capture and monitoring

Use only if the owner chooses the twice-daily policy. Use a dedicated always-on capture host and a separate monitor with synchronized clocks. The monitor needs a read-only mount, the same project and archive settings, access to the key and its own notification hook. Give it no PostgreSQL access. Protect both hosts as custodians of private data. Use systemd with the reviewed checkout at `/opt/harmonious` and a dedicated `harmonious-backup` account. Match file ownership on both hosts. Adjust the unit PATH and mount override for the approved installation.

- Install the service template, relevant instance drop-in and timer preserving their names and directory structure under `/etc/systemd/system`. Use root-owned read-only code, units and configuration. The capture drop-in allows writes to the archive mount. The monitor has no such exception.
- Use root-only `/etc/harmonious-backup/capture.env` and `/etc/harmonious-backup/monitor.env` on their respective hosts. Include the required settings above, `HARMONIOUS_MAX_AGE_HOURS=18` and `HARMONIOUS_BACKUP_NOTIFY` pointing to an absolute executable path. Put only the capture settings on the capture host. Keep passwords and keys out of environment variables.
- Provide a trusted local notification program in a protected directory, owned by root or the operator, without symlinks or group or other write permissions. It receives two arguments, `capture` or `monitor`, then `ok` or `failed`. Only PATH is supplied. Read any notification credentials separately. Send no archive names, database contents, raw errors or credentials. Return zero only after the monitoring service accepts the event, within 15 seconds. Use separate expected check-ins for each job. A later success on the other job must never clear a missing capture.
- Configure an external service to alert the designated operator and backup contact on failure, no capture success within 30 minutes of a due time, or no monitor success for 30 minutes. This catches a dead host, startup failure or broken hook. Check the messages actually arrive using a synthetic failure and a withheld test check-in. Record the result. No alert service is included.

On each approved host run `systemd-analyze verify` on its installed service instance and timer, then `systemctl daemon-reload` as administrator. Start the relevant service once and check the receipt, off-site restore and notification delivery before enabling its timer.

```sh
# Capture host only
systemctl start harmonious-backup@capture.service
# After verification
systemctl enable --now harmonious-backup-capture.timer

# Independent monitor only
systemctl start harmonious-backup@monitor.service
# After verification
systemctl enable --now harmonious-backup-monitor.timer
```

Confirm the next runs with `systemctl list-timers 'harmonious-backup-*'`. The UTC schedule is midnight and noon for capture and every 15 minutes for checks. Observe a full cycle. A persistent timer can run a missed job after startup. The same instance cannot overlap itself. Check for manual work before starting a scheduled capture. Disable future runs with `systemctl disable --now` and the respective timer name. Check any running service separately. Disabling a timer leaves existing archives intact. Never rely on a disabled job for coverage.
