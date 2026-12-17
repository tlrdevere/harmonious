# Phase 4 · Preparing Harmonious for wider use

December 16, 2026 · `feature/phase-4-public-readiness` · local development from `37ba316`

**Recommendation.** Give existing members a chance to review what they share before promoting Harmonious to a wider audience. If a new public audience is introduced, require an explicit choice for each map before including it. Keep private conversation history out of any new audience. No change to live access is part of this work.

## 4A · Existing audiences and account controls

In the development app, open the account menu and choose **Review sharing**. This lists your shared maps, including reference maps. It shows counts of questionnaire answers and notes and whether each map appears on the Compass. You can inspect the source or make one map private. Reviewing, cancelling or pressing Escape leaves the settings unchanged. To share again, open the map’s settings or its questionnaire results.

The owner confirmed public signup on the [new domain](deployment-status.md). Public signup lets anyone with a verified email join. Guests still cannot browse real maps. Both signup modes use the same shared library for people admitted to that installation.

| A member joins tomorrow | What the member can see |
| --- | --- |
| An older map is still shared | Its nodes, ratings, notes, eligible Compass point, public co-signs and definitions quoted on the map. |
| Someone has only private maps | Their display name. Their email, private maps and drafts stay hidden. |
| Both sides of a comparison share their maps | The shared map contents. The conversation and its Activity entries stay limited to the pair. A partner can see earlier messages once both have access. |
| A map becomes private again | The source leaves shared browsing and the Compass. Other people can keep copies and earlier records. A separately shared copy can still contain a written note and the rating as text. It does not score the copier's Compass. |
| A member deletes a map | Other members lose the current source. A private historical record remains for earlier references. Deleting a map leaves the account in place. |

The [later-member test](../tests/beta-audience.test.mjs) creates a fictional user after publication in a disposable migrated database. It checks invitation withdrawal, access with an invitation, open signup, previous shares, Activity, attribution, attempts to edit another person’s map, withdrawal and re-sharing. The [sharing review test](../tests/sharing-review-browser.test.mjs) covers stale data, unfinished work, same-name maps, changed accounts and uncertain saves. Authorized facilitation of designated test accounts remains separate. An organizer working as a facilitator cannot use the participant's sharing review.

### Before changing the audience

1. Confirm the current signup mode and decide whether the same beta audience is continuing or a new audience is being created. Changing the domain alone leaves membership and stored sharing choices intact. Switching to invite-only can lock out existing members who are missing from the list.
2. Explain the actual audience and how to review sharing. A review screen alone cannot prevent a newly admitted member from reading an old share. Keep outreach and any change in admission separate from the deployment.
3. For a distinct public audience, keep the existing audience unchanged until an explicit, versioned choice can be enforced on the server. Default unanswered choices to no additional access. Apply the same decision to List, Compass, direct links, citations, co-signs, derived views, downloads and alerts. Decide separately how display names, independently owned copies and attribution should appear. Test that a new account cannot infer a restricted source through any of these paths.
4. Keep permission to publish messages separate from map sharing. Any future expansion of an existing private discussion requires consent from every affected author. Opening an entirely new discussion on the shared node can leave earlier history private.

## 4B · Account access and retention

The [account access guide](phase-4b-accounts.md) covers the local changes at `011c978`. Members can resume a code after a reload, retry loading saved maps after a verified sign-in and sign out other devices. The organizer’s test login remains separate. Hosted mail, actual provider limits and revocation after expiry still need [isolated testing](phase-4-staging.md).

The owner chose removal of the account and its data. Content already on another person’s map stays there under **[Deleted User]**. A disposable database rehearsal removed the private thread for both parties while keeping independent copies editable. Review that consequence before introducing a member-facing deletion action. The local app has no deletion endpoint for accounts.

## 4C · Reporting, blocking and moderation

In the development app, choose **Report or block** on a shared node or conversation entry. **Account menu → Safety** also lets a member block someone by name and manage earlier blocks. Mute still applies to alerts for one comparison.

The owner chose two-way hiding for maps, conversations and alerts while keeping independent copies. A block cannot prevent moderation. The owner’s admin account retains read-only access to current shares and submitted evidence in Safety. Inspecting a share grants no private map access or contact privileges.

The owner is the sole report recipient. Members can preview one item before submitting. Reports about the admin require separate consent to send the sender’s identity and report directly to the person involved. Blocking remains available without sending a report. Read the [safety guide](phase-4c-safety.md) for the controls, proposed retention and release conditions. Submission stays off until the verified admin is explicitly configured.

## 4D · Accessibility

The [accessibility pass](phase-4d-accessibility.md) covers account entry, Map Library, Outline, node-linked conversations, Activity, sharing, Safety, the questionnaire and desktop Canvas keyboard controls. Local browser and Linux accessibility tests use fictional accounts. Phone work focuses on Outline and conversations.

The [device walkthrough](user-testing-checklist.md#phase-4d--accessibility-walkthrough) remains open. Check iPhone Safari with VoiceOver, Android Chrome with TalkBack and a desktop screen reader. Record actual speech, keyboard visibility, zoom, orientation and the ability to finish each task with assistive technology before making a wider release decision.

## 4E · Separate testing and the domain

The owner connected [projectharmonious.app](https://projectharmonious.app/) to the existing beta and reported successful account and `www` homepage checks. The [setup guide](phase-4-staging.md) covers old bookmarks, deep links and a separate invitation-only test build for future changes. The local test build rejects the live, former and `www` addresses.

## 4F · Operations and release decision

The [first-time member walkthrough](phase-4f-first-visit.md) follows two fictional accounts from signup to a private map, a deliberate sharing decision and a question with a node-linked reply. It includes phone screenshots and the next question for participant testing.

**Hold the upgrade pending hosted verification.** At `1993b77` the [new release pair](phase-4-release-readiness.md) preserves blocks when switching to stricter saves. The designated owner can inspect current shared maps separately from the report inbox. All nine pending changes, including the later service permission correction, passed a fictional rehearsal. Worker 73 and the earlier fallback still ignore blocks.

The owner deferred the testing site and one-time backup. Leave the [free staging database](phase-4-staging.md#staging-database-verification) separate. The [beta preflight](phase-4-release-readiness.md#beta-preflight) identifies the Cloudflare checks needed next. Physical devices, actual mail delivery, [monitoring](phase-4-monitoring.md) and live recovery remain unverified for this release. Keep the current audience and avoid any expense without owner approval.
