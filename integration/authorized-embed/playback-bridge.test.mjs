import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlaybackBridge } from './playback-bridge.mjs';

const origin = 'https://authorized-player.example';
function fixture({ videoId = 1001, seek, frameWindow = {}, resumeMs } = {}) {
  const calls = [];
  let active = true;
  const callbacks = Object.fromEntries(
    ['timeChanged', 'seek', 'pausedChanged', 'ended'].map(name =>
      [name, (...args) => calls.push([name, ...args])]));
  const bridge = createPlaybackBridge({
    origin, frameWindow, videoId, device: 'WindowsTest', callbacks,
    isActive: () => active, seekToSeconds: seek, resumeMs,
  });
  const evt = (event, currentTime, duration = 75, override = {}) => ({
    origin, source: frameWindow,
    data: { type: 'PLAYER_EVENT', data: { event, currentTime, duration, video_id: videoId } },
    ...override,
  });
  return { bridge, calls, evt, deactivate: () => { active = false; } };
}
test('initial zero events and stale pauses cannot overwrite a resume point',()=>{
  const f=fixture({resumeMs:42000});
  for (const kind of ['play','timeupdate','pause','seeked']) f.bridge.receive(f.evt(kind,0));
  assert.deepEqual(f.calls,[]);
  f.bridge.receive(f.evt('play',42));
  f.bridge.receive(f.evt('pause',4));
  f.bridge.receive(f.evt('seeked',7));
  f.bridge.receive(f.evt('seeked',7));
  assert.deepEqual(f.calls.map(c=>c.slice(0,2)),[
    ['timeChanged',42000],['pausedChanged',false],['seek',7000],['timeChanged',7000]]);
});

