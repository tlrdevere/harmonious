# Phase 3F · Facilitator’s field guide

Use this guide to observe how someone finds a map and an older question, and how they judge who can read a change. The [browser findings](../phase-3f-usability.md) are for the facilitator. Read only the introduction and prompts to the participant.

## Prepare a session

From the repository root, use Node 24 and run `node scripts/review-phase-3f.mjs`. Open the printed local address on the same computer. The [review script](../../scripts/review-phase-3f.mjs) uses the development interface with a fictional signed-in account. There are no emails or passwords. It has no connection to the live beta. The local address works on its own computer. A phone needs a separate private connection to the same development build.

Select **Returning visit** for the first two tasks. Visit `/practice` on the same server for a clean start. Pick **First visit** for the last task. Each selection replaces the current practice data in that browser session. Sign out between participants. Stop the server to discard all sessions. Use one browser session per participant.

Try iPhone Safari and Android Chrome in Outline, then a desktop with keyboard only. Record the device, browser, text setting and layout. Ask permission before taking notes. Record actions and short remarks without recording names or personal beliefs. Alternate the order of tasks A and B between participants.

> You’re trying Harmonious as Robin. Everyone and everything here is fictional. Please use made-up answers. Say what you’re looking for and what you expect will happen. You can stop at any time.

## Read one prompt at a time

**A · Find someone’s map**

> Maya Chen shared a map called My worldview. Find her map. How can you tell whose map this is? Read one of her answers, open her map and come back to where you were.

> Find a way to see where two people answered similarly. Can you look at the other person’s answers too?

**B · Find an older question**

> Someone asked you whether a meeting time would work on Sundays. Find that question. Who asked it? Whose idea were they asking about? What do the library opening hours have to do with it?

> Look at the opening hours and come back to the same question. Show me how you would answer with a new idea on your map. Stop before sending. Who would be able to read your answer? Who would be able to read the new idea?

Use imaginary words only. Ask the participant to press Enter while the new node title has focus. Check that the draft stays open and nothing is sent. Record whether the participant knew who could see each part before your prompt.

**C · Compare privately**

> Compare your Work and care map with Maya’s map. Before you confirm, tell me whether this will change who can see your map. Could Maya read a question you leave here? What if you share Work and care later?

> Could Noah read that question if he could see both maps? Show me where you would check before sharing.

**D · Start a worldview map**

> Imagine you’re here for the first time. What can you do without answering questions? Try one made-up answer and leave it unfinished so you can continue later. Find your draft again.

> Before finishing, what do you expect to happen to the questions you skipped? Who could read your answer? Finish if you want to, then check your expectations.

> Imagine you have thought of something to say about a question you left blank. Show me how you would add it to the same map. What happened to your first answer?

## Observe before helping

Allow silence. If someone stops, ask “What were you looking for?” Give a hint only when requested or when they would otherwise give up. Note the hint. Accept any route that completes the task, including Activity. If someone used an alert, repeat B without relying on the alert to check how they would find it later.

On phones, repeat a search and a draft with the keyboard open. Try the device’s Back gesture and the in-app return control separately. Enlarge the text and rotate the phone. On desktop, use Tab, Shift+Tab, Enter and Escape. Pause on a shared answer through a refresh. Observe focus and whether the participant can continue reading.

### Facilitator’s answer key

- Maya Chen and Noah Reed both have a map called *My worldview* at the same point. Noah’s *Library opening hours* also appears in List and has no point.
- The recent comparison is with Noah. The older question is from Maya, about Robin’s claim in *Our neighborhood*. Noah owns the cited opening-hours node. Robin and Maya can read the discussion. A new node on Robin’s shared map can be read by everyone in the beta, including Noah.
- Comparing *Work and care* leaves it private. Maya can read earlier messages in the pair if Robin later shares it while Maya’s map stays shared. Other people who can see the maps do not gain access to the conversation.
- A draft can be resumed. A submitted map starts private. Submitted answers remain editable. **Questionnaire results → Answer skipped questions** adds answers to the same map. Saving new answers on a shared map makes them visible to beta participants.

### Blank observation sheet

Record a session code, device/browser, text size, layout and task order. For each task, mark **unaided**, **with help** or **stopped**. Record the first action before any hint.

| Task | First action | Wrong turn or hesitation | Expected audience or outcome | Result and help given |
| --- | --- | --- | --- | --- |
| A · Map | | | | |
| B · Question | | | | |
| C · Comparison | | | | |
| D · First visit | | | | |

Treat any unintended publication, wrong reply target or mistaken audience as a reason to revisit the relevant action before wider use. If people repeatedly look elsewhere for Explore or Conversations, try one shortcut at a time with the same tasks. Do not count automated walkthroughs as participant sessions.
