const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const path = require('node:path');
const demo = path.join(__dirname, '../src/stremio_app/helloview_demo');
const script = fs.readFileSync(path.join(demo, 'player.js'), 'utf8');
const html = fs.readFileSync(path.join(demo, 'player.html'), 'utf8');
const origin = 'https://helloview-native-demo.onrender.com';
const movie = 'movie:helloview-demo', e1 = 'series:helloview-demo:1:1', e2 = 'series:helloview-demo:1:2';
function fixture(saved = {}, hosted = false, storage = new Map()) {
  const handlers = {}, frames = [], timers = [];
  const element = () => ({textContent: '', disabled: false, value: '', addEventListener(name, fn) { this[name] = fn; }});
  const elements = Object.fromEntries(['clip','status','position','progress','reload','jump-30','jump-10','jump10','jump30'].map(id => [id, element()]));
  elements.viewport = { appendChild(frame) { frames.push(frame); } };
  elements['resume-data'] = { dataset: { movie: String(saved[movie] ?? 0), episodeOne: String(saved[e1] ?? 0), episodeTwo: String(saved[e2] ?? 0) } };
  const window = { location: { origin: hosted ? origin : 'null' }, localStorage: {getItem: key => storage.get(key), setItem: (key, val) => storage.set(key, val)}, addEventListener(n, fn) { handlers[n] = fn; }, setTimeout(fn) { timers.push(fn); } };
  const document = { getElementById: id => elements[id], createElement(tag) {
    assert.equal(tag,'iframe'); const sent = [];
    return { sent, attrs: {}, removed: false, contentWindow: { postMessage: (msg, target) => sent.push({msg: JSON.parse(JSON.stringify(msg)),target}) }, setAttribute(k,v) {this.attrs[k]=v;}, remove() {this.removed=true;} };
  } };
  vm.runInNewContext(script, { window, document });
  const current = () => frames.at(-1);
  const snapshot = () => JSON.parse(JSON.stringify(window.helloViewProgressSnapshot()));
  const videoId = () => ({movie:1001,'episode-1':1002,'episode-2':1003})[new URL(current().src).searchParams.get('clip')];
  const message = (data, overrides = {}) => handlers.message({ origin, source: current().contentWindow, data, ...overrides });
  const tick = (time, event = 'timeupdate', extra = {}, overrides = {}) => message({ type:'PLAYER_EVENT', data:{event,currentTime:time,duration:75,video_id:videoId(),...extra} }, overrides);
  const choose = key => { elements.clip.value = key; elements.clip.change(); };
  return { elements, frames, current, tick, choose, snapshot, message, window, storage, timers };
}
test('loads the fixed embedded player with precise startAt and isolated frame', () => {
  const f = fixture({[movie]:23125});
  assert.equal(f.current().src, origin + '/adapter-demo/player?clip=movie&startAt=23.125');
  assert.equal(f.current().attrs.sandbox, 'allow-scripts allow-same-origin');
  assert.equal(f.elements['jump10'].disabled,true);
  f.tick(23.125); assert.equal(f.elements.position.textContent,'00:23 / 01:15');
  assert.equal(f.elements['jump10'].disabled,false);
});
test('independent movie and episode state, fresh frame and precise resume', () => {
  const f=fixture();f.tick(30.125);const old=f.current();f.choose('episode-1');f.tick(17.25);f.choose('episode-2');f.tick(42.5);f.choose('movie');
  assert.equal(old.removed,true);assert.match(f.current().src,/startAt=30\.125$/);assert.deepEqual(f.snapshot(),{[movie]:30125,[e1]:17250,[e2]:42500});
});
test('all four buttons send discrete commands to exact origin without navigating or guessing position', () => {
  const f=fixture();f.tick(30);const frame=f.current();
  for(const delta of [-30,-10,10,30]) f.elements['jump'+delta].click();
  assert.equal(f.frames.length,1);assert.deepEqual(frame.sent.map(x=>[x.msg.delta,x.target,x.msg.action,x.msg.video_id]),[-30,-10,10,30].map(d=>[d,origin,'seekBy',1001]));
  assert.equal(f.snapshot()[movie],30000);f.tick(40,'seeked');assert.equal(f.snapshot()[movie],40000);
});
test('unready provider does not receive seek and malformed events cannot enable it', () => {
  const f=fixture();f.elements.jump10.click();assert.equal(f.current().sent.length,0);
  f.tick('10');f.tick(10,'invalid');f.tick(76);f.tick(3,'timeupdate',{duration:500});
  assert.equal(f.elements.jump10.disabled,true);assert.equal(f.snapshot()[movie],0);
});
test('rejects foreign origins, wrong frame, stale generation and wrong video ID', () => {
  const f=fixture();f.tick(12);const old=f.current();
  f.tick(44,'timeupdate',{}, {origin:'https://example.com'});f.tick(44,'timeupdate',{}, {source:{}});f.tick(44,'timeupdate',{video_id:1002});assert.equal(f.snapshot()[movie],12000);
  f.choose('episode-1');f.choose('movie');f.tick(1,'timeupdate',{}, {source:old.contentWindow});assert.equal(f.snapshot()[movie],12000);
});
test('suspend removes the remote frame, stores position and resumes without running in hidden window', () => {
  const f=fixture();f.tick(30);const old=f.current();assert.equal(f.window.helloViewSuspend()[movie],30000);assert.equal(old.removed,true);assert.equal(old.sent.at(-1).msg.action,'pause');
  f.window.helloViewResume();assert.match(f.current().src,/startAt=30\.000$/);assert.equal(f.frames.length,2);
});
test('completion resets only selected content; error preserves prior position', () => {
  const f=fixture({[e2]:10000});f.tick(55);f.message({type:'HV_DEMO_STATE',data:{status:'error',video_id:1001}});assert.equal(f.elements.jump10.disabled,true);assert.equal(f.snapshot()[movie],55000);
  f.tick(75,'ended');assert.equal(f.snapshot()[movie],0);assert.equal(f.snapshot()[e2],10000);
});
test('only fixed keys and integer seed positions, no arbitrary URL or prototype keys', () => {
  const f=fixture({[movie]:-1,[e1]:80000,[e2]:12345});const before=f.current();for(const key of ['__proto__','constructor','https://example.com'])f.choose(key);
  assert.equal(f.current(),before);assert.deepEqual(f.snapshot(),{[movie]:0,[e1]:0,[e2]:12345});
});
test('browser console retains synthetic progress across reload; Windows snapshot is independent of browser storage', () => {
  const f=fixture({},true);f.tick(36.8);f.choose('episode-2');f.tick(21.3);
  const reopened=fixture({},true,f.storage);assert.match(reopened.current().src,/startAt=36\.800$/);reopened.choose('episode-2');assert.match(reopened.current().src,/startAt=21\.300$/);
  const win=fixture({},false,f.storage);assert.equal(win.snapshot()[movie],0);
});
test('script integrity CSP, only approved frame path, no host bridge', () => {
  const digest=createHash('sha256').update(script).digest('base64');assert.ok(html.includes("script-src 'sha256-"+digest+"'"));
  assert.match(html,/default-src 'none'/);assert.match(html,/frame-src https:\/\/helloview-native-demo\.onrender\.com\/adapter-demo\/player;/);
  assert.doesNotMatch(html+script,/chrome\.webview|stremio_server_ipc_key|window\.open|allow-popups|allow-top-navigation/);
});
