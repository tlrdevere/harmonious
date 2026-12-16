# Phase 4B · Account access and closure

December 16, 2026 · Local development at `011c978` on `feature/phase-4-public-readiness`, starting at `503c172`.

**The closure rule.** Delete the account and its data. Keep content someone has already put on their own map. Replace the original account attribution on that content with **[Deleted User]**.

The sign-in and session controls run in the development app. Closure has been rehearsed on fictional records in a disposable database. There is no live deletion feature, new permission, migration, provider or change to the beta.

## Returning to an account

- Choose **Sign in** with the original email. After a reload, enter the address and choose **I already have a code** to use an unexpired code without requesting another email. The client keeps pending details in memory only. Creating an account remains a separate choice. Returning to an existing profile preserves its saved display name.
- **Trouble signing in?** explains missing and expired codes and lost inbox access. Recovery starts with the email provider. A matching name, another address or an organizer’s approval cannot unlock a member’s maps. A test account uses its own username and password. Only the organizer can reset that password.
- Requesting another code and verifying one can have separate wait times. The Worker forwards a limited retry interval, without copying provider error details. The browser uses that interval for the address and action. Reloading clears the local timer. Supabase enforces the actual limits.
- If sign-in succeeds but the maps fail to load, **Try again** checks the current session and reopens the original destination. If the browser did not retain the session, check cookie settings and sign in again.

## Ending sessions

**Sign out** clears this browser’s cookies. The Worker also tries to revoke this session at Supabase, including when only the refresh cookie remains. A provider outage can prevent that remote step.

**Account access → Sign out other devices** keeps this browser signed in. It prevents other sessions on this account from renewing. Someone else using the same browser session shares its access. Other devices may keep working until their existing access expires. Already displayed or downloaded content can remain on those devices. If an inbox is compromised, secure it first so someone else cannot request a new code.

The [Worker](../worker/account-api.mjs) checks the current identity against the account on screen and refuses delegated requests. Only the verified session supplies the credential and the Worker fixes the sign-out scope. Supabase documents the [scope and expiration rules](https://supabase.com/docs/guides/auth/signout).

## What survives closure

The owner chose permanent removal with one exception for material already on someone else’s map. The rehearsal treats a private conversation about two maps as separate from content added to either map. Confirm the consequence for both participants before offering deletion to members.

| Record | Result in the disposable database |
| --- | --- |
| Login and profile | Remove the fictional Auth row, profile and display name. A stale request cannot initialize the account again. There is no replacement member named [Deleted User]. |
| Owned maps and ideas | Delete private, shared and previously deleted maps, questionnaire drafts, notes, ratings, original wording histories and library entries. |
| Copies and placed co-signs | Keep the exact wording already on the other map. A linked placement becomes an independently editable idea. Remove the source identifiers. Keep the other map’s owner, privacy and deletion state. Show [Deleted User] at the source attribution. |
| Copied definitions | Keep the version deliberately adopted into the recipient’s work and their own revisions. Remove the original attribution link and discard unadopted source versions. |
| Co-sign records | Remove the former member’s endorsements and endorsements of the retired source. The copied wording carries no ongoing endorsement. Independent co-signs stay intact. |
| Private comparisons and conversations | Remove both sides of a pair that depends on a deleted map, including proposals, arguments, replies and history. Remove messages quoting the deleted source in another pair where the reference would expose it, and dependent replies. Preserve unrelated exchanges. |
| Activity and facilitation | Remove related events, receipts, mutes, grants, drafts, operation copies and audit entries. A transaction failure rolls back changes together. |

An attribution label cannot remove a name someone typed into a title or a quotation. People can also retain files they previously downloaded. Neither the deletion of a single map nor making it private closes an account.

## What the local checks cover

Run `node scripts/verify.mjs` with the [project test environment](release-checks.md). The checks use fictional accounts.

- [Sign-in](../tests/auth-cleanup-browser.test.mjs) covers returning names, lost access guidance, retries, blocked cookies, resuming a deep link and two independent browser sessions with simulated Auth. [Account access](../tests/account-access-browser.test.mjs) covers keyboard use, preserving drafts, account changes, duplicate attempts, provider delays and the deleted-source label.
- [Session checks](../tests/security-session.test.mjs) and [email-code checks](../tests/account-signup.test.mjs) exercise the Worker, request boundaries, credentials, provider failures and retry handling.
- The [erasure rehearsal](../tests/account-erasure.test.mjs) and [copy checks](../tests/account-erasure-copies.test.mjs) use the migrated PGlite schema. They cover edits after removal, stale writes, a failed final step, safe retry and other people’s access. The fixture holds the same generation lock used for saves. Its database-owner privileges and one-column mock Auth table are specific to the test. The normal application role has no general deletion permission.

## Before enabling these changes for members

1. Use [isolated staging](phase-4-staging.md) with approved test inboxes. Verify actual delivery, the numeric code template, sender, latency, spam placement, invalid and expired codes, resend behavior and provider limits. Record timings and outcomes without addresses, tokens or message bodies. Confirm that signup and returning sign-in still reach the expected account and that an unknown address receives no account information.
2. Use separate browser profiles for one test account plus an unrelated account. Check local sign-out, other-device sign-out, renewal after access expires and a new sign-in. Confirm a facilitator cannot act for the participant. Measure hosted expiration and check the consequences of test password resets.
3. Before building self-service closure, explain which material stays and how both participants lose the private thread. Require fresh proof of control of the same account and an explicit final confirmation. Keep facilitators out of this action. Define an independent organizer handover and test-account retirement path.
4. Rehearse a retryable, privileged cleanup in staging. Block new sessions, reinitialization, stale saves and delegated writes during removal. Revoke sessions, remove dependent application data and use the supported Supabase Auth administration flow. Production Auth and the app database cannot rely on the single transaction used by this fixture. If a step fails, keep access blocked, reconcile the remaining step and withhold the completion message. Verify a later registration starts empty.
5. Confirm retention and removal for provider logs, mail delivery history, archived exports under operator control and any future backups. Rehearse preventing a restore from bringing removed accounts back. Keep backup activation deferred for the current pilot. Agree on recovery and obtain release approval before touching live data.
