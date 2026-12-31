// Copyright (C) 2026 HelloView contributors
// SPDX-License-Identifier: GPL-2.0-only
// This source overlay uses the upstream Player model, with the separate
// existing-addon link path described in linked-selection.mjs. No credential
// transfer, provider-side scripting, stream extraction or direct account API.
const React = require('react');
const { useParams, useNavigate } = require('react-router');
const { useGoBack } = require('stremio-router');
const { useCoreSuspender, useProfile, usePlatform } = require('stremio/common');
const { useCore } = require('stremio/core');
const { useRouteActive } = require('stremio/common/useRouteFocused');
const usePlayer = require('./useLinkedPlayer');
const { identifyDemo, activeDemo, demoFrameUrl, ORIGIN } = require('./helloview-readonly/demo-selection.mjs');
const { identifyLinked, activeLinked, linkedFrameUrl, episodeLinks } = require('./helloview-readonly/linked-selection.mjs');
const { bindAuthorizedPlayer } = require('./helloview-readonly/host-session.mjs');

function clock(ms) {
    if (!Number.isFinite(ms)) return '--:--';
    const seconds = Math.floor(ms / 1000);
    const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
    if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
    return parts.map(part => String(part).padStart(2, '0')).join(':');
}

function EmbeddedFrame({ fixture, player, callbacks, activeKey }) {
    const frameRef = React.useRef(null);
    const liveSelectionRef = React.useRef(null);
    const [state, setState] = React.useState(null);
    const [error, setError] = React.useState(false);
    const [frameSource] = React.useState(() => fixture.kind === 'linked'
        ? linkedFrameUrl(fixture, player.libraryItem, player.selected.stream)
        : demoFrameUrl(fixture, player.libraryItem, player.selected.stream));
    const { transport } = useCore();
    React.useLayoutEffect(() => {
        const frame = frameRef.current;
        if (!frame?.contentWindow) { setError(true); return undefined; }
        liveSelectionRef.current = activeKey;
        const session = bindAuthorizedPlayer({
            eventTarget: window,
            frameWindow: frame.contentWindow,
            origin: fixture.origin || ORIGIN,
            pinReportedVideoId: fixture.pinReportedVideoId === true,
            videoId: fixture.providerVideoId,
            selectionKey: fixture.key,
            getActiveSelection: () => liveSelectionRef.current,
            device: 'HelloView Embedded',
            resumeMs: Math.round(Number(new URL(frameSource).searchParams.get('startAt')) * 1000),
            callbacks,
            onStateChange: next => setState(next)
        });
        // Listener is installed before navigation. Native child controls only.
        // No postMessage commands, no injected script, no stream manipulation.
        const stop = () => {
            if (liveSelectionRef.current === null) return;
            liveSelectionRef.current = null;
            session.dispose();
            frame.src = 'about:blank';
        };
        const exit = event => {
            event.preventDefault();
            stop();
            // Same action used by useModelState on unmount. Give the worker
            // time to store the latest real position before the native quit.
            transport.dispatch({action:'Unload'}, 'player')
                .then(() => transport.getState('ctx'))
                .finally(() => window.chrome.webview.postMessage(JSON.stringify({id:1,args:['quit']})));
        };
        window.addEventListener('helloview-exit', exit);
        window.addEventListener('pagehide', stop);
        frame.src = frameSource;
        const timer = window.setTimeout(() => {
            if (session.snapshot().timeMs === null) setError(true);
        }, 30000);
        return () => {
            window.removeEventListener('helloview-exit', exit);
            window.removeEventListener('pagehide', stop);
            stop();
            window.clearTimeout(timer);
        };
        // One frame and a stable upstream callback set per mounted fixture.
    }, [fixture.key, callbacks, frameSource, activeKey, transport]);
    const received = state?.timeMs != null;
    return (
        <>
            <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: 14 }}>
                {received ? clock(state.timeMs) + ' / ' + clock(state.durationMs) + '  (−' + clock(state.durationMs - state.timeMs) + ')' :
                    error ? 'Nessun evento ricevuto. Ripresa non disponibile.' : 'In attesa del player'}
            </span>
            <iframe ref={frameRef} title="Player incorporato HelloView"
                sandbox="allow-scripts allow-same-origin"
                onLoad={() => frameRef.current?.focus()}
                onError={() => setError(true)}
                allow="fullscreen; autoplay" allowFullScreen
                referrerPolicy={fixture.kind === 'linked' ? 'origin' : 'no-referrer'}
                style={{ position: 'absolute', inset: '56px 0 0', width: '100%', height: 'calc(100% - 56px)', border: 0 }}
            />
        </>
    );
}

