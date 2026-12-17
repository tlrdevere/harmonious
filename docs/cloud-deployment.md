# Release the beta from GitHub

The owner can run [Deploy beta](https://github.com/tlrdevere/harmonious/actions/workflows/deploy-beta.yml) from any device. This workflow only releases on a manual **deploy**. Before merging to `main`, verify that no separate Cloudflare build trigger can deploy automatically. Read the [Phase 4 release assessment](phase-4-release-readiness.md) before attempting an upgrade.

## One-time setup

1. In the repository's **Settings → Environments**, create or open `production`. Under **Deployment branches and tags**, choose **Selected branches and tags**, allow the branch `main` and add no tags. Keep write access to `main` limited to trusted maintainers. Review changes to workflows and release scripts before merging. The manual run by the owner is the approval step.
2. Create a dedicated Cloudflare API token. Prefer **Individual Workers Editor** for `harmonious-beta` only. If unavailable, **Workers Scripts Write** on the single beta account is sufficient but covers other Workers in it. See [Cloudflare deployment permissions](https://developers.cloudflare.com/api/workers/deployments/methods/create/).
3. Under **Environment secrets** for `production`, add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Keep them out of chat, cloud development environments and repository-wide secrets. Supabase, Turnstile and sign-up configuration stay on the Worker. If [GitHub environment protections](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments) are unavailable, leave the token unconfigured.

## Check or release

Open **Actions → Deploy beta → Run workflow**, choose `main`, then choose an operation.

- **check** is the default. It runs the full suite and checks the verified artifact, commit and migration baseline. With both secrets set, it also reads Cloudflare's active version, latest upload, runtime and bindings. With neither set, the summary identifies the skipped Cloudflare checks. A successful check does not prove write access.
- **deploy** repeats verification, uploads the same run's tested Worker with strict inheritance of all nine bindings, checks the staged version, then directs 100% of traffic to it. The workflow checks the [live beta](https://projectharmonious.app) and records the commit, Worker digest and release IDs in the run summary. Record the result in [deployment status](deployment-status.md).

The release job runs on a fresh runner. Tests, dependency installation and builds receive no production credentials. Avoid parallel dashboard or Wrangler changes while the workflow is running.

## Custom domain

Cloudflare manages the custom domain, the origin and the test administrator setting. The root [Wrangler configuration](../wrangler.jsonc) keeps dashboard variables on upload. Do not paste the dashboard's generated variable list into Git. A Wrangler dry run has no access to the actual values.

The release job uses the Cloudflare versions API independently of Wrangler. It inherits all nine settings and verifies the [expected address](../scripts/beta-origin.mjs) on the current and candidate versions. The origin and administrator ID are plain text. Seven other bindings remain secrets. The [post-deployment check](../scripts/check-live-release.mjs) rejects redirects so the old host cannot stand in for the new one.

Changes made in the dashboard can create a new Worker version. Review the active version and most recent upload against the deployment history before the next release. Keep the provenance and migration checks in place. A dashboard edit does not authorize a code release.

## If a release stops

- **Main moved** — Review the new tip and start a fresh run. A previous run cannot release a superseded revision.
- **Migration change** — The initial guard covers the entire `supabase/migrations` tree at Worker 73 (`e0c9edb`). Review and test the database change, arrange recovery, apply it separately and verify production before updating `reviewedMigrations` in [the helper](../scripts/promote-beta.mjs) and [its test fixture](../tests/promote-beta.test.mjs) to the output of `git rev-parse HEAD:supabase/migrations` for that reviewed commit. The workflow never applies SQL or checks the remote schema.
- **Unexpected upload or settings** — Inspect **Workers & Pages → harmonious-beta → Deployments**. A newer upload can affect binding inheritance even if it serves no traffic. Reconcile unexpected versions or binding changes before proceeding. A retry can reuse an interrupted upload tagged for the exact same commit and digest.
- **Live checks failed** — Check which version is actually serving traffic before retrying. Only use a fallback verified against the current database, bindings, scale and access rules. Worker 73 and `97e4ebd` ignore member blocks. Once blocks are possible, keep the app closed if a compatible version is unavailable. The workflow never rolls back data or automatically changes traffic after a failed live check.
