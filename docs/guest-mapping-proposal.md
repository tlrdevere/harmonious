# Guest mapping and discovery

## Live testing candidate

Try **Get started → Try without an account** on the public site. **See an example** plays a five-step illustration about bus fares. It follows two fictional neighbors from a questionnaire response to a change both would try. Pause, step through or replay it. With reduced motion enabled the reader controls progress.

The U.S. worldview pilot comes first. There are 12 core and 18 additional statements. Skip any item or come back to it after submission. Either a rating or a note creates an idea. The existing [Compass calculation](../dist/questionnaire-model.mjs) uses six statements. It needs two ratings per axis. Neutral counts. Skips and notes alone leave that rating missing. The results explain the calculation and coverage. Local participation and a blank map have no automatic point.

## Keeping a map

The [guest workspace](../dist/guest-workspace.mjs) holds one temporary map in memory. A guest can pause in the same tab, edit in Canvas or Outline, add ideas and revisit results. Reloading or closing the tab loses the work. **Clear & exit** asks before clearing. Keep guest content out of requests, URLs and browser storage.

- **Export outline** produces a local preview of the hierarchy, including collapsed branches, Philosophy, connections and any applicable Compass result. Notes and sources are optional and off by default. Download text or use the browser print dialog to save a PDF where supported. The files are readable by anyone with access to them. The outline is for reading and printing.
- **Save to account** starts registration or sign-in. Keep the original tab open. Return to the map if you change your mind before verification. After verification, check the displayed account and explicitly confirm **Save private map**. This creates a fresh private copy, preserving the questionnaire version, answers and edits. Existing maps stay intact.
- A customized submission can require two saves. The Worker first validates the answers in their original frames. It then accepts wording and structure edits. If the second step is interrupted, the original private answers may already be saved. Retry in the same tab to finish the edits on that copy. The [transfer](../dist/guest-transfer.mjs) checks the account and revisions before retrying. Export the outline before discarding an unresolved draft.

## People to think with

Guests see three **fictional examples**. Signed-in members see only currently accessible shared maps for the same questionnaire version in their personal workspace. Private maps, blocked members and separate communities stay outside discovery. Recheck access before opening the idea, including Philosophy answers. No message is sent by a suggestion.

The [suggestions](../dist/people-to-think-with.mjs) compare ratings on the same statement. Select **Priority issue** to see differences on that statement first. The mark lasts only in this tab and never changes the score. Opposing ratings rank above smaller differences at the same priority. Suggest up to three distinct people and vary the distance on the Compass within a priority group where possible. A missing point has no assumed position. Each suggestion shows the actual difference and a possible question. A difference in ratings alone tells us little about a person's reasons.

## Local additions for review

**Portable map files.** Choose **Export** on a guest map, then **Export map file**. The text and PDF options remain available for reading. The editable JSON file always includes current notes and sources. Anyone who has it can read it. To reopen without an account, use **Get started → Import map file**. In **My maps**, export one personal map or preview a file before saving a new private copy. An imported copy has fresh identifiers and no sharing, conversations, priority marks or account details.

The [file format](../dist/map-file.mjs) has its own version. An answer keeps its questionnaire version and question ID. A floating node has no question ID and retains its position in the hierarchy. File-local IDs preserve parents and connections. A draft keeps answers separate from submitted ideas. The importer validates the map before opening it and recomputes scores from the ratings. Files are limited to 2 MB, 2,000 nodes and 2,000 connections. Account saves also obey the existing batch limit. Unsupported questionnaire versions and maps with ideas whose attribution would be lost cannot be transferred in this format.

**On returning.** In the personal Map Library, open **People to think with**. Choose a submitted map and review up to three people with different ratings, one suggested question per person. Refresh or return to check current access. Activity remains the place to look for replies. Follow the [two-person walkthrough](user-testing-checklist.md#first-conversations-and-map-files) to try the new questions on a shared node.

## What to learn

Use the [first-visit checklist](user-testing-checklist.md#public-site-and-workspace--first-visit). Check whether people understand what they can keep, why each person was suggested, and what they would ask. Revisit the default questionnaire and the value of private priority marks after testing.

[Existing sharing](phase-4-public-readiness.md) covers signed-in members. Publishing anyone’s point, display name or ideas to signed-out visitors would need an explicit opt-in, a way to withdraw it and server-side controls. Signed-out visitors cannot reliably be checked against member blocks. Keep that decision and participation agreements for later.
