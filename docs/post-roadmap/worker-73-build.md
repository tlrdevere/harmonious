# Reproducing the Worker 73 module offline

This historical check explains why a clean build of `e0c9edb` differed from the [deployed module](../post-roadmap-readiness.md#live-worker-and-public-routes). It does not prepare a rollback. Worker 73 ignores member blocks.

Run from the repository root on Linux with Node 24, Python 3 and the installed esbuild 0.25.12. Use a fresh directory under the ignored `build/` folder. The script uses only files from the recorded Git revision. It changes newline bytes in the temporary copy, preserving the original files and final newline positions. The ranges count from line 1 and include both ends.

```sh
(
set -eu
unset CLOUDFLARE_API_TOKEN
mkdir -p build
check_dir=$(mktemp -d build/reproduce-73.XXXXXX)
printf 'Reconstruction directory: %s\n' "$check_dir"
git archive e0c9edb060f97d4c084350148f6ab625a194429c dist scripts worker | tar -xf - -C "$check_dir"
cd "$check_dir"
node scripts/build-cloudflare.mjs
sha256sum build/cloudflare/worker.mjs
python3 - <<'PYTHON'
from pathlib import Path

whole = """
index.html outline.css outline-projection.mjs presentation-route.mjs
map-outline-ui.mjs comparison-outline-ui.mjs presentation-ui.mjs style.css
reasoning.css topic-focus-ui.mjs layout.mjs data.mjs
model.mjs facilitator-ui.mjs facilitation-presentation.mjs test-accounts-ui.mjs
account-ui.mjs adoption.mjs adoption-fulfillment.mjs adoption-ui.mjs
counterpart-ui.mjs reflection-ui.mjs interaction-application.mjs interaction-application-ui.mjs
interaction-ui.mjs discussion-ui.mjs reasoning-ui.mjs argument-dialogue-ui.mjs
argument-ui.mjs comparison-layout.mjs source-connections-ui.mjs compare-canvas.mjs
participation-ui.mjs library-ui.mjs node-actions.mjs workspace-ui.mjs
app.mjs beta-boot.mjs
""".split()
mixed = {
    "questionnaire-model.mjs": "194",
    "library.css": "1-6,20-66,69-251,255-258",
    "accounts.css": "24-34,36,39-54",
    "account-model.mjs": "1-9,11-27",
    "facilitation.mjs": "1-45,47-49",
    "workspace.mjs": "1-169,171-228",
    "definitions-ui.mjs": "2-16,18-21,23-39,41-42,44-55,57,71-72,80",
    "conversation-tree.mjs": "35-37,39-45,48-54,56,58,62",
    "discussion.mjs": "4,11-12,28-35,43,54,56-57,59-61,77-78,81-87,90-91,101,103-105,109-117,124-126,128,145-146,149,166,171,176-178,180-189,192-193,206,224-226,228-230,232-233",
    "reasoning-view.mjs": "1-8,10-134",
    "library-summary.mjs": "2-15,17-20,23-24,26-32",
}
for name in whole + list(mixed):
    path = Path('dist') / name
    data = path.read_bytes()
    assert b'\r' not in data
    lines = data.split(b'\n')
    selected = set()
    for group in mixed.get(name, '1-' + str(len(lines)-1)).split(','):
        bounds = group.split('-')
        selected.update(range(int(bounds[0]), int(bounds[-1])+1))
    for number in selected:
        lines[number-1] += b'\r'
    path.write_bytes(b'\n'.join(lines))
PYTHON
node scripts/build-cloudflare.mjs
sha256sum build/cloudflare/worker.mjs
)
```

| Build | Bytes | SHA-256 |
| --- | ---: | --- |
| Unchanged Git archive | 1,364,074 | `9ecc32427e8b4cb30865c368c0ccaea90451e64c668ab691ebc940e99c8f6087` |
| Reconstructed line endings | 1,376,078 | `2fcffe8c21b56cd6d6ee5be0c55ab059334781aec4b4b715e7b04d39748e6160` |

The two builds use the same Worker source. The embedded client includes 38 CRLF files, 11 mixed files and 29 unchanged files. The root path also embeds the index. Compare the SHA-256 of the reconstructed module directly with the recorded release. Keep normal release verification byte-for-byte.

For the [old-tab maintenance rehearsal](maintenance.md#repeat-locally), use the printed reconstruction directory from this subshell. Keep the reconstructed bundle under the ignored build directory.
