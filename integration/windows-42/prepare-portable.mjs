// Applies a small, fail-closed portable-host overlay after apply.mjs.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
if (process.argv.length !== 3) throw new Error('Usage: prepare-portable.mjs PATH_TO_STREMIO_WEB');
const root = resolve(process.argv[2]);
function replace(path, needle, replacement) {
  const file = resolve(root, path);
  const old = readFileSync(file, 'utf8');
  if (old.split(needle).length !== 2) throw new Error('Unexpected upstream: ' + path);
  writeFileSync(file, old.replace(needle, replacement));
}
copyFileSync(resolve(here,'portable-launch.js'), resolve(root,'src/helloview-portable-launch.js'));
replace('src/index.js', "const appInfo = {", "require('./helloview-portable-launch');\n\nconst appInfo = {");
replace('src/index.js', "platform: globalThis.chrome?.webview ? 'desktop' : 'web',",
  "platform: location.origin === 'https://helloview-app.test' ? 'web' : globalThis.chrome?.webview ? 'desktop' : 'web',");
replace('src/common/Platform/shell/useShell.ts', 'const IPC = globalThis?.chrome?.webview;',
  "const IPC = globalThis.location.origin === 'https://helloview-app.test' ? undefined : globalThis?.chrome?.webview;");
replace('src/routes/Player/ReadOnlyEmbeddedPlayer.js',
  'return fixture ? <ReadOnlyEmbeddedPlayer key={fixture.key} params={params} fixture={fixture} /> : <NativePlayer />;',
  `return fixture ? <ReadOnlyEmbeddedPlayer key={fixture.key} params={params} fixture={fixture} /> :
    location.origin === 'https://helloview-app.test' ?
        <section style={{padding: 24}}><p>Questa build di collaudo riproduce soltanto i tre video originali HelloView.</p><button type="button" onClick={() => window.history.back()}>Indietro</button></section> :
        <NativePlayer />;`);
console.log('Portable source overlay applied; regular shell IPC disabled only at the fixed local origin.');
