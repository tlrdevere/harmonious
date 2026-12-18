# Release the beta from GitHub

**Current target · live testing.** Follow the [testing release sequence](post-roadmap-readiness.md#release-sequence). The migration guard covers the [verified 40-file beta](post-roadmap/migration-review.md#hosted-verification). The development branch recognizes the verified Worker 74 transition. Keep backups and broader launch preparations separate from this release.

The owner can run [Deploy beta](https://github.com/tlrdevere/harmonious/actions/workflows/deploy-beta.yml) from any device once the reviewed workflow reaches `main`. Only manual **deploy** and **fallback** operations change traffic. Before merging, verify that no separate Cloudflare build trigger can deploy automatically. Use the [current 18-file migration review](post-roadmap/migration-review.md) for this candidate.

## One-time setup

1. In the repository's **Settings → Environments**, create or open `production`. Under **Deployment branches and tags**, choose **Selected branches and tags**, allow the branch `main` and add no tags. Keep write access to `main` limited to trusted maintainers. Review changes to workflows and release scripts before merging. The manual run by the owner is the approval step.
2. Create a dedicated Cloudflare API token. Prefer **Individual Workers Editor** for `harmonious-beta` only. If unavailable, **Workers Scripts Write** on the single beta account is sufficient but covers other Workers in it. See [Cloudflare deployment permissions](https://developers.cloudflare.com/api/workers/deployments/methods/create/).
3. Under **Environment secrets** for `production`, add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Keep these deployment credentials out of chat, cloud development environments and repository-wide secrets. The [read-only diagnostic](release-checks.md#read-only-cloudflare-check) uses a separate, restricted HTTP secret in the private workspace. Never substitute a deployment token. Supabase, Turnstile and sign-up configuration stay on the Worker. If [GitHub environment protections](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments) are unavailable, leave the token unconfigured.
4. To authorize read-only inspection of currently shared maps after a block, verify the owner's confirmed, non-test account in **Supabase → Harmonious beta → Authentication → Users**. Compare its User UID with `TEST_ACCOUNT_ADMIN_ID` in **Cloudflare → harmonious-beta → Settings → Variables and Secrets**. Stop if they differ. In **GitHub → Settings → Environments → production → Add environment secret**, enter `MODERATION_ADMIN_ID` with that matching UID. Keep the value out of chat, screenshots and Git. The workflow rejects a missing or mismatched designation. Keep `REPORT_ADMIN_ID` absent. Any extra binding stops promotion.

## Check or release

Open **Actions → Deploy beta → Run workflow**, choose `main`, then choose an operation.

- **check** is the default. It checks both artifacts, the commit and the migration baseline. With Cloudflare credentials it also reads the active version, latest upload, runtime and bindings. For Worker 74 it also requires access to the script content endpoint. Without credentials the job identifies the skipped provider checks. Require the complete provider check before deploying.
- **deploy** repeats verification, uploads the tested primary Worker, checks the staged settings and directs 100% of traffic to it. Record the commit, both digests, release IDs and outcomes in [deployment status](deployment-status.md).
- **fallback** switches the same release to the stricter save operation. Use it for problems with independent saves. It requires the matching verified build already serving traffic and the same revision on `main`. Check for a successful deployment even if the post-deployment step failed. Repeating the operation recognizes the active fallback. **Deploy** can return to the primary after the issue is understood. Both operations run the full checks again, so plan for that delay.

The [paired rehearsal](../scripts/check-fallback.mjs) runs both bundles against the same migrated fixture. [Packaging](../scripts/verify-release-pair.mjs) checks the digests and ensures that only the save function differs. CI transfers both files from the same run. Its one-day artifact retention is temporary. Preserve a restricted copy of the tested pair, revision and digests before approving the release. If `main` moved, the active build cannot be identified or both builds share a defect, keep maintenance in place and prepare a verified repair. Do not switch to an arbitrary older version.

The release job runs on a fresh runner. Tests, dependency installation and builds receive no production credentials. Avoid parallel dashboard or Wrangler changes while the workflow is running.

## Custom domain

Cloudflare manages the custom domain, the origin and the test administrator setting. The root [Wrangler configuration](../wrangler.jsonc) keeps dashboard variables on upload. Do not paste the dashboard's generated variable list into Git. A Wrangler dry run has no access to the actual values.

The release job uses the Cloudflare versions API independently of Wrangler. It inherits nine settings and explicitly adds the verified moderation ID as a tenth server binding. The origin and both matching administrator IDs are plain text on the Worker. Seven other bindings remain secrets. Only the original Worker 73 ID and the verified Worker 74 transition can start without the moderation binding. Both require the explicit protected designation before the first upload. The job verifies the [expected address](../scripts/beta-origin.mjs) and identity on both versions. The [post-deployment check](../scripts/check-live-release.mjs) rejects redirects so the old host cannot stand in for the new one.

The **Cloudflare check passed** notice in the GitHub job confirms that the read-only check matched the runtime, bindings and designated moderator. A green job without that notice can mean that Cloudflare credentials were absent. Read the summary and resolve any skipped checks before deployment.

## Worker 74 transition

On this branch [the release helper](../scripts/promote-beta.mjs) and [read-only diagnostic](../scripts/check-cloudflare-beta.mjs) use [the same pinned identifiers and SHA-256](../scripts/worker-74.mjs). The job requires the exact deployment and version, 100% of traffic, a dashboard origin change with no release tag or commit annotation, the expected nine bindings and runtime, and the protected owner match. It refuses a direct fallback from either initial version.

Cloudflare's `/content/v2` endpoint has no version selector. Before and after reading the single JavaScript module, the active deployment must remain fixed and Worker 74 must be the newest upload. Its module must match the reviewed Worker 73 bytes. The read-only workspace token stays out of the workflow. A denied content read stops the release. Later staged and active releases must be newer than 74 and carry the release tag. A dashboard upload cannot substitute for one.

Changes made in the dashboard can create a new Worker version. Review the active version and most recent upload against the deployment history before the next release. Keep the provenance and migration checks in place. A dashboard edit does not authorize a code release.

## If a release stops

- **Main moved** — Review the new tip and start a fresh run. A previous run cannot release a superseded revision.
- **Migration change** — The guard covers the entire `supabase/migrations` tree through `community_private_saves`. Review and test the database change, obtain approval, apply it separately and verify production before updating `reviewedMigrations` in [the helper](../scripts/promote-beta.mjs) and [its test fixture](../tests/promote-beta.test.mjs) to the output of `git rev-parse HEAD:supabase/migrations` for that reviewed commit. The workflow never applies SQL or checks the remote schema.
- **Unexpected upload or settings** — Inspect **Workers & Pages → harmonious-beta → Deployments**. A newer upload can affect binding inheritance even if it serves no traffic. Reconcile unexpected versions or binding changes before proceeding. **While Worker 74 is active, stop even for a matching interrupted upload.** A newer upload makes the content check ambiguous. Require manual reconciliation and a fresh provenance review. On the ordinary tagged release path a retry can reuse a staged release for the exact commit and digest after rechecking settings.
- **Live checks failed** — Check which version is actually serving traffic before retrying. Only use a fallback verified against the current database, bindings, scale and access rules. Workers 73 and 74 and `97e4ebd` ignore member blocks. Once blocks are possible, keep the app closed if a compatible version is unavailable. The workflow never rolls back data or automatically changes traffic after a failed live check.
