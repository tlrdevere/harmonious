# Maintenance rehearsal and release decision

December 18, 2026 · [Readiness assessment](../post-roadmap-readiness.md#release-sequence) · [Database review](migration-review.md)

**Keep the existing beta running.** The tests model a pause outside the Worker. No live pause, protected verification path, scheduled job or recovery point was created. A public pause alone leaves hosted Auth changes and other writers free to run.

## What was tested

| Scenario | Local result |
| --- | --- |
| [Candidate Worker and fictional provider](../../tests/maintenance.test.mjs) | An admitted save finished before the comparison point. A second exercise with a conflicting in-flight save prevented reopening even after the queue emptied. |
| Four fictional hostnames | All 56 combinations of host and request returned 503 with `Retry-After: 60` and `Cache-Control: no-store`. No request in that set reached provider Auth or storage. The cases included first profile creation, session renewal, edits, email codes and future routes. |
| Other writers | A direct Auth change and queued profile update still ran during the app pause. After separate simulated stops, a repeat left the snapshot unchanged. Missing or false operator confirmations kept the pause active. |
| Resumption | Retrying an acknowledged write did not duplicate it. A stale edit returned 409. A new profile and private map appeared once, renewed cookies worked and the second person could not see the first person's private map. |
| [Chromium with two tabs](../../tests/maintenance-browser.test.mjs) | At 390 × 844 in Outline and 1280 × 844 in Canvas, a draft survived the 503 and cancellation of a browser close warning. The identical retry saved once and a second tab loaded it. A concurrent rename instead returned 409 and preserved both the local draft and newer saved map. |

The browser test passed starting from both the candidate and the [reconstructed Worker 74 module](worker-73-build.md). In the upgrade exercise, the old tab stayed open and retried against the new Worker. Both runs used fictional accounts and intercepted provider requests. They do not measure loss of a tab to a mobile OS, session expiry during a long outage, real mail delivery or physical phone behavior.

**Phone instructions for the existing beta.** The full maintenance notice can be above the editor. Worker 74 lacks the inline retry button. In the phone simulation, scrolling up to **Account → Retry save** worked despite part of the menu being clipped. A fresh Worker 74 tab displayed the notice without a retry button. The candidate shows an inline save warning and retry control beside the editor.

Suggested member notice for a future approved window, unsent

> Please save before maintenance and wait for “All changes saved.” If a save fails, keep that tab open. After service resumes, scroll up to Account and choose Retry save. If the app reports another edit, keep your draft open and compare it with the saved map in another tab before making changes. Closing or refreshing the unsaved tab can lose your work.

## Before scheduling

1. **Recovery comes first.** Check the beta project's existing recovery options, the last successful time in UTC, what they include, how much work could be lost and how to restore to an isolated destination. If there is no verified option, defer the upgrade. The alternative for owner review is a separately approved [one-time encrypted copy and isolated restore check](../recovery.md#coverage-and-limits) with agreed storage, operator, key custody, retention, deletion and cost. The owner has deferred this and ongoing backups. A release approval would not authorize either.
2. **Identify the controls and people.** Record the operator, second reviewer, interruption window, stop time and incident contact. Confirm a test alert reaches an approved recipient. Check both build switches, outstanding jobs, scheduled tasks, direct database writers and Auth activity. Confirm which protected route the operator and release job can use while everyone else remains paused.
3. **Prove coverage before use.** The proposed control must run before every `/api/` handler, including GET and session refresh. Verify the apex, aliases, old Worker hostname, any enabled preview addresses and direct provider paths separately. A rule on the custom domain alone cannot establish coverage on `workers.dev`. A Worker upload or binding change to enable maintenance would invalidate the reviewed baseline. Stop for a new review if this is required.
4. **Resolve post-deployment verification.** With the simulated public pause, the [actual verifier](../../scripts/check-live-release.mjs) stopped at `GET /api/session` with 503 for both bundles. With an isolated path to each in-memory Worker it passed all 123 requests, including four signed-out POSTs with empty JSON objects. This was an offline experiment. The current [workflow](../../.github/workflows/deploy-beta.yml) uses the public origin. It has no dedicated path through a pause. Rehearse an authenticated operator-only path or separately reviewed verification procedure before release. Do not open public writes to make a check pass.

## During a separately authorized window

- Pause public app requests, independent Auth changes and outside jobs. Drain admitted operations and reconcile failed or uncertain commits. Check for active writers and compare successive database and identity observations. Treat any unexplained change as a stop. Confirm the approved recovery point covers the intended cutoff.
- Follow the [ordered upgrade review](migration-review.md). Record the result of each transaction, actual permissions and access tests. Keep access closed on a timeout, unexpected grant, partial upgrade or failed verification. A Worker rollback cannot restore data.
- Require separate approval for the exact Worker release. Verify the served assets, redirects, sign-in, private edits, blocks, moderator designation, report exclusion, old tabs and error monitoring before reopening. Only the tested strict pair covers an independent-save failure. Worker 74 ignores blocks. For a shared defect, keep maintenance active and repair it.
- Reopen in a controlled sequence. Resume external writers only after rechecking access and pending operations. Watch login and save failures, delivery and service limits. Record UTC times, versions and outcomes without credentials, private content or identifying account details.

## Repeat locally

From the repository root with the [prepared runtimes](../release-checks.md#runtime-setup), run the two default tests below. The optional third command uses the module produced in the [historical reconstruction](worker-73-build.md). It verifies the pinned digest before loading the module in memory.

```sh
env -u CLOUDFLARE_API_TOKEN node tests/maintenance.test.mjs
env -u CLOUDFLARE_API_TOKEN node tests/maintenance-browser.test.mjs
env -u CLOUDFLARE_API_TOKEN node tests/maintenance-browser.test.mjs --from-worker-74 "$check_dir/build/cloudflare/worker.mjs"
```

Run the optional command from the repository root with `check_dir` set to the temporary reconstruction directory. Running the live verifier directly targets the public site and requires separate release authorization.
