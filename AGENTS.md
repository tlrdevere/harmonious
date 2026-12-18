# Working on Harmonious

Start at the repository root. Check `git status -sb` and the task's branch before editing. Read the latest sections of [deployment status](docs/deployment-status.md) and the [work plan](docs/next-work-plan.md) for the current release, open decisions and deferred features. Continue from the branch or pull request named in the task. Keep the Status Quo timeline experiment on `feature/status-quo-subframes` separate until the owner requests integration.

For the reasoning behind interaction choices and ideas still under discussion, consult [product vision and decisions](docs/product-vision-and-decisions.md) as needed.

## Current release priority

The owner is testing on the live beta at `projectharmonious.app`. Get the reviewed build onto that site, then continue developing, testing and deploying features in small releases. Follow the [live testing plan](docs/next-work-plan.md#live-testing-priority). Keep wider public launch preparation on a separate track. Backups are deferred for this testing release. Obtain the owner's approval for live database changes, deployments, backup activation and spending.

## Project boundaries

- Edit the client source in `dist/` and the account API in `worker/`. Preserve the existing technology stack. The Cloudflare build lists client files in `scripts/client-assets.mjs`. The file-mode demo bundles them via `scripts/export-standalone.py`. Update both when adding shared modules or styles.
- Preserve ownership, visibility and access checks in the Worker. Check both Canvas and Outline for interaction changes. Use [the testing checklist](docs/user-testing-checklist.md) and the [interaction grammar](docs/interaction-grammar-v4.md) for behavior.
- Use fictional data and disposable test accounts. Keep credentials, participant data and workspace exports out of Git. Leave `build/` and `review/` ignored. Keep live migrations and releases separate from development work.

## Run and verify

Use Node 24 and Python 3. Reuse installed dependencies. For a fresh workspace, follow [development](README.md#development). The private Codex Cloud environment uses system Chromium and `HARMONIOUS_PREVIEW_TRANSPORT=http`. GitHub Actions and desktop verification keep direct file coverage.

- Check the prepared environment with `node scripts/verify.mjs --preflight`.
- Rebuild the standalone demos with `python3 scripts/export-standalone.py` after UI changes. Open `review/Harmonious-questionnaire.html` for the sample map and compass. The two-account test in `tests/questionnaire-browser.test.mjs` uses the Worker API with an in-memory store.
- Run focused tests while editing. Register new application and account test scripts in `package.json`. The release runner discovers new `tests/*-browser.test.mjs` files automatically.
- Run `node scripts/verify.mjs` for the complete [release checks](docs/release-checks.md). Report what passed and any remaining failures. Verification uses disposable fixtures and requires no production secrets.

When handing work to another device, save the branch and commit, what changed, verification results and the next open decision in the pull request or project notes. A fresh checkout only has files published to Git.
