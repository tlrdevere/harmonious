# Product vision and decisions

Harmonious helps people explain how they see the world, understand another person's reasoning and find where they can act together. A useful conversation can end with a more precise account of a disagreement. Agreement is one possible outcome.

Use this guide when a design choice needs context. The [work plan](next-work-plan.md) tracks priorities and deferrals. [Deployment status](deployment-status.md) records what reached the beta. The [original framework](framework.md) explains the motivation behind the project.

## What a map should help someone see

Two neighbors both want reliable bus service. One thinks the city needs more buses. The other thinks buses spend too long waiting at traffic lights. Here is how the second neighbor might frame the issue.

| Frame | Question | Example |
| --- | --- | --- |
| Status Quo (SQ) | What is happening now? | Buses regularly arrive late. |
| Transformative Action (TA) | What should we do? | Give buses priority at traffic lights. |
| Goal State (GS) | What would success look like? | People can rely on the bus to arrive at work on time. |
| Philosophy | What meaning, standard or belief underlies a claim? | What counts as arriving on time? |

The first three frames share the main canvas. The fourth can be invoked wherever a claim depends on a definition, standard, principle, belief or other idea. The [Philosophy bank](philosophy-bank.md) lets people reuse that idea across nodes. The questionnaire also has a map-specific Philosophy section. A free-form Philosophy canvas remains an open possibility.

## Decisions behind the interaction design

### Keep authors in control of their maps

- [Adding a child](node-face-editing.md) puts the cursor in the new node immediately. Keep common edits on its face and longer context and sources under **Details**. An unset confidence value is different from 0%.
- The [questionnaire](questionnaire-pilot.md) gives people a starting map. Each answered question becomes an editable first-tier child. The author supplies each frame's overall description. Changing wording leaves the rating intact.
- Each compass point represents one eligible map. Two maps can share coordinates and differ on many issues because only six pilot items affect the score. A neutral rating counts toward coverage. A skipped item contributes nothing. The map starts private. Sharing exposes the map, answers, notes and eligible point together to signed-in beta participants.
- [Facilitation](facilitator-mode-plan.md) lets someone participate without operating the device. Keep the participant's decision and the facilitator's role in recording it visible. The beta limits this to individually enabled test accounts.

### Make relationships legible at a glance

| Action | What it means |
| --- | --- |
| [Connect topics across frames](topic-alignment-and-focus.md) | Within one map, connect a problem, an action and a goal. Align linked first-tier topics where possible. **Focus this branch** follows those links and highlights their descendants. **Clear focus** restores the wider view. |
| [Link counterparts](counterpart-controls-and-assessments.md) | Across two maps, identify claims worth comparing. New links are explicit, one-to-one and in the same frame. Matching titles alone leave the claims unpaired. Either participant can unlink them while retaining history. |
| [Assess a counterpart](agreement-overview-plan.md) | Each person assesses the other's wording. Only matching, current reciprocal judgments produce **Both agree** or **Both disagree**. A joined agreement card preserves both authors, wordings and histories. |

The neighbors could link “add buses” and “prioritize buses at lights” to compare their proposals. If only one has assessed the other's proposal, show that asymmetry. Keep **No position** distinct from **Not assessed**.

Let the canvas grow to keep branches readable. Prefer [straight connections and full-size placeholders](comparison-space-and-lines.md) for unmatched claims. Route around obstructing cards when needed. [Frame colors](node-menu-cleanup-plan.md) identify SQ in red, TA in blue and GS in green. Lighter shades were reserved for later use. Keep assessment labels and shapes legible when zoomed out.

### Keep the conversation tied to the claim

The [four dispute categories](argument-four-categories-plan.md) keep testing simple. People can question the **factual basis**, **reasoning**, **consequences** or **feasibility** of a claim. A neighbor might expect faster trips and still doubt that the city can afford to upgrade its traffic lights.

The [Argument log and dialogue canvas](current-argument-workflow.md) show the same exchange. Readers should see replies when they open a disputed node and be able to follow which statement each reply addresses. Placing a reply above, below or beside another has no argumentative meaning.

A [standstill](argument-standstill-plan.md) identifies a specific dispute or reply on a node and explains why the exchange is stuck. Both participants must accept the same explanation to confirm it. Either can resume, and other branches stay open. Broader resolution rules await testing.

Preserve the desktop Canvas as [Outline](off-canvas-view-plan.md) evolves on phones and computers. Both views share the same records, permissions and draft state.

## Questions still open

These proposals still need a product decision before implementation.

- **Mobile conversations.** Could readers tap a particular message to reply, see the original claim in context and return to that exchange from Activity? Test whether they can follow branching replies without opening the canvas.
- **Discovery and identity.** Would showing the claim before the author's profile reduce distraction? How much attribution do readers need? The [Phase 8 owner list](phase-8-consensus.md#profile-and-phone-decisions) groups already visible maps on request. Photos and bios remain optional ideas. Google and Apple sign-in were suggested as options alongside [email codes](auth-cleanup-plan.md). No provider was selected.
- **Questionnaires.** How should an answer fit into a populated map without duplicating existing claims? How should a self-selected compass position be distinguished from a calculated one? Additional questionnaires, manual placement and import/export remain design topics.
- **Communities and consensus.** An [invite-only community](phase-5-communities.md) limits who can see its maps, discussions, questionnaires and compass. The [Phase 8 consensus view](phase-8-consensus.md) uses a reader’s current access. Inclusive searches allow gaps where required answers exist and no pair gives opposite ratings. Exclusive searches require full coverage. Check that readers can explain why even a 100% match can involve only a few shared answers.
- **Other ways to converge.** Earlier ideas included combining pairs into progressively larger groups and starting with a shared blank map where people propose and rate nodes. “Which claims do nine of these ten people support?” and “Which groups agree on at least 90% of answers for every pair of members?” produce different results. The existing co-sign view starts with a chosen map and population. The proposed group search would discover the groups.

## Separate experiment

The [timeline and insertion experiment](https://github.com/tlrdevere/harmonious/blob/618b38289dd9ff3d3c2e375219feeb4f5410f4f6/docs/status-quo-timeline-and-node-insertion-plan.md) on `feature/status-quo-subframes` lets authors insert a node between parent and child and switch between **SQ → TA → GS** and **History → SQ → Likely Future**. The two horizontal views keep the canvas readable. A later overlay could reuse a claim as both **Expected** and **Desired** when the likely future matches the goal. That overlay is a proposal. Integration of the experiment remains a separate decision.

## Why scalability became a priority

At the [pre-Phase 1 revision](https://github.com/tlrdevere/harmonious/tree/f8d42ae34c318a65601caa145be99da70bed2549), a disposable installation with one private starter map per account served the 100th account and failed on the 101st. The limit counted active maps across the installation, so one person's private maps could block another person's first visit. Opening a workspace also loaded eligible shared maps and participant names together.

Someone should be able to open and save their own map reliably as others join. Useful checks include testing thousands of fictional accounts, measuring what each view loads and checking whether the compass can show points before loading full maps.

Phase 1 development began on `feature/phase-1-scalability`. See the [scalability assessment](scalability-assessment.md) and [selective loading results](selective-loading.md) for the private and shared library tests. The compass still loads complete eligible maps before showing the points.
