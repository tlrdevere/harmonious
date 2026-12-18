# Designing and reviewing a questionnaire

[Download the offline editor](https://github.com/tlrdevere/harmonious/raw/6c14349d122e7fc72e4f62033a0c87d73d228e80/docs/phase-6/Harmonious-questionnaire-editor.html) · [Phase 6 results](phase-6-completion.md) · [Editor source](../scripts/questionnaire-editor/ui.mjs)

## Try it without an account

Open the downloaded HTML in a browser. If GitHub shows the [file contents](phase-6/Harmonious-questionnaire-editor.html), use **Download raw file**. This copy reflects the two questionnaires available on the development branch in Phase 6. The editor has no connection to accounts or participant maps.

![The editor offers a blank form, opening a proposal, and copy, revision and retirement actions for both versions.](phase-6/review-editor.png)

1. Choose **Copy** beside Local participation. Use a short ID such as `neighborhood-meetings`, add a title, a description and the name you want credited. Use fictional examples while exploring.
2. Try changing a statement from Status Quo to Goal State. Choose **Review proposal** and preview the questionnaire. Notice how the frame changes the question that the participant answers.
3. Try ratings and notes, skip one statement and view the trial outline. Return to the proposal to clear the trial. Only the proposed wording and rules go into a downloaded proposal.
4. Use **Download proposal** to save your work. Reloading or closing the editor clears unsaved work. **Open proposal** lets another person review or revise the file.

**Copy** starts a separate questionnaire. **Revise** proposes the next version of the same questionnaire. **Retire** proposes ending new starts on a particular version. None of those actions change the running app. Adding a new version leaves the previous version available until it is explicitly retired.

### Scoring decisions

Start with map-only statements. The editor supports up to 30 statements and requires at least one core statement. Each has a stable positive ID, a topic, wording, a frame and a choice of scoring direction. Repeated wording is allowed in different frames, where the prompt distinguishes the question. The five rating labels are fixed across these releases.

A scored questionnaire needs at least two statements on each axis. In a revision, change one scoring direction and try the same fictional ratings. The editor compares results when IDs, wording and frames still match. Changing a statement or frame requires a fresh interpretation. Every scored release gets its own key, and the participant app keeps the versions separate. A trial shows how the formula behaves. It cannot establish that the placement represents people accurately.

## Administrator review

Publication follows the app’s release process. **A proposal cannot publish itself.** The administrator reviews the content and signs the exact proposal using an Ed25519 private key kept outside the checkout. The displayed author is a credit supplied by the author. The signature authenticates the reviewer. Community roles can choose among approved versions but confer no authority to issue definitions.

The U.S. pilot and Local participation form the initial development catalog. A fingerprint protects those definitions from in-place edits. The [reviewer registry](../scripts/questionnaire-reviewers.json) and [signed history](../scripts/questionnaire-reviews.json) start empty. This keeps new approvals disabled until the site owner designates a reviewer. No real signing key was created during Phase 6.

### Before the first real approval

- The owner chooses a key custodian and a reviewer ID such as `site-admin`. Generate an Ed25519 signing key on a machine the custodian controls. Keep the private key outside the source tree and away from browser files, messages and logs. Use a restricted account and file permissions.
- In a separately reviewed repository change, map the reviewer ID to the PEM-encoded public key string in `scripts/questionnaire-reviewers.json`. Verify the fingerprint directly with the custodian. Protect changes to this file, the release scripts and the initial catalog with owner review. Anyone able to replace those checks in the release branch could replace the trust policy.
- Build a fresh editor with `node scripts/build-questionnaire-editor.mjs` from the approved checkout. Use `review/Harmonious-questionnaire-editor.html` for current work. An older editor can propose against an out-of-date catalog.

### Review, sign and prepare a release

From the repository root, place the proposal in the ignored `review/` folder. The reviewer should first open it in the current editor, examine the differences and preview the results. Confirm the author credit, intended audience, wording, labels, frame, contributions and what will remain available.

```sh
node scripts/review-questionnaire.mjs inspect review/proposal.json
```

Compare the printed catalog base and proposal fingerprint with **Verify the proposal** in the editor. Proceed only if both match and the exact change is approved. The command below uses a placeholder for the verified proposal fingerprint and a path to the private key on the custodian’s machine. It reads the key locally. The current signing tool expects a file readable by Node’s `createPrivateKey` without an interactive passphrase.

```sh
node scripts/review-questionnaire.mjs approve review/proposal.json "$APPROVED_FINGERPRINT" site-admin "$SIGNING_KEY_PATH" review/signed.json
node scripts/review-questionnaire.mjs apply review/signed.json
node scripts/review-questionnaire.mjs check
```

`apply` checks the signature, catalog base and review time again. It prepares a signed history entry, [catalog module](../dist/questionnaire-releases.mjs) and a new local SQL migration. Review all three together. The SQL keeps every issued version readable and lists separately which versions can start. Do not edit past approvals or replace existing migrations. A concurrent change makes the old proposal stale. Review the latest versions and create a fresh proposal.

Both the application build and standalone export check the signed history. An interrupted apply can leave temporary files or mismatched outputs. Stop before packaging, compare with the last verified commit and reconcile the affected files. Preserve unrelated edits. Run the [Phase 6 checks](phase-6-completion.md#repeat-the-checks), including an upgrade and fallback rehearsal, before considering any release. A change to which offerings are available also requires updating the corresponding walkthrough expectations.

Neither command deploys a Worker or runs SQL against a hosted service. Live migrations, deployment and any real collection of feedback remain separate decisions.
