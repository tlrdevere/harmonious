# Phase 2A · Building a worldview and discussing a claim

December 15, 2026 · `feature/phase-2-mobile-conversations` · reviewed `b4725bb`, including `main` at `87b3129`

**Keep the original worldview node in sight.** A person should be able to ask about a claim, answer with an idea they already hold or add one to their own map, then return to the exact exchange. The current app saves those relationships. People can lose sight of them while editing, choosing a node or returning from a reference.

This assessment covers the existing interface. The changes below are proposals. No application, permission, schema or deployment changes were made.

## Decisions for the next stages

| Priority | Recommendation | How to tell it works |
| --- | --- | --- |
| 1 · Mobile Outline | Keep the parent and editor together. Restore the selected card after Done or Cancel. Offer **Add another under this parent**. | Add three siblings without finding the parent again. Cancel writes nothing. Changing layouts preserves the draft and cursor. |
| 2 · Questions and replies | Keep the claim, author and actual question visible. Offer **Use an existing node** and **Create a node in my map** beside the comment. | The author can confirm the exact node, audience and map effect before sending. An eligible existing node can serve as a reason without a duplicate. |
| 3 · Navigation | Bring the saved response, linked node and return destination into view. Fix narrow shared-map controls. | From a response, open its reference and return to the same message with one clear action each way. No horizontal scrolling at 320–390 px. |
| 4 · Conversations | Include Inquiry and Argument from the start. Group authorized exchanges by worldview claim within their conversation context. | Find both a question and a dispute on a node regardless of the last mode. Each opens in its original workflow. Activity read and mute behavior stays intact. |

## Mobile map building

On a 390 × 844 screen, starting with **Buses arrive late** centered, tapping **Add child node** moved the page down 5,493 px. The editor named the parent, but the full card was now over six screens away. Cancel left an unlabeled action panel below **Access for night workers**, a different idea. The next action still applied to the original selection.

| Selected parent | After Add child node | After Cancel |
| --- | --- | --- |
| ![Buses arrive late in the Status Quo frame with Add child node](phase-2a/selected.png) | ![Child form below a Goal State card with a small parent label](phase-2a/child.png) | ![Action list below Access for night workers without the selected title](phase-2a/cancel.png) |

| Cards shown before adding | Automatic jump to editor | Was the parent visible after Cancel? |
| ---: | ---: | --- |
| 6 | 1,817 px | No |
| 21 | 5,493 px | No |
| 120 | 27,573 px | No |

The app moved the page automatically because the editor sits after the list. The problem also occurred in tablet and desktop Outline. **Open this branch** was a useful workaround. On the 21-card map, it reduced the working list to five cards after three siblings had been added.

- **Start a map.** New accounts already have a private map. Creating another blank map took two taps and a name from the Library. It stayed private after reload. At 320 × 640, the first Add child control began 823 px down the page.
- **Edit and build.** An edit survived an Outline → Canvas → Outline switch with its text selection. Three sibling additions saved exactly once each. On phone and tablet, three consecutive additions below an eight-level branch preserved their parent IDs and 1,810-character details. Search found the deepest addition after reload.
- **Connect ideas.** Connecting two existing nodes took six control actions. The saved link survived reload. The inspector called an expanded Outline destination “Collapsed”. **Show on map** left both endpoints offscreen.
- **Read a shared map.** Four taps from Comparisons through opening a node, with no writes. The [Compare this map control](phase-2a/shared.png) extended past the screen at 320, 360, 375 and 390 px. It fit at 414 px and above in the tested layouts. Compare document width against the layout viewport in browser tests.

## Questions and replies belong to a claim

Alice asked about Bob’s **The morning bus often arrives late**. **Respond** replaced both the claim and “What delays the bus?” with “About: Request reason”. In a second exchange about school pickup, Bob created a node while answering. The screen said “Your shared map” but did not state who could see the new wording.

| Question received | After Respond | Creating a node in the second answer |
| --- | --- | --- |
| ![Request with Alice's question and Bob's original claim](phase-2a/question.png) | ![Respond form without the claim or question](phase-2a/answer.png) | ![Shared map City transit and Status Quo selected for the new node](phase-2a/create.png) |

