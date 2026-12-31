# Harmonious

Harmonious maps, compares, and helps people reconcile worldviews. This repository contains the public framework and the working software prototype.

See [product vision and decisions](docs/product-vision-and-decisions.md) for a worked example, the reasoning behind the interface and open design questions.

## Software prototype

The application includes:

- Canvas and Outline views of three frames, **Status Quo**, **Transformative Action**, and **Goal State**. Branches expand and collapse while the layout makes space for them.
- An optional [worldview questionnaire](docs/questionnaire-pilot.md) creates editable first-tier nodes, including a Philosophy section. Owners can share completed maps and their eligible political compass points.
- Two maps on one comparison canvas, with immediate agreement/disagreement, counterpart requests, inquiries, arguments on nodes and edges, and author definitions/standards. Missing counterparts have reserved display spots and a direct create-or-choose flow. Earlier question/answer judgments and their source snapshots remain accessible.
- Personal and authored reference maps, explicit co-signs, wording history, and pod memberships derived from those co-signs.
- An independent Cloudflare Worker build with Supabase email-code accounts, PostgreSQL persistence, private/shared maps, ownership checks, and automatic saving.

Open the [live beta](https://projectharmonious.app/) to sign in. See [deployment status](docs/deployment-status.md), [the current work plan](docs/next-work-plan.md) and [the testing checklist](docs/user-testing-checklist.md) for current behavior and upcoming work.

Public source code does not make participant data public. Account records belong in the configured database; credentials and workspace exports must not be committed to this repository.

## Development

Run commands from the repository root with **Node.js 24**, npm and **Python 3**. The release checks use disposable accounts and databases. Leave production credentials out of development environments.

### Codex Cloud

Choose **Work in → Cloud → Harmonious** for the prepared private workspace. To recreate it, select `tlrdevere/harmonious` on `main`, Node 24 and Python 3. On cloud machines with preinstalled Chromium and restricted access to local files, save these non-secret settings in the environment and run the setup from the checkout.

```sh
export PLAYWRIGHT_BROWSERS_PATH=0 HARMONIOUS_BROWSER=chromium
export HARMONIOUS_PREVIEW_TRANSPORT=http WRANGLER_SEND_METRICS=false
export XDG_CONFIG_HOME="$PWD/.wrangler/config"
bash scripts/setup-cloud.sh --system-chromium
```

The setup installs locked packages, checks the runtimes and builds the sample previews. The cloud browser reads each standalone example over loopback. GitHub Actions uses `bash scripts/setup-cloud.sh` without flags to install Playwright's pinned Chromium and Linux dependencies, then tests opening the files directly. Review the setup result, save and publish the environment for your account. See [Cloud environments](https://learn.chatgpt.com/docs/environments/cloud-environments).

Reopen a cloud chat to continue with its working files. For a new chat, supply the GitHub branch or pull request and start with [AGENTS.md](AGENTS.md). Push changes you want to carry between workspaces.

### Other development machines

```sh
npm ci --include=dev --no-audit --no-fund
node node_modules/playwright/cli.js install chromium
node scripts/verify.mjs --preflight
```

Windows uses installed Edge by default and can skip the Chromium download. See [release checks](docs/release-checks.md) for runtime overrides. Run `npm run verify` for the complete application, account, browser, export and build checks. The Worker build alone is `npm run build`.

The frontend modules are in `dist/`, account APIs in `worker/`, and the database migration in `supabase/migrations/`. Generated build output is ignored. The Supabase project and Cloudflare Worker are configured separately from GitHub source visibility.

See [Backups and recovery](docs/recovery.md) for the fictional recovery drills, backup coverage, operator setup and remaining live recovery decisions.

The [security assessment](docs/security-assessment.md) documents access rules, the local verification evidence and the outstanding decisions before a release or a wider beta.

### Preview with fictional data

Open the [map](https://tlrdevere.github.io/harmonious/), [compass](https://tlrdevere.github.io/harmonious/index.html?view=compass#library=comparisons&browse=compass) or [discussion](https://tlrdevere.github.io/harmonious/discussion.html) on a phone or computer. These public examples use fictional data, have no account connection and reset on reload. Open another tab to keep unsaved edits when switching examples.

Every push to `main` runs [Preview](https://github.com/tlrdevere/harmonious/actions/workflows/preview.yml). To review an upcoming change, the owner can run **Preview** from `main` with a trusted branch name from this repository. The branch needs the Phase 0 scripts. This replaces the shared public preview after successful checks. Confirm the short commit at the top before testing. Run again with the branch field empty to restore `main`.

Pull requests run [release checks](docs/release-checks.md) without publishing. The owner can [release the beta separately](docs/cloud-deployment.md) from the tested `main` branch.

### Local preview

Run `python3 scripts/export-standalone.py` (or `python scripts/export-standalone.py` on Windows) and open `review/Harmonious-questionnaire.html`. Select **Start questionnaire** or **Map Library → Explore maps → Compass**. The preview includes two fictional maps. **Save workspace file** downloads a copy for later use. Sharing in file mode only changes the local preview.

For a browser inside a cloud workspace, serve the exported files on loopback with `python3 -m http.server 8000 --bind 127.0.0.1 --directory review` and open `http://127.0.0.1:8000/Harmonious-questionnaire.html` there.

### Signed-in test spaces

Sign in with the designated account and use **Space** to switch between **Harmonious**, **Civic Forum** and **Oak Street**. Harmonious keeps your existing personal maps. Each test space starts with 24 fictional members and an empty collection for your own maps. You can return to your drafts, maps and comparisons after signing out or changing devices.

- In Civic Forum, choose **Explore maps → Compass** to see the fictional members' positions. Their answers cover fair taxes, health care and money in politics. Oak Street covers local issues such as bus fares.
- Choose **Start questionnaire** for a private map of your own. Use **People to think with** to find differing views in this space. Priority marks guide suggestions until you reload or switch spaces.
- Try **Request a source** or **Ask about two views** on a shared idea. You can save a question and revisit it, but fictional members cannot sign in or reply. Sharing a map in a test space keeps it in that space. Invitations are disabled.

See the [database review](docs/post-roadmap/migration-review.md#signed-in-test-spaces) for the membership rules. No test member has an Auth account or a profile in the main workspace.

### Practice spaces

Open `/practice` on the beta site or choose **Practice spaces** in the account menu. This public test page works without signing in. Sam Rivera belongs to both Civic Forum and Oak Street. Each space has 24 other fictional members. Open **Activity** for a question from Elena about campaign donors. Switch **Space** to Oak Street for Maya’s question about bus fares. Return to Civic Forum to continue with Elena.

**View as** switches fictional members within the current space. Select Sam again to change spaces. Each switch keeps edits, conversations and Activity separate in this tab. **Reset demo** or an ordinary refresh clears both practice spaces. Use fictional material only. The demo has no access to live account APIs. Anyone using the tab can switch roles, so it cannot provide confidential client workspaces.

### Standalone exercises

Run `node scripts/build-fictional-spaces.mjs` to build two standalone exercises in `review/`. Open either file locally or use the loopback server above.

- `Harmonious-oak-street.html` covers local decisions such as bus fares and neighborhood budgets.
- `Harmonious-civic-forum.html` covers fair taxes, health care and money in politics. **Discussion questions** gives starting points for the existing U.S. pilot statements. The questions leave Compass scoring unchanged.

Each file contains its own 24 fictional members. Open **Activity**, respond to a question, then use **View as** to read the reply from the other side. Switching members requires temporary browser tab storage. **Reset demo** or an ordinary reload restores the original exercise.

Use fictional data only. Anyone with the file can switch to any member. The exercises simulate signed-in accounts locally and never connect to the beta. They do not test authentication or enforce privacy between real clients.

## Framework and design

- [Original framework and process design](docs/framework.md)
- [Co-signing and pod model](docs/endorsement-model.md)
- [Prototype development history](docs/prototype-history.md)
- [Public disclosure and prior-art notice](NOTICE.md)

The original framework text is preserved as the conceptual record. Map Library is the starting point; Compare and Argument are two modes of one Comparison. Existing co-sign-derived pods are a prototype; the future pod design remains undecided.

## License

New Harmonious code and changes use [CPAL 1.0](LICENSES/CPAL-1.0.txt). Earlier MIT releases retain their [MIT terms](LICENSES/MIT.txt). Documentation and framework materials use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [LICENSE.md](LICENSE.md) for the transition and the required [attribution](LICENSE.md#exhibit-b).
