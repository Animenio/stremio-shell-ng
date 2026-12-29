import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ORIGIN, MANIFEST, identifyDemo, activeDemo, demoFrameUrl } from './demo-selection.mjs';

function fixture(type='movie', episode=1) {
  const id = 'helloview-demo:' + type;
  const videoId = type === 'series' ? id + ':1:' + episode : id;
  const clip = type === 'series' ? 'episode-' + episode : 'movie';
  const params = { streamTransportUrl:MANIFEST, metaTransportUrl:MANIFEST, type,id,videoId };
  const stream = { url: ORIGIN + '/demo-media/' + clip + '.mp4' };
  const f = identifyDemo(params,stream);
  const player = {
    selected: { stream,
      streamRequest:{base:MANIFEST,path:{resource:'stream',type,id:videoId}},
      metaRequest:{base:MANIFEST,path:{resource:'meta',type,id}},
    },
    stream:{type:'Ready',content:stream},
    metaItem:{type:'Ready',content:{id}},
    libraryItem:{_id:id,state:{video_id:videoId,timeOffset:23456}},
  };
  return { params,stream,f,player };
}
test('only original own movie and two episode MP4s get embedded',()=>{
  for(const [type,episode,expected] of [['movie',1,1001],['series',1,1002],['series',2,1003]]) {
    const { f }=fixture(type,episode);
    assert.equal(f.providerVideoId,expected);
  }
  assert.equal(fixture('series',3).f,null);
});
test('native fallback for other IDs, hosts, hashes, external or HLS sources',()=>{
  const {params,stream}=fixture();
  for(const input of [
    {...params, id:'tt1234567'}, {...params,videoId:'tt1234567'},
    {...params,metaTransportUrl:'https://other.example/manifest.json'},
    {...params,streamTransportUrl:'https://other.example/manifest.json'},
  ]) assert.equal(identifyDemo(input,stream),null);
  for (const input of [
    {...stream,url: 'https://other.example/movie.mp4'},
    {...stream,url:ORIGIN+'/demo-media/movie.m3u8'},
    {...stream,url:stream.url+'?get=media'},
    {...stream,externalUrl:'https://other.example/'},
    {...stream,infoHash:'a'}, {...stream,ytId:'x'}, {...stream,playerFrameUrl:'https://other.example/'},
  ]) assert.equal(identifyDemo(params,input),null);
});
test('only active ready matching core selection is accepted',()=>{
  const {f,player}=fixture('series',2);
  assert.equal(activeDemo(player,f,true),f.key);
  assert.equal(activeDemo(player,f,false),null);
  assert.equal(activeDemo(null,f,true),null);
  assert.equal(activeDemo({...player,stream:{type:'Loading'}},f,true),null);
  assert.equal(activeDemo({...player,metaItem:{type:'Loading'}},f,true),null);
  assert.equal(activeDemo({...player,selected:fixture('series',1).player.selected},f,true),null);
  assert.equal(activeDemo({...player,selected:{...player.selected,streamRequest:null}},f,true),null);
});
test('resume uses matching account item and episode only, and bounds the frame URL',()=>{
  const {f,player}=fixture('series',2);
  assert.equal(demoFrameUrl(f,player.libraryItem),ORIGIN+'/adapter-demo/player?clip=episode-2&startAt=23.456');
  for(const item of [fixture('series',1).player.libraryItem,fixture().player.libraryItem,null,
    {...player.libraryItem,state:{video_id:f.videoId,timeOffset:Infinity}}]) {
    assert.equal(new URL(demoFrameUrl(f,item)).searchParams.get('startAt'),'0.000');
  }
  assert.equal(new URL(demoFrameUrl(f,{...player.libraryItem,state:{video_id:f.videoId,timeOffset:90000}})).searchParams.get('startAt'),'74.900');
  assert.throws(()=>demoFrameUrl({...f,clip:'https://other.example'},null),TypeError);
});

test('existing externalUrl is routed internally only with exact original content and both addon identities', async()=>{
  const {externalEmbedRoute}=await import('./demo-selection.mjs');
  for(const [type,episode] of [['movie',1],['series',1],['series',2]]) {
    const {params,player,f:mp4}=fixture(type,episode);
    const externalUrl=ORIGIN+'/adapter-demo/player?clip='+mp4.clip+'&startAt=0';
    const href='#/player/'+['encoded',MANIFEST,MANIFEST,params.type,params.id,params.videoId].map(encodeURIComponent).join('/');
    const stream={externalUrl,deepLinks:{player:href,externalPlayer:{web:externalUrl}}};
    const f=identifyDemo(params,stream);
    assert.equal(f.kind,'external');
    assert.equal(externalEmbedRoute(stream,params.videoId),href);
    assert.equal(externalEmbedRoute(stream,'other'),null);
    assert.equal(externalEmbedRoute({...stream,externalUrl:externalUrl.replace('startAt=0','startAt=50')},params.videoId),null);
    assert.equal(externalEmbedRoute({...stream,deepLinks:{player:href.replace(encodeURIComponent(MANIFEST),encodeURIComponent('https://other.example/manifest.json'))}},params.videoId),null);
    assert.equal(externalEmbedRoute({...stream,deepLinks:{player:'https://other.example/'}},params.videoId),null);
    assert.equal(externalEmbedRoute({...stream,deepLinks:{player:href,externalPlayer:{web:'https://other.example/'}}},params.videoId),null);
    assert.equal(externalEmbedRoute({...stream,infoHash:'a'},params.videoId),null);
    assert.equal(activeDemo(player,f,true),null);
    const externalPlayer={...player,selected:{...player.selected,stream}};
    assert.equal(activeDemo(externalPlayer,f,true),f.key);
    assert.equal(demoFrameUrl(f,null,stream),externalUrl);
    assert.equal(demoFrameUrl(f,player.libraryItem,stream),externalUrl.replace('startAt=0','startAt=23.456'));
    assert.throws(()=>demoFrameUrl(f,player.libraryItem,{}),TypeError);
  }
});