const buttonStyle = { background: '#2a3042', color: '#fff', border: 0, borderRadius: 6,
    padding: '9px 14px', cursor: 'pointer', whiteSpace:'nowrap' };

function ReadOnlyEmbeddedPlayer({ params, fixture, addons }) {
    const goBack = useGoBack();
    const navigate = useNavigate();
    const { shell } = usePlatform();
    const root = React.useRef(null);
    const [fullscreen, setFullscreen] = React.useState(false);
    const [retry, setRetry] = React.useState(0);
    const routeActive = useRouteActive();
    const [player, , , timeChanged, seek, pausedChanged, ended, , , guard] = usePlayer(params);
    const callbacks = React.useMemo(() => guard({ timeChanged, seek, pausedChanged, ended }), [guard, timeChanged, seek, pausedChanged, ended]);
    const activeKey = fixture.kind === 'linked' ? activeLinked(player, fixture, routeActive, addons, true) : activeDemo(player, fixture, routeActive);
    const {prev,next} = episodeLinks(fixture,player.metaItem?.content?.videos);
    const toggleFull = React.useCallback(() => {
        const change = document.fullscreenElement ? document.exitFullscreen() : root.current.requestFullscreen();
        change.catch(() => setFullscreen(!!document.fullscreenElement));
    }, []);
    React.useEffect(() => {
        if (!routeActive) return undefined;
        const changed = () => setFullscreen(!!document.fullscreenElement);
        const key = e => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
            if (e.key.toLowerCase() === 'f') toggleFull();
            else if (e.key === 'Escape' && document.fullscreenElement) document.exitFullscreen();
            else if (e.key === 'BrowserBack') goBack();
            else return;
            e.preventDefault();
            e.stopImmediatePropagation();
        };
        const visibility = ({visible}) => { if (!visible) goBack(); };
        shell.on('win-visibility-changed',visibility);
        window.addEventListener('keydown',key,true);
        document.addEventListener('fullscreenchange',changed);
        return () => {
            shell.off('win-visibility-changed',visibility);
            window.removeEventListener('keydown',key,true);
            document.removeEventListener('fullscreenchange',changed);
        };
    }, [routeActive, goBack, shell.on, shell.off, toggleFull]);
    if (!routeActive) return null;
    return (
        <section ref={root} style={{ position: 'fixed', inset: 0, background: '#101316', color: '#edf2f4', zIndex: 5 }}>
            <header style={{ height: 56, display: 'flex', alignItems: 'center', gap: 10, padding: '0 16px' }}>
                <button type="button" onClick={() => goBack()} style={buttonStyle}>Indietro</button>
                {prev && <button type="button" style={buttonStyle} onClick={() => navigate(prev.slice(1),{replace:true})}>Precedente</button>}
                {next && <button type="button" style={buttonStyle} onClick={() => navigate(next.slice(1),{replace:true})}>Successivo</button>}
                <strong style={{flex:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{player.title}</strong>
                {activeKey === fixture.key ?
                    <EmbeddedFrame key={fixture.key + retry} fixture={fixture} player={player} callbacks={callbacks} activeKey={activeKey} /> :
                    <span role="status">{player.metaItem?.type === 'Err' || player.stream?.type === 'Err' ? 'Impossibile caricare il contenuto' : 'Caricamento del contenuto'}</span>}
                {activeKey && <button type="button" style={buttonStyle} onClick={() => setRetry(n => n+1)}>Ricarica</button>}
                <button type="button" style={buttonStyle} onClick={toggleFull}>{fullscreen ? 'Riduci' : 'Schermo intero'}</button>
            </header>
        </section>
    );
}

function withHelloViewReadOnly(NativePlayer) {
    return function PlayerRoute() {
        const { stream, streamTransportUrl, metaTransportUrl, type, id, videoId } = useParams();
        const params = React.useMemo(() => ({ stream, streamTransportUrl, metaTransportUrl, type, id, videoId }),
            [stream, streamTransportUrl, metaTransportUrl, type, id, videoId]);
        const { decodeStream } = useCoreSuspender();
        const decoded = typeof stream === 'string' ? decodeStream(stream) : null;
        const profile = useProfile();
        const fixture = identifyLinked(params, decoded, profile.addons) ?? identifyDemo(params, decoded);
        return fixture ? <ReadOnlyEmbeddedPlayer key={fixture.key} params={params} fixture={fixture} addons={profile.addons} /> : <NativePlayer />;
    };
}

module.exports = withHelloViewReadOnly;
