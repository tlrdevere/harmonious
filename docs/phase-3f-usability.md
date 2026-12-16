# Phase 3F · Can people find their way back and tell who can read their work?

December 16, 2026 · `feature/phase-3-design-discovery` · app reviewed at `22f29b8` · [practice sessions](../scripts/review-phase-3f.mjs) at `bce1204`

**Historical review.** The observations and screenshots below describe the original build. See the [follow-up](phase-3f/follow-up.md) for the changes and the [field guide](phase-3f/field-guide.md) for current practice sessions.

**Keep Library first for the participant trial. Address accidental publishing first.** Pressing Enter in a new node’s title sent the reply and added the node to a shared map. A third fictional participant could read the new node. Only the two people in the comparison could read the discussion.

This review used scripted Chromium walkthroughs and inspection of the actual interface. We have evidence about what is visible, what is saved and who can retrieve it. We have no participant observations yet about where people look first or what they understand. [The field guide](phase-3f/field-guide.md) covers those questions. The app, permissions, database and live beta are unchanged.

## 1. Make publishing deliberate

**Reproduce with fictional data only.** Start a returning visit. In Comparisons, search for Maya. Open Conversations, select the question about Sundays, then choose Respond → Answer → Create a node in my map. Enter a fictional title and press Enter while the title has focus.

| Before pressing Enter | Immediately after |
| --- | --- |
| ![The title has focus. The form says Your shared map, but the full audience and Send button are below the viewport.](phase-3f/before-enter.png) | ![The answer has been sent with the new node attached to Robin’s map.](phase-3f/after-enter.png) |

At 390 × 844 the form identified the destination as a shared map. The explanation that everyone in the beta can read the new node began about 971 pixels down the viewport. In a separate three-account run, **Send response** began at 1,100 pixels. Neither appeared before the form submitted. We also reproduced implicit submission with a desktop keyboard in Outline and Canvas at 1,366 × 768.

**First correction to test.** Show both audiences beside the destination map, before the title field. For Robin’s reply, try “You and Maya can read this reply. Everyone in the beta can read the new node on Our neighborhood.” Label the action **Send reply and add shared node**. Enter in the title should leave the draft intact, with no write. Activating the button by keyboard or touch should create one reply and one node. Keep existing-node replies available without duplicating or publishing a node. Verify the recipient, original question and citation under all three accounts.

## 2. Describe the audience before it changes

Alice selected her private map and Bob’s shared map. She saved a question on Bob’s node. The [composer](phase-3f/private-request.png) correctly said Bob could not see it while the map was private. The [desktop header](phase-3f/private-badge.png) said **Shared conversation**. The [map settings](phase-3f/share.png) presented a change to **All beta participants** under **Rename map** and **Save name**.

| State of Alice’s map | Who could read Alice’s map? | Who could read the earlier question? |
| --- | --- | --- |
| Private, after creating the comparison and sending the request | Alice | Alice |
| Shared with beta participants | Alice, Bob and Casey | Alice and Bob |
| Made private again, after a fresh read | Alice | Alice |

Comparing did not change either map’s visibility. Sharing the map later gave Bob access to the existing request. Casey, the third participant, could read the shared map but could never retrieve that request. These checks cover current access. They say nothing about copies people have already made.

**Correction to test.** Use the same audience explanation in the composer, saved request and comparison. Show **Only you can read this comparison right now** when appropriate. Label settings and the confirmation action for the change being made. Before sharing, explain that other map owners may gain access to earlier messages in their comparisons. On an already shared map, [editing a questionnaire answer](phase-3f/shared-answer.png) should remind the owner that saving also publishes the revised note. A second account could read that change immediately on its next read.

## 3. Explain submission while the choice is still open

| One response, ready to submit | Information at the end of the form |
| --- | --- |
| ![The first response, Save draft and Submit questionnaire are visible.](phase-3f/submit.png) | ![The final explanation says skipped questions cannot be revisited on this map.](phase-3f/warning.png) |

At 390 × 844, the content area was 646 pixels high. Revealing the full warning took 3,935 pixels of scrolling with additional questions collapsed. Submitting one response was immediate. After reopening, the submitted answer remained editable and the skipped questions were unavailable on that map.

