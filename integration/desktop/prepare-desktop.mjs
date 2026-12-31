// Keep the genuine Desktop shell IPC and native player. Enable only the
// installed addon's external-page route at the bundled Desktop origin.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
if (process.argv.length !== 3) throw new Error('Usage: prepare-desktop.mjs STREMIO_WEB_PATH');
const root = resolve(process.argv[2]);
const desktop = "globalThis.location.origin === 'http://127.0.0.1:11479' && !!globalThis.chrome?.webview";
function replace(path, needle, replacement) {
  const file = resolve(root, path);
  const old = readFileSync(file, 'utf8').replaceAll('\r\n','\n');
  if (old.split(needle).length !== 2) throw new Error('Unexpected upstream overlay: ' + path);
  writeFileSync(file, old.replace(needle, replacement));
}
// With quitOnClose the desktop App used to quit while the Player's
// asynchronous Unload was still queued. Share the tray's exit handshake.
replace('src/App/App.js',
  "if (profile.settings?.quitOnClose && shell.state.windowClosed) {\n            shell.send('quit');\n        }",
  `if (profile.settings?.quitOnClose && shell.state.windowClosed) {
            if (window.dispatchEvent(new Event('helloview-exit', { cancelable: true }))) {
                shell.send('quit');
            }
        }`);
replace('src/routes/Player/ReadOnlyEmbeddedPlayer.js',
  'const fixture = identifyLinked(params, decoded, profile.addons) ?? identifyDemo(params, decoded);',
  `const fixture = (${desktop}) ? identifyLinked(params, decoded, profile.addons) : null;`);
replace('src/routes/Details/Streams/useStreamPlay.ts',
  'const embeddedHref = linkedEmbedRoute(stream, videoId, profile.addons) ?? externalEmbedRoute(stream, videoId);',
  `const embeddedHref = (${desktop}) ? linkedEmbedRoute(stream, videoId, profile.addons) : null;`);
// This readiness signal is accepted only by the fork's explicit smoke mode.
// The actual Core streaming-server model must have loaded server settings.
replace('src/App/ShellOpenHandler.ts',
  '    useEffect(() => {\n        if (pendingTorrent === null || streamingServer.settings === null',
  `    useEffect(() => {
        if ((${desktop}) && initialized) {
            send('helloview-desktop-core-state', {
                state: streamingServer.settings?.type || 'none',
                error: streamingServer.settings?.type === 'Err'
                    ? (JSON.stringify(streamingServer.settings.content) || '').slice(0, 400) : null,
                selected: streamingServer.selected?.transportUrl || null,
            });
        }
    }, [initialized, streamingServer.settings, streamingServer.selected?.transportUrl, send]);

    useEffect(() => {
        if (pendingTorrent === null || streamingServer.settings === null`);
console.log('Native Desktop overlay: existing IPC preserved, only existing addon page links routed.');
