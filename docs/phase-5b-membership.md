# Phase 5B · Invite-only community membership

December 17, 2026 · [Implementation 135c1f3](https://github.com/tlrdevere/harmonious/commit/135c1f3ee7882884823b50a0d0a6ad10033ae728) · `feature/phase-5-communities` · [Phase 5 plan](phase-5-communities.md)

**Joining a community shares none of your maps.** In the local walkthrough, Alice created a group and invited Bob. Bob reviewed the invitation on his phone and chose **Join**. Alice could then see his display name and role. Neither person’s personal workspace changed.

The controls are off by default. All names and data shown here are fictional. The live site, signup settings and database are unchanged. No invitation was delivered, no backup was activated and no paid service was used.

## Walkthrough

1. In the signed-in account menu, open **Communities**. The list shows only active memberships. Selected pilot accounts can [create a community](phase-5b/create-desktop.png) by entering a name and purpose. Groups can share a name. A short reference distinguishes duplicates.
2. Choose **Invite member**. Enter one email address and copy the code while it is visible. Send it privately. The code works once, for seven days. Harmonious sends no email. The issuer or owner can replace a lost code by inviting that address again.
3. The recipient signs in through the ordinary beta flow, opens **Communities** and chooses **Enter invitation**. Only the verified recipient can [review the invitation](phase-5b/invitation-phone.png). Closing it leaves the choice open. **Decline** ends the invitation. **Join** starts a new membership with the member role.
4. The owner can [manage members](phase-5b/members-desktop.png), designate facilitators and offer ownership to a current member. The [recipient must accept](phase-5b/ownership-phone.png) before control changes. A transfer leaves the previous owner as a member and revokes their outstanding invitations.
5. A member or facilitator can leave. The sole owner must transfer ownership first or confirm that the group should close for everyone. Archiving ends active memberships, pending invitations and any ownership offer.

| Review before joining | Accepting responsibility |
| --- | --- |
| <img src="phase-5b/invitation-phone.png" width="300" alt="Phone invitation with community purpose, inviter, visibility rules and separate Join and Decline buttons"> | <img src="phase-5b/ownership-phone.png" width="300" alt="Phone ownership offer explaining the limits of the owner's permissions"> |

## Who can do what?

| Role | Controls | Limit |
| --- | --- | --- |
| Member | Review their own membership, leave, respond to an offer addressed to them | No roster, invitation administration or ownership powers |
| Facilitator | Member controls plus issuing and revoking their own invitations | Cannot manage someone else’s codes, change roles or act for a member |
| Owner | View names and roles, manage all pending invitations, promote, demote, remove, offer ownership and archive | Cannot take over a member’s account or see private maps |
| Site or test-account administrator | Existing site responsibilities | No automatic membership or creation rights |

Owners receive membership references and display names. Pending invitations show a reference, issuer and expiry. The lists contain no account email fields. A block in either direction prevents the recipient from previewing or redeeming the issuer’s invitation and prevents a transfer between the two. Owners can still manage the minimal roster. A manual code cannot control someone’s contact through another service.

Leaving, removal or archival immediately withdraws access through the [5A map service](phase-5a-isolation.md). A code issued before departure cannot restore access. Rejoining requires a fresh invitation and creates a new membership. Old maps stay associated with the previous membership. The former member’s private read-only view and deletion controls are future work.

## Verification

All 127 [local release checks](release-checks.md) passed, including both standalone exports and the primary and fallback Worker builds. The run used Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and Chromium over loopback HTTP. After refining the open-list access check, we also repeated the membership walkthrough, standalone export, fallback rehearsal and release build checks.

The [browser walkthrough](../tests/community-membership-browser.test.mjs) used desktop Chromium with keyboard controls and touch layouts at 320 and 390 pixels. These are simulated phone sizes. The [six existing preview checks](../scripts/check-preview.mjs) also passed at 390 and 1366 pixels for the map, Compass and discussion examples.

| Check | Observed result |
| --- | --- |
| [Membership](../tests/community-membership.test.mjs) | Unverified and ineligible accounts could not use an invitation to bypass signup. Wrong-account, expired, declined, revoked and reused codes failed. Removal, readmission and archiving left beta records and Activity unchanged. |
| [Access checks](../tests/community-guardrails.test.mjs) | Blocks, key rotation, changed email, rate limits and unexpected database response fields all failed safely. The database rejected stale owner actions after a role change. |
| [Concurrent operations](../scripts/rehearse-community-membership.mjs) | In PostgreSQL 17.7 two simultaneous joins created exactly one membership. A revocation committed first stopped a waiting join. Demotion stopped two pending actions. Removal stopped two map writes and a creation retry. A transfer racing with departure left one owner. No deadlocks occurred. |
| [Open tabs](../tests/community-membership-browser.test.mjs) | Old owner and facilitator forms could not apply outdated decisions. Returning to an open list or detail view after removal cleared the former group. Codes and recipient addresses stayed out of URLs, history and browser storage. |
| [Older applications](../tests/community-legacy.test.mjs) | The Phase 4 and 5A Workers retained their existing beta behavior against the extended schema. Pending invitations, transfer and audit rows survived beta edits and deletion. The last recorded beta source at `e0c9edb` also passed the applicable checks without the newer moderation routes. It remains unsuitable for rollback after member blocking is enabled. |
| [Permissions](../tests/security-database.test.mjs) | The migration ran with writes to existing tables blocked, preserved populated 5A records and denied direct access to browser roles. Simulated restore checks rejected pending authorizations. |

A separate local check created an invitation on the primary build, redeemed it on the fallback build, then repeated in reverse. Both builds rejected another use and honored the disabled switch. All tests used disposable data and simulated identity responses.

## Implementation and release boundary

- The [membership screen](../dist/communities-ui.mjs) uses the existing account menu. While open, it rechecks access on focus, return to the tab and every 30 seconds while visible. An unchanged access check leaves forms and focus alone. A disconnected screen can still show previously loaded data. The server rechecks each action.
- The [Worker](../worker/community-membership.mjs) uses the ordinary verified account. It rejects test logins and delegated requests. The client declares `community-membership-v1`. `GET /api/communities` returns the signed-in account’s list. Commands use `POST /api/communities/{command}` with an account check and, where applicable, the community, membership and permission revision. Role changes, removals and ownership offers also check the target’s current revision.
- The [local fixture](../tests/community-membership-fixture.mjs) supplies `COMMUNITY_MAPS=enabled`, a disposable `COMMUNITY_INVITE_KEY` and a comma-separated list of selected account IDs in `COMMUNITY_CREATOR_IDS`. No production binding was set. Removing the first switch disables both community routes. A missing or short key disables membership controls. A pilot needs a random server-only key kept outside Git. Changing that key invalidates outstanding codes.
- The Worker generates a random 128-bit code. Only separate keyed digests of the trimmed, lowercased address and code reach the database. The service never looks up an invitee’s registration during issuance. Per-account pilot limits allow ten creations and thirty issued invitations per hour, plus thirty code checks per fifteen minutes across preview, join and decline. Failed code checks count toward that limit.
- [Candidate migration 33](../supabase/migrations/20261217030000_community_membership.sql) follows the 5A tables. A single transaction checks the current membership and role, serializes changes with map saves and records minimal audit data. The [offline inventory](../scripts/backup-database.mjs) preserves membership history and audit records, excluding invitation and ownership offer rows so a restore cannot reactivate pending permissions. Review any restored membership changes separately before reopening access.

### Repeat the checks

Use the [development environment](../README.md#development) and [release checks](release-checks.md). The PostgreSQL rehearsals below require a disposable local Docker environment. They accept no hosted connection string.

```sh
node tests/community-membership.test.mjs
node tests/community-guardrails.test.mjs
node tests/community-membership-browser.test.mjs
node tests/community-legacy.test.mjs
node tests/security-database.test.mjs
node scripts/rehearse-community-membership.mjs
node scripts/rehearse-community-saves.mjs
```

**Next decision** · Review [5C](phase-5-communities.md#5c--switch-spaces-and-share-maps-deliberately) for choosing between the beta and a community, creating private maps and confirming a named audience before sharing. The community Library, questionnaire, conversations, moderation workflow and former-member view remain separate milestones. The invitation describes the intended pilot rules. Keep entry disabled until those rules are implemented and verified. The nine pending Phase 4 upgrades and both community migrations remain separate from the live beta.
