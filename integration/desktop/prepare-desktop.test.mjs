import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const patch = fileURLToPath(new URL('./prepare-desktop.mjs', import.meta.url));
test('Desktop overlay excludes test routes and leaves native platform/IPC unchanged', () => {
    const root = mkdtempSync(join(tmpdir(), 'helloview-desktop-'));
    const files = {
        'src/App/App.js': "if (profile.settings?.quitOnClose && shell.state.windowClosed) {\n            shell.send('quit');\n        }",
        'src/routes/Player/ReadOnlyEmbeddedPlayer.js':
            'const fixture = identifyLinked(params, decoded, profile.addons) ?? identifyDemo(params, decoded);',
        'src/routes/Details/Streams/useStreamPlay.ts':
            'const embeddedHref = linkedEmbedRoute(stream, videoId, profile.addons) ?? externalEmbedRoute(stream, videoId);',
        'src/App/ShellOpenHandler.ts': '    useEffect(() => {\n        if (pendingTorrent === null || streamingServer.settings === null',
        'src/common/Platform/shell/useShell.ts': 'const IPC = globalThis?.chrome?.webview;',
        'src/index.js': "platform: globalThis.chrome?.webview ? 'desktop' : 'web',",
    };
    try {
        for (const [file, text] of Object.entries(files)) {
            mkdirSync(dirname(join(root,file)), { recursive:true });
            writeFileSync(join(root,file),text);
        }
        execFileSync(process.execPath,[patch,root]);
        for (const [file, text] of Object.entries(files)) {
            const result = readFileSync(join(root,file),'utf8');
            if (file.includes('Platform') || file === 'src/index.js') assert.equal(result,text);
            else if (file === 'src/App/App.js') {
                assert.match(result, /helloview-exit/);
                assert.match(result, /cancelable: true/);
                assert.match(result, /if \(.*dispatchEvent.*\) \{\s+shell.send\('quit'\)/);
            }
            else if (file.includes('ShellOpenHandler')) {
                assert.match(result, /helloview-desktop-core-state/);
                assert.match(result, /streamingServer.settings\?\.type/);
            }
            else {
                assert.match(result,/http:\/\/127\.0\.0\.1:11479/);
                assert.match(result,/globalThis\.chrome\?\.webview/);
                assert.doesNotMatch(result,/identifyDemo\(|externalEmbedRoute\(/);
            }
        }
        assert.throws(() => execFileSync(process.execPath,[patch,root],{stdio:'ignore'}));
    } finally { rmSync(root,{recursive:true,force:true}); }
});
