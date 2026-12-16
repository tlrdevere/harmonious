# Phase 4 · Testing separately and moving to a new domain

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

## Before using a hosted test installation

1. After owner approval, provision a separate Worker and Supabase project with separate credentials, restricted deployment access and test-only mail delivery. Use the reviewed migration set on an empty database and seed fictional data. Keep production data out of staging.
2. Check each binding and route against the plan. Exercise an invited signup, an uninvited denial, sign-out, private and shared reads, and a comparison with three fictional accounts. Run the [Phase 4B mail and session checks](phase-4b-accounts.md#before-enabling-these-changes-for-members) with approved test inboxes. Verify the correct project receives the test writes. Keep secrets, codes, messages and map contents out of logs.
3. Run the [Phase 4C safety checks](phase-4c-safety.md) with a fictional admin. Test the unconfigured state first. Verify the owner-only inbox, separate consent for direct feedback, active blocks and read-only inspection of current shares. Rehearse evidence expiry, removal, account closure and a rollback that still enforces blocks. Never copy beta bindings or real reports into this installation.
4. Rehearse the domain change on staging first. Check DNS and TLS, set the exact new `APP_ORIGIN`, update authentication and email links, and test a fresh sign-in and save. The [Worker](../worker/account-api.mjs) accepts one origin. Its [session cookies](../worker/account-auth.mjs) are host-only, so people moving to another host must sign in there. Redirect old page visits safely without forwarding API requests or credentials. Rehearse returning to the previous address.

## Before changing the beta

Agree on the audience for existing maps independently of the address change. Keep signup settings unchanged during a domain move. Review the fixed address in [live checks](../scripts/check-live-release.mjs), the production target and inherited bindings in [promotion](../scripts/promote-beta.mjs), and the [release prerequisites](production-readiness.md). Confirm recovery and rollback options with the owner before any live database change or wider rollout. The offline check authorizes no deployment.
