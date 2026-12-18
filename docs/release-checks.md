# Repeatable release checks

Run the complete local verification with:

```text
node scripts/verify.mjs
```

The runner uses installed runtimes directly; npm is not needed to run it. It never installs dependencies, queries a vulnerability registry, applies a live migration, deploys, or pushes code. All account/browser/database checks use their existing disposable fixtures. No production Cloudflare or Supabase credentials are required.

## Additional beta checks

After the complete run, use `node scripts/check-release-readiness.mjs` on a clean checkout. It verifies the migration prefix, local Worker pair and fresh rebuild without accessing a service. Exit 2 reports pending migrations and blocks promotion. Exit 1 is a diagnostic error. Exit 0 cannot confirm a hosted release. See [current readiness](post-roadmap-readiness.md#reproduce-the-checks) for optional isolated exercises.

The separate `node scripts/check-public-beta.mjs --public` command makes signed-out requests to the live public site and its www alias. Use it from an approved network. It checks routing and access boundaries without following redirects or starting sign-in. The full suite tests the checker offline.

### Read-only Cloudflare check

**After the [Worker 75 release](deployment-status.md#worker-75-live-for-testing)** the Worker 74 comparison below reports `unexpected-version` by design. Use the protected [owner check](cloud-deployment.md#check-or-release) to verify the current release settings. The signed-out route check remains applicable.

With the dedicated read-only HTTP secret `CLOUDFLARE_API_TOKEN` scoped to `api.cloudflare.com`, run these separate commands in the configured Node 24 cloud workspace. Keep the secret out of builds, tests, public requests and command arguments.

```sh
node --use-env-proxy scripts/check-cloudflare-beta.mjs --read-only
env -u CLOUDFLARE_API_TOKEN node --use-env-proxy scripts/check-public-beta.mjs --public
```

The [Worker diagnostic](../scripts/check-cloudflare-beta.mjs) requires one visible account. It uses GETs only and refuses redirects. It compares deployment, newest upload, runtime, binding names and types, origin and module bytes with the [December 16 baseline](post-roadmap-readiness.md#live-worker-and-public-routes). It checks the format of the organizer ID only. It also looks for the apex domain and lists Workers Builds triggers. Only the first command uses the secret. Its [offline tests](../tests/cloudflare-beta.test.mjs) use a fictional transport.

- **Exit 0** means the scoped comparison matched, the apex mapping was visible and the trigger list was empty. External automation, TLS configuration, administrator identity, protected environment settings and database readiness require separate review.
- **Exit 2** means a comparison failed or an additional read was incomplete. A 403 on a list leaves its contents unknown.
- **Exit 1** means the required checks stopped, including ambiguous accounts, missing access, changed traffic or a newer upload. Reconcile the named stage before proceeding.

None of these outcomes changes the promotion guard. Keep the owner-only workflow separate. Never paste provider responses, access headers or binding values into project notes.

### Offline maintenance and database checks

The release suite includes the [Worker 74 promotion scenarios](../tests/promote-beta.test.mjs), [maintenance pause](../tests/maintenance.test.mjs), [two-tab browser rehearsal](../tests/maintenance-browser.test.mjs) and [schema and permission checks](../tests/security-database.test.mjs). The default run needs no old release bundle. The [optional historical browser test](post-roadmap/maintenance.md#repeat-locally) starts with a byte-verified local reconstruction of Worker 74. All provider and operator actions in these tests are fictional.

## What runs

1. Every `node tests/…` command registered in the package `test` script.
2. Every command in `test:accounts`, including the disposable PostgreSQL engine and database authorization/atomicity checks.
3. The Python portable exporter, including its embedded JavaScript syntax check. Tests normally open exported files directly. Set `HARMONIOUS_PREVIEW_TRANSPORT=http` in a browser environment that disallows file URLs. The same HTML and assertions run with a temporary loopback server serving just one export for the lifetime of its browser page. GitHub Actions retains direct file coverage.
4. Every registered browser walkthrough. Additional `tests/*-browser.test.mjs` files are discovered automatically, so a new adoption walkthrough cannot silently fall outside the release runner. Navigation checks reopen the newly generated portable file.
5. The independent production build and `tests/account-build.test.mjs`, covering built asset/module routing and security behavior.

The order is deliberate: browsers read fresh portable artifacts, and the final asset checks read a fresh production build. Failure stops the run and leaves later stages marked `not_run`. A successful preflight or a subset run outside this entry point is not a complete release pass.

The [Phase 1F assessment](security-assessment.md) adds two account checks. The [database suite](../tests/security-database.test.mjs) checks application privileges at the Worker 73 migration and after each later migration. Review the expected grants alongside any new table or sequence. The [session suite](../tests/security-session.test.mjs) uses a simulated identity provider. Include new protected routes in its access checks. The [assembled Worker test](../tests/account-build.test.mjs) checks the response policy on allowed assets, API responses and errors. Review any policy change before updating the expectations.

```text
node scripts/verify.mjs --list
node scripts/verify.mjs --preflight
```

`--list` prints the exact checks without launching runtimes. `--preflight` checks test files, installed dependencies, Python, the Playwright version and browser launch without running application tests. The full run performs that preflight automatically.

## Runtime setup

For Phase 1E, the account checks include [backup scope](../tests/backup.test.mjs), [encryption](../tests/backup-encryption.test.mjs) and [monitoring](../tests/backup-status.test.mjs). Run on POSIX for key and file permission coverage. Windows skips the POSIX-only checks. The two [isolated recovery drills](recovery.md#rehearse-with-fictional-data) use a local Docker daemon and run separately. No live provider access is required for either drill.

Use Node 24, Python 3, the locked development dependencies, and Playwright **1.62.1**, matching the bundled runtime used for the existing walkthroughs. The Python exporter needs only Python's standard library. The runner resolves an installed `playwright` package automatically; the package and lockfile must pin its exact version for a clean checkout.

On this Windows workspace, use the existing bundled runtimes without a new package installation:

```powershell
$env:HARMONIOUS_PYTHON='C:/Users/Acer/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'
$env:HARMONIOUS_PLAYWRIGHT='C:/Users/Acer/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs'
$env:HARMONIOUS_BROWSER='msedge'
node scripts/verify.mjs
```

On another computer, omit `HARMONIOUS_PLAYWRIGHT` to use the locked local package, or set it to that computer's installed `playwright/index.mjs`. It must be a filesystem path, not a `file://` URL. `HARMONIOUS_PYTHON` accepts an executable path; otherwise the runner tries the usual Python 3 commands. The Node executable running the verifier is added to the child PATH for the portable exporter.

The default browser is Edge on Windows and Chromium on other systems. `HARMONIOUS_BROWSER` explicitly overrides it. Install the matching browser beforehand; the verifier will fail early instead of silently downloading one. For a clean development checkout, install locked packages with `npm ci --no-audit --no-fund`, then install Chromium with `node node_modules/playwright/cli.js install chromium` (add `--with-deps` on a suitable Linux CI machine).

## Results and diagnostics

Each invocation writes a separate `build/verification/<timestamp>-<process>/` directory containing per-check logs, a machine-readable `summary.json`, and `summary.md`. Reports list runtime versions and completed, failed and unrun checks. Existing browser scripts retain screenshots in `build/design-review/`. A failed check returns a nonzero exit code; no failed step is silently skipped or retried.

Generated portable files in `review/` and the production bundle in `build/cloudflare/` are refreshed by verification. They are local artifacts, not a deployment. Keep the tested source revision, verification report, and any later deployment evidence together in the release record. A local pass does not establish that a hosted workflow or a live two-account walkthrough passed.

## Existing-node reasons — 2026-09-19

The final source passed **42/42** checks using the existing installed runtimes, including all eight browser walkthroughs and the renamed applied migration. Report: `build/verification/2026-09-19T06-03-43-931Z-73864/summary.json`. Worker SHA-256: `ed0af889d51582ff85b6fe43d7f554e5caf44291f2b4070e3a66255291a4cc1f`. Public verification matched all 42 client files and the homepage after deployment.

New model/API/browser/database coverage checks exact pinned source wording and definitions, ownership and frame scope, immutable history and explicit refresh, source deletion and unavailable ancestors, private projections, old-client recovery, lost acknowledgments, duplicate/circular support, and imported title spacing. Browser tests exercise two disposable accounts, preserved drafts and real mouse access on desktop/narrow layouts.

The initial aggregate run found a tall reason form covering **Find in argument**. The measured placement fix reserves the toolbar's actual wrapped area; pointer tests now pass without forced clicks. A later title-preservation correction and migration filename reconciliation were included in the final complete run. Earlier reports remain as diagnostics, not the release evidence.

The migration's direct PostgreSQL suite also passed independently. Live verification checked service-only invoker permissions and unchanged data fingerprints/advisors; it did not create production test records or sign in as either owner account. No dependency versions changed, installation or registry audit ran, or hosted CI executed.

## Verified isolated install — 2026-09-19

The subsequent Compare/Argument mode separation and Library cleanup passed the complete runner: **39/39** checks, with all seven browser walkthroughs. Report: `build/verification/2026-09-19T05-19-52-332Z-69084/summary.json`; Worker SHA-256: `45001a356b7d4a1ea6391641c2451484684b2dc50d559b5a4a287f1eed59d155`. New checks cover distinct summary counts, deterministic activity ordering, empty search results, mode-specific controls, parked pristine/edited drafts, and argument search with preserved necessary inquiry ancestors. Final desktop/narrow screenshots were inspected. Public verification matched all 40 client files and the homepage after deployment. This was a working-tree verification using existing runtimes; no new install, dependency version change, registry audit or hosted CI run occurred.

The subsequent routing/confidence release also passed the complete runner: **38/38** checks using the same installed runtimes, including the new confidence model/browser checks and comparison routing tests. Its report is `build/verification/2026-09-19T04-54-59-120Z-81660/summary.json`; its built Worker SHA-256 is `baedd6607f6b5f45c72b0a80455a6d4da21a00a458ff4fc7d7a47f44240e4182`. This was a working-tree verification, not another clean-install or hosted CI run. Seven browser walkthroughs passed; the public post-deployment check matched all 39 client files and the homepage. No package versions changed or registry audit ran.

A fresh dependency installation and the complete **35-check** runner passed in `review/ci-clean/`. That directory contained 134 tracked or explicitly reviewed new source files copied from the working tree, without existing dependencies, generated artifacts, Git metadata, environment files or production credentials. It is an isolated working-tree snapshot, not a hosted checkout.

The official npm 11.6.2 archive was checked against its registry SHA-512 integrity value. `npm ci --no-audit --no-fund` installed 57 Windows packages with normal installation scripts, including successful esbuild/workerd checks. Empty npm credential configuration and a restricted set of inherited environment variables kept the run independent of the developer's application configuration. The lockfile was unchanged, and no vulnerability audit ran.

The aggregate run used Node 24.19.0, Python 3.12.14, the freshly installed Playwright 1.62.1 resolved automatically from this copy, and the existing Edge browser. All model, account, PostgreSQL, six browser walkthroughs, portable export, production build and built-asset checks passed. The final run took approximately 116 seconds and completed at `2026-09-19T04:23:12.430Z`.

- The local run recorded its report at `review/ci-clean/build/verification/2026-09-19T04-21-16-872Z-45228/summary.json` outside Git.
- Per-file source hashes: `review/tools/ci-clean-snapshot.json`; all 134 files still matched immediately after verification, before this result was documented.
- Built Worker SHA-256: `644a0a94eac296e193b01d3e9f99d34493ae3960ea13f9539c9c12da87dde809`, identical to the main workspace build.

The Windows filesystem sandbox initially blocked esbuild's ancestor-directory lookup. The final local run had the required filesystem access; it still used disposable fixtures and no production credentials. After deployment, the unchanged adoption migration was renamed to its applied timestamp (`20260919042425`) and the database test path updated; the full database suite passed again. Hosted Ubuntu/Chromium remains **unverified**. The pinned Chromium executable was not cached locally, and this check did not download it or run a hosted workflow.

## Hosted checks

`.github/workflows/checks.yml` uses the same runner on Ubuntu 24.04 with Node 24, Python 3.13 and the locked Playwright package. It installs the matching Chromium browser and required system libraries, grants only `contents: read`, does not persist checkout credentials, and uses no production secrets. The workflow runs no deployment command. Package installation disables npm's automatic audit; it does not repeat the separate software-inventory disclosure check.

[Hosted verification of Worker 73](https://github.com/tlrdevere/harmonious/actions/runs/48365528583) passed all 79 checks. Phase 0 adds a release guard test and uses the same setup script as Codex Cloud. Pull requests against `main` and manual **Release checks** runs test the checkout. The **Preview** and **Deploy beta** workflows reuse these checks. Only their separate publish jobs can update the respective sites. Failure logs and screenshots are retained for seven days and should contain only disposable fixtures.

After the full suite, CI runs `node scripts/build-preview.mjs` and `node scripts/check-preview.mjs`. This checks the map, compass and discussion at phone and desktop widths over loopback HTTP, verifies the displayed commit and blocks outbound requests. See [preview instructions](../README.md#preview-with-fictional-data) and [release approval](cloud-deployment.md).

The setup follows the official [Playwright CI guidance](https://playwright.dev/docs/ci-intro), [checkout credential option](https://github.com/actions/checkout), [Node setup](https://github.com/actions/setup-node), [Python setup](https://github.com/actions/setup-python), and [artifact retention options](https://github.com/actions/upload-artifact). The repository uses its plain Node browser scripts rather than Playwright Test's separate runner.

Registry vulnerability checks remain a separate decision under [the saved dependency-review preference](dependency-review.md).