At 320 × 568 with a 24-pixel root font, only the top 24 pixels of each 56-pixel button were visible initially. With a desktop keyboard, reaching Save draft from the first rating took 25 forward Tabs. After saving from the Library, focus went to the page body.

**Correction to test.** Put the consequence beside Submit. For a partial submission, show the answered and skipped counts, the private result and a way to keep answering or save a draft. Let people finish with any number of answered questions above zero. Check the action row with larger text and real keyboards. Return focus to the saved map.

## 4. Find a map or a conversation

The returning scenario has two private map cards, one with a questionnaire draft. The positions below are the tops of the actual buttons in CSS pixels at initial load. They exclude browser chrome and keyboard overlays.

| Viewport | Explore maps | Recent comparison’s Conversations |
| --- | ---: | ---: |
| 320 × 568 | 916 | 1,238 |
| [360 × 800](phase-3f/small-home.png) | 804 | 1,126 |
| [390 × 844](phase-3f/home.png) | 779 | 1,075 |
| 390 × 844, 150% root text | 1,184 | 1,628 |
| 1,366 × 768 | 444 | 666 |

At 360 pixels wide the **Explore maps** heading was visible but the button required scrolling. With a longer private map title at 390 pixels, the button started at 830 pixels. The Library still fit horizontally. The **Comparisons** tab remained available at the top. Scrolling alone does not establish that a participant will miss either route.

- **Finding a person.** Searching the existing shared maps by owner distinguished two maps called *My worldview*. The two maps occupied one Compass point. Both could be selected, and an unplotted map stayed in List. The plotted button measured 24 × 24 pixels. Test it by touch alongside the text choices.
- **Remembering a message.** Searching Comparisons for the other participant found the older pair. Searching for “Sundays” there returned no match. Searching inside the pair’s Conversations found the question. Label the current search scope before considering a wider search.
- **Identifying the claim.** The [conversation list](phase-3f/question-list.png) separates Robin’s claim from Maya’s question. The [opened request](phase-3f/question.png) puts Maya’s name beside Robin’s claim. The response form then distinguishes them again. Keep the claim owner, question author and cited node’s owner distinct at every step. The stored response went to the correct question.
- **Keeping a place.** The app’s return control restored the map search and keyboard focus. Following a citation and returning restored the exact request and filtered conversation list. Returning to Comparisons cleared the owner search. From a shared reader in the practice session, browser Back landed on Map Library and lost the search. Verify native phone Back separately.
- **Pausing to read.** With no data changes, advancing Chromium’s clock through the 30-second account refresh moved focus from the returned map button to the document body. A second refresh [closed expanded Compass answers](phase-3f/after-refresh.png) that had been [open for reading](phase-3f/before-refresh.png). Preserve focus, expansion and scroll for content the reader can still access. Remove withdrawn details immediately.

**Decision.** Keep the [Library-first layout](phase-3e-navigation.md), current owner-name search, List and Compass. If participants repeatedly miss discovery, test a more visible Explore action alone. If they repeatedly struggle to find a past exchange, test a Conversations shortcut separately. Keep each exchange attached to its node or connection. Leave Pods in place and keep Ideas and broader profile discovery deferred.

## Evidence and remaining work

The review used disposable in-memory accounts, the development client and the project’s account API. The scripted passes covered touch-sized Outline, desktop Outline and Canvas, keyboard navigation and enlarged text. Draft resumption, cancelling edits, original claim links, reversed comparisons, access withdrawal, co-sign returns, Pods and citation returns also have focused browser coverage.

Preflight and nine browser suites passed at the review baseline — `auth-cleanup`, `questionnaire`, `mode-consistency`, `comparison-selection`, `conversation-overview`, `response-nodes`, `activity-integration`, `source-routing` and `outline`. These tests do not catch all the observations above. The independent Worker build and its account build test passed. The practice data and routes are absent from that build. The complete release suite was last run during Phase 3E.

Run the [participant tasks](phase-3f/field-guide.md) on iPhone Safari, Android Chrome and a desktop keyboard. Record actual first choices and mistakes separately from the scripted evidence. No live participant was contacted and no release was made.
