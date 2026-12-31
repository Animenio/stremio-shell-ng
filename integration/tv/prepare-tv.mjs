// SPDX-License-Identifier: GPL-2.0-only
// Run only on a fresh pinned checkout after stremio-web-readonly/apply.mjs.
import { readFileSync,writeFileSync,copyFileSync,mkdirSync } from 'node:fs';
import { resolve,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
if (process.argv.length !== 3) throw new Error('Expected the staged Stremio Web checkout');
const root=resolve(process.argv[2],'src');
const here=dirname(fileURLToPath(import.meta.url));
function patch(file, ...changes) {
    const path=resolve(root,file);
    let s=readFileSync(path,'utf8').replaceAll('\r\n','\n');
    for (const [needle,insert] of changes) {
        const match = needle instanceof RegExp ? s.match(needle)?.[0] : needle;
        if(!match || s.split(match).length!==2) throw new Error('Unexpected upstream source '+file+' / '+needle);
        s=s.replace(match,()=>insert);
    }
    writeFileSync(path,s);
}
copyFileSync(resolve(here,'tv-channel.mjs'),resolve(root,'tv-channel.mjs'));
const styles=readFileSync(resolve(here,'tv-layout.css'),'utf8');
patch('index.js',
    ["lng: 'en-US',","lng: 'it-IT',"]);
patch('index.html',[/    <script src="\/\/www\.gstatic.*\n    <script async src="https:\/\/appleid.*<\/script>/,''],
    ['<title>Stremio - Freedom to Stream</title>','<title>HelloView TV</title><style>'+styles+'</style>']);
patch('common/Platform/device.ts',["const isMobile = ['ios', 'android'].includes(name);","const isMobile = false;"]);
patch('routes/Intro/Intro.js',
    ["<div className={styles['intro-container']}>", "<div data-tv-intro=\"\" className={styles['intro-container']}>"],
    [/<div className=\{styles\['heading-container'\]\}>[\s\S]*?(?=<div className=\{styles\['content-container'\]\}>)/,
     '<header className="hv-tv-brand"><Image alt="Stremio" src={require("/assets/images/logo.png")} /></header>'],
    ["? queryParams.get('form') : SIGNUP_FORM,","? queryParams.get('form') : LOGIN_FORM,"],
    [/<Button className=\{classnames\(styles\['form-button'\], styles\['facebook-button'\]\)[\s\S]*?onClick=\{loginWithApple\}>[\s\S]*?<\/Button>/,
     '<div className="hv-tv-help"><b>HelloView TV</b><p>Accedi con il tuo account Stremio per ritrovare gli addon e i titoli in corso.</p><p>Usa le frecce e il tasto OK del telecomando.</p></div>']);
// Keep the upstream login, profile and library synchronization, without a desktop shell handshake.
patch('App/App.js',
    ['i18n.changeLanguage(profile.settings.interfaceLanguage);',
     "i18n.changeLanguage(profile.auth ? profile.settings.interfaceLanguage : 'it-IT');"],
    ['}, [profile.settings, i18n, shell]);','}, [profile.auth, profile.settings, i18n, shell]);'],
    ['services.chromecast.start();','// No remote Chromecast SDK in the packaged WebView.'],
    ['const App = () => {',`const {tv} = require('../tv-channel.mjs');
const App = () => {`],
    ["    const locationPath = createPath(location);",`    const locationPath = createPath(location);
    React.useEffect(() => {
        if (!tv) return;
        tv.onControl = op => {
            if (op === 'header') {
                document.querySelector('[data-tv-header] button')?.focus();
            } else if (op === 'foreground') {
                if (!tv.leave) window.dispatchEvent(new Event('helloview-resync'));
            } else if (op === 'back' || op === 'background') {
                if (tv.leave) tv.leave().catch(() => tv.post({op:'syncError'}));
                else if (op === 'back') {
                    if (location.pathname === '/' || location.pathname === '/intro') tv.post({op:'home'});
                    else goBack();
                }
            }
        };
        tv.post({op:'ready'});
        return () => { tv.onControl = null; };
    }, [locationPath, goBack]);`],
    ["window.addEventListener('focus', syncWithAPI);","window.addEventListener('helloview-resync', syncWithAPI);"],
    ["window.removeEventListener('focus', syncWithAPI);","window.removeEventListener('helloview-resync', syncWithAPI);"]);
patch('routes/Details/Streams/useStreamPlay.ts',
    ["import { externalEmbedRoute } from '../../Player/helloview-readonly/demo-selection.mjs';","import { tv } from '../../../tv-channel.mjs';"],
    ['linkedEmbedRoute(stream, videoId, profile.addons) ?? externalEmbedRoute(stream, videoId);',
     'tv ? linkedEmbedRoute(stream, videoId, profile.addons) : null;']);
patch('routes/Player/ReadOnlyEmbeddedPlayer.js',
    [/\/\/ The shell binds[\s\S]*?function EmbeddedFrame\(\{ fixture, player, callbacks, activeKey \}\) \{/,
     `const {tv,leavePlayer} = require('../../tv-channel.mjs');
function isolatedPage(shell,url) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const id = Array.from(bytes, b=>b.toString(16).padStart(2,'0')).join('');
    return tv.page(id,url,()=>Math.round(56 * window.devicePixelRatio));
}
function EmbeddedFrame({ fixture, player, callbacks, activeKey }) {`],
    ['globalThis.helloViewDirect === true','!!tv'],
    ["device: 'HelloView Embedded'","device: 'HelloView TV'"],
    [/        let exiting = false;[\s\S]*?window.addEventListener\('helloview-exit', exit\);/,''],
    ["            window.removeEventListener('helloview-exit', exit);",''],
    ['const fixture = identifyLinked(params, decoded, profile.addons) ?? identifyDemo(params, decoded);',
     'const fixture = tv && identifyLinked(params, decoded, profile.addons);'],
    ['    const quitOnClose = useProfile().settings?.quitOnClose;',`    const {transport} = useCore();
    const quitOnClose = false;`],
    ['    const toggleFull = React.useCallback(() => {',`    React.useLayoutEffect(() => {
        if (!routeActive) return undefined;
        tv.leave = leavePlayer(transport, goBack);
        return () => { tv.leave = null; };
    }, [routeActive, transport, goBack, fixture.key]);
    const toggleFull = React.useCallback(() => {
        if (tv) { tv.post({op:'full'}); return; }`],
    ['<header style={{ height: 56','<header data-tv-header="" style={{ height: 56'],
    ['onClick={() => goBack()} style={buttonStyle}',"onClick={() => tv.onControl?.('back')} style={buttonStyle}"],
    ['In attesa del player','OK per avviare']);
const listener = readFileSync(resolve(here,'../../src/stremio_app/stremio_wevbiew/provider-events.js'),'utf8');
if (!listener.includes('window.chrome.webview.postMessage({')) throw new Error('Unexpected event format');
const assets=resolve(root,'../tv-assets');
mkdirSync(assets,{recursive:true});
writeFileSync(resolve(assets,'provider-events.js'),listener
    .replace("    window.addEventListener('message'", "    if(window.__hvEvents)return; window.__hvEvents=true;\n    window.addEventListener('message'")
    .replace('window.chrome.webview.postMessage({','window.HelloViewEvents.postMessage(JSON.stringify({')
    .replace(/(duration:d\.duration\s*})\);/,'$1));'));
console.log('Android TV source overlay applied.');
