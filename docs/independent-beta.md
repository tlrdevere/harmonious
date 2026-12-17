# Harmonious: independent account beta

Public signup is deployed at https://projectharmonious.app with Resend email delivery. The owner reported a successful account walkthrough on the new domain. Turnstile and Supabase CAPTCHA are disabled at the owner's request. See [deployment-status.md](deployment-status.md) for release and verification evidence.

## What this build does

The existing radial map editor, shared comparison canvas, reference maps, co-signs, and pods run on a standard Cloudflare Worker. Supabase provides managed email-code authentication and PostgreSQL storage. Testers do not need ChatGPT accounts.

Normal accounts use **Sign in → email → emailed code**. **Create account** additionally collects the initial display name. Returning sign-in never creates a new identity; saved names change only through the account menu. Organizer-issued test accounts retain their separate username/password flow. See [sign-in behavior](auth-cleanup-plan.md).

The account header's **Activity** inbox tracks new published interactions from other participants, independently of workspace refresh. It can refresh while someone writes, and exact-target opening preserves unfinished edits. It includes read/unread controls and per-comparison muting; current access governs both content and counts. Notifications begin at Worker 72 rollout. See [Activity behavior](notifications-plan.md).

Each verified email address gets one authenticated identity, a display name, and an initially private worldview with three frames. The same identity opens the same saved maps after signing out or using another device. Display names are visible within the beta; email addresses are not included in shared workspace responses.

Map settings let the owner choose **Only me** or **All beta participants**. Reference maps are also private until explicitly shared. Only owners edit their maps. Participants may copy or co-sign visible nodes; they can edit their own adopted copies. Co-signs on shared source maps disclose the person's display name and selected wording, without exposing the person's private destination map. Comparisons between shared maps are joint records: both map owners see the same correspondence and can save separate judgments, notes, and history. A comparison involving a private source remains visible only to the participant who recorded it until both sources are shared. There is no shared editing of a single personal map in this release.

Valid node form edits save after a short pause. Map changes, recorded comparisons, co-signs and withdrawals also save automatically. Unrecorded comparison drafts still need **Record comparison**; incomplete node/connection forms stay on the page and trigger the existing leave warning. A save failure retains local work, shows a message, and offers retry and backup. Another person's activity refreshes about every 30 seconds when the local page has no pending edits or open dialog. **Refresh maps** requests it immediately.

Changing a shared map back to private removes its current contents from other people's views. Copies and endorsement snapshots remain theirs. For earlier proposal-based records, the comparison recorder retains their historical comparison; the other participant sees that record only while both sources remain visible to them. Private unpublished wording versions are redacted from other people's responses, even when a later version is shared. An unavailable comparison source has a placeholder with its previously recorded comparison snapshot preserved for its recorder. Symmetric historical access needs an explicit sharing model; see [Argument readiness](argument-readiness.md).

## Services and configuration

Overall Comparisons and later conversation/definition migrations are already applied. [Deployment status](deployment-status.md) is the authoritative migration and Worker-version record; apply only missing migrations in timestamp order. [Overall Comparisons](overall-comparisons.md) retains the original rollout rationale.

