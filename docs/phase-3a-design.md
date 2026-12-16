# Phase 3A · General homepage and visual studies

## Current review · The Harmonious homepage

December 15, 2026 · `feature/phase-3-design-discovery` · homepage `ded4d18`

Open the [homepage study](phase-3a/home.html) in a browser. The owner wants the main entrance to work across topics. Keep examples about a particular issue for a map or a future group space. The earlier gallery below remains useful for comparing reading and conversation layouts.

**Think together. Act together.** The owner wants people to see how comparing worldviews can help them build consensus around a change. The homepage places the original logo above the headline and leaves out the illustrations from `ddcc5eb`. The short introduction connects a personal map to deciding together what to change and how.

Use three short statements on separate lines beneath the headline. The working copy moves from mapping your own worldview to exchanging ideas with others to building consensus and acting. Keep the wording open for refinement.

The signed-out homepage directs visitors to start their own map. Choosing a questionnaire is the primary action and starting from scratch is also available. Only the existing pilot is described. **Explore maps** appears after sign-in. Signed-in people can browse accessible shared maps without taking a questionnaire or creating a map first.

The owner is content to leave **How it works** as it is for now. It explains how to ask about an idea and look for a step both participants can support. The three expandable frame questions appear there and in the map previews. A future About page and the wider site structure remain undecided.

**Returning** and **Sign in** simulate a fictional member with an existing private map. Links show short explanations of the next step. No real sign-in, map access, questionnaire submission or change to sharing is part of this study. **Phone** shows the narrow layout.

Preflight passed. Chromium checks at 29 widths from 320 to 1,440 px covered line breaks, navigation, sign-in, sign-out and restoring a previously open Explore view while signed out. Four keyboard walkthroughs passed. Physical phones and participant feedback remain outstanding. No further homepage preview is requested. Confirm the next Phase 3 step before applying changes to the app.

## Earlier review · Reading and discussing one idea

December 15, 2026 · `feature/phase-3-design-discovery` · gallery `c542ebd` from `5089a07`

Open [the design gallery](phase-3a/index.html) in a browser from a checkout. In Cloud, serve the gallery directory with `python3 -m http.server 8080 --bind 127.0.0.1 --directory docs/phase-3a`. The gallery uses fictional people and local assets. Its example actions never write to Harmonious. There are no changes to the application, permissions, database, or release.

## Review the same idea in each design

1. On **Discover**, read “Give buses priority at traffic lights.” Switch among A, B, C and D. Notice whether the idea, its author or the illustration draws your attention first.
2. **Open node** shows Mina’s reasoning. Follow a connected idea to see how the current problem, proposed action and goal relate to each other. The label and color identify each frame.
3. On the original node, choose **Open conversation**. Check who can see the map and who can read Alex’s question. Follow Mina’s citation, then go back to her reply. **Use existing** and **Create new** preview shared examples. Neither option sends a message or publishes a node.
4. Select **Phone** and **My worldview**. Open a branch of Alex’s private Outline. Switch designs again. The same screen and expanded branches stay selected.

## What to compare

| Direction | What gets emphasis | Question for review |
| --- | --- | --- |
| A · Calm and contemplative | A centered claim, warm paper, a wide illustration and generous space between ideas | Is it comfortable to read, and can you spot the next step quickly? |
| B · Modern and social | A compact feed, author byline, direct conversation shortcut and alternating replies | Does seeing the person first change how you read their idea? |
| C · Editorial and intellectual | Large headlines, a monochrome illustration, numbered Outline and transcript with a source column | Is a reason easier to follow here, especially on a phone? |
| D · Proposed blend | Warm colors, direct navigation, a serif headline, related nodes and a separate source beside the discussion | Can you move between a claim and its discussion while keeping track of both audiences? |

**Start with D for the next review.** Its navigation makes conversations easy to find while the original node stays prominent. On a phone the source moves above the first message. Check whether the additional scrolling is worth that context. B offers a useful comparison for anyone who spends more time replying than browsing.

The transit scene is illustrative. The concepts do not require authors to upload images. The portraits, bylines and three main destinations are visual proposals. They settle no decisions about public profiles, discovery eligibility, attribution, or removing existing tools.

## What the current interface tells us

| Existing surface | Constraint for later implementation |
| --- | --- |
| Sign-in, account menu and settings | Keep account identity, sign-out and personal preferences easy to distinguish from selecting a map. A portrait here only represents the fictional signed-in person. |
| Map Library and creation | Library tabs and workspace navigation repeat several destinations. Keep the current map, owner and audience visible when simplifying the chooser. Preserve the private starter map. |
| [Outline](phase-2b-outline.md) and desktop Canvas | Retain inline drafts, the selected parent, keyboard focus, connections and access to both views on desktop. Use Outline on phones. Keep red Status Quo, blue Transformative Action and green Goal State legible with words. |
| [Questionnaire and compass](questionnaire-pilot.md) | A statement can carry a negative or neutral rating. Pair its text with the person’s actual response wherever it appears. Keep the user in control of sharing. |
| Comparisons and [conversations](phase-2d-conversations.md) | A single shortcut in a mockup stands for one comparison. Real conversations need a distinct source, participants, addressed message, citation and route back. Preserve access checks and the separate audience of a cited node. |
| [Activity](notifications-plan.md) | Keep notification, read and mute behavior separate from browsing ideas. A preview should never mark another conversation read. |

These are design constraints drawn from the interface and earlier walkthroughs. They have yet to be tested with participants. The samples cover a subset of the existing controls. The [phone checklist](user-testing-checklist.md) remains open.

## Verification and next decision

Preflight passed. In Chromium, 12 walkthroughs covered all four styles at desktop width, in the phone preview and with a simulated 390 px touch screen. The standalone review completed 462 clicks without script errors or external requests. The comparison view passed 352 layout checks across 11 widths from 320 to 1,120 px, two layout settings, four screens and four designs. Keyboard checks caught a focus issue when moving between connected nodes. The corrected controls retained focus. Physical phones, Safari and participant feedback remain outstanding.

The original Harmonious mark comes from the current client. The transit scene and portraits are original SVGs. DM Sans, Fraunces and Newsreader come from the Fontsource Latin variable font packages. The [assets directory](phase-3a/assets/) includes their SIL Open Font Licenses.

**Next decision** — Select a direction or a mix of specific features before applying a visual system to Harmonious. No later phase is underway.
