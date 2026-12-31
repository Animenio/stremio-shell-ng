// SPDX-License-Identifier: GPL-2.0-only
// This port exists only in the packaged UI. Provider messages reach it
// after native origin, main-frame and active WebView checks.
export function createTvChannel(port) {
    const post = message => port.postMessage(JSON.stringify(message));
    let active = null;
    const channel = {
        post,
        page(id, url, measure) {
            let handler = null;
            const resize = () => post({op:'resize', id, top:measure()});
            const page = {
                contentWindow:id,
                addEventListener(type, fn) { if (type === 'message') handler = fn; },
                removeEventListener(type, fn) { if (fn === handler) handler = null; },
                open() {
                    active?.close();
                    active = page;
                    globalThis.addEventListener?.('resize',resize);
                    post({op:'open', id, url, top:measure()});
                },
                close() {
                    handler = null;
                    if (active !== page) return;
                    active = null;
                    globalThis.removeEventListener?.('resize',resize);
                    post({op:'stop', id});
                },
                signal(data) {
                    handler?.({origin:'https://vixsrc.to',source:id,data:{type:'PLAYER_EVENT',data}});
                }
            };
            return page;
        }
    };
    port.onmessage = event => {
        if (typeof event.data !== 'string' || event.data.length > 1024) return;
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (!msg || typeof msg !== 'object') return;
        if (msg.op === 'event' && active && msg.id === active.contentWindow) active.signal(msg.data);
        if (msg.op === 'back' || msg.op === 'background' || msg.op === 'foreground' || msg.op === 'header') {
            channel.onControl?.(msg.op);
        }
    };
    return channel;
}

// Unload first, then wait for an ordered round trip with the actual WASM
// worker. No timer is used to infer progress or manufacture pause events.
export function leavePlayer(transport, goBack) {
    let leaving;
    return () => leaving ??= (async () => {
        let timer;
        try {
            await Promise.race([
                transport.dispatch({action:'Unload'}, 'player').then(()=>transport.getState('ctx')),
                new Promise(resolve=>{ timer = setTimeout(resolve,2000); })
            ]);
        } finally {
            clearTimeout(timer);
            goBack();
        }
        await transport.dispatch({action:'Ctx',args:{action:'SyncLibraryWithAPI'}});
    })();
}

export const tv = globalThis.HelloViewTV && globalThis.location?.origin === 'https://appassets.androidplatform.net'
    ? createTvChannel(globalThis.HelloViewTV) : null;
