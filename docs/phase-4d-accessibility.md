# Phase 4D · Accessibility

December 16, 2026 · Local work on `feature/phase-4-public-readiness` at `47ec1f2`, following Phase 4C at `a88cdd7`. No beta deployment, changes to account permissions or database migrations.

## What to try

| Task | What should happen |
| --- | --- |
| Sign in or correct a code | The field keeps its name as the resend timer changes. A failed attempt puts focus back where the person can act on the error. |
| Choose a map | **Skip to main content** moves past the navigation without changing the address. Search announces the number of matches. The owner distinguishes shared maps with identical titles. |
| Build a map in Outline | The child editor identifies its parent. Reading a longer branch, loading more items and returning after a refresh keep the relevant controls within reach. |
| Open Activity and reply to a question | Entries on the same node identify the sender. Refresh preserves the current action. Escape leaves the reference search without losing the draft. Leaving the conversation returns to the relevant node or connection. |
| Finish a skipped question | The question number, wording and rating are available to assistive technology. **Skip to save options** avoids tabbing through every question. Saving a late answer returns to that result. |
| Change sharing or preview a report | At large text sizes on short screens, the heading leaves room to reach confirmation and cancellation. Check the audience before continuing. |
| Use desktop Canvas | Tab brings an offscreen node into view. Enter or Space opens its actions. Escape closes the top layer and returns focus. Use Outline and node conversations on phones. |

## Repeat the local checks

Use the [development setup](../README.md#development). Run `node scripts/review-phase-3f.mjs` and open the loopback address it prints on the same computer. Choose **Returning visit** to practice as Robin with fictional maps, two inquiries on one node and a questionnaire. Stop the process to clear the sessions. This practice server omits real email delivery and Safety. Use the automated fixtures for those flows until an [isolated staging installation](phase-4-staging.md) is approved and available.

Run the [cross-screen keyboard test](../tests/accessibility-browser.test.mjs) alone with the first command or run the complete [release checks](release-checks.md) with the second.

```sh
HARMONIOUS_PLAYWRIGHT="$PWD/node_modules/playwright/index.mjs" node tests/accessibility-browser.test.mjs
node scripts/verify.mjs
```

The browser tests check accessible names and descriptions in Chromium, keyboard focus, enlarged text, forced colors and narrow layouts including 320 × 430 pixels. Other tests cover [delayed Activity refreshes](../tests/activity-browser.test.mjs), [Outline](../tests/outline-browser.test.mjs), [conversations](../tests/conversation-overview-browser.test.mjs), [questionnaires](../tests/questionnaire-browser.test.mjs), [Safety](../tests/member-safety-browser.test.mjs) and [desktop Canvas](../tests/map-grammar-browser.test.mjs).

## Verification and remaining work

All 115 local release checks passed during development. After the last interface edits, the focused accessibility, Activity, account keyboard and authentication tests passed again. All six Chromium preview checks passed at 390 and 1366 pixels.

In a separate local check, the Linux accessibility interface (AT-SPI) could activate controls and identify map owners, parents, senders, questions and focus changes. An axe-core 4.11.1 spot check found no automated violations in 14 workspace views and eight account entry states. These checks used temporary tools and fictional records. They establish neither spoken output nor WCAG conformance.

The [device walkthrough](user-testing-checklist.md#phase-4d--accessibility-walkthrough) is still open. Try iPhone Safari with VoiceOver, Android Chrome with TalkBack and a desktop screen reader. Listen for the names, confirm that the on-screen keyboard leaves actions reachable, and record any loss of position. Chromium resizing cannot establish those results. WebKit was unavailable in the development environment. Use fictional accounts and test inboxes for the staging sessions.