test('authorized movie: seconds converted to milliseconds and pause state emitted once', () => {
  const f = fixture();
  f.bridge.receive(f.evt('play', 12.345));
  f.bridge.receive(f.evt('timeupdate', 13.2));
  f.bridge.receive(f.evt('pause', 13.2));
  f.bridge.receive(f.evt('pause', 13.2));
  assert.deepEqual(f.calls, [
    ['timeChanged', 12345, 75000, 'WindowsTest'], ['pausedChanged', false],
    ['timeChanged', 13200, 75000, 'WindowsTest'], ['pausedChanged', true],
  ]);
});
test('backward timeupdate is ignored until actual seeked confirmation', () => {
  const f = fixture();
  f.bridge.receive(f.evt('timeupdate', 30));
  assert.equal(f.bridge.receive(f.evt('timeupdate', 10)), false);
  f.bridge.receive(f.evt('seeked', 10));
  f.bridge.receive(f.evt('timeupdate', 11));
  assert.deepEqual(f.calls.map(x => x.slice(0,2)),
    [['timeChanged',30000],['seek',10000],['timeChanged',10000],['timeChanged',11000]]);
});
test('every jump waits for reported seek, never makes up progress', () => {
  const targets = [];
  const f = fixture({ seek: target => (targets.push(target), true) });
  assert.equal(f.bridge.canJump(), false);
  f.bridge.receive(f.evt('timeupdate', 20));
  for (const [delta,target] of [[10,30],[-10,20],[30,50],[-30,20]]) {
    assert.equal(f.bridge.requestJump(delta), true);
    assert.equal(f.bridge.canJump(), false);
    assert.notEqual(f.bridge.snapshot().timeMs, target * 1000);
    assert.equal(f.bridge.requestJump(delta), false);
    f.bridge.receive(f.evt('seeked', target));
    assert.equal(f.bridge.canJump(), true);
  }
  assert.deepEqual(targets,[30,20,50,20]);
  assert.equal(f.bridge.requestJump(12), false);
});
test('no move when there is no documented command', () => {
  const f=fixture();
  f.bridge.receive(f.evt('timeupdate',10));
  assert.equal(f.bridge.canJump(),false);
  assert.equal(f.bridge.requestJump(10),false);
  assert.equal(f.calls.length,1);
});
test('jump bounds and command failure/timeout allow retry', () => {
  let accept=false; const targets=[];
  const f=fixture({seek: t => (targets.push(t),accept)});
  f.bridge.receive(f.evt('timeupdate',5));
  assert.equal(f.bridge.requestJump(-30),false);
  assert.equal(f.bridge.canJump(),true);
  accept=true;
  assert.equal(f.bridge.requestJump(-30),true);
  f.bridge.cancelPendingSeek();
  assert.equal(f.bridge.snapshot().timeMs,5000);
  f.bridge.receive(f.evt('seeked',70));
  assert.equal(f.bridge.requestJump(30),true);
  assert.deepEqual(targets,[0,0,75]);
});
test('movie and episode sessions have independent frames and callbacks', () => {
  const m=fixture(), e=fixture({videoId:1002}), n=fixture({videoId:1003});
  m.bridge.receive(m.evt('timeupdate',22));
  m.deactivate();
  assert.equal(m.bridge.receive(m.evt('timeupdate',23)),false);
  assert.equal(e.bridge.receive(m.evt('timeupdate',23)),false);
  assert.equal(n.bridge.receive(e.evt('timeupdate',40)),false);
  e.bridge.receive(e.evt('timeupdate',40));
  n.bridge.receive(n.evt('timeupdate',5));
  assert.deepEqual([m,e,n].map(f=>f.bridge.snapshot().timeMs),[22000,40000,5000]);
});
test('wrong site, wrong frame, wrong id and malformed numbers are rejected', () => {
  const f=fixture();
  for(const event of [
    f.evt('timeupdate',10,75,{origin:'https://other.example'}),
    f.evt('timeupdate',10,75,{source:{}}),
    f.evt('timeupdate',10,75,{data:{type:'PLAYER_EVENT',data:{event:'timeupdate',currentTime:10,duration:75,video_id:9999}}}),
    f.evt('timeupdate',NaN), f.evt('timeupdate',Infinity), f.evt('timeupdate',-1),
    f.evt('timeupdate',76), f.evt('timeupdate',2,0), f.evt('timeupdate',2,200000),
    f.evt('timeupdate','10'), f.evt('arbitrary',10)
  ]) assert.equal(f.bridge.receive(event),false);
  assert.deepEqual(f.calls,[]);
});
test('completion only after valid final event; duplicate or early completion rejected', () => {
  const f=fixture();
  assert.equal(f.bridge.receive(f.evt('ended',20)),false);
  f.bridge.receive(f.evt('timeupdate',74));
  assert.equal(f.bridge.receive(f.evt('ended',75)),true);
  assert.equal(f.bridge.receive(f.evt('ended',75)),false);
  assert.deepEqual(f.calls.map(x => x[0]),['timeChanged','timeChanged','ended']);
});
test('closed session cannot affect player or send commands', () => {
  const f=fixture({seek:()=>true});
  f.bridge.receive(f.evt('timeupdate',25));
  f.bridge.close();
  assert.equal(f.bridge.receive(f.evt('seeked',55)),false);
  assert.equal(f.bridge.requestJump(30),false);
  assert.equal(f.bridge.canJump(),false);
});
test('invalid initialization fails closed', () => {
  assert.throws(()=>createPlaybackBridge({origin:'http://authorized-player.example'}),TypeError);
  assert.throws(()=>createPlaybackBridge({origin:'https://authorized-player.example/path'}),TypeError);
  assert.throws(()=>createPlaybackBridge({origin}),TypeError);
});

test('paused native seek publishes the new position even without another timeupdate', () => {
  const f = fixture();
  f.bridge.receive(f.evt('pause', 50));
  f.bridge.receive(f.evt('seeked', 18));
  assert.deepEqual(f.calls.slice(-2), [
    ['seek', 18000, 75000, 'WindowsTest'],
    ['timeChanged', 18000, 75000, 'WindowsTest'],
  ]);
  assert.equal(f.bridge.canJump(), false);
});
