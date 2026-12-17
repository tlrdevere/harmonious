# Phase 5A · Can two communities share one installation safely?

December 17, 2026 · [Implementation 8e08a09](https://github.com/tlrdevere/harmonious/commit/8e08a09d9e9788acd4f08f95d2f0e5b4359138f3) · `feature/phase-5-communities` · [Phase 5 plan](phase-5-communities.md)

**The local isolation test passed.** One signed-in person opened Oak Street and River Club in two tabs. They created a map called “My worldview” in each, using the same creation key. Each tab returned only the correct map. A save that tried to share both maps in Oak Street left both private. After membership in Oak Street ended, River Club continued to work.

The community route is off by default. The application has no new screens, invitations or real memberships. The test used fictional data, the Worker API and a disposable database. Nothing was deployed.

## Permission matrix

The table describes the community map route implemented in 5A. Only active members of an active community with a current owner can use it. An unavailable community, a membership that has ended and an inaccessible map all receive the same unavailable response for valid requests.

| Person or situation | Read | Change |
| --- | --- | --- |
| Map author with current membership | Own private and shared maps in that community | Create privately, edit, explicitly share or withdraw their own map |
| Another active member | Current shares by active authors in that community, subject to blocks | Own maps only |
| Member of both groups | One authorized group per request | Only the membership and map belonging to that request’s group |
| Community owner or facilitator | Same map visibility as a member | No override of another author’s ownership |
| Blocked pair | Neither sees the other’s maps | Neither can edit or share the other’s work |
| Outsider, departed member or member of an archived group | No community access | No access, even from an open tab or a previously valid save |
| Rejoining account | Current shares under a fresh membership | No control over work from a previous membership |
| Delegated session or test-login account | Rejected on this route | Rejected |
| Earlier beta client, including an authorized organizer | Original beta access only | Existing beta saves still work. No access to community records |
| Signed-out visitor | Sign-in required | Sign-in required |

An administrator’s Phase 4 inspection tool continues to cover the beta only. The separate community moderation workflow, independent copying, member departures with personal retention, questionnaires, conversations and group Activity are later milestones. No authority to manage memberships is available from this endpoint. Removal, rejoining and archival were simulated by changing fixture records.

## Evidence

All 124 [local release checks](release-checks.md) passed, including the community suites and verification of the primary and fallback Worker bundles. All six existing previews passed in Chromium at 390 and 1366 pixels. The local run used Node 24.22.3, Python 3.12.14, Playwright 1.62.1 and loopback HTTP. The concurrency and growth checks used a separate disposable PostgreSQL 17.7 container.

| Test | Observed outcome |
| --- | --- |
| [Two tabs](../tests/community-tabs-browser.test.mjs) | Chromium used the same account cookie in both tabs. A mixed save and a mismatched membership failed. A stale tab lost access after removal. Clearing the cookie ended access in both. |
| [Worker and database](../tests/community-maps.test.mjs) | Private maps stayed private, including from the group owner. Other-space node references, stale edits and unexpected fields failed. Blocks hid both directions. Withdrawing a map invalidated its page cursor. After removal and rejoining, both pages held exactly the 31 remaining eligible maps. No community write created a beta Activity event. |
| [Previous application](../tests/community-legacy.test.mjs) | Ran against current code and an archived copy of [Phase 4 at 5ac881b](https://github.com/tlrdevere/harmonious/tree/5ac881b2ddb107c53a74bb9c9f02b543e66e466f). Existing beta snapshots, Activity and facilitator access were unchanged. Even with an active grant, the organizer could not see or edit the participant’s private community map. Creating and deleting a beta map with an identical ID left the community records intact. |
| [Database protections](../tests/security-database.test.mjs) | The new migration ran with writes blocked to all 13 pre-existing application and Auth tables. Direct browser roles have no table or procedure access. A simulated restore with a map assigned to another community’s membership failed the integrity check. |
| [Concurrent writes](../scripts/rehearse-community-saves.mjs) | Eight simultaneous owner saves completed without a deadlock. Competing edits to one revision produced one success and one conflict. Four identical creation requests produced one map. Two writes queued behind membership removal failed. The old membership still failed after readmission. |
| [Unrelated growth](../scripts/rehearse-community-saves.mjs) | With 100 and then 100,000 maps in the other group, the first group’s nine-map SQL response remained byte-for-byte identical at 2,186 bytes. This measures returned data for this fixture. Live capacity and response times remain unverified. |

A separate local run used the [last recorded beta application source](https://github.com/tlrdevere/harmonious/tree/e0c9edb060f97d4c084350148f6ab625a194429c) with the same fictional data. Its older workspace, facilitator and Activity paths stayed separate from community records, and the new URL returned 404. That version predates moderation and member blocks. This result does not make it a safe rollback target once blocking is available.

## Implementation notes

The [candidate migration](../supabase/migrations/20261217020000_community_maps.sql) follows the 31 development migrations. The [Phase 4 release](phase-4-release-readiness.md#beta-preflight) still has its own nine pending upgrades from the last verified beta schema. Keep this candidate out of that deployment.

- Communities, periods of membership and community maps use separate tables. A foreign key binds the map’s community and membership to the same record. No existing map gets a new audience. An active group can have at most one active owner, and the map service refuses to operate without one.
- The [Worker](../worker/community-api.mjs) checks the signed-in account and accepts a narrow, versioned set of commands. The [store](../worker/supabase-store.mjs) calls only the dedicated community procedures. The database rechecks authorization while holding locks for each save. A failed batch commits nothing.
- The [offline inventory](../scripts/backup-database.mjs) recognizes the three tables only for schemas that contain them. Its integrity check verifies both parts of the membership key together. Backup activation remains deferred. No participant export was made.

### Local test contract

The [fictional fixture](../tests/community-fixture.mjs) supplies `COMMUNITY_MAPS=enabled` only in its local environment. Requests use `X-Harmonious-Capabilities: community-maps-v1` and the ordinary account session. The capability describes the client version. Membership always comes from the database.

| Request | Behavior |
| --- | --- |
| `GET /api/communities/{communityId}/maps` | Returns the caller’s membership ID and permission revision, at most 25 eligible maps and a continuation ID. For the next page supply `after`, `membershipId` and `permissionRevision`. Each page checks current access. |
| `PUT` on the same path | Supply `membershipId`, `permissionRevision` and `changes`. A single `create` uses a fresh request ID, a name and an array of nodes. The server assigns IDs and private visibility. A retry of that unchanged creation returns the original receipt. |
| Edit, share or withdraw | Supply `mapId` and `expectedRevision` per change, up to 25 different owned maps. An edit replaces the name and first-level statements. Retained node IDs must already belong to that map. Sharing always requires a distinct action. Re-read after a conflict. |

This first version accepts up to 100 first-level statements per map across Status Quo, Transformative Action and Goal State. It has no shared links to other records or bulk import. The limit applies only to this proof and does not cap the number of maps in the beta or a community.

Pages are independent access checks. They do not form a full workspace snapshot. Before building the Library, define how the client refreshes earlier pages, clears old content on loss of access and protects unfinished edits. A server refusal cannot remove material already displayed offline.

### Reproduce locally

From the repository root, use the [release-check environment](release-checks.md). The first four commands use in-memory PostgreSQL. The last uses the repository’s isolated Docker helper with PostgreSQL 17 and requires a local Docker socket. It takes no connection string.

```sh
node tests/community-maps.test.mjs
node tests/community-legacy.test.mjs
node tests/community-tabs-browser.test.mjs
node tests/security-database.test.mjs
node scripts/rehearse-community-saves.mjs
```

**Next decision** · Review [5B](phase-5-communities.md#5b--create-invite-join-and-leave), particularly who can create a community, who may invite members and how ownership transfers. No member-facing feature is enabled by this proof.
