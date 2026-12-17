# Phase 5 · Invite-only communities

**Phases 5A through 5G complete locally · Real invitations on hold** · December 17, 2026 · `feature/phase-5-communities` from [Phase 4 at 5ac881b](https://github.com/tlrdevere/harmonious/tree/5ac881b2ddb107c53a74bb9c9f02b543e66e466f)

## What a community should make possible

A group can explore its members’ worldviews in a space they control. Joining gives a member access to what others have chosen to share there. It shares none of the new member’s work.

Imagine Sam belongs to both **Oak Street** and **River Club**. Sam also has a personal map in the existing beta.

1. Sam accepts an invitation to Oak Street using the same Harmonious account. Sam can see who invited them, what members can see and how to leave before accepting.
2. In Oak Street, Sam can browse shared maps, take the group’s optional questionnaire or start from scratch. A new map starts private. Sam’s personal and River Club maps stay where they are.
3. Sam chooses **Share with Oak Street**. The confirmation explains that current and future members can see the map, its answers and notes, and any eligible Compass point. River Club sees none of it.
4. Lee selects one of Sam’s nodes and asks a question. Sam answers with an existing node or creates one. Lee and Sam can read the exchange. Other members can see nodes shared on a map, including a new node added during a reply.
5. Sam leaves Oak Street. Sam’s map disappears from the community and the comparison closes. Lee retains material already independently copied onto Lee’s own map. Sam’s other spaces are unaffected.

**Current milestone** · [5G walkthrough and release decision](phase-5g-pilot.md). The fictional Oak Street pilot passed from invitation through departure. The organizer could see a shared node without reading the private reply that created it. An earlier build preserved blocks and personal saves with communities disabled. Review simultaneous saves and retention before a real pilot.

[5A](phase-5a-isolation.md) established isolation, [5B](phase-5b-membership.md) added membership, [5C](phase-5c-workspaces.md) introduced separate spaces and sharing, [5D](phase-5d-questionnaires.md) added questionnaires and Compass, [5E](phase-5e-conversations.md) kept discussions between the two map owners, and [5F](phase-5f-safety.md) verified blocks, admin inspection and former members’ access. Community entry remains off by default. Account closure remains a fictional rehearsal.

[Pilot decisions](#recommended-pilot-decisions) · [Milestones](#delivery-sequence) · [Leaving and privacy](#when-access-changes) · [Engineering](#engineering-plan) · [Verification](#verification-and-release)

## Recommended pilot decisions

These are proposed defaults. Each can be reviewed before the milestone that depends on it.

| Decision | Recommendation | Practical consequence |
| --- | --- | --- |
| Who can create a group? | Enable selected verified accounts for the pilot, including organizers or facilitators. The creator becomes its owner. | A regular member can later gain creation rights without becoming a site admin. |
| How does someone join? | One invitation per verified email, valid for seven days. The organizer privately delivers a single-use code. | No new mail provider. Forwarding the code alone cannot get someone else in. |
| Can a member reuse a personal map? | Begin with separate maps per community. Allow multiple maps. Keep each one in its original space. | No silent transfer of a personal map, another member’s notes or a previous discussion. Consider a reviewed copy of the member’s own work later. |
| What can a facilitator do? | Guide a session, make the existing questionnaire available and manage invitations. | Acting as another person, editing their map or inspecting their private answers requires different authority. The pilot grants none of these powers. |
| Who reads a discussion? | Start with two-person, node-linked conversations inside the selected community. | A third member may ask about the same idea in a separate comparison. Future group threads start with their own audience and empty history. |
| What survives leaving or removal? | Withdraw sharing, close access to conversations and keep a private, read-only record of the departing member’s own map work. | Rejoining starts fresh. No automatic restoration of old shares, roles or conversations. |

Two details deserve particular attention before a pilot. A member who joins later can see maps still shared with that community. Also, the [existing beta](phase-4-public-readiness.md#4a--existing-audiences-and-account-controls) can already show an account’s display name to other signed-in participants. Explain that fact before someone creates an account. Community names, invitations and affiliations must stay out of the general directory.

## Delivery sequence

Each milestone ends with a working demonstration or a testable decision. Develop locally with the existing JavaScript client, Cloudflare Worker, Supabase Auth and PostgreSQL. Keep the feature disabled by default and preserve the existing site, homepage, signup mode and personal workspace.

Build 5A through 5C in order. The questionnaire and conversation work can then proceed independently. Apply the safety rules as each feature is built. In 5F, test how those rules interact across the entire community before trying a pilot.

### 5A · Prove separation before adding features

Write the access rules as tests. Use two fictional communities with identically named maps, one member in both, one in each, an outsider, a blocked pair and a former member. Capture the current beta’s behavior as a comparison point. Start with an isolated database and the real Worker request path.

- Add separate storage for memberships and community records. Build the smallest read and write path for a private map and an explicitly shared map. See the [engineering plan](#engineering-plan).
- Test one allowed request alongside each refusal. Check the actual response, saved rows and event records. A hidden button alone proves nothing about privacy.
- Run the previous application against the extended schema. Verify that a reader, an editor and a facilitator in the earlier version cannot see or change community records.

Deliver a permission matrix, disposable database fixtures, proposed additive migration files, a minimal Worker endpoint behind the disabled switch and repeatable isolation tests. Review the results before starting 5B. No community creation interface, invitation delivery or hosted database changes are needed for 5A.

**Pass when** Sam can use both communities in different tabs. Each tab sees only its own permitted records. A request that mixes the two fails completely. Existing personal maps, sharing settings and conversations are unchanged.

### 5B · Create, invite, join and leave

Add **Communities** to the signed-in account menu. Show only the person’s active communities and the option to enter an invitation. Creation asks for a name and a short purpose. Names are labels and need not be unique. There is no public directory.

| Person | Powers within that community |
| --- | --- |
| Member | View permitted shares, create and share personal work inside the community, compare, converse, block and leave. |
| Facilitator | Member powers plus issuing and revoking their invitations and managing the group’s questionnaire availability. |
| Community owner | Facilitator powers plus managing all invitations, roles, membership, ownership transfer and archiving. |
| Site admin | Separate, explicitly authorized safety duties. Ordinary participation still requires membership. |

- An invitation starts pending. It can be accepted once, declined, revoked or expire. Show the group name, purpose, inviter and sharing rules only after validating the intended recipient. Require a separate **Join** confirmation. A failed attempt never reveals whether an account or group exists.
- Keep installation signup and community admission independent. A new member still completes normal email verification. A community invitation cannot bypass installation restrictions. No automatic enrollment, bulk invitations or public join links.
- Owners manage a minimal roster. Members see names on permitted contributions without receiving a complete membership directory. Never display account emails on maps or lists. Revoke a facilitator’s outstanding invitations when their authority ends. Invitations grant member access only. The owner must explicitly promote an existing member to facilitator and can demote them without ending membership.
- Require the next owner’s acceptance before transferring sole ownership. The last owner must transfer or archive before leaving. Archiving closes the group, revokes invitations and applies the same withdrawal rules as removal to everyone. Show the consequences and require confirmation.

**Pass when** two attempts to redeem the same code produce exactly one membership. A forwarded, expired or revoked code fails. Demotion, removal and departure take effect on the next server operation, including retries from another tab.

### 5C · Switch spaces and share maps deliberately

Use a persistent space selector in the signed-in Library. Label the existing workspace **Harmonious beta** and keep its current sharing choices. Display the selected community beside the map title, in sharing confirmations and on narrow screens. Phone work stays in Outline and conversations. Preserve desktop Canvas and Outline.

- Start each community with an empty Library. Offer a blank map and browsing without requiring the questionnaire. No changes to signed-out onboarding.
- Inside a community, offer **Only me** and **Share with [community name]**. Show the audience before creating a map and whenever it changes. Include future members, independent copies, relevant moderation access and any effect on earlier messages. Provide **Review sharing** and one-step withdrawal within the selected space.
- Keep new nodes, Philosophy entries, co-signs, references and independent copies within one space. A copy starts private and has its own IDs. Keep the existing distinction between a copied idea and a live link to its source.
- Before switching, offer to finish, save where supported or discard pending work. Never submit a draft to the next space. Restore the correct map, search and scroll position only after rechecking access.

**Pass when** the same member can keep three maps named “My worldview” in three spaces without confusing their audiences. Sharing or withdrawing one changes only that space. Search, counts, direct links, history and workspace downloads reveal no other community.

### 5D · Offer a questionnaire and a community Compass

Let the owner or facilitator enable the [existing U.S. pilot](questionnaire-pilot.md) for that community. Record the selected questionnaire version per community. Turning it off stops new starts and preserves existing drafts, results and sharing choices. A group can run without a questionnaire.

- Preserve private drafts, resume, skipped questions, editable answers and private first submission. Sharing is a separate choice. A facilitator sees only what an ordinary member could read.
- Show a point per eligible shared map for the selected community and questionnaire version. Keep the existing scoring rules. The owner may see a private result on their own results screen. Private answers never contribute to another person’s Compass, list, totals or filters.
- Keep maps without a score discoverable in the community list when shared. A copied answer does not generate a questionnaire score. Withdrawing a share or losing access removes the point, answer preview and associated counts.

**Pass when** Sam answers the same question differently in each group. The drafts, resulting nodes and points remain independent across edits, refreshes, skipped answers, identical coordinates and withdrawal.

### 5E · Ask and respond on an idea

Preserve [the existing conversation model](phase-2a-usability.md#keeping-future-audiences-separate). A question begins on a particular worldview node. Keep existing discussions about a connection attached to that connection and its endpoints. Carry the selected map, node, frame, addressed message and version through Compare, Inquiry, Argument and Activity.

- Compare two eligible maps in the same community. Keep **Save for myself** when the other person lacks access. Explain that sharing later may let that partner read earlier messages. Recheck both maps and both memberships before delivery.
- A response can use an existing eligible node or create a new one on the respondent’s map. Make the two audiences clear before saving. For example, “Only you and Lee can read this reply. Everyone in Oak Street can read the new node.” A citation grants no extra access.
- Keep Activity, unread counts, muting, conversation search and links inside the selected community. Notify the intended recipient only after a successful shared contribution. A private save sends no alert. Open the exact authorized message. Handle a withdrawn source without showing a cached excerpt. Preserve counterpart decisions, disputes and two-person standstills.
- Reserve a distinct conversation audience and identity for future group, pod, follower or public threads. Never change the audience of a pair’s history to start a larger discussion.

**Pass when** a third member can see a shared reply node but cannot retrieve the question, reply, notification, participants in that exchange or its existence through a count. Both authors can follow the correct references after reloading.

### 5F · Verify safety, departure and account lifecycle

- Apply [existing blocks](phase-4c-safety.md) across ordinary participation in every space. Hide each other’s maps, messages and alerts. Suppress contact through invitations. Keep independent copies. An owner retains the minimum account controls needed to manage membership without gaining access to hidden content.
- Preserve the site admin’s authorized read-only inspection of current shares across blocks. Limit it to a named community and record the action. Disclose that exception before joining and sharing. Exclude private maps, drafts and unreported conversations. Community organizers do not inherit site admin powers.
- Leave report submission switched off. If enabled separately in future, preserve the existing single-item evidence rules, the owner’s inbox and explicit consent for a report about the admin.
- Verify that revoking a role or leaving invalidates related grants, stale forms, invitations and notifications. Follow the [retention rules below](#when-access-changes). Exercise closure with fictional records, including the last owner case, without introducing self-service account deletion.

**Pass when** a blocked administrator can inspect an eligible shared node only through the moderation view. A removed member cannot reopen a thread through an old alert, and a facilitator cannot read another member’s private answer or submit a change as somebody else.

### 5G · Rehearse a small pilot and decide whether to release

Run the [verification matrix](#verification-and-release) and demonstrate the Oak Street journey with fictional accounts. Record findings, screenshots, remaining risks and the exact tested revisions. Finish with a separate decision about the first invite-only pilot. Keep wider publication and the [Phase 4 release](phase-4-release-readiness.md) separate.

**Pass when** all access and regression checks succeed, the previous version can safely run with community entry disabled, and the owner has a clear record of what remains unverified on the live service.

## When access changes

| Change | Required behavior |
| --- | --- |
| Invitation expires or is revoked | It grants nothing. A new invitation requires a fresh choice. |
| A member joins | Existing community shares become visible, subject to blocks. No access to earlier private conversations, unrelated maps or affiliations. |
| A shared map becomes private | Remove it from other members’ views and hide dependent exchanges. Keep independent copies in their current space. Re-sharing can restore access for the same eligible pair. Warn the author before confirming. |
| Two members block one another | Enforce the Phase 4 rules in each shared space, including the existing distinction between ordinary participation and site moderation. Unblocking cannot restore expired grants or departed memberships. |
| A member leaves or is removed | End the membership, withdraw their shares and close its conversations for both parties. Keep their own map text, answers and already independent copies in a separate owner-only read-only view. Exclude the roster, other members’ source material, live citations, conversation history and facilitator records. Permit deletion of the retained work. |
| A former member rejoins | Create a new membership. They may read current shares, but previous threads, privileges and authored maps stay outside the new membership. |
| An account closes | Follow the [account closure decision](phase-4b-accounts.md). Delete owned work, including retained maps, and sever memberships. Preserve material independently incorporated on others’ maps under `[Deleted User]`. Never transfer map ownership to a community owner. Archive a group without a successor. Resolve the outstanding Phase 4 conversation deletion and provider retention questions before offering closure. |

**Local default for 5F.** [Past work](phase-5f-safety.md#leaving-removal-and-rejoining) lets a former member read or permanently delete their work from one previous membership at a time. The view creates no additional workspace copy. Deletion also erases both sides of closed conversations for that membership. Confirm this default before inviting real members. Before any real pilot, document retention and deletion periods for closed threads, membership history and invitation records. Already displayed material, screenshots and independent copies cannot be recalled.

## Engineering plan

### Keep the existing beta separate

The [current database query](../supabase/migrations/20261215020000_scoped_accounts.sql) selects shared records across the installation. The [Worker policy](../worker/account-policy.mjs) interprets `shared` within that set. Adding a community label to those records would leave earlier app versions able to read them. Use a separate set of community tables in the existing database. Leave existing records, IDs, map audiences, profile behavior and private histories untouched.

Use additive migrations after the 31 files on the development branch. The following are proposed logical records. Reuse the existing validated payload shapes where appropriate.

| Records | Required fields and constraints |
| --- | --- |
| Communities and memberships | Opaque community ID, purpose, status, active owner and revision. A unique membership ID per period of participation, account ID, role, status, start/end times and permission revision. One active membership per account and community. One active owner for every active community. |
| Invitations | Community, issuer membership, protected recipient match, one-way code digest, expiry and disposition. No raw code in storage. Return it once to the issuer. Use a keyed digest of the normalized verified address to avoid publishing or logging email lists. |
| Community records | Community, kind, record ID, owning membership, revision and validated value. Use fresh map and node IDs. Constrain related IDs to the same community and validate every embedded reference, including historical snapshots, citations and Philosophy versions. |
| Questionnaire settings | Community, enabled instrument version, availability and revision. Each draft and submitted map retains its original version. |
| Comparisons and events | Community, pair of scoped map IDs, participating memberships, thread and ordered entries. Activity delivery, read state and mute state belong to a recipient membership. Deduplicate events on retry. Keep membership and moderation audit entries separate from conversations. |

Use indexed lookups by member, community, owner, visibility, record type and event recipient. Enforce uniqueness for active invitations and unordered comparison pairs within the space. Keep the [current pair lookup](../dist/workspace.mjs) valid through distinct map IDs. Do not import existing pair histories. Keep row security enabled, deny direct browser access to the new tables and procedures, and limit the Worker’s service permissions to required operations.

### Enforce access in the Worker and database

1. **Authenticate.** Reuse [account authentication](../worker/account-auth.mjs) and origin, method, size and session checks in [the API](../worker/account-api.mjs). Introduce a versioned community capability and a server-side switch. Earlier clients keep normal beta access. Reject community operations with unsupported clients, test-login identities in the pilot, or delegated participant headers.
2. **Resolve the target.** Introduce a community policy module and [store methods](../worker/supabase-store.mjs). Use `/api/communities` for the caller’s list and creation, a signed-in invitation preview and acceptance flow, and `/api/communities/{id}/…` for membership, workspace, settings, comparisons and Activity. Use dedicated paths for the narrow former-member view and authorized inspection. Never fall back to the general workspace on a failed scope check.
3. **Authorize each read.** Derive the actor from the session. Check active community, membership, role, blocks, ownership, sharing and pair eligibility for the requested action. Limit projected names to the required people. Issue only access-filtered pages. Recheck every page, direct link, search, reference and alert opening. Return the same unavailable result for unknown and inaccessible items, with no private labels or counts.
4. **Authorize again at commit.** Use a database transaction to recheck current membership, role, blocks, source visibility and record revisions before accepting the batch. Serialize conflicting changes against membership revocation, sharing changes and invitation use. Start with strict, community-specific revision checks. Preserve separate beta save behavior. Commit related writes and permitted events together or roll back all of them. Bind retry keys to the actor, membership, action and payload. Never replay old content after revocation.
5. **Handle sensitive actions.** Validate invitations against the verified email held by the Worker. Rate-limit issuance and redemption. Keep codes out of URLs, Activity, telemetry, exports and logs. Keep only minimal, access-controlled audit data for membership changes, inspections and role transitions. Reuse [blocking and safety rules](../worker/member-safety.mjs) and test against [facilitation](../worker/facilitation-api.mjs). Membership confers no delegated authority.

### Keep the client in one space at a time

- Bind [account state](../dist/account-ui.mjs), [Library](../dist/library-ui.mjs), [routing](../dist/presentation-route.mjs), drafts, revisions and in-flight requests to account, space and membership. Keep selection local to a tab. Discard late responses from previous contexts. For a direct link, show the checked destination and ask before leaving unfinished work.
- Revalidate on focus, navigation and refresh. Check membership even when an unsaved form pauses the normal workspace refresh. On confirmed removal, clear protected content, cancel pending saves and return to a safe location. On a connection failure, block publication and offer a retry. Never silently discard a draft or move it to the personal workspace. The server denies access immediately after revocation. Offline screens cannot be remotely erased.
- Adapt [questionnaires](../dist/questionnaire-ui.mjs), [Compass](../dist/compass-ui.mjs), [node references](../dist/interaction-nodes-ui.mjs), [Activity](../dist/activity-ui.mjs) and sharing labels to the authorized workspace. Hide the derived Pods prototype inside communities for the pilot. Keep it available in the general beta.
- Keep community data out of personal downloads, unsaved-change recovery files, imports and standalone demos. Disable general workspace upload and download in community mode. Reject cross-space copying and references on the server. Update [client assets](../scripts/client-assets.mjs) and [standalone packaging](../scripts/export-standalone.py) for any new shared files. File mode must never present itself as access-controlled.

## Verification and release

| Check | Evidence required |
| --- | --- |
| Isolation | Seed unique fictional phrases in both communities. Inspect permitted and denied API responses, counts, export files and Activity previews for those phrases and IDs. Cover public beta, outsider, dual member, revoked member, blocked member and admin. |
| Concurrent changes | Race invitation acceptance with revocation, final owner departure with transfer, removal with save, and a block or withdrawal with a reply. Inspect the database for duplicate memberships, partial writes, stale permissions and unwanted notifications. |
| Usability | Complete the demonstration with keyboard-only desktop, Canvas and Outline, and phone Outline at 320 and 390 pixels. Check named audiences, focus, delayed responses, interrupted saves, two tabs, reload, deep links, Back and account switching. |
| Scale | Compare the same small community with 100 and 100,000 unrelated fictional maps. Confirm unrelated content adds no records to its response. Measure query time, payload size, paging and save retries. Grow the selected community separately. Repeat simultaneous saves with eight sessions and check that unrelated groups cannot cause revision conflicts. |
| Compatibility | Rehearse migrations on disposable data, compare pre-existing records and permissions, run both release builds, then switch communities off and test an earlier client. No community data may appear in the beta. Preserve existing safety protections during fallback. |

Register new application and account cases in [package.json](../package.json). Add repeatable community browser tests under `tests/*-browser.test.mjs`. Follow the [release checks](release-checks.md), including preflight, focused suites per milestone, both standalone previews, the complete `node scripts/verify.mjs` run and six desktop and phone preview checks. The previous 121 checks are the Phase 4 baseline. Phase 5 adds tests.

**Publication remains a separate decision.** The beta’s last verified schema has 22 migrations. The nine pending Phase 4 upgrades and their [operational checks](phase-4-release-readiness.md#progress-on-the-five-steps) remain separate from any new community migrations. Reconcile the deployed version, permissions, real device and email checks, monitoring, rollback and recovery risks before enabling a real pilot. A feature switch can stop new access but cannot restore lost data. Keep the separate testing site and backup activation deferred. No spending, live migrations, invitations or deployment are part of this plan.

## Boundaries with later work

A community controls access. A future [consensus view](next-work-plan.md#consensus-pods-as-a-view) can find agreement among people and ideas the viewer already has permission to see. A search never adds members or changes sharing.

Leave new questionnaire authoring and scoring versions to Phase 6, broader interaction experiments to Phase 7 and the proposed consensus tools to Phase 8. Keep public communities, group discussions, follower audiences, cross-community transfers, the Ideas page and onboarding follow-up separate. The [first real pilot](phase-5g-pilot.md#release-decision) requires a separate decision.
