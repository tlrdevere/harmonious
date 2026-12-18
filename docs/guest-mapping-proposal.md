# Guest mapping and discovery

**Proposal for discussion.** Let people see a map of their own ideas before asking them to create an account. The [live beta](deployment-status.md#worker-75-live-for-testing) still requires an account to answer the questionnaire, save work or browse members’ shared maps. Home and About belong to the **public site**. The **workspace** is where people edit maps and compare ideas. A guest could use a temporary workspace without joining.

## First experiment

1. Offer **Try without an account** beside the option to register. Explain before entry that work stays in this tab and a reload or closing the tab can erase it. Keep a visible reminder, **Download outline** and **Clear my work** in the workspace.
2. Start with one U.S. worldview questionnaire. Keep its 12 core statements, 18 optional statements and ability to skip and revisit any item. Topic headings can group the same version. A rating or a note creates an editable idea. Blank maps and Local participation have no automatic Compass point.
3. Show the guest’s own point using the [existing scoring rules](../dist/questionnaire-model.mjs). Six statements affect the estimate. Each axis needs at least two ratings. Neutral counts, while skips and notes alone do not. If an axis is missing, offer to return to its unanswered items. Keep the map usable either way.
4. Offer a readable outline grouped by frame, including Philosophy. Show what will be included, with notes optional. Build the print view locally from the complete hierarchy, including collapsed branches. Use the browser’s print dialog for PDF where supported. Explain that downloaded files can remain on the device.

Use a fresh, single-map workspace in memory. Reuse the editor and questionnaire model with an explicit guest mode. The [workspace controller](../dist/workspace-ui.mjs) can fetch account data over HTTP and its file download includes the whole workspace. Keep guest answers out of requests, URLs, telemetry and browser storage. Test Canvas and Outline, refresh, back navigation, clearing, print layout and network isolation with fictional data.

## Keeping a map

Offer **Save to my account** after someone sees their map. Confirm the destination account before uploading. Create a new private map, preserve the questionnaire version, ratings and edits, and retain the guest draft until the save succeeds. Test cancelled verification, different account, retry and duplicate submission. The current [account import](../dist/account-ui.mjs) detaches questionnaire metadata, so importing a file alone cannot preserve a Compass result.

## Finding people to think with

Start guests with clearly labeled fictional examples. For signed-in members, try a short list of willing participants with a shared concern and different proposed actions. Use display names, initials and a link to the relevant node. Compare ratings on the same version and item. Show why a map was suggested, with a mix of nearer and farther points where available. Distance alone says little about a specific disagreement. Recheck access and blocks when opening a suggestion.

For example, a fictional suggestion based on question 4 could read like this.

> **Maya · City buses**
>
> You both want people to be able to afford the bus. You favor using local taxes to make all rides free. Maya favors discounts for riders on low incomes.
>
> **Ask Maya** “Who would miss out if we limited discounts to riders who apply for them?”

The ratings identify a difference over free fares. Only use a shared goal or a specific alternative when both maps provide the relevant evidence. Let the reader open each idea in context and edit a question before sending anything. Require sign-in to contact a real person.

## Showing the process

Try an optional **See an example** in How it works first. Use five short steps with the same two fictional people throughout. A visitor can skip, pause or replay the example. Keep the steps readable without animation and honor reduced motion.

1. Answer a statement about bus fares.
2. Watch it become a map node. Show a Compass point once enough other questions have ratings.
3. Find Maya’s proposal and compare it with yours.
4. Ask who would miss out. Read Maya’s reason for targeting discounts.
5. Mark a change both support, such as testing automatic enrollment. Keep their remaining disagreement over universal free fares visible.

## Decisions before expanding discovery

- Would members opt in to showing a point, a display name or selected ideas to anyone on the web? [Existing sharing](phase-4-public-readiness.md) only covers signed-in members. Keep the default unchanged. Public visibility needs separate, revocable consent per map and server-side enforcement. Signed-out visitors cannot reliably be checked against member blocks. Keep private conversations and community material out of guest results.
- Would a private, optional **Important to me** mark help prioritize topics? Test it separately from agreement and confidence. Leave the published score unchanged and treat an unmarked item as unknown. Agree on storage and sharing before persisting it.
