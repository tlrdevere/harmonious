# Harmonious next-work plan

## Live testing priority

**Live testing, December 31, 2026.** [Worker 79](deployment-status.md#worker-79-live-for-testing) is live on [projectharmonious.app](https://projectharmonious.app) for testing. Continue feature development and small, tested deployments. Marketing has not started. The live site already allows public signup, so preserve privacy, ownership and authorization on every release.

1. Check sign-in, a private edit, reload and access with approved test accounts. The deployment verified signed-out access. The beta database is verified through [migration 41](post-roadmap/migration-review.md#signed-in-test-spaces).
2. Review the [first visit](#public-site-and-first-visit) on the live beta. Try the new guest entry, public header and **Priority issue** on a real phone. Keep the Status Quo experiment separate.
3. Follow the [testing release sequence](post-roadmap-readiness.md#release-sequence) for each change. Revisit backups, wider monitoring, device coverage and launch policies during development, well before marketing or general use.

## Signed-in test spaces

The owner wants to use one account to test two spaces and keep progress between visits. On the [signed-in build](../README.md#signed-in-test-spaces), start in Harmonious and switch to Civic Forum. Create a private map and save a question about a fictional member's view. Start a separate draft in Oak Street. Sign out, sign back in and check that your question, draft and personal maps each stayed in the right place.

**Review decision.** Check whether the current space and the audience are clear before sharing a map or saving a question. Fictional members cannot reply. Use the separate temporary demo to play both sides. Keep invitations and general community access off.

## Practice spaces

Open [Practice spaces](https://projectharmonious.app/practice) without signing in. Use fictional material only. Anyone using the tab can play any role. A refresh or **Reset demo** clears both spaces.

1. As Sam Rivera in **Civic Forum**, open **Activity** and answer Elena Park's question about campaign donors. **Discussion questions** also covers fair taxes and health care.
2. Close the conversation and switch **Space** to **Oak Street**. Look for Maya Chen's question about bus fares. Check whether the map and Activity make it clear which space you are in.
3. Return to **Civic Forum**. Choose **View as → Elena Park** to read Sam's reply. Switch back to Sam to change spaces again.

The [community design](phase-5-communities.md) covers future groups of real members. The temporary demo has no access to saved work.

## First conversations and map files · Live testing

**Live · [`a1d5014`](deployment-status.md#worker-78-live-for-testing).** The release from `feature/first-conversations` needed no migration, new sharing permission or provider setting. [Try the four features together](user-testing-checklist.md#first-conversations-and-map-files). The guest file walkthrough passed at phone and desktop widths. Review the signed-in flow with a second tester and confirm each feature on the product board as you go.

- From **People to think with**, open a particular idea. Check the two answers and suggested question against your expectations. Guests still see fictional examples. Only signed-in members with a submitted personal map can revisit recommendations in the Library.
- On a shared node choose **Request a source** or **Ask about two views**. The second choice lets you pick another node from that person's map. A comparison with a private map stays private. Shared conversations use the existing inquiry and Activity tools.
- To come back without registering, use **Export → Export map file** and reopen it from **Get started → Import map file**. To save a separate private copy while signed in, go to **My maps → Import map file**.

**Review decisions.** Try asking about the relationship between two ideas before settling on wording. Decide whether to allow standalone comments, remember priority issues across sessions, or extend the shortcuts to Philosophy. The current design keeps comments attached to a request and priorities in the current tab. The public launch checklist remains separate.

## Public site and first visit

**Live · [`d5d2293`](deployment-status.md#worker-77-live-for-testing).** The guest questionnaire fills the screen. Leaving before answering returns to **Get started**. After a rating, a note or a priority mark, the visitor can keep answering, pause in this tab or discard the draft. Submitting shows results before the map. The release also includes the smaller **Register** link, aligned **Sign in**, public logo and title links, and **Priority issue**. The logo destination inside the workspace remains open.

**Local walkthrough.** Phone and desktop Chromium checks covered Back, Forward, Escape, a priority-only draft, resuming at large text sizes, the alternate questionnaire, blank maps, registration after discard and existing shared links. Two fictional accounts verified that a transferred map reopened privately, sharing granted access, and withdrawing it removed access on refresh and on a new visit. Both local Worker builds matched the save rehearsal on `f5d188a`. All 40 migrations matched the reviewed tree.

**Licensing handoff.** Commit [`9df2ff0`](https://github.com/tlrdevere/harmonious/commit/9df2ff0329a9679c6ac30ccb4253347d0abbdf89) introduced the [CPAL terms for new code](../LICENSE.md) on the public branch. The December 18 header and label changes and the December 28 guest questionnaire work are combined here with the December 29 source notices. The original code is Harmonious by Tyler DeVere. Keep the earlier `feature/home-header-alignment` history through `989a955` local. Publishing or merging that history would expose snapshots carrying the old license.

**Next decision.** During the [guest walkthrough](user-testing-checklist.md#guest-walkthrough), check whether leaving the questionnaire feels predictable and whether it is clear how to resume a draft. Use the owner's feedback to decide what to change next.

**December 18, 2026 · Live on Worker 76.** On `feature/public-onboarding`, `ca72849` added a simpler first visit, direct registration, About and Substack. The [guest experience](guest-mapping-proposal.md) at `6f11180` adds temporary maps, a printable outline, a separate confirmation before private account storage, a five-step example and suggestions. The site uses the logo as its tab icon. The **public site** includes Home, How it works, About and account entry. Its footer links to the project license and Substack. The **workspace** includes maps, questionnaires, comparisons and conversations.

**Try it.** Use the [first-visit checklist](user-testing-checklist.md#public-site-and-workspace--first-visit). Start signed out and choose **Get started → Try without an account**. Rate questions 4, 5, 6 and 9 to see an estimated Compass point. Mark one as a priority and compare a suggested answer. Check the print view before and after including notes. Try **Save to account**, return to the guest copy, then confirm a new private map with an approved test account. Guest work disappears on reload. Use fictional answers.

**What to learn.** Do visitors know when to create an account? Can they find their position and a specific topic worth discussing? Guests see fictional examples. Signed-in members can compare existing shared maps within their audience. No member has opted in to a public directory through this change. Priority marks guide suggestions only in this tab. Revisit broader visibility, persistent preferences and participation agreements separately.

**Release evidence.** All 174 local checks and six standalone preview layouts passed on `8c260cc`. Disposable fixtures covered the guest journey, print layout, confirmation and retry after an interrupted account load, suggestion withdrawal and the matching Worker pair. The [deployment record](deployment-status.md#worker-76-live-for-testing) covers the GitHub runs, served version and signed-out verification.

## Planning notes · December 16, 2026

The [U.S. questionnaire pilot and compass](questionnaire-pilot.md) shipped in Worker 73 on December 9 from `feature/questionnaire-compass` at `e0c9edb`. Start new work from `main`. The timeline and node insertion experiment remains separate on `feature/status-quo-subframes`.

### Phase 0 — Cross-device development

- Start with [the cloud setup](../README.md#codex-cloud), read [AGENTS.md](../AGENTS.md), and work on a branch from `main`. Keep production credentials out of development.
- Review [the public examples](../README.md#preview-with-fictional-data) using the displayed revision. Record the branch, checks and next decision in the pull request or project notes so another session can continue.
- Keep [production releases](cloud-deployment.md) owner-initiated. The [deployment record](deployment-status.md) identifies the live version independently of the preview. Initial account setup requires a saved Codex Cloud environment and a dedicated Cloudflare token in the protected GitHub environment.

### Proposed next phases

The owner approved [Phase 1A](map-capacity.md), [Phase 1B](scalability-assessment.md), [Phase 1C](selective-loading.md), [Phase 1D](simultaneous-saves.md), [Phase 1E](recovery.md) and [Phase 1F](security-assessment.md). Local development on `feature/phase-1-scalability` includes the security checks at `6ca5025` and `main` at `87b3129`. The branch removes the installation-wide 100-map and 500-participant checks and skips unrelated private libraries during workspace loading and validation. Shared maps and participant names still add to each view. The live release remains unchanged.

Independent edits to separate maps now save on the first attempt in the eight-session PostgreSQL test. Edits to the same map still require conflict review. The browser retains the unsaved draft for download. Operations that depend on other records can still need a fresh read under heavy activity.

Phase 1E adds encrypted database backups, freshness and retention checks, and a [recovery guide](recovery.md). Separate PostgreSQL and Supabase Auth drills passed with fictional data for Worker 73 and the Phase 1D schema. Both recovered the selected snapshot, verified sign-ins and permissions, and recovered one deleted private map idea without overwriting later work. The Free plan is confirmed. The live recovery point and hosted restore path remain unverified.

Phase 1F checks session handling, permissions on the Worker 73 schema and each pending migration, and the built Worker's response headers. All 96 local release checks passed, along with six preview cases and two isolated recovery drills. The [Wrangler update](dependency-review.md#december-15-2026) at `a83ef9c` resolved the nine npm advisories, and the local Worker stayed byte-for-byte identical to Phase 1F. Reconcile the separate Worker 73 build digest before release. Confirm whether participants understand that shared material reaches people who join the beta later. A deleted map is retained privately for historical references.

**Owner decision, December 15 — defer backup activation.** Keep the current pilot on Supabase Free. No manual backup routine, scheduler or paid upgrade is planned for now. Revisit recovery before a live database change or wider rollout, especially once participants rely on work they cannot easily recreate. No live recovery point has been verified.

The [Phase 1 review](production-readiness.md) on `feature/phase-1-scalability` at `724a2a8` rehearsed the first six pending migrations and a fallback compatible with larger libraries. A local permission correction addresses excess privileges on two hosted ID counters. See [Phase 4F](phase-4-release-readiness.md) for the updated migration count, rollback risks and next release decision.

1. Address the installation-wide 100-map limit, load only the records each view needs, and review permissions, recovery and security.
2. Improve mobile map building in Outline. Keep questions, requests and conversations connected to a specific worldview claim. People can respond with an existing node or create one in their own map. See the [Phase 2A assessment](phase-2a-usability.md).
3. Develop the visual direction with the owner. Explore profile visibility, onboarding, compass-led discovery, searchable directories and a simpler map chooser. The Ideas page is deferred.
4. [Prepare for public use](phase-4-public-readiness.md). Review the audience for existing beta maps, sign-in options, the new domain, account controls, reporting and blocking, accessibility, service monitoring and a separate testing environment.
5. Design [invite-only communities](phase-5-communities.md) with scoped maps, questionnaires, compasses, conversations, facilitator roles and membership controls.
6. Explore [questionnaire choices, authoring and scoring](phase-6-questionnaires.md), including whether participants feel their Compass point represents them.
7. [Test the interaction process and Argument canvases](phase-7-interactions.md). Consider additional question and request types, map revision history, and ways to learn whether people understand one another more accurately after a discussion.
8. [Revisit consensus views, profile options and native phone apps](phase-8-consensus.md) after testing. Keep worldview import and export available for earlier consideration alongside mobile authoring.

### Return after the roadmap

**December 18, 2026 · [After Phase 8](post-roadmap-readiness.md).** The three follow-ups have been reviewed on `feature/post-roadmap-readiness`. The live upgrade, real invitations and wider publication remain separate decisions.

| Follow-up | Result and next decision |
| --- | --- |
| [Community saves](post-roadmap-readiness.md#1-simultaneous-community-saves) | In two local runs, all eight independent private creations and edits succeeded on the first request, up from four. The app keeps drafts available for retry when busy. Shared and dependent writes still need stricter checks. Verify on the host before expanding. |
| [Retention and deletion](retention-and-deletion.md) | Confirmed deletion removes both sides of the related conversations and preserves independent copies. The owner left automatic deletion and administrative time limits undecided. Verify provider retention and agree on disclosures before a community pilot. |
| [Beta release](post-roadmap-readiness.md#release-sequence) | All 168 checks passed. The [Worker 74 transition](cloud-deployment.md#worker-74-transition) is ready locally. The [18 changes](post-roadmap/migration-review.md) are applied and verified. Prepare the protected Worker deployment for owner approval. |

The owner deferred one-time and ongoing backups and a separate testing site. There is no verified recovery point. Keep these items on the later launch checklist. Live changes, deployments and spending require approval.

### Phase 2 — Mobile Outline and conversations

**Phase 2A complete, December 15.** The [assessment and screenshots](phase-2a-usability.md) at `6fbe9f1` on `feature/phase-2-mobile-conversations` cover the Phase 1 revision `b4725bb`. Preflight and eight focused suites passed. Fictional browser walkthroughs found lost editing context, a duplicate-node risk in the separate reason review and different audiences for a shared node and its two-person discussion. Real phone keyboards and participant usability remain untested. No interface or production changes were made.

**Phase 2B complete, December 15.** The [mobile Outline implementation and walkthrough](phase-2b-outline.md) through `e794143` on `feature/phase-2-mobile-conversations` cover inline drafts, focus restoration, repeated sibling additions, frame and connection navigation, and narrow controls. Mobile work remains focused on Outline and conversations. The existing Canvas choice stays available. The live beta is unchanged.

All 97 local release checks passed. The updated Outline suite covered saved-child reload and filtered results. Additional checks covered the standalone questionnaire and compass, 47 narrow layouts and long descriptions on deep branches. Physical phones and on-screen keyboards still need a walkthrough.

**Phase 2C complete, December 15.** The [response walkthrough](phase-2c-responses.md) covers `1ef74f6` on `feature/phase-2-mobile-conversations`. Replies show the original worldview claim, the addressed message and any optional citation separately. People can search accessible nodes or create a node on their own shared map after checking its audience. A separate review reuses an eligible cited reason without duplicating it.

All 98 local release checks passed. Focused checks also passed after the final retry safeguard. Physical phone keyboards and Safari still need a walkthrough. The live beta is unchanged.

**Phase 2D complete, December 15.** The [conversation walkthrough](phase-2d-conversations.md) covers `486aa0f` on `feature/phase-2-mobile-conversations`. Conversations opens across modes within the selected comparison. Outline offers shortcuts on nodes and connections. Following a citation and returning restores the exact contribution. The search and selected result can be recovered during the same visit. Activity read and mute behavior remains unchanged.

All 99 local release checks passed, including citation access, conversation discovery, Activity integration and the Worker build. The standalone questionnaire, compass and citation walkthrough passed separately. The live beta is unchanged.

**Phase 2 follow-up.** Review [the phone checklist](user-testing-checklist.md) on actual iOS and Android devices. The owner has moved on to visual exploration. Keep a live beta release separate.

Future group discussions may happen within pods, among followers or publicly. Keep each discussion tied to its source node and scope it to its own audience. Separate permission to read, reply and receive notifications. Sharing a node more widely must never make earlier conversations public. Audience rules and implementation remain open for a later phase.

### Phase 3 — Visual direction and discovery

**Phase 3A homepage review, December 15.** The [homepage study](phase-3a-design.md) on `feature/phase-3-design-discovery` at `ded4d18` leads with “Think together. Act together.” Three separate lines connect mapping a worldview, exchanging ideas and building consensus. Keep signed-out visitors focused on starting their own maps. Show Explore maps only after sign-in. Leave How it works as it is for now. The [earlier four studies](phase-3a/index.html) at `c542ebd` remain examples for discussing a specific idea in context. Preflight and responsive Chromium walkthroughs passed. Worker 73 remains live.

**Phase 3B · [Homepage and shared design](phase-3b-design.md), December 15.** Local implementation on `feature/phase-3-design-discovery` at `b661e15` and `689bd87` connects the general homepage to account access and the private starter map. Returning participants still reach the Map Library or their original link. Explore maps is available after sign-in. The app and standalone demos share locally bundled type and colors. All 99 local release checks and six standalone preview checks passed. Physical phones remain on the [checklist](user-testing-checklist.md). Worker 73 remains live.

**Phase 3C · [Questionnaire onboarding](phase-3c-onboarding.md), December 15.** Local implementation on `feature/phase-3-design-discovery` at `07ec17a` offers a preview of the U.S. pilot before sign-in, guides new members from My maps, resumes private drafts and opens the resulting map or Philosophy answers. Starting from scratch and browsing accessible maps after sign-in remain available. All 99 local release checks and six standalone preview checks passed. Physical phones remain on the [checklist](user-testing-checklist.md). Worker 73 remains live.

**Phase 3D · Ideas page deferred, December 16.** After reviewing the concept, the owner chose to revisit it in a future discussion. Keep **List** as the default and **Compass** as the other view in Explore maps. The prototype and its review notes are preserved on the local branch `prototype/phase-3d-ideas` at `f177c99`. The open question is whether reading a node in context before seeing the map owner's name helps people evaluate the idea. Discuss that question with the owner before resuming work.

**Phase 3E · [Navigation and discovery](phase-3e-navigation.md), December 16.** The owner approved trying Library first with the option to revisit it. The local implementation on `feature/phase-3-design-discovery` through `4f9c422` keeps Map Library as home, opens the personal chooser from Maps and restores a member’s place in Explore maps. Search uses accessible shared maps and their owners’ display names. Confirming a comparison creates a new pair or reopens the existing one. Conversations on saved pairs lead back to the relevant node or connection. The [proposal](phase-3e/plan.html) and [study](phase-3e/index.html) at `e5a4514` preserve both layouts.

All 100 active local release checks passed across runs, along with the six standalone previews. A layout change during navigation and a stale comparison link on file import were corrected and retested. Worker 73 remains live.

**Phase 3F · [Usability review](phase-3f-usability.md), December 16.** Reviewed the development app at `22f29b8` on `feature/phase-3-design-discovery`. The [fictional practice sessions](../scripts/review-phase-3f.mjs) at `bce1204` support the [participant walkthrough](phase-3f/field-guide.md). Preflight, nine focused browser suites and the independent Worker build and test passed. The review found that Enter in a new node title can send the reply and publish the node before the audience notice is visible. Some audience labels also obscure who can read an earlier message after a map is shared. The app and Worker 73 remain unchanged.

**Phase 3F · [Owner-approved follow-up](phase-3f/follow-up.md), December 16.** Development commit `fe50dc0` on `feature/phase-3-design-discovery` explains sharing at map creation and requires an explicit action to publish a node from a reply. A comparison partner may see earlier messages once both maps are accessible. Sharing the maps cannot publish the conversation to other members. Map revisions no longer prefill another person's private wording. Owners can add skipped answers on the original submitted map. Library refresh preserves reading position and keyboard focus while honoring changes to access.

All 101 local release checks passed in one run, including the new timed refresh test and the packaged Worker. All six preview checks passed. A separate three-account walkthrough verified access before sharing, after sharing and after withdrawal. A standalone download check validated both saved files from a partial questionnaire and its later additions. These checks used fictional data and Chromium. Worker 73 remains live. No migration or backfill is needed for this follow-up.

**Next decision.** Use the [updated walkthrough](phase-3f/field-guide.md) with participants on iPhone Safari, Android Chrome and desktop keyboards before revisiting navigation. Keep Library first. The owner deferred search for older conversations and broader interaction and comparison management. Leave Pods in place and keep Ideas, profile expansion and backup activation deferred.

### Phase 4 — Preparing for public use

**4A · [Existing audiences and account controls](phase-4-public-readiness.md), December 16.** Local development continues on `feature/phase-4-public-readiness` from the Phase 3F follow-up at `37ba316`. The [account menu](../dist/sharing-review-ui.mjs) at `8474f0a` lets people review shared maps and make one private. Account creation and sharing explain who can join, what others can see and what survives in copies. Keyboard controls, mute and deletion guidance have also been updated.

The [later-member test](../tests/beta-audience.test.mjs) at `629d95d` confirmed that both invited members and people who join through open signup can see earlier shared maps. Making a map private removes the shared source. Independent copies can still include written notes and ratings. A private conversation stays limited to its pair. The [staging plan checker](phase-4-staging.md) and [availability rehearsal](phase-4-monitoring.md) work offline.

All 106 local release checks and all six preview checks passed. Fictional returning sessions at 390 and 1366 pixels also passed cancellation, withdrawal, reloading and deliberate re-sharing. These were Chromium checks. Physical devices, screen readers, hosted staging, mail and live operations remain unverified.

Before widening participation, decide whether the existing beta will continue or whether to introduce a separately authorized audience. For a new audience, require a fresh choice per map and keep private history separate.

**4B · [Account access and closure](phase-4b-accounts.md), December 16.** Local development at `011c978` on `feature/phase-4-public-readiness` adds recovery after a reload or failed workspace load, separate code request and verification waits, and **Account access → Sign out other devices**. Email codes and organizer-managed test logins remain separate. Real delivery, provider limits and session expiration still need [staging](phase-4-staging.md).

**Owner decision.** Delete the account and its data. Keep content already on someone else’s map with the attribution **[Deleted User]**. The [offline rehearsal](../tests/account-erasure.test.mjs) removes both sides of a private pair and preserves editable copies. Confirm that treatment of private conversations before making deletion available to members. Hosted Auth removal, provider retention and recovery after a partially completed removal remain open.

The release runner passed 108 checks. All ten focused checks passed after the final edits, including the [additional retained-copy test](../tests/account-erasure-copies.test.mjs) registered during the run. Together they cover all 109 registered checks. The six fictional preview checks passed at 390 and 1366 pixels. Browser checks used Chromium.

**4C · [Safety and moderation](phase-4c-safety.md), December 16.** Local development at `4864149` on `feature/phase-4-public-readiness`. Members can block from a shared node, a conversation entry or **Account menu → Safety**. The owner chose two-way hiding of maps and conversations with continued access to independent copies. Mute remains separate. Unblocking restores neither unread alerts nor facilitator grants.

**Owner decisions.** Reports about an individual item go only to the owner’s admin inbox. Blocking the admin cannot hide submitted evidence or current shares from read-only inspection. Private maps and the rest of private conversations stay out of that view. A report about the admin can go directly to the admin with separate, explicit consent. It can be acknowledged without implying independent review. The server requires explicit configuration for the owner. Submission is off by default.

All 114 local release checks passed during development. After the final admin changes, all 24 application tests, 56 account tests, six focused browser walkthroughs, the standalone export, both Worker build checks and six fictional preview checks passed. These used Chromium and disposable fixtures. Physical devices, hosted migrations, provider retention, the cleanup schedule and rollback remain unverified.

**4D · [Accessibility](phase-4d-accessibility.md), December 16.** Local development at `47ec1f2` on `feature/phase-4-public-readiness` improves keyboard navigation and accessible labels from sign-in through Outline, conversations, Activity, sharing, Safety and questionnaire results. Phone work centers on Outline and conversations. Desktop Canvas follows keyboard focus.

All 115 release checks passed during development. The final accessibility, Activity, account keyboard and sign-in browser tests also passed, as did all six fictional previews at 390 and 1366 pixels. The [device walkthrough](user-testing-checklist.md#phase-4d--accessibility-walkthrough) remains open for iPhone Safari with VoiceOver, Android Chrome with TalkBack and a desktop screen reader. Include software keyboards, enlarged text and changes in orientation.

**4E · [Separate testing and the new domain](phase-4-staging.md), December 16.** The owner bought `projectharmonious.app` at Porkbun and reports no existing services on it. Local development at `9b58d48` on `feature/phase-4-public-readiness` prepares a separate invitation-only Worker. It uses the same app bundle and a different database. The [plan template](../ops/staging/plan.example.json) needs an approved test project reference. The staging build refuses both planned public addresses and the known beta project.

All 117 local release checks passed during development, along with six preview checks and three Wrangler dry runs. A local test of the archived Worker 73 account code also retained fictional maps and private comparisons across an origin switch and return. No hosted services were changed.

**4E · Domain update, December 16.** The owner connected `projectharmonious.app` to the existing beta and confirmed that the signed-out session endpoint accepts the new address with public signup. Local commit `27ac219` keeps Cloudflare variables in the dashboard, checks the exact origin for releases and updates the staging plan. All 24 application checks, focused staging and Worker checks, Wrangler dry run and 98 simulated post-deployment requests passed. No new software was deployed.

**4E follow-up.** The owner reported updating the Auth Site URL, a successful sign-in and saved-map walkthrough, and a working `www` homepage redirect after the initial error. Check old bookmarks, specific deep links and the active Cloudflare version before an upgrade. Hosted testing still needs a cost review and approval.

**4F · [Release assessment](phase-4-release-readiness.md), December 16.** Reviewed `feature/phase-4-public-readiness` at `49ac685` against the last recorded release at `e0c9edb`. Eight migrations remain pending. Local rehearsals preserved all 226 fictional records. Two older fallback versions exposed blocked content. The deployment settings also omit the separate admin permission needed to inspect shared maps across blocks. Keep the application upgrade on hold.

All 117 local release checks and six Chromium previews passed. The additional comparison of historical versions exposed the rollback issue. The local Worker test reached 100,000 fictional maps with simulated database responses. Live capacity, hosting configuration, monitoring, recovery and physical devices still require verification.

**4F · Local release preparation, December 17.** `feature/phase-4-public-readiness` at `1993b77` adds a tested strict-save fallback, separate read-only moderation, recovery checks for blocks and an offline alert rehearsal. All 120 local checks and six preview checks passed. The [five-step status](phase-4-release-readiness.md#progress-on-the-five-steps) records the paired artifacts, local SMTP and staging rehearsals, and remaining access requirements. No live change or spending.

**4F · [Staging database](phase-4-staging.md#staging-database-verification), December 17.** Supabase quoted $0 per month. The new test project is healthy, separate from the beta and has all 31 migrations. Commit `48152f5` corrects broad service permissions on nine tables. Hosted checks passed on the empty database. Sixteen focused local suites, upgrade, recovery and email rehearsals passed.

**4F · [Beta preflight](phase-4-release-readiness.md#beta-preflight), December 17.** The owner skipped both the separate testing site and the one-time backup. The beta remains at 22 migrations. All nine pending files passed local tests with writes to pre-existing tables blocked at `ea23651`. No live recovery point is verified.

**4F · Interrupted saves, December 17.** On `feature/phase-4-public-readiness` at `28fb951`, a lost connection while saving questionnaire answers now leaves the form open with guidance for retrying. Phone-sized Chromium checks interrupted the request before delivery and after the server saved the answers. Retrying kept the note and rating, produced one node per answer and preserved privacy. Focused form, account, questionnaire, Canvas, Outline, Worker build and fallback checks passed. These checks used fictional accounts. The changed bundles need full release verification before deployment.

**4F · [First-time member walkthrough](phase-4f-first-visit.md), December 17.** On `feature/phase-4-public-readiness` through `ee7c3ea`, two fictional members completed signup, private map creation, sharing and a node-linked exchange. Explore refreshes access when opened. Compare now offers a way to ask about the selected idea. Activity brings the question into view, and the reply identifies each node’s frame. Making the map private again removed access to the conversation. Map and conversation permissions are unchanged.

All 121 local release checks and six preview checks passed, including new coverage for two fresh accounts. The [verification notes](phase-4f-first-visit.md#evidence-and-limits) record additional checks after the retry change. No live changes or spending.

**Onboarding follow-up deferred.** Keep the completed first-visit improvements. Revisit onboarding and [testing with newcomers](user-testing-checklist.md#phase-4f--first-visit) later. When that work resumes, check whether people can predict who can read a saved question before and after they share a map.

**Before publication.** Identify the deployed and most recently uploaded versions of `harmonious-beta` and check automatic builds. Establish access to observe the running site and manage an interruption before applying the nine changes. Keep the existing domain, audience and provider plans. Leave report intake off. Do not create a testing site or export participant data.

### Phase 5 — Invite-only communities

**Plan · December 17.** The [implementation plan](phase-5-communities.md) on `feature/phase-5-communities` starts from the Phase 4 development branch at `5ac881b`. It covers membership, separate maps, the current questionnaire and Compass, two-person conversations on nodes, facilitator roles, safety and a pilot rehearsal. The [pilot defaults](phase-5-communities.md#recommended-pilot-decisions) are recommendations for review.

**5A · [Community isolation](phase-5a-isolation.md), December 17.** Local implementation `8e08a09` adds a disabled community map route and a separate candidate migration. The old application, two-tab walkthrough and PostgreSQL concurrency tests passed with fictional accounts. Growing one community to 100,000 maps left the other community’s response unchanged. The Phase 4 release remains separate. No live migration, invitation or deployment took place.

All 124 local release checks and six Chromium previews passed. The [permission matrix and verification record](phase-5a-isolation.md#permission-matrix) cover the previous application, membership changes, failed batches and concurrent saves.

**5B · [Community membership](phase-5b-membership.md), December 17.** Local implementation `135c1f3` adds the signed-in Communities menu, selected creators, invitations tied to verified addresses, facilitator controls, accepted ownership transfers, departure and archive. Two concurrent uses of a code produced exactly one membership. Previously issued invitations and old forms could not restore withdrawn access. Both community migrations remain outside the Phase 4 release. The feature is off by default.

All 127 local release checks, six Chromium preview cases and the PostgreSQL 17.7 concurrency rehearsal passed. See the [walkthrough and verification results](phase-5b-membership.md#verification).

**5C · [Community maps and sharing](phase-5c-workspaces.md), December 17.** Local implementation `f0223ef` adds a space selector, a separate Library per community, private map creation, named sharing confirmation and one-step withdrawal. A community map can include nodes, attached Philosophy wording, co-signs and independent copies. The three community migrations remain separate from Phase 4. Entry is off by default.

All 130 local release checks and six preview cases passed. The [PostgreSQL rehearsal](phase-5c-workspaces.md#what-was-verified) checked eight concurrent sessions, 100,000 unrelated maps and a selected workspace with 1,204 maps.

**5D · [Community questionnaires and Compass](phase-5d-questionnaires.md), December 17.** Local implementation `8b674c0` lets owners and facilitators offer the existing U.S. questionnaire in each group. Drafts and first submissions stay private. Each community’s Compass shows only eligible shared maps. Turning off new starts preserves existing work and sharing choices. The fourth community migration remains separate from Phase 4.

All 132 local release checks and six preview cases passed. The [verification record](phase-5d-questionnaires.md#verification) covers interrupted saves, simultaneous setting changes, edits and withdrawal, earlier application versions and both Worker builds.

**5E · [Conversations about a worldview node](phase-5e-conversations.md), December 17.** Local implementation `c61d61c` keeps each comparison, its messages, search results and Activity between the two map owners within the selected community. A reply can link an existing node or add a node to the respondent’s shared map. The composer names the audience for each. Private saves send no alert. Sharing later can make earlier messages readable by the comparison partner.

All 135 local release checks and six preview cases passed. The [verification record](phase-5e-conversations.md#verification) covers concurrent starts, interrupted saves, third-party access, revoked permissions, both Worker builds and earlier beta clients. The fifth community migration has only run on disposable data.

**5F · [Safety, departure and account closure](phase-5f-safety.md), December 17.** Local implementation `c497db6` applies blocks across spaces, invalidates old invitations between the two people, records site administrator inspections of current shares and lets former members read or delete their own work. The account closure rehearsal used fictional records only. The sixth community migration remains separate from the hosted beta.

All 141 local release checks and six preview cases passed. The [verification record](phase-5f-safety.md#verification) covers stale links, revoked access, simultaneous deletions, ownership changes, both Worker builds and earlier beta versions.

**5G · [Oak Street pilot rehearsal](phase-5g-pilot.md), December 17.** Local checks at `ce3787d` followed fictional members through two communities, private maps, sharing, a node conversation and departure. Personal downloads stayed separate. Both current builds and the Phase 4 version preserved blocks with communities off. Four of eight simultaneous saves in one community needed another request. All eight maps were saved exactly once.

All 143 local release checks and six desktop and phone preview cases passed. The [verification record](phase-5g-pilot.md#verification) includes the additional database and rollback tests.

**[Follow-up after the roadmap](#return-after-the-roadmap).** Keep community access and reports off by default while release and retention decisions remain open.

### Phase 6 — Questionnaires and Compass feedback

[Phase 6 exploration](phase-6-questionnaires.md) on `feature/phase-6-questionnaires` starts from [Phase 5G at 90a716d](https://github.com/tlrdevere/harmonious/tree/90a716def5b7dc0cd7d3ebba6abf9fe12d07bb46). The offline study compares a 12-statement starter, the 30-statement U.S. pilot and four statements about local participation without a score. It includes a questionnaire editor, separate scoring versions and optional feedback kept in the current tab. That study remains separate from the participant application.

**6A · [Offline study](phase-6-questionnaires.md#what-to-try), December 17.** At `57e0098`, both U.S. paths match the existing pilot across all 46,656 combinations of ratings and skips on the six scored statements. The [analysis](../scripts/analyze-questionnaire.mjs) found 361 different sets of complete ratings that land at the exact center. Showing the underlying answers helps readers interpret the result.

All 145 local release checks and six preview cases passed. Both Worker builds match the Phase 5G artifacts. See the [verification notes](phase-6-questionnaires.md#verification) for the study’s limits.

**6B · [Preserving existing questionnaires](phase-6b-compatibility.md), December 17.** At `39e63c9`, the app and Worker share the original pilot questions and scoring rules by version. All 46,656 rating and skip combinations matched the Phase 6A baseline. A fictional draft from the earlier app resumed at phone width, and the earlier app reopened the resulting map with the same Compass point. All 147 local release checks and six preview cases passed. At this step the account application offered only the pilot.

**6C–6G · [Questionnaires and Compass feedback](phase-6-completion.md), December 17.** On `feature/phase-6-questionnaires` at `6e058f5`, participants can choose the U.S. pilot or four Local participation statements. Local participation creates an editable map without a Compass score. Communities can select or pause new starts. Earlier drafts keep their versions. The Compass shows how ratings contribute and offers a voluntary reflection that stays on the results screen.

The [offline editor and review process](phase-6-authoring.md) support testing, revision and retirement proposals. Actual publication requires a site administrator’s signature. No real signing key is configured. The hosted database, live site and feedback collection remain unchanged.

All 151 release checks and six preview cases passed. A disposable PostgreSQL 17.7 upgrade preserved the earlier fixture, and both packaged Workers passed the [compatibility rehearsal](phase-6-completion.md#6g--compatibility-and-privacy-rehearsal).

### Phase 7 — Interactions and Argument canvases

[Implementation and walkthrough](phase-7-interactions.md) on `feature/phase-7-interactions` build on [Phase 6 at 06fb187](https://github.com/tlrdevere/harmonious/tree/06fb187952528f0a01f575823ad63eee4982f691). A person can ask about assumptions, evidence that might change a view, examples or exceptions. **Check my understanding** lets them restate a node, get feedback from its author and try again. Accuracy feedback stays separate from agreement.

The desktop Argument canvas highlights the selected branch and its path. Phone Outline quotes the precise reply target. The owner of a map can compare earlier saved wording on original nodes. This is a read-only review of existing versions. No whole-map rollback or backup service was added.

**December 17 · Development checks complete.** All 158 local release checks and six preview cases passed. The [offline example](https://github.com/tlrdevere/harmonious/raw/4bdd51a9871f542cd5c590b07e6abb1b7ddd2d93/docs/phase-7/Harmonious-discussion.html) and disposable database rehearsals passed as well. No live changes were made.

Use the [paired walkthrough](user-testing-checklist.md#phase-7--two-people-and-one-claim) to assess understanding with consenting participants. The automated walkthrough demonstrates the behavior with fictional accounts. Whether it helps people understand one another remains an open research question.

### Phase 8 — Finding common ground

The [implementation and fictional walkthrough](phase-8-consensus.md) on `feature/phase-8-consensus` build on [Phase 7 at 511ed78](https://github.com/tlrdevere/harmonious/tree/511ed787887b030ac4f3e2722d78d82fd3a954ed). **Find groups** shows where shared questionnaire ratings match. A person can accurately restate a view without agreeing with it. The search never uses conversation feedback to infer a position.

Explore maps keeps titles first and can group visible results by owner. The [phone assessment](phase-8-mobile.md) adds home-screen support to the development build. Try it on actual phones before deciding whether native apps would help. The [outline experiment](phase-8-outline.md) stays separate from account imports.

**December 17 · Phase 8 development checks complete.** All 165 local release checks, the [offline group example](https://github.com/tlrdevere/harmonious/raw/8221448b0ac51fbb4948a6b46c9afaed6d5dcfe5/docs/phase-8/Harmonious-consensus.html) and six standard previews passed. No change was made to the live beta.

**After Phase 8.** See [independent community saves, retention and release readiness](#return-after-the-roadmap) for the December 18 results. Use the [reading exercise](user-testing-checklist.md#phase-8--reading-a-group-result) to check the matching defaults with people. Keep activation, real invitations and wider publication separate.

### Consensus pods as a view

Readers can still choose a map, a set of people and a co-sign threshold to find shared nodes. In the Phase 8 pilot readers can also discover overlapping groups of people by questionnaire answer. A community determines which people and material the reader may see. Running a search confers no membership or extra access.

- Choose the eligible population, required questions, topic or frame, depth and threshold, including 100% and 90%. For a pilot, compare answers to the same questionnaire version. Later, consider explicitly linked and assessed map nodes.
- **Inclusive** allows missing positions where there is no explicit disagreement. Require a meaningful overlap and a response to every required question. Show the number of shared answers alongside the alignment percentage.
- **Exclusive** requires explicit alignment throughout the selected scope at 100%. At 90%, require complete coverage and at least 90% alignment for every pair. A high group average could hide an incompatible pair.
- The [initial settings](phase-8-consensus.md#how-the-search-works) use exact ratings, with a direction option, one chosen map per person and a separate treatment for neutral and missing answers. The search lists groups that cannot grow further without breaking a pair’s match. Choose a subset and search again to inspect a smaller group. Test how readers interpret a high percentage when only a few ratings overlap.

### Worldview building

The [offline study](phase-8-outline.md) previews frame placement, order and nesting before downloading text or structured JSON. Decide how to handle attribution, links and the rest of the content before allowing an account import. Existing backup and restore tools are unchanged.

## Earlier release notes

**October 23, 2026.** [Activity notifications](notifications-plan.md) and [sign-up/sign-in cleanup](auth-cleanup-plan.md) shipped in Worker 72 after 75 local and hosted checks, the additive database migration and live verification. See [deployment status](deployment-status.md) for evidence.

**Next step:** continue real-user testing using [the checklist](user-testing-checklist.md), including email delivery, Activity received from another browser profile, draft preservation and mobile usability. Notifications begin with new published contributions; existing history remains in its original views. Public/private pods and operational backups/recovery remain deferred at the owner's request; their requirements are in [service-readiness follow-ups](testing-readiness-followups.md).

The [dependency maintenance pass](dependency-review.md) is **complete as of October 21, 2026**, after **68/68 local and hosted checks**. The fresh audit found 13 advisories across three development dependencies; the updated lockfile returned zero known advisories. That rebuilt application was byte-for-byte unchanged and live asset/access checks passed, so maintenance did not require a deployment. The existing technology stack remains unchanged. Philosophy mapping remains deferred; continue user testing.

The [Philosophy bank](philosophy-bank.md) is **live in Worker 70**, after **67/67 local and hosted checks**, the database validator update, and exact live asset/access verification. Refresh, select a node → Philosophy, and create or reuse a Definition, Standard, Principle, Belief or Other idea. Test reuse across nodes, retained versions after bank edits, removing an attachment, and reader privacy using [the checklist](user-testing-checklist.md). Existing entries and uses are preserved; a separate Philosophy mapping mode remains outside this increment. Continue user testing; existing deferrals are unchanged. See [deployment status](deployment-status.md) for release evidence.

**Consistent cross-frame connection sides** are **live in Worker 69**, after **66/66 local and hosted checks**. Refresh and check right SQ → left TA and right TA → left GS, including vertically offset topics. Reverse meanings preserve arrow direction, and within-frame branches retain their routing. Continue user testing using [the checklist](user-testing-checklist.md); see [deployment status](deployment-status.md) for evidence.

The **connected branch-focus shortcut and visible Clear focus** follow-up is **live in Worker 68**, after **66/66 local and hosted checks** and exact live asset/access verification. Refresh, use Focus this branch on a first-tier topic connected across frames, and check that the connected topics and all their descendants remain prominent. Clear focus is at the top-right of the canvas, outside View options. The manual chooser remains available for exact selections. Continue user testing using [the checklist](user-testing-checklist.md); see [deployment status](deployment-status.md) for evidence.

The [cross-frame topic alignment and branch-focus increment](topic-alignment-and-focus.md) is **live in Worker 67**, after **66/66 local and hosted checks** and exact live asset/access verification. Refresh, test first-tier cross-frame connections, and use View options → Focus selection in Create, source browsing and the outer comparison/Argument canvas. Check one-to-many groups and one-sided focus of a counterpart pair. Then continue user testing; the inner dialogue layout, technology stack and deferrals are unchanged. See [deployment status](deployment-status.md) and [the checklist](user-testing-checklist.md).

The [compact Create header and supplied logo](create-header-and-logo.md) are **live in Worker 66**, with **64/64 local and hosted checks passed**, followed by exact live asset and access verification. Refresh Harmonious and check the larger Create canvas and new logo on desktop and narrow screens, then continue user testing. See [deployment status](deployment-status.md) for release evidence. The technology stack and deferrals are unchanged.

[Owner-only map deletion](map-deletion.md) is **live in Worker 65**, after **64/64 local and 64/64 hosted checks**, the additive database safeguards and exact live verification. Refresh, open My maps, and use Delete map on a disposable map. Existing copies/history remain; comparisons using a deleted source become unavailable. The empty library supports creating another map. Follow the deletion section of [the checklist](user-testing-checklist.md), then continue user testing. The technology stack and existing deferrals are unchanged.


The top navigation highlight fix is live in **Worker 64**, after all 62 local and hosted checks and live verification. Refresh and check each top destination and library section, then continue user testing. Existing deferrals remain unchanged.

The [above/below reply placement increment](argument-reply-placement.md) is live in **Worker 63**, after all 62 local and hosted checks and live verification. Refresh both accounts and test mixed-direction conversations in the inner Argument canvas. Placement remains visual; no new argument categories or resolution rules are introduced. Existing deferrals remain unchanged.

## Current priorities — October 1, 2026 (UTC)

The [facilitator workflow](facilitator-mode-plan.md) is **live in Worker 62**, after 62/62 local and 62/62 hosted checks, an additive migration and live verification. Start assisted testing from **Test accounts → Facilitation** after receiving each participant's permission. Use the [testing checklist](user-testing-checklist.md) to verify private drafts, recorded instructions, direct or verbal approval, attribution and revocation. No accounts were enabled automatically. All existing deferrals remain unchanged; the next step is feedback from real-user testing.

The [Argument standstill implementation](argument-standstill-plan.md) was **released in Worker 61**, after 60/60 local and 60/60 hosted checks, the additive migration and live verification. **Propose standstill** requires a specific node/dispute or reply attachment and an explanation of why discussion cannot move forward at that time. The other participant can confirm the exact explanation or suggest changes; either can resume with history retained. Source changes require review and renewed confirmation. Markers, the log, Find and main-node summaries share the same state. Refresh both accounts and follow the standstill section of [the testing checklist](user-testing-checklist.md). [Deployment status](deployment-status.md) records the source and publication. Pods remain deferred; broader resolution and the other deferrals remain outside this increment.

[Display-name editing](display-names.md) is **live in Worker 60**, after **57/57 local and 57/57 hosted checks** and live asset/access verification. Refresh, open the account menu and choose **Change display name**. It updates author labels while preserving the account identity, login details and existing content; the organizer list also shows renamed test accounts. Next, follow the display-name section of [the checklist](user-testing-checklist.md), then continue real-user testing. Existing deferrals remain unchanged.

[Organizer-created test accounts](test-accounts.md) are **live in Worker 59**, with **57/57 local and 57/57 hosted checks passed**, followed by live asset/access verification. They add username/password access without tester email verification, plus organizer-only creation and password replacement. The owner identified their existing account, and its verified user ID is assigned to the server-side organizer binding. Next, refresh and use account menu → **Test accounts**, then follow the test-account section of [the checklist](user-testing-checklist.md). Existing email verification and all deferrals remain unchanged.

The [node-focused Argument dialogue canvas](argument-dialogue-canvas-plan.md) is **live in Worker 58**, after all **55 local and 55 hosted checks**, the additive database migration and public verification. It adds an Open argument canvas action, a claim/dispute/reply tree with explicit reply targets, and a return to the preserved comparison view. The log and canvas share the same records. Earlier replies retain their known dispute membership without invented response chains. Next, refresh both accounts and follow the dialogue section of [the owner checklist](user-testing-checklist.md). Straight connections, expandable canvas space, the four categories, existing permissions and all deferrals remain; resolution is outside scope.

## Preceding release — Worker 57

**Continuing Argument replies** are **live in Worker 57**, after all 53 local and hosted checks, the additive database migration and public verification. Both participants can keep replying under the original dispute with no fixed exchange limit or forced turn-taking. Messages stay chronological in its expanded log; earlier responses and own edit/withdraw histories remain available. Refresh both accounts and test repeated exchanges, refresh/reload and unfinished replies using [the owner checklist](user-testing-checklist.md). Argument resolution and existing deferrals remain outside this increment. [Deployment status](deployment-status.md) records publication.

## Preceding release — Worker 56

The **expandable node dispute log** is **live in Worker 56**, after all 53 local and hosted checks and public verification. Clicking an Argument node now shows its disputes and latest responses immediately; expand an entry for the full exchange. Refresh both PCs and test the log, recipient response, and updated response visibility using [the owner checklist](user-testing-checklist.md). No argument resolution is introduced. [Deployment status](deployment-status.md) records publication.

## Preceding release — Worker 55

The Dispute form now includes the node's full description below its title, including when editing a dispute. This follow-up is **live in Worker 55**, after all 53 local and hosted checks and public verification. Refresh Harmonious and check long descriptions and narrow screens using [the owner checklist](user-testing-checklist.md). [Deployment status](deployment-status.md) records publication.

## Preceding release — Worker 54

The [four-category Argument update](argument-four-categories-plan.md) is **live in Worker 54**, after all 53 local and 53 hosted checks, the additive database migration and public verification. It offers exactly **Factual basis, Reasoning, Consequences and Feasibility**, with optional explanation/reference, existing responses and preservation of earlier arguments. Next, refresh both PCs and follow **Four-category Argument** in [the owner checklist](user-testing-checklist.md). Argument resolution and the earlier proposed action-label/display redesign remain outside this increment. The technology stack and existing deferrals are unchanged. [Deployment status](deployment-status.md) records publication.

## Preceding release — Worker 53

The **joined agreement card plus simplified overview** is **live in Worker 53**, after all 53 local and 53 hosted checks and public verification. The [implementation plan](agreement-overview-plan.md) records the behavior: mutual agreement, disagreement and asymmetric assessments are recognizable at a distance while both original nodes and stable positions are preserved. Next, refresh both PCs and use the **Joined agreement cards and overview** section of [the owner checklist](user-testing-checklist.md). [Deployment status](deployment-status.md) records source and publication. Existing deferrals remain unchanged.

## Preceding release — Worker 52

The owner's [counterpart controls and assessment changes](counterpart-controls-and-assessments.md) are **live in Worker 52**, after all 53 local and 53 hosted release checks, the additive database migration and public verification. New links use one free counterpart in the same frame; either participant can unlink with attributed history; creation is request-only; personal Agree/Disagree/No position badges and reciprocal Both agree/Both disagree indicators are visible. Blank clicks close transient windows through draft guards. Next, refresh both PCs and continue the owner's [counterpart walkthrough](user-testing-checklist.md). The separate Aligned / In tension proposal and the deferral list remain unchanged.

## Preceding release — Worker 51

The [canvas dragging fix](canvas-panning-fix.md) **shipped in Worker 51**, after all 49 local and 49 hosted checks and public verification. It fixes browser text selection/native dragging cancelling canvas pans across views, with clean gesture interruption and preserved text editing, keyboard/zoom controls and touch pinch. [Deployment status](deployment-status.md) records source `d525242adcc756069c51b1be4ecfa81bece06cbd` and publication. Continue the owner's [updated walkthrough](user-testing-checklist.md); pair-specific **Aligned / In tension** remains the next separate design discussion, and the deferral list is unchanged.

## Preceding release — Worker 50

The owner subsequently requested **full-size ghost counterparts and more canvas space for straight connections**, after reviewing `harmonious 12.png` and `harmonious 13.png`. The [space and connection follow-up](comparison-space-and-lines.md) **shipped in Worker 50**, after all 48 local and 48 hosted checks and public verification. It supersedes Worker 49's compactness preference: full-size ghosts, expanded radial spacing, straight clear parent connections, short adjacent-pair lines and retained zoom on expansion/collapse/filtering. Exceptional obstructed extra connections retain safe routes. [Deployment status](deployment-status.md) records source `7495a711fe92c875fb3e3580405a3ed1b0259fec` and publication. Source/pair semantics and existing deferrals remain unchanged.

## Preceding release — Worker 49

The owner's feedback in `harmonious 10.png` and `harmonious 11.png` was addressed by the [positioning implementation](comparison-positioning-plan.md), **shipped in Worker 49** after all 48 local and 48 hosted checks and public verification. Provisional ordinary-node pairing was removed, compact ghost/status controls were introduced, and comparison spacing followed occupied content. Worker 50 supersedes the compact dimensions and spacing priority. Saved-link compatibility, request and unavailable states, both participants and all shared modes remain covered. [Deployment status](deployment-status.md) records application source `b419d39ab217cda49fdda4f37c9d0c97ed18c95b` and publication. The [diagnosis](comparison-positioning-follow-up.md) retains the preceding findings.

## Preceding release — Worker 48

The [comparison connections and counterpart controls increment](comparison-clarity-plan.md), based on the owner's four annotated screenshots, **shipped in Worker 48**, after all 48 local and 48 hosted checks and public verification. It delivers stable selection, direct counterpart linking from either side, removal of decorative comparison frame lines, and clearer sibling connection routes. [Deployment status](deployment-status.md) records application commit `27269a60d04f5f8f84f59cd1fb445b626978cfaf` and publication.

## Preceding release — Worker 47

The [node-face editing and map-copy follow-up](node-face-editing.md) **shipped in Worker 47**, after all 47 local and 47 hosted checks and public verification. [Deployment status](deployment-status.md) records application commit `d350313ac2d9fe7444a48359899a85ce7637abc0` and publication. Adding a child immediately shows an unsaved preview and focuses its title; Edit opens the node face, with longer context and sources under expandable Details. Confidence offers a slider and exact numeric entry, including an unassessed state. Owned Library cards now expose Copy map, using the existing creation form for a separate private copy. Draft and ownership boundaries remain intact, and the source workflow for copying selected content into an existing map remains separate.

## Preceding release — Worker 46

The [map selection, frame colors, and node-menu cleanup](node-menu-cleanup-plan.md) shipped in **Worker 46**. Comparison source selectors are directly usable; SQ is red, TA blue, and GS green; Edit, Add child node, inspection, and destructive actions are separated; reason creation is an option in the child form; and nullable Confidence has a consistent place on eligible nodes. Child creation stays a draft until explicit submission. The changes retain appropriate differences across Map/Create, source browsing, Inquiry, Compare, and Argument. Application commit `626ad697` is pushed and passed all **46 local and 46 hosted checks** before deployment; public verification passed afterward. [Deployment status](deployment-status.md) records the release.

## Preceding work — September 27, 2026 (UTC)

The [connection drawing plan](connection-drawing-plan.md), informed by `harmonious3.png`, is implemented: truthful collapsed-branch access to real pairs, shared connection routing and on-map Map/Create connection inspection. [Deployment status](deployment-status.md) records publication and verification. The browser-specific investigation is closed. Radial node positions remain; further cross-depth counterpart placement work is deferred by the owner. [The preceding UI follow-up](ui-followup-2026-09-25.md) records the node wording, Inquiry-first ordering and map-editor cleanup.

The consistency increment of the [Compare, Inquiry, and Argument plan](mode-consistency-plan.md) is live: shared interaction summaries and counts, consistent opening and search, and retirement of old authoring routes. The [v4 interaction grammar](interaction-grammar-v4.md) defines the current actions; older reason/challenge, reflection/outcome, and standalone adoption workflows below are historical context, not the current acceptance checklist.

GitHub synchronization and hosted verification are complete: the existing `redesign/node-interactions` history is published, and the manual [Release checks run](https://github.com/tlrdevere/harmonious/actions/runs/36210750517) passed all **46 checks** on exact revision `e42f83ab9fb97b8484bda96fd935ce0481a105e5`. The owner approved a workflow-only addition to remote `main` to register that manual run. Automatic deployment and automatic push/PR checks remain disabled. [Deployment status](deployment-status.md#github-synchronization-and-hosted-verification) records the evidence. Next is the owner's [connection and interaction walkthrough](user-testing-checklist.md) on both accounts and any resulting feedback; the deferred features below are not active work.

The owner's subsequent [code and view-consistency review](code-review-2026-09-27.md) is published as **Worker 45**. Application commit `b3f9a2a` was pushed and passed all **46 local and 46 hosted checks** before deployment; public verification matched the published assets and account gates. The fixes cover source-map connections, interaction editing, confidence attribution/eligibility and deleted-node controls. [Deployment status](deployment-status.md) records the release. The three product suggestions from the preceding discussion are explicitly deferred below.

### Deferred work

- **Cross-depth counterpart placement:** explicitly deferred by the owner. Keep the radial solver and current placement policy; retain the [representative study](design/counterpart-depth-study.html) for a later decision based on concrete visual feedback.
- **Compass self-placement and questionnaire extensions:** manual adjustments and attaching a questionnaire to an already populated map remain open. [Phase 6](phase-6-questionnaires.md) explores additional questionnaires separately. The [pilot feature branch](questionnaire-pilot.md) implements score-based discovery for new maps.
- **Philosophy mapping mode:** explicitly deferred by the owner. A separate, potentially more free-form canvas for mapping philosophical ideas and their relationships may be explored later. The existing Philosophy bank and node attachments remain available.
- **Broader return-visit catch-up:** the proposed “What changed since my last visit?” comparison digest and source-wording change summaries remain deferred. The newly requested [activity inbox](notifications-plan.md), its per-item unread state and links to new interactions are now live in Worker 72; they do not activate the broader digest.
- **Public/private pods and the future pod model:** explicitly deferred October 23. Preserve the requirements for user/facilitator creation, private invite-only groups, server-enforced membership and content isolation, public visibility choices, group convergence and eventual larger scale. The existing derived-pod prototype remains available. Resume product design before implementing a new pod model.
- **Operational backups and recovery:** explicitly deferred October 23. Provider configuration verification, recovery targets, independent encrypted backups, retention, monitoring and restore rehearsals remain future work. Existing autosave/history/downloads remain available; no managed backup coverage or restoration guarantee has been established by this task. See [recorded requirements](testing-readiness-followups.md#backups-and-recovery).
- **Participant introduction and worked example:** explicitly deferred by the owner. Optional first-session guidance, meaningful-node guidance and a worked exchange using the current interaction modes or an example from the presentation are not active work.
- **Change-context discoverability follow-up:** explicitly deferred by the owner. The proposed review/improvement of how people recover earlier wording and the discussion behind a change is not active work. Existing histories, source snapshots and changed-source warnings remain supported.
- Manual dragging/rearranging, automatic merging of source records, multiple pinned windows, arbitrary reasoning links and richer disagreement-resolution tools remain deferred. The narrow [standstill proposal and confirmation workflow](argument-standstill-plan.md) is implemented; broader verdicts and resolution remain deferred. The approved [visual agreement grouping](agreement-overview-plan.md) is a separate display change that preserves both source records.

## Earlier priorities — September 22, 2026 (UTC)

The five issues from the [latest review](review-and-next-steps-2026-09-19.md) are fixed. Conversations now group each disagreement point with separately attributed assessments and next steps. Comparisons includes a searchable shared-map browser, ordered by map name. Automated two-account workflows cover the exchange; owner usability acceptance remains the next product check. Compass axis wording remains a product decision.

The core Argument workflow from the [weekly plan](next-week-plan-2026-09-21.md) is implemented: reasons and supporting reasons, separate challenges to statements and reasoning connections, responses, attributed outcomes, references and pinned definitions, all within one shared Comparison. Read [the current workflow](current-argument-workflow.md) and [deployment status](deployment-status.md) for release evidence.

The [next-features plan](next-features-plan.md) is implemented: personal follow-up folds, on-map search and bounded navigation for long chains, recipient-controlled adoption with optional counterpart links and exact definition imports, plus one aggregate verification runner and a manual CI workflow. [Deployment status](deployment-status.md) records the tested and live versions. The [design preview](design/argument-next-features.html) remains an illustrative mockup.

Next:

1. Complete the owner's [two-account walkthrough](user-testing-checklist.md), including points/outcomes as well as folding/search and adoption. Gather concrete issues with readability, target identity, source review and controls before adding categories or more panels.
2. Synchronize the reviewed source to GitHub and run the prepared **Release checks** workflow on that exact revision. The local clean install/verification and hosted CI are distinct; keep automatic deployment disabled. Consider push/PR checks only after the hosted run passes.
3. Refine automatic placement for real conversations if the walkthrough reveals overlapping cards, hard-to-follow chains or excessive panning. Keep the agreed pause on manual dragging.
4. Revisit the [dependency disclosure/advisory follow-up](dependency-review.md) separately before another registry audit.

The current workflow preserves source maps, authorship, exact invoked definitions and contribution history. Acceptance does not automatically resolve a challenge or declare agreement by both people. Older proposal-based graphs remain available through **Earlier reasoning**.

Manual dragging/rearranging, the future pod model, automatic merging, multiple pinned windows and arbitrary reasoning links remain deferred. The original weekly estimates below and in the linked plan are planning history, not a promise that all stretch items have shipped.

## Historical navigation and earlier Argument design

The sections below record earlier design rationale. Shared questions, co-signing and proposals are not prerequisites for the current on-map workflow.

Updated September 10, 2026. The navigation and interaction pass below is now implemented; see [Library release](library-release.md) for delivered behavior, verification and remaining acceptance. The current live version is documented in [deployment status](deployment-status.md). The design rationale below records the transition from automatic map opening and separate Compare/Argument destinations to the Library and shared mode switch.

## What remains from the previous request

The initial Argument release is live, but the final acceptance work still needs the owner's hands-on walkthrough:

- Sign into two separate browser profiles or two PCs.
- Confirm that each account sees the same overall Comparison for a shared map pair.
- Add a Ground and Evidence from one account, then a Value and Rebuttal from the other.
- Switch between Compare and Argument, reopen the same proposal, and confirm authorship and history.
- Edit a reason that another person connected to; confirm the connection becomes **Needs review** and can be reviewed by its author.
- Reload only after the page reports that changes are saved.
- Judge whether the automatic reasoning layout, labels, arrows, and proposal-version language are understandable.

The Library release includes the Argument follow-up fixes: preserving the camera/frame, preventing a second form from discarding the first form's draft, and preventing background worldview clicks from silently choosing Argument endpoints. Application, account and two-session browser checks cover these behaviors.

The two-account browser walkthrough now passes against an isolated test store with the actual account projection and authorization policy. The owner's live walkthrough remains a product acceptance check.

The reusable checklist is [user-testing-checklist.md](user-testing-checklist.md). Do not use sign-in codes or private keys as test data, and download a backup before creating disposable test maps.

## Recommended information architecture

Make **Map Library** the authenticated landing area and the place where a person finds or starts work. It is a home for the objects that currently sit across several tabs:

```mermaid
flowchart TD
    L[Map Library] --> M[My maps]
    L --> C[Comparisons & arguments]
    L --> P[Pods]
    C --> S[Choose shared maps]
    L --> A[Create actions]
    C --> CV[Compare mode]
    C --> AV[Argument mode]
```

The main navigation should become:

| Main destination | Purpose | First screen |
| --- | --- | --- |
| **Map Library** | Find maps, comparisons, arguments and pods; create new work | Library cards and empty states |
| **Maps** | Edit a selected map | Map chooser or “Choose a map” empty state |
| **Compare & align** | Work on one map pair and one proposal | Compare mode, with Argument as a sibling mode |
| **Pods** | Inspect a pod or begin pod setup | Pod list or design state |

The account menu can contain backup, import, sign out and display-name settings. It should not compete with the work destinations.

### Library landing behavior

After sign-in, open **Map Library**, not the first map. A person must choose a map before the radial editor is shown. If there are no maps, show a clear **Create your first map** action and a short explanation of private versus shared visibility. If there are maps but none is selected, Maps shows a chooser rather than an arbitrary map.

The chooser should remember the last selected map for convenience only after the person has explicitly selected it. A direct link to a map, comparison, proposal or Argument still opens that specific object. A failed or unavailable link should return to Library with a useful message.

Library sections should show:

- **My maps**: private and shared maps owned by the signed-in person, with map type, last updated time and visibility.
- **Comparisons & arguments**: overall map pairs, latest proposal status, current agreement/review state, and whether an Argument has contributions.
- **Pods**: existing derived pods, with an explicit “derived from” label until the authored-versus-derived design is decided.

Shared maps should be available from the **Comparisons & arguments** area when choosing the two source maps, and from comparison detail when revisiting a pair. They do not need a top-level tab of their own. Recent shared sources can be surfaced as contextual cards in Map Library without becoming a separate destination.

New work belongs here as actions. **Create map** opens the map form. **Create comparison** opens a source picker for two accessible maps, then creates or opens their one overall Comparison. Argument is opened from a selected proposal, so it cannot lose its Compare context.

## Compare and Argument as one thing

Use **Compare & align** as the shared destination and put a compact mode switch directly below its context header:

```text
Compare & align       [ Map A  /  Map B ]   [Proposal 2 · Needs review]

                 [ Compare ]   [ Argument ]
```

Both modes should retain the same map pair, selected proposal, proposal version, source identities, camera position and relevant expanded branches. The header should always show:

- the two map names and owners;
- the selected proposal question and version;
- the current state: pending, agreed, differing, source review, or needs clarification;
- a link back to the Map Library.

In **Compare**, the overlaid maps remain the main canvas. Selecting two source nodes proposes a correspondence; the side panel records the question, answer relationship and clarification.

In **Argument**, the same source positions stay anchored in the canvas. Grounds, Evidence and Values appear as reasoning cards below or beside them, with directional Supports, Evidence for and Rebuts connections. The inspector changes to reasoning controls, while the shared context header remains unchanged.

The mode switch is a view change, not a new object. A person should not have to “open Argument” through a second top-level navigation route after choosing a proposal. Deep links can still include `view=argument` and a proposal version.

An empty Comparison has Compare selected and explains **Choose source nodes to propose a correspondence**. An empty Argument has Argument selected and explains **Select a recorded proposal before adding reasoning**. This avoids a blank canvas with no context.

## Cleaning up Explore & co-sign remnants

The current implementation has several names and pathways that should be consolidated:

| Current remnant | What it does now | Recommended destination |
| --- | --- | --- |
| `discover-mode` labeled **Explore & co-sign** | Acts as map catalog and contribution browser | Map Library |
| `discover-workspace` and `participation-ui.mjs` | Map search, source detail, co-sign/copy actions, contribution history | Library map detail and a **My contributions** filter |
| `explore-current` / `exploreNode()` | Leaves the current map and opens its source in Explore | Replace with **View in Library** or keep map detail in-place |
| `reference-stage` and “Maps to explore” | Displays a selected map for browsing | Library's selected-map detail |
| “Co-sign map”, “Co-sign section”, “Copy & adapt” | Valid contribution actions | Keep, but expose from a selected shared map or source node in Library and Compare |
| `acting-participant` / “Recording for” | Facilitator-era participant selector | Remove from account mode; retain only in the portable facilitator demo if still needed |
| “Pods from shared nodes” | Existing derived pod prototype | Keep as Pods, with its derived status visible |
| Historical docs and `review/Harmonious-cosign-prototype.html` | Records the earlier prototype | Keep as history; do not present it as the current product |

The cleanup should be staged. First rename visible labels and move the entry point. Then move the map detail and co-sign flows behind Library cards. Only after the new path is tested should the old discover IDs and `exploreNode()` adapter be removed. This avoids breaking saved links and the portable demo in one pass.

Co-signing is still useful. It should become a contribution action attached to a shared map/node, while comparisons and arguments remain the place for bilateral reasoning. A co-sign should not be a hidden prerequisite for seeing a map, creating a Comparison, or adding an Argument.

## Actions on the map itself

The plus affordance is a good fit for the most common action: adding a child. It should be a real button in the node footer, not a hover-only decoration:

```text
┌────────────────────────────┐
│ A node title               │
│ Short description          │
│ Position          [ + ]    │
└────────────────────────────┘
```

Clicking **+** opens the existing child form with the selected node already set as the parent. The button's accessible name should be **Add a child to “…”**. The node card itself continues to select the node for reading and editing; the footer action must stop propagation so it does not also open the inspector.

For the selected node, show a small adjacent action menu on desktop and an inline action row on narrow screens. Keep it short:

- **Edit wording**;
- **Add child**;
- **Connect existing node**;
- **Compare this position**;
- **Add to Argument** when a current proposal is open;
- **More** for delete and source-specific actions.

The menu is a convenience layer over existing panel controls. The inspector remains the full form and the reliable keyboard path. Every action must have a button or menu equivalent for keyboard, touch and screen readers. Other people's map cards should show Compare/co-sign/read actions, but not edit or delete.

Do not put every action permanently on every card. A visible plus for the common child action, selection state for the current node, and a compact menu for less frequent actions will keep the map readable. In Compare, source cards should offer selection and Compare/Argument context; map-edit actions belong to the owner's Maps view.

## Implementation sequence

1. **Acceptance and release hygiene** — complete the two-account walkthrough, include the current local Argument fixes in the next release, and keep the backup/reload guidance visible.
2. **Map Library shell** — add the landing view, object lists, empty states and create actions. No database migration is required if it reads the existing projected workspace.
3. **No automatic map** — make startup and Maps use an explicit selection state. Preserve direct-link opening and portable file behavior.
4. **Combine navigation** — replace separate Compare and Argument top-level buttons with Compare & align plus the Compare/Argument mode switch. Preserve the current direct route parameters for compatibility.
5. **Move contribution browsing** — relocate the current participation catalog and history into Library map detail; rename visible Explore labels; keep co-sign and copy semantics unchanged.
6. **Inline node actions** — add the footer plus button and selected-node menu, with keyboard and touch behavior covered by UI tests.
7. **Pods presentation** — place Pods in Library and keep the current derived prototype clearly labeled while the authored-versus-derived decision remains open.

Later work can add argument outcomes, richer elicitation, reversible display of agreed source nodes, graph layout improvements and pod authoring. Those should follow a round of user testing on this simpler structure.

## Code review findings

The current model and account boundary are sound for this pass: Argument nodes and edges are separate owned records, source maps are preserved, proposal versions are pinned, and application/account/PostgreSQL tests pass. The cleanup items are mainly navigation and state management:

- **High**: `WorkspaceController` initializes `activeMapId` to `workspace.maps[0]` and calls `loadMap()` during startup. This is the behavior that makes a map appear before selection. Replace it with an explicit `selectedMapId`/empty state.
- **High**: Compare and Argument are separate top-level controls even though Argument depends on a proposal. Combine their navigation while keeping separate mode state and routes.
- **Medium**: The legacy participation/catalog structure, map-library handoff, and facilitator “Recording for” surfaces still make parts of the account product read like the historical facilitator prototype. Move or relabel them as described above.
- **Medium**: `participation-ui.mjs` is now both a library and a contribution workflow. Splitting catalog/map-detail rendering from co-sign mutation logic will make the Map Library change safer.
- **Medium**: `account-ui.mjs` currently intercepts selection of another owner's map and sends it to `exploreNode()`/the discover surface. The Library should make shared-map access an explicit detail state instead of routing around the Maps editor.
- **Medium**: `WorkspaceController` owns map editing, comparison routing, library transition hooks and mode switching. Extracting a small library controller and a Compare & align controller will reduce cross-mode state bugs.
- **Low**: Keep legacy IDs such as `discover-workspace` and `exploreNode()` only through a temporary adapter while links and the portable demo are migrated. Remove them after route and export tests pass.
- **Low**: The local Argument follow-up fixes are not in the deployed Worker yet. Do not call the release fully accepted until those fixes and the visual walkthrough are complete.

## Decisions to keep explicit

- Map Library is the landing/home container; Maps is an editor reached after selecting a map.
- Compare & align is one destination with Compare and Argument modes.
- Co-signing remains a deliberate contribution action, but its browsing entry point moves into Library.
- Pods stay visible but are labeled as derived until the authored-versus-derived product decision is made.
- Agreement display may eventually offer a reversible merged card; it should not destructively merge either person's source node.
