import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { bindAuthorizedPlayer } from '../authorized-embed/host-session.mjs';
import { stageEpisode, linkedFrameUrl } from '../stremio-web-readonly/linked-selection.mjs';

const file = new URL('./tv-channel.mjs', import.meta.url);
const tv = existsSync(file) ? await import(file) : {};
const origin = 'https://vixsrc.to';

function start(now) {
    assert.equal(typeof tv.createTvChannel, 'function', 'TV channel absent');
    const sent = [], actions = [];
    const port = { postMessage: s => sent.push(JSON.parse(s)) };
    const channel = tv.createTvChannel(port,{now});
    const receive = data => port.onmessage({data:JSON.stringify(data)});
    const open = (id = 'first') => {
        const page = channel.page(id, origin + '/tv/12/1/2?lang=it&startAt=364.000', () => 84);
        const load = {action:'Load',args:{args:{streamRequest:{path:{type:'series'}}}}};
        const [,guard] = stageEpisode(load, {dispatch: a=>actions.push(a.action)});
        const session = bindAuthorizedPlayer({
            eventTarget:page,frameWindow:page.contentWindow,origin,videoId:null,
            selectionKey:id, getActiveSelection:()=>id, pinReportedVideoId:true,
            device:'TV', resumeMs:364000,confirmTimeJump:page.confirmTimeJump,
            onStateChange:state=>page.checkpoint(state),callbacks:guard({
                pausedChanged:p=>actions.push(['pause',p]),
                timeChanged:(t,d)=>actions.push([t,d]),seek:t=>actions.push(['seek',t]),
                ended:()=>actions.push('ended'),
            })
        });
        page.open();
        return {page,session};
    };
    return {sent,actions,open,receive,channel};
}
const tick = {op:'event',id:'first',data:{event:'pause',currentTime:365,duration:1549,video_id:89}};

test('TV rewind accepts only measured provider times for the current remote action',()=>{
    let ms=100;
    const {open,receive,actions}=start(()=>ms);
    const {session}=open();
    const move={op:'step',id:'first',delta:-10,generation:0};
    const time=(currentTime,video_id=89)=>receive({...tick,data:{...tick.data,video_id,event:'timeupdate',currentTime}});
    receive(tick);
    receive({...move,generation:1});
    receive({...move,id:'other'});
    receive({...move,delta:-11});
    time(355);
    receive(move);
    time(355,99);
    time(0);
    time(320);
    assert.equal(session.snapshot().timeMs,365000);
    time(360);
    time(355.2);
    assert.equal(session.snapshot().timeMs,355200);
    assert.equal(session.snapshot().paused,true);
    assert.deepEqual(actions.slice(-2),[['seek',355200],[355200,1549000]]);
    time(345);
    receive(move);
    ms+=6000;
    time(345);
    assert.equal(session.snapshot().timeMs,355200);
    receive(move);
    receive(move);
    time(335.3);
    assert.equal(session.snapshot().timeMs,335300);
});

test('a late TV message cannot overwrite the next episode or reset resume during startup',()=>{
    const {open,receive,actions,sent}=start();
    const first = open();
    assert.equal(sent[0].top,84);
    assert.equal(sent[0].url,origin+'/tv/12/1/2?lang=it&startAt=364.000');
    receive({...tick,id:'other'});
    receive({...tick,data:{...tick.data,currentTime:0}});
    assert.deepEqual(actions,[]);
    receive(tick);
    receive(tick);
    assert.deepEqual(actions,['Load',[365000,1549000],['pause',true]]);
    first.session.dispose();
    first.page.close();
    const second = open('second');
    receive({...tick,data:{...tick.data,currentTime:800}});
    assert.equal(second.session.snapshot().timeMs,null);
    receive({...tick,id:'second'});
    assert.equal(second.session.snapshot().timeMs,365000);
    assert.equal(sent.filter(m=>m.op==='stop').length,1);
});

test('TV Back and background unload once and wait for Core before syncing',async()=>{
    assert.equal(typeof tv.leavePlayer,'function','missing lifecycle guard');
    const actions=[];
    const core={dispatch:async(a,model)=>{actions.push([a.args?.action??a.action,model])},getState:async key=>actions.push(key)};
    const leave=tv.leavePlayer(core,()=>actions.push('return'));
    await Promise.all([leave(),leave()]);
    assert.deepEqual(actions,[['Unload','player'],'ctx','return',['SyncLibraryWithAPI',undefined]]);
});

test('no account mutation is attempted on malformed remote callbacks or closed sessions',()=>{
    const {open,receive,actions}=start();
    const {page}=open();
    for(const obj of [null, false, {}, {...tick,op:'open'}, {...tick,id:null}, {...tick,data:'bad'}]) receive(obj);
    page.close();
    receive(tick);
    assert.deepEqual(actions,[]);
});

test('matching movie and episode get seconds from Core and adjacent episode starts clean',()=>{
    for(const [id,videoId,path] of [['tt1234567','tt1234567','movie/12'],['tt1234567','tt1234567:1:2','tv/12/1/2']]) {
        const externalUrl=origin+'/'+path+'?lang=it';
        const item={_id:id,state:{video_id:videoId,timeOffset:364000,duration:1549000}};
        const url=vid=>linkedFrameUrl({id,videoId:vid,kind:'linked',externalUrl},item,{externalUrl});
        assert.equal(url(videoId),externalUrl+'&startAt=364.000');
        assert.equal(url('tt1234567:1:3'),externalUrl);
    }
});
