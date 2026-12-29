# HelloView 4.1 alpha — WebView2 embedded-player adapter

Separate experimental Windows branch. The stable HelloView 4.0 package and its native account launch path are unchanged. This **is not VixSrc integration**, is not an official Stremio release and is unsigned. The adapter exercises the documented read-only `PLAYER_EVENT` schema on three original, silent, 75-second synthetic clips. It does not retrieve VixSrc pages, media, tokens, playlists, or any other third-party content. Its distinct `HV_DEMO_COMMAND` seek protocol is implemented only by our fixture: the VixSrc guide does not document such a command interface. A real external provider requires an authorized embed and a compatible documented control interface. Do not circumvent source restrictions.

## Windows test

1. Extract the entire ZIP; do not overwrite official Stremio. `Avvia-adattatore.cmd` opens a separate isolated WebView2 window in the fork process. The runtime must be available. Do not bypass Windows security warnings.
2. Select Film or a specific episode and use the video controls to play. The elapsed time and duration are read from the embedded player's events. Four buttons jump -30, -10, +10, +30 seconds directly through the demo player's own control API (no page refresh, proxy, stream extraction or transcoding). Buttons stay disabled until a valid event is received. A jump is clamped to 0/duration minus 0.1 s, and the reported position updates after the player's event.
3. Try film 25 s, episode 1 11 s, episode 2 42 s. Switch or close/reopen the adapter: each clip retains its own millisecond position. The host writes snapshots approximately every 3 s and on ordinary close. Abrupt termination or closing while a seek has not yet been acknowledged may lose the latest seconds. Switching clips or reopening the adapter loads a fresh iframe with `startAt`; seek buttons do not reload it.
4. Check fullscreen, resize, keyboard focus, pause and the four seek controls. Try failed connectivity: no arbitrary or fallback third-party URLs. `Ricarica` retries the same approved clip.
5. The separate commands `Installa-demo-nativa.cmd`, `Apri-film-nativo.cmd`, `Apri-serie-nativa.cmd`, `Apri-episodio-1.cmd`, `Apri-episodio-2.cmd` still open the existing official Stremio native account demo. They are **not** the WebView2 adapter. The manifest still points at version 3.2.0 of the original stream addon; the new adapter fixture is additive.

## Progress and isolation

The Windows adapter records local demo progress in `%LOCALAPPDATA%\HelloView4\playback-progress.json` (same three keys as the old isolated demo). Its WebView2 profile is distinct (`WebView2Adapter41`); do not run two isolated demo binaries concurrently. The browser test console saves only its own synthetic progress in its browser local storage. Neither receives, reads or writes Stremio account credentials or changes Stremio cloud history. An embedded external player's cloud synchronization is **not implemented**; a supported host integration into Stremio Core would be required. The existing official native playback uses Stremio's own progress independently.

The local parent permits only the exact HTTPS fixture origin/path and bounded `clip`/`startAt` parameters, blocks top-level external navigation, unexpected frame navigations, popups and requested permissions. An iframe is recreated per content change. The parent matches message origin, actual current iframe window, numeric video ID, allowed event and bounded VOD numbers. Stale or foreign events cannot change progress. The parent sends only four allowed seek deltas and pause for the synthetic player using the exact target origin. The public child emits synthetic telemetry to its immediate parent only; an opaque `about:blank` WebView2 parent needs wildcard target origin for these non-secret fixture events. No bridge to Stremio WebUI or native host objects is exposed.

## Server and browser check

The additive routes exist only when `ENABLE_DEMO=true` on Render. `/adapter-demo/status` reports the fixture contract; `/adapter-demo/console` hosts the same parent script for a browser-only test. The browser console is not evidence of Windows WebView2 compilation, persistence, fullscreen, or Stremio account synchronization.

- Fixed routes: `/adapter-demo/player?clip=movie&startAt=0`, `/adapter-demo/player.js`, `/adapter-demo/console`, `/adapter-demo/status`.
- No arbitrary URL, provider credentials, external media, proxy or scraping.
- `node --test tests/helloview_demo.test.cjs` exercises the adapter; Windows CI builds and tests the fork. Backend `npm test` includes old manifest and streaming regressions and the new HTTP/command fixture tests.

## 4.1.1 — startup hotfix

The Windows shell now navigates directly to the exact, previously tested HTTPS console rather than using `NavigateToString`. It waits for the actual DOM and the snapshot interface before showing the WebView2 controller. A native status label, a startup timeout and a retry button make startup failures visible. `adapter-startup.log` in `%LOCALAPPDATA%\HelloView4` records only startup phases and error status (no credentials or third-party watch history). The separate `WebView2Adapter411` profile receives the old validated 3-clip seed in its local storage only if empty, without uploading progress. The console uses its own local storage as before; the Rust host continues to save validated local snapshots. A Windows CI smoke test launches the compiled executable using a fresh temporary profile, loads the real HTTPS console, exercises +10/-10 in the embedded synthetic player, and checks its reported position and unchanged iframe URL. It must pass before publishing the Windows ZIP. The normal native account launchers and Render manifest remain unchanged.
