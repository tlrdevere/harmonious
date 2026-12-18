# Phase 8 · Trying an outline before creating a map

[Save the offline study](https://github.com/tlrdevere/harmonious/raw/8221448b0ac51fbb4948a6b46c9afaed6d5dcfe5/docs/phase-8/outline-study.html) and open it in a browser. This is a separate experiment for the [worldview building proposal](next-work-plan.md#worldview-building). It starts with fictional library hours. It runs without an account or network connection and has no access to the map editor, workspace backups or production data.

## Try it

1. Paste an outline into the draft or open a UTF-8 `.txt` or `.json` file. Opening a valid file replaces the draft. An invalid file leaves the draft intact.
2. Choose **Preview**. Check each idea’s frame and level. Select an idea to edit its title, or use **Indent** and **Outdent** to move the current line. Preview again to check the result.
3. Download either format and open it again in the study. Compare the titles, order and nesting. Reloading the page starts over. Anyone with a downloaded file can read it.

![The draft and preview show the frame and nesting of each fictional idea.](phase-8/outline-study.png)

## What survives the round trip

Use any of `# Status Quo`, `# Transformative Action` and `# Goal State` once each, in any order. Include at least one idea under each heading. Use two spaces or a tab per level. The study normalizes whitespace around titles, indentation and blank lines.

```text
# Goal State
- A place to study after work
  - A quiet reading room
```

The equivalent version 1 file uses `status`, `action` or `goal` for each frame and lists ideas in outline order. Each child belongs to the nearest preceding idea one level up.

```json
{
  "format": "harmonious-outline",
  "version": 1,
  "frames": [{
    "frame": "goal",
    "nodes": [
      {"depth": 1, "title": "A place to study after work"},
      {"depth": 2, "title": "A quiet reading room"}
    ]
  }]
}
```

Limits for this experiment are 300 ideas, eight levels and 600 Unicode code points per title. The input and both download formats must each fit within 256 KiB. Unknown fields, unsupported versions and skipped levels are rejected.

Only frame placement, nesting, order and single-line titles are represented. Descriptions, connections, attribution, visibility, IDs, media and conversations are outside this format. A later account import would need a decision on preserving those details and explicit owner review before creating a private copy. This study cannot save, restore or share a map.

Run `node tests/outline-study-browser.test.mjs` in the prepared environment. The test serves the study through an intercepted local HTTP request, exercises keyboard and touch editing at desktop and phone widths, reopens both downloads and checks malformed inputs, browser storage and unexpected requests.
