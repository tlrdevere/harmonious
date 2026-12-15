# Phase 2C · Answering a question about a worldview node

December 15, 2026 · `feature/phase-2-mobile-conversations` · implementation `1ef74f6`

Alice asks Bob why his map says “Give morning buses priority at crossings.” In Outline, Bob can see his original claim and Alice’s question while he answers. He decides to add an observation to his map and cite it in his answer. The saved answer keeps the observation separate from the claim.

| Bob starts his answer | Bob checks where the new node will appear and who can see it | Alice’s question and Bob’s saved answer |
| --- | --- | --- |
| ![Bob’s claim and Alice’s question above the response choices](phase-2c/respond.png) | ![The new node goes under Status Quo on City transit and will be visible to everyone in the beta](phase-2c/audience.png) | ![The answer cites Buses wait through two green lights and offers a separate review](phase-2c/saved.png) |

## Choosing a node and adding a reason

Alice also asks which crossing Bob means. Bob can answer by pointing to an existing node alone. Three ideas have the title “Crossing delays.” The search shows the owner, map and branch so Bob can pick East station. **My nodes only** narrows the list. Citing an existing node leaves both maps unchanged.

For the first question, Bob can choose **Review adding this reason**. The review selects the exact node he just created on his map. He can close the review and keep the answer, or choose **Apply to my map** to link the observation to the claim. Applying it once adds one reason link and no extra node. An independent copy requires an explicit choice.

| Choosing among matching titles | Reviewing a reason before linking it |
| --- | --- |
| ![Three search results identify Alice’s map and Bob’s two station branches](phase-2c/search.png) | ![The review selects the cited node and names the claim it will support](phase-2c/review.png) |

A node cannot be its own reason or support the same claim twice. When the question concerns a connection, the explanation stays on that connection. The app does not infer a new relationship between its endpoints. Continuing an Argument still requires reply text and preserves the addressed version of the message after an edit.

## Who can read what

- In an account comparison, the two participants each need access to both maps to read the exchange. Sharing a previously private map can make earlier messages visible to the other participant. The form warns about this before sending.
- Any signed-in beta participant, including someone who joins later, can see a node on a shared map. A third reader can see Bob’s new observation without seeing the conversation. A citation grants no additional access.
- The standalone demo keeps the comparison and its messages in the workspace file. Anyone with the file can read them.
- Sending rechecks the claim, message, audience and reference. If access is withdrawn, the refreshed form removes unavailable context and keeps the respondent’s unsent text. During a map review, withdrawn content is cleared and the author can copy their edits before closing.
- If confirmation is lost after saving, retrying the same submission recognizes the earlier save. If the author has typed more, the form warns that those edits are unsaved and keeps them available to copy.

## Verification and limits

The [response test](../tests/response-nodes-browser.test.mjs) uses three fictional accounts, the existing Worker API and a disposable in-memory store. Chromium checks included 320 and 390 px touch layouts and desktop comparisons. The screenshots above show 390 × 844 px. The [Argument test](../tests/argument-dialogue-browser.test.mjs) covers replies and message versions. The [map application checks](../tests/interaction-application.test.mjs) cover ownership, exact node reuse and ineligible links.

All 98 local release checks passed. After the final retry safeguard, the response, interaction grammar, interaction retry, map application and Worker build checks passed again. The rebuilt standalone questionnaire opened its sample map and compass and allowed a node reference on the first message.

The [phone checklist](user-testing-checklist.md) still needs a physical device, an on-screen keyboard and Safari. No production data, deployment, database changes or new permissions were involved. Returning from a reference to the exact exchange and finding questions alongside disputes are the next proposed steps.
