# Dependency review

## December 15, 2026

**The updated lockfile returned zero known npm advisories.** The [initial Phase 1F check](security-assessment.md#dependency-evidence) returned five high and four moderate advisories. The owner approved updating Wrangler and repeating the check. The dependency change is `a83ef9c` on `feature/phase-1-scalability`.

| Development tool | Before | After |
| --- | --- | --- |
| Wrangler | 4.151.3 | 4.173.1 |
| Miniflare | 5.20261019.1-beta | 5.20261208.1 |
| workerd | 1.20261019.1 | 1.20261208.1 |
| undici | 7.29.1 | 8.13.1 |
| ws | 8.21.0 | 8.23.1 |

Wrangler was the only direct dependency changed. Its updated dependency tree supplies both fixes without additional overrides. The existing scoped esbuild override and the application builder remain unchanged. Wrangler and Miniflare require Node 22.19.0 or later. Harmonious development and release checks use Node 24.

### Advisory results

At 20:57 UTC npm's bulk advisory endpoint returned HTTP 200 with an empty advisory object. The request included only 150 public npm package names and their exact locked versions, covering 178 distinct name/version pairs across 205 lockfile entries. This includes packages for other platforms. The request excluded the project name, dependency tree, source, credentials and participant data. Automatic audits remain disabled.

Every resolved copy of undici and ws was also checked locally against the nine earlier affected ranges. None matched. This is a point-in-time comparison. npm still reports deprecations for the two legacy esbuild-kit packages and node-domexception. npm 11.19.1 also warns that the esbuild and workerd installation scripts have no explicit allowScripts decisions. No install policy was changed.

- Updated lockfile SHA-256 `bac2cf5d519cc1fae01d63ef646e0cb11e5de2007a7831f343c99023f1c0afab`
- Ignored local response `build/wrangler-npm-2026-12-15T20-57-29.462Z.json`

### Compatibility checks

- **96/96 local release checks passed** with the updated dependencies. The ignored report is `build/verification/2026-12-15T20-57-07-632Z-118024/summary.json`. Hosted CI was not run.
- A clean locked installation and `npm ls --all` passed on Linux with Node 24.22.3. A separate offline Windows x64 installation dry run resolved the platform packages. Windows executables were not run.
- The [tooling suite](../tests/tooling.test.mjs) passed, including both TypeScript loader paths, SQLite migration generation and execution, and Wrangler's deployment dry run.
- The JavaScript packaged by Wrangler's dry run matched the previous Phase 1F dry run byte for byte. Both produced SHA-256 `8c4401da16852aeaa02330601fb8700cf9b2f5d42c49e91f99b8b452746564a8`.
- The [local emulator check](../scripts/measure-worker.mjs) opened workspaces, loaded Activity and saved a private map with fictional datasets of 101, 1,000, 10,000 and 100,000 maps. At the largest size, both opening and save validation used 11 pages.
- The [standalone preview checks](../scripts/check-preview.mjs) passed on the questionnaire, compass and discussion examples at both 390 and 1366 pixels.
- The rebuilt Worker matched the pre-update Phase 1F artifact byte for byte, SHA-256 `ab6c07fbce97e76fe161c20e8a507735f13a41ddf394feb35c730e39bedf19ab`. This comparison covers the development branch. The separate historical Worker 73 digest discrepancy remains open for release review. No live deployment or database change was made.

## October 21, 2026

The owner authorized a focused maintenance pass while preserving the current technology stack and user-facing behavior. This supersedes the outstanding findings from the September 11 review. Review date uses America/New_York; the evidence timestamps are October 22 UTC.

### Findings and fixes

A fresh request to npm's bulk advisory endpoint checked **105 unique package names** and their locked versions. It returned **13 advisories across three dependencies**. The same check after the updates returned **zero known advisories**. This is a point-in-time dependency check, not a guarantee against unknown vulnerabilities.

| Dependency | Before | After | Remediation |
| --- | --- | --- | --- |
| esbuild under Drizzle's legacy loader | 0.18.20 | 0.25.12 | Scoped override for `@esbuild-kit/core-utils` to the already-pinned root esbuild using `$esbuild`. |
| sharp under Cloudflare's local emulator | 0.35.2 | 0.35.5 | Wrangler 4.130.0 → 4.151.3 brings Miniflare 5.20261019.1-beta and patched sharp/libvips binaries. |
| undici under the same emulator | 7.29.0 | 7.29.1 | Included by the Wrangler/Miniflare update. |

The main esbuild version, Drizzle Kit/ORM, Playwright and PGlite remain pinned at their existing versions. No runtime settings, database schemas, production data, application source or user interfaces were changed. The stable Drizzle Kit release still uses the deprecated legacy loader, so the scoped override is retained and covered by executable tests. Remove that override when an adopted stable upstream release no longer requires it; the deprecated-loader notices are not outstanding advisories from this scan.

The findings addressed were:

- esbuild: [development-server response disclosure](https://github.com/evanw/esbuild/security/advisories/GHSA-67mh-4wv8-2f99).
- sharp: [libheif vulnerabilities](https://github.com/lovell/sharp/security/advisories/GHSA-rgj7-g3m4-5g8c) and [librsvg vulnerability](https://github.com/lovell/sharp/security/advisories/GHSA-wq5f-xc86-pv6w).
- undici: [WebSocket decompression error](https://github.com/nodejs/undici/security/advisories/GHSA-3wwx-pv8p-q78v), [orphaned retry response](https://github.com/nodejs/undici/security/advisories/GHSA-pmjh-fq2x-6v4x), [retry response splitting](https://github.com/nodejs/undici/security/advisories/GHSA-r53p-7pc4-xj5r), [unrequested subprotocol](https://github.com/nodejs/undici/security/advisories/GHSA-rfgv-xxqx-mfg5), [unbounded decompression](https://github.com/nodejs/undici/security/advisories/GHSA-3xpg-4rpp-hhhm), [cached cookies](https://github.com/nodejs/undici/security/advisories/GHSA-2jfj-6hjv-fm6j), [response truncation](https://github.com/nodejs/undici/security/advisories/GHSA-2gqq-gqf2-x968), [TLS validation bypass](https://github.com/nodejs/undici/security/advisories/GHSA-w293-vg96-wgc3), [unsafe-method caching](https://github.com/nodejs/undici/security/advisories/GHSA-8436-99hf-9mmv), and [WebSocketStream close handling](https://github.com/nodejs/undici/security/advisories/GHSA-rx4f-c7p8-82vq).

These packages are development tools. The previous review found no use of the vulnerable development-server or image-decoding features in the deployed application. They are not bundled into its Worker.

### Disclosure scope

The September 11 authorization was reaffirmed for this maintenance pass on October 21. Only package names and exact versions were submitted in the audit request body. No source files, project name, map/account data or credentials were included. The service still receives ordinary request metadata. The script calls the bulk endpoint directly and fails on an error; it does not fall back to sending the full dependency tree. See [npm's endpoint documentation](https://docs.npmjs.com/cli/v11/commands/npm-audit/#audit-endpoints).

Automatic install audits and automatic deployment remain disabled. No new scheduled audit or reminder was created. Future reviews should preserve this limited disclosure scope and revisit it before changing providers or sending additional information.

### Verification

- Source: `04f600eedd8d08bc6bad8bcd26c840bf55e8b7dc` on `redesign/node-interactions`.
- **68/68 local checks passed**, report `build/verification/2026-10-22T01-24-36-599Z-32236/summary.json`.
- **68/68 hosted checks passed** from a clean Linux install on the same source: [Release checks](https://github.com/tlrdevere/harmonious/actions/runs/39705542929), completed October 21 at 9:29 PM EDT (October 22, 01:29 UTC).
- New `tests/tooling.test.mjs` exercises both legacy-loader TypeScript transforms, unchanged-schema generation, a disposable generated SQLite migration that is actually executed, and a Cloudflare deployment dry run.
- Local Miniflare/workerd smoke check passed for the homepage, a client module, safe unconfigured sign-in behavior, and private-configuration protection.
- Clean installation and dependency-tree validation passed. Audit evidence: `build/maintenance-audit-before.json` and `build/maintenance-audit-after.json`; hosted evidence: `build/maintenance-hosted-verification-evidence.json`.
- The rebuilt application is byte-for-byte identical to the prior Worker: SHA-256 `c5016920e74adbb37c2ce80f0047db54704a612ca58830bf100fec75ba21978b`. Live verification also matched all 64 client files and the homepage, configured sign-in, account access checks, and security headers.
- **No production deployment or database migration was needed. Worker 70 remains live.** This maintenance item is complete; routine future dependency checks remain normal upkeep.
