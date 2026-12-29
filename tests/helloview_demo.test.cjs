const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const path = require('node:path');
const demo = path.join(__dirname, '../src/stremio_app/helloview_demo');
const script = fs.readFileSync(path.join(demo, 'player.js'), 'utf8');
const html = fs.readFileSync(path.join(demo, 'player.html'), 'utf8');

function fixture(saved = {}) {
  const handlers = {};
  const video = {
    currentTime: 0, duration: NaN, ended: false, src: '', currentSrc: '',
    addEventListener(event, callback) { handlers[event] = callback; },
    pause() { handlers.pause?.(); },
    load() { this.currentTime = 0; this.duration = NaN; this.ended = false; this.currentSrc = this.src; },
  };
  const select = { value: 'movie', addEventListener(event, callback) { handlers.select = callback; } };
  const status = { textContent: '' }, position = { textContent: '' };
  const resumeData = { dataset: {
    movie: String(saved['movie:helloview-demo'] ?? 0),
    episodeOne: String(saved['series:helloview-demo:1:1'] ?? 0),
    episodeTwo: String(saved['series:helloview-demo:1:2'] ?? 0),
  } };
  const elements = { video, clip: select, status, position, 'resume-data': resumeData };
  const window = {};
  vm.runInNewContext(script, { window, document: { getElementById: id => elements[id] } });
  const snapshot = () => JSON.parse(JSON.stringify(window.helloViewProgressSnapshot()));
  const metadata = (duration = 30) => { video.duration = duration; handlers.loadedmetadata(); };
  const tick = time => { video.currentTime = time; handlers.timeupdate(); };
  const choose = value => { select.value = value; handlers.select(); };
  return { video, select, status, position, metadata, tick, choose, handlers, snapshot };
}

test('loads only the original synthetic movie and metadata', () => {
  const f = fixture();
  assert.match(f.video.src, /^https:\/\/helloview-native-demo\.onrender\.com\/demo-media\/movie\.mp4$/);
  f.metadata(30);
  assert.equal(f.position.textContent, '00:00 / 00:30');
});
test('retains a distinct playback position for movie and episodes within the session', () => {
  const f = fixture(); f.metadata(); f.tick(9); f.choose('episode-1'); f.metadata();
  assert.equal(f.video.currentTime, 0);
  f.tick(4); f.choose('episode-2'); f.metadata(); f.tick(12);
  f.choose('movie'); f.metadata(); assert.equal(f.video.currentTime, 9);
  f.choose('episode-1'); f.metadata(); assert.equal(f.video.currentTime, 4);
  f.choose('episode-2'); f.metadata(); assert.equal(f.video.currentTime, 12);
});
test('ignores injected, unknown and prototype-property source keys', () => {
  const f = fixture();
  const before = f.video.src;
  for (const key of ['https://example.com/video.mp4', '__proto__', 'constructor', '']) f.choose(key);
  assert.equal(f.video.src, before);
});
test('resets ended clips and clamps saved position to actual duration', () => {
  const f = fixture(); f.metadata(30); f.tick(29);
  f.choose('episode-1'); f.metadata(); f.choose('movie'); f.metadata(10);
  assert.equal(f.video.currentTime, 9.9);
  f.video.ended = true; f.handlers.ended();
  f.choose('episode-1'); f.metadata(); f.choose('movie'); f.metadata();
  assert.equal(f.video.currentTime, 0);
});
test('shows error, buffering and pause states', () => {
  const f = fixture(); f.metadata();
  f.handlers.waiting(); assert.match(f.status.textContent, /Buffering/);
  f.handlers.playing(); assert.equal(f.status.textContent, 'Riproduzione');
  f.handlers.pause(); assert.equal(f.status.textContent, 'In pausa');
  f.handlers.error(); assert.match(f.status.textContent, /non disponibile/);
});
test('uses only a local document, with a restricted policy and no Stremio bridge', () => {
  assert.match(html, /default-src 'none'/);
  assert.match(html, /media-src https:\/\/helloview-native-demo\.onrender\.com\/demo-media\//);
  assert.match(html, /frame-src 'none'/);
  const digest = createHash('sha256').update(script).digest('base64');
  assert.ok(html.includes("script-src 'sha256-" + digest + "'"));
  assert.doesNotMatch(html + script, /chrome\.webview|stremio_server_ipc_key|<iframe|window\.open/);
});

test('a fresh page restores persistent milliseconds for each specific movie and episode', () => {
  const first = fixture(); first.metadata(75); first.tick(23.125);
  first.choose('episode-1'); first.metadata(75); first.tick(11.25);
  first.choose('episode-2'); first.metadata(75); first.tick(48.5);
  const saved = first.snapshot();
  assert.deepEqual(saved, {
    'movie:helloview-demo': 23125,
    'series:helloview-demo:1:1': 11250,
    'series:helloview-demo:1:2': 48500,
  });
  const reopened = fixture(saved); reopened.metadata(75);
  assert.equal(reopened.video.currentTime, 23.125);
  assert.match(reopened.status.textContent, /Riprendi da 00:23/);
  reopened.choose('episode-1'); reopened.metadata(75);
  assert.equal(reopened.video.currentTime, 11.25);
  reopened.choose('episode-2'); reopened.metadata(75);
  assert.equal(reopened.video.currentTime, 48.5);
});
test('invalid seed values and pre-metadata snapshots do not overwrite valid progress', () => {
  const f = fixture({
    'movie:helloview-demo': -1,
    'series:helloview-demo:1:1': 80000,
    'series:helloview-demo:1:2': 18000,
  });
  assert.deepEqual(f.snapshot(), {
    'movie:helloview-demo': 0,
    'series:helloview-demo:1:1': 0,
    'series:helloview-demo:1:2': 18000,
  });
  f.choose('episode-2');
  assert.equal(f.snapshot()['series:helloview-demo:1:2'], 18000);
  f.metadata(75);
  assert.equal(f.video.currentTime, 18);
});
test('snapshot reads a current seek or paused position without relying on a timeupdate event', () => {
  const f = fixture(); f.metadata(75);
  f.video.currentTime = 31.251;
  assert.equal(f.snapshot()['movie:helloview-demo'], 31251);
  f.video.ended = true; f.handlers.ended();
  assert.equal(f.snapshot()['movie:helloview-demo'], 0);
});
