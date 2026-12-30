import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import http from 'node:http';
import localUi from './local-ui.cjs';

const { createLocalUiServer, HOST, PORT, READY } = localUi;
test('malformed isolated settings are preserved for recovery while valid preferences stay intact', t => {
    const dir = mkdtempSync(join(tmpdir(), 'helloview-settings-'));
    t.after(() => rmSync(dir,{recursive:true,force:true}));
    const file = join(dir,'server-settings.json');
    const valid = '{"cacheSize":0,"remoteHttps":"","transcodeProfile":null}';
    writeFileSync(file,valid);
    assert.equal(localUi.recoverSettings(dir),null);
    assert.equal(readFileSync(file,'utf8'),valid);
    for (const damaged of ['{','null','[]','{"btMaxConnections":false}','{"cacheRoot":42}']) {
        writeFileSync(file,damaged);
        const backup = localUi.recoverSettings(dir);
        assert.equal(readFileSync(backup,'utf8'),damaged);
        assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{});
    }
});
test('desktop origin and readiness marker are fixed', () => {
    assert.equal(HOST, '127.0.0.1');
    assert.equal(PORT, 11479);
    assert.equal(READY, 'HelloView local UI ready');
});
test('loopback serves only bundled static assets and rejects cross-origin access', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'helloview-ui-'));
    const root = join(dir, 'web');
    mkdirSync(root);
    mkdirSync(join(root, 'assets'));
    writeFileSync(join(root, 'index.html'), 'local index');
    writeFileSync(join(root, 'assets', 'main.js'), 'export {}');
    writeFileSync(join(root, 'assets', 'core.wasm'), Buffer.from([0,97,115,109]));
    writeFileSync(join(root, 'hidden.exe'), 'not a supported asset');
    writeFileSync(join(dir, 'outside.txt'), 'outside');
    symlinkSync(join(dir, 'outside.txt'), join(root, 'escape.txt'));
    const server = createLocalUiServer(root);
    server.listen(0, HOST);
    await once(server, 'listening');
    const port = server.address().port;
    const host = HOST + ':' + port;
    const request = (url, opts = {}) => new Promise((resolve, reject) => {
        const req = http.request({ host: HOST, port, path: url, ...opts }, res => {
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => resolve({status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks)}));
        });
        req.on('error', reject);
        req.end();
    });
    try {
        await t.test('index, JavaScript and WASM use correct MIME and isolation headers', async () => {
            const index = await request('/');
            assert.equal(index.status, 200);
            assert.equal(index.body.toString(), 'local index');
            assert.match(index.headers['content-type'], /^text\/html/);
            assert.equal(index.headers['x-frame-options'], 'DENY');
            assert.equal(index.headers['cross-origin-resource-policy'], 'same-origin');
            assert.equal(index.headers['cache-control'], 'no-store');
            assert.equal(index.headers['content-security-policy'], "frame-ancestors 'none'");
            assert.equal(index.headers['access-control-allow-origin'], undefined);
            const js = await request('/assets/main.js?v=1', {headers: {'Sec-Fetch-Site': 'same-origin', Origin: 'http://' + host}});
            assert.match(js.headers['content-type'], /^text\/javascript/);
            assert.equal(js.body.toString(), 'export {}');
            const wasm = await request('/assets/core.wasm');
            assert.equal(wasm.headers['content-type'], 'application/wasm');
            assert.equal(wasm.body.length, 4);
        });
        await t.test('HEAD, unknown files, and no server or proxy routes', async () => {
            const head = await request('/index.html', {method:'HEAD'});
            assert.equal(head.status, 200);
            assert.equal(head.body.length, 0);
            assert.equal(head.headers['content-length'], '11');
            for (const url of ['/settings', '/missing.js', '/hidden.exe', '/assets/']) {
                assert.ok([400,404].includes((await request(url)).status), url);
            }
            assert.equal((await request('/index.html', {method:'POST'})).status, 405);
            assert.equal((await request('/index.html', {method:'OPTIONS'})).status, 405);
        });
        await t.test('rejects path traversal, Windows aliases and out-of-root symlink', async () => {
            for (const url of ['/../outside.txt','/%2e%2e/outside.txt','/assets%2fmain.js','/assets%5cmain.js','/assets//main.js','/x%00.js','/a:main.js','/NUL.txt','/escape.txt','http://example.test/x.js']) {
                assert.ok([400,403].includes((await request(url)).status), url);
            }
        });
        await t.test('rejects spoofed hostname, cross-site, mismatched origin and frame loads', async () => {
            for (const headers of [{Host:'evil.test'}, {Origin:'https://evil.test'}, {'Sec-Fetch-Site':'cross-site'}, {'Sec-Fetch-Site':'same-site'}, {'Sec-Fetch-Dest':'iframe'}]) {
                assert.equal((await request('/index.html', {headers})).status, 403);
            }
        });
        await t.test('cannot bind the already occupied port', async () => {
            const other = createLocalUiServer(root);
            other.listen(port, HOST);
            const [error] = await once(other, 'error');
            assert.equal(error.code, 'EADDRINUSE');
        });
    } finally {
        await new Promise(resolve => server.close(resolve));
        rmSync(dir, {recursive:true,force:true});
    }
});
