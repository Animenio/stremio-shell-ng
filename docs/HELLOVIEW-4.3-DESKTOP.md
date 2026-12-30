# HelloView 4.3 — Stremio Desktop fork (Windows x64, experimental)

This is the original Rust Windows desktop shell with its normal local
streaming server and libmpv player. It is not the previous standalone
.NET wrapper or a browser shortcut. The Web frontend is built from a
fixed upstream source revision, with two narrow route changes.
The original native player remains the default. Only external page links
returned by the installed matching addon can select the embedded route.

## Start

1. Close the official Stremio client (including the system tray) to avoid a
   competing local server, and extract the complete ZIP into its own folder.
2. Run `Avvia-HelloView-Desktop.cmd`. WebView2 Runtime must be installed.
   Do not copy the files over the official client. No installer or URI
   handler registration is included.
3. Check that the normal Stremio desktop interface, catalogues, settings,
   and streaming server are available. Install your existing addon from
   its real manifest through Stremio's ordinary Addons screen if necessary.
   The package does not guess the manifest URL or install the addon.
4. Only use sources you may access and embed. The selected external page
   stays in a sandboxed child WebView; the source decides whether it
   supports embedding and playback events. Original controls remain.
   Where supported, position is reported to Stremio's existing Player
   model, and the next open uses the documented resume parameter.
   There is no HLS extraction, proxy, provider injection or media conversion.

The bundled Desktop frontend has a separate WebView2 profile and a
separate single-instance pipe. The frontend is served by a static loopback-only origin at http://127.0.0.1:11479, with no proxy or remote fetch. The fixed port must be free; the fork refuses startup if it cannot bind. The origin differs from the earlier experimental virtual host, so sign-in may need to be repeated. Its original local server uses a separate settings file through the upstream SETTINGS_PATH option. It does not import login credentials.
Some standard native settings may still be shared with the official
client. This is an unsigned experimental debug build: do not use
personal credentials before reviewing and independently trusting the
build. The official automatic updater is deliberately disabled in bundled
Desktop mode to avoid replacing the fork. Official distribution is unchanged.

## Validation

Automated tests: linked movie/episode identity, malformed or foreign
links, separate episode progress, provider event origin/source validation.
The Windows workflow starts the compiled shell, original local streaming
server and actual WebView2, and requires native IPC handshake, app-ready and ready server settings from the Core model.
These are startup and data-only checks, not tests of provider streams
or account synchronization. Cross-device continuity requires support
from the actual provider, the ordinary Stremio account machinery and
compatible clients. Windows only; a repository update cannot modify
official Stremio apps on phones, TVs, or other devices.
