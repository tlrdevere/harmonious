# Phase 4E · Testing separately and moving to projectharmonious.app

**December 17 decision.** The owner deferred the separate testing site. Leave the empty Free test database in place. The Worker, access and mail instructions below are for a future test installation. Continue with the [beta preflight](phase-4-release-readiness.md#beta-preflight).

December 16, 2026 · The owner kept registration with Porkbun, set the assigned Cloudflare nameservers, removed the two conflicting root address records and connected the production custom domain to the existing beta. After updating `APP_ORIGIN`, the owner confirmed that the signed-out session endpoint accepts the new address and reports public signup.

## Follow-up on the live beta

The owner reported updating the Auth Site URL and completing the email sign-in and saved-map walkthrough. After an initial 525 error, the owner confirmed that the `www` homepage redirects to [Harmonious](https://projectharmonious.app/). No custom mailbox setup is needed for this step.

1. Before an upgrade, verify the exact Site URL, allowed redirects, active Cloudflare version and latest upload. Preserve unrelated settings.
2. Test harmless links at the former address and `www`, including paths, fragments and query handling. Verify that only the canonical address serves account operations. Never send real credentials through a redirect.
3. Repeat the email-code, existing account and private-save checks after any approved release. Keep codes, emails and map contents out of logs. See the [release assessment](phase-4-release-readiness.md).

## What runs where

| Address | Intended use |
| --- | --- |
| `projectharmonious.app` | Current beta with the existing database and audience. |
| `harmonious-beta.tlrdevere.workers.dev` | Former beta address. Verify the handling of old bookmarks. |
| `harmonious-staging.tlrdevere.workers.dev` | Proposed first address for the separate, invitation-only test Worker. |
| `staging.projectharmonious.app` | Proposed second address for the **same test installation**. Use fictional records only. |
| `www.projectharmonious.app` | Homepage redirect confirmed by the owner. Check bookmarked links separately. |

## Staging database verification

December 17, 2026 · Supabase quoted **$0 per month**. The owner authorized the new **Harmonious staging** project in Unanimous-Lovable in `us-east-1`. The organization remained on Free, with the beta and staging active and the two inactive projects untouched. Check [free project limits](https://supabase.com/docs/guides/platform/billing-faq) before any additional provisioning. No paid services were activated.

The fresh PostgreSQL 17.12.0.009 database started with no public tables or migration history. After the first 30 migrations, hosted defaults gave the server role extra rights on nine older application tables, including unrestricted updates on Activity recipients. Browser roles had no direct access. The [31st migration](../supabase/migrations/20261217010000_service_table_permissions.sql) reset those service grants to the [tested contract](../tests/security-database.test.mjs) without changing Auth or project defaults. The last hosted entry is `20261217054250_service_table_permissions`. The local migration tree at `48152f5` is `4955925598dcb6f3b30be41755c14645a474977e`.

- All 31 migration names matched in order. Verified row security and grants across 11 application tables, two sequences and 59 functions. The server can update only `read_at` and `suppressed` on Activity recipients and read only `id` from Auth users. Supabase reported zero warning or critical security issues.
- A read-only check under `service_role` returned initial revision 1, no records, blocks or reports and no profiles. No accounts, emails or participant data were copied. The beta still has 22 migrations.
- All three staging configurations passed offline validation and Wrangler dry runs with the hosted test project reference. Each app bundle matched the primary byte for byte. The test Worker, external sender, real invitation checks, and end-to-end saves through the hosted service are still pending.

### Granting access to the test Worker

Create `harmonious-staging` as a starter Worker on its default address. Avoid linking the repository root, which targets the beta. For a temporary [Cloudflare account token](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/), choose **Specified Workers**, select only `harmonious-staging`, and grant **Individual Workers → Editor**. [Editor](https://developers.cloudflare.com/workers/authorization/workers/) can deploy to an existing Worker. Limit the token to a short lifetime. Keep it in a network secret restricted to `api.cloudflare.com`. Never grant account-wide access, expose the token in chat or attach a production domain to this test Worker. Verify the actual workers.dev hostname before use.

## How the test services fit together

Use a separate test installation, also called staging, to try sign-in and saves with fictional accounts before a wider release. The [static preview](../README.md#preview-with-fictional-data) has no account service. The [beta workflow](cloud-deployment.md) targets the existing beta Worker and inherits its bindings. Keep both workflows separate from staging.

## Check a proposed setup offline

The [plan checker](../scripts/check-staging.mjs) compares two sets of nonsecret identifiers. It makes no network requests, reads no credentials and changes no settings. This example is fictional. It says nothing about current enrollment or the availability of any address.

```json
{
  "beta": {
    "worker": "sample-beta",
    "APP_ORIGIN": "https://beta.example.test",
    "SUPABASE_URL": "https://fictionalbetaproject.supabase.co",
    "SIGNUP_MODE": "public"
  },
  "staging": {
    "worker": "sample-test",
    "APP_ORIGIN": "https://test.example.test",
    "SUPABASE_URL": "https://fictionaltestproject.supabase.co",
    "SIGNUP_MODE": "invite"
  },
  "futureOrigin": "https://maps.example.test"
}
```

Save the JSON in the ignored `build/staging-plan.json` and run `node scripts/check-staging.mjs < build/staging-plan.json` in Bash. In PowerShell use `Get-Content -Raw build/staging-plan.json | node scripts/check-staging.mjs`. Keep credentials, email addresses and participant records out of the file. Use only the fields shown. Omit `futureOrigin` until considering a new public address.

- Enter the exact Worker names and HTTPS app addresses, with no path, port or trailing slash. For a workers.dev address, the first label must match the Worker name.
- Use each project's canonical Supabase URL. A custom alias can obscure that two services share a database and Auth directory.
- Record the confirmed beta signup mode, either `invite` or `public`. The proposed test installation accepts invited accounts only. The invitation list belongs in the staging Worker's private bindings.

A pass means the **declared** Worker names, app origins and projects differ, the proposed test mode is invite-only and any future origin is distinct. It cannot verify DNS, actual bindings, credentials, mail delivery or data isolation. [Automated tests](../tests/staging.test.mjs) use a simulated identity provider.

## Prepare a staging build

The [staging builder](../scripts/build-staging.mjs) adds checks specific to this installation. Copy the [plan template](../ops/staging/plan.example.json) to `build/staging-plan.json`. Confirm the beta signup mode is still current and fill in the **separate test** project reference. The unmodified template fails by design. Leave the original staging address in the plan for all steps.

```sh
node scripts/check-staging.mjs < build/staging-plan.json
node scripts/build-staging.mjs initial < build/staging-plan.json
node scripts/build-staging.mjs move < build/staging-plan.json
node scripts/build-staging.mjs return < build/staging-plan.json
```

Each step creates its own Worker and Wrangler configuration under `build/staging/<step>/`. The commands have no provider access. For example, to check packaging locally, run `node node_modules/wrangler/bin/wrangler.js deploy --dry-run --config build/staging/initial/wrangler.jsonc`. The root `npm run deploy` and GitHub **Deploy beta** target the beta. Never use either for staging.

| Step | Address serving the app | Other staging address |
| --- | --- | --- |
| `initial` | Temporary Cloudflare address | Custom address returns 404 once attached and configured. |
| `move` | Custom test address | Temporary address offers the new location for old bookmarks. |
| `return` | Temporary Cloudflare address again | Custom address offers the previous location. Changes made during the test remain saved. |

The [staging entry](../worker/staging.mjs) checks the expected project, active origin, invitation mode and required bindings. A mismatch stops requests before contacting Supabase. Checking the URL cannot prove that the keys belong to that project. The active origin serves the same application bundle as the normal build. The other address accepts only reads of the move page and its script. The browser keeps recognized bookmark fields and drops the query string. An unknown, repeated or malformed fragment falls back to the home page. API requests and writes at the retired address receive 410. The browser sends no referrer to the new site.

## Hosted rehearsal after approval

1. Use the existing **Harmonious staging** project. Recheck its reference, region and full migration history against the local plan. Use only invented content and test identities. Keep test secrets in secure settings and participant data out of staging.
2. Use a test-only sender and approved test inboxes. Configure [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) and verify the [numeric code template](../supabase/templates/magic-link.html) under both **Confirm signup** and **Magic Link**. The default Supabase sender is restricted to team addresses. Verify actual delivery, limits, Auth Site URL and allowed redirects at each address. Keep the beta's mail configuration intact.
3. Configure only the new `harmonious-staging` Worker using restricted deployment access. Put `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` and `BETA_INVITE_EMAILS` in staging Worker secrets. The generated config supplies `APP_ORIGIN`, `SUPABASE_URL` and `SIGNUP_MODE`. Avoid inheriting unrelated settings. Confirm the test Worker and project in both dashboards before allowing sign-in. Check the database receiving each test write.
4. Keep `REPORT_ADMIN_ID` absent. Use the same confirmed fictional admin UUID for `TEST_ACCOUNT_ADMIN_ID` and `MODERATION_ADMIN_ID` in staging secrets. Confirm both values survive a switch. Verify that blocking affects normal views in both directions, that only the designated owner can inspect current shares and that no one can submit a report. Test a future report-enabled setup separately with [the safety checks](phase-4c-safety.md). Never copy real reports.
5. Once Cloudflare shows the domain as active, attach only `staging.projectharmonious.app` as a [Worker Custom Domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) on the staging Worker. Keep its temporary address enabled. The generated configuration creates no DNS records or routes. Check existing records for conflicts, wait for a valid certificate, and verify the initial 404 comes from this Worker before testing the switch. Leave the main address and `www` untouched. Keep both test routes attached through rollback.
6. On `initial`, try an uninvited address and three invited accounts. Check sign-out, private and shared maps, and a conversation visible only to its pair. Save a node bookmark, verify the latest change has saved and close any unfinished work. Run the [mail and session checks](phase-4b-accounts.md#before-enabling-these-changes-for-members) and [device walkthrough](user-testing-checklist.md#phase-4d--accessibility-walkthrough).
7. Switch only the staging Worker and its Auth settings to `move`. Open the old bookmark, sign in at the test domain, verify the node and save a change. Confirm the retired address rejects API requests. Exercise `return`, verify the change is still present and repeat the privacy checks. A host change does not revoke a session on the original host. Test a signed-out browser and one with an unexpired original cookie. Record only dates, versions, status codes and outcomes.

## Evidence from local development

- The [isolation rehearsal](../tests/staging-isolation.test.mjs) uses two disposable stores, simulated Auth and the Worker account API to test invitations, privacy, fresh sign-in, saved changes and return to the original address. The beta fixture stays unchanged.
- The [browser rehearsal](../tests/staging-domain-browser.test.mjs) builds each step with a fictional project reference. All browser requests are intercepted locally. It checks the app's sign-in gate, valid and invalid bookmarks, blocked writes, cookies and both directions of travel.
- Three Wrangler dry runs succeeded. All three app bundles matched the ordinary build byte for byte. A separate local check ran the packaged Workers in Cloudflare's local runtime with a disposable migrated PostgreSQL fixture and simulated Auth. Chromium at 390 pixels followed the original link, signed in and opened the saved map after the move and after the return. No mail was sent. Hosted routing, certificates, provider access and real devices remain unverified.
- For an address-only move, a separate local run used the archived Worker 73 account code at `e0c9edb`. With fictional data it accepted a switch from the beta address to `https://projectharmonious.app` and back while retaining accounts, maps and private comparisons. Both signup modes were tested independently. This checks the archived source. The [deployed bundle comparison](production-readiness.md) is still open.

## Future releases and rollback

Keep the address change separate from a software release, any decision about the audience for existing maps and the nine pending database migrations. For an address-only move, keep the same live database, account identities and signup mode. Ask members to save unfinished work first. They will need to sign in at the new address. Browser-local drafts and preferences can remain on the old device and origin.

The existing [promotion job](../scripts/promote-beta.mjs) inherits nine beta bindings, adds the designated moderation ID and the [live checks](../scripts/check-live-release.mjs) use the current fixed address. Neither implements a domain switch. Before authorizing one, reconcile the deployed version, review the exact origin and Auth settings, extend the checks to the new host and verify a compatible way back. Arrange valid HTTPS for every hostname including `www` before redirecting visits. The test Worker must never be promoted onto the main address.

Keep the existing Worker’s `APP_ORIGIN=https://projectharmonious.app` aligned with the Supabase Auth Site URL and allowed redirects. Keep a single active app origin. Verify the new certificate, sign-in and a save before announcing it. The existing code rejects account requests on a second host. An old-link handoff needs separate routing work. Use the tested bookmark rules and do not forward API traffic or credentials. Verify the old address and `www` independently.

If sign-in, privacy or saves fail after a switch, stop the move. Restore the known compatible configuration, old origin and Auth settings together. Check the original address, the latest saved edit, blocks and sharing permissions before reopening. An address rollback must preserve recent data. Confirm [release prerequisites](production-readiness.md) and recovery options with the owner before any database change or wider rollout.
