// Apply the source overlay only to the reviewed, pinned upstream Player.js.
// The native route remains unchanged for all other video selections.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
if (process.argv.length !== 3) throw new Error('Usage: node apply.mjs PATH_TO_STREMIO_WEB');
const root = resolve(process.argv[2]);
const playerDir = resolve(root, 'src/routes/Player');
const playerPath = resolve(playerDir, 'Player.js');
const original = readFileSync(playerPath,'utf8').replaceAll('\r\n','\n');
const sha = createHash('sha256').update(original).digest('hex');
if (sha !== '8327109724bdb491b15592ade994ccb81e906ac7539acfb0c9a1340c442ec1a9') {
  throw new Error('Unexpected upstream Player.js; use pinned upstream commit, fresh checkout');
}
const streamPlayPath = resolve(root, 'src/routes/Details/Streams/useStreamPlay.ts');
const streamPlayOriginal = readFileSync(streamPlayPath,'utf8').replaceAll('\r\n','\n');
if (createHash('sha256').update(streamPlayOriginal).digest('hex') !== '01e445323d10693475c48ff53ddba12412b20cebb8c17999a7b9f8bfdf9fdd8d') {
  throw new Error('Unexpected upstream useStreamPlay; use pinned upstream commit, fresh checkout');
}
let streamPlay = streamPlayOriginal.toString('utf8');
function replaceStreamHook(from, to) {
  if (streamPlay.split(from).length !== 2) throw new Error('Cannot patch stream click hook');
  streamPlay = streamPlay.replace(from, to);
}
replaceStreamHook("import useToast from 'stremio/common/Toast/useToast';",
  "import useToast from 'stremio/common/Toast/useToast';\nimport { externalEmbedRoute } from '../../Player/helloview-readonly/demo-selection.mjs';\nimport { linkedEmbedRoute } from '../../Player/helloview-readonly/linked-selection.mjs';\nimport { useProfile } from 'stremio/common';");
replaceStreamHook("    const deepLinks = stream?.deepLinks;",
  "    const deepLinks = stream?.deepLinks;\n    const profile = useProfile();\n    const embeddedHref = linkedEmbedRoute(stream, videoId, profile.addons) ?? externalEmbedRoute(stream, videoId);");
replaceStreamHook("        const externalPlayer = deepLinks?.externalPlayer;",
  "        if (embeddedHref) return { href: embeddedHref, target: undefined, download: undefined, external: false };\n        const externalPlayer = deepLinks?.externalPlayer;");
replaceStreamHook("    }, [deepLinks, platform.name, serverOffline]);",
  "    }, [deepLinks, platform.name, serverOffline, embeddedHref]);");
replaceStreamHook("        if (playerType !== null) {",
  "        if (playerType !== null && !embeddedHref) {");
replaceStreamHook("stream, toast, onPlay, serverOffline, t]);",
  "stream, toast, onPlay, serverOffline, embeddedHref, t]);");
const oldExport = 'module.exports = withCoreSuspender(Player, PlayerFallback);';
const source = original.toString('utf8');
if (source.split(oldExport).length !== 2) throw new Error('Cannot patch Player route');
const directory = resolve(playerDir, 'helloview-readonly');
const component = resolve(playerDir, 'ReadOnlyEmbeddedPlayer.js');
// Derive the embedded hook from the pinned original. Native usePlayer.js
// and its callers do not receive the staged episode behavior.
const embeddedHook = resolve(playerDir, 'useLinkedPlayer.js');
const hook = readFileSync(resolve(playerDir,'usePlayer.js'),'utf8').replaceAll('\r\n','\n');
const state = "const player = useModelState({ model: 'player', action, map });";
const tail = 'nextVideo, syncSubtitles];';
if (existsSync(embeddedHook) || hook.split(state).length !== 2 || hook.split(tail).length !== 2) {
  throw new Error('Unexpected upstream player hook');
}
if (existsSync(component) || existsSync(directory)) throw new Error('Refusing to overwrite an existing overlay');
mkdirSync(directory);
writeFileSync(embeddedHook, hook.replace(state,
  `const { stageEpisode } = require('./helloview-readonly/linked-selection.mjs');
    const [initial, guard] = React.useMemo(() => stageEpisode(action, core.transport), [action]);
    const player = useModelState({ model: 'player', action: initial, map });`)
  .replace(tail, 'nextVideo, syncSubtitles, guard];'));
copyFileSync(resolve(here, 'ReadOnlyEmbeddedPlayer.js'), component);
copyFileSync(resolve(here, 'demo-selection.mjs'), resolve(directory,'demo-selection.mjs'));
copyFileSync(resolve(here, 'linked-selection.mjs'), resolve(directory,'linked-selection.mjs'));
for (const name of ['host-session.mjs','playback-bridge.mjs']) {
  copyFileSync(resolve(here, '../authorized-embed', name), resolve(directory,name));
}
writeFileSync(playerPath, source.replace(oldExport,
  "const withHelloViewReadOnly = require('./ReadOnlyEmbeddedPlayer');\nmodule.exports = withCoreSuspender(withHelloViewReadOnly(Player), PlayerFallback);"));
writeFileSync(streamPlayPath, streamPlay);
console.log('Pinned Player route and first-party external-link click hook patched; other streams unchanged.');