Use the project owner’s [Harmonious GitHub repository](https://github.com/tlrdevere/harmonious), approved for public source publication. GitHub and Supabase are connected. Cloudflare can connect to this repository for builds. The original Sites checkout retains its deployment manifest and resources for rollback; this independent checkout does not carry that Site identity.

1. Create/select a Supabase project, then apply `supabase/migrations/20260908233252_harmonious_accounts.sql` once and apply later migrations in timestamp order, including `20260910043435_allow_shared_comparison_judgments.sql`. Apply migrations through the connected project or the Supabase SQL editor. The migrations create the account record store, atomic save RPC, access restrictions, and shared-comparison judgment access. They do not modify existing Sites/D1 data.
2. Configure an SMTP provider in Supabase Auth so sign-in emails can reach actual testers. The default Supabase sender is limited to project-team email addresses. New free-plan projects also require custom SMTP before changing Auth email templates, following [Supabase’s June 2026 change](https://supabase.com/changelog/46599-changes-to-email-template-customisation-on-free-tier). Verify both **Confirm signup** for new members and **Magic Link** for returning members. Each should display the code as in `supabase/templates/magic-link.html`. Set the Auth Site URL to the intended Harmonious origin. Keep email rate limits enabled.
3. Install locked dependencies with `npm ci --no-audit --no-fund`, then follow [release checks](release-checks.md) to run `node scripts/verify.mjs`. This includes browser, portable, database, production-build and asset checks. The output is `build/cloudflare/worker.mjs`.
4. In Cloudflare, create/select the Worker named by `wrangler.jsonc` and connect the repository. The build command is `npm run build`, and the deployment command is `npm run deploy`. Set the runtime values below as Worker secrets. Use a dedicated preview Worker/project if production accounts already exist.
5. Publish the preview and run the acceptance flow below. Publish a second change to confirm the ongoing edit/deploy path before moving testers over. Keep the previous Sites app available until that handoff succeeds.

| Worker runtime value | Purpose |
| --- | --- |
| `APP_ORIGIN` | Exact HTTPS origin, without a trailing slash, of this deployment. Requests and session cookies are tied to this origin. |
| `SUPABASE_URL` | Exact HTTPS project origin, without a trailing slash. |
| `SUPABASE_PUBLISHABLE_KEY` | Project publishable key used by the Worker for Auth requests. |
| `SUPABASE_SECRET_KEY` | Server-only `sb_secret_…` key used for the database RPCs. Never put it in frontend code, a repository, or a chat message. |
| `SIGNUP_MODE` | `public` allows any confirmed email address; omitted or `invite` requires the invitation list. Unknown modes disable sign-in. |
| `BETA_INVITE_EMAILS` | Optional in public mode. In invite mode, a comma/newline list of permitted emails; an empty list disables sign-in and every authenticated request rechecks membership. |

This release requests email codes without a CAPTCHA token. Keep Supabase CAPTCHA disabled to match that flow, and retain native email and verification rate limits. The repository retains an unused challenge component from the earlier setup; setting old Turnstile environment values alone does not enable bot protection. Reintroducing it would require a coordinated client, Worker and Supabase change.

For CLI deployment, configure secrets with `wrangler secret put NAME`, entering values through its secure prompt. Do not embed values in command arguments. Cloudflare's secret dashboard is also suitable. `.dev.vars.example` documents local development values; `.dev.vars` is ignored by Git. No live secrets are included in the source or generated Worker.

The Auth flow uses Supabase's OTP, verify, user and refresh endpoints. Access and refresh tokens are kept in Secure, HttpOnly, SameSite cookies, with host-only names in HTTPS deployments. Application scripts cannot read them. Writes require the exact same-origin header and JSON content type. The Worker checks the authenticated identity and permissions before calling the database. The database denies direct anonymous/authenticated table and RPC access; only the server service role may execute these functions. The RPCs run with the caller’s existing privileges (`SECURITY INVOKER`), with explicit grants for the two application tables and the account-ID existence check. Do not replace that boundary with a browser-side service key.

## Connect Cloudflare directly to GitHub

**Historical setup only.** For the existing beta use the [owner-run release workflow](cloud-deployment.md). Check for a direct production trigger before merging to `main`. Automatic deployment would bypass the [database and safety checks](phase-4-release-readiness.md).

The ChatGPT Cloudflare plugin is optional. Cloudflare's own GitHub integration can deploy this repository and publish subsequent changes pushed to `main`.

In the [Cloudflare dashboard](https://dash.cloudflare.com/), open **Workers & Pages → Create application → Import a repository**, connect GitHub, and select `tlrdevere/harmonious`. Use:

| Build setting | Value |
| --- | --- |
| Worker name | `harmonious-beta` (must match `wrangler.jsonc`) |
| Production branch | `main` |
| Root directory | Repository root (leave the default) |
| Build command | `npm run build` |
| Deploy command | `npm run deploy` |

Set the build command explicitly: Workers Builds does not use the custom build command from `wrangler.jsonc`. The repository's `.node-version` selects Node.js 22.

Configure the runtime values listed above under the Worker's **Settings → Variables & Secrets**. Build variables are separate and do not provide runtime configuration. The prepared Supabase project URL is `https://hpjsieqbpnazpnjtyzdv.supabase.co`. For the beta, use `https://projectharmonious.app` for `APP_ORIGIN` and the Supabase Auth Site URL.

A successful first deployment establishes hosting; sign-in still requires the runtime configuration and Supabase email setup above. Complete the acceptance checks before inviting testers.

See [Cloudflare's GitHub deployment guide](https://developers.cloudflare.com/workers/ci-cd/builds/) and [build configuration reference](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).

## Storage and migration behavior

Maps, wording histories, co-sign records, comparisons, and profiles have independent stored revisions and owners. A save sends only changed records the participant can edit. PostgreSQL commits a batch atomically. An ownership or revision failure rolls back the entire batch. A short generation lock ensures the source wording validated for a co-sign cannot change during that commit. On the development branch, [Phase 1D](simultaneous-saves.md) allows independent edits to proceed after another commit. A competing edit to the same map still requires review, and the tab keeps the participant’s work available for download.

[Worker 73](deployment-status.md) reads an installation-wide snapshot and has installation-wide limits of 100 maps and 500 participants. The development branch removes the [map limit](map-capacity.md) and [participant limit](scalability-assessment.md). [Phase 1C](selective-loading.md) scopes reads to each participant and counts 15,000 wording identities per origin map and 10,000 co-signs per signer. Each map can contain up to 2,000 nodes. The Worker still checks ownership and visibility before responding.

**Import maps** accepts previous workspace JSON and creates private copies owned by the signed-in user, with new map and wording identities. It does not impersonate the earlier participant names or convert facilitator-recorded endorsements into authenticated co-signs. The original file retains its earlier comparison history and endorsements; keep that backup. A later explicit migration can assign original records to verified users after they confirm ownership.

## Acceptance checks before inviting testers

- Sign in with two different email addresses without an invitation list. Verify real code delivery, sign-out, and access again from a fresh browser session/device.
- Each person starts with their own private three-frame map. Confirm neither can read or write the other's private map, including through API requests.
- One person shares a map; both co-sign one node. Both should see two unique people in the shared node's membership, while adopted personal maps remain private.
- Edit maps in both accounts and confirm both saves persist. Edit the same map in two sessions and confirm an older save is rejected without losing the page's unsaved work.
- Make a shared source private again. Confirm current private wording disappears, while the other person's copied nodes and recorded comparison snapshots remain.
- Publish a second preview update and confirm the same accounts and data survive it.

The automated suites cover the permission/projection rules, Auth/session protocol with mocked provider responses, two-account behavior against real embedded PostgreSQL, rollback, revisions, and build assets. They do not establish real provider delivery, a live Cloudflare deployment, or visual/browser interaction quality. Those remain acceptance work once service access is connected.

References: [Supabase email OTP](https://supabase.com/docs/guides/auth/auth-email-passwordless), [SMTP configuration](https://supabase.com/docs/guides/auth/auth-smtp), [Supabase session behavior](https://supabase.com/docs/guides/auth/sessions), [Cloudflare builds](https://developers.cloudflare.com/workers/ci-cd/builds/).
