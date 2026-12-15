# Phase 2D · Finding a conversation and following a reference

December 15, 2026 · `feature/phase-2-mobile-conversations` · implementation `486aa0f`

In the [Phase 2A walkthrough](phase-2a-usability.md), a person returning in Compare could see an empty list even with several questions and disputes waiting. **Conversations** now opens all accessible exchanges in the selected comparison, grouped under the original worldview node or connection. You can also select the conversation count on an Outline card to start with that one subject.

## Find an answer

Alice and Bob both have a node called “Give morning buses priority at crossings.” Look for Bob’s name, his City transit map and the branch. Alice’s question and dispute sit together on Bob’s node. Her own node has a separate conversation. A reference to “Buses wait through two green lights” in Bob’s answer stays with Alice’s question.

| Conversations opened from Compare | Finding Bob’s answer by searching for “queue” |
| --- | --- |
| ![Alice’s question and dispute share the heading for Bob’s claim. Alice’s identically titled node has a separate heading.](phase-2d/conversations.png) | ![The Inquiry filter and search show the question and the matching answer](phase-2d/search.png) |

The overview shows 20 conversations at a time, with recent activity first. Search covers the whole comparison, including eligible citations and replies beyond the first page. Opening a result takes you to its own workflow. The existing **Find** tool and map badges keep their narrower scope.

Responses count inside their conversation. Tap the reply preview to open the latest or matching reply, or open the original message to see the full list. **Withdrawn interactions** separates past conversations from active ones. A withdrawn reply stays with its parent.

## Visit the evidence and return

Choose **Show referenced node** on Bob’s answer. On the shared map, check the title, owner and branch. Choose **Back to conversation** to return to that answer. **Back to conversations** restores the filtered results and focus during the same visit.

| The cited node in the shared map | Back on the exact answer |
| --- | --- |
| ![Shared node Buses wait through two green lights with a Back to conversation button](phase-2d/citation.png) | ![The original node, Alice’s question, Bob’s answer and the citation are together with a link back to the search](phase-2d/returned.png) |

The source URL contains the map and node IDs and layout. The browser keeps the return destination separately. Reloading an account citation in the same history entry preserves the way back to the message. A copied source URL carries no conversation link. The search and mode filter stay in page memory and reset on reload.

## What was checked

All 99 local release checks passed with Node 24, Python 3 and Chromium. The final checks built the Worker locally and verified its routes, client modules and account gate.

- The [overview test](../tests/conversation-overview-browser.test.mjs) uses three fictional accounts and a disposable in-memory Worker store. It verifies distinct maps with matching node titles, another comparison on the same node, typed connections, withdrawal, draft protection and return navigation. Browsing made no map, conversation, read or mute writes.
- In a 22-answer thread, selecting answer 21 brought its context into view and kept the link back to the filtered list. A separate 43-conversation check showed 20, 40 and then all 43 conversations. Search reached the last page directly.
- The [Inquiry](../tests/response-nodes-browser.test.mjs) and [Argument](../tests/argument-dialogue-browser.test.mjs) checks cover browser history, precise nested replies, access changes and interrupted access checks. An unavailable citation returns the reader to Comparisons. A failed access check can be retried. The [presentation tests](../tests/interaction-presentation.test.mjs) check ordering, group counts, search and citation privacy.
- The rebuilt standalone demo opened its questionnaire and compass. It also supported creating a question with a citation, finding it from Compare and returning from its reference to the filtered list.

These checks used Chromium, including 320 and 390 px touch layouts and desktop Canvas. The screenshots show 390 × 844 px. The [phone walkthrough](user-testing-checklist.md) still needs iPhone Safari, Android keyboards and participant feedback.

The changes use existing account permissions and conversation records. They add no database migration, new audiences, notification rules or group discussion features. Worker 73 remains live.
