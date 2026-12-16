# Phase 4E · Testing separately and moving to projectharmonious.app

December 16, 2026 · Local development on `feature/phase-4-public-readiness` at `9b58d48`. The owner registered `projectharmonious.app` at Porkbun and reports no existing website, mail or forwarding on it. The public DNS records and account dashboards still need checking.

## What the owner needs to do

Porkbun handles the domain purchase and renewal. Cloudflare already runs Harmonious. Supabase provides sign-in and stores members' work. Keeping those services means the address can change without moving people's maps to another database.

1. **Start at [Cloudflare](https://dash.cloudflare.com/).** Use the account that contains the `harmonious-beta` Worker. Choose **Add a domain** or **Onboard a domain**, enter `projectharmonious.app` and choose the Free plan. Keep the registration at Porkbun. Stop at the two nameservers Cloudflare assigns. These are public addresses that tell the internet where to look up this domain. They are safe to share. Keep passwords, login codes, keys and transfer codes private.
2. **Review before changing anything at Porkbun.** Save the current nameservers and inventory the records on both sides. Check for parking or forwarding, mail, verification records and DNSSEC. If the registrar lists a DNSSEC delegation (DS record), follow the [Cloudflare setup instructions](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/) and verify the old delegation is clear before switching. An outdated signature can make the domain unreachable. Preserve wanted records and review any automatic imports.
3. **When ready to change DNS**, open [Porkbun](https://porkbun.com/) → **Domain Management** → `projectharmonious.app` → **Details** → **Nameservers**. Replace the old list with exactly the two assigned nameservers and save. The nameservers belong in the registrar's nameserver setting. Leave the domain registered there. Wait for Cloudflare to show **Active** and verify the delegation. Revisit DNSSEC with Cloudflare's new values once stable.
4. **Test privately before announcing the address.** Connecting the domain to Cloudflare requires no new database. A separate test database would let us rehearse upcoming app changes with fictional accounts. Defer that decision until the domain setup is underway. Check the secure connection on each address before directing people to it. Browsers require HTTPS on `.app`.

Changing nameservers does not launch Harmonious. The proposed main address is **https://projectharmonious.app**. The proposed `www` address would take people to the main one. The existing beta address stays in use until the owner separately approves a switch. There is no need to buy a website builder, another domain or a separate hosting package for this plan.

## What runs where

| Address | Intended use |
| --- | --- |
| `harmonious-beta.tlrdevere.workers.dev` | Existing beta. Keep the current audience and stored data in place. |
| `harmonious-staging.tlrdevere.workers.dev` | Proposed first address for the separate, invitation-only test Worker. |
| `staging.projectharmonious.app` | Proposed second address for the **same test installation**. Use fictional records only. |
| `projectharmonious.app` and `www.projectharmonious.app` | Reserved for a later live decision. The staging build rejects both. |

The organization is on Supabase Free with one active project and two inactive projects at this review. [Supabase's billing FAQ](https://supabase.com/docs/guides/platform/billing-faq) describes a two-active-project allowance shared across eligible owners and administrators. Confirm the actual quote and eligibility before creation. Keep the inactive projects untouched. Check mail provider limits separately.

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

The [staging builder](../scripts/build-staging.mjs) adds checks specific to this installation. Copy the [plan template](../ops/staging/plan.example.json) to `build/staging-plan.json`. Fill in the confirmed current signup mode and the **separate test** project reference. The unmodified template fails by design. Leave the original staging address in the plan for all steps.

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

1. Confirm the account, region, costs and project reference. Create a fresh test project. Apply the complete reviewed migration history to its empty database, then verify role permissions and API access. The eight pending beta migrations alone cannot initialize a new project. Use only invented content and test identities. Keep participant data out of staging and keep real provider secrets out of this workspace.
2. Use a test-only sender and approved test inboxes. Configure [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) and the [numeric code template](../supabase/templates/magic-link.html). The default Supabase sender is restricted to team addresses. Verify the email template, limits, Auth Site URL and allowed redirects at each address. Keep the beta's mail configuration intact.
3. Configure only the new `harmonious-staging` Worker using restricted deployment access. Put `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` and `BETA_INVITE_EMAILS` in staging Worker secrets. The generated config supplies `APP_ORIGIN`, `SUPABASE_URL` and `SIGNUP_MODE`. Avoid inheriting unrelated settings. Confirm the test Worker and project in both dashboards before allowing sign-in. Check the database receiving each test write.
4. First verify reports are disabled. For the admin test, use the same fictional admin UUID for `TEST_ACCOUNT_ADMIN_ID` and `REPORT_ADMIN_ID`. Keep these as staging secrets across deployments. A dashboard-only plain variable can be lost on the next upload. Confirm both values survive a switch. Use [the safety checks](phase-4c-safety.md), including blocks, consent, evidence expiry and read-only moderation. Never copy real reports.
5. Once Cloudflare shows the domain as active, attach only `staging.projectharmonious.app` as a [Worker Custom Domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) on the staging Worker. Keep its temporary address enabled. The generated configuration creates no DNS records or routes. Check existing records for conflicts, wait for a valid certificate, and verify the initial 404 comes from this Worker before testing the switch. Leave the main address and `www` untouched. Keep both test routes attached through rollback.
6. On `initial`, try an uninvited address and three invited accounts. Check sign-out, private and shared maps, and a conversation visible only to its pair. Save a node bookmark, verify the latest change has saved and close any unfinished work. Run the [mail and session checks](phase-4b-accounts.md#before-enabling-these-changes-for-members) and [device walkthrough](user-testing-checklist.md#phase-4d--accessibility-walkthrough).
7. Switch only the staging Worker and its Auth settings to `move`. Open the old bookmark, sign in at the test domain, verify the node and save a change. Confirm the retired address rejects API requests. Exercise `return`, verify the change is still present and repeat the privacy checks. A host change does not revoke a session on the original host. Test a signed-out browser and one with an unexpired original cookie. Record only dates, versions, status codes and outcomes.

## Evidence from local development

- The [isolation rehearsal](../tests/staging-isolation.test.mjs) uses two disposable stores, simulated Auth and the Worker account API to test invitations, privacy, fresh sign-in, saved changes and return to the original address. The beta fixture stays unchanged.
- The [browser rehearsal](../tests/staging-domain-browser.test.mjs) builds each step with a fictional project reference. All browser requests are intercepted locally. It checks the app's sign-in gate, valid and invalid bookmarks, blocked writes, cookies and both directions of travel.
- Three Wrangler dry runs succeeded. All three app bundles matched the ordinary build byte for byte. A separate local check ran the packaged Workers in Cloudflare's local runtime with a disposable migrated PostgreSQL fixture and simulated Auth. Chromium at 390 pixels followed the original link, signed in and opened the saved map after the move and after the return. No mail was sent. Hosted routing, certificates, provider access and real devices remain unverified.
- For an address-only move, a separate local run used the archived Worker 73 account code at `e0c9edb`. With fictional data it accepted a switch from the beta address to `https://projectharmonious.app` and back while retaining accounts, maps and private comparisons. Both signup modes were tested independently. This checks the archived source. The [deployed bundle comparison](production-readiness.md) is still open.

## Before changing the beta

Keep the address change separate from a software release, any decision about the audience for existing maps and the eight pending database migrations. For an address-only move, keep the same live database, account identities and signup mode. Ask members to save unfinished work first. They will need to sign in at the new address. Browser-local drafts and preferences can remain on the old device and origin.

The existing [promotion job](../scripts/promote-beta.mjs) inherits nine beta bindings and the [live checks](../scripts/check-live-release.mjs) use the current fixed address. Neither implements a domain switch. Before authorizing one, reconcile the deployed version, review the exact origin and Auth settings, extend the checks to the new host and verify a compatible way back. Arrange valid HTTPS for every hostname including `www` before redirecting visits. The test Worker must never be promoted onto the main address.

For the current beta, attach the approved custom domain to the existing Worker and coordinate `APP_ORIGIN=https://projectharmonious.app` with the Supabase Auth Site URL and allowed redirects. Keep a single active app origin. Verify the new certificate, sign-in and a save before announcing it. The existing code rejects account requests on a second host. An old-link handoff needs separate routing work. Use the tested bookmark rules and do not forward API traffic or credentials. Verify the old address and `www` independently.

If sign-in, privacy or saves fail after a switch, stop the move. Restore the known compatible configuration, old origin and Auth settings together. Check the original address, the latest saved edit, blocks and sharing permissions before reopening. An address rollback must preserve recent data. Confirm [release prerequisites](production-readiness.md) and recovery options with the owner before any database change or wider rollout.
