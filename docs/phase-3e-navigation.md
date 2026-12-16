# Phase 3E · Finding maps and returning to conversations

December 16, 2026 · `feature/phase-3-design-discovery` · implementation through `4f9c422`

## Decision to revisit

The owner approved trying **Library first** from the [navigation study](phase-3e/index.html). Keep Map Library, Maps, Comparisons and Pods in the header for now. The [original proposal](phase-3e/plan.html) also shows an alternative with direct tabs. Neither layout commits us to a permanent location for discovery or conversations.

The next review should establish whether someone can find a shared map and return to an older conversation without help. Use the [phone and keyboard checklist](user-testing-checklist.md) with disposable accounts. Record where each person looks first, whose claim they think they are answering and which map they think will be shared.

| Observation | Change to try separately |
| --- | --- |
| People miss Explore maps on the Library home. | Try a direct Explore tab. |
| People remember a conversation but cannot recall its comparison. | Try a Conversations shortcut that first helps them identify the relevant pair. Keep Pods in place during this test. |
| Searching by map or owner name misses someone they expected to find. | Ask what they were looking for. Discuss permission and consent before making more profile information visible. |
| Someone expects a private map to become shared or replies to the wrong claim. | Correct the audience or reply cues before a wider rollout. |

## What changed

- **Sign-in and Maps.** A permitted direct link still takes priority. Ordinary sign-in opens Map Library. A newcomer sees the U.S. questionnaire, its length and the private draft option, with starting from scratch and exploring also available. A returning member sees up to two maps and the most recently active comparison. Maps opens a searchable chooser. Cards show ownership, visibility, type, update date and any resumable draft. Last opened refers to a selection known during this visit.
- **Explore maps.** Search by title or the owner name already shown on an accessible shared map. List includes maps without enough ratings for a Compass point. The return control restores the search, view, selected point and map, expanded answers, focus and scroll when available. Searches stay out of links and the visit state clears on account changes. There is no membership directory. Ideas remains deferred.
- **Compare with my map.** From List, Compass or a shared map, choose one of your maps. Confirm the two owners and visibility before choosing **Create comparison** or **Open comparison**. Reversing a saved pair reuses its original order. The general chooser still allows two different owned maps. At least one map must be yours in account mode. Cancelling creates nothing. The app checks access again before returning to a shared source. Comparing never changes sharing.
- **Conversations.** Recent and saved comparisons open their own conversation lists. Questions and replies keep their source node or connection. Follow a citation and return to the original entry. Existing or new nodes can still support a reply. Activity handles unread and muted alerts separately. Browsing comparisons and conversations leaves those alerts alone.

## Implementation and scope

| Commit | Scope |
| --- | --- |
| `f2d9737` | Wait for an outstanding save before refreshing access on navigation. Keep form drafts and pending facilitator changes separate. |
| `f5b89a0` | Start the two standalone discussion examples on existing fictional comparisons. |
| `a907c65` | Library home, personal map chooser, Explore returns and deliberate pair selection. |
| `cae77d1` | Add the Conversations action to comparison cards and verify the selected pair and participant. |
| `6fbe4b5` | Wait for a newly created map to finish saving before saving its questionnaire draft. |
| `9270a70` | Keep the outgoing comparison from replacing a Library link during a layout change. |
| `4f9c422` | Clear the old file’s comparison link on import. Use **Open comparison** to resume the saved discussion in the new file. |

The entry points use the existing Library, Compass and conversation modules. Moving a shortcut later requires no change to saved maps, conversation records or access rules. No new dependencies, migrations or live release. Worker 73 remains in place.

## Verification

All 100 active local release checks passed across runs using Node 24, Python 3, Playwright and Chromium. The full `node scripts/verify.mjs` run reached the conversation overview check and stopped at the layout issue fixed in `9270a70`. The checks were rerun in batches. The standalone import walkthrough now confirms the saved pair before checking the restored standstill. The exporter, Worker build and assembled Worker checks passed again after the import fix.

All six standalone preview checks passed at 390 and 1,366 pixels using loopback HTTP. Each width covered the questionnaire, Compass and discussion examples.

Local Chromium walkthroughs used fictional accounts. They covered the Library, map chooser, Explore, shared reader and comparison list at 320, 390, 768, 1,024, 1,366 and 1,440 pixels. Enlarged Library text fit at each width. Keyboard focus and scroll returned to the 22nd of 27 results at 320 and 1,440 pixels.

Focused checks included overlapping Compass points, withdrawn access during comparison selection, cancellation from an unfinished edit, a delayed starter-map save and return to Activity without a second read request. An additional walkthrough switched from an Outline conversation to the desktop comparisons list 25 consecutive times. The retired `inquiry-browser.test.mjs` still expects the old blank Inquiry placeholder. Its active replacement is `interaction-grammar-browser.test.mjs`.

Physical iPhone Safari, Android keyboards, direct file opening and hosted release checks remain unverified. Keep the proposed Phase 3F usability review separate from release approval.
