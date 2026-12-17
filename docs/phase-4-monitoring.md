# Phase 4 · Checking whether Harmonious opens

Run `node scripts/check-availability.mjs` from the repository root. The command takes no arguments. It exercises the current client assets and signed-out account API in memory, with a fictional invitation-only configuration. It makes no network requests and sends no email.

A successful rehearsal prints `{"offline":true,"ok":true}`. Failure returns a nonzero exit code and identifies the stage and reason. The [automated checks](../tests/availability.test.mjs) also simulate outages, redirects, a stalled download, unexpected account details and a change from invitation-only to public signup.

| Stage | What must work |
| --- | --- |
| Home | The signed-out HTML loads and points to the account styles and startup script. |
| Bootstrap | The startup script loads as JavaScript and selects the account app. |
| Session | The Worker reports configured sign-in, no signed-in user or organizer rights, no caching, and the expected signup mode. |

The [check](../scripts/check-availability.mjs) uses three read-only requests with no credentials, no redirects, bounded responses and one five-second deadline. The local result cannot establish live uptime. Even a successful remote check would leave JavaScript execution, email delivery, database saves and account access untested. Use the [separate testing environment](phase-4-staging.md) for those flows. Keep [release verification](../scripts/check-live-release.mjs) separate because it compares the entire deployed build and sends test POST requests.

## Rehearse alerts locally

Run `node scripts/availability-alerts.mjs` from the repository root. The [drill](../scripts/availability-alerts.mjs) uses a simulated clock, the local client files and a fictional session. A successful run prints `offline` and `ok` as true. It sends no messages, makes no network connections and starts no scheduled job.

| Notice | Proposed trigger | First response |
| --- | --- | --- |
| `outage` | Two consecutive unsuccessful checks, five minutes apart | Check the failed stage against the last release and provider status. |
| `missed` | A separate clock sees no completed check within one minute of its scheduled time | Check the scheduler, runner and delivery path. Site health is unknown. |
| `resumed` | The next scheduled check finishes after a gap | Verify that the site check succeeded. The scheduler can recover while the site remains down. |
| `privacy` | A single unexpected session, organizer privilege, signup mode or missing no-store protection | Pause expansion immediately and review access. Avoid copying session data into an alert. |
| `recovered` | A complete successful check follows an outage or privacy alert | Verify the affected flow. Investigate any possible exposure even after a successful check. |

The [tests](../tests/availability-alerts.test.mjs) cover a missed first run, duplicate and stale results, separate privacy warnings during an outage and failed delivery. A rejected alert stays queued ahead of its recovery until the receiver acknowledges it. The drill keeps the last schedule position and pending notices in memory. Closing the process clears them.

For live coverage, the missed-run check needs its own independent scheduler and durable access to the last completed check. A task that stops cannot report its own absence. Persist only the minimal status and pending notices, serialize updates, retry failed delivery with a timeout and escalate to the backup contact if delivery continues to fail. Verify receipt with an approved test destination before relying on the alerts. No hosted monitor or delivery service has been enabled.

## Before enabling monitoring

1. Agree on an operator, backup contact, alert channel, cadence and response plan. No scheduled checks, external alerts or Worker request logging are enabled by this change.
2. Rehearse on an approved test origin first. The reusable `checkAvailability` function accepts an exact HTTPS origin, an independently approved `expectedSignup` value of `invite` or `public`, and a `send` function that honors the supplied Request and abort signal. Never use a signed-in browser, attach credentials or follow redirects.
3. Keep only the time, environment label, result, stage and reason. Discard request and response details. Test a failed check, recovery and a missed run before relying on alerts.
4. Treat an unexpected signup mode or session as a potential privacy issue. Pause expansion and review access with the operator. Separately track aggregate email failures, throttling, save errors and service capacity. See the [security assessment](security-assessment.md) for outstanding operational questions.
