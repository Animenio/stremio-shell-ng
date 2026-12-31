// SPDX-License-Identifier: GPL-2.0-only
// Run only on a fresh pinned checkout after stremio-web-readonly/apply.mjs.
import { readFileSync,writeFileSync,copyFileSync,mkdirSync } from 'node:fs';
import { resolve,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isGoneNotice } from './tv-gone.mjs';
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
for(const name of ['tv-channel.mjs','tv-remote.mjs','tv-login.mjs','tv-network.mjs','TvLink.js','TvBar.js'])
    copyFileSync(resolve(here,name),resolve(root,name));
patch('../webpack.config.js',["worker: '@stremio/stremio-core-web/worker'",
    "worker: ['./src/tv-network.mjs', '@stremio/stremio-core-web/worker']"]);
patch('components/Image/Image.tsx',
    ['const Image = (props: Props) => <ImageContent key={props.src} {...props} />;',
    `const {artworkUrl} = require('../../tv-network.mjs');
const Image = (props: Props) => <ImageContent key={props.src} {...props}
    src={artworkUrl(props.src)} fallbackSrc={artworkUrl(props.fallbackSrc)} />;`]);
const styles=readFileSync(resolve(here,'tv-layout.css'),'utf8');
patch('index.js',
    ["lng: 'en-US',","lng: 'it-IT',"]);
patch('index.html',[/    <script src="\/\/www\.gstatic.*\n    <script async src="https:\/\/appleid.*<\/script>/,''],
    ['<title>Stremio - Freedom to Stream</title>','<title>HelloView TV</title><style>'+styles+'</style>']);
