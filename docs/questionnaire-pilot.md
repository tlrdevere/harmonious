# Worldview questionnaire pilot

`feature/questionnaire-compass` adds an optional starting point for a map. The pilot uses the 30 statements and two-axis scoring key from the Harmonious Worldview Questionnaire Pilot Draft. Its instrument version is `us-pilot-v1`.

## Try it

1. Open **Maps → Create map**. Choose the questionnaire under **Start with**, or open your empty private starter map and select **Start questionnaire**.
2. Rate any of the 12 core statements. Expand **Additional questions** for the other 18. You can save your private draft and resume from the same map.
3. Submit and inspect the map. A response goes directly under its assigned frame. Neutral ratings and explanations without a rating both produce nodes. A completely skipped question produces none. Status Quo, Transformative Action and Goal State appear on the usual canvas and outline. **Philosophy** opens that map's fourth frame. Frame headings are present and their descriptions start blank.
4. On the Phase 3F development branch, open the same map and choose **Questionnaire results → Answer skipped questions**. Add any combination of ratings and notes, then select **Add answers**. Each new answer creates one node under its assigned frame. Previous edits, connections and the map's sharing setting stay in place. You can return as often as you like until all 30 are answered.
5. Edit the wording of a node or choose **Change my answer** to revise its rating or note. The compass uses the current ratings. It does not infer a new position from prose.
6. In **Questionnaire results**, share the map to make its answers, notes and eligible compass point visible to signed-in beta participants. Later saves with **Add shared answers** or **Save shared answer** are visible to them too. The owner can make the whole map private again. In a second account open **Map Library → Explore maps → Compass**. Select a point to read the answers and open the source map. Shared maps with insufficient scores are available in **List**. A point shared by multiple maps lets the reader choose among them.

## Scoring

The scale is 1 (strongly disagree) through 5 (strongly agree). Each axis uses up to three items. With at least two rated items, average the available contributions and multiply by five. A neutral rating counts toward coverage with a contribution of zero. An unrated item contributes neither a value nor coverage.

| Axis | Contributions, where r is the item's rating | Range |
| --- | --- | --- |
| Economic | 4 → 3 − r, 9 → r − 3, 11 → 3 − r | −10 left to +10 right |
| Social | 5 → r − 3, 6 → 3 − r, 10 → 3 − r | −10 libertarian to +10 authoritarian |

A point requires scores on both axes. The calculated coordinates retain full precision. The pilot's worked example displays economic −6.7 and social −3.3. Items outside these six still become map content.

## Release and preview

Run `python scripts/export-standalone.py` to build **review/Harmonious-questionnaire.html**. Its empty starter map and two fictional shared maps let reviewers try the questionnaire and discovery locally. Download the workspace file to keep changes across sessions.

The hosted account build also needs the questionnaire consent migration in `supabase/migrations/20261209000000_questionnaire_consent.sql`. Account writes save the map and its answer nodes together. Drafts and first submissions are private. The owner makes a separate choice to share a completed map. An independent copy retains the wording and starts without a questionnaire score.
