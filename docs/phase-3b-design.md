# Phase 3B · Homepage and shared design

For the revised entrance, see the [public site and workspace checklist](user-testing-checklist.md#public-site-and-workspace--first-visit). The description below records the original design.

December 15, 2026 · `feature/phase-3-design-discovery` · implementation `b661e15` and `689bd87` · local development

The [Phase 3A homepage study](phase-3a-design.md) now leads into the account app. The original logo and **Think together. Act together.** appear above three separate lines. Each line describes one step from making a personal map to finding a change people can support. **How it works** introduces the three frames with expandable questions. The page uses no issue-specific artwork or sample participants.

## Starting and returning

| Arrival or choice | What happens |
| --- | --- |
| Signed out at the homepage | **Choose a questionnaire** and **Start from scratch** open account creation. Existing participants can switch to **Sign in**. The ordinary sign-in button goes directly to the email form, which also offers test-account access. |
| One eligible starter map | The selected path opens that private map. The questionnaire path opens the existing U.S. pilot. Opening and dismissing it leaves the map unchanged. |
| A map with work in it, multiple maps or no eligible starter | The app opens **Create a map** with the selected starting point. The participant can cancel before creating anything. |
| Direct link to an idea, comparison or other destination | Authentication comes first. The original link takes priority over a starting choice. The existing account permissions still determine what opens. |
| Ordinary sign-in or returning session without a link | The Map Library opens. **Explore maps** leads to shared maps and the compass. People can browse before answering any questionnaire. |
| Back to home or sign-out | Back drops the pending choice and clears the form. Sign-out clears the current workspace route and returns to the public entrance. |

The starting choice lasts only in the current page. The account service still creates the initial private map. The page uses the existing empty-map eligibility check. The change adds no storage fields, permissions, endpoints or account requirements. The account build hides workspace controls before JavaScript starts. A failed session request offers a retry. When configured, the sign-in security check loads with the form.

## Design and packaging

- `dist/design.css` defines shared color, typography, focus and navigation styles. `dist/home.css` and `dist/home-ui.mjs` provide the account entrance. The signed-in library, questionnaire, compass, Outline, comparison Outline, conversation list and Activity use the same palette.
- The original status, action and goal colors, node connections, map ownership, conversation sources and read state keep their meanings. Phones still default to Outline. Desktop Canvas keeps its existing geometry.
- DM Sans and Newsreader are bundled with their licenses. After changing a font or license under `docs/phase-3a/assets/`, run `node scripts/embed-fonts.mjs`. The Worker and self-contained files load embedded fonts locally. The file demos still open directly into their own workspaces.

## Verification

All 99 local release checks passed via `node scripts/verify.mjs` with Node 24, Python 3, Playwright and Chromium. The six additional standalone preview checks passed on the rebuilt examples at 390 and 1,366 pixels. Cloud served the self-contained files over loopback HTTP. Direct file opening and hosted verification were outside this run.

The [manual checklist](user-testing-checklist.md) covers the homepage, account form, starter map, shared links and narrow navigation. Local Chromium checks used fictional accounts. The homepage and form were checked at 25 widths from 320 to 1,600 pixels. With startup deliberately delayed, workspace controls stayed hidden and no anonymous request went to `/api/workspace`. The independent Worker loaded all three local font faces under its response policy. The development checks used a simulated challenge when one was required.

Physical iPhone Safari and Android checks and participant feedback remain open. Worker 73 remains live. No release, database change or backup activation is part of this work.

## Next decision

Phase 3C covers questionnaire selection and guidance before and after answering. Only the current U.S. pilot is available. Decide how to present the available choice and what the first explanation should promise about time, drafts, editing and sharing. Keep starting from scratch and browsing after sign-in available.