patch('common/Platform/device.ts',["const isMobile = ['ios', 'android'].includes(name);","const isMobile = false;"]);
patch('routes/Intro/Intro.js',
    ["const Intro = () => {", "const TvLink = require('../../TvLink');\nconst Intro = () => {"],
    ['emailRef.current.focus();',"(document.querySelector('[data-tv-link]')||emailRef.current).focus();"],
    ["<div className={styles['intro-container']}>", "<div data-tv-intro=\"\" className={styles['intro-container']}>"],
    [/<div className=\{styles\['heading-container'\]\}>[\s\S]*?(?=<div className=\{styles\['content-container'\]\}>)/,
     '<header className="hv-tv-brand"><Image alt="Stremio" src={require("/assets/images/logo.png")} /></header>'],
    ["? queryParams.get('form') : SIGNUP_FORM,","? queryParams.get('form') : LOGIN_FORM,"],
    [/<Button className=\{classnames\(styles\['form-button'\], styles\['facebook-button'\]\)[\s\S]*?onClick=\{loginWithApple\}>[\s\S]*?<\/Button>/,
     '{state.form===LOGIN_FORM && <TvLink core={core} active={routeFocused} />}']);
// Keep the upstream login, profile and library synchronization, without a desktop shell handshake.
patch('App/App.js',
    ['i18n.changeLanguage(profile.settings.interfaceLanguage);',
     "i18n.changeLanguage(profile.auth ? profile.settings.interfaceLanguage : 'it-IT');"],
    ['}, [profile.settings, i18n, shell]);','}, [profile.auth, profile.settings, i18n, shell]);'],
    ['services.chromecast.start();','// No remote Chromecast SDK in the packaged WebView.'],
    ['const App = () => {',`const {tv} = require('../tv-channel.mjs');
const {installRemote} = require('../tv-remote.mjs');
if(tv)installRemote(tv);
const App = () => {`],
    ["    const locationPath = createPath(location);",`    const locationPath = createPath(location);
    React.useEffect(() => {
        if (!tv) return;
        tv.focusRoute();
        tv.onControl = op => {
            if (op === 'header') {
                document.querySelector('[data-tv-play]')?.focus({preventScroll:true});
            } else if (op === 'foreground') {
                if (!tv.leave) window.dispatchEvent(new Event('helloview-resync'));
            } else if (op === 'back' || op === 'background') {
                if (op === 'background') window.dispatchEvent(new Event('helloview-cancel-link'));
                if (op === 'back' && !tv.leave && tv.closeOverlay()) return;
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
patch('routes/Details/Details.tsx',
    ['<div ref={rootRef} className={styles[\'details\']}>','<div ref={rootRef} data-tv-details="" className={styles[\'details\']}>']);
patch('routes/Details/Actions/Actions.tsx',
    ['<div className={classNames(className, styles[\'actions\'])}>','<div data-tv-actions="" className={classNames(className, styles[\'actions\'])}>']);
patch('routes/Details/Panel/Panel.tsx',
    ['<section ref={panelRef}', '<section data-tv-panel="" aria-hidden={hidden} ref={panelRef}']);
patch('components/Video/Video.tsx',
    ['tabIndex={openable ? 0 : -1}', 'data-tv-episode={openable ? "" : undefined} tabIndex={openable ? 0 : -1}']);
patch('routes/Details/Streams/Stream.tsx',
    ["data-last-used={lastUsed ? '' : undefined}",`data-last-used={lastUsed ? '' : undefined}
            data-tv-source={href?.startsWith('#/player/') && stream.externalUrl?.startsWith('https://vixsrc.to/') ? '' : undefined}`]);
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
    return tv.page(id,url,()=>Math.round(64 * window.devicePixelRatio));
}
function EmbeddedFrame({ fixture, player, callbacks, activeKey }) {`],
    ['globalThis.helloViewDirect === true','!!tv'],
    ["device: 'HelloView Embedded'","device: 'HelloView TV', confirmTimeJump: page?.confirmTimeJump"],
    ['onStateChange: next => setState(next)','onStateChange: next => { page?.checkpoint(next); setState(next); }'],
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
    ['const buttonStyle =', "const TvBar = require('../../TvBar');\nconst buttonStyle ="],
    [/<header style=\{\{ height: 56[\s\S]*?\{player.title\}<\/strong>/,
     `<TvBar title={player.title} tv={tv} prev={prev} next={next} navigate={navigate}
                reload={activeKey ? ()=>setRetry(n=>n+1) : null} hide={toggleFull}>`],
    [/\{activeKey && <button type="button" style=\{buttonStyle\}[\s\S]*?<\/header>/,'</TvBar>'],
    ['<span style={{ fontVariantNumeric:',`<span className="hv-counter" style={{ '--hv-position': received && state.durationMs ? Math.min(100,100*state.timeMs/state.durationMs)+'%' : '0%', fontVariantNumeric:`],
    ['Nessun evento ricevuto. Ripresa non disponibile.','OK per avviare · ↑ per ricaricare'],
    ['In attesa del player','OK per avviare']);
const listener = readFileSync(resolve(here,'../../src/stremio_app/stremio_wevbiew/provider-events.js'),'utf8');
if (!listener.includes('window.chrome.webview.postMessage({')) throw new Error('Unexpected event format');
const assets=resolve(root,'../tv-assets');
mkdirSync(assets,{recursive:true});
writeFileSync(resolve(assets,'provider-events.js'),listener
    .replace("    window.addEventListener('message'", `    if(window.__hvEvents)return; window.__hvEvents=true;
    // Some error pages are rendered within an otherwise successful document.
    // Recognize only the visible 410 notice. Do not send page text to the app.
    if(typeof document!=='undefined'){
        const check=()=>{
            if(location.origin!=='https://vixsrc.to'||!document.body)return;
            const heading=document.querySelector('h1,h2');
            if(!heading || !heading.getClientRects().length)return;
            if((${isGoneNotice.toString()})(heading.innerText,document.body.innerText.slice(0,320))){
                observer.disconnect();
                window.HelloViewEvents.postMessage('visible410');
            }
        };
        let queued=false;
        const observer=new MutationObserver(()=>{
            if(queued)return;
            queued=true;
            setTimeout(()=>{queued=false;check();},400);
        });
        observer.observe(document,{subtree:true,childList:true});
        check();
    }
    window.addEventListener('message'`)
    .replace('window.chrome.webview.postMessage({','window.HelloViewEvents.postMessage(JSON.stringify({')
    .replace(/(duration:d\.duration\s*})\);/,'$1));'));
console.log('Android TV source overlay applied.');
