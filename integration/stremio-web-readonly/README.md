# HelloView 4.2 — read-only embedded player (source overlay)

This replaces the proposed external seek buttons with the embedded player's
own original controls. No command is sent to the iframe. A separate experimental
Stremio Web frontend is necessary: the WebView2 standalone 4.1.1 console does
not share the official active Player model.

**Scope and status:** source-level integration and local unit tests. Only the
user's existing, original, silent 75-second movie and episodes 1/2 are enabled.
VixSrc and all other external providers are NOT enabled; no third-party films,
music, streams, player pages, or credentials are fetched. Real use of a
provider requires permission to embed the relevant content and a compatible
documented telemetry contract. No production deployment or account test is
performed by this overlay.

## Design

The GPL-2.0 Stremio Web source at commit
`6396c4ca9a843a27a15459abc8bcca665d8f59b8` provides the native `usePlayer`
hook. The new route uses that hook directly. It embeds only the exact existing
HTTPS MP4 demo source with matching manifest, catalog item, video and the
active Core selection. All other streams, including HLS, retain the native
route. It validates origin, iframe WindowProxy, video id, bounds, and active
session; a new frame is mounted for each item/episode. On leaving the route,
the listener and iframe are removed. Stremio's existing hook performs its
ordinary Player actions:

- actual time in milliseconds → TimeChanged
- seeked → Seek followed by TimeChanged, including paused seek
- play/pause → PausedChanged
- valid near-end event → Ended

The resume offset comes from the matching Core library item, not independent
browser local storage. The existing original test player supports a startAt
parameter. No claim is made that any external provider implements this same
resume capability. The iframe has no popup or top-level navigation permission,
with native child fullscreen allowed. No direct account API is called.
The frontend intentionally does not auto-play a following episode; choose
the next one in the normal details view. No native Stremio casting, subtitles,
audio menu, or keyboard shortcuts are promised in the embedded mode: the
embedded player owns playback and its controls.

## Build and verification

In a fresh local checkout of the exact upstream source:
```sh
git clone https://github.com/Stremio/stremio-web.git
git -C stremio-web checkout 6396c4ca9a843a27a15459abc8bcca665d8f59b8
node integration/stremio-web-readonly/apply.mjs stremio-web
cd stremio-web
pnpm install --frozen-lockfile
pnpm run build
```

The overlay applies to the verified SHA-256 of upstream Player.js and fails
closed on drift. The Windows shell already supports selecting a separate
WebUI through `--webui-url`; packaging a reviewed build and serving it over a
separate trusted HTTPS origin is a subsequent integration step. Do not point
the official client at an unreviewed web build or reuse its signed-in profile.
Keep the stable binary and deployment until an actual build, WebView2 runtime
smoke test and security review succeed. Do not enter real credentials into an
unreviewed build.

Local automated tests:
```sh
node --test integration/authorized-embed/*.test.mjs integration/stremio-web-readonly/*.test.mjs tests/helloview_demo.test.cjs
```
The source verification workflow compiles the pinned upstream frontend, but
does not run Windows, authorize a provider, deploy a package, or log into an
account. Unit tests use fake Core callbacks / event senders. A successful build
is not sufficient for cloud-sync acceptance. Still validate with real Core
and the actual WebView2 host: exact demo MP4 selection, start/resume, play/pause,
native timeline forward/backward scrubbing while playing and paused, stale frame
rejection on switching episodes, near-end completion, fullscreen, and account
resume on an independent device. Event ordering during forward seeking also
requires runtime verification; a delayed timeupdate before seeked must not
incorrectly mark a video watched. The earlier confirmed native demo account
test does not establish synchronization of this new embedded path.

## 4.2 externalUrl direct handoff

The pinned Details stream-selection hook now recognizes only the exact
first-party demo `externalUrl` with its corresponding Core-generated player
deep link, addon manifest identity, and selected movie/episode. It uses
the existing internal player route, not a browser target, and does not
mark the item watched just because the external link was clicked. The
read-only overlay checks the active model again and loads the original
`selected.stream.externalUrl`, with only the first-party documented
`startAt` resume parameter adjusted when needed. The Windows guest toolbar
reads the actual addon HTTP stream response and selects that external link.
The prior MP4 path remains supported in the overlay. Other external links
remain unchanged outside the restricted portable guest build.

The runtime smoke must now verify the exact externalUrl in the real Core
selection and forward/backward seek plus resume. No VixSrc media is enabled;
no extraction, transcoding, scraping or account login takes place.
