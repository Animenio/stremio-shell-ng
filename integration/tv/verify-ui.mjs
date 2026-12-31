// Run against built HTML, JS and the actual TV handoff used by WebView.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
const root = resolve(process.argv[2]);
const read = p => readFileSync(resolve(root,p),'utf8');
const html = read('index.html');
const scripts = Array.from(html.matchAll(/<script[^>]*?src="([^"]+)"/g), match=>match[1]);
assert.equal(scripts.length,2);
for(const script of scripts) {
    assert.match(script,/^6396c4ca9a843a27a15459abc8bcca665d8f59b8\/scripts\/(main|worker)\.js$/);
    assert.ok(existsSync(resolve(root,script)));
}
assert.ok(existsSync(resolve(root,'6396c4ca9a843a27a15459abc8bcca665d8f59b8/binaries/stremio_core_web_bg.wasm')));
const origin = 'https://vixsrc.to', sent = [];
const listeners = [];
const window = {HelloViewEvents:{postMessage:s=>sent.push(JSON.parse(s))},addEventListener:(n,f)=>listeners.push(f)};
window.top=window;
const listener = read('provider-events.js');
for(const site of ['https://unrelated.invalid',origin,origin]) runInNewContext(listener,{window,location:{origin:site}});
assert.equal(listeners.length,1);
const msg = {origin,source:{parent:window},data:{type:'PLAYER_EVENT',data:{
    video_id:'23',event:'pause',currentTime:364,duration:1549,anythingElse:'not relayed'
}}};
for(const invalid of [{...msg,origin:'https://other.invalid'},{...msg,source:{parent:{}}},{...msg,data:{}}]) listeners[0](invalid);
assert.deepEqual(sent,[]);
listeners[0](msg);
assert.deepEqual(sent,[{video_id:23,event:'pause',currentTime:364,duration:1549}]);
assert.ok(!html.includes('guest-smoke'));
console.log('Bundled worker, WASM and origin-restricted TV callback verified.');
