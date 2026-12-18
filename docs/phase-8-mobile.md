# Phase 8 · Phone access

**Recommendation.** Test the current website from a phone’s home screen before funding native applications. The main phone tasks are building a map in Outline, returning to a node conversation and reading Activity. These already share one signed-in web client and one set of permission checks. We have no physical-device or participant evidence yet that installing a native binary would resolve an unmet need.

## What changed on the development branch

The [account build](../scripts/client-assets.mjs) now advertises a [web app manifest](../dist/harmonious.webmanifest) and square PNG versions of the supplied Harmonious logo. The manifest requests a standalone window where supported. It starts at the current site’s root, with no map, person, community, conversation or sign-in code embedded in the address. A bookmark or app icon can therefore be reused after sign-out or an account change.

The normal session check still runs on launch. Fresh phone layouts use Outline. The app still needs a connection to open a workspace or save. We added no service worker, offline copy of participant data, push delivery, app store account or analytics. The standalone file demos are independent of the online launch metadata. This work has not been deployed.

## Test on real phones before recommending installation

Use an approved HTTPS test origin and disposable accounts when available. Record OS, browser, screen size and whether the home screen entry opens in its own window or a browser tab. Browser labels can vary by version.

| Device | Try | Check |
| --- | --- | --- |
| iPhone, Safari | Share → Add to Home Screen. Choose to open as a web app if offered. | Logo, app title, top and bottom screen edges, rotation, larger text, VoiceOver and returning from Mail to enter a sign-in code. |
| Android, Chrome | Browser menu → Install app or Add to Home screen if offered. | Icon crop, text scaling, TalkBack, keyboard, Android Back, and switching between the browser, an email app and the installed view. |

1. Add the icon while viewing a specific map. Open the icon from the home screen. Check that a fresh launch goes to the account entry point and does not replay a private link. A resumed window may still show its previous screen.
2. Try signed out, signed in and after signing out again. Check whether the installed window shares the browser session. A separate sign-in can be legitimate. Confirm that another account cannot read the first account’s maps or alerts.
3. Add and edit a child in Outline, then ask a question on a node. Follow an Activity alert into its reply, open a cited node and return. Confirm the keyboard leaves the current action visible and Back does not silently discard a draft.
4. Switch apps with a draft in progress. Restore a connection after a failed save and verify what survived, that the failure was visible and that a retry saved only once. Repeat after the OS closes the window. Do not assume an unsaved draft survives process termination.
5. Revoke sharing or end membership from the other session. Return and refresh. Verify revoked content and private conversation excerpts disappear. Record any stale content visible during resume as a separate finding.
6. Repeat the same tasks in a normal browser tab. Keep only the observed task, failure and device details. Do not include participant text or phone screenshots containing real information.

## Native options if a need is demonstrated

| Observed need | Next experiment | Decision before release |
| --- | --- | --- |
| A faster way to open Harmonious | Compare the home screen entry with a browser bookmark on both platforms. | If both reach the right account and preserve work equally well, keep web delivery. |
| Important replies are missed | Test whether in-app Activity or an opt-in notification would help. Use fictional alerts with generic lock-screen text and recheck access on open. | Choose permissions, revocation, delivery and privacy rules separately. The current app sends no device alerts. |
| A required OS feature is unavailable on the web | Prototype that single task with an iOS or Android host around the existing web UI. Test same-origin session handling, verified links, navigation, files and sign-out before expanding. | Review native bridge permissions, platform distribution rules, signing and maintenance costs. An embedded browser alone does not establish store eligibility. |
| Browser limits repeatedly block core authoring or accessibility | Compare one native Outline editing flow with the same browser flow using identical tasks and the existing server-side access model. | A separate Swift or Kotlin client would need its own secure session design, compatibility tests and ongoing release support. |
| Editing without connectivity is essential | First define draft ownership, expiry, device protection, conflicting edits and access revocation. Test loss and recovery using fictional data. | This needs a separate data policy across clients. Installing an icon does not provide offline sync. |

Only revisit store enrollment, fees or distribution after deciding that a native feature warrants the ongoing work. None was requested or purchased here.

## Local evidence

- [Home screen browser test](../tests/home-screen-browser.test.mjs) ran Chromium with 320 and 390 pixel touch layouts. It parsed the manifest, decoded all icons, reached the signed-out gate or signed-in Outline, and observed no new writes, service worker registrations or Cache Storage entries.
- [Worker build checks](../tests/account-build.test.mjs) compare exact asset bytes, MIME types, dimensions, headers and method restrictions, and exclude these assets from the standalone demo. Both normal and strict-save packages also served the manifest and three PNGs byte-for-byte in local workerd.
- The PNGs use the existing [logo](phase-3a/assets/logo.webp), centered on white in a 156-pixel square before sizing to 180, 192 and 512 pixels. The build uses the checked-in assets and requires no additional dependency.

These checks cover delivery and emulated layouts. Whether a browser offers installation, session continuity after icon launch, native accessibility and OS navigation still require the real-device walkthrough.
