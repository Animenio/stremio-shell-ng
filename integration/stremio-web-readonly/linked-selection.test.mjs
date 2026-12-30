import test from 'node:test';
import assert from 'node:assert/strict';
import { identifyLinked, linkedEmbedRoute, activeLinked, linkedFrameUrl, LINK_ADDON_ID, LINK_ORIGIN } from './linked-selection.mjs';
import { createPlaybackBridge } from '../authorized-embed/playback-bridge.mjs';
// Strings only; not requested or navigated. No test URLs identify real titles.
const addonUrl='https://helloview.onrender.com/manifest.json', metaUrl='https://metadata.example/manifest.json';
const addons=[{transportUrl:addonUrl,manifest:{id:LINK_ADDON_ID}}];
function f(type='movie', episode=1, id='tt0000000') {
  const videoId=type==='movie'?id:id+':0:'+episode;
  const externalUrl=LINK_ORIGIN+(type==='movie'?'/movie/9999999999999999':'/tv/9999999999999999/0/'+episode)+'?lang=it';
  const params={type,id,videoId,streamTransportUrl:addonUrl,metaTransportUrl:metaUrl};
  const href='#/player/'+['encoded',addonUrl,metaUrl,type,id,videoId].map(encodeURIComponent).join('/');
  const stream={externalUrl,deepLinks:{player:href,externalPlayer:{web:externalUrl}}};
  const player={selected:{stream,streamRequest:{base:addonUrl,path:{resource:'stream',type,id:videoId}},
    metaRequest:{base:metaUrl,path:{resource:'meta',type,id}}},stream:{type:'Ready'},
    metaItem:{type:'Ready',content:{id}},libraryItem:{_id:id,state:{video_id:videoId,timeOffset:203456,duration:900000}}};
  return {params,stream,player,href,fixture:identifyLinked(params,stream,addons)};
}
test('real addon handoff accepts original external URL and independent metadata provider',()=>{
  for(const sample of [f(),f('series'),f('series',2)]) {
    const {fixture,stream,player,params,href}=sample;
    assert.equal(fixture.externalUrl,stream.externalUrl);
    assert.equal(linkedEmbedRoute(stream,params.videoId,addons),href);
    assert.equal(activeLinked(player,fixture,true,addons),fixture.key);
    assert.equal(linkedFrameUrl(fixture,null,stream),stream.externalUrl);
    assert.equal(linkedFrameUrl(fixture,player.libraryItem,stream),stream.externalUrl+'&startAt=203.456');
    assert.equal(linkedFrameUrl(fixture,{...player.libraryItem,state:{video_id:'another',timeOffset:200000}},stream),stream.externalUrl);
  }
});
test('untrusted addon, another host, mismatched episode, malformed URL or mixed stream are not embedded',()=>{
  const {params,stream,fixture,player}=f('series',2);
  assert.equal(identifyLinked(params,stream,[]),null);
  assert.equal(identifyLinked(params,stream,[{transportUrl:addonUrl,manifest:{id:'another'}}]),null);
  for(const url of [
    stream.externalUrl.replace('/0/2','/0/1'),
    stream.externalUrl.replace(LINK_ORIGIN,'https://evil.example'),
    stream.externalUrl.replace(LINK_ORIGIN,'https://vixsrc.to.evil.example'),
    stream.externalUrl.replace(LINK_ORIGIN,'https://vixsrc.to@evil.example'),
    stream.externalUrl.replace('https:','http:'),
    stream.externalUrl+'&lang=en',stream.externalUrl+'&redirect=https://evil.example',
    stream.externalUrl+'#x',stream.externalUrl.replace('/tv/','/movie/'),
  ]) assert.equal(identifyLinked(params,{...stream,externalUrl:url},addons),null);
  assert.equal(identifyLinked(params,{...stream,url:'https://example.invalid/video'},addons),null);
  assert.equal(linkedEmbedRoute(stream,f('series',1).params.videoId,addons),null);
  assert.equal(activeLinked(player,fixture,false,addons),null);
  assert.equal(activeLinked(f('series',1).player,fixture,true,addons),null);
  assert.equal(activeLinked(player,fixture,true,[]),null);
  assert.throws(()=>linkedFrameUrl(fixture,player.libraryItem,{...stream,externalUrl:stream.externalUrl+'&lang=en'}));
});
test('TMDB ID link must refer to the selected title',()=>{
  const {params,stream}=f();
  const tmdbId='tmdb:9999999999999999';
  assert.ok(identifyLinked({...params,id:tmdbId,videoId:tmdbId},stream,addons));
  assert.equal(identifyLinked({...params,id:'tmdb:9999999999999998',videoId:'tmdb:9999999999999998'},stream,addons),null);
});
test('a different installed manifest cannot use the same ID to claim the embedded route',()=>{
  const {params,stream}=f();
  for (const transportUrl of ['https://addon.example/manifest.json', addonUrl+'?override=1']) {
    assert.equal(identifyLinked({...params,streamTransportUrl:transportUrl},stream,
      [{transportUrl,manifest:{id:LINK_ADDON_ID}}]),null);
  }
  for (const externalUrl of [stream.externalUrl.replace('/movie/', '/tv/../movie/'),
    stream.externalUrl.replace('https://','https:////'),stream.externalUrl+'#']) {
    assert.equal(identifyLinked(params,{externalUrl},addons),null);
  }
  assert.equal(identifyLinked(params,{url:stream.externalUrl},addons),null);
});
test('episode navigation follows released Core metadata and selects streams for the exact episode',async()=>{
  const { episodeLinks } = await import('./linked-selection.mjs');
  const {fixture} = f('series',2);
  const video = n => ({id:'tt0000000:0:'+n,season:0,episode:n,deepLinks:{metaDetailsStreams:'#/detail/series/tt0000000/tt0000000%3A0%3A'+n}});
  const videos = [video(3),video(2),video(1),{...video(4),upcoming:true}];
  assert.deepEqual(episodeLinks(fixture,videos),{prev:video(1).deepLinks.metaDetailsStreams,next:video(3).deepLinks.metaDetailsStreams});
  assert.equal(episodeLinks(fixture,[video(2),{...video(3),deepLinks:video(1).deepLinks}]).next,null);
  assert.equal(episodeLinks(f('series',3).fixture,videos).next,null);
  assert.deepEqual(episodeLinks(f().fixture,videos),{prev:null,next:null});
});
test('opening another episode defers the destructive stream request until positive playback',async()=>{
  const { stageEpisode } = await import('./linked-selection.mjs');
  const {fixture,player}=f('series',2);
  const events=[];
  const args={...player.selected,subtitlesPath:{resource:'subtitles',type:'series',id:fixture.videoId}};
  const load={action:'Load',args:{model:'Player',args}};
  const [preview,guard]=stageEpisode(load,{dispatch:(...values)=>events.push(values)});
  assert.equal(preview.args.args.streamRequest,null);
  assert.equal(load.args.args.streamRequest.path.id,fixture.videoId);
  const staged={...player,selected:preview.args.args};
  assert.equal(activeLinked(staged,fixture,true,addons),null);
  assert.equal(activeLinked(staged,fixture,true,addons,true),fixture.key);
  assert.equal(activeLinked({...staged,selected:{...staged.selected,subtitlesPath:null}},fixture,true,addons,true),null);
  const wrapped=guard(Object.fromEntries(['timeChanged','seek','pausedChanged','ended'].map(k=>[k,(...values)=>events.push([k,...values])])));
  wrapped.timeChanged(0,10000,'device');
  wrapped.pausedChanged(false);
  assert.deepEqual(events,[]);
  wrapped.timeChanged(2000,10000,'device');
  wrapped.seek(0,10000,'device');
  wrapped.pausedChanged(true);
  assert.deepEqual(events,[[load,'player'],['pausedChanged',false],['timeChanged',2000,10000,'device'],['seek',0,10000,'device'],['pausedChanged',true]]);
  const movie={action:'Load',args:{model:'Player',args:f().player.selected}};
  assert.equal(stageEpisode(movie,{})[0],movie);
});
test('opaque provider video number pinned only inside a verified frame and never shared between episodes',()=>{
  const calls=[], frame={}, secondFrame={};
  let active=true;
  const callbacks=Object.fromEntries(['timeChanged','seek','pausedChanged','ended'].map(k=>[k,(...args)=>calls.push([k,...args])]));
  const bridge=createPlaybackBridge({origin:LINK_ORIGIN,frameWindow:frame,videoId:null,pinReportedVideoId:true,
      isActive:()=>active,device:'test',callbacks});
  const evt=(event,time,video_id=7,source=frame,origin=LINK_ORIGIN)=>({source,origin,data:{type:'PLAYER_EVENT',data:{event,currentTime:time,duration:900,video_id}}});
  assert.equal(bridge.receive(evt('timeupdate',2,9,secondFrame)),false);
  assert.equal(bridge.receive(evt('ended',2,9)),false);
  assert.equal(bridge.receive(evt('timeupdate',3,7)),true);
  assert.equal(bridge.receive(evt('timeupdate',4,8)),false);
  bridge.receive(evt('pause',3,7));
  bridge.receive(evt('seeked',108,7));
  bridge.receive(evt('seeked',98,7));
  assert.equal(bridge.snapshot().timeMs,98000);
  assert.deepEqual(calls.slice(-2).map(c=>c.slice(0,2)),[['seek',98000],['timeChanged',98000]]);
  active=false;
  assert.equal(bridge.receive(evt('timeupdate',99,7)),false);
});
