# Phase 2B · Building a worldview in Outline

December 15, 2026 · `feature/phase-2-mobile-conversations` · implementation `4af2503` and `e794143`

On the 21-card map from [Phase 2A](phase-2a-usability.md), opening a child draft moved the page 216 px. Previously it moved 5,493 px, leaving the parent several screens away. The parent title and new title field now appear together. **Cancel** restores the original button and scroll position. **Done** after adding a child takes you to its saved card.

| Adding an idea under “Buses arrive late” | Adding another idea under the same parent | Done after three additions |
| --- | --- | --- |
| ![The selected parent and empty child form fit together in Outline](phase-2b/draft.png) | ![After saving the first idea, a button offers to add another under Buses arrive late](phase-2b/saved.png) | ![The third child, Students miss the start of class, appears at the top with its parent path](phase-2b/done.png) |

## What changed

- Outline places the existing editor beside the selected card. It keeps the form mounted when the list redraws. Switching between Outline and Canvas still uses the same draft. Phone visits default to Outline and an explicit layout preference still applies.
- **Add another under…** names the parent and checks the current edit before starting a sibling. Each draft starts with an empty title and its own relationship choice. A reason link applies only to the child for which it was chosen. Facilitators still review each contribution separately.
- The editor shows the current save status. If an account save fails with a node open, **Retry save** uses the existing account save path. If a child draft is open, finish or cancel that draft first. Keep the page open until saving succeeds.
- **Parent**, **Go to frame**, **Open this branch** and **Back to all frames** keep navigation within Outline. A connection’s **Show in Outline** brings the destination into view without using Canvas’s collapsed state. A card can stay visible outside the current search so that changing a title does not strand the editor.
- The map picker and shared-map controls wrap on small screens. Shared sources and derived pods retain their existing access rules. The changes require no database, Worker or conversation changes.

## Checks with fictional data

We centered the same parent on a 390 × 844 screen and measured the change in vertical scroll position after choosing **Add child node**. The page moves far enough to align the selected card and editor. The starting card height varies with its controls.

| Cards shown | Phase 2A | Phase 2B | Distance from starting position after Cancel |
| ---: | ---: | ---: | ---: |
| 6 | 1,817 px | 266 px | 0 px |
| 21 | 5,493 px | 216 px | 0 px |
| 120 | 27,573 px | 266 px | 0 px |

The 21-card check also restored the starting position at 320, 700, 701, 768, 1,024 and 1,440 px wide. In a separate 201-node map, **Go to frame** reached Goal State and its 66 children beyond the initial 120 cards. The title field stayed in view even with browser scroll anchoring disabled.

On 320 × 640 and 768 × 1,024 screens, we added three successive levels below an eight-level branch. All six nodes kept the right parent and their full 1,810-character details. Refreshing returned to the last added node in reading mode. Search counted only matches, even when a different selected card stayed visible.

All 47 width checks across 320–768 px fit the layout viewport. They covered blank and populated maps, shared sources, derived pods and long labels. On the 390 px screen the map picker grew from 23 to 366 px wide.

The [browser regression test](../tests/outline-browser.test.mjs) uses the account API and a disposable in-memory store. It checks cancellation, a declined discard, draft and cursor preservation, three siblings, validation, a failed save and retry, navigation, frame paging and source permissions. A separate delayed-save walkthrough kept a fifth draft intact while four earlier children saved. None of these checks used participant data.

All 97 local release checks passed. The standalone questionnaire demo also passed a separate check of map editing, sibling cancellation, file-save guidance and its two sample compass points. After the reload fix, we rechecked Activity links, map editing and facilitator permissions.

The browser results come from Chromium. A shortened viewport approximated reduced space. Follow the [testing checklist](user-testing-checklist.md) for on-screen keyboards on iOS and Android, native pickers, enlarged text and Safari. The live beta has not changed.
