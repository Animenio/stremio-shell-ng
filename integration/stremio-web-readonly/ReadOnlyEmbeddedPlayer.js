// Copyright (C) 2026 HelloView contributors
// SPDX-License-Identifier: GPL-2.0-only
// This source overlay uses the upstream Player model, with the separate
// existing-addon link path described in linked-selection.mjs. No credential
// transfer, provider-side scripting, stream extraction or direct account API.
const React = require('react');
const { useParams } = require('react-router');
const { useGoBack } = require('stremio-router');
const { useCoreSuspender, useProfile } = require('stremio/common');
const { useRouteActive } = require('stremio/common/useRouteFocused');
const usePlayer = require('./usePlayer');
const { identifyDemo, activeDemo, demoFrameUrl, ORIGIN } = require('./helloview-readonly/demo-selection.mjs');
const { identifyLinked, activeLinked, linkedFrameUrl } = require('./helloview-readonly/linked-selection.mjs');
const { bindAuthorizedPlayer } = require('./helloview-readonly/host-session.mjs');

function clock(ms) {
    if (!Number.isFinite(ms)) return '--:--';
    const seconds = Math.floor(ms / 1000);
    return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

function EmbeddedFrame({ fixture, player, callbacks, activeKey }) {
    const frameRef = React.useRef(null);
    const liveSelectionRef = React.useRef(null);
    const [state, setState] = React.useState(null);
    const [error, setError] = React.useState(false);
    const [frameSource] = React.useState(() => fixture.kind === 'linked'
        ? linkedFrameUrl(fixture, player.libraryItem, player.selected.stream)
        : demoFrameUrl(fixture, player.libraryItem, player.selected.stream));
    // Layout-phase guard is updated before attaching or receiving events from
    // the frame. The parent unmounts this frame as soon as the route changes.
    React.useLayoutEffect(() => {
        liveSelectionRef.current = activeKey;
        return () => { liveSelectionRef.current = null; };
    }, [activeKey]);
    React.useLayoutEffect(() => {
        const frame = frameRef.current;
        if (!frame?.contentWindow) { setError(true); return undefined; }
        const session = bindAuthorizedPlayer({
            eventTarget: window,
            frameWindow: frame.contentWindow,
            origin: fixture.origin || ORIGIN,
            pinReportedVideoId: fixture.pinReportedVideoId === true,
            videoId: fixture.providerVideoId,
            selectionKey: fixture.key,
            getActiveSelection: () => liveSelectionRef.current,
            device: 'HelloView Embedded',
            callbacks,
            onStateChange: next => setState(next)
        });
        // Listener is installed before navigation. Native child controls only.
        // No postMessage commands, no injected script, no stream manipulation.
        frame.src = frameSource;
        const timer = window.setTimeout(() => {
            if (session.snapshot().timeMs === null) setError(true);
        }, 30000);
        return () => {
            session.dispose();
            window.clearTimeout(timer);
        };
        // One frame and a stable upstream callback set per mounted fixture.
    }, [fixture.key, callbacks, frameSource]);
    const received = state?.timeMs != null;
    return (
        <>
            <span role="status" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {received ? clock(state.timeMs) + ' / ' + clock(state.durationMs) :
                    error ? 'Nessun evento di riproduzione ricevuto' : 'In attesa del player'}
            </span>
            <iframe ref={frameRef} title="Player incorporato HelloView"
                sandbox="allow-scripts allow-same-origin"
                allow="fullscreen; autoplay" allowFullScreen referrerPolicy="no-referrer"
                style={{ position: 'absolute', inset: '56px 0 0', width: '100%', height: 'calc(100% - 56px)', border: 0 }}
            />
        </>
    );
}

function ReadOnlyEmbeddedPlayer({ params, fixture, addons }) {
    const goBack = useGoBack();
    const routeActive = useRouteActive();
    const [player, , , timeChanged, seek, pausedChanged, ended] = usePlayer(params);
    const callbacks = React.useMemo(() => ({ timeChanged, seek, pausedChanged, ended }), [timeChanged, seek, pausedChanged, ended]);
    const activeKey = fixture.kind === 'linked' ? activeLinked(player, fixture, routeActive, addons) : activeDemo(player, fixture, routeActive);
    return (
        <section style={{ position: 'fixed', inset: 0, background: '#101316', color: '#edf2f4', zIndex: 5 }}>
            <header style={{ height: 56, display: 'flex', alignItems: 'center', gap: 18, padding: '0 20px' }}>
                <button type="button" onClick={goBack} style={{ background: '#253139', color: '#fff', border: 0, borderRadius: 6, padding: '9px 14px', cursor: 'pointer' }}>Indietro</button>
                {activeKey === fixture.key ?
                    <EmbeddedFrame key={fixture.key} fixture={fixture} player={player} callbacks={callbacks} activeKey={activeKey} /> :
                    <span role="status">{player.metaItem?.type === 'Err' || player.stream?.type === 'Err' ? 'Impossibile caricare il contenuto' : 'Caricamento del contenuto'}</span>}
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
