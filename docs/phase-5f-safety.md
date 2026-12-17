# Phase 5F · Safety, departure and account closure

December 17, 2026 · [Implementation c497db6](https://github.com/tlrdevere/harmonious/commit/c497db6206b3458bc8b897053403c51137ecf8da) · `feature/phase-5-communities` · [Phase 5 plan](phase-5-communities.md)

**A block applies across Harmonious.** If Alice blocks Taylor, neither can see the other’s maps or conversations through ordinary use. If Taylor is the designated site administrator, Taylor can still inspect a currently shared node in a separate, logged review. The block continues to protect private material and prevent contact.

The walkthroughs use fictional accounts in a local build. They demonstrate two different events in Oak Street.

## Blocking and inspection

1. Alice opens a shared node in Outline and chooses [Block member](phase-5f/block-phone.png). The confirmation names Taylor and explains the effect across Harmonious. Alice can also block from a message or search for a visible map author under **Safety**.
2. Taylor already has an alert for Alice’s question open. After the block, refreshing Activity clears the preview and unread count. Rechecking the comparison closes the exchange. The old link cannot reopen it. Alice and Taylor keep independent copies already on their own maps.
3. Taylor returns to the personal workspace and opens **Safety → Inspect community maps**. The admin chooses Oak Street and searches its [current shares](phase-5f/review-list.png) by map or owner. A short reference distinguishes communities with the same name.
4. Taylor inspects **Our library**. [The phone view](phase-5f/review-phone.png) shows the same read-only text as desktop. The review contains no private maps, questionnaire drafts, conversation text, reply buttons, copy controls or clickable source links. Community owners and facilitators have no inspection authority through their roles.
5. Alice makes the map private while Taylor has an earlier result on screen. The server rechecks access and refuses to open the map. The previous result disappears. No service can recall a screenshot or erase content already displayed on a disconnected device.

![Taylor’s separate read-only review of the shared Oak Street map. The personal map library remains in the background.](phase-5f/review.png)

The Worker checks the verified site administrator on every review. The review log records who acted, the action, time and selected community when applicable. It omits map wording, search terms and the inspected member’s identity. If logging fails, the service returns no map content. The inspection permission is independent of the reports inbox. Report submission remains off.

**Unblocking** is available from **Safety** in the personal workspace. Existing shares and conversations can become visible again if both people still have access. Earlier alerts stay out of the unread count. Facilitator permissions, invitations and ownership offers require fresh authorization. A pending offer cannot transfer ownership across a block. An owner can still remove a member or revoke a role.

Invitation codes are tied to verified email addresses. Generating a code neither sends mail nor tells the organizer whether the address belongs to someone who blocked them. A blocked pair cannot use each other’s codes. A code issued before or during a block stays unusable after unblocking.

## Leaving, removal and rejoining

1. Bob leaves Oak Street with a private questionnaire draft. The community immediately loses access to his shares and both sides of his conversations close. Old forms, links and alerts cannot restore his access.
2. In his personal workspace, Bob chooses **Communities → Past work**. He can read his [draft, rating and note](phase-5f/past-work-phone.png). Alice’s private organizing notes, the member list, live citations and other people’s original sources are absent.
3. A new invitation lets Bob rejoin. The new membership starts without his earlier work, conversations or roles. Alice later removes him. His [two previous memberships](phase-5f/past-list-phone.png) appear separately, with end times and short references.
4. Bob opens the earlier membership and chooses [Delete past work](phase-5f/past-delete-phone.png). The confirmation names the membership and previews map titles. Deletion covers **all work from that one membership** and removes both sides of its closed exchanges. His other membership, personal workspace and independent copies on other people’s maps stay intact.

![Bob’s read-only past work after leaving Oak Street. The saved questionnaire response stays separate from his personal maps.](phase-5f/past-work.png)

The read-only view is the proposed default for a pilot. It reads the former member’s own text, answers, notes, definitions and independent copies from the original records. It creates no additional workspace. Linked source wording is excluded. If a source is later erased, wording deliberately placed on another map becomes an independent copy of the exact version placed there. A co-sign alone preserves no wording.

## Account closure rehearsal

**There is no self-service account deletion feature.** The [disposable account test](../tests/community-erasure.test.mjs) extends the [Phase 4B decision](phase-4b-accounts.md#what-survives-closure). It removes the fictional account, active and past memberships, owned material, dependent exchanges, alerts, mutes, grants, invitations and associated review records. Unrelated conversations and independent copies survive.

| Situation | Verified outcome |
| --- | --- |
| Someone else already placed the closing member’s content on their map | They keep the placed wording as editable work. Its source attribution reads `[Deleted User]`. No later private revision travels with it. |
| Someone deletes past work but keeps their account | Copies are detached from the erased source. The account remains active and receives no deleted-user label. |
| A successor accepted ownership before closure | The community continues under that owner. |
| The last owner closes with only a pending offer | The community is archived. Nobody inherits ownership or another person’s maps. |
| The transaction fails partway through | All changes roll back. Retrying the rehearsal succeeds without repeating the deletion. |

## Verification

All 141 local release checks passed with Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and Chromium. All six standalone preview cases passed at 390 and 1366 pixels over loopback HTTP. Phone checks used simulated viewports.

The first run found that the comparison review test could no longer refresh an open form after a late 5E change. The access check now takes the discussion and workspace directly. The comparison and reasoning tests passed, followed by a complete rerun. The final account-switch check also passed and the standalone demos and fallback were rebuilt and rechecked.

- [Block and invitation checks](../tests/community-contacts.test.mjs) and the [browser walkthrough](../tests/community-safety-browser.test.mjs) cover access across spaces, stale links, withdrawn shares, the blocked administrator, an account change and read-only inspection. [Inspection tests](../tests/community-moderation.test.mjs) also cover paging, delegated requests, missing permissions and a failed audit write.
- [Past work checks](../tests/community-retained.test.mjs) and the [past work walkthrough](../tests/community-retained-browser.test.mjs) cover repeated admissions, old drafts, submitted answers, retained copies, deleted links, stale confirmations and a second tab. A retired Activity link cannot be reassigned to a later message.
- The [PostgreSQL rehearsal](../scripts/rehearse-community-contacts.mjs) runs with `node scripts/rehearse-community-contacts.mjs`. In disposable PostgreSQL 17.7 sessions, a block stopped admission, promotion and ownership acceptance. Two old codes failed after unblocking and a new one worked. Two [simultaneous deletions](../scripts/rehearse-community-retained.mjs) committed once. Stale reads and deletes failed, an active member could save again after refresh and no deadlocks occurred.
- A disposable upgrade from the beta baseline applied 15 migrations without changing the original table data. The [sixth community migration](../supabase/migrations/20261217070000_community_safety.sql) brings the development schema to 37 migrations. The [database checks](../tests/security-database.test.mjs) cover 22 tables, three sequences and 77 functions. Browser roles have no direct access. Only the restricted former-member procedure can invoke the internal cleanup on behalf of an authorized account.
- The primary and fallback Workers handled the same fictional block, inspection, removal and deletion in either order. With communities disabled, the Phase 4 and Phase 5E application versions passed the [compatibility checks](../tests/community-legacy.test.mjs) on the extended schema.

## Before a pilot

[5G](phase-5-communities.md#5g--rehearse-a-small-pilot-and-decide-whether-to-release) is the next proposed milestone. Review the retained-work default, how long to keep closed conversations, membership and invitation records, and the consequences for both people when one deletes past work. Resolve provider retention and identity verification before offering account closure. Confirm the real administrator and test physical devices separately.

Communities remain off by default. The hosted beta, its 22-migration baseline and public signup settings are unchanged. No real account was deleted, invitation delivered, backup activated, service purchased or release deployed.
