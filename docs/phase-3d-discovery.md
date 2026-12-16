# Phase 3D · Reading ideas from shared maps

December 15, 2026 · `feature/phase-3-design-discovery` · local implementation `02ff5fa`

After signing in, choose **Explore maps → Ideas**. The default **List** still finds maps by name or person. **Compass** still organizes eligible U.S. pilot responses. No one has to finish a questionnaire or share a map to browse.

## What a reader sees

1. Each card shows a node in Status Quo, Transformative Action or Goal State. A nested node includes its parent's title. A questionnaire statement shows the map owner's response, including disagreement or a missing rating.
2. Search matches all typed words across the node title and visible summary. The frame selector narrows that search. Names, map titles, parent labels, detailed notes and separate Philosophy responses are outside this search.
3. **Show source** reveals the map name and owner. A person can copy a node or disagree with a statement. The owner label identifies whose map the reader is seeing. This is a reading preference, with no guarantee of anonymity. The wording itself can identify a person.
4. **Open idea** selects that exact node in the shared map. The existing source reader shows where it fits, with its usual comparison and contribution actions. **Back to ideas** restores the search, frame, loaded results, disclosed sources and keyboard focus during the same visit.

## Boundaries

- Ideas uses the same accessible maps as List. Only explicitly shared maps qualify. Private maps, drafts, deleted maps and unavailable comparison sources are excluded. As in List, the reader's own submitted and shared pilot maps qualify. Their other personal maps remain in My maps.
- Results take one matching node from each map in turn, starting with maps ordered by name. Nodes within a map keep their saved order. The first page shows up to 20 ideas. A copied idea can appear on more than one map. There is no popularity score.
- The account app refreshes access before opening a result and when returning through history. A withdrawn source returns the reader to Ideas on the next successful refresh. A failed access check leaves the reader on the previous screen. Already displayed content can remain visible until the app receives an update.
- The browser keeps up to 12 return visits in memory. A source link contains the map, node and layout. Search text and source disclosures stay out of the address and browser history. Reloading or changing accounts clears them.
- This is a client change. Search works on maps the existing workspace has loaded. It can still scan many nodes for a rare term. No new database, profile, permission, tracking or discussion records are involved. The standalone preview contains fictional examples.

## Verification

All 100 local release checks passed with `node scripts/verify.mjs`, including the Worker build, access gate and response headers. This run began during development. The final discovery model, browser flow, sign-in and navigation checks also passed in focused runs. The browser tests used fictional accounts and an in-memory store.

- The model checks cover shared-map eligibility, visible search fields, equal node IDs on different maps, deep branches, stable paging and finding a result that moved onto a later page.
- The account walkthrough covers desktop Canvas and 320-pixel Outline, keyboard focus through a refresh, disclosure, layout switching, Back and Forward, failed connections, reload, account changes and withdrawal before and after opening a source. It also checks that browsing leaves account records unchanged.
- All eight standalone preview checks passed at 390 and 1,366 pixels on `02ff5fa`. The four routes cover the map, Ideas, Compass and discussion. Additional local Chromium checks used a 22-pixel root font at seven widths between 320 and 1,366 pixels.
- The standalone examples ran over loopback HTTP. Direct file opening, physical phones and hosted verification remain outstanding. Worker 73 remains live.

## Review

Try the [phone and keyboard walkthrough](user-testing-checklist.md) with disposable accounts. Ask readers to explain the statement and the map owner's position before revealing the source. Then have them find the same node again. Observe whether they start with a person, an idea or the compass, and whether showing the source changes their interpretation.

Keep List as the default during this trial. Use the observations to decide which view should open first and when a reader needs attribution. Photos, bios, public profiles and any expansion of sharing remain open product decisions.
