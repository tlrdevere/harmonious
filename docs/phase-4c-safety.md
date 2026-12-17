# Phase 4C · Blocking, reporting and admin access

December 16, 2026 · Local development at `4864149` on `feature/phase-4-public-readiness` from `2136a35`. The live beta has no new safety controls or report inbox.

## Member choices

| Control | What happens |
| --- | --- |
| **Mute** in Activity | Stops new alerts for one comparison. Both people can keep reading and replying. |
| **Block** on another member’s shared node or conversation entry | Stops contact across maps in both directions. Each person loses ordinary access to the other’s maps and their comparisons, conversations and alerts. |
| **Account menu → Safety** | Find a visible member by name to block them, or review and remove blocks you placed. The list never says who blocked you. |
| **Report or block → Report** | Flag one node or message for a concern such as harassment. Inspect the evidence, edit or cancel, then explicitly choose whether to send it to the site admin. A report does not block anyone or notify the other person through Activity. |

**Block behavior chosen by the owner.** Independent copies and wording already placed on someone else’s map stay editable. Source access and updates stop. Existing downloads and content already displayed cannot be recalled. Previously loaded tabs may show older data until they refresh. Saving, following an old link, replaying a request or starting a new comparison checks access again on the server. Other members can still read material shared with them.

Report an item before blocking if you want the admin to receive it. Blocking hides the item. Unblocking can restore access to shared maps and earlier discussions, provided the other person has no block in place. Old alerts do not come back as unread. Blocking a facilitator ends that pair’s grant and withdraws its pending drafts. Unblocking never reinstates the grant. The organizer’s separate power to manage test login credentials is unchanged. A facilitator working as someone else cannot manage that person’s safety settings.

## Who receives a report

The owner chose **one private admin inbox** under **Account menu → Safety → Review reports**. This is separate from Activity. No email, push alert or message is sent. The admin must check the inbox. No one has been assigned in a live installation by this work.

- The preview shows the selected item’s title and text, reason, optional note, both display names and expandable account and item IDs. The title and combined text are each capped at 1,200 characters plus an ellipsis. The note is limited to 500 characters. Only the current item is included. Surrounding messages, private maps, prior edits, emails and the full comparison stay out. Someone can still type identifying details into their note.
- Previewing sends the selection and note to the Worker for preparation. It creates no report. The Worker builds the evidence from the sender’s current access and checks the same content and recipient at submission. A changed item or recipient requires a fresh preview. A pending report retains the approved excerpt even if the original item is later edited or made private.
- **When the report is about the admin**, the preview warns that the reported person would receive it directly and see the sender’s identity. **Check recipient** opens a separate named confirmation. Cancelling or blocking sends nothing. Only **Send directly to [name]** authorizes this disclosure. This is direct feedback. The admin can acknowledge and remove it and cannot mark it independently resolved. No independent appeal route exists yet.
- Other cases have a separate **Resolve and remove** action. Both actions require confirmation and delete the evidence without sending messages or changing an account. No automated penalties or content takedowns are part of this feature. The admin cannot submit reports to themselves or review a record they entered as another member’s facilitator.

## What an admin can inspect

The current design lets the designated admin inspect shared content even if a member blocks the admin. Personal browsing, replies, co-signing, copying, facilitation and notifications still obey the ordinary block rules. An ordinary member cannot inspect another person's content across a block.

At `1993b77`, inspection and report delivery are separate permissions. Configure `MODERATION_ADMIN_ID` to match the verified owner’s `TEST_ACCOUNT_ADMIN_ID` for read-only inspection. No report inbox is needed. The report permission alone cannot grant inspection. The confirmation screen explains the capabilities enabled for that installation.

**Safety → Inspect shared maps** searches current shares by owner or map name. The read-only view shows the map name, owner and node text, including source fields as plain text. It rechecks access when the admin selects a result. A map made private, deleted or still in a draft questionnaire leaves this view. The view does not identify who placed a block, expose unreported private messages or grant permission to edit or contact anyone.

An existing block cannot hide submitted evidence or prevent another member from reporting a shared item to the admin. If the admin personally blocked a sender, that sender cannot use new report notes to contact the admin. Existing reports remain accessible.

## Before enabling this in a hosted installation

1. Rehearse the [two migrations](../supabase/migrations/) after the six earlier pending migrations on [isolated staging](phase-4-staging.md). Run with restricted database roles. The Worker performs identity and permission checks. Browser roles have no access to either safety table or their functions. Use a compatible Worker for rollback. A version that ignores block metadata would reopen contact.
2. Verify the owner’s confirmed, non-test account for that installation. Leave `REPORT_ADMIN_ID` absent from the upcoming release. Future report activation requires a reviewed workflow change and this separate server binding must equal the existing `TEST_ACCOUNT_ADMIN_ID`. Missing, multiple or mismatched values leave submission off. No client value, display name or email address can assign the role. Changing the admin cannot transfer earlier reports. The static and Phase 3F practice previews have no moderation service.
3. Confirm the proposed 30-day limit, response expectations, urgent concerns and a future independent route for complaints about the admin. This inbox is unsuitable for emergencies. Repeat submissions of the same pending evidence are idempotent. A sender can have at most ten pending reports from the past hour. The inbox displays 50 at a time.
4. Schedule and verify `public.harmonious_purge_reports()` before enabling submission. At 30 days a report automatically disappears from review. Without a scheduled cleanup, physical deletion waits for the next submit, queue or removal operation. The local build creates no scheduled job. Deleting the Auth record for the reporter, author or admin cascades to their reports. Blocks disappear when either member is deleted. See [account closure](phase-4b-accounts.md).
5. Keep report evidence out of application logs, workspace downloads, Activity and [future backup archives](recovery.md). A restore loses pending reports. Preserve blocks at the recovery point and reconcile subsequent blocks and closures before reopening access. Confirm provider retention separately. The owner deferred backup activation.

## Verification

Use the [testing checklist](user-testing-checklist.md) with fictional people. The [Worker and database tests](../tests/member-safety.test.mjs) exercise recipient consent, admin access, report expiry and closure. The [block policy](../tests/block-policy.test.mjs), [database](../tests/member-blocks-database.test.mjs) and [facilitation tests](../tests/safety-delegation.test.mjs) check both directions, stale changes, retained copies, citations, delegated work and alerts. The [Chromium walkthrough](../tests/member-safety-browser.test.mjs) uses an isolated database, fictional sessions and both Outline and desktop Canvas. No production credentials are needed.
