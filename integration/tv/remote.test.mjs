import assert from 'node:assert/strict';
import test from 'node:test';
import {nextTarget,sectionStep} from './tv-remote.mjs';
import {startPairing, safeCode} from './tv-login.mjs';
import {createTvChannel} from './tv-channel.mjs';
import {isGoneNotice} from './tv-gone.mjs';

test('410 page from the TV is recognized without treating titles or unrelated errors as failures',()=>{
    const heading='Oops! An Error Occurred';
    const body='The server returned a "410 Gone".';
    assert.ok(isGoneNotice(heading,body));
    assert.ok(isGoneNotice(heading,'The server returned 410 Gone'));
    assert.ok(isGoneNotice('410 Gone',''));
    assert.ok(!isGoneNotice(heading,'The server returned a "404 Not Found".'));
    assert.ok(!isGoneNotice('Movie',body));
    assert.ok(!isGoneNotice('Episode 410 Gone',''));
});

const rect=(x,y,w=100,h=100)=>({left:x,right:x+w,top:y,bottom:y+h,width:w,height:h});
test('remote follows the current row and column, including partially scrolled items',()=>{
    const a=rect(100,160),b=rect(215,160),c=rect(101,290),sidebar=rect(0,0,60,60);
    assert.equal(nextTarget(a,[a,b,c,sidebar],'right'),b);
    assert.equal(nextTarget(c,[a,b,c,sidebar],'up'),a);
    assert.equal(nextTarget(b,[a,b,c,sidebar],'left'),a);
    assert.equal(nextTarget(a,[a,b,c,sidebar],'left'),sidebar);
    assert.equal(nextTarget(c,[a,b,c,sidebar],'down'),null);
});
const code={code:'TEST',link:'https://link.stremio.com/TEST',qrcode:'https://link.stremio.com/qr?code=TEST'};
test('TV can move straight between actions and the selected stream, even after scrolling',()=>{
    const stream={}, other={}, filter={}, primary={}, favorite={}, back={};
    const zones={list:[filter,stream,other],actions:[primary,favorite],nav:[back],source:stream,primary};
    assert.equal(sectionStep(stream,'left',zones),primary);
    assert.equal(sectionStep(primary,'right',zones),stream);
    assert.equal(sectionStep(stream,'down',zones),other);
    assert.equal(sectionStep(other,'up',zones),stream);
    assert.equal(sectionStep(stream,'up',zones),filter);
    assert.equal(sectionStep(primary,'down',zones),favorite);
    assert.equal(sectionStep(primary,'up',zones),back);
    assert.equal(sectionStep(other,'down',zones),other);
    assert.equal(sectionStep(stream,'right',zones),stream);
});
test('arrow shortcuts keep the selected episode and work when no stream is loaded',()=>{
    const episode={},primary={},filter={},next={};
    const zones={list:[filter,episode,next],actions:[primary],nav:[],source:episode,primary};
    assert.equal(sectionStep(primary,'right',zones),episode);
    assert.equal(sectionStep(episode,'left',zones),primary);
    assert.equal(sectionStep(primary,'right',{...zones,list:[],source:null}),primary);
});
test('one Android select message activates the focused control once',()=>{
    const port={postMessage:()=>{}};
    const channel=createTvChannel(port);
    let count=0;
    channel.activate=()=>count++;
    port.onmessage({data:'{"op":"select"}'});
    assert.equal(count,1);
});
test('QR display accepts only codes and links from the official service',()=>{
    assert.ok(safeCode(code));
    for(const url of ['http://link.stremio.com/TEST','https://link.stremio.com.example/TEST','javascript:alert(1)','https://example.com@link.stremio.com/TEST']){
        assert.ok(!safeCode({...code,qrcode:url}));
    }
    assert.ok(!safeCode({...code,code:'<img>'}));
});
test('device linking is cancelled on exit and cannot switch a logged-in profile',async()=>{
    for (const logged of [false,true]) {
        const actions=[];
        const transport={dispatch:async a=>actions.push(a),getState:async m=>m==='ctx'?{profile:{auth:logged?{}:null}}:{}};
        const stop=startPairing(transport,()=>assert.fail('stale UI'));
        if(!logged)stop();
        await new Promise(resolve=>setTimeout(resolve,10));
        stop();
        assert.ok(!actions.some(a=>a.action==='Ctx'||a.action==='Load'));
    }
});
function fixture(){
    let pending, sent=[];
    const port={postMessage:s=>sent.push(JSON.parse(s))};
    const ch=createTvChannel(port,{later:fn=>{pending=fn;return 1},cancel:()=>{pending=null}});
    const page=ch.page('episode','https://vixsrc.to/tv/22/1/1?lang=it&startAt=364.000',()=>56);
    const signal=(op,id='episode',generation=0,data={})=>port.onmessage({data:JSON.stringify({op,id,generation,data})});
    page.open();
    return {page,signal,sent,run:()=>{let fn=pending;pending=null;fn?.()}};
}
test('410 keeps the confirmed offset, ignores old generations and stops after two retries',()=>{
    const {page,signal,sent,run}=fixture();
    const seen=[];
    page.addEventListener('message',e=>seen.push(e.data.data.currentTime));
    page.checkpoint({timeMs:417000,durationMs:1549000,paused:false});
    signal('gone','other');
    run();
    assert.equal(sent.length,1);
    signal('gone');signal('gone');run();
    const reload=sent.at(-1);
    assert.equal(reload.generation,1);
    assert.equal(reload.resume,true);
    assert.equal(new URL(reload.url).searchParams.get('autoplay'),'true');
    assert.equal(new URL(reload.url).searchParams.get('startAt'),'417.000');
    for (const [generation,time] of [[0,430],[1,0],[1,416],[1,417]]) signal('event','episode',generation,{currentTime:time});
    assert.deepEqual(seen,[417]);
    signal('gone','episode',1);run();signal('gone','episode',2);run();
    assert.equal(sent.filter(m=>m.op==='open').length,3);
    assert.equal(sent.at(-1).op,'exhausted');
});
test('a late 410 cannot restart after Back or background and a paused player stays paused',()=>{
    for(const op of ['back','background','close','pause']){
        const {page,signal,sent,run}=fixture();
        page.checkpoint({timeMs:459000,paused:true});
        signal('gone');
        if(op==='close')page.close();
        else if(op!=='pause')signal(op);
        run();
        assert.equal(sent.filter(m=>m.op==='open').length,op==='pause'?2:1);
        if(op==='pause'){
            assert.equal(sent.at(-1).resume,false);
            assert.equal(new URL(sent.at(-1).url).searchParams.get('autoplay'),'false');
        }
    }
});
