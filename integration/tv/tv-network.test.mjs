// SPDX-License-Identifier: GPL-2.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workerFetch,artworkUrl} from './tv-network.mjs';

test('TV artwork uses HTTPS on the original public host without changing the path', () => {
    assert.equal(artworkUrl('http://poster.example.org/a%20b.jpg?size=400#cover'),
        'https://poster.example.org/a%20b.jpg?size=400#cover');
    for (const input of ['https://poster.example.org/a','/images/a.png','./icon.svg',
        'data:image/png;base64,IA==','blob:https://example.org/a',undefined])
        assert.equal(artworkUrl(input),input);
});

test('Unsupported HTTP artwork falls back without trying credentials, local devices or other ports', () => {
    for (const host of ['u:p@poster.example.org','127.1','[::1]','192.168.1.2','localhost',
        'tv.local','foo.localhost.','tv.lan','example.org:8080','0x7f000001','appassets.androidplatform.net']) {
        assert.equal(artworkUrl('http://'+host+'/art.png'),undefined);
    }
});

test('TV Core reports the absent desktop service without attempting HTTP', async () => {
    const fetch = workerFetch(() => assert.fail('Unexpected request'));
    for (const host of ['127.0.0.1','localhost']) {
        for (const path of ['settings','casting','network-info','device-info']) {
            const url = 'http://'+host+':11470/'+path;
            await assert.rejects(fetch(new Request(url)), /desktop server/i);
            await assert.rejects(fetch(url), /desktop server/i);
        }
    }
});

test('Secure requests and unrelated resources retain native fetch and its errors', async () => {
    const init = {credentials:'omit',redirect:'error'};
    for (const resource of [new Request('https://api.strem.io/api/datastoreGet',{method:'POST'}),
        'https://addon.example/manifest.json', 'https://127.0.0.1:11470/settings',
        'http://127.0.0.1.example:11470/settings', 'http://localhost:9000/settings',
        'http://127.0.0.1:11470/other', './stremio_core_web_bg.wasm', 'blob:https://example.org/a']) {
        const denied = new TypeError('Network unavailable');
        const fetch = workerFetch((request, options) => {
            assert.equal(request,resource);
            assert.equal(options,init);
            return Promise.reject(denied);
        });
        await assert.rejects(fetch(resource,init), err => err === denied);
    }
});
