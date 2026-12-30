// Run with Node 24 from the patched frontend directory. Exercise the
// actual TypeScript hook, mocking only its React contexts and IPC.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkedEmbedRoute, LINK_ADDON_ID, LINK_MANIFEST } from '../stremio-web-readonly/linked-selection.mjs';

const load = createRequire(resolve('package.json'));
const ts = load('typescript');
const React = load('react');
const { renderToStaticMarkup } = load('react-dom/server');
const source = readFileSync('src/routes/Details/Streams/useStreamPlay.ts','utf8');
const { outputText } = ts.transpileModule(source, {compilerOptions:{
    module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022,
}});
const addons = [{manifest:{id:LINK_ADDON_ID},transportUrl:LINK_MANIFEST}];
const modules = {
    react: React,
    'react-i18next':{useTranslation:()=>({t:(v:string)=>v})},
    'stremio/core':{useCore:()=>({transport:{analytics(){},dispatch(){throw new Error('unexpected external playback')}}})},
    'stremio/common':{usePlatform:()=>({name:'desktop',shell:{active:true}}),useProfile:()=>({addons})},
    'stremio/common/Toast/useToast':{default:()=>({})},
    '../../Player/helloview-readonly/linked-selection.mjs':{linkedEmbedRoute},
    '../../Player/helloview-readonly/demo-selection.mjs':{externalEmbedRoute:()=>null},
};
const hooks = {};
new Function('require','exports','globalThis',outputText)((key:string)=>modules[key],hooks,
    {location:{origin:'http://127.0.0.1:11479'},chrome:{webview:{}}});
function select(stream:object,playerType:string|null=null) {
    let result;
    function Card(){
        result = hooks.default(stream,playerType,{videoId:'tt0133093'});
        return null;
    }
    renderToStaticMarkup(React.createElement(Card));
    return result;
}
const externalUrl = 'https://vixsrc.to/movie/603?lang=it';
const player = '#/player/'+['encoded',LINK_MANIFEST,'https://metadata.example/manifest.json',
    'movie','tt0133093','tt0133093'].map(encodeURIComponent).join('/');
test('the installed external source uses the internal route even with an external player preference',()=>{
    const result = select({externalUrl,deepLinks:{player,externalPlayer:{web:externalUrl}}},'vlc');
    assert.equal(result.href,player);
    assert.equal(result.target,undefined);
    assert.equal(result.external,false);
    result.play();
});
test('other addons retain the original external and native actions',()=>{
    const external = select({externalUrl,deepLinks:{player:'#/player/other',externalPlayer:{web:externalUrl}}});
    assert.equal(external.target,'_blank');
    assert.equal(external.href,externalUrl);
    const native = select({url:'https://example.org/a.mp4',deepLinks:{player:'#/player/native',externalPlayer:{}}});
    assert.equal(native.href,'#/player/native');
    assert.equal(native.external,false);
});