- Starting in the comparison, asking took five control actions including entering text. Answering through the node took ten with an existing reference and eleven with a new node using the default map and frame. Counts exclude scrolling and native picker gestures.
- A separate run confirmed that **Answer** can cite a node with no comment. Continuing an Argument still requires reply text. Preserve both rules. A question stays attached to the original claim even without an additional reference.
- With 128 eligible nodes, **Create a node in my map…** was option 130 after the empty option and all existing nodes. Two entries had identical labels. A private test node was absent. Offer search, a filter for owned nodes and a preview with owner, map, frame and branch.
- **Audience matters.** A third fictional account saw the newly created node on the shared map and saw zero entries from the two-person comparison. Before sending, say who will see the message and who will see the node. Show the destination map and frame. Today creation adds a first-level position. Choosing a deeper parent is a future design decision.
- The new-node form was 1,148 px tall. After sending from a scrolled position, only the bottom 41 px of the saved panel remained visible. The answer and node did persist.

### Referencing a node and adding a reason are separate decisions

Sending with an existing reference changed only the discussion. Sending with a new node saved the map, idea and discussion together once. Neither action automatically linked that node as a supporting reason.

| Already saved | Default review | Manually reusing the cited node |
| --- | --- | --- |
| ![Answer references Picking up at Lincoln School slows the bus](phase-2a/sent.png) | ![Review defaults to creating a node with that same title](phase-2a/review.png) | ![Use an existing node selected while the description still promises a new node](phase-2a/reuse.png) |

Two independent runs started from the same eight-node state after sending. Applying the default **Review adding this reason** created a ninth node with the same title and linked the copy. Choosing **Use an existing node** initially selected a different idea. Manually selecting the cited node left eight nodes and linked the correct one.

**Recommendation.** If the cited node belongs to the destination map and qualifies, preselect it and preview the link. Require an explicit choice to create a copy. Preserve the author’s separate approval before changing their map. Citing someone else’s idea must never imply ownership or endorsement.

## Returning to the discussion

| Same comparison in Compare | After switching to Argument | Reply with its own node reference |
| --- | --- | --- |
| ![Conversations reports no interactions in Compare](phase-2a/compare.png) | ![Two disputes about Bus service meets demand in Argument](phase-2a/argument.png) | ![Reply references Survey overnight workers and retains Bob's original claim](phase-2a/reply.png) |

- **Activity → Open activity** took two taps to an incoming reply. Reopening through Comparisons and the dispute list took five taps plus scrolling when Argument was already active. A fresh session started in Compare, where Conversations appeared empty.
- The saved reply retained the exact addressed message version and original dispute. Its linked node belonged to a different map. From a reference, browser Back could skip the Inquiry answer or leave the selected Argument contribution below the screen.
- In a dispute with 65 replies, a direct link pinned the selected reply above the first 60 entries. Its target control opened the correct previous reply. **Show more** exposed all 66 entries. Preserve bounded loading and reveal the precise selection within the visible screen.

## Keeping future audiences separate

Use the existing two-person comparison as the conversation context today. Within it, group by source map and node. Keep each request or dispute distinct, preserve the exact message and version being answered when recorded, and treat a cited node as a separate reference. Show existing connection discussions against their actual connection and both endpoint nodes. Never infer the topic from the latest citation.

A future pod, followers-only discussion or public discussion could concern that same node. Give each audience its own conversation context. Never merge histories or widen an old exchange when a map becomes more visible. Decide separately who can read, respond and receive notifications. A participant’s ability to cite a node does not grant the audience access to it.

Before group work, define how membership changes, removed followers and withdrawals affect history. Enforce current permissions on the server for the original claim, references, quotes, replies, search, counts and Activity. Keep one-to-one response outcomes and two-person standstills scoped to their current workflow. No group model or new visibility setting is needed for the next stage.

## Evidence and limits

Local Playwright walkthroughs used fictional accounts, the application’s account policies and disposable in-memory records. This was an interface assessment without participant interviews. Chromium checks spanned 320–1,440 px, including the 700/701 px presentation boundary, portrait and landscape tablet layouts and desktop. A shortened viewport approximated reduced space. On-screen keyboards, native pickers, iOS Safari, Android devices and hosted network conditions still need real-device review.

Preflight and eight focused suites passed. The suites covered Outline projection and browser behavior, interaction grammar and browser behavior, applying changes to maps, Argument dialogue and its browser behavior, and Activity integration. The full release suite was outside this assessment.

For implementation, start with [Outline](../dist/map-outline-ui.mjs) and [presentation state](../dist/presentation-ui.mjs). Review [node references](../dist/interaction-ui.mjs), [applying a reason](../dist/interaction-application-ui.mjs), [reply targets](../dist/argument-dialogue.mjs) and [current visibility rules](../worker/account-policy.mjs) before changing conversations.
