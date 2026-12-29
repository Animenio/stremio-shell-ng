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
const original = readFileSync(playerPath);
const sha = createHash('sha256').update(original).digest('hex');
if (sha !== '8327109724bdb491b15592ade994ccb81e906ac7539acfb0c9a1340c442ec1a9') {
  throw new Error('Unexpected upstream Player.js; use pinned upstream commit, fresh checkout');
}
const oldExport = 'module.exports = withCoreSuspender(Player, PlayerFallback);';
const source = original.toString('utf8');
if (source.split(oldExport).length !== 2) throw new Error('Cannot patch Player route');
const directory = resolve(playerDir, 'helloview-readonly');
const component = resolve(playerDir, 'ReadOnlyEmbeddedPlayer.js');
if (existsSync(component) || existsSync(directory)) throw new Error('Refusing to overwrite an existing overlay');
mkdirSync(directory);
copyFileSync(resolve(here, 'ReadOnlyEmbeddedPlayer.js'), component);
copyFileSync(resolve(here, 'demo-selection.mjs'), resolve(directory,'demo-selection.mjs'));
for (const name of ['host-session.mjs','playback-bridge.mjs']) {
  copyFileSync(resolve(here, '../authorized-embed', name), resolve(directory,name));
}
writeFileSync(playerPath, source.replace(oldExport,
  "const withHelloViewReadOnly = require('./ReadOnlyEmbeddedPlayer');\nmodule.exports = withCoreSuspender(withHelloViewReadOnly(Player), PlayerFallback);"));
console.log('Pinned Player route patched; all other stream routes retain native playback.');
