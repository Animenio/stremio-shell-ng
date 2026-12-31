import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../../src/stremio_app/stremio_wevbiew/provider-events.js',import.meta.url), 'utf8');
const origin = 'https://vixsrc.to';
function listener() {
    const sent = [];
    let receive;
    const window = {
        addEventListener(name, fn) { assert.equal(name, 'message'); receive = fn; },
        chrome:{webview:{postMessage(value){ sent.push(JSON.parse(JSON.stringify(value))); }}},
    };
    window.top = window;
    runInNewContext(source,{window,location:{origin}});
    const child = {parent:window};
    return {sent, child, receive};
}

test('only the documented fields from an immediate same-origin player are relayed',()=>{
    const {sent,child,receive} = listener();
    const data = {event:'pause',currentTime:42.5,duration:4560,video_id:'87'};
    const message = {origin,source:child,data:{type:'PLAYER_EVENT',data:{...data,extra:'ignored'}}};
    for (const invalid of [
        {...message,origin:'https://other.invalid'},
        {...message,source:{parent:child}},
        {...message,source:null},
        {...message,data:{type:'other',data}},
        ...['0','1.1','2e1','9007199254740992',' 1',null].map(video_id=>
            ({...message,data:{type:'PLAYER_EVENT',data:{...data,video_id}}})),
    ]) receive(invalid);
    assert.deepEqual(sent,[]);
    receive(message);
    assert.deepEqual(sent,[{...data,video_id:87}]);
});
