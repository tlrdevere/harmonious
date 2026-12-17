# Phase 4F · From a first visit to a first conversation

December 17, 2026 · `feature/phase-4-public-readiness` · [walkthrough fixes](https://github.com/tlrdevere/harmonious/commit/178f8619426d9cd64292c60e64b4c112f9c73056) · [retry check](https://github.com/tlrdevere/harmonious/commit/ee7c3ea747e2a10c347c04bfcc664c24c812603c)

Two fictional members started at the homepage without accounts. Lena made a private map, decided to share it and received a question about one specific idea. Ravi could read her reply and follow it to a second idea on the same map. The biggest remaining question for a participant trial is whether people understand **who sees the map and who sees the conversation**.

## 1. Make a map at your own pace

Lena previewed a question before creating an account. The signup form used to tell her to sign in. It now explains what happens after email verification and returns her to the questionnaire she chose.

Lena saved her first rating and note, reloaded the page and resumed. She submitted six answers. The other 24 were still available to answer later. The result named **Map settings** as the place to share later. **View my map** focused the first answer in Outline. Ravi could not see the map.

| Signed out | After submitting |
| --- | --- |
| ![Homepage with questionnaire and start from scratch options.](phase-4f/start.png) | ![Private map result with an option to return to 24 skipped questions.](phase-4f/ready.png) |

In separate visits, a new member could start with a [blank Outline](phase-4f/blank.png), save an idea and find it again after reloading. The empty Outline now names **Add child node** before the first frame. On desktop, the blank Canvas explains what **＋** adds. Members can also explore shared maps after signing in without taking a questionnaire.

## 2. Find a newly shared idea and ask about it

Before anyone shared a map, Explore explained that no shared maps were available yet. Ravi was already signed in when Lena shared hers. Searching for her name gave him no results until he reloaded the page. **Explore maps** now checks current access when it opens. Ravi could type during the check, keep his place and find Lena immediately afterward.

Ravi opened a comparison and chose Lena’s statement about declining a shift. Previously he had to know to switch from Compare to Inquiry. **Ask a question** now opens Inquiry on that exact node. It neither records a position nor sends a message.

| Choosing an action | While Ravi’s map is private |
| --- | --- |
| ![Ask a question beside the position and branch controls on Lena’s node.](phase-4f/compare-node.png) | ![The private composer warns that later sharing may reveal earlier messages. Its action is Save for myself.](phase-4f/no-send.png) |

The private action used to say **Send request**, even though Lena could not read it. It now says **Save for myself**. The existing warning matters. **If Ravi shares his map later, Lena can read earlier messages in that comparison.** No permissions changed.

Ravi closed the form without saving. In [Map settings](phase-4f/share-confirm.png), he chose to share his map with current and future beta members. He returned to the comparison and asked, “What happens when people decline a new shift?” Only the two map owners could read that conversation.

## 3. Open the question and reply with another idea

Previously, opening an Activity alert on a phone could mark the question as read while leaving it just below the screen. Now the conversation comes into view and receives keyboard focus. Lena could see the question, the person asking, the original node and **Respond**.

| Before the fix, at the top of the comparison | After the fix, at the question |
| --- | --- |
| ![The question starts below the search, frame and topic filters.](phase-4f/arrive.png) | ![The question and Respond button are visible upon opening Activity.](phase-4f/alert.png) |

Lena chose **Respond → Answer → Use an existing node**. Two questionnaire statements used the same words. One described current conditions and the other described what she wanted. [Ravi’s view of the reply](phase-4f/receipt.png) identifies **Status Quo** on the original question and **Goal State** on the reference. Reloading preserved both links. Replying left Lena’s map nodes unchanged.

## 4. Change your mind about sharing

We interrupted Ravi’s connection as he reopened Explore. The app withheld the old results and returned him to the Library with guidance for retrying. Lena made her map private again. When Ravi retried, the warning cleared, the map disappeared from his search results and his account could no longer retrieve the conversation.

## What to check with people

Ask a first-time participant to make a private map, then ask a question about a particular idea on a fictional member’s map. Avoid naming the controls. Before they save or share, ask what the other person can read now, what changes if they share later and whether a third member could read the conversation. Watch where they look for the reply. Use the [participant checklist](user-testing-checklist.md) and keep personal information out of notes.

## Evidence and limits

The [repeatable walkthrough](../tests/first-visit-browser.test.mjs) uses two isolated Chromium sessions, the application’s Worker API, simulated email verification and an in-memory store. The test starts with no accounts, maps or saved sessions. Additional runs used phone layouts on both sides of the conversation. Screen widths ranged from 320 to 1366 pixels. All screenshots show fictional data.

All 121 local release checks passed with Node 24, Python 3 and Chromium over loopback HTTP. During the run we extended the retry scenario and cleared an outdated warning. We rebuilt the standalone files and reran the affected walkthrough and fallback checks. The final release check verified both bundles against the privacy and save rehearsal. All six local previews passed at `ee7c3ea`.

This exercise checked behavior and screen layout. Real participant comprehension, physical devices, email delivery and the hosted site remain unverified. The [publication checks](phase-4-release-readiness.md#beta-preflight) remain separate.
