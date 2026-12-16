# Phase 4 · Checking whether Harmonious opens

Run `node scripts/check-availability.mjs` from the repository root. The command takes no arguments. It exercises the current client assets and signed-out account API in memory, with a fictional invitation-only configuration. It makes no network requests and sends no email.

A successful rehearsal prints `{"offline":true,"ok":true}`. Failure returns a nonzero exit code and identifies the stage and reason. The [automated checks](../tests/availability.test.mjs) also simulate outages, redirects, a stalled download, unexpected account details and a change from invitation-only to public signup.

| Stage | What must work |
| --- | --- |
| Home | The signed-out HTML loads and points to the account styles and startup script. |
| Bootstrap | The startup script loads as JavaScript and selects the account app. |
| Session | The Worker reports configured sign-in, no signed-in user or organizer rights, no caching, and the expected signup mode. |

The [check](../scripts/check-availability.mjs) uses three read-only requests with no credentials, no redirects, bounded responses and one five-second deadline. The local result cannot establish live uptime. Even a successful remote check would leave JavaScript execution, email delivery, database saves and account access untested. Use the [separate testing environment](phase-4-staging.md) for those flows. Keep [release verification](../scripts/check-live-release.mjs) separate because it compares the entire deployed build and sends test POST requests.

## Before enabling monitoring

1. Agree on an operator, backup contact, alert channel, cadence and response plan. No scheduled checks, external alerts or Worker request logging are enabled by this change.
2. Rehearse on an approved test origin first. The reusable `checkAvailability` function accepts an exact HTTPS origin, an independently approved `expectedSignup` value of `invite` or `public`, and a `send` function that honors the supplied Request and abort signal. Never use a signed-in browser, attach credentials or follow redirects.
3. Keep only the time, environment label, result, stage and reason. Discard request and response details. Test a failed check, recovery and a missed run before relying on alerts.
4. Treat an unexpected signup mode or session as a potential privacy issue. Pause expansion and review access with the operator. Separately track aggregate email failures, throttling, save errors and service capacity. See the [security assessment](security-assessment.md) for outstanding operational questions.
