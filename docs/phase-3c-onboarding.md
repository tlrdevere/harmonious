# Phase 3C · Choosing a questionnaire and reaching a first map

For the revised entrance, see the [public site and workspace checklist](user-testing-checklist.md#public-site-and-workspace--first-visit). The description below records the original design.

December 15, 2026 · `feature/phase-3-design-discovery` · implementation `07ec17a`

## First visit

The [homepage](phase-3b-design.md) keeps **Choose a questionnaire** prominent. Visitors can preview a real statement and the rating scale before entering account details. The preview accepts no answers. The [U.S. pilot](questionnaire-pilot.md) is the only available questionnaire. Its 12 core and 18 additional statements describe the workload. There is no estimate in minutes because participant timing data is unavailable.

Selecting the pilot carries its version through account creation or sign-in in memory. **Start from scratch** stays available on the homepage and in the chooser. After sign-in, **Explore maps** opens the shared maps the participant can access. Neither path requires a questionnaire.

## Returning to work

| Situation | Where the person goes |
| --- | --- |
| A link to an existing map, node or comparison | The requested destination, subject to the normal access checks. |
| Ordinary sign-in or a returning session | The Map Library. **My maps** recommends the questionnaire for someone with no maps or one eligible empty map. A saved draft has its own **Resume questionnaire** action. |
| Pilot selected before sign-in, one matching draft | The saved questionnaire opens on its original map, even if the owner has other finished maps. |
| Pilot selected before sign-in, several matching drafts | The owner chooses by map name, answer count and last update, or starts on a new map. No answer text appears in the list. |
| Either starting path with one eligible empty private map | The app reuses the map. Opening and dismissing the questionnaire leaves it unchanged. |
| No matching draft or eligible single starter | **Create a map** opens with the chosen starting point. The participant can cancel before creating a map. |

Creating a named questionnaire map starts a private draft. The existing map creation dialog and the **Start questionnaire** action on an empty private map remain available. Facilitators cannot start or resume a questionnaire for someone else.

## While answering and after submission

The count separates core and optional responses. A rating, including a neutral rating, or a written note counts once per statement. A whitespace-only note with no rating counts as skipped. **Save draft** preserves partial work. Skipped statements do not become nodes at submission. Since the [Phase 3F follow-up](questionnaire-pilot.md#try-it), the owner can add them later from **Questionnaire results** on that map.

Submitting requires at least one response. The owner can go straight from results to **View my map**, or **Open Philosophy** when applicable. If the only answers are philosophical, that section comes first. The owner can change submitted answers and edit the map. Scoring, consent and access rules are unchanged. An estimated compass position still requires enough ratings on both axes.

A first submission is private. Sharing is a separate action covering the map, ratings, notes and any eligible compass point. A reader viewing another person's shared results does not see the owner's completion or sharing controls. In a standalone demo, saving or submitting downloads a workspace file. Anyone with the file can read its contents.

## Verification

All 99 local release checks passed with `node scripts/verify.mjs` using Node 24, Python 3, Playwright and Chromium. Browser checks used fictional accounts and disposable data. Worker 73 remains live. The implementation requires no migration or change to the account API.

- The authentication walkthrough covered the read-only preview, both starter choices, draft resumption, selecting between saved maps and returning to a shared link. It checked that previewing made no workspace request and that opening a starter or resuming a draft made no map changes.
- The two-account questionnaire walkthrough covered neutral ratings, written responses without ratings, skips, manual drafts, private submission, the owner's next steps, shared read-only views, retraction and scoring. It checked the first statement at 320 × 568 and inline validation in landscape at 568 × 320.
- The chooser, preview, Library and intake were checked at 19 browser widths from 320 to 1,500 pixels. A keyboard walkthrough at four sizes used a 22-pixel root font and checked focus, scrolling, preview expansion and dismissal.
- All six standalone preview checks passed at 390 and 1,366 pixels. The draft and submission downloads were exercised separately. Cloud served the self-contained files over loopback HTTP. Direct file opening, physical devices and hosted checks remain unverified.

## Review

Use the [phone and keyboard checklist](user-testing-checklist.md) with disposable accounts. The next product decision is how people should find an idea or a person after they have a first map, including what information may appear in discovery. Additional questionnaires, public profiles and changes to sharing remain separate decisions.
