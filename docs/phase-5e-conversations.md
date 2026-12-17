# Phase 5E · Conversations about a worldview node

December 17, 2026 · [Implementation c61d61c](https://github.com/tlrdevere/harmonious/commit/c61d61c283f1edda26b8491a281b1d72a26805cc) · `feature/phase-5-communities` · [Phase 5 plan](phase-5-communities.md)

**Bob and Taylor can discuss a claim on Taylor’s map. Everyone in Oak Street can see a new node Taylor adds to that shared map. Only Bob and Taylor can read their exchange.** Even Alice, the community owner, sees no conversation, search result, alert or count for it.

The walkthrough uses fictional accounts in a local build. Community access remains off by default.

## Walkthrough

1. Taylor shares **A place to meet** in Oak Street. Bob opens **Explore maps**, chooses **Compare with my map** and selects his private map, **Open spaces**.
2. In **Inquiry**, Bob selects “Our library closes before people finish work” and asks “Which days does this happen?” He chooses [Save for myself](phase-5e/private.png). Taylor sees no question or alert.
3. Bob later chooses [Share with Oak Street](phase-5e/share.png). The confirmation explains that Taylor can now read the earlier question. Sharing itself sends no alert. Bob’s other comparisons keep their own audiences.
4. On the same node Bob asks “Why would later hours help?” Taylor opens [Activity on a phone](phase-5e/activity-phone.png). It goes to the second question. Taylor answers by [linking an existing node](phase-5e/existing-phone.png), “There is no free meeting room nearby.”
5. Taylor sends another answer. The [confirmation before sending](phase-5e/audience-phone.png) distinguishes the message “Thursday evenings work well for my family” from the new **Transformative Action** node “Keep the library open on Thursdays.” **Send response and add shared node** saves both together.
6. Bob follows the reply back to the new node. He can also reopen **Comparisons → Conversations**, search for “Thursday evenings” and return to that reply. [Alice’s view](phase-5e/owner-phone.png) shows the shared node without the exchange.

![Bob’s Outline view with the original claim, the question, both replies and a link to the new shared node.](phase-5e/response.png)

A comparison can also link corresponding nodes without implying agreement. Taylor creates “Shared reading rooms” in response to a request for a counterpart. Later Bob disputes whether the library claim applies to every branch. Taylor partly accepts the challenge. They can [confirm a standstill](phase-5e/standstill-phone.png) together and keep the exchange attached to the disputed claim.

## Who can read what

| Change | Result |
| --- | --- |
| Bob’s map is private | Bob can save in the comparison while he can read Taylor’s map. A stale save after a sharing change requires another review. |
| Both maps are shared | The two owners can exchange messages and cite eligible nodes in the pair. A new reply node goes on the respondent’s own shared map. A citation grants no additional access. |
| Alice opens a copied link, or Bob looks in River Club | No exchange, preview or Activity count appears there. Read state and mutes belong to a particular membership. |
| Taylor withdraws the map | Bob loses access to the comparison, including old links and Activity previews. After an interrupted send, Bob can recover his own unsent text when the app learns the source is gone. An offline screen can retain previously displayed content. |
| Someone removes a cited node | The app hides affected messages and dependent replies. The two owners can unlink a missing counterpart without seeing its old wording. |
| Someone blocks the other person or leaves | The server rejects further delivery to the inaccessible pair. After unblocking, eligible old Activity can reappear without adding to the unread count. Rejoining creates a separate membership. Independent copies stay on the copier’s map. |

Group, pod, follower and public discussion would require a separate conversation. The audience of this history stays limited to the two owners. The beta’s separate **Apply to my map** action uses a record type outside this pilot. Community replies can link or create a node directly.

## Verification

All 135 local release checks passed with Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and Chromium. The [5F verification](phase-5f-safety.md#verification) subsequently found and corrected a refresh compatibility issue introduced after the comparison review test had run. Both standalone demos were rebuilt. All six preview cases passed over loopback HTTP at 390 and 1366 pixels, covering the questionnaire map, Compass and discussions.

- The [browser walkthrough](../tests/community-conversations-browser.test.mjs) uses the Worker with fictional identities. It checks desktop Canvas and Outline, phone Outline, links, reloads, search, two tabs, an interrupted send and withdrawal. The screens use Chromium at 320, 390 and 1366 pixels. Physical phones and live accounts were outside this run.
- The [policy tests](../tests/community-conversation-policy.test.mjs) check third-party exclusion, inaccessible citations and versioned replies. A question about a connection keeps both endpoints and its reply points to the exact question. The [account tests](../tests/community-conversations.test.mjs) exercise delivery, muting, withdrawal, blocking and readmission. With 51 unread alerts and one more arriving, marking the first 50 read left two unread. Another community could not reuse the page cursor.
- The [fifth community migration](../supabase/migrations/20261217060000_community_conversations.sql) was exercised on a disposable PostgreSQL 17.7 database. [Concurrent starts](../scripts/rehearse-community-conversations.mjs) produced one pair. Retries produced no duplicate question or alert. An invalid recipient rolled back the new node, idea, message and alert together. Saves after withdrawal, a block or removal failed. No third-party events or deadlocks occurred.
- The [database permission checks](../tests/security-database.test.mjs) covered 21 tables, three sequences and 71 functions. With all 36 migrations, eight concurrent workspace saves completed with six retries. Adding 100 and then 100,000 unrelated maps left the small response at 2,063 bytes. A community with 1,204 maps loaded in two pages. Both Worker builds handled the same conversations in either order. With communities disabled, the Phase 4 and 5D clients and Workers retained their existing beta behavior and left community records alone.

## Release boundary

No live migration, deployment, invitation, backup or paid service was activated. The public signup rules and the hosted database are unchanged. The next proposed step is [5F · Safety, departure and account lifecycle](phase-5-communities.md#5f--verify-safety-departure-and-account-lifecycle), including the limits on administrator inspection of shared content and the [former-member view](phase-5-communities.md#when-access-changes). Reports remain off.
