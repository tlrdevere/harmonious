# Phase 3F follow-up · Sharing, skipped questions and reading position

December 16, 2026 · `feature/phase-3-design-discovery` · local development

The [scripted review](../phase-3f-usability.md) describes the earlier build. Use the [current field guide](field-guide.md) for practice with fictional accounts.

## What sharing a map does

| Robin’s action | Maya, the other map owner | Noah, another beta member |
| --- | --- | --- |
| Robin compares a private map with Maya’s shared map and leaves a question. | Cannot open Robin’s private map or read the question. | Cannot read either. |
| Robin shares that map while Maya’s is still shared. | Can read the map and the earlier question. | Can read the map. Cannot read the question. |
| Maya replies and creates a node on her shared map. | Can read her reply and the new node. | Can read the new node. Cannot read the reply. |
| Robin makes the map private again. | Loses access to Robin’s map and the live conversation. Keeps her own node and any copies already made. | Loses access to Robin’s map. Can still read Maya’s shared node. |

These examples describe participants using their own accounts. Authorized assistance in an existing facilitator session remains a separate permission. Personal workspace downloads can include private messages. Anyone with the file can read them. The app cannot recall copies, screenshots or text someone manually repeats.

Map creation explains the audience. The reply form distinguishes the message from a new shared node. Naming the node leaves the draft open. Sending or applying a change requires activating the relevant button. Opening a request identifies its author separately from the claim owner.

The Worker restricts ordinary conversation reads to the comparison participants with access to both maps. Sharing a map cannot make the thread public or add readers to it. The Worker now omits private links between a conversation and a map edit from other people's map data. The owner keeps the record that prevents applying an edit twice. Imported maps drop those links.

Reviewing a suggestion no longer puts the other person's private message into a map edit. The owner can write their own wording or deliberately reuse a node already shared with them. Existing map text is unchanged. If public, follower or group discussions are added later, keep earlier private history private unless every author explicitly permits the wider audience.

## Returning to work

- **Questionnaire results → Answer skipped questions** lets the owner add one or more answers to a submitted U.S. pilot map. Remaining questions stay available. The map keeps its sharing setting, earlier edits, node identifiers and links. New answers receive their own nodes, including in Philosophy. Scores update from the ratings. See the [pilot guide](../questionnaire-pilot.md#try-it).
- The Library restores keyboard focus, search position and expanded Compass answers after an account refresh. It matches the current map and answer, even when results move. Withdrawn content disappears. If the focused item disappears, focus moves to the relevant heading.
- Search across older conversations and broader interaction management are deferred. Library stays first. Check on physical phones and with participants before changing the navigation.

## How to verify

Use the [checklist](../user-testing-checklist.md) and run `node scripts/verify.mjs`. The [three-account check](../../tests/comparison-threads.test.mjs) covers history, re-sharing, Activity and rejected changes to a pair. The [response walkthrough](../../tests/response-nodes-browser.test.mjs) covers accidental submission and the audience of each part. The [questionnaire walkthrough](../../tests/questionnaire-browser.test.mjs) exercises both accounts. The [timed refresh walkthrough](../../tests/refresh-continuity-browser.test.mjs) checks the keyboard and narrow screens.

This follow-up needs no new migration or backfill. Include the updated client and Worker together in a future authorized release. Earlier release prerequisites still apply.
