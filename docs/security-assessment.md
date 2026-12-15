# Phase 1F — Security assessment

December 15, 2026 · `feature/phase-1-scalability` · checks at `6ca5025` · Phase 1E handoff `aafec3c` · includes `main` at `87b3129`

**Recommendation — keep Worker 73 in place while preparing a separate release review.** The local permission and session checks passed. The highest priority is a demonstrated recovery point for the beta before applying any pending migration. The [beta notes](independent-beta.md) record public signup. With that setting, someone joining today can already see previously shared maps. Confirm now that this matches what participants understand.

**Readiness follow-up at `724a2a8`.** The [read-only hosted review](production-readiness.md#read-only-checks-on-the-beta) found broader permissions on two ID counters than the original local fixture granted. A sixth migration now corrects those permissions in rehearsal. It has not been applied to the beta. The original assessment below predates the hosted review.

The owner deferred backup activation for the current pilot. The recovery criteria below apply to a future release review.

This assessment covers the account-backed Cloudflare Worker, its allowed frontend files, Supabase Auth and application database contracts, personal downloads, the fictional preview, recovery tooling and deployment workflow. The evidence comes from repository configuration, existing project records and disposable local tests. No hosted participant access, external attack simulation, production migration, new service, upgrade or deployment was part of this assessment. The security work changed tests and documentation only. It preserves the existing technology stack, sign-in options and user experience.

## Priority decisions and evidence needed

Priority reflects when an action is needed and its impact. A missing operational record means the corresponding control is unverified.

| When | Exposure and evidence | Owner and completion criterion |
| --- | --- | --- |
| Before applying migrations | **Recovery of participant work.** Phase 1E confirmed a Free project. The latest usable hosted copy, off-site job, restore time and alert delivery are unconfirmed. Local encrypted rehearsals cover fictional records. | Service owner and backup operator agree on maximum loss and downtime. Record a recent UTC recovery point, verify an independently protected copy with an escrowed key, complete a timed isolated restore and demonstrate a missed-job alert. Follow the [recovery guide](recovery.md). |
| Before promoting the branch | **Hosted database access.** Five new migrations change the records the Worker reads and how it commits saves. Local grants cannot attest to hosted role memberships, inherited defaults, actual deployed functions or manual changes. | Database operator verifies the ordered migration baseline and effective grants, row security and data preservation against the approved target. Keep the migration guard in place until the separate migration review and verification are complete. |
| Before promoting the branch | **Privileged access.** The Worker service key authorizes application RPCs and Auth administration. A person with deployment rights can change code operating with those permissions. Local tests cannot verify who has these rights. | Maintainer records named least-privilege operators, MFA coverage, token scope, owner recovery access, protected production environment and a rotation procedure. Verify the approved origin, signup mode and organizer identity without recording secret values. |
| Review now and before wider use | **Shared material and consent.** All signed-in beta participants can see shared maps and display names. A larger beta can widen the audience for previously shared answers, notes and co-signs. | Product owner confirms the current signup setting and whether prior sharing covers the intended audience. If unclear, obtain renewed consent before expanding access. Keep private communities separate until membership controls exist. |
| Before a larger or paid pilot | **Account abuse and availability.** CAPTCHA is intentionally disabled. Provider rate limits, SMTP capacity and live monitoring remain unverified. The roster, shared library and large record histories still affect cost and availability. | Operator confirms provider limits, mail delivery, cost thresholds, error monitoring and an alert recipient. Test alerts with synthetic events. Agree on session revocation and retirement of organizer-issued accounts. |
| Before collecting sensitive client data | **Retention and downloads.** Deleting or withdrawing a map changes future access. History, protected backups, earlier downloads and independent copies can persist. | Product owner defines retention and deletion commitments for live data, audit records, backups and restored copies. Explain what remains, how requests are handled and how to store downloads privately. |

## Who can see or change what

The browser sends requests to the [account Worker](../worker/account-api.mjs). The Worker obtains the actor from [Supabase Auth](../worker/account-auth.mjs), checks permissions and requests data using its server credential. [Database reads](../worker/supabase-store.mjs) select records for the operation. The [account policy](../worker/account-policy.mjs) then constructs the view returned to that actor. Row security alone cannot enforce participant visibility when the trusted service role bypasses it.

| Actor or operation | Intended boundary | Local evidence |
| --- | --- | --- |
| Signed-out visitor | Can load the app shell and sign-in flow. Account, administration, activity and facilitation routes require a session. | [Session checks](../tests/security-session.test.mjs), [built Worker](../tests/account-build.test.mjs) |
| Signed-in participant | Can edit owned records and make permitted contributions. A new map starts private. Display names are visible within the beta. Peer workspaces exclude email addresses, private co-sign placements and unpublished wording. | [Account API](../tests/account-api.test.mjs), [selective loading](../tests/selective-loading.test.mjs), [account model](../tests/accounts.test.mjs) |
| Questionnaire author | Drafts and initial submissions stay private. Sharing is a separate action covering responses, notes and eligible compass results. Withdrawal restricts subsequent reads, including facilitated views. | [Questionnaire](../tests/questionnaire-accounts.test.mjs), [browser walkthrough](../tests/questionnaire-browser.test.mjs), [delegated access](../tests/scoped-facilitation.test.mjs) |
| Comparison participant and activity recipient | Current visibility controls thread access and notification previews, counts and opening. Historical snapshots and independent copies have their own retention rules. Activity is scoped to its recipient. | [Comparison threads](../tests/comparison-threads.test.mjs), [Activity API](../tests/activity-api.test.mjs), [Activity reads](../tests/scoped-activity.test.mjs) |
| Organizer and facilitator | The verified organizer may facilitate only a server-marked test account with a current, versioned grant. This can include ordinary private maps. Private questionnaires stay hidden. Approval distinguishes the author, recorder and approver. Verbal direction relies on the organizer's attestation. | [Test accounts](../tests/test-accounts.test.mjs), [facilitation](../tests/facilitation.test.mjs), [browser walkthrough](../tests/facilitation-browser.test.mjs) |
| Deletion and copying | Owner and revision checks protect deletion. The database retains the map privately with an immutable deletion marker. A stale save cannot restore it. Comparison history and independent copies may outlive access to the source. | [Map deletion](map-deletion.md), [deletion tests](../tests/map-deletion.test.mjs), [historical references](../tests/deleted-map-lookup.test.mjs) |

A **workspace download is readable JSON**. It can include private questionnaire drafts, visible shared material, history, published attribution and participant names. Grants and pending facilitator drafts remain outside the file. [Authenticated imports](../dist/account-ui.mjs) validate the workspace, enforce a 2,000,000-byte limit and create private maps under the importing identity. They cannot restore accounts, grants or the organizer's authority. Export and import controls are disabled during facilitation. Review [the import and export walkthrough](../tests/map-capacity-browser.test.mjs) and [the recovery scope](recovery.md#coverage-and-limits) together.

## What the tests establish

### Account and browser controls

Ordinary sign-in uses an email code. Account creation is explicit and the saved profile remains authoritative. Test accounts have separate credentials and a server-controlled marker. A test password reset changes the credential. The [test-account procedure](test-accounts.md) makes no promise to revoke existing sessions or erase the account.

The new [session suite](../tests/security-session.test.mjs) checks signed-out access across the protected route families, origin and content-type enforcement on writes, refresh, invitation withdrawal on the next request, invalid sessions, temporary Auth failures and successful local logout. These requests use a simulated identity provider and must finish before reading account records. The test checks responses for private provider details and verifies the API's `no-store` policy.

HTTPS session cookies use the `__Host-` prefix, root path, Secure, HttpOnly and SameSite=Lax. The Worker limits the access cookie to one hour and sets the refresh cookie to 30 days. The provider governs the actual session lifetime and revocation. Verify those settings separately. [Authentication tests](../tests/account-signup.test.mjs) cover provider throttling and [the sign-in walkthrough](../tests/auth-cleanup-browser.test.mjs) covers resends and failures. A browser countdown provides user feedback. Provider enforcement and SMTP capacity require independent evidence.

The [production build test](../tests/account-build.test.mjs) now checks the full Content Security Policy, one-year HTTPS transport policy, frame denial, referrer suppression and content-type protection on the app shell, allowed files and selected API and error responses. The policy permits inline styles and retains Cloudflare challenge origins for the dormant integration. [CAPTCHA remains off by owner decision](auth-cleanup-plan.md). The built asset allowlist, API routing and private configuration checks also run locally. These checks do not establish which headers are delivered through the live domain.

Reviewed display paths use text nodes for [node details](../dist/app.mjs) and [Activity labels](../dist/activity-ui.mjs). The [map](../dist/model.mjs), [discussion](../dist/discussion.mjs) and [argument](../dist/argument.mjs) validators restrict source addresses to HTTP or HTTPS. Node and [interaction](../dist/interaction-ui.mjs) citations open with `noopener noreferrer`. External destinations remain outside the service's control. Local presentation preferences and tab-specific topic selections can persist in browser storage. Treat shared devices and downloaded files accordingly.

### Database permissions and consistency

The new [database permissions suite](../tests/security-database.test.mjs) applies the repository migrations in order to one disposable PGlite database. It checks the Worker 73 schema and each intermediate state up to the branch tip, including functions that remain from earlier releases.

| Last migration | Migrations applied | Application functions checked | Result |
| --- | ---: | ---: | --- |
| Questionnaire consent, Worker 73 | 22 | 40 | Passed |
| Deleted map lookup | 23 | 41 | Passed |
| Scoped accounts | 24 | 43 | Passed |
| Scoped Activity | 25 | 44 | Passed |
| Scoped facilitation | 26 | 47 | Passed |
| Independent saves | 27 | 48 | Passed |
| Sequence permissions, readiness follow-up | 28 | 48 | Passed |

At every step the same nine application tables had row security enabled. The anonymous and authenticated roles had no direct table, column, sequence or function access to these application objects in the fixture. Application functions were configured for caller privileges and a fixed empty search path. The service role could execute them and use the two identity sequences.

The expected table grants preserve append-only audit and operation records, limit updates on Activity receipts to read and suppression fields, and grant the service role read access only to the identity column on the **fixture** Auth table. The server key also provides separate administrative capabilities through Supabase Auth. Treat it as privileged.

The [page consistency tests](../tests/account-pages.test.mjs) check that a privacy change between database pages forces a fresh read. The [save dependency tests](../tests/save-dependencies.test.mjs) cover changes in sharing, attribution and comparison access during saves. [Independent commit tests](../tests/independent-saves-database.test.mjs) cover ownership, stale changes and atomicity. These checks matter because a successful retry against outdated permissions could otherwise publish work after access changed.

### Availability, recovery and operations

- The Worker limits ordinary save bodies to 2,000,000 bytes and batches to 500 changes. Database pages are bounded by record count. The Worker still assembles a complete authorized view. Shared data and roster growth can increase load even when private records stay in the database. Use the [Phase 1C measurements](selective-loading.md) to set a representative workload and confirm provider budgets before expanding. Record sign-in failure rates, throttling, response time, errors, save conflicts, database usage and backup age without logging participant content or credentials.
- Worker observability is disabled in [the checked-in configuration](../wrangler.jsonc). Coverage by other monitoring services is unknown. Confirm notification ownership, retention, access and a fallback contact. For an access incident, pause affected sharing or writes, preserve restricted evidence, revoke affected grants and sessions, rotate affected secrets, reconcile later privacy changes and confirm the corrected state with disposable identities before resuming.
- Both [Phase 1E drills](recovery.md#rehearse-with-fictional-data) passed again using isolated PostgreSQL and Supabase Auth. Each restored 11 tables and two sequences, verified one email code and three password sign-ins, confirmed visibility and attribution, and recovered one private idea without replacing later work. Outbound email was disabled. Recovery of a populated hosted project, actual delivery, and operator response times still need a separately authorized exercise.

### Build and deployment

[Release checks](../.github/workflows/checks.yml) use pinned actions, a locked install and read-only repository permissions. The separate [promotion workflow](../.github/workflows/deploy-beta.yml) requires the owner on `main` and defaults to checking readiness. The [promotion tests](../tests/promote-beta.test.mjs) cover revision, digest and configuration checks with simulated services. Confirm the actual protected environment and token permissions in the operator review.

The reviewed Worker 73 migration tree starts with `716ae06`. The Phase 1F tree was `de408eb`. The [readiness follow-up](production-readiness.md#conditions-for-a-release) brings the branch to `755032f`. The existing [release guard](../scripts/promote-beta.mjs) correctly blocks promotion of this tree. Do not advance its baseline until the database work has been separately reviewed, applied and verified under the [release procedure](cloud-deployment.md).

The [local rehearsal](production-readiness.md#local-evidence-with-fictional-data) covered the [four Phase 1C changes](selective-loading.md#verification-and-release-notes), [independent saves](simultaneous-saves.md), the sequence correction and a compatible fallback Worker. Repeat the checks in an approved representative environment before production changes. Returning to Worker 73 after growth can reintroduce the installation-wide 100-map and 500-participant limits. Retain the compatible database functions and recheck first sign-in, saves from older tabs, sharing withdrawal, facilitation and Activity.

### Dependency evidence

**Update completed on December 15.** The [follow-up check](dependency-review.md#december-15-2026) returned zero known advisories after updating Wrangler to 4.173.1 at `a83ef9c`. The original results below describe the earlier lockfile.

The original lockfile matched the [October 21 review](dependency-review.md#october-21-2026) at `04f600e`. Its 160 entries across 105 unique names were development dependencies from the npm registry with SHA-512 integrity metadata. Build tools still run during development and release. The October review reported zero known advisories after maintenance. That result was specific to its date.

**December 15, 2026 — npm returned nine advisories, five high and four moderate.** The owner approved a one-time [npm bulk advisory check](https://docs.npmjs.com/cli/v11/commands/npm-audit/#audit-endpoints). At 20:53 UTC, npm received only the 105 public package names and their exact locked versions (133 distinct name/version pairs). No project name, dependency tree, source, credentials or participant data was included. The endpoint returned HTTP 200. No fallback service or automatic audit was used.

| Locked development dependency | High | Moderate | First version above the reported affected ranges in the same major |
| --- | ---: | ---: | --- |
| `undici` 7.29.1 | 4 | 4 | 7.30.1 |
| `ws` 8.21.0 | 1 | 0 | 8.23.0 |

Both packages were pinned by Miniflare 5.20261019.1-beta under Wrangler 4.151.3. The affected versions were confirmed against each returned range. Severity describes the upstream advisories. The direct maintenance concern for Harmonious was the development and build environment.

- High for `undici` — [response decoding](https://github.com/advisories/GHSA-xjj6-f33q-929c), [redirect handling](https://github.com/advisories/GHSA-4w7w-5xrc-9h26), [TLS options](https://github.com/advisories/GHSA-2m5v-pch6-74hx) and [TLS renegotiation](https://github.com/advisories/GHSA-qrxm-fqhp-jwvm).
- Moderate for `undici` — [EventSource](https://github.com/advisories/GHSA-4qv8-2p9j-2685), [resource integrity](https://github.com/advisories/GHSA-f72v-6w45-q472), [WebSocket buffering](https://github.com/advisories/GHSA-9fm3-97px-rjf6) and [decompression](https://github.com/advisories/GHSA-55wc-3pg8-jfw6).
- High for `ws` — [WebSocket buffering](https://github.com/advisories/GHSA-37g9-w4hg-h9qr).

**Application scope.** The Phase 1F build at `2fe09bb` reproduced the local Worker digest below. Its esbuild input list contained no npm modules, and none of its 78 allowed client files imported either package. The same checks passed for a local build of the Worker 73 source at `e0c9edb`. That build's digest (`9ecc3242…` with LF line endings) differed from the [recorded deployment](deployment-status.md) (`2fcffe8c…`). The cause is unconfirmed. The live artifact was not inspected. Reconcile the original release artifact and build settings at release review.

The original lockfile SHA-256 was `3fa60fc72999b96c166ffd68935b09db58b281caaf1d0334d0acb2b4d31cc7f2`. The local response is in the ignored file `build/phase1f-npm-2026-12-15T20-53-14.100Z.json`.

## Reproduce the local evidence

**96 of 96 release checks passed** on December 15 using Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and Chromium with loopback delivery. The run covered 24 application checks, 46 account checks, the standalone export, 23 browser walkthroughs and two build checks. Six preview cases and both recovery drills also passed separately. No hosted CI run was started.

- Local report under the ignored path `build/verification/2026-12-15T20-43-38-531Z-101133/summary.json`
- Local Worker SHA-256 `ab6c07fbce97e76fe161c20e8a507735f13a41ddf394feb35c730e39bedf19ab`

Run from a prepared checkout with the [project runtimes](release-checks.md). No production credentials are needed.

```sh
node scripts/verify.mjs --preflight
node tests/security-session.test.mjs
node tests/security-database.test.mjs
node scripts/verify.mjs
node scripts/build-preview.mjs
node scripts/check-preview.mjs
```

The two new tests are registered in `test:accounts`. The release runner also rebuilds the Worker before checking its headers. The preview check separately verified the fictional questionnaire, compass and discussion at 390 and 1366 pixels, including the revision and absence of unexpected network requests. The optional recovery checks require local Docker and run separately as documented in the [recovery guide](recovery.md).

## Record for the next release review

Keep restricted evidence with the operator. Summarize results without participant information or secret values.

- Record the tested source revision, Worker digest, intended audience and owner decision on sharing.
- Record the latest verified recovery point, measured restoration time, missing work, key-retrieval test and alert receipt.
- Record the migration history, role review, pre- and post-migration content checks and tested fallback revision.
- Confirm signup mode, organizer access, session retirement, provider limits, mail delivery, monitoring ownership and the dependency review date.
- Run hosted release checks for the exact candidate. Obtain a separate owner decision before traffic moves. Record the live version and follow-up verification in [deployment status](deployment-status.md).
