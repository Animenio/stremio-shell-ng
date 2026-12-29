import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindAuthorizedPlayer } from './host-session.mjs';
import { createPlaybackBridge } from './playback-bridge.mjs';

const origin = 'https://authorized-player.example';
function fixture({ videoId = 1001, key = 'movie:ownedtest', documented = true } = {}) {
  const parent = new EventTarget(), frame = {}, actions = [], commands = [], states = [];
  let selected = key, pending = null, timeouts = 0;
  const callbacks = Object.fromEntries(
    ['timeChanged', 'seek', 'pausedChanged', 'ended'].map(name =>
      [name, (...args) => actions.push([name, ...args])]));
  const session = bindAuthorizedPlayer({
    eventTarget: parent, frameWindow: frame, origin, videoId,
    selectionKey: key, getActiveSelection: () => selected,
    device: 'WindowsTest', callbacks,
    seekBySeconds: documented ? delta => (commands.push(delta), true) : undefined,
    onStateChange: state => states.push(state),
    onSeekTimeout: () => { timeouts++; },
    setTimer: callback => (pending = callback, 1),
    clearTimer: () => { pending = null; },
  });
  const evt = (type, time, options = {}) => {
    const event = new Event('message');
    Object.assign(event, {
      source: frame, origin,
      data: {type: 'PLAYER_EVENT', data:{event:type,currentTime:time,duration:75,video_id:videoId}},
      ...options,
    });
    parent.dispatchEvent(event);
  };
  return { session, evt, actions, commands, states,
    select: next => { selected = next; },
    tick: () => { const callback = pending; pending = null; callback?.(); },
    timeouts: () => timeouts,
  };
}
test('real parent listener emits validated telemetry and uses documented relative commands', () => {
  const f = fixture();
  f.evt('play', 20);
  assert.equal(f.states.at(-1).canJump, true);
  for (const [delta,target] of [[10,30],[30,60],[-10,50],[-30,20]]) {
    assert.equal(f.session.requestJump(delta), true);
    assert.equal(f.states.at(-1).canJump, false);
    assert.notEqual(f.session.snapshot().timeMs, target*1000);
    f.evt('seeked',target);
    assert.equal(f.states.at(-1).canJump, true);
  }
  assert.deepEqual(f.commands,[10,30,-10,-30]);
  assert.deepEqual(f.actions.filter(x=>x[0]==='seek').map(x=>x[1]),[30000,60000,50000,20000]);
});
test('failed acknowledgements unlock commands without changing the saved time', () => {
  const f=fixture();
  f.evt('timeupdate',15);
  f.session.requestJump(30);
  f.evt('seeked',45,{source:{}});
  assert.equal(f.session.snapshot().pendingSeek,true);
  f.tick();
  assert.equal(f.timeouts(),1);
  assert.equal(f.session.snapshot().timeMs,15000);
  assert.equal(f.states.at(-1).canJump,true);
});
test('switching episode invalidates listener and late event, no pending timeout after disposal', () => {
  const f=fixture({key:'series:ownedtest:1:1',videoId:1002});
  f.evt('timeupdate',20);
  f.session.requestJump(10);
  f.select('series:ownedtest:1:2');
  f.evt('seeked',30);
  f.tick();
  assert.equal(f.timeouts(),0);
  assert.equal(f.session.requestJump(10),false);
  assert.equal(f.session.snapshot().timeMs,20000);
  assert.equal(f.actions.length,1);
});
test('read-only provider exposes state but never enables seek', () => {
  const f=fixture({documented:false});
  f.evt('timeupdate',30);
  assert.equal(f.states.at(-1).canJump,false);
  assert.equal(f.session.requestJump(10),false);
  assert.equal(f.commands.length,0);
});
test('disposing removes message listener immediately', () => {
  const f=fixture();
  f.evt('timeupdate',10);
  f.session.dispose();
  f.evt('timeupdate',20);
  assert.equal(f.actions.length,1);
});
test('absolute and relative capabilities cannot be configured ambiguously', () => {
  assert.throws(()=>createPlaybackBridge({
    origin,frameWindow:{},videoId:1,device:'test',isActive:()=>true,
    callbacks:{timeChanged(){},seek(){},pausedChanged(){},ended(){}},
    seekToSeconds:()=>true,seekBySeconds:()=>true,
  }),TypeError);
});
