# Release the beta from GitHub

**Upgrade on hold.** Check the [current release assessment](post-roadmap-readiness.md#release-sequence) first. The migration guard still covers the 22-file beta. The [December 18 inspection](post-roadmap-readiness.md#live-worker-and-public-routes) verified version 74 as active and latest. The release helper rejects it. Resolve the exact baseline and check automatic builds before merging or publishing.

The owner can run [Deploy beta](https://github.com/tlrdevere/harmonious/actions/workflows/deploy-beta.yml) from any device once the reviewed workflow reaches `main`. Only manual **deploy** and **fallback** operations change traffic. Before merging, verify that no separate Cloudflare build trigger can deploy automatically. Read the [Phase 4 release assessment](phase-4-release-readiness.md) before attempting an upgrade.

## One-time setup

1. In the repository's **Settings → Environments**, create or open `production`. Under **Deployment branches and tags**, choose **Selected branches and tags**, allow the branch `main` and add no tags. Keep write access to `main` limited to trusted maintainers. Review changes to workflows and release scripts before merging. The manual run by the owner is the approval step.
2. Create a dedicated Cloudflare API token. Prefer **Individual Workers Editor** for `harmonious-beta` only. If unavailable, **Workers Scripts Write** on the single beta account is sufficient but covers other Workers in it. See [Cloudflare deployment permissions](https://developers.cloudflare.com/api/workers/deployments/methods/create/).
3. Under **Environment secrets** for `production`, add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Keep these deployment credentials out of chat, cloud development environments and repository-wide secrets. The [read-only diagnostic](release-checks.md#read-only-cloudflare-check) uses a separate, restricted HTTP secret in the private workspace. Never substitute a deployment token. Supabase, Turnstile and sign-up configuration stay on the Worker. If [GitHub environment protections](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments) are unavailable, leave the token unconfigured.
4. Verify the owner's confirmed, non-test account in the intended installation. Set `MODERATION_ADMIN_ID` as a protected `production` environment secret to that account UUID. The workflow compares it with the Worker's `TEST_ACCOUNT_ADMIN_ID` and rejects a missing or mismatched designation. Keep `REPORT_ADMIN_ID` absent. Any extra binding stops promotion.

## Check or release

Open **Actions → Deploy beta → Run workflow**, choose `main`, then choose an operation.

- **check** is the default. It checks both artifacts, the commit and the migration baseline. With Cloudflare credentials it also reads the active version, latest upload, runtime and bindings. Without those credentials it identifies the skipped provider checks. Require the complete provider check before deploying.
- **deploy** repeats verification, uploads the tested primary Worker, checks the staged settings and directs 100% of traffic to it. Record the commit, both digests, release IDs and outcomes in [deployment status](deployment-status.md).
- **fallback** switches the same release to the stricter save operation. Use it for problems with independent saves. It requires the matching verified build already serving traffic and the same revision on `main`. Check for a successful deployment even if the post-deployment step failed. Repeating the operation recognizes the active fallback. **Deploy** can return to the primary after the issue is understood. Both operations run the full checks again, so plan for that delay.

The [paired rehearsal](../scripts/check-fallback.mjs) runs both bundles against the same migrated fixture. [Packaging](../scripts/verify-release-pair.mjs) checks the digests and ensures that only the save function differs. CI transfers both files from the same run. Its one-day artifact retention is temporary. Preserve a restricted copy of the tested pair, revision and digests before approving the release. If `main` moved, the active build cannot be identified or both builds share a defect, keep maintenance in place and prepare a verified repair. Do not switch to an arbitrary older version.

The release job runs on a fresh runner. Tests, dependency installation and builds receive no production credentials. Avoid parallel dashboard or Wrangler changes while the workflow is running.

## Custom domain

Cloudflare manages the custom domain, the origin and the test administrator setting. The root [Wrangler configuration](../wrangler.jsonc) keeps dashboard variables on upload. Do not paste the dashboard's generated variable list into Git. A Wrangler dry run has no access to the actual values.

The release job uses the Cloudflare versions API independently of Wrangler. It inherits nine settings and explicitly adds the verified moderation ID as a tenth server binding. The origin and both matching administrator IDs are plain text on the Worker. Seven other bindings remain secrets. The helper only allows the recorded Worker 73 ID to lack the moderation binding. The live dashboard version 74 also lacks it and carries no release tag, so promotion remains blocked. The job verifies the [expected address](../scripts/beta-origin.mjs) and identity on both versions. The [post-deployment check](../scripts/check-live-release.mjs) rejects redirects so the old host cannot stand in for the new one.

Changes made in the dashboard can create a new Worker version. Review the active version and most recent upload against the deployment history before the next release. Keep the provenance and migration checks in place. A dashboard edit does not authorize a code release.

## If a release stops

- **Main moved** — Review the new tip and start a fresh run. A previous run cannot release a superseded revision.
- **Migration change** — The initial guard covers the entire `supabase/migrations` tree at Worker 73 (`e0c9edb`). Review and test the database change, arrange recovery, apply it separately and verify production before updating `reviewedMigrations` in [the helper](../scripts/promote-beta.mjs) and [its test fixture](../tests/promote-beta.test.mjs) to the output of `git rev-parse HEAD:supabase/migrations` for that reviewed commit. The workflow never applies SQL or checks the remote schema.
- **Unexpected upload or settings** — Inspect **Workers & Pages → harmonious-beta → Deployments**. A newer upload can affect binding inheritance even if it serves no traffic. Reconcile unexpected versions or binding changes before proceeding. A retry can reuse an interrupted upload tagged for the exact same commit and digest.
- **Live checks failed** — Check which version is actually serving traffic before retrying. Only use a fallback verified against the current database, bindings, scale and access rules. Worker 73 and `97e4ebd` ignore member blocks. Once blocks are possible, keep the app closed if a compatible version is unavailable. The workflow never rolls back data or automatically changes traffic after a failed live check.
