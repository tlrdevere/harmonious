# Retention and deletion before a community pilot

[Roadmap](next-work-plan.md#return-after-the-roadmap) · [Past work](phase-5f-safety.md#leaving-removal-and-rejoining) · [Account closure](phase-4b-accounts.md#what-survives-closure)

**Owner decision · December 18, 2026.** Leave automatic deletion and administrative retention periods undecided. No cleanup job was added. This page describes development behavior and the decisions to revisit before a community pilot. The [live beta](deployment-status.md) is unchanged.

## What members need to know

| Action | What happens |
| --- | --- |
| Sign out | The account and saved work stay in place. Devices can keep downloaded files and previously displayed material. |
| Delete a personal map | It disappears from browsing and the library. Comparisons using it become unavailable. A private record stays for earlier references. This does not close the account. |
| Block someone | Contact is restricted. Unblocking can reveal earlier material again if both people still have access. Blocking does not delete a conversation. |
| Leave or be removed | The member loses access. Shares are withdrawn, outstanding invitations they issued are revoked and neither participant can reopen their exchanges. Both sides of those exchanges remain stored. Rejoining starts a separate membership. Archiving a community ends access for everyone. |
| Open **Communities → Past work** | Only the previous member can read their own saved map text, answers, notes, drafts, definitions and independent copies. Other members’ original sources and closed conversations are unavailable. The member can keep or delete this work separately for each membership. |
| Confirm **Delete past work** | All that membership’s work is erased from the application database. Both sides of associated conversations disappear, including the other person’s replies, with related alerts and mutes. Ended membership information and a record of the deletion remain. The person’s other memberships, personal maps and independent copies elsewhere survive. |
| Close an account | **Rehearsal only.** There is no in-app closure action. The owner’s rule is to remove account data and keep content already placed on other people’s maps under **[Deleted User]**. The rehearsal removes private exchanges that depend on the closed account for both participants. Unrelated work survives. |

For example, Sam asks Lee a question, and Lee adds an idea to a map while replying. Sam leaves. Neither person can reopen the conversation. If Sam deletes that membership’s past work, the question and reply are erased. Lee keeps the idea on Lee’s map. A copy of Sam’s wording deliberately placed there also stays. A co-sign alone keeps no wording.

Deleting one membership’s past work detaches copied content without declaring the account deleted. A linked placement becomes an editable copy of the specific version placed on the other map. Later private edits and the original history are excluded. Account closure labels surviving placements that still have a source link when the account is erased. A name that a person typed into the text of an idea may still be there.

## Retention decisions on hold

There is no approved retention schedule. Some features already have access limits in development. Losing access and physically erasing the stored rows are separate events.

| Data | Behavior today in development | Decision to revisit |
| --- | --- | --- |
| Former members’ own work | Read-only until the member deletes that membership’s work. | Whether to add any deadline. Retain the minimal reference needed for the member to access that work. |
| Closed conversations | Both sides stay hidden. Deleting related past work erases both sides. | Whether to remove closed exchanges automatically. A temporary block or a change in visibility must never start a deletion timer. |
| Invitations | Codes are valid for up to seven days. Keyed hashes of the code and address, issuer, dates and status can remain after expiry, decline, revocation or use. The invitation table contains neither raw code nor address. | When to remove the row while preventing reuse of a pre-block code after unblocking. |
| Reports | Submission is disabled by default. In the existing prototype, reports leave the inbox after 30 days. Expired rows may remain until a later submission, queue read or removal. Resolution can remove them sooner. Account removal cascades to reports involving the reporter, author or reviewing admin. | Confirm a review window, physical removal schedule and delivery of cleanup alerts before enabling reports. The prototype window has no policy approval. |
| Membership changes and inspection logs | These can include the acting account, community, action and time. Inspection logs omit search terms and map text. There is no general expiry. | How long to keep routine records and how to preserve the creator lookup needed for closure. |
| Ended memberships | The membership reference and deletion record can outlive the work itself. | Which records can safely disappear once no permission, copy, history or invitation depends on them. |

A community archive must not transfer private work to an organizer. In the closure rehearsal, only a completed ownership transfer leaves a successor. If the sole owner closes with a pending offer, the community is archived.

## Before automatic cleanup or account closure

1. **Document the policy first.** Decide the timing for each record type and the consequences for the other participant. Explain the policy before anyone joins, shares, reports or deletes. If automatic cleanup is enabled later, change the explanations of stored conversations and retained records at the same time.
2. **Measure eligible records without changing them.** Distinguish an ended membership from a block, permission change or map withdrawal. Count closed pairs, dependent replies, events and mutes together. Leave unrelated conversations, owners’ map records and copies alone. Preserve the highest retired Activity number so an old link cannot open a different message.
3. **Preserve the evidence needed for safe closure.** The [account rehearsal](../tests/account-erasure-fixture.mjs) currently locates a creator’s retry key through the `create` audit entry. Blanket expiry of those entries would leave that key behind. Incoming invitations are located with the verified address and the current invitation key. Plan for prior addresses and key rotation before promising complete erasure. Keep authorization checks, attempt limits and invitation cutoffs intact.
4. **Verify identity and downstream effects.** Require fresh proof of control of the same account and an explicit final confirmation. Do not route deletion through an invited helper. In an approved isolated test, rehearse session revocation, deletion failures, retries, a new sign-in attempt, owner succession and restore after deletion. Keep real accounts out of the rehearsal.
5. **Check provider retention separately.** Removing application rows cannot recall previously downloaded files or guarantee when a provider deletes logs and backup copies. Verify the actual Supabase Auth, database log and backup settings, Cloudflare log destinations and sign-in email provider history. Record how long each is retained, who can read it and what happens on account erasure. These provider periods are unverified. Before any restore, reconcile previous deletions and withdrawals so restored data cannot reappear. The owner deferred [backup activation](recovery.md).

## Evidence

The development checks use fictional accounts and isolated databases. There is no production deletion operation in this walkthrough.

- [Retained work](../tests/community-retained.test.mjs) checks storage directly. Both authors’ messages remain after membership ends, although neither person can read the conversation. Unauthorized, unconfirmed and stale attempts leave them in place. A confirmed deletion removes both authors’ discussion rows and their comparison. The ended membership, a deletion log entry, independent copies and a later membership survive.
- A read-only query in the same test counts hypothetical candidates in the fixture at days 29 and 31 for a closed pair, day 38 for expired invitations, and days 89 and 91 for routine audit entries. It excludes the creator entry and leaves an active pair alone even after a simulated year. These ages are test inputs only. There is no scheduled task or production query.
- [Community closure](../tests/community-erasure.test.mjs), [personal closure](../tests/account-erasure.test.mjs) and [copy handling](../tests/account-erasure-copies.test.mjs) exercise the fixture-only path, including deleted attribution, handover, interrupted closure, rollback and retry. The tests use a mock Auth table. They cannot establish a hosted provider’s erasure behavior.
- [Member safety](../tests/member-safety.test.mjs) checks report expiry, removal and access. See the [report storage rules](../supabase/migrations/20261216020000_member_reports.sql), [invitation lifetime](../supabase/migrations/20261217030000_community_membership.sql) and [past work procedure](../supabase/migrations/20261217070000_community_safety.sql).
- Chromium walkthroughs for [invitation and departure](../tests/community-membership-browser.test.mjs), [Past work](../tests/community-retained-browser.test.mjs), [report consent](../tests/member-safety-browser.test.mjs) and [account access](../tests/account-access-browser.test.mjs) passed with the updated explanations. They include a cancelled deletion, a stale tab, rejoining, narrow layouts and keyboard confirmation.
